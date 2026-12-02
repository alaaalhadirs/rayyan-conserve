"""Operator workspace API: dashboard, runs, replay, experiences, alerts, settings, reports."""
import csv
import hashlib
import io
import re
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from lib import engine, notify
from lib.db import db
from lib.state import (ACTIVE, NOMINAL_FLOW, advance_run, aware, budget, check_pin, clean, decisions, get_settings, latest_telemetry, log,
                       new_id, now, priority, public_settings, zone_states)

router = APIRouter()


class RunCreate(BaseModel):
    zone_id: str
    volume_l: float = Field(gt=0)
    pin: str | None = None
    override_review: bool = False


class PinBody(BaseModel):
    pin: str


class ModeBody(BaseModel):
    mode: str
    pin: str


class SeekBody(BaseModel):
    index: int


class SimulateBody(BaseModel):
    zone_id: str
    volume_l: float = Field(ge=0)
    delay_h: float = Field(ge=0, le=12)


class SettingsUpdate(BaseModel):
    pin: str
    daily_budget_l: float | None = None
    max_duration_min: int | None = None
    max_volume_l: float | None = None
    command_expiry_s: int | None = None
    sim_speed: int | None = None
    tds_threshold_ppm: float | None = None
    leak_flow_factor: float | None = Field(default=None, ge=1.1, le=5)
    overvolume_factor: float | None = Field(default=None, ge=1.05, le=3)
    physical_control_enabled: bool | None = None
    independent_valves: bool | None = None
    site_lat: float | None = None
    site_lon: float | None = None
    calibration: dict | None = None
    zones: dict | None = None
    new_pin: str | None = None
    firmware_safety_confirmed: bool = False


class BaselineBody(BaseModel):
    pin: str
    liters_per_day: float | None = Field(default=None, gt=0)
    source: str = "configured"
    note: str = ""
    clear: bool = False


# ---------------- alerts ----------------
async def compute_alerts(s, states, decs, runs) -> list[dict]:
    al = []
    t = now().isoformat()

    def add(key, title, sev, target, why, action):
        al.append({"key": key, "title": title, "severity": sev, "time": t, "target": target, "explanation": why, "action": action})

    for z, st in states.items():
        n = engine.ZONE_NAMES[z]
        if st is None:
            if s["mode"] == "live":
                add(f"nodata-{z}", "لا توجد قراءات رطوبة", "warning", n, "لم يُستقبل أي قياس من حساس الرطوبة لهذه المنطقة.", "تحقق من توصيل الحساس والجهاز.")
            continue
        if not st["sensor_valid"]:
            add(f"invalid-{z}", "قراءة حساس غير صالحة", "critical", n, "القيمة خارج المدى الفيزيائي.", "لا تعتمد على التوصية وافحص الحساس.")
        if st["sensor_age_min"] > engine.STALE_MIN:
            add(f"stale-{z}", "بيانات غير محدثة", "warning", n, f"آخر قراءة قبل {st['sensor_age_min']:.0f} دقيقة.", "تحقق من اتصال الجهاز.")
        if st["pre_vwc"] < engine.MIN_VWC:
            add(f"low-{z}", "رطوبة منخفضة", "critical", n, f"الرطوبة {st['pre_vwc']*100:.1f}% أقل من حد الاحتياج 10%.", "راجع توصية الري لهذه المنطقة.")
        if st["pre_vwc"] > 0.30:
            add(f"over-{z}", "ري زائد: هدر مياه", "warning", n, "الرطوبة أعلى من 30%.", "أوقف أي ري مجدول وافحص التسرب.")
        if st.get("trend_vwc_h") is not None and st["trend_vwc_h"] < -0.005:
            add(f"fastdry-{z}", "جفاف سريع", "warning", n, "انخفاض الرطوبة أسرع من 0.5% بالساعة.", "افحص الحرارة أو احتمال تسرب.")
        if decs[z].get("ood"):
            add(f"ood-{z}", "مدخلات خارج نطاق النموذج", "warning", n, "بعض المدخلات خارج نطاق بيانات التدريب.", "راجع التوصية يدويًا؛ التنفيذ التلقائي معطّل.")
    for r in runs:
        n = engine.ZONE_NAMES.get(r["zone_id"], r["zone_id"])
        if r["status"] == "failed":
            add(f"fail-{r['id']}", "تعذر تنفيذ الري", "critical", n, r.get("failure", ""), "تحقق من اتصال الجهاز وأعد المحاولة.")
        if r.get("no_flow"):
            add(f"noflow-{r['id']}", "المضخة تعمل دون تدفق", "critical", n, "أبلغ الجهاز عن تشغيل المضخة مع تدفق صفري.", "أوقف المضخة وافحص الخط والمصدر.")
    tel = await latest_telemetry()
    if tel and s["tds_threshold_ppm"] and tel.get("tds_ppm") and tel["tds_ppm"] > s["tds_threshold_ppm"]:
        add("tds", "تجاوز حد TDS", "warning", "جودة المياه", f"TDS = {tel['tds_ppm']:.0f} ppm أعلى من الحد المضبوط.", "راجع مصدر المياه؛ TDS وحده لا يحدد صلاحية الماء.")
    for lk in await db.leaks.find({"resolved": False}, {"_id": 0}).sort("at", -1).to_list(20):
        add(f"leak-{lk['id']}", lk["title"], "critical", lk["target"], lk["explanation"] + " أُرسل أمر إيقاف تلقائي للمضخة.",
            "افحص الأنابيب والصمامات والرشاشات، ثم أغلق الحادثة من صفحة التقارير.")
    b = await budget(s)
    if b["remaining_l"] <= 0:
        add("budget", "نفاد ميزانية المياه اليومية", "warning", "النظام", "الميزانية المضبوطة لليوم استُهلكت.", "راجع الميزانية في الإعدادات.")
    for x in await db.test_alerts.find({"resolved": False}, {"_id": 0}).to_list(20):
        al.append({**x, "test": True})
    acks = {a["key"] async for a in db.alert_acks.find({}, {"key": 1})}
    for a in al:
        a["status"] = "acknowledged" if a["key"] in acks else "active"
    order = {"critical": 0, "warning": 1, "info": 2}
    return sorted(al, key=lambda a: (a["status"] != "active", order[a["severity"]]))


# ---------------- dashboard ----------------
@router.get("/dashboard")
async def dashboard():
    s = await get_settings()
    runs = await db.runs.find({}, {"_id": 0}).sort("created_at", -1).to_list(20)
    runs = [await advance_run(r, s) for r in runs]
    active = [r for r in runs if r["status"] in ACTIVE]
    states = await zone_states(s)
    decs = await decisions(s, states, {r["zone_id"] for r in active})
    tel = await latest_telemetry()
    device_age = (now() - aware(tel["received_at"])).total_seconds() if tel else None
    focus = next((r for r in runs if r["mode"] == s["mode"]), None)
    alerts = await compute_alerts(s, states, decs, runs)
    hist = await db.history.find({}, {"_id": 0}).sort("at", -1).to_list(8)
    rp = engine.datasets()["replay"]
    return {
        "mode": s["mode"], "physical_control_enabled": s["physical_control_enabled"], "independent_valves": s["independent_valves"],
        "device": {"connected": device_age is not None and device_age < 120, "last_seen_s": device_age},
        "zones": [{"id": z, "name": engine.ZONE_NAMES[z], "state": states[z], "decision": decs[z]} for z in engine.ZONES],
        "priority": priority(states, decs), "run": clean(focus), "water": await water_summary(s),
        "alerts": alerts[:6], "alert_count": len([a for a in alerts if a["status"] == "active"]),
        "history": [clean(h) for h in hist], "share_offer": await share_offer(),
        "replay": {"index": s["replay_index"], "total": len(rp), "issued_at": rp.iloc[s["replay_index"]]["issued_at"].isoformat()},
        "sim_speed": s["sim_speed"], "horizon_min": engine.info()["horizon_min"],
        "pump": {"flow_l_min": NOMINAL_FLOW},
        "leaks": [{"id": x["id"], "zone_id": x["zone_id"], "title": x["title"]} for x in await db.leaks.find({"resolved": False}, {"_id": 0}).to_list(20)],
    }


def local_day_start(s):
    tz = ZoneInfo(s.get("timezone") or "UTC")
    return datetime.now(tz).replace(hour=0, minute=0, second=0, microsecond=0)



async def water_summary(s):
    b = await budget(s)
    base = s.get("baseline")
    savings = {"status": "unavailable", "message": "لم يتم تحديد خط أساس للمقارنة بعد."}
    if base and base.get("liters_per_day"):
        start = now().replace(hour=0, minute=0, second=0, microsecond=0)
        rows = await db.runs.find({"created_at": {"$gte": start}, "mode": s["mode"]}).to_list(500)
        used = sum(float(r.get("delivered_l") or 0) for r in rows)
        sv = base["liters_per_day"] - used
        savings = {"status": "simulated" if s["mode"] == "simulation" else "measured", "baseline_l": base["liters_per_day"],
                   "used_l": round(used, 2), "saved_l": round(sv, 2), "saved_pct": round(sv / base["liters_per_day"] * 100, 1),
                   "message": "مقارنة يومية مع خط أساس " + ("مضبوط يدويًا" if base["source"] == "configured" else "مستورد") +
                              (" — نتائج محاكاة وليست قياسًا" if s["mode"] == "simulation" else " — استهلاك مقاس")}
    avoided = await db.history.count_documents({"type": "deferred"})
    return {**b, "savings": savings, "avoided_events": avoided}


# ---------------- runs ----------------
@router.post("/runs")
async def create_run(body: RunCreate):
    s = await get_settings()
    if body.zone_id not in engine.ZONES:
        raise HTTPException(404, "منطقة غير معروفة")
    if await db.runs.find_one({"status": {"$in": list(ACTIVE)}}):
        raise HTTPException(409, "توجد عملية ري جارية بالفعل (مضخة مشتركة واحدة).")
    if body.volume_l > s["max_volume_l"]:
        raise HTTPException(400, f"الكمية تتجاوز الحد الأقصى المسموح ({s['max_volume_l']:g} لتر).")
    states = await zone_states(s)
    decs = await decisions(s, states, set())
    d = decs[body.zone_id]
    if d["action"] == "insufficient":
        raise HTTPException(400, "لا يمكن التنفيذ: بيانات الحساس غير كافية.")
    if d["action"] == "review" and not body.override_review:
        raise HTTPException(400, "التوصية تحتاج مراجعة المشغل؛ أكّد المراجعة أولًا.")
    st = states[body.zone_id]
    flow = 1.0
    if body.volume_l / flow > s["max_duration_min"]:
        raise HTTPException(400, "المدة المتوقعة تتجاوز الحد الأقصى للري.")
    if s["mode"] == "live":
        if not s["physical_control_enabled"]:
            raise HTTPException(403, "التحكم الفعلي معطّل حتى اكتمال اختبارات السلامة في البرنامج الثابت والعتاد.")
        if not check_pin(s, body.pin):
            raise HTTPException(401, "رمز التشغيل غير صحيح.")
    expected = None
    if st and not st.get("missing") and all(st.get(k) is not None for k in ("pre_vwc", "trend_vwc_h", "hours_since_irrigation", "forecast_rain_3h_mm")):
        f = engine.build_features(st, body.volume_l)
        expected = None if engine.out_of_range(f) else round(st["pre_vwc"] + engine.predict(f), 4)
    run = {"id": new_id(), "zone_id": body.zone_id, "mode": s["mode"], "target_l": body.volume_l, "delivered_l": 0.0,
           "flow_l_min": flow, "created_at": now(), "status": "awaiting_device", "pre_vwc": st["pre_vwc"],
           "expected_after_vwc": expected, "decision_action": d["action"], "decision_id": st.get("decision_id"),
           "policy_action": st.get("policy_action"), "policy_volume_l": st.get("policy_volume_l"),
           "progress_basis": "simulated_flow" if s["mode"] == "simulation" else "measured_flow",
           "shared_pump": not s["independent_valves"], "sim_speed": s["sim_speed"]}
    if s["mode"] == "live":
        cmd = {"id": new_id(), "type": "start", "zone_id": body.zone_id, "volume_l": body.volume_l,
               "max_duration_min": s["max_duration_min"], "status": "pending", "created_at": now(),
               "expires_at": now() + timedelta(seconds=s["command_expiry_s"]), "run_id": run["id"]}
        await db.commands.insert_one(cmd)
        run["command_id"] = cmd["id"]
    await db.runs.insert_one(run)
    await db.history.insert_one({"id": new_id(), "type": "run_started", "zone": body.zone_id, "mode": s["mode"], "at": now(),
                                 "text": f"طلب ري {engine.ZONE_NAMES[body.zone_id]} — {body.volume_l:g} لتر" + (" (محاكاة)" if s["mode"] == "simulation" else "")})
    await log("run_requested", {"run_id": run["id"], "mode": s["mode"], "volume_l": body.volume_l})
    return clean(run)


@router.post("/runs/{run_id}/stop")
async def stop_run(run_id: str):
    r = await db.runs.find_one({"id": run_id})
    if not r:
        raise HTTPException(404, "العملية غير موجودة")
    s = await get_settings()
    r = await advance_run(r, s)
    if r["status"] not in ACTIVE:
        raise HTTPException(400, "العملية ليست قيد التنفيذ")
    if r["mode"] == "live":
        await db.commands.insert_one({"id": new_id(), "type": "stop", "run_id": run_id, "status": "pending", "created_at": now(),
                                      "expires_at": now() + timedelta(seconds=s["command_expiry_s"])})
    await db.runs.update_one({"id": run_id}, {"$set": {"status": "stopped", "ended_at": now()}})
    await db.history.insert_one({"id": new_id(), "type": "run_stopped", "zone": r["zone_id"], "at": now(),
                                 "text": f"إيقاف ري {engine.ZONE_NAMES[r['zone_id']]} بعد {r.get('delivered_l', 0):.1f} لتر"})
    await log("run_stopped", {"run_id": run_id})
    return clean(await db.runs.find_one({"id": run_id}))


@router.post("/runs/emergency-stop")
async def emergency_stop():
    rs = await db.runs.find({"status": {"$in": list(ACTIVE)}}).to_list(10)
    await db.commands.insert_one({"id": new_id(), "type": "emergency_stop", "status": "pending", "created_at": now(),
                                  "expires_at": now() + timedelta(minutes=10)})
    for r in rs:
        await db.runs.update_one({"id": r["id"]}, {"$set": {"status": "emergency_stopped", "ended_at": now()}})
    await db.history.insert_one({"id": new_id(), "type": "emergency", "at": now(), "text": "إيقاف طارئ من لوحة التشغيل"})
    await log("emergency_stop", {"runs": [r["id"] for r in rs]})
    return {"stopped": len(rs), "note": "الإيقاف من الويب لا يغني عن وسائل الأمان المحلية في الجهاز."}


@router.post("/decisions/{zone_id}/accept-defer")
async def accept_defer(zone_id: str):
    s = await get_settings()
    decs = await decisions(s, await zone_states(s), set())
    d = decs.get(zone_id)
    if not d or d["action"] not in ("defer", "monitor", "no_need"):
        raise HTTPException(400, "لا توجد توصية تأجيل لهذه المنطقة")
    await db.history.insert_one({"id": new_id(), "type": "deferred", "zone": zone_id, "at": now(), "mode": s["mode"],
                                 "text": f"اعتماد «{d['label']}» لـ {engine.ZONE_NAMES[zone_id]}"})
    return {"ok": True}


@router.get("/runs")
async def list_runs(limit: int = 50):
    return [clean(r) for r in await db.runs.find({}, {"_id": 0}).sort("created_at", -1).to_list(limit)]


# ---------------- simulation & replay ----------------
@router.post("/simulate")
async def simulate(body: SimulateBody):
    """Predictive what-if (never sends a hardware command)."""
    s = await get_settings()
    st = (await zone_states(s))[body.zone_id]
    if not st or st.get("missing"):
        raise HTTPException(400, "بيانات غير كافية لتشغيل المحاكاة")
    f = engine.build_features(st, max(body.volume_l, 9.5), body.delay_h)
    before = f["pre_vwc"]
    ood = engine.out_of_range(f) if body.volume_l > 0 else []
    after = before if body.volume_l == 0 else (None if ood else before + engine.predict(f))
    d = (await decisions(s, {body.zone_id: st, **{z: None for z in engine.ZONES if z != body.zone_id}}, set()))[body.zone_id]
    pts = [{"t_min": 0, "vwc": round(st["pre_vwc"], 4), "label": "الآن"}]
    if body.delay_h:
        pts.append({"t_min": body.delay_h * 60, "vwc": round(before, 4), "label": "بداية الري"})
    if body.volume_l > 0 and after is not None:
        pts.append({"t_min": body.delay_h * 60 + engine.info()["horizon_min"], "vwc": round(after, 4), "label": "أفق التنبؤ"})
    return {"zone_id": body.zone_id, "initial_vwc": st["pre_vwc"], "before_vwc": round(before, 4),
            "after_vwc": round(after, 4) if after is not None else None, "volume_l": body.volume_l,
            "duration_min": f["planned_duration_min"] if body.volume_l else 0, "delay_h": body.delay_h,
            "safe": before >= engine.MIN_VWC, "ood": ood, "points": pts, "horizon_min": engine.info()["horizon_min"],
            "recommendation": {"action": d["action"], "label": d["label"], "volume_l": d["volume_l"], "delay_h": d["delay_h"],
                               "after_vwc": d["expected_after_vwc"]},
            "limitations": ["تنبؤ النموذج صالح لأفق الاستجابة فقط (~2.8 ساعة) ولا يُمدّ إلى 24 ساعة.",
                            "النموذج مدرّب على بيانات محاكاة لمساحة 5 م² وعمق جذور 0.25 م.",
                            "المحاكاة لا ترسل أي أمر للمضخة."]}


@router.get("/replay")
async def replay(start: int | None = None, count: int = 48):
    s = await get_settings()
    rp = engine.datasets()["replay"]
    start = s["replay_index"] - count + 1 if start is None else start
    start = max(0, min(start, len(rp) - count))
    sub = rp.iloc[start:start + count]
    return {"label": "إعادة تشغيل بيانات تاريخية محاكاة (قسم الاختبار 2025) — ليست قياسًا حيًا ولا تنبؤًا", "index": s["replay_index"],
            "points": [{"i": int(i), "t": r.issued_at.isoformat(), "a": round(float(r.z01_pre_vwc), 4), "b": round(float(r.z02_pre_vwc), 4),
                        "a_action": r.z01_policy_action, "b_action": r.z02_policy_action} for i, r in sub.iterrows()]}


@router.post("/replay/seek")
async def replay_seek(body: SeekBody):
    rp = engine.datasets()["replay"]
    idx = max(0, min(body.index, len(rp) - 1))
    await db.settings.update_one({"_id": "main"}, {"$set": {"replay_index": idx}})
    return {"index": idx, "issued_at": rp.iloc[idx]["issued_at"].isoformat()}


# ---------------- experiences ----------------
async def ensure_seed():
    seed = engine.seed_experience()
    if seed and not await db.experiences.find_one({"key": seed["key"]}):
        await db.experiences.insert_one({**seed, "id": new_id(), "created_at": now()})


async def share_offer():
    for e in await db.experiences.find({"source_zone": "Z01", "kind": "original", "suitable": True}, {"_id": 0}).to_list(20):
        if await db.experiences.find_one({"derived_from": e["id"], "beneficiary_zone": "Z02"}):
            continue
        d = await db.share_dismissals.find_one({"experience_id": e["id"]})
        if d and now() - aware(d["at"]) < timedelta(hours=1):
            continue
        return {"experience": clean(e), "target_zone": "Z02",
                "message": "تود المنطقة A مشاركة تجربة ري ناجحة مع المنطقة B، حيث حافظت على رطوبة التربة لمدة 24 ساعة بعد آخر عملية ري."}
    return None


@router.post("/experiences/share-offer/later")
async def share_later():
    o = await share_offer()
    if o:
        await db.share_dismissals.update_one({"experience_id": o["experience"]["id"]},
                                             {"$set": {"experience_id": o["experience"]["id"], "at": now()}}, upsert=True)
    return {"ok": True}


@router.post("/experiences/{exp_id}/simulate")
async def experience_simulate(exp_id: str, target_zone: str = "Z02"):
    e = await db.experiences.find_one({"id": exp_id}, {"_id": 0})
    if not e:
        raise HTTPException(404, "التجربة غير موجودة")
    s = await get_settings()
    st = (await zone_states(s))[target_zone]
    if not st or st.get("missing"):
        raise HTTPException(400, "بيانات المنطقة المستفيدة غير كافية")
    vol = e["strategy"]["volume_l"]
    f = engine.build_features(st, vol)
    ood = engine.out_of_range(f)
    after = None if ood else round(st["pre_vwc"] + engine.predict(f), 4)
    comp = [
        {"name": "الرطوبة الابتدائية", "source": e["initial_vwc"], "target": round(st["pre_vwc"], 4), "unit": "vwc",
         "similar": abs(e["initial_vwc"] - st["pre_vwc"]) <= 0.01},
        {"name": "معدل تغير الرطوبة (بالساعة)", "source": e["conditions"]["trend_vwc_h"], "target": round(st["trend_vwc_h"], 5), "unit": "vwc/h",
         "similar": abs(e["conditions"]["trend_vwc_h"] - st["trend_vwc_h"]) <= 0.002},
        {"name": "التبخر-نتح المتوقع 12 ساعة", "source": e["conditions"]["et0_12h_mm"], "target": round(st["forecast_et0_12h_mm"], 2), "unit": "mm",
         "similar": abs(e["conditions"]["et0_12h_mm"] - st["forecast_et0_12h_mm"]) <= 2.5},
        {"name": "معامل احتياج النبات", "source": float(engine.profile(e["source_zone"])["plant_demand_factor"]),
         "target": st["plant_demand_factor"], "unit": "", "similar": True},
    ]
    p = engine.profile(target_zone)
    rec = (await decisions(s, {target_zone: st, **{z: None for z in engine.ZONES if z != target_zone}}, set()))[target_zone]
    crit = [
        {"name": "النموذج يعمل ضمن نطاق التدريب", "pass": not ood},
        {"name": "الرطوبة المتوقعة ضمن النطاق (حد الاحتياج – السعة الحقلية)", "pass": after is not None and p["trigger_vwc"] <= after <= p["field_capacity_vwc"]},
        {"name": "لا تتجاوز الكمية حد السلامة", "pass": vol <= s["max_volume_l"]},
        {"name": "ظروف المنطقتين متقاربة (3 من 4 على الأقل)", "pass": sum(c["similar"] for c in comp) >= 3},
    ]
    need = st["pre_vwc"] < p["trigger_vwc"]
    saving = None
    if rec.get("volume_l") and rec["action"] in ("irrigate_now", "defer") and vol < rec["volume_l"]:
        saving = round(rec["volume_l"] - vol, 1)
    return {"experience": e, "target_zone": target_zone, "target_state": {"pre_vwc": st["pre_vwc"], "issued_at": st["issued_at"]},
            "comparison": comp, "expected_after_vwc": after, "volume_l": vol, "ood": ood, "criteria": crit,
            "passed": all(c["pass"] for c in crit), "target_needs_irrigation": need,
            "current_recommendation": {"label": rec["label"], "volume_l": rec["volume_l"]}, "potential_saving_l": saving,
            "limitations": ["التقييم مبني على تنبؤ النموذج (محاكاة) وليس قياسًا ميدانيًا.",
                            "لا يتنبأ النموذج بالرطوبة بعد 24 ساعة؛ الاستمرارية تُتحقق لاحقًا بالقياس.",
                            "النجاح غير مضمون؛ يتطلب التحقق الميداني في وضع التشغيل الفعلي."]}


@router.post("/experiences/{exp_id}/adopt")
async def experience_adopt(exp_id: str, target_zone: str = "Z02"):
    ev = await experience_simulate(exp_id, target_zone)
    if not ev["passed"]:
        raise HTTPException(400, "لم تستوفِ التجربة معايير النجاح؛ لم تُحفظ.")
    e = ev["experience"]
    key = f"share-{e['id']}-{target_zone}"
    if await db.experiences.find_one({"key": key}):
        raise HTTPException(409, "هذه التجربة محفوظة مسبقًا للمنطقة المستفيدة.")
    s = await get_settings()
    doc = {"id": new_id(), "key": key, "kind": "shared", "derived_from": e["id"], "source_zone": e["source_zone"],
           "beneficiary_zone": target_zone, "strategy": e["strategy"], "initial_vwc": round(ev["target_state"]["pre_vwc"], 4),
           "after_vwc": ev["expected_after_vwc"], "after_24h_vwc": None, "conditions": e["conditions"],
           "verification": "simulation" if s["mode"] == "simulation" else "simulation_pending_field",
           "basis": "تم التحقق بالمحاكاة (تنبؤ النموذج) — بانتظار تحقق ميداني", "evaluation": {"criteria": ev["criteria"], "passed": True},
           "suitable": True, "date": now().isoformat(), "created_at": now()}
    await db.experiences.insert_one(doc)
    await db.history.insert_one({"id": new_id(), "type": "experience", "at": now(),
                                 "text": f"تجربة ناجحة من {engine.ZONE_NAMES[e['source_zone']]} إلى {engine.ZONE_NAMES[target_zone]} — حُفظت في الذاكرة"})
    return clean(doc)


@router.get("/memory")
async def memory():
    return [clean(e) for e in await db.experiences.find({}, {"_id": 0}).sort("created_at", -1).to_list(200)]


# ---------------- alerts ----------------
@router.get("/alerts")
async def alerts():
    s = await get_settings()
    runs = await db.runs.find({}, {"_id": 0}).sort("created_at", -1).to_list(20)
    states = await zone_states(s)
    decs = await decisions(s, states, set())
    return await compute_alerts(s, states, decs, runs)


TEST_SCENARIOS = {
    "no_flow": ("المضخة تعمل دون تدفق", "critical", "النظام", "سيناريو اختبار: المضخة شغالة والتدفق صفر.", "أوقف المضخة وافحص الخط."),
    "disconnect": ("انقطاع الجهاز أثناء الري", "critical", "الجهاز", "سيناريو اختبار: فقد الاتصال أثناء عملية ري.", "يجب أن يوقف البرنامج الثابت المضخة محليًا."),
    "excess_volume": ("استهلاك أكبر من المخطط", "critical", "المنطقة A", "سيناريو اختبار: الماء المضخوخ تجاوز 120% من الهدف.", "افحص التسرب."),
    "abnormal_response": ("استجابة رطوبة غير طبيعية", "warning", "المنطقة B", "سيناريو اختبار: لم ترتفع الرطوبة بعد الري.", "افحص الانسداد أو الصمام."),
    "tds": ("تجاوز حد TDS", "warning", "جودة المياه", "سيناريو اختبار: قراءة TDS فوق الحد المضبوط.", "راجع مصدر المياه."),
}


@router.post("/alerts/test/{scenario}")
async def alert_test(scenario: str):
    if scenario not in TEST_SCENARIOS:
        raise HTTPException(404, "سيناريو غير معروف")
    t, sev, tgt, why, act = TEST_SCENARIOS[scenario]
    a = {"key": f"test-{scenario}-{new_id()[:6]}", "title": f"[اختبار] {t}", "severity": sev, "time": now().isoformat(),
         "target": tgt, "explanation": why, "action": act, "resolved": False}
    await db.test_alerts.insert_one(dict(a))
    return a


@router.post("/alerts/{key}/ack")
async def alert_ack(key: str):
    await db.alert_acks.update_one({"key": key}, {"$set": {"key": key, "at": now()}}, upsert=True)
    await db.test_alerts.update_one({"key": key}, {"$set": {"resolved": True}})
    return {"ok": True}


# ---------------- settings ----------------
@router.get("/settings")
async def settings_get():
    return public_settings(await get_settings())


@router.post("/settings/verify-pin")
async def verify_pin(body: PinBody):
    return {"ok": check_pin(await get_settings(), body.pin)}


@router.put("/settings")
async def settings_put(body: SettingsUpdate):
    s = await get_settings()
    if not check_pin(s, body.pin):
        raise HTTPException(401, "رمز التشغيل غير صحيح.")
    upd = {k: v for k, v in body.model_dump(exclude={"pin", "new_pin", "firmware_safety_confirmed"}).items() if v is not None}
    if body.physical_control_enabled and not body.firmware_safety_confirmed:
        raise HTTPException(400, "تفعيل التحكم الفعلي يتطلب تأكيد اكتمال اختبارات السلامة المحلية في البرنامج الثابت.")
    if body.new_pin:
        if len(body.new_pin) < 4:
            raise HTTPException(400, "الرمز يجب أن يكون 4 أرقام على الأقل")
        upd["pin_hash"] = hashlib.sha256(body.new_pin.encode()).hexdigest()
    await db.settings.update_one({"_id": "main"}, {"$set": upd})
    await log("settings_changed", {"fields": [k for k in upd if k != "pin_hash"]})
    return public_settings(await get_settings())


@router.post("/settings/mode")
async def set_mode(body: ModeBody):
    s = await get_settings()
    if body.mode not in ("simulation", "live"):
        raise HTTPException(400, "وضع غير معروف")
    if not check_pin(s, body.pin):
        raise HTTPException(401, "رمز التشغيل غير صحيح.")
    if await db.runs.find_one({"status": {"$in": list(ACTIVE)}}):
        raise HTTPException(409, "لا يمكن تغيير الوضع أثناء عملية ري.")
    await db.settings.update_one({"_id": "main"}, {"$set": {"mode": body.mode}})
    await log("mode_changed", {"mode": body.mode})
    return {"mode": body.mode}


@router.post("/settings/baseline")
async def set_baseline(body: BaselineBody):
    s = await get_settings()
    if not check_pin(s, body.pin):
        raise HTTPException(401, "رمز التشغيل غير صحيح.")
    val = None if body.clear else {"liters_per_day": body.liters_per_day, "source": body.source, "note": body.note, "set_at": now().isoformat()}
    if not body.clear and not body.liters_per_day:
        raise HTTPException(400, "أدخل استهلاك خط الأساس اليومي")
    await db.settings.update_one({"_id": "main"}, {"$set": {"baseline": val}})
    return {"baseline": val}


# ---------------- reports ----------------
async def report_data(days: int):
    s = await get_settings()
    since = now() - timedelta(days=days)
    runs = await db.runs.find({"created_at": {"$gte": since}}, {"_id": 0}).sort("created_at", -1).to_list(2000)
    done = [r for r in runs if (r.get("delivered_l") or 0) > 0]
    total = sum(r["delivered_l"] for r in done)
    by_mode = {m: round(sum(r["delivered_l"] for r in done if r["mode"] == m), 2) for m in ("simulation", "live")}
    verified = [r for r in runs if r.get("verification", {}).get("measured_after_vwc") is not None]
    rp = engine.datasets()["replay"]
    sub = rp[(rp.index <= s["replay_index"])].tail(days * 24)
    in_range = {z: round(float(((sub[f"{z.lower()}_pre_vwc"] >= 0.105) & (sub[f"{z.lower()}_pre_vwc"] <= 0.15)).mean() * 100), 1) for z in engine.ZONES}
    defers = await db.history.find({"type": "deferred", "at": {"$gte": since}}, {"_id": 0}).sort("at", -1).to_list(200)
    exps = await db.experiences.count_documents({})
    base = s.get("baseline")
    return {"days": days, "total_l": round(total, 2), "by_mode": by_mode, "operations": len(done),
            "avg_volume_l": round(total / len(done), 2) if done else None,
            "avg_duration_min": round(sum(r.get("duration_min") or r["delivered_l"] / r["flow_l_min"] for r in done) / len(done), 1) if done else None,
            "time_in_range_pct": in_range, "time_in_range_basis": "من إعادة تشغيل البيانات التاريخية المحاكاة حتى نقطة الإعادة الحالية",
            "postponements": [clean(d) for d in defers],
            "predicted_vs_measured": [{"zone": r["zone_id"], "expected": r.get("expected_after_vwc"), "measured": r["verification"]["measured_after_vwc"],
                                       "basis": r["verification"]["basis"], "at": aware(r["created_at"]).isoformat()} for r in verified],
            "experiences": exps, "abnormal": [clean(r) for r in runs if r["status"] in ("failed", "emergency_stopped", "leak_stopped") or r.get("no_flow")],
            "baseline": base,
            "savings": None if not base else {"baseline_l": base["liters_per_day"] * days, "used_l": round(total, 2),
                                              "saved_l": round(base["liters_per_day"] * days - total, 2),
                                              "label": "محاكاة" if by_mode["live"] == 0 else "مقاس/مختلط"},
            "zone_attribution_note": "المضخة مشتركة: نسب الاستهلاك للمناطق مبني على المنطقة المطلوبة في الأمر وليس عداد مستقل لكل منطقة.",
            "runs": [clean(r) for r in runs]}


@router.get("/reports/weekly")
async def reports_weekly(days: int = 7, mode: str | None = None):
    """Per-day, per-zone water (L) for the last `days` local days."""
    s = await get_settings()
    days = max(1, min(days, 31))
    mode = mode if mode in ("simulation", "live") else s["mode"]
    tz = ZoneInfo(s.get("timezone") or "UTC")
    start = local_day_start(s) - timedelta(days=days - 1)
    rows = await db.runs.find({"created_at": {"$gte": start}, "mode": mode}, {"_id": 0}).to_list(5000)
    keys = [(start + timedelta(days=i)).strftime("%Y-%m-%d") for i in range(days)]
    out = {k: {"date": k, **{f"{z}_l": 0.0 for z in engine.ZONES}} for k in keys}
    price = s.get("water_price_sar_m3")
    for r in rows:
        k = aware(r["created_at"]).astimezone(tz).strftime("%Y-%m-%d")
        if k not in out or r["zone_id"] not in engine.ZONES:
            continue
        out[k][f"{r['zone_id']}_l"] = round(out[k][f"{r['zone_id']}_l"] + float(r.get("delivered_l") or 0), 2)
    return {"mode": mode, "days": list(out.values()),
            "totals": {z: {"water_l": round(sum(d[f"{z}_l"] for d in out.values()), 2)} for z in engine.ZONES},
            "price_sar_m3": price,
            "costs": None if price is None else {
                "days": [{"date": d["date"], **{f"{z}_sar": round(d[f"{z}_l"] / 1000 * price, 3) for z in engine.ZONES}} for d in out.values()],
                "totals": {z: round(sum(d[f"{z}_l"] for d in out.values()) / 1000 * price, 2) for z in engine.ZONES}},
            "cost_basis": None if price is None else ("تكلفة تقديرية لمياه محاكاة" if mode == "simulation" else "تكلفة محسوبة من التدفق المقاس") + f" بسعر {price:g} ريال/م³",
            "water_basis": "قيم محاكاة وليست استهلاكًا مقاسًا" if mode == "simulation" else "من عداد التدفق في الجهاز",
            "zone_note": "المضخة مشتركة: الاستهلاك يُنسب للمنطقة المطلوبة في الأمر."}


class AlertSettingsBody(BaseModel):
    pin: str
    alert_phones: list[str] = Field(default_factory=list, max_length=10)
    water_price_sar_m3: float | None = Field(default=None, ge=0, le=1000)
    sms_from_number: str = Field(default="", max_length=20)
    whatsapp_enabled: bool = True
    whatsapp_from: str = Field(default="", max_length=20)
    whatsapp_content_sid: str = Field(default="", max_length=40)


SENDER_RE = re.compile(r"^(\+[1-9]\d{7,14}|[A-Za-z0-9 ]{1,11})$")
PHONE_RE = re.compile(r"^\+[1-9]\d{7,14}$")


@router.put("/settings/alerts")
async def alerts_settings(body: AlertSettingsBody):
    s = await get_settings()
    if not check_pin(s, body.pin):
        raise HTTPException(401, "رمز التشغيل غير صحيح.")
    phones = []
    for p in body.alert_phones:
        p = re.sub(r"[\s\-()]", "", p)
        if p.startswith("00"):
            p = "+" + p[2:]
        elif p.startswith("05") and len(p) == 10:  # Saudi local mobile format
            p = "+966" + p[1:]
        if not PHONE_RE.match(p):
            raise HTTPException(400, f"رقم غير صالح: {p} — استخدم الصيغة الدولية مثل ‎+9665XXXXXXXX")
        if p not in phones:
            phones.append(p)
    frm = re.sub(r"[\s\-()]", "", body.sms_from_number) if body.sms_from_number.strip().startswith(("+", "0")) else body.sms_from_number.strip()
    if frm.startswith("00"):
        frm = "+" + frm[2:]
    if frm and not SENDER_RE.match(frm):
        raise HTTPException(400, "رقم المُرسِل غير صالح: استخدم الصيغة الدولية ‎+XXXXXXXX أو اسم مرسل حتى 11 حرفًا إنجليزيًا.")
    wa = re.sub(r"[\s\-()]", "", body.whatsapp_from)
    if wa.startswith("00"):
        wa = "+" + wa[2:]
    if body.whatsapp_content_sid and not re.match(r"^HX[0-9a-fA-F]{32}$", body.whatsapp_content_sid.strip()):
        raise HTTPException(400, "معرّف القالب غير صالح: يبدأ بـ HX ويليه 32 حرفًا.")
    body.whatsapp_content_sid = body.whatsapp_content_sid.strip()
    if wa and not PHONE_RE.match(wa):
        raise HTTPException(400, "رقم واتساب المُرسِل غير صالح: استخدم الصيغة الدولية ‎+XXXXXXXX.")
    await db.settings.update_one({"_id": "main"}, {"$set": {"alert_phones": phones, "water_price_sar_m3": body.water_price_sar_m3, "sms_from_number": frm,
                                                            "whatsapp_enabled": body.whatsapp_enabled, "whatsapp_from": wa,
                                                            "whatsapp_content_sid": body.whatsapp_content_sid}})
    await log("alert_settings_changed", {"phones": len(phones), "price_set": body.water_price_sar_m3 is not None})
    return {"alert_phones": phones, "water_price_sar_m3": body.water_price_sar_m3, "sms_from_number": frm, "whatsapp_enabled": body.whatsapp_enabled, "whatsapp_from": wa, "whatsapp_content_sid": body.whatsapp_content_sid}


@router.get("/notifications")
async def notifications(limit: int = 20):
    rows = await db.notifications.find({}, {"_id": 0}).sort("at", -1).to_list(max(1, min(limit, 100)))
    s = await get_settings()
    return {"configured": notify.configured(s), "sender_source": "settings" if s.get("sms_from_number") else ("secret" if notify.sender() else "none"),
            "whatsapp_sender": notify.wa_sender(s), "whatsapp_sandbox": notify.wa_sender(s) == notify.WA_SANDBOX,
            "items": [clean(r) for r in rows]}


@router.post("/notifications/test")
async def notifications_test(body: PinBody):
    s = await get_settings()
    if not check_pin(s, body.pin):
        raise HTTPException(401, "رمز التشغيل غير صحيح.")
    if not s.get("alert_phones"):
        raise HTTPException(400, "أضف رقم جوال واحدًا على الأقل.")
    return {"configured": notify.configured(s), "results": await notify.notify_all("test", "ريّان: رسالة اختبار لتنبيهات التسرب. إذا وصلتك فالتنبيهات تعمل.")}  # SMS, then WhatsApp if SMS fails


class ResolveBody(BaseModel):
    pin: str
    note: str = ""


@router.get("/leaks")
async def leaks_list(limit: int = 50):
    return [clean(x) for x in await db.leaks.find({}, {"_id": 0}).sort("at", -1).to_list(max(1, min(limit, 200)))]


@router.post("/leaks/{leak_id}/resolve")
async def leak_resolve(leak_id: str, body: ResolveBody):
    if not check_pin(await get_settings(), body.pin):
        raise HTTPException(401, "رمز التشغيل غير صحيح.")
    res = await db.leaks.update_one({"id": leak_id, "resolved": False}, {"$set": {"resolved": True, "resolved_at": now(), "note": body.note}})
    if not res.matched_count:
        raise HTTPException(404, "الحادثة غير موجودة أو مغلقة")
    await log("leak_resolved", {"leak_id": leak_id})
    return {"ok": True}


@router.get("/reports")
async def reports(days: int = 7):
    return await report_data(max(1, min(days, 365)))


@router.get("/reports/export.csv")
async def reports_csv(days: int = 30):
    data = await report_data(days)
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["id", "zone", "mode", "status", "target_l", "delivered_l", "created_at", "expected_after_vwc", "measured_after_vwc", "verification_basis"])
    for r in data["runs"]:
        v = r.get("verification") or {}
        w.writerow([r["id"], r["zone_id"], r["mode"], r["status"], r["target_l"], r.get("delivered_l"), r["created_at"],
                    r.get("expected_after_vwc"), v.get("measured_after_vwc"), v.get("basis")])
    return StreamingResponse(iter(["\ufeff" + buf.getvalue()]), media_type="text/csv",
                             headers={"Content-Disposition": f"attachment; filename=rayyan_report_{days}d.csv"})
