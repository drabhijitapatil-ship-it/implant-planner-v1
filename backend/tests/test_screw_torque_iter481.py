# Screw torque iter 481 — GET /screw-torque/recommendation + atomic POST /screw-torque (validate all joints before writing)
import os, subprocess
import pytest, requests
from pymongo import MongoClient
from bson import ObjectId


def _env(k):
    for line in open('/app/frontend/.env'):
        if line.startswith(k + '='):
            return line.split('=', 1)[1].strip().strip('"')


BASE = (os.environ.get('EXPO_PUBLIC_BACKEND_URL') or _env('EXPO_PUBLIC_BACKEND_URL')).rstrip('/') + '/api'
P = "699fbfa15279dfa7819789b8"  # Phase 4 final case, FDIs 14/16/26 (default mua_screw)
CTX = "phase4_final"
SNAP = ["python", "/app/backend/tests/_iter479_snapshot.py"]
db = MongoClient(os.environ['MONGO_URL'])[os.environ['DB_NAME']]


def login(i, p):
    r = requests.post(BASE + '/auth/login', json={"identifier": i, "password": p})
    assert r.status_code == 200, r.text
    j = r.json(); s = requests.Session(); s.headers["Authorization"] = "Bearer " + (j.get("access_token") or j.get("token"))
    return s


@pytest.fixture(scope="module")
def ic():
    return login("Abhijit.patil", "Admin@123")


@pytest.fixture(scope="module", autouse=True)
def snapshot():
    subprocess.run(SNAP + ["snap"], check=True)
    yield
    subprocess.run(SNAP + ["restore"], check=True)


def rec(ic, **params):
    return ic.get(f"{BASE}/procedures/{P}/screw-torque/recommendation", params={"context": CTX, **params})


def active_count():
    return db.torque_records.count_documents({"procedure_id": P, "voided": {"$ne": True}})


# --- Recommendation endpoint
class TestRecommendation:
    def test_screw_direct_fdi26_osstem(self, ic):
        r = rec(ic, fdi="26", kind="prosthetic_screw_direct")
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["min"] == 30, d
        assert "30" in d["text"] and d["source"] != "none"
        assert "_id" not in d

    def test_abutment_screw_fdi16(self, ic):
        r = rec(ic, fdi="16", kind="abutment_screw")
        assert r.status_code == 200, r.text
        assert set(("min", "max", "source", "text")) <= set(r.json())

    def test_mua_angled_param(self, ic):
        a = rec(ic, fdi="26", kind="multi_unit_abutment", mua_angled="true")
        s = rec(ic, fdi="26", kind="multi_unit_abutment", mua_angled="false")
        assert a.status_code == 200 and s.status_code == 200
        print("MUA angled", a.json().get("text"), "| straight", s.json().get("text"))

    def test_unknown_context_400(self, ic):
        r = ic.get(f"{BASE}/procedures/{P}/screw-torque/recommendation", params={"context": "bogus", "fdi": "26", "kind": "abutment_screw"})
        assert r.status_code == 400

    def test_unknown_kind_400(self, ic):
        assert rec(ic, fdi="26", kind="bogus_kind").status_code == 400

    def test_unknown_fdi_404(self, ic):
        assert rec(ic, fdi="99", kind="abutment_screw").status_code == 404

    def test_unauthenticated(self):
        r = requests.get(f"{BASE}/procedures/{P}/screw-torque/recommendation", params={"context": CTX, "fdi": "26", "kind": "abutment_screw"})
        assert r.status_code in (401, 403)


def body(j16, j26):
    return {"context": CTX, "wrench": None, "implants": [
        {"fdi": "16", "retention": "cement", "mua_angled": None, "mua_changed": False, "healing_abutment_placed": None, "cement": None, "joints": [j16]},
        {"fdi": "26", "retention": "screw_direct", "mua_angled": None, "mua_changed": False, "healing_abutment_placed": None, "cement": None, "joints": [j26]}]}


def joint(kind, v, reason=None):
    return {"kind": kind, "method": "torque_wrench", "applied_ncm": v, "reason_code": reason, "reason_note": None, "pending_final_torque": False,
            "retorqued_10min": None, "new_screw": None, "carried_forward": False}


# --- Atomic save
class TestAtomicSave:
    def test_422_writes_nothing(self, ic):
        r16 = rec(ic, fdi="16", kind="abutment_screw").json()
        ok16 = int(r16["min"]) if r16.get("min") else 30
        before_n = active_count()
        before_cfg = db.procedures.find_one({"_id": ObjectId(P)}, {"screw_torque_cfg": 1}).get("screw_torque_cfg")
        r = ic.post(f"{BASE}/procedures/{P}/screw-torque", json=body(joint("abutment_screw", ok16), joint("prosthetic_screw_direct", 25)))
        assert r.status_code == 422, r.text
        assert "26" in r.json()["detail"] and "reason" in r.json()["detail"]
        assert active_count() == before_n, "records written despite 422"
        after_cfg = db.procedures.find_one({"_id": ObjectId(P)}, {"screw_torque_cfg": 1}).get("screw_torque_cfg")
        assert after_cfg == before_cfg

    def test_with_reason_saves_both(self, ic):
        reasons = ic.get(f"{BASE}/screw-torque/meta").json()["reasons"]
        w1 = next(x["code"] for x in reasons if "W1" in x["for"] and x["code"] != "other")
        r16 = rec(ic, fdi="16", kind="abutment_screw").json()
        ok16 = int(r16["min"]) if r16.get("min") else 30
        before_n = active_count()
        r = ic.post(f"{BASE}/procedures/{P}/screw-torque", json=body(joint("abutment_screw", ok16), joint("prosthetic_screw_direct", 25, w1)))
        assert r.status_code == 200, r.text
        assert active_count() == before_n + 2
        d = db.torque_records.find_one({"procedure_id": P, "fdi": "26", "joint_kind": "prosthetic_screw_direct", "superseded_by": None})
        assert d["applied_ncm"] == 25 and d["deviation"] == "below" and d["reason_code"] == w1
        cfg = db.procedures.find_one({"_id": ObjectId(P)})["screw_torque_cfg"][CTX]
        assert cfg["26"]["retention"] == "screw_direct" and cfg["16"]["retention"] == "cement"
        # GET reflects the new recommendation + record
        g = ic.get(f"{BASE}/procedures/{P}/screw-torque", params={"context": CTX}).json()
        c26 = next(c for c in g["implants"] if c["fdi"] == "26")
        assert c26["retention"] == "screw_direct" and c26["joints"][0]["record"]["applied_ncm"] == 25
