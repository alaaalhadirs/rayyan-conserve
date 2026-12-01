"""Criterion: experience sharing persistence & dedupe.
Seed experience from Z01 was already shared/adopted to Z02 by earlier smoke runs (per briefing).
Verify /memory lists it with the simulated-verification basis text, and that re-adopting via the
API returns 409 (dedupe) without creating a duplicate memory row.
"""


def test_memory_has_shared_experience_and_readopt_conflicts(client):
    mem = client.get("/memory")
    assert mem.status_code == 200, mem.text
    items = mem.json()
    shared = [m for m in items if m.get("kind") == "shared" and m.get("beneficiary_zone") == "Z02"]
    assert shared, f"expected at least one shared experience adopted to Z02 in /memory, got: {items}"
    assert "تم التحقق بالمحاكاة" in shared[0]["basis"]

    source_exp_id = shared[0]["derived_from"]
    resp = client.post(f"/experiences/{source_exp_id}/adopt", params={"target_zone": "Z02"})
    assert resp.status_code == 409, resp.text

    mem_after = client.get("/memory").json()
    dupes = [m for m in mem_after if m.get("derived_from") == source_exp_id and m.get("beneficiary_zone") == "Z02"]
    assert len(dupes) == 1, "adopt must not create a duplicate memory row on 409"
