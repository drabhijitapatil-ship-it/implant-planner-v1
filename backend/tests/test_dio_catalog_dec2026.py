"""DIO UF II / UF III (Dec 2026) — DIO India Products Catalogue Ver 4.

In-process (mongomock), no live server:
  • fixture grid and order codes
  • implant_library_data.SYSTEMS / implant_catalog_seed.CATALOG_EXTRA wiring
  • drilling sequence read from the kit trays, and the generate endpoint
  • Suggest Me indications (selection guide p.13)
  • nothing invented: no torque / rpm values anywhere in the DIO data
"""
import asyncio
import os

os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_dio")

import pytest
from fastapi.testclient import TestClient
from mongomock_motor import AsyncMongoMockClient

import dio_catalog as dio
import server

SYSTEMS = ("UF II Narrow", "UF II Regular", "UF II Wide", "UF III")


def run(coro):
    return asyncio.run(coro)


@pytest.fixture()
def client(monkeypatch):
    db = AsyncMongoMockClient()["dio_test"]
    monkeypatch.setattr(server, "db", db)
    server.app.dependency_overrides[server.get_current_user] = lambda: {
        "id": "u1", "role": "administrator", "name": "Test"}
    yield TestClient(server.app), db
    server.app.dependency_overrides.clear()


# ── fixture grid ───────────────────────────────────────────────────────────
def test_library_sizes_counts():
    from implant_library_data import SYSTEMS as LIB
    counts = {s: len(LIB[("DIO", s)]) for s in SYSTEMS}
    # Narrow 2×5; Regular 3.8×7 + 4×9; Wide 2×7 + 6; UF III 4 + 3×5
    assert counts == {"UF II Narrow": 10, "UF II Regular": 43, "UF II Wide": 20, "UF III": 19}


def test_order_codes():
    assert dio.order_code("UF II Narrow", 3.0, 8.5) == "UF(II)N 3008SF"
    assert dio.order_code("UF II Narrow", 3.3, 15) == "UF(II)N 3315SF"
    assert dio.order_code("UF II Narrow", 3.3, 15, "UV") is None  # UV stops at 13 mm
    assert dio.order_code("UF II Regular", 4.5, 10, with_cover_screw=True) == "UF(II) 4510S"
    assert dio.order_code("UF II Regular", 5.5, 5.5, "UV") == "UF(II) 5505UV3"
    assert dio.order_code("UF II Wide", 5.9, 5.5) == "UF(II) 6005SF"
    assert dio.order_code("UF II Wide", 6.9, 15) == "UF(II) 7015SF"
    assert dio.order_code("UF II Wide", 6.9, 10, "UV") is None
    assert dio.order_code("UF II Wide", 6.9, 5.5) is None
    assert dio.order_code("UF III", 5.0, 13, "UV") == "UFIII 5013UV3"
    assert dio.order_code("UF III", 3.8, 7) is None


# ── catalog records ────────────────────────────────────────────────────────
def test_catalog_records_seeded_and_complete(client):
    from implant_catalog_seed import CATALOG_EXTRA
    keys = {r["key"] for r in CATALOG_EXTRA}
    assert {f"DIO|{s}" for s in SYSTEMS} <= keys

    _, db = client
    run(server._seed_implant_catalog())
    docs = {d["key"]: d for d in run(db.implant_catalog.find({"brand": "DIO"}).to_list(10))}
    assert set(docs) == {f"DIO|{s}" for s in SYSTEMS}
    narrow, regular = docs["DIO|UF II Narrow"], docs["DIO|UF II Regular"]
    n_parts = {p for c in narrow["components"] for p in c["part_numbers"]}
    r_parts = {p for c in regular["components"] for p in c["part_numbers"]}
    assert {"UNSCS 2700S", "UNSHA 4560", "UNHL 40401H", "MSAN 4801", "02961"} <= n_parts
    assert {"SSCS 3400S", "SSHA 6547", "UFHL 45401H", "MSA 4807", "HSCAN 781H", "MAA 483530N"} <= r_parts
    assert not (n_parts & {"SSCS 3400", "SSHA 4020"}), "Regular-Wide parts leaked into Narrow"
    assert any(c["subtype"].startswith("DeSR") for c in regular["components"])
    assert regular["implant"]["hex_mm"] == 2.5 and narrow["implant"]["hex_mm"] == 1.7


def test_no_invented_torque_or_speed():
    for rec in dio.CATALOG_RECORDS:
        for c in rec["components"]:
            assert not any(k.startswith(("torque", "recommended_torque")) for k in c), c
    for s in SYSTEMS:
        for st in dio.generate_dio_protocol(s, sorted(dio.FIXTURES[s])[0],
                                            dio.FIXTURES[s][sorted(dio.FIXTURES[s])[0]]["hsa"][1], "D2"):
            assert st["rpm"] == "Not in DIO catalogue"


# ── drilling ──────────────────────────────────────────────────────────────
def _seq(system, d, L, bone="D2"):
    return [(s["drill_type"], s["diameter"]) for s in dio.generate_dio_protocol(system, d, L, bone)]


def test_tray_sequences():
    assert _seq("UF II Narrow", 3.3, 10) == [
        ("Starter Drill", "—"), ("Initial Drill", 2.0), ("Final Drill", 2.7),
        ("Profile Drill", 3.3), ("Implant Placement", 3.3)]
    assert _seq("UF II Regular", 4.5, 11.5) == [
        ("Starter Drill", "—"), ("Initial Drill", 2.0), ("Sequential Drill", 2.7), ("Sequential Drill", 3.0),
        ("Sequential Drill", 3.2), ("Final Drill", 3.8), ("Profile Drill", 4.5), ("Implant Placement", 4.5)]
    wide = _seq("UF II Wide", 6.9, 10)
    assert wide[-5:] == [("Sequential Drill", 5.5), ("Final Drill", 6.0), ("Profile Drill", 6.9),
                         ("Tap Drill", 6.9), ("Implant Placement", 6.9)]
    assert ("Sequential Drill", 4.3) in wide
    # Ø5.5 regular: no final drill on any tray — must say so, not guess
    r55 = dio.generate_dio_protocol("UF II Regular", 5.5, 10, "D2")
    assert r55[-2]["diameter"] == "—" and dio.NOT_RECORDED in r55[-2]["note"]
    # same sequence for every bone type (DIO prints none)
    assert _seq("UF III", 4.0, 10, "D1") == _seq("UF III", 4.0, 10, "D4")
    assert "1–4 steps" in dio.generate_dio_protocol("UF III", 4.0, 10, "D4")[-2]["note"]
    # long and short fixtures are flagged
    assert "15 mm guided final drill" in " ".join(s["note"] for s in dio.generate_dio_protocol("UF II Regular", 4.0, 16, "D2"))
    assert "7 mm" in " ".join(s["note"] for s in dio.generate_dio_protocol("UF II Regular", 4.0, 5.5, "D2"))
    assert dio.generate_dio_protocol("UF II Regular", 4.2, 10, "D2") == []


def test_generate_endpoint(client):
    c, _ = client
    r = c.post("/api/drilling-protocols/generate", json={
        "brand": "DIO", "system": "UF II Regular", "diameter": 4.0, "length": 10, "bone_density": "D3"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["system_name"] == "DIO UF II Regular"
    assert "bone-density modification not printed" in body["protocol_type"]
    assert any("Not specified by DIO catalogue" in n for n in body["notes"])
    assert not any("35-45" in n for n in body["notes"])
    assert body["steps"][-1]["drill_type"] == "Implant Placement"
    assert "UF(II) 4010SF" in body["steps"][-1]["note"]


# ── indications / Suggest Me ───────────────────────────────────────────────
def test_indications_and_systems_endpoint(client):
    c, db = client
    from implant_library_data import SYSTEMS as LIB
    rows = [{"brand": b, "system": s, "diameter": float(d), "length": float(L)}
            for (b, s), sizes in LIB.items() if b == "DIO" for d, L in sizes]
    run(db.implant_library.insert_many(rows))
    r = c.get("/api/implant-library/systems")
    assert r.status_code == 200, r.text
    got = {s["system"]: s for s in r.json() if s["brand"] == "DIO"}
    assert set(got) == set(SYSTEMS)
    assert got["UF II Regular"]["count"] == 43 and 5.5 in got["UF II Regular"]["lengths"]
    uf3 = got["UF III"]
    assert uf3["indication"] and "41" not in uf3["restricted_teeth"] and "16" in uf3["restricted_teeth"]
    assert "restricted_teeth" not in got["UF II Narrow"]


def test_frontend_details_in_sync():
    import implant_indications as ii
    ts = open(os.path.join(os.path.dirname(__file__), "..", "..", "frontend", "constants",
                           "implantIndications.ts"), encoding="utf-8").read()
    for key, val in dio.SYSTEM_DETAILS.items():
        assert ii.get_details("DIO", key[4:].upper()) == val
        assert f"'{key}'" in ts and val["indications"] in ts
