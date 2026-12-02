"""Shared state helpers: settings, live/replay zone state, runs progress, alerts."""
import hashlib
import os
import uuid
from datetime import datetime, timedelta, timezone

import httpx

from lib import engine
from lib.db import db

DEFAULT_SETTINGS = {
    "_id": "main", "mode": "simulation", "replay_index": None, "sim_speed": 60,
    "daily_budget_l": 100.0, "max_duration_min": 60, "max_volume_l": 60.0, "command_expiry_s": 60,
    "physical_control_enabled": False, "independent_valves": False, "tds_threshold_ppm": None,
    "baseline": None, "pump_power_w": 35.0, "leak_flow_factor": 1.5, "overvolume_factor": 1.2, "site_lat": 24.72, "site_lon": 46.62, "timezone": "Asia/Riyadh",
    "pin_hash": hashlib.sha256(b"1234").hexdigest(),
    "calibration": {"soil_a": "not_calibrated", "soil_b": "not_calibrated", "flow": "not_calibrated",
                    "tds": "not_calibrated", "dht": "not_calibrated"},
    "zones": {"Z01": {"name": "المنطقة A", "plant": "Cynodon dactylon (برمودا)", "area_m2": 5, "root_depth_m": 0.25},
              "Z02": {"name": "المنطقة B", "plant": "Cynodon dactylon (برمودا)", "area_m2": 5, "root_depth_m": 0.25}},
}


def now() -> datetime:
    return datetime.now(timezone.utc)


def aware(dt):
    if dt is None:
        return None
    if isinstance(dt, str):
        dt = datetime.fromisoformat(dt)
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def new_id() -> str:
    return str(uuid.uuid4())


def device_key() -> str:
    return os.environ.get("DEVICE_API_KEY", "")


async def get_settings() -> dict:
    s = await db.settings.find_one({"_id": "main"})
    if not s:
        s = dict(DEFAULT_SETTINGS)
        s["replay_index"] = engine.default_replay_index()
        await db.settings.insert_one(s)
    for k, v in DEFAULT_SETTINGS.items():
        s.setdefault(k, v)
    if s.get("replay_index") is None:
        s["replay_index"] = engine.default_replay_index()
    return s


def public_settings(s: dict) -> dict:
    return {k: v for k, v in s.items() if k not in ("_id", "pin_hash")}


def check_pin(s: dict, pin: str | None) -> bool:
    return bool(pin) and hashlib.sha256(pin.encode()).hexdigest() == s["pin_hash"]


async def log(event: str, detail: dict | None = None, actor: str = "operator"):
    await db.audit.insert_one({"id": new_id(), "event": event, "detail": detail or {}, "actor": actor, "at": now()})


# ---------------- live state ----------------
_weather_cache: dict = {}


async def weather(s: dict) -> dict | None:
    key = (s["site_lat"], s["site_lon"])
    c = _weather_cache.get(key)
    if c and (now() - c["at"]).total_seconds() < 1800:
        return c["data"]
    try:
        async with httpx.AsyncClient(timeout=8) as cl:
            r = await cl.get("https://api.open-meteo.com/v1/forecast", params={
                "latitude": key[0], "longitude": key[1], "hourly": "et0_fao_evapotranspiration,precipitation,temperature_2m",
                "forecast_hours": 12, "timezone": s["timezone"]})
            h = r.json()["hourly"]
        data = {"et0_3h": sum(h["et0_fao_evapotranspiration"][:3]), "et0_12h": sum(h["et0_fao_evapotranspiration"][:12]),
                "rain_3h": sum(h["precipitation"][:3]), "temp_now": h["temperature_2m"][0], "source": "Open-Meteo (توقعات وليست محطة موقع)"}
    except Exception:
        data = None
    _weather_cache[key] = {"at": now(), "data": data}
    return data


async def latest_telemetry() -> dict | None:
    return await db.telemetry.find_one({}, sort=[("received_at", -1)], projection={"_id": 0})


async def live_state(zone: str, s: dict) -> dict | None:
    field = "soil_a_vwc" if zone == "Z01" else "soil_b_vwc"
    other_field = "soil_b_vwc" if zone == "Z01" else "soil_a_vwc"
    t = await db.telemetry.find_one({field: {"$ne": None}}, sort=[("received_at", -1)])
    if not t:
        return None
    age = (now() - aware(t["received_at"])).total_seconds() / 60
    hist = await db.telemetry.find({field: {"$ne": None}, "received_at": {"$gte": now() - timedelta(hours=3)}},
                                   {"_id": 0, field: 1, "received_at": 1}).sort("received_at", 1).to_list(500)
    trend = None
    if len(hist) >= 2:
        dt_h = (aware(hist[-1]["received_at"]) - aware(hist[0]["received_at"])).total_seconds() / 3600
        trend = (hist[-1][field] - hist[0][field]) / dt_h if dt_h > 0.25 else None
    last_run = await db.runs.find_one({"zone_id": zone, "mode": "live", "status": {"$in": ["completed", "awaiting_verification", "verified"]}},
                                      sort=[("ended_at", -1)])
    w = await weather(s)
    p, po = engine.profile(zone), engine.profile("Z02" if zone == "Z01" else "Z01")
    local = now() + timedelta(hours=3)
    st = {"source": "live", "zone": zone, "issued_at": aware(t["received_at"]).isoformat(), "pre_vwc": float(t[field]),
          "sensor_age_min": round(age, 1), "sensor_valid": 0 <= float(t[field]) <= 0.6,
          "pending_or_active": bool(await db.runs.find_one({"zone_id": zone, "status": {"$in": ["awaiting_device", "running"]}})),
          "hours_since_irrigation": (now() - aware(last_run["ended_at"])).total_seconds() / 3600 if last_run else None,
          "trend_vwc_h": trend, "source_remaining_l": None, "unreserved_remaining_l": None,
          "priority_level": int(p["priority_level"]), "other_zone_pre_vwc": t.get(other_field),
          "other_zone_sensor_valid": t.get(other_field) is not None, "other_zone_priority_level": int(po["priority_level"]),
          "forecast_rain_3h_mm": w["rain_3h"] if w else None, "forecast_et0_3h_mm": w["et0_3h"] if w else None,
          "forecast_et0_12h_mm": w["et0_12h"] if w else None, "area_m2": 5.0, "root_depth_m": 0.25,
          "plant_demand_factor": float(p["plant_demand_factor"]), "doy": local.timetuple().tm_yday, "hour_local": local.hour}
    st["missing"] = [k for k in ("trend_vwc_h", "hours_since_irrigation", "forecast_et0_3h_mm", "other_zone_pre_vwc") if st[k] is None]
    return st


async def zone_states(s: dict) -> dict:
    if s["mode"] == "simulation":
        return {z: engine.replay_state(s["replay_index"], z) for z in engine.ZONES}
    return {z: await live_state(z, s) for z in engine.ZONES}


async def budget(s: dict) -> dict:
    start = now().replace(hour=0, minute=0, second=0, microsecond=0)
    runs = await db.runs.find({"created_at": {"$gte": start}, "mode": s["mode"]}).to_list(500)
    consumed = sum(float(r.get("delivered_l") or 0) for r in runs)
    reserved = sum(max(float(r["target_l"]) - float(r.get("delivered_l") or 0), 0) for r in runs if r["status"] in ("awaiting_device", "running"))
    total = float(s["daily_budget_l"])
    return {"budget_l": total, "consumed_l": round(consumed, 2), "reserved_l": round(reserved, 2),
            "remaining_l": round(max(total - consumed - reserved, 0), 2), "basis": "ميزانية يومية مضبوطة — ليست قياس مستوى خزان",
            "measured": s["mode"] == "live"}


async def decisions(s: dict, states: dict, active_zones: set) -> dict:
    exps = await db.experiences.find({"suitable": True}, {"_id": 0}).to_list(200)
    b = await budget(s)
    out = {}
    for z in engine.ZONES:
        st = states.get(z)
        if st and st.get("missing"):
            d = engine.decide(None, z)
            d.update(action="review", label=engine.ACTIONS["review"], timing="بعد مراجعة المشغل",
                     reason="بعض مدخلات النموذج غير متوفرة من الجهاز: " + "، ".join(st["missing"]) + ". لا تشغيل تلقائي.")
        else:
            if st and st["source"] == "live":
                st = {**st, "source_remaining_l": b["remaining_l"], "unreserved_remaining_l": b["remaining_l"]}
            d = engine.decide(st, z, [e for e in exps if e["beneficiary_zone"] == z], b["remaining_l"])
        d["status"] = engine.zone_status(st, z in active_zones)
        out[z] = d
    return out


def priority(states: dict, decs: dict) -> dict | None:
    need = [z for z in engine.ZONES if decs[z]["action"] in ("irrigate_now", "defer", "review") and states.get(z)]
    if not need:
        return None
    need.sort(key=lambda z: (decs[z].get("hours_until_need", 0), states[z]["priority_level"]))
    z = need[0]
    other = [o for o in engine.ZONES if o != z][0]
    reason = f"أُعطيت {engine.ZONE_NAMES[z]} الأولوية لأن رطوبتها "
    if states.get(other):
        reason += f"({states[z]['pre_vwc']*100:.1f}%) " + ("أقل" if states[z]["pre_vwc"] <= states[other]["pre_vwc"] else "أقرب إلى الاحتياج") + f" وتحتاج إلى الري قبل {engine.ZONE_NAMES[other]}."
    else:
        reason += "تحتاج إلى الري."
    return {"zone": z, "name": engine.ZONE_NAMES[z], "reason": reason}


# ---------------- runs ----------------
ACTIVE = ("awaiting_device", "running")
NOMINAL_FLOW = 1.0  # L/min, matches the dataset irrigation profile


def run_energy(r: dict, s: dict) -> tuple[float, bool]:
    """(Wh, measured). Measured only when the ESP32 power meter reported energy for this run."""
    m = r.get("energy_wh_measured")
    if m is not None:
        return round(float(m), 2), True
    return round(float(s["pump_power_w"]) * float(r.get("delivered_l") or 0) / float(r.get("flow_l_min") or NOMINAL_FLOW) / 60, 2), False


async def advance_run(r: dict, s: dict) -> dict:
    """Simulation runs progress on server time x sim_speed; live runs only from device telemetry."""
    if r["mode"] == "simulation" and r["status"] in ACTIVE:
        elapsed_sim_min = (now() - aware(r["created_at"])).total_seconds() * r["sim_speed"] / 60
        ack_delay = 1.0  # simulated device acknowledgement after 1 sim-minute
        if elapsed_sim_min >= ack_delay:
            run_min = elapsed_sim_min - ack_delay
            delivered = min(r["target_l"], run_min * r["flow_l_min"])
            upd = {"status": "running", "delivered_l": round(delivered, 2), "sim_elapsed_min": round(run_min, 2),
                   "started_at": r.get("started_at") or aware(r["created_at"]) + timedelta(seconds=ack_delay * 60 / r["sim_speed"])}
            if delivered >= r["target_l"]:
                upd.update(status="awaiting_verification", ended_at=now(), duration_min=round(r["target_l"] / r["flow_l_min"], 2))
            await db.runs.update_one({"id": r["id"]}, {"$set": upd})
            r.update(upd)
    if r["mode"] == "live" and r["status"] == "awaiting_device":
        if (now() - aware(r["created_at"])).total_seconds() > s["command_expiry_s"]:
            upd = {"status": "failed", "ended_at": now(), "failure": "انتهت صلاحية الأمر دون تأكيد من الجهاز"}
            await db.runs.update_one({"id": r["id"]}, {"$set": upd})
            await db.commands.update_one({"id": r.get("command_id")}, {"$set": {"status": "expired"}})
            r.update(upd)
    if r["status"] == "awaiting_verification":
        await try_verify(r)
    return r


async def try_verify(r: dict):
    horizon = engine.info()["horizon_min"]
    if r["mode"] == "simulation":
        sim_since_end = (now() - aware(r["ended_at"])).total_seconds() * r["sim_speed"] / 60
        r["verify_due_in_sim_min"] = round(max(horizon - r["target_l"] / r["flow_l_min"] - sim_since_end, 0), 1)
        if r["verify_due_in_sim_min"] > 0:
            return
        label = engine.datasets()["labels"].get(r.get("decision_id"))
        matches = r.get("policy_action") == "irrigate" and abs(r.get("policy_volume_l", -1) - r["target_l"]) < 0.01
        if label is not None and matches:
            measured = r["pre_vwc"] + float(label)
            v = {"status": "verified_simulation", "measured_after_vwc": round(measured, 4), "basis": "سجل الاستجابة في بيانات المحاكاة التاريخية",
                 "error": round(measured - r["expected_after_vwc"], 4) if r.get("expected_after_vwc") else None}
        else:
            v = {"status": "unverifiable", "measured_after_vwc": None,
                 "basis": "لا يوجد سجل استجابة مطابق لهذه الكمية في البيانات — لا نستخدم تنبؤ النموذج كدليل تحقق"}
        upd = {"status": "verified" if v["status"] == "verified_simulation" else "completed", "verification": v}
        if v["status"] == "verified_simulation":
            ev = engine.experience_success(r["pre_vwc"], v["measured_after_vwc"], None)
            v["evaluation"] = ev
        await db.runs.update_one({"id": r["id"]}, {"$set": upd})
        r.update(upd)
    else:
        due = aware(r["ended_at"]) + timedelta(minutes=horizon - (r.get("duration_min") or 0))
        r["verify_due_at"] = due.isoformat()
        if now() < due:
            return
        field = "soil_a_vwc" if r["zone_id"] == "Z01" else "soil_b_vwc"
        t = await db.telemetry.find_one({field: {"$ne": None}, "received_at": {"$gte": due}}, sort=[("received_at", 1)])
        if not t:
            return  # still awaiting verification measurements
        measured = float(t[field])
        ok_vol = abs((r.get("delivered_l") or 0) - r["target_l"]) <= 0.2 * r["target_l"]
        v = {"status": "verified_field", "measured_after_vwc": round(measured, 4), "basis": "قياس حساس الرطوبة الميداني",
             "error": round(measured - r["expected_after_vwc"], 4) if r.get("expected_after_vwc") else None,
             "delivery_ok": ok_vol, "evaluation": engine.experience_success(r["pre_vwc"], measured, None)}
        await db.runs.update_one({"id": r["id"]}, {"$set": {"status": "verified", "verification": v}})
        r.update(status="verified", verification=v)


def clean(doc: dict | None) -> dict | None:
    if not doc:
        return doc
    doc = {k: v for k, v in doc.items() if k != "_id"}
    for k, v in list(doc.items()):
        if isinstance(v, datetime):
            doc[k] = aware(v).isoformat()
    return doc
