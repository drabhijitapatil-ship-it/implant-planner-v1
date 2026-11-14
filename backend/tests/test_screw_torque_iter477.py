# Screw torque retest (iter 477) — Phase 5 complication upsert/remove, DT delete voids carried_forward, Nobel MUA recommendation
import os, datetime as dt
import pytest, requests
from pymongo import MongoClient
from bson import ObjectId

def _env(k):
    for line in open('/app/frontend/.env'):
        if line.startswith(k + '='):
            return line.split('=', 1)[1].strip().strip('"')
BASE = (os.environ.get('EXPO_PUBLIC_BACKEND_URL') or _env('EXPO_PUBLIC_BACKEND_URL')).rstrip('/') + '/api'
P_MUA = "699fbfa15279dfa7819789b8"   # All on 4, Nobel FDI 16 MUA
P_FIN = "69cfb036a19e1d1819e0f6fd"   # final delivered, Nobel Active FDI 14
P_DEL = "69f640160ae04a75cf8d0cd8"   # Delayed loading, BLT 31/32/41
START = dt.datetime.now(dt.timezone.utc)
db = MongoClient(os.environ['MONGO_URL'])[os.environ['DB_NAME']]
CREATED = {"dts": []}


def login(i, p):
    r = requests.post(BASE + '/auth/login', json={"identifier": i, "password": p})
    assert r.status_code == 200, r.text
    j = r.json(); s = requests.Session(); s.headers["Authorization"] = "Bearer " + (j.get("access_token") or j.get("token"))
    return s


@pytest.fixture(scope="module")
def ic():
    return login("Abhijit.patil", "Admin@123")


@pytest.fixture(scope="module", autouse=True)
def cleanup():
    yield
    pids = [P_MUA, P_FIN, P_DEL]
    db.torque_records.delete_many({"procedure_id": {"$in": pids}, "recorded_at": {"$gte": START}})
    db.screw_events.delete_many({"procedure_id": {"$in": pids}, "recorded_at": {"$gte": START}})
    for d in CREATED["dts"]:
        db.delayed_temporaries.delete_one({"_id": ObjectId(d)})
    for p in pids:
        db.procedures.update_one({"_id": ObjectId(p)}, {"$unset": {"screw_torque_cfg": "", "screw_complications": ""}})
    db.user_prefs.update_many({"torque_wrench": {"$exists": True}}, {"$unset": {"torque_wrench": ""}})


def comps():
    return db.procedures.find_one({"_id": ObjectId(P_FIN)}).get("screw_complications") or []


# Phase 5: one complication per visit/FDI/joint; removed when finding becomes non-complication
class TestPhase5Complications:
    def test_resave_keeps_one_then_removed(self, ic):
        u = f"{BASE}/procedures/{P_FIN}/screw-events"
        ev = {"fdi": "14", "joint_kind": "prosthetic_screw_direct"}
        body = {"visit_id": "TEST_v477", "visit_date": "2026-05-01", "events": [{**ev, "finding": "loose_retightened", "applied_ncm": 30}]}
        for _ in range(3):
            r = ic.post(u, json=body); assert r.status_code == 200, r.text
        c = [x for x in comps() if x["visit_id"] == "TEST_v477"]
        assert len(c) == 1, c
        r = ic.post(u, json={**body, "events": [{**ev, "finding": "checked_tight"}]}); assert r.status_code == 200, r.text
        assert [x for x in comps() if x["visit_id"] == "TEST_v477"] == []
        # back to loose → exactly one again, linked to the latest active event
        r = ic.post(u, json=body); assert r.status_code == 200
        c = [x for x in comps() if x["visit_id"] == "TEST_v477"]
        active = db.screw_events.find_one({"procedure_id": P_FIN, "visit_id": "TEST_v477", "superseded_by": None})
        assert len(c) == 1 and c[0]["event_id"] == str(active["_id"])


# Nobel MUA recommendation (BR-06)
class TestNobelMua:
    def test_mua_values(self, ic):
        r = ic.post(f"{BASE}/procedures/{P_MUA}/screw-torque", json={"context": "phase4_final", "implants": [{"fdi": "16", "retention": "mua_screw", "joints": []}]})
        assert r.status_code == 200, r.text
        card = next(c for c in r.json()["implants"] if c["fdi"] == "16")
        j = {x["kind"]: x["recommended"] for x in card["joints"]}
        print("Nobel 16:", card.get("system"), j)
        assert j["prosthetic_screw_on_mua"]["text"] == "No manufacturer value on file"
        assert j["multi_unit_abutment"]["text"] == "Recommended 35 Ncm"


# Deleting a delayed temporary voids carried_forward phase4 copies for its FDIs
class TestDtDeleteVoidsCarry:
    def test_void(self, ic):
        opt = ic.get(f"{BASE}/procedures/{P_DEL}/delayed-temporaries").json()["options"][0]
        d = ic.post(f"{BASE}/procedures/{P_DEL}/delayed-temporaries", json={"temporary_type": opt, "implant_fdis": ["31"], "delivered_on": "2026-01-05", "note": "TEST_dt477"}).json()
        CREATED["dts"].append(d["id"])
        r = ic.post(f"{BASE}/procedures/{P_DEL}/screw-torque", json={"context": "phase3_delayed_temporary", "delayed_temporary_id": d["id"],
                    "implants": [{"fdi": "31", "retention": "mua_screw", "joints": [{"kind": "multi_unit_abutment", "applied_ncm": 30}]}]})
        assert r.status_code == 200, r.text
        sec = ic.get(f"{BASE}/procedures/{P_DEL}/screw-torque", params={"context": "phase4_final"}).json()
        c31 = next(c for c in sec["implants"] if c["fdi"] == "31")
        cf = c31["joints"][0]["carry_forward"]; print("carry_forward:", cf)
        assert cf and cf["applied_ncm"] == 30
        r = ic.post(f"{BASE}/procedures/{P_DEL}/screw-torque", json={"context": "phase4_final",
                    "implants": [{"fdi": "31", "retention": "mua_screw", "joints": [{"kind": "multi_unit_abutment", "carried_forward": True}]}]})
        assert r.status_code == 200, r.text
        cfrec = db.torque_records.find_one({"procedure_id": P_DEL, "fdi": "31", "context": "phase4_final", "carried_forward": True, "superseded_by": None})
        assert cfrec and not cfrec.get("voided")
        assert ic.delete(f"{BASE}/procedures/{P_DEL}/delayed-temporaries/{d['id']}").status_code == 200
        assert db.torque_records.find_one({"_id": cfrec["_id"]}).get("voided") is True
        sec = ic.get(f"{BASE}/procedures/{P_DEL}/screw-torque", params={"context": "phase4_final"}).json()
        j = next(c for c in sec["implants"] if c["fdi"] == "31")["joints"][0]
        print("phase4 after delete:", j["record"], j["carry_forward"])
        assert j["record"] is None and j["carry_forward"] is None
        rv = ic.get(f"{BASE}/procedures/{P_DEL}/screw-torque/research-values").json()["values"].get("31", {})
        assert not any(v == 30 for v in rv.values()), rv
