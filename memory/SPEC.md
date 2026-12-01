# RAYYAN 2.0 — Living Spec

Arabic RTL smart-irrigation platform for 2 Bermuda-grass zones (Z01 = المنطقة A, Z02 = المنطقة B) on one shared pump. Its primary value is avoiding unnecessary water use.

## Modes
- **simulation** (default): zone states come from the historical replay (Policy_Batches test split, index `settings.replay_index`; the default is the first row after index 130 where B < 10.5% and A > 11.2%). Runs advance on server time × `sim_speed` (60) at 1 L/min. No hardware commands are sent.
- **live**: zone states come from ESP32 telemetry only. Physical start needs `physical_control_enabled` (which needs a PIN plus a firmware-safety confirmation) and the PIN on every execute.

## Key flows (all on `/`)
Select a zone in the SVG garden to see the decision panel (recommendation, volume, timing, reason, «كيف اتخذ ريّان هذا القرار؟» alternatives table). The panel offers: Simulate (predictive what-if plus historical replay with play/pause/reset), Execute (POST /api/runs → progress panel → stop / emergency stop → awaiting verification → verified), and Accept defer (logged in history and counted as avoided irrigation).
Experience sharing: banner → 5-step inline flow (original → compare → transfer animation → test → evaluate/save). It saves a `shared` experience with verification "simulation".

## Data model (Mongo)
`settings` (_id main), `runs`, `commands`, `telemetry`, `experiences` (seed = a historical record from Z01, 2025-07-03), `history`, `audit`, `alert_acks`, `test_alerts`, `imports`, `records`, `share_dismissals`, `chat`.

## API (all under /api)
dashboard, runs, runs/{id}/stop, runs/emergency-stop, decisions/{zone}/accept-defer, simulate, replay, replay/seek, experiences/{id}/simulate|adopt, experiences/share-offer/later, memory, alerts, alerts/test/{scenario}, alerts/{key}/ack, settings (GET/PUT), settings/mode, settings/baseline, settings/verify-pin, reports, reports/export.csv, model/info, model/validation, data/inventory, data/preview, data/import, data/imports, data/export.csv, devices, devices/test, iot/* (X-Device-Key), chat/stream (Gemini 3 Flash, read-only).

## Auth
No user accounts. The operator PIN (default 1234, sha256 in settings) gates settings changes, mode switch, baseline and live commands. The ESP32 uses `DEVICE_API_KEY` from backend/.env.

## Water savings
Savings appear only when a baseline exists (Settings → baseline), labelled as simulated or measured. Without one, the app shows «لم يتم تحديد خط أساس للمقارنة بعد.» (no comparison baseline set yet). The default daily budget is 100 L (configured, not a tank reading).

Docs: docs/MODEL.md, docs/IOT_API.md, docs/STATUS.md.

## Garden (v2.1)
- Hand-drawn isometric SVG garden (Garden.tsx): layered soil blocks, grass tinted by moisture status, moisture-depth band, sprinklers with animated spray/mist only while a confirmed zone-level run is active, tank + pump with pipe flow.
- Overlay zone cards: moisture, status, recommendation; when a zone needs irrigation (irrigate_now/defer/review with volume>0) the card shows water (L), duration (min), estimated electricity (Wh) and a "تنفيذ الري" button (same POST /api/runs flow; live mode still PIN + physical-control gate).
- Electricity = settings.pump_power_w (default 35 W, operator-set nominal, NOT a meter reading) × volume/flow(1 L/min)/60. Dashboard returns `pump {power_w, flow_l_min, basis}`; Settings has pump_power_w.
- Fix: POST /api/runs no longer 500s in live mode when live state has null trend/forecast fields (expected_after_vwc → null).
