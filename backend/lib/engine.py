"""RAYYAN decision engine: datasets, model inference, decision / optimisation layer.

Layers kept separate (see docs/MODEL.md):
  1. prediction      -> RandomForest predicts delta_vwc at the dataset horizon (~167 min)
  2. decision logic  -> notebook rules (MIN_VWC, delay 0/3/6 h) + Zone_Profiles thresholds
  3. optimisation    -> smallest supported volume / longest safe delay that keeps moisture adequate
  4. priority        -> hours until need, then configured priority level
  5. safety          -> out-of-distribution, stale / invalid sensor => no automatic decision
"""
import json
import math
import pickle
from functools import lru_cache
from pathlib import Path

import joblib
import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
XLSX = ROOT / "data" / "Rayyan_Bermuda_Model_Training_2024_2025.xlsx"
ART = ROOT / "ml" / "artifacts"
CACHE = ROOT / "data" / ".cache.pkl"

MIN_VWC = 0.10            # notebook "حد الاحتياج"
STALE_MIN = 60            # notebook alert 9: reading older than 60 min
ZONES = ["Z01", "Z02"]
ZONE_NAMES = {"Z01": "المنطقة A", "Z02": "المنطقة B"}
CANDIDATE_DELAYS = [0, 3, 6]          # notebook recommend()
SUPPORTED_VOLUMES = [9.5, 45.0]       # volumes present in training data (39 L is rare)
# features that are constant in training: any other value is unsupported
CYCLIC = {"doy_sin", "doy_cos", "hour_local"}


@lru_cache
def model():
    return joblib.load(ART / "rf_delta_vwc.joblib")


@lru_cache
def info() -> dict:
    return json.loads((ART / "model_info.json").read_text())


@lru_cache
def datasets() -> dict:
    if CACHE.exists() and CACHE.stat().st_mtime > XLSX.stat().st_mtime:
        return pickle.loads(CACHE.read_bytes())
    x = pd.ExcelFile(XLSX)
    sheets = {s: pd.read_excel(x, s) for s in x.sheet_names}
    pb = sheets["Policy_Batches"].copy()
    pb["issued_at"] = pd.to_datetime(pb["issued_at"])
    replay = pb[pb["split"] == "test"].sort_values("issued_at").reset_index(drop=True)
    vr = sheets["VWC_Response"]
    labels = vr.dropna(subset=["delta_vwc"]).set_index("decision_id")["delta_vwc"].to_dict()
    profiles = {r["zone_id"]: {k: (None if pd.isna(v) else v) for k, v in r.items()}
                for r in sheets["Zone_Profiles"].to_dict("records")}
    out = {"sheets_meta": {s: {"rows": int(d.shape[0]), "cols": list(map(str, d.columns))} for s, d in sheets.items()},
           "replay": replay, "labels": labels, "profiles": profiles,
           "dictionary": sheets["Data_Dictionary"], "checks": sheets["Data_Checks"], "sources": sheets["Sources"],
           "study_monthly": sheets["Study_Monthly"], "study_params": sheets["Study_Parameters"], "vwc": vr}
    CACHE.write_bytes(pickle.dumps(out))
    return out


def profile(zone: str) -> dict:
    return datasets()["profiles"][zone]


def default_replay_index() -> int:
    r = datasets()["replay"]
    m = r[(r.z02_pre_vwc < 0.105) & (r.z01_pre_vwc > 0.112) & (r.z02_policy_action == "irrigate")]
    m = m[m.index > 130]
    return int(m.index[0]) if len(m) else 0


def replay_state(idx: int, zone: str) -> dict:
    r = datasets()["replay"]
    idx = max(0, min(int(idx), len(r) - 1))
    row = r.iloc[idx]
    other = "Z02" if zone == "Z01" else "Z01"
    p, po = profile(zone), profile(other)
    z, o = zone.lower(), other.lower()
    ts = row["issued_at"]
    return {
        "source": "replay", "zone": zone, "index": idx, "issued_at": ts.isoformat(),
        "decision_id": row[f"{z}_decision_id"], "policy_action": row[f"{z}_policy_action"],
        "policy_volume_l": float(row[f"{z}_policy_volume_l"]),
        "pre_vwc": float(row[f"{z}_pre_vwc"]), "sensor_age_min": float(row[f"{z}_sensor_age_min"]),
        "sensor_valid": bool(pd.notna(row[f"{z}_pre_vwc"])), "pending_or_active": bool(row[f"{z}_pending_or_active"]),
        "hours_since_irrigation": float(row[f"{z}_hours_since_irrigation"]), "trend_vwc_h": float(row[f"{z}_trend_vwc_h"]),
        "source_remaining_l": float(row["source_remaining_l"]), "unreserved_remaining_l": float(row["unreserved_remaining_l"]),
        "priority_level": int(p["priority_level"]), "other_zone_pre_vwc": float(row[f"{o}_pre_vwc"]),
        "other_zone_sensor_valid": True, "other_zone_priority_level": int(po["priority_level"]),
        "forecast_rain_3h_mm": float(row["forecast_rain_3h_mm"]), "forecast_et0_3h_mm": float(row["forecast_et0_3h_mm"]),
        "forecast_et0_12h_mm": float(row["forecast_et0_12h_mm"]),
        "area_m2": float(p["area_m2"]), "root_depth_m": float(p["root_depth_m"]), "plant_demand_factor": float(p["plant_demand_factor"]),
        "doy": int(ts.dayofyear), "hour_local": int(ts.hour),
    }


def build_features(s: dict, volume: float, delay: float = 0) -> dict:
    flow = float(profile_for(s).get("nominal_flow_l_min") or 1)
    pre = s["pre_vwc"] + s["trend_vwc_h"] * delay + s["forecast_rain_3h_mm"] * 0.001 * (delay > 0)   # notebook simulate()
    hours = s["hours_since_irrigation"] + delay
    f = {
        "response_eligible": 1, "pre_vwc": pre, "sensor_age_min": s["sensor_age_min"], "sensor_valid": int(s["sensor_valid"]),
        "pending_or_active": int(s["pending_or_active"]), "hours_since_irrigation": hours, "trend_vwc_h": s["trend_vwc_h"],
        "source_remaining_l": s["source_remaining_l"], "unreserved_remaining_l": s["unreserved_remaining_l"],
        "priority_level": s["priority_level"], "other_zone_pre_vwc": s["other_zone_pre_vwc"],
        "other_zone_sensor_valid": int(s["other_zone_sensor_valid"]), "other_zone_priority_level": s["other_zone_priority_level"],
        "forecast_rain_3h_mm": s["forecast_rain_3h_mm"], "forecast_et0_3h_mm": s["forecast_et0_3h_mm"],
        "forecast_et0_12h_mm": s["forecast_et0_12h_mm"], "area_m2": s["area_m2"], "root_depth_m": s["root_depth_m"],
        "plant_demand_factor": s["plant_demand_factor"],
        "doy_sin": math.sin(2 * math.pi * s["doy"] / 365.25), "doy_cos": math.cos(2 * math.pi * s["doy"] / 365.25),
        "hour_local": s["hour_local"], "planned_volume_l": volume, "planned_duration_min": math.ceil(volume / flow),
    }
    f["vwc_projected_3h"] = pre + s["trend_vwc_h"] * 3
    f["irrigation_gap"] = hours / 24
    f["sensor_freshness"] = 1 / (s["sensor_age_min"] + 1)
    return f


def profile_for(s: dict) -> dict:
    return datasets()["profiles"]["Z01"]  # nominal flow identical for both zones (1 L/min)


def out_of_range(f: dict) -> list[dict]:
    rng = info()["training_ranges"]
    bad = []
    for k, (lo, hi) in rng.items():
        if k in CYCLIC or f.get(k) is None:
            continue
        v = float(f[k])
        if v < lo - 1e-9 or v > hi + 1e-9:
            bad.append({"feature": k, "value": round(v, 5), "min": round(lo, 5), "max": round(hi, 5)})
    return bad


def predict(f: dict) -> float:
    cols = info()["features"]
    return float(model().predict(pd.DataFrame([[f[c] for c in cols]], columns=cols))[0])


def hours_until_need(s: dict) -> float:
    dry = abs(min(s["trend_vwc_h"], -1e-4))
    return max((s["pre_vwc"] - MIN_VWC) / dry, 0)


ACTIONS = {
    "irrigate_now": "ري الآن", "defer": "تأجيل الري", "no_need": "لا حاجة للري حاليًا",
    "monitor": "مراقبة الرطوبة", "insufficient": "بيانات غير كافية", "review": "توصية تحتاج مراجعة",
}


def zone_status(s: dict | None, running: bool) -> str:
    if running:
        return "irrigating"
    if not s or not s.get("sensor_valid") or s.get("sensor_age_min", 999) > STALE_MIN:
        return "nodata"
    p = profile(s["zone"])
    if s["pre_vwc"] < p["min_safe_vwc"] or s["pre_vwc"] < MIN_VWC:
        return "critical"
    if s["pre_vwc"] < p["trigger_vwc"]:
        return "amber"
    return "ok"


def decide(s: dict | None, zone: str, experiences: list[dict] | None = None, budget_left: float | None = None) -> dict:
    p = profile(zone)
    trig, target, fc = p["trigger_vwc"], p["target_vwc"], p["field_capacity_vwc"]
    base = {"zone": zone, "horizon_min": info()["horizon_min"], "thresholds": {"min_vwc": MIN_VWC, "trigger_vwc": trig, "target_vwc": target,
            "field_capacity_vwc": fc, "min_safe_vwc": p["min_safe_vwc"]}, "alternatives": [], "warnings": [], "ood": [],
            "volume_l": 0, "delay_h": 0, "expected_after_vwc": None, "model_used": False, "can_execute": False, "experience_used": None,
            "reference_volume_l": None, "avoided_l_estimate": None}
    if not s or not s.get("sensor_valid"):
        return {**base, "action": "insufficient", "label": ACTIONS["insufficient"], "timing": "—",
                "reason": "لا توجد قراءة رطوبة صالحة لهذه المنطقة، لذلك لا يمكن إصدار توصية.", "outcome": "—"}
    if s["sensor_age_min"] > STALE_MIN:
        return {**base, "action": "insufficient", "label": ACTIONS["insufficient"], "timing": "—",
                "reason": f"آخر قراءة عمرها {int(s['sensor_age_min'])} دقيقة (أقدم من {STALE_MIN}). لا نعتمد التوصية على بيانات قديمة.", "outcome": "—"}
    pre, hun = s["pre_vwc"], hours_until_need(s)
    base["hours_until_need"] = round(hun, 1)
    if pre > 0.30:
        base["warnings"].append("الرطوبة أعلى من 30%: احتمال ري زائد وهدر مياه.")
    if pre >= target:
        return {**base, "action": "no_need", "label": ACTIONS["no_need"], "timing": "لا حاجة",
                "reason": f"الرطوبة الحالية {pre*100:.1f}% أعلى من الهدف {target*100:.1f}%؛ الري الآن يستهلك ماءً غير ضروري.",
                "outcome": "تجنّب ري غير ضروري."}
    if pre >= trig:
        return {**base, "action": "monitor", "label": ACTIONS["monitor"], "timing": f"إعادة التقييم خلال {min(hun, 24):.0f} ساعة تقريبًا",
                "reason": f"الرطوبة {pre*100:.1f}% ما زالت فوق حد الاحتياج {trig*100:.1f}%؛ تأجيل الري يوفر الماء دون الإضرار بالعشب.",
                "outcome": "لا استهلاك مياه حاليًا."}

    vols = list(SUPPORTED_VOLUMES)
    exp_used = None
    for e in experiences or []:
        v = float(e.get("strategy", {}).get("volume_l", 0))
        if e.get("suitable") and abs(e.get("initial_vwc", 9) - pre) <= 0.01 and SUPPORTED_VOLUMES[0] <= v <= SUPPORTED_VOLUMES[-1]:
            exp_used = {"id": e["id"], "volume_l": v, "source_zone": e["source_zone"], "verification": e["verification"]}
            if v not in vols:
                vols.append(v)
            break
    alts = []
    for d in CANDIDATE_DELAYS:
        for v in sorted(vols):
            f = build_features(s, v, d)
            ood = out_of_range(f)
            before = f["pre_vwc"]
            delta = predict(f)
            after = before + delta
            alts.append({"delay_h": d, "volume_l": v, "before_vwc": round(before, 4), "predicted_delta": round(delta, 4),
                         "after_vwc": round(after, 4), "safe": before >= MIN_VWC, "adequate": trig <= after <= fc,
                         "supported": not ood, "ood": ood})
    base["alternatives"] = alts
    base["model_used"] = True
    base["experience_used"] = exp_used
    ok = [a for a in alts if a["safe"] and a["adequate"] and a["supported"]]
    if ok:
        best = sorted(ok, key=lambda a: (-a["delay_h"], a["volume_l"]))[0]
    else:
        best = None
    now_alts = [a for a in alts if a["delay_h"] == 0]
    if best is None:
        ref = next(a for a in now_alts if a["volume_l"] == 45.0)
        ood = ref["ood"]
        why = "المدخلات خارج نطاق تدريب النموذج" if ood else "لا يوجد بديل مدعوم يعيد الرطوبة إلى النطاق المطلوب"
        return {**base, "action": "review", "label": ACTIONS["review"], "volume_l": 45.0, "delay_h": 0, "ood": ood,
                "expected_after_vwc": ref["after_vwc"] if not ood else None, "timing": "بعد مراجعة المشغل",
                "reason": f"{why}. البديل المحافظ: الجرعة المرجعية 45 لترًا بعد مراجعة المشغل؛ لا تنفيذ تلقائي.",
                "outcome": "يتطلب قرار المشغل.", "can_execute": True, "requires_review": True}
    ref45 = next(a for a in alts if a["delay_h"] == best["delay_h"] and a["volume_l"] == 45.0)
    avoided = 45.0 - best["volume_l"] if best["volume_l"] < 45.0 and ref45["supported"] else None
    if budget_left is not None and best["volume_l"] > budget_left:
        base["warnings"].append(f"الميزانية المتبقية ({budget_left:.0f} لتر) أقل من الكمية المقترحة.")
    action = "irrigate_now" if best["delay_h"] == 0 else "defer"
    if action == "defer":
        reason = (f"اختار ريّان تأجيل الري {best['delay_h']} ساعات لأن الرطوبة ستبقى فوق حد الاحتياج {MIN_VWC*100:.0f}% "
                  f"خلال هذه المدة، مما يساعد على تجنب استهلاك غير ضروري.")
        timing = f"بعد {best['delay_h']} ساعات"
    else:
        reason = (f"الرطوبة {pre*100:.1f}% أقل من حد الاحتياج {trig*100:.1f}%"
                  + (" وتأجيل الري سيخفضها تحت الحد الآمن." if not any(a['safe'] and a['delay_h'] > 0 for a in alts) else "."))
        timing = "الآن"
    if best["volume_l"] < 45.0:
        reason += f" كمية {best['volume_l']:g} لتر تكفي لإعادة الرطوبة فوق حد الاحتياج حسب النموذج."
    return {**base, "action": action, "label": ACTIONS[action], "volume_l": best["volume_l"], "delay_h": best["delay_h"],
            "expected_after_vwc": best["after_vwc"], "timing": timing, "reason": reason,
            "outcome": f"رطوبة متوقعة {best['after_vwc']*100:.1f}% بعد نحو {info()['horizon_min']/60:.1f} ساعة من بدء الري (تقدير النموذج).",
            "can_execute": True, "reference_volume_l": 45.0, "avoided_l_estimate": avoided}


def experience_success(initial: float, after: float | None, min_24h: float | None) -> dict:
    """Documented success criteria (used for memory)."""
    crit = [
        {"name": "الرطوبة بعد الري ضمن النطاق (حد الاحتياج ≤ الرطوبة ≤ السعة الحقلية)",
         "pass": after is not None and 0.105 <= after <= 0.15},
        {"name": "بقيت الرطوبة فوق حد الاحتياج 10% لمدة 24 ساعة", "pass": min_24h is not None and min_24h >= MIN_VWC},
    ]
    return {"criteria": crit, "passed": all(c["pass"] for c in crit)}


def seed_experience() -> dict:
    """Builds the seed memory record from the stored historical simulation (no fabricated values)."""
    r = datasets()["replay"]
    labels = datasets()["labels"]
    for i, row in r.iterrows():
        if row.z01_policy_action != "irrigate" or row.z01_policy_volume_l != 45.0 or row.z01_decision_id not in labels:
            continue
        j = r.index[r.issued_at >= row.issued_at + pd.Timedelta(hours=24)]
        if not len(j):
            break
        j = j[0]
        mn = float(r.loc[i + 1:j, "z01_pre_vwc"].min())
        after = float(row.z01_pre_vwc + labels[row.z01_decision_id])
        ev = experience_success(float(row.z01_pre_vwc), after, mn)
        if ev["passed"]:
            return {"key": f"hist-{row.z01_decision_id}", "source_zone": "Z01", "beneficiary_zone": "Z01",
                    "decision_id": row.z01_decision_id, "date": row.issued_at.isoformat(),
                    "strategy": {"delay_h": 0, "volume_l": 45.0, "duration_min": 45},
                    "initial_vwc": round(float(row.z01_pre_vwc), 4), "after_vwc": round(after, 4),
                    "after_24h_vwc": round(float(r.loc[j, "z01_pre_vwc"]), 4), "min_24h_vwc": round(mn, 4),
                    "conditions": {"et0_12h_mm": round(float(row.forecast_et0_12h_mm), 2), "trend_vwc_h": round(float(row.z01_trend_vwc_h), 5),
                                   "rain_3h_mm": float(row.forecast_rain_3h_mm), "hour": int(row.issued_at.hour)},
                    "verification": "simulation", "basis": "سجل من بيانات المحاكاة التاريخية (قسم الاختبار 2025) — ليس قياسًا ميدانيًا",
                    "evaluation": ev, "suitable": True, "kind": "original"}
    return {}
