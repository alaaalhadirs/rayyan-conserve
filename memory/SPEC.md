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
- Overlay zone cards: moisture, status, recommendation; when a zone needs irrigation (irrigate_now/defer/review with volume>0) the card shows water (L), duration (min) and a "تنفيذ الري" button (no electricity — removed by user request; same POST /api/runs flow; live mode still PIN + physical-control gate).
- Fix: POST /api/runs no longer 500s in live mode when live state has null trend/forecast fields (expected_after_vwc → null).

## v2.2 — Weekly chart, leak detection, SMS, water cost (electricity feature fully REMOVED at user request)
- GET /api/reports/weekly?days=7&mode= → per local day per zone water L, totals, price_sar_m3, costs {days[{date,Z01_sar,Z02_sar}], totals} (null when no price), cost_basis. Reports: WeeklyChart (water + cost charts) + LeakPanel.
- Settings: PUT /api/settings/alerts {pin, sms_from_number (Twilio sender; empty → TWILIO_FROM_NUMBER secret), alert_phones[≤10, E.164; 05XXXXXXXX auto→+966], water_price_sar_m3|null}. Default phone +966501686944.
- SMS (lib/notify.py, Twilio Messages REST via httpx; env TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER): every new leak → SMS to all alert_phones (non-blocking); results in db.notifications (masked numbers). GET /api/notifications {configured, items}; POST /api/notifications/test {pin}. Without keys status=not_configured (nothing sent).
- Garden: dashboard.leaks (unresolved) → red pulsing zone + "!" ripple + card badge; system-level leak → red ripple on pump.
- Leak detection (live mode, every telemetry): flow_pump_off, flow_no_run, high_flow (> 1 L/min × leak_flow_factor 1.5), over_volume (delivered > target × overvolume_factor 1.2). Each new incident → db.leaks + critical alert (leak-<id>) + automatic stop/emergency_stop command (reason leak:<type>) + run status leak_stopped + history. Close via POST /api/leaks/{id}/resolve {pin}. GET /api/leaks.
- WhatsApp backup (v2.3): if the SMS to a number fails and settings.whatsapp_enabled, notify sends the same alert via Twilio WhatsApp (From whatsapp:<whatsapp_from or sandbox +14155238886>). If whatsapp_content_sid (HX…) is set, sends ContentSid + ContentVariables {"1": alert text} (needed for business-initiated WhatsApp). Each attempt logged in db.notifications with channel sms|whatsapp.
