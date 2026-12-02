# RAYYAN — IoT Integration Contract (ESP32 ↔ Backend)

Hardware: NodeMCU ESP-32S V1.1 (38-pin), water-flow sensor, DHT (temperature/humidity), soil-moisture A & B, TDS sensor, one shared electronic pump.

**Base URL:** the deployed app origin, e.g. `https://<your-app>.emergent.host` (preview: `https://rayyan-conserve--944mngts.preview.emergentagent.com`). HTTPS only.
**Auth:** every request carries `X-Device-Key: <DEVICE_API_KEY>` (server env var, never in firmware repos). No browser login is needed.

| Endpoint | Method | Purpose |
|---|---|---|
| `/api/iot/telemetry` | POST | Sensor readings. Every 30–60 s idle, every 5 s while the pump runs |
| `/api/iot/commands/next` | GET | Poll every 5 s. Returns the oldest pending, non-expired command |
| `/api/iot/commands/{id}/ack` | POST | Accept or reject a command, sent before switching the pump |
| `/api/iot/commands/{id}/complete` | POST | Final delivered volume and the stop reason |

## Telemetry payload (units)
```json
{"device_id":"esp32-01","soil_a_vwc":0.112,"soil_b_vwc":0.098,"temperature_c":31.5,"humidity_pct":22,
 "tds_ppm":410,"flow_l_min":0.98,"volume_l":12.4,"pump_on":true,"power_w":34.2,"energy_wh":7.1,"command_id":"<id or null>"}
```
- `soil_*_vwc`: volumetric water content in m³/m³ (0–1). Values outside 0–0.6 are stored as invalid and never used.
- `volume_l`: cumulative litres measured by the flow sensor since the current start command.
- `power_w`: instantaneous pump power from the electricity meter (W, 0–3000). `energy_wh`: cumulative Wh since the current start command. When present they replace the nominal-power estimate in the dashboard and reports.
- `pump_on`: MUST be reported (true/false) so leak detection can distinguish "flow with pump off".
- Response `200 {"ok":true,"invalid_fields":[],"leaks":["high_flow"]}` · `401` bad key · `422` malformed body.

## Commands
```json
{"command":{"id":"…","type":"start","zone_id":"Z01","volume_l":45,"max_duration_min":60,"expires_at":"2026-…Z"}}
```
Types: `start`, `stop`, `emergency_stop`. Ack body: `{"accepted":true,"message":""}`. Complete body: `{"volume_l":44.8,"duration_s":2710,"energy_wh":26.3,"reason":"target_reached|max_duration|no_flow|stopped|leak"}`.

## Leak / abnormal-flow detection (live mode only)
Evaluated on every telemetry post. Each new incident creates a critical alert (`/api/leaks`) and queues an automatic stop command (`stop` with `run_id`, or `emergency_stop` when no run is active) with `"reason":"leak:<type>"`. The run becomes `leak_stopped`.
- `flow_pump_off`: flow > 0.1 L/min while `pump_on=false`.
- `flow_no_run`: flow > 0.1 L/min with no active live run.
- `high_flow`: during a run, flow > nominal (1 L/min) × `leak_flow_factor` (default 1.5).
- `over_volume`: during a run, delivered litres > target × `overvolume_factor` (default 1.2).
Firmware must still enforce its own local shut-off; the server stop command is a second layer, not a replacement.

## Firmware safety requirements (hardware team)
1. Ignore commands where `expires_at` is in the past.
2. Stop the pump locally at `volume_l`, at `max_duration_min`, after 60 s of zero flow, or after more than 30 s without server contact while the pump runs (watchdog).
3. The default state after any reboot is pump OFF.
4. The web emergency stop is **not** a substitute for local shut-off.
5. There is one shared pump. Without installed valves the backend reports activity at system level (`independent_valves=false`).

The server rejects physical start commands until an operator enables physical control in Settings and confirms the firmware safety tests (PIN required). Automatic physical irrigation is not implemented.
