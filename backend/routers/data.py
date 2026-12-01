"""Model info / validation, dataset inventory, data import & export."""
import hashlib
import io
from pathlib import Path

import numpy as np
import pandas as pd
from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.responses import StreamingResponse

from lib import engine
from lib.db import db
from lib.state import clean, new_id, now

router = APIRouter()
UPLOADS = Path(__file__).resolve().parent.parent / "uploads"
FIELDS = {"timestamp": "الوقت", "zone": "المنطقة", "soil_moisture": "رطوبة التربة", "temperature_c": "درجة الحرارة (°C)",
          "humidity_pct": "الرطوبة الجوية (%)", "flow_l_min": "التدفق (L/min)", "volume_l": "حجم الماء (L)", "tds_ppm": "TDS (ppm)"}
CLASSES = {"historical_measured": "بيانات تاريخية مقاسة", "historical_simulated": "بيانات تاريخية محاكاة", "baseline": "بيانات خط أساس",
           "live_backfill": "قراءات حساسات حية (استيراد)", "reference": "معاملات مرجعية"}


@router.get("/model/info")
async def model_info():
    i = engine.info()
    return {**i, "purpose": "يتنبأ بمقدار تغير رطوبة التربة الحجمية (delta VWC) بعد عملية ري مخطط لها، خلال أفق الاستجابة في البيانات.",
            "status": "loaded", "version": "rf-delta-vwc v2 (أعيد تدريبه مرة واحدة بنفس كود الدفتر بموافقة المستخدم)",
            "artifact": "backend/ml/artifacts/rf_delta_vwc.joblib",
            "limitations": ["دُرّب على بيانات محاكاة (SIMULATION_SENSOR_NOT_FIELD_GROUND_TRUTH) وليس قياسات ميدانية؛ R² ليس دقة ميدانية.",
                            "لا يتنبأ بوقت الري الأمثل ولا بالكمية مباشرة؛ القرار تتخذه طبقة القرار باستخدام تنبؤاته.",
                            f"نطاق الرطوبة الابتدائية في التدريب ضيق ({i['training_ranges']['pre_vwc'][0]:.3f}–{i['training_ranges']['pre_vwc'][1]:.3f})؛ القيم خارجه تتطلب مراجعة.",
                            "مساحة 5 م² وعمق جذور 0.25 م ونبات البرمودا فقط؛ لا يُطبق على نباتات أو ترب أخرى.",
                            "أفق التنبؤ ~167 دقيقة؛ لا يُمدّ إلى 24 ساعة.", "لا توجد نسبة ثقة محسوبة؛ لا نعرض نسب ثقة."]}


@router.get("/model/validation")
async def model_validation():
    df = pd.read_csv(engine.ART / "test_predictions.csv")
    df["residual"] = df["actual"] - df["predicted"]
    hist, edges = np.histogram(df["residual"], bins=15)
    return {"points": df[["actual", "predicted", "zone_id"]].round(5).to_dict("records"),
            "residual_hist": [{"bin": round(float((edges[k] + edges[k + 1]) / 2), 5), "count": int(c)} for k, c in enumerate(hist)],
            "metrics": engine.info()["test_metrics"], "baseline": engine.info()["baseline_mean_metrics"],
            "method": "تقسيم زمني: 2024 تدريب، النصف الأول 2025 تحقق (لاختيار النموذج)، النصف الثاني 2025 اختبار. النموذج النهائي مدرب على تدريب+تحقق ومُقيّم على الاختبار فقط."}


@router.get("/data/inventory")
async def inventory():
    d = engine.datasets()
    vr, rp = d["vwc"], d["replay"]
    cls = {"VWC_Response": ("بيانات تدريب/تحقق/اختبار (محاكاة)", "تدريب النموذج والتحقق"),
           "Policy_Batches": ("قرارات سياسة محاكاة ساعية", "إعادة تشغيل تاريخية ومحاكاة"),
           "Zone_Profiles": ("معاملات مرجعية (افتراضات غير معايرة ميدانيًا)", "حدود الرطوبة ومعدل التدفق"),
           "Study_Monthly": ("بيانات دراسة مرجعية شهرية", "مرجع Kc والاحتياج المائي"),
           "Study_Parameters": ("معاملات مرجعية من دراسة", "مرجع فقط — لا تعتمد محليًا"),
           "Data_Dictionary": ("وصف البيانات", "توثيق"), "Data_Checks": ("نتائج فحوص الجودة", "توثيق"),
           "Sources": ("المصادر", "توثيق"), "Guide": ("دليل الملف", "توثيق")}
    items = []
    for name, m in d["sheets_meta"].items():
        c, use = cls.get(name, ("غير مصنف", "—"))
        item = {"name": name, "source": "Rayyan_Bermuda_Model_Training_2024_2025.xlsx", "records": m["rows"], "variables": len(m["cols"]),
                "classification": c, "intended_use": use, "date_range": None, "missing": None}
        if name == "VWC_Response":
            item["date_range"] = [str(pd.to_datetime(vr["issued_at"]).min()), str(pd.to_datetime(vr["issued_at"]).max())]
            item["missing"] = int(vr.isnull().sum().sum())
            item["limitations"] = "1 صف بلا هدف (missing_post_window) يُستبعد؛ قسم stress_test (103) غير مستخدم في التدريب."
        if name == "Policy_Batches":
            item["date_range"] = ["2023-12-31", "2025-12-31"]
            item["limitations"] = "القسم المستخدم في إعادة التشغيل: test فقط (" + str(len(rp)) + " ساعة)."
        items.append(item)
    dic = d["dictionary"].fillna("").to_dict("records")
    imports = await db.imports.count_documents({})
    return {"datasets": items, "dictionary": dic, "checks": d["checks"].fillna("").to_dict("records"),
            "sources": d["sources"].fillna("").to_dict("records"), "imports": imports,
            "notebook": "rayyan_notebook.ipynb (محفوظ في backend/data)"}


def read_upload(content: bytes, filename: str) -> pd.DataFrame:
    try:
        if filename.lower().endswith((".xlsx", ".xls")):
            return pd.read_excel(io.BytesIO(content))
        return pd.read_csv(io.BytesIO(content))
    except Exception:
        raise HTTPException(400, "تعذر قراءة الملف. الصيغ المدعومة: CSV و Excel (xlsx).")


def guess(cols):
    hints = {"timestamp": ["time", "date", "وقت", "تاريخ", "issued"], "zone": ["zone", "منطقة"], "soil_moisture": ["vwc", "moist", "رطوبة"],
             "temperature_c": ["temp", "حرارة"], "humidity_pct": ["hum"], "flow_l_min": ["flow", "تدفق"], "volume_l": ["vol", "liter", "لتر"],
             "tds_ppm": ["tds"]}
    m = {}
    for f, hs in hints.items():
        for c in cols:
            if any(h in str(c).lower() for h in hs) and c not in m.values():
                m[f] = c
                break
    return m


def validate(df: pd.DataFrame, mapping: dict) -> dict:
    issues, out = [], pd.DataFrame()
    if "timestamp" not in mapping:
        issues.append("عمود الوقت مطلوب.")
    for f, c in mapping.items():
        if c not in df.columns:
            issues.append(f"العمود «{c}» غير موجود.")
            continue
        out[f] = df[c]
    if "timestamp" in out:
        ts = pd.to_datetime(out["timestamp"], errors="coerce")
        bad = int(ts.isna().sum())
        if bad:
            issues.append(f"{bad} صف بوقت غير صالح.")
        out["timestamp"] = ts
    unit_note = None
    if "soil_moisture" in out:
        sm = pd.to_numeric(out["soil_moisture"], errors="coerce")
        if sm.max() > 1.0:
            unit_note = "قيم الرطوبة تبدو نسبة مئوية (0–100) وستُحوّل إلى m³/m³."
            sm = sm / 100
        if (sm < 0).any() or (sm > 0.6).any():
            issues.append("بعض قيم الرطوبة خارج المدى الفيزيائي (0–0.6 m³/m³).")
        out["soil_moisture"] = sm
    missing = {f: int(out[f].isna().sum()) for f in out.columns}
    dups = int(out.duplicated(subset=[c for c in ("timestamp", "zone") if c in out]).sum()) if "timestamp" in out else 0
    return {"frame": out, "issues": issues, "unit_note": unit_note, "missing": missing, "duplicates_in_file": dups}


@router.post("/data/preview")
async def preview(file: UploadFile = File(...)):
    content = await file.read()
    df = read_upload(content, file.filename)
    m = guess(list(df.columns))
    v = validate(df, m)
    return {"filename": file.filename, "rows": len(df), "columns": list(map(str, df.columns)),
            "sample": df.head(8).astype(str).to_dict("records"), "suggested_mapping": m, "fields": FIELDS, "classes": CLASSES,
            "issues": v["issues"], "unit_note": v["unit_note"], "missing": v["missing"], "duplicates_in_file": v["duplicates_in_file"]}


@router.post("/data/import")
async def do_import(file: UploadFile = File(...), mapping: str = Form(...), classification: str = Form(...), zone: str = Form("")):
    import json
    if classification not in CLASSES:
        raise HTTPException(400, "تصنيف غير صالح")
    content = await file.read()
    sha = hashlib.sha256(content).hexdigest()
    if await db.imports.find_one({"sha256": sha}):
        raise HTTPException(409, "تم استيراد هذا الملف مسبقًا.")
    df = read_upload(content, file.filename)
    v = validate(df, json.loads(mapping))
    if v["issues"] and any("مطلوب" in i or "غير موجود" in i for i in v["issues"]):
        raise HTTPException(400, " ".join(v["issues"]))
    fr = v["frame"].dropna(subset=["timestamp"])
    if zone:
        fr["zone"] = zone
    imp_id = new_id()
    UPLOADS.mkdir(exist_ok=True)
    (UPLOADS / f"{imp_id}_{Path(file.filename).name}").write_bytes(content)
    recs, skipped = [], 0
    for r in fr.to_dict("records"):
        key = f"{r.get('zone', '')}|{r['timestamp'].isoformat()}|{classification}"
        if await db.records.find_one({"key": key}):
            skipped += 1
            continue
        clean_r = {k: (None if (isinstance(val, float) and np.isnan(val)) else (val.to_pydatetime() if hasattr(val, "to_pydatetime") else val)) for k, val in r.items()}
        recs.append({**clean_r, "key": key, "import_id": imp_id, "classification": classification})
    if recs:
        await db.records.insert_many(recs)
    doc = {"id": imp_id, "filename": file.filename, "sha256": sha, "rows": len(df), "imported": len(recs), "skipped_duplicates": skipped,
           "classification": classification, "zone": zone or None, "issues": v["issues"], "unit_note": v["unit_note"], "at": now(),
           "note": "لا يُعاد تدريب النموذج تلقائيًا عند الاستيراد. بيانات التدريب منفصلة عن القياسات التشغيلية."}
    await db.imports.insert_one(dict(doc))
    return clean(doc)


@router.get("/data/imports")
async def imports():
    return [clean(i) for i in await db.imports.find({}, {"_id": 0}).sort("at", -1).to_list(100)]


@router.get("/data/export.csv")
async def export():
    rows = await db.records.find({}, {"_id": 0}).to_list(100000)
    df = pd.DataFrame(rows)
    return StreamingResponse(iter(["\ufeff" + df.to_csv(index=False)]), media_type="text/csv",
                             headers={"Content-Disposition": "attachment; filename=rayyan_records.csv"})
