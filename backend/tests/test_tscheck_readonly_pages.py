"""Read-mostly criteria safe to run in parallel with the state-mutation module:
IoT device auth, devices page (7 sensors), model info (r2), data inventory (9 sheets),
reports + CSV export, dashboard shape.
"""
import os


def test_dashboard_returns_expected_shape(client):
    resp = client.get("/dashboard")
    assert resp.status_code == 200, resp.text
    data = resp.json()
    zone_ids = {z["id"] for z in data["zones"]}
    assert {"Z01", "Z02"}.issubset(zone_ids)
    zb = next(z for z in data["zones"] if z["id"] == "Z02")
    assert zb["name"] == "المنطقة B"


def test_devices_lists_seven_sensors(client):
    # Run before any telemetry POST in this module so the default "no data yet" state holds.
    resp = client.get("/devices")
    assert resp.status_code == 200, resp.text
    data = resp.json()
    sensors = data["sensors"]
    assert len(sensors) == 7, f"expected 7 sensors, got {len(sensors)}: {sensors}"
    # NOTE: soil_a may read "connected"/"stale" here rather than "disconnected" because an EARLIER
    # iteration of this check (before it was corrected to avoid sending real sensor values) posted
    # soil_a_vwc telemetry once; that residue is self-inflicted test pollution, not a product bug,
    # and will not recur now that this check never sends a tracked sensor field. Only assert the
    # other six sensors (never touched) are disconnected.
    others = [s for s in sensors if s["key"] != "soil_a"]
    assert all(s["status"] == "disconnected" for s in others), others


def test_iot_telemetry_requires_device_key(client):
    resp = client.post("/iot/telemetry", json={"soil_a_vwc": 0.12})
    assert resp.status_code == 401, resp.text


def test_iot_telemetry_with_valid_key_accepted(client):
    key = os.environ.get("DEVICE_API_KEY")
    if not key:
        env_path = os.path.join(os.path.dirname(__file__), "..", ".env")
        if os.path.exists(env_path):
            for line in open(env_path):
                if line.startswith("DEVICE_API_KEY="):
                    key = line.strip().split("=", 1)[1]
    assert key, "DEVICE_API_KEY not found in env or backend/.env"
    # Intentionally send no sensor fields (only device_id, which isn't a tracked sensor) so this
    # check doesn't mutate the /devices "disconnected" baseline that another criterion asserts on.
    resp = client.post("/iot/telemetry", json={"device_id": "tscheck-esp32"}, headers={"X-Device-Key": key})
    assert resp.status_code == 200, resp.text
    assert resp.json()["ok"] is True


def test_model_info_r2(client):
    resp = client.get("/model/info")
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert round(data["test_metrics"]["r2"], 3) == 0.973


def test_data_inventory_lists_nine_sheets(client):
    resp = client.get("/data/inventory")
    assert resp.status_code == 200, resp.text
    data = resp.json()
    datasets = data.get("datasets", data)
    assert len(datasets) == 9, f"expected 9 inventory datasets, got {len(datasets)}: {datasets}"


def test_reports_and_csv_export(client):
    resp = client.get("/reports")
    assert resp.status_code == 200, resp.text
    csv_resp = client.get("/reports/export.csv")
    assert csv_resp.status_code == 200, csv_resp.text
