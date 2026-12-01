"""Criterion: Homepage operating workspace loads with status bar, zones, mode etc."""


def test_dashboard_returns_expected_shape(client):
    resp = client.get("/dashboard")
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["mode"] == "simulation"
    zone_ids = {z["id"] for z in data["zones"]}
    assert {"Z01", "Z02"}.issubset(zone_ids)
    zb = next(z for z in data["zones"] if z["id"] == "Z02")
    assert zb["name"] == "المنطقة B"
