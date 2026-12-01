# RAYYAN — Model Validation Report & Dataset Inventory

## Model (backend/ml)
- **Source:** the user's notebook `rayynew` (stored at `backend/data/rayyan_notebook.ipynb`). The model artifact was not supplied, so it was retrained **once** with the identical code (approved by the user): `python -m ml.train`.
- **Algorithm:** RandomForestRegressor(n_estimators=150, max_depth=8, min_samples_leaf=5, random_state=42).
- **Target:** `delta_vwc`, the change in volumetric water content after a planned irrigation, at the dataset response horizon (median 167 min). It does **not** predict optimal timing or volume.
- **Features:** 27, in the notebook's order. They are the 24 decision-time inputs plus `vwc_projected_3h`, `irrigation_gap` and `sensor_freshness`. Feature order is read from `model_info.json` at inference.
- **Split (temporal):** train 2024 (601 rows), validation H1 2025 (264), test H2 2025 (305). `stress_test` (103) is not used. Post-decision columns are dropped, so there is no target leakage, and there are 0 duplicate feature rows across splits.
- **Results (test, simulated data):** R² 0.973 · MAE 0.00117 · RMSE 0.00149. A mean-baseline scores R² ≈ 0 and MAE 0.00646. The validation R² of the selection model is 0.952.
- **Basis:** `SIMULATION_SENSOR_NOT_FIELD_GROUND_TRUTH`. R² is **not** field accuracy, and no confidence percentages are produced.
- **Applicability enforcement:** every candidate is checked against train+validation ranges. `pre_vwc` covers only 0.064–0.115, and volume 9.5–45 L. Out-of-range inputs mean no model-based decision: the result becomes «توصية تحتاج مراجعة» (needs review) with a conservative reference option and an operator confirmation. Inputs are never clamped.

## Decision layers (backend/lib/engine.py)
1. **Prediction:** the model's delta_vwc.
2. **Decision:** Zone_Profiles thresholds (trigger 0.105, target 0.145, field capacity 0.15) plus the notebook's MIN_VWC 0.10.
3. **Optimisation:** among delays 0/3/6 h (notebook) × supported volumes {9.5, 45} plus retrieved experiences, pick the longest delay that stays safe, then the smallest volume that keeps post-irrigation VWC between the trigger and field capacity.
4. **Priority:** sort by hours until need, then by priority level.
5. **Safety:** stale (>60 min) or invalid sensor data gives «بيانات غير كافية» (insufficient data). OOD inputs mean review is required.
6. **Verification:** simulated runs are verified only against a matching recorded response in the dataset. Live runs are verified against field telemetry at the horizon.

## Dataset inventory (Rayyan_Bermuda_Model_Training_2024_2025.xlsx)
| Sheet | Rows | Classification | Use |
|---|---|---|---|
| VWC_Response | 1,273 | Simulated training/validation/test | Model training & evaluation |
| Policy_Batches | 18,552 | Simulated hourly policy decisions | Historical replay (test split, 4,416 h) |
| Zone_Profiles | 2 | Reference parameters (assumptions, not field-calibrated) | Thresholds, flow 1 L/min |
| Study_Monthly / Study_Parameters | 12 / 12 | Reference study (KSU Bermuda grass) | Reference only |
| Data_Dictionary / Data_Checks / Sources / Guide | 90 / 13 / 5 / 48 | Documentation | Shown in Settings → Data |

Imported files (Settings → Data) are stored separately (`records`, `imports`) with their provenance and original file. They never trigger retraining.
