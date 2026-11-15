# Screw torque iter 482 — rejected save keeps user_prefs.torque_wrench; MUA straight/angled recommendation + 422 detail format for UI fallback
import os, subprocess
import pytest, requests
from pymongo import MongoClient
from bson import ObjectId


def _env(k):
    for line in open('/app/frontend/.env'):
        if line.startswith(k + '='):
            return line.split('=', 1)[1].strip().strip('"')


BASE = (os.environ.get('EXPO_PUBLIC_BACKEND_URL') or _env('EXPO_PUBLIC_BACKEND_URL')).rstrip('/') + '/api'
P = "699fbfa15279dfa7819789b8"
CTX = "phase4_final"
SNAP = ["python", "/app/backend/tests/_iter479_snapshot.py"]
db = MongoClient(os.environ['MONGO_URL'])[os.environ['DB_NAME']]


@pytest.fixture(scope="module")
def ic():
    r = requests.post(BASE + '/auth/login', json={"identifier": "Abhijit.patil", "password": "Admin@123"})
    assert r.status_code == 200, r.text
    j = r.json(); s = requests.Session(); s.headers["Authorization"] = "Bearer " + (j.get("access_token") or j.get("token"))
    return s


@pytest.fixture(scope="module")
def uid():
    u = db.users.find_one({'$or': [{'username': 'Abhijit.patil'}, {'identifier': 'Abhijit.patil'}, {'email': 'Abhijit.patil@dental.edu'}]})
    return u['_id']


@pytest.fixture(scope="module", autouse=True)
def snapshot():
    subprocess.run(SNAP + ["snap"], check=True)
    yield
    subprocess.run(SNAP + ["restore"], check=True)


def pref(uid):
    d = db.user_prefs.find_one({'user_id': {'$in': [uid, str(uid)]}}) or {}
    return d.get('torque_wrench')


def joint(kind, v, reason=None):
    return {"kind": kind, "method": "torque_wrench", "applied_ncm": v, "reason_code": reason, "reason_note": None, "pending_final_torque": False,
            "retorqued_10min": None, "new_screw": None, "carried_forward": False}


def mua_body(angled, mua_v, reason=None, wrench=None):
    return {"context": CTX, "wrench": wrench, "implants": [
        {"fdi": "26", "retention": "bar_on_mua", "mua_angled": angled, "mua_changed": False, "healing_abutment_placed": None, "cement": None,
         "joints": [joint("multi_unit_abutment", mua_v, reason)]}]}


def active_count():
    return db.torque_records.count_documents({"procedure_id": P, "voided": {"$ne": True}})


# --- MUA recommendation depends on mua_angled
class TestMuaRecommendation:
    def test_straight_30_angled_15(self, ic):
        g = lambda a: ic.get(f"{BASE}/procedures/{P}/screw-torque/recommendation",
                             params={"context": CTX, "fdi": "26", "kind": "multi_unit_abutment", "mua_angled": a}).json()
        s, a = g("false"), g("true")
        assert s["min"] == 30, s
        assert a["min"] == 15, a
        assert "30" in s["text"] and "15" in a["text"]


# --- Rejected save must not change default wrench
class TestWrenchPrefOn422:
    def test_422_keeps_pref_unset(self, ic, uid):
        before = pref(uid)
        n = active_count()
        w = {"other": True, "type": "toggle", "last_calibrated_on": "2025-01-01"}
        r = ic.post(f"{BASE}/procedures/{P}/screw-torque", json=mua_body(True, 30, wrench=w))  # angled 15 → 30 is above
        assert r.status_code == 422, r.text
        assert r.json()["detail"] == "FDI 26 – Multi-unit abutment: choose a reason"
        assert pref(uid) == before, f"pref changed by rejected save: {pref(uid)}"
        assert active_count() == n

    def test_success_sets_pref_then_422_keeps_it(self, ic, uid):
        w1 = {"other": True, "type": "toggle", "last_calibrated_on": "2025-01-01"}
        r = ic.post(f"{BASE}/procedures/{P}/screw-torque", json=mua_body(False, 30, wrench=w1))  # straight 30 → in range
        assert r.status_code == 200, r.text
        p1 = pref(uid)
        assert p1 and p1.get("other") is True and p1.get("last_calibrated_on") == "2025-01-01"
        w2 = {"other": True, "type": "beam", "last_calibrated_on": "2024-06-06"}
        r = ic.post(f"{BASE}/procedures/{P}/screw-torque", json=mua_body(True, 30, wrench=w2))
        assert r.status_code == 422, r.text
        assert pref(uid) == p1, f"pref changed by rejected save: {pref(uid)}"

    def test_angled_with_reason_saves_above(self, ic):
        reasons = ic.get(f"{BASE}/screw-torque/meta").json()["reasons"]
        code = next(x["code"] for x in reasons if "W2" in x["for"] and x["code"] != "other")
        r = ic.post(f"{BASE}/procedures/{P}/screw-torque", json=mua_body(True, 30, reason=code))
        assert r.status_code == 200, r.text
        d = db.torque_records.find_one({"procedure_id": P, "fdi": "26", "joint_kind": "multi_unit_abutment", "superseded_by": None})
        assert d["applied_ncm"] == 30 and d["deviation"] == "above" and d["reason_code"] == code and d["recommended_min_ncm"] == 15
        cfg = db.procedures.find_one({"_id": ObjectId(P)})["screw_torque_cfg"][CTX]
        assert cfg["26"]["mua_angled"] is True
