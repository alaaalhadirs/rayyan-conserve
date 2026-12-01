"""Reproduces the user's notebook (rayynew) exactly — approved one-time retrain.

Same sheet (VWC_Response), same cleaning, same 3 engineered features, same
dropped columns, same temporal split (train / validation / test, 'gap' removed,
stress_test not used), same RandomForestRegressor hyper-parameters
(n_estimators=150, max_depth=8, min_samples_leaf=5, random_state=42), fit on
train+validation and evaluated on test. Target = delta_vwc (change in volumetric
water content after irrigation at the dataset's response horizon).
Run: cd /app/backend && python -m ml.train
"""
import json
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import sklearn
from sklearn.ensemble import RandomForestRegressor
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score

HERE = Path(__file__).parent
DATA = HERE.parent / "data" / "Rayyan_Bermuda_Model_Training_2024_2025.xlsx"
ART = HERE / "artifacts"


def main():
    ART.mkdir(exist_ok=True)
    raw = pd.read_excel(DATA, sheet_name="VWC_Response")
    df = raw.dropna(subset=["delta_vwc"]).dropna(subset=["other_zone_pre_vwc"]).copy()
    horizon_min = float(((pd.to_datetime(df["prediction_target_at"]) - pd.to_datetime(df["issued_at"])).dt.total_seconds() / 60).median())
    df["vwc_change_rate"] = df["pre_vwc"] + df["trend_vwc_h"] * 3
    df["irrigation_gap"] = df["hours_since_irrigation"] / 24
    df["sensor_freshness"] = 1 / (df["sensor_age_min"] + 1)
    df = df.rename(columns={"vwc_change_rate": "vwc_projected_3h"})
    meta = df[["decision_id", "zone_id", "issued_at"]].copy()
    df = df.drop(columns=["decision_id", "run_id", "zone_id", "label_status", "ground_truth_basis",
                          "features_available_at", "prediction_target_at", "label_available_at", "issued_at"])
    df = df[df["split"] != "gap"]
    train, val, test = df[df["split"] == "train"], df[df["split"] == "validation"], df[df["split"] == "test"]
    x_train, y_train = train.drop(["delta_vwc", "split"], axis=1), train["delta_vwc"]
    x_val, y_val = val.drop(["delta_vwc", "split"], axis=1), val["delta_vwc"]
    x_test, y_test = test.drop(["delta_vwc", "split"], axis=1), test["delta_vwc"]

    sel = RandomForestRegressor(n_estimators=150, max_depth=8, min_samples_leaf=5, random_state=42)
    sel.fit(x_train, y_train)
    val_r2 = float(sel.score(x_val, y_val))

    model = RandomForestRegressor(n_estimators=150, max_depth=8, min_samples_leaf=5, random_state=42)
    model.fit(pd.concat([x_train, x_val]), pd.concat([y_train, y_val]))
    pred = model.predict(x_test)
    base = np.full_like(y_test, y_train.mean(), dtype=float)

    features = list(x_train.columns)
    tv = pd.concat([x_train, x_val])
    ranges = {c: [float(tv[c].astype(float).min()), float(tv[c].astype(float).max())] for c in features}
    # leakage / duplication audit
    dup_rows = int(pd.concat([x_train, x_val, x_test]).duplicated().sum())
    tm = meta.loc[test.index]
    info = {
        "model_type": "RandomForestRegressor",
        "hyperparameters": {"n_estimators": 150, "max_depth": 8, "min_samples_leaf": 5, "random_state": 42},
        "sklearn_version": sklearn.__version__,
        "target": "delta_vwc",
        "horizon_min": horizon_min,
        "n_features": len(features),
        "features": features,
        "training_ranges": ranges,
        "split_counts": {"train": len(train), "validation": len(val), "test": len(test),
                         "stress_test_unused": int((raw["split"] == "stress_test").sum())},
        "split_periods": {
            "train": [str(meta.loc[train.index, "issued_at"].min()), str(meta.loc[train.index, "issued_at"].max())],
            "validation": [str(meta.loc[val.index, "issued_at"].min()), str(meta.loc[val.index, "issued_at"].max())],
            "test": [str(tm["issued_at"].min()), str(tm["issued_at"].max())],
        },
        "validation_r2_selection_model": val_r2,
        "test_metrics": {"r2": float(r2_score(y_test, pred)), "mae": float(mean_absolute_error(y_test, pred)),
                         "rmse": float(np.sqrt(mean_squared_error(y_test, pred))), "mse": float(mean_squared_error(y_test, pred))},
        "baseline_mean_metrics": {"r2": float(r2_score(y_test, base)), "mae": float(mean_absolute_error(y_test, base)),
                                  "rmse": float(np.sqrt(mean_squared_error(y_test, base)))},
        "audit": {"duplicate_feature_rows_across_splits": dup_rows, "temporal_split": True,
                  "post_decision_columns_dropped": True},
        "data_basis": "SIMULATION_SENSOR_NOT_FIELD_GROUND_TRUTH",
    }
    importances = sorted(zip(features, model.feature_importances_.tolist()), key=lambda t: -t[1])
    info["feature_importance"] = [{"feature": f, "importance": float(v)} for f, v in importances]
    joblib.dump(model, ART / "rf_delta_vwc.joblib")
    (ART / "model_info.json").write_text(json.dumps(info, ensure_ascii=False, indent=1))
    pd.DataFrame({"decision_id": tm["decision_id"].values, "zone_id": tm["zone_id"].values,
                  "issued_at": tm["issued_at"].astype(str).values,
                  "actual": y_test.values, "predicted": pred}).to_csv(ART / "test_predictions.csv", index=False)
    print(json.dumps(info["test_metrics"]), json.dumps(info["baseline_mean_metrics"]), "val_r2", val_r2, "features", len(features), "horizon", horizon_min)


if __name__ == "__main__":
    main()
