"""ESP32 device API (X-Device-Key header, no browser login) + device status for the dashboard."""
from datetime import timedelta

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field

from lib.db import db
from lib.state import NOMINAL_FLOW, aware, clean, device_key, get_settings, log, new_id, now
from lib import engine

router = APIRouter()


class Telemetry(BaseModel):
    device_id: str = "esp32-01"
    soil_a_vwc: float | None = Field(default=None, description="m3/m3 (0-1)")
    soil_b_vwc: float | None = None
    temperature_c: float | None = None
    humidity_pct: float | None = None
    tds_ppm: float | None = None
    flow_l_min: float | None = None
    volume_l: float | None = Field(default=None, description="cumulative litres since current command start")
    pump_on: bool | None = None
    power_w: float | None = Field(default=None, description="pump electrical power from the meter (W)")
    energy_wh: float | None = Field(default=None, description="cumulative Wh since current command start")
    command_id: str | None = None


class Ack(BaseModel):
    accepted: bool = True
    message: str = ""


class Complete(BaseModel):
    volume_l: float
    energy_wh: float | None = None
    duration_s: float
    reason: str = "target_reached"


def auth(key: str | None):
    if not device_key() or key != device_key():
        raise HTTPException(401, "invalid device key")


SENSORS = [("soil_a", "soil_a_vwc", "رطوبة التربة A", "m³/m³"), ("soil_b", "soil_b_vwc", "رطوبة التربة B", "m³/m³"),
           ("flow", "flow_l_min", "حساس التدفق", "L/min"), ("dht_t", "temperature_c", "درجة الحرارة", "°C"),
           ("dht_h", "humidity_pct", "الرطوبة الجوية", "%"), ("tds", "tds_ppm", "TDS جودة المياه", "ppm"),
           ("pump", "pump_on", "المضخة", "on/off"), ("power", "power_w", "عداد كهرباء المضخة", "W")]
VALID = {"soil_a_vwc": (0, 0.6), "soil_b_vwc": (0, 0.6), "flow_l_min": (0, 30), "temperature_c": (-10, 60),
         "humidity_pct": (0, 100), "tds_ppm": (0, 5000), "power_w": (0, 3000), "energy_wh": (0, 100000)}


@router.post("/iot/telemetry")
async def telemetry(body: Telemetry, x_device_key: str | None = Header(default=None)):
    auth(x_device_key)
    doc = {**body.model_dump(), "received_at": now()}
    invalid = [k for k, (lo, hi) in VALID.items() if doc.get(k) is not None and not lo <= doc[k] <= hi]
    for k in invalid:
        doc[k + "_invalid"] = doc[k]
        doc[k] = None
    await db.telemetry.insert_one(doc)
    run = await db.runs.find_one({"mode": "live", "status": "running"})
    if run:
        upd = {"flow_l_min_measured": doc["flow_l_min"]}
        if body.volume_l is not None:
            upd["delivered_l"] = round(body.volume_l, 2)
        if doc["energy_wh"] is not None:
            upd["energy_wh_measured"] = round(doc["energy_wh"], 2)
        if doc["power_w"] is not None:
            upd["power_w_measured"] = doc["power_w"]
        if body.pump_on and (doc["flow_l_min"] or 0) < 0.05 and (now() - aware(run["started_at"])).total_seconds() > 60:
            upd["no_flow"] = True
        await db.runs.update_one({"id": run["id"]}, {"$set": upd})
        run.update(upd)
    s = await get_settings()
    leaks = await check_leaks(doc, run, s) if s["mode"] == "live" else []
    return {"ok": True, "invalid_fields": invalid, "leaks": leaks}


async def check_leaks(doc: dict, run: dict | None, s: dict) -> list[str]:
    """Leak / abnormal-flow rules on live telemetry. Each new incident -> critical leak event + automatic stop command."""
    flow = doc.get("flow_l_min") or 0
    active = await db.runs.find_one({"mode": "live", "status": {"$in": ["awaiting_device", "running"]}})
    found = []
    if flow > 0.1 and doc.get("pump_on") is False:
        found.append(("flow_pump_off", "تسرب محتمل: تدفق والمضخة مطفأة", f"حساس التدفق يقرأ {flow:.2f} L/min بينما الجهاز يبلغ أن المضخة مطفأة."))
    elif flow > 0.1 and not active:
        found.append(("flow_no_run", "تدفق مياه دون عملية ري", f"حساس التدفق يقرأ {flow:.2f} L/min ولا توجد عملية ري نشطة."))
    if run and flow > NOMINAL_FLOW * float(s["leak_flow_factor"]):
        found.append(("high_flow", "تدفق أعلى من المعتاد أثناء الري",
                      f"التدفق {flow:.2f} L/min أعلى من المعتاد ({NOMINAL_FLOW:g} L/min × {s['leak_flow_factor']:g}) — احتمال كسر أنبوب أو رشاش مخلوع."))
    if run and (run.get("delivered_l") or 0) > run["target_l"] * float(s["overvolume_factor"]):
        found.append(("over_volume", "الماء المصروف أكثر من الكمية المطلوبة",
                      f"صُرف {run['delivered_l']:.1f} لتر مقابل {run['target_l']:g} لتر مطلوبة (أكثر من {int(float(s['overvolume_factor']) * 100)}%)."))
    out = []
    target_run = run or active
    for kind, title, why in found:
        rid = target_run["id"] if target_run else None
        if await db.leaks.find_one({"type": kind, "run_id": rid, "resolved": False}):
            continue
        zone = target_run["zone_id"] if target_run else None
        cmd = {"id": new_id(), "type": "stop" if rid else "emergency_stop", "run_id": rid, "reason": "leak:" + kind, "status": "pending",
               "created_at": now(), "expires_at": now() + timedelta(seconds=s["command_expiry_s"])}
        await db.commands.insert_one(cmd)
        if rid:
            await db.runs.update_one({"id": rid, "status": {"$in": ["awaiting_device", "running"]}},
                                     {"$set": {"status": "leak_stopped", "ended_at": now(), "failure": title}})
        leak = {"id": new_id(), "type": kind, "title": title, "explanation": why, "zone_id": zone,
                "target": engine.ZONE_NAMES.get(zone, "النظام") if zone else "النظام", "run_id": rid, "flow_l_min": flow,
                "auto_stop": True, "stop_command_id": cmd["id"], "at": now(), "resolved": False}
        await db.leaks.insert_one(leak)
        await db.history.insert_one({"id": new_id(), "type": "leak", "zone": zone, "at": now(),
                                     "text": f"{title} — أُرسل أمر إيقاف تلقائي للمضخة"})
        await log("leak_detected", {"leak_id": leak["id"], "type": kind, "run_id": rid, "command_id": cmd["id"]}, actor="system")
        out.append(kind)
    return out


@router.get("/iot/commands/next")
async def next_command(x_device_key: str | None = Header(default=None)):
    auth(x_device_key)
    await db.commands.update_many({"status": "pending", "expires_at": {"$lt": now()}}, {"$set": {"status": "expired"}})
    c = await db.commands.find_one({"status": "pending"}, {"_id": 0}, sort=[("created_at", 1)])
    if not c:
        return {"command": None}
    await db.commands.update_one({"id": c["id"]}, {"$set": {"status": "delivered", "delivered_at": now()}})
    return {"command": clean(c)}


@router.post("/iot/commands/{cid}/ack")
async def ack(cid: str, body: Ack, x_device_key: str | None = Header(default=None)):
    auth(x_device_key)
    c = await db.commands.find_one({"id": cid})
    if not c:
        raise HTTPException(404, "unknown command")
    await db.commands.update_one({"id": cid}, {"$set": {"status": "acknowledged" if body.accepted else "rejected", "ack_at": now(), "message": body.message}})
    if c["type"] == "start" and c.get("run_id"):
        if body.accepted:
            await db.runs.update_one({"id": c["run_id"], "status": "awaiting_device"}, {"$set": {"status": "running", "started_at": now()}})
        else:
            await db.runs.update_one({"id": c["run_id"]}, {"$set": {"status": "failed", "ended_at": now(), "failure": body.message or "رفض الجهاز الأمر"}})
    await log("device_ack", {"command": cid, "accepted": body.accepted}, actor="device")
    return {"ok": True}


@router.post("/iot/commands/{cid}/complete")
async def complete(cid: str, body: Complete, x_device_key: str | None = Header(default=None)):
    auth(x_device_key)
    c = await db.commands.find_one({"id": cid})
    if not c or not c.get("run_id"):
        raise HTTPException(404, "unknown command")
    extra = {"energy_wh_measured": round(body.energy_wh, 2)} if body.energy_wh is not None else {}
    await db.runs.update_one({"id": c["run_id"], "status": {"$in": ["awaiting_device", "running"]}}, {"$set": {**extra, "status": "awaiting_verification", "delivered_l": body.volume_l,
                                                           "duration_min": round(body.duration_s / 60, 2), "ended_at": now(), "end_reason": body.reason}})
    await db.commands.update_one({"id": cid}, {"$set": {"status": "completed"}})
    return {"ok": True}


@router.get("/devices")
async def devices():
    s = await get_settings()
    tel = await db.telemetry.find_one({}, sort=[("received_at", -1)])
    out = []
    for key, field, name, unit in SENSORS:
        last = await db.telemetry.find_one({field: {"$ne": None}}, sort=[("received_at", -1)])
        age = (now() - aware(last["received_at"])).total_seconds() if last else None
        bad = await db.telemetry.find_one({field + "_invalid": {"$exists": True}}, sort=[("received_at", -1)])
        cal_key = {"soil_a": "soil_a", "soil_b": "soil_b", "flow": "flow", "tds": "tds", "dht_t": "dht", "dht_h": "dht", "power": "power"}.get(key)
        out.append({"key": key, "name": name, "unit": unit, "value": last.get(field) if last else None,
                    "last_update": aware(last["received_at"]).isoformat() if last else None,
                    "status": "disconnected" if age is None else ("connected" if age < 120 else "stale"),
                    "quality": "invalid_recent" if bad and (not last or bad["received_at"] >= last["received_at"]) else ("ok" if last else "no_data"),
                    "calibration": s["calibration"].get(cal_key, "not_calibrated") if cal_key else "n/a"})
    return {"device_seen": aware(tel["received_at"]).isoformat() if tel else None, "sensors": out,
            "key_configured": bool(device_key()), "mode": s["mode"],
            "recent_commands": [clean(c) for c in await db.commands.find({}, {"_id": 0}).sort("created_at", -1).to_list(10)]}


@router.post("/devices/test")
async def device_test():
    tel = await db.telemetry.find_one({}, sort=[("received_at", -1)])
    if not tel:
        return {"ok": False, "message": "لم يتصل أي جهاز بعد. تأكد من إعداد البرنامج الثابت بعنوان الخادم ومفتاح الجهاز."}
    age = (now() - aware(tel["received_at"])).total_seconds()
    return {"ok": age < 120, "age_s": round(age), "message": "الجهاز متصل" if age < 120 else f"آخر اتصال قبل {age/60:.0f} دقيقة"}
