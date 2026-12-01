"""All criteria that mutate shared global state (mode, active run, baseline) live in ONE
module so pytest-xdist's loadscope distribution keeps them on a single worker and therefore
sequential relative to each other, avoiding cross-test races on shared settings/runs.

Covers:
- predictive simulation never creates a run / never calls hardware
- simulated irrigation execution + concurrent-run 409 guard
- savings baseline set/clear round trip
- live mode safety & PIN (wrong pin 401, correct pin switches mode, live run 403, restore sim)
"""


def test_1_simulate_returns_result_without_creating_run(client):
    before = client.get("/runs")
    assert before.status_code == 200
    before_count = len(before.json())

    resp = client.post("/simulate", json={"zone_id": "Z01", "volume_l": 10, "delay_h": 0})
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert "after_vwc" in data and "recommendation" in data

    after = client.get("/runs")
    assert after.status_code == 200
    assert len(after.json()) == before_count, "simulate must not create a run"


def test_2_create_run_then_second_conflicts_and_stop_works(client):
    s = client.get("/settings").json()
    assert s["mode"] == "simulation"

    active = [r for r in client.get("/runs").json() if r["status"] in ("awaiting_device", "running", "pending")]
    created_here = False
    if not active:
        resp = client.post("/runs", json={"zone_id": "Z01", "volume_l": 5})
        assert resp.status_code == 200, resp.text
        run = resp.json()
        assert run["status"] in ("awaiting_device", "running")
        created_here = True
        run_id = run["id"]
    else:
        run_id = active[0]["id"]

    resp2 = client.post("/runs", json={"zone_id": "Z02", "volume_l": 5})
    assert resp2.status_code == 409, resp2.text

    if created_here:
        stop = client.post(f"/runs/{run_id}/stop")
        assert stop.status_code == 200, stop.text
        assert stop.json()["status"] == "stopped"


def test_3_baseline_set_and_clear_round_trip(client):
    resp = client.post("/settings/baseline", json={"liters_per_day": 55, "source": "tscheck", "note": "tscheck-baseline", "pin": "1234"})
    assert resp.status_code == 200, resp.text
    assert resp.json()["baseline"]["liters_per_day"] == 55

    got = client.get("/settings").json()
    assert got["baseline"]["liters_per_day"] == 55

    clear = client.post("/settings/baseline", json={"clear": True, "pin": "1234"})
    assert clear.status_code == 200, clear.text
    assert clear.json()["baseline"] is None

    restored = client.get("/settings").json()
    assert restored["baseline"] is None


def test_4_mode_pin_and_live_run_blocked(client):
    resp = client.post("/settings/mode", json={"mode": "live", "pin": "0000"})
    assert resp.status_code == 401, resp.text

    resp = client.post("/settings/mode", json={"mode": "live", "pin": "1234"})
    assert resp.status_code == 200, resp.text
    assert resp.json()["mode"] == "live"

    try:
        # Previously crashed with 500 (engine.build_features hit trend_vwc_h=None before reaching
        # the live/physical_control_enabled gate). Now fixed: live/PIN/physical-control checks run
        # before any feature-building that needs live telemetry, so this is a clean 403, never a 500.
        run_resp = client.post("/runs", json={"zone_id": "Z01", "volume_l": 5, "pin": "1234", "override_review": True})
        assert run_resp.status_code == 403, run_resp.text
        assert run_resp.status_code != 500

        # Same guarantee for Z02 regardless of which 4xx reason applies (review/insufficient-data/
        # physical-control/pin) - the contract under test is "never 500", not a specific 4xx code.
        run_resp_z02 = client.post("/runs", json={"zone_id": "Z02", "volume_l": 5, "pin": "1234", "override_review": True})
        assert 400 <= run_resp_z02.status_code < 500, run_resp_z02.text
    finally:
        back = client.post("/settings/mode", json={"mode": "simulation", "pin": "1234"})
        assert back.status_code == 200
        assert back.json()["mode"] == "simulation"
