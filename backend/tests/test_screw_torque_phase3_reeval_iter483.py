# Screw torque iter 483 — Phase 3 re-evaluation: phase2_reference on phase3_second_stage + provisional_prosthesis_type in phase3_data
import os, datetime as dt
import pytest, requests
from pymongo import MongoClient
from bson import ObjectId


def _env(k):
    for line in open('/app/frontend/.env'):
        if line.startswith(k + '='):
            return line.split('=', 1)[1].strip().strip('"')


BASE = (os.environ.get('EXPO_PUBLIC_BACKEND_URL') or _env('EXPO_PUBLIC_BACKEND_URL')).rstrip('/') + '/api'
P = "6a8337dd64ad3269dc584a69"   # Test Patient Zygoma — phase2_approved, per-implant PCs: ZR1/ZL1/PR1 Immediate, 14 cover, 24 HA
START = dt.datetime.now(dt.timezone.utc)
db = MongoClient(os.environ['MONGO_URL'])[os.environ['DB_NAME']]
STATE = {}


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
    orig = db.procedures.find_one({"_id": ObjectId(P)})
    ids = [d["_id"] for d in db.torque_records.find({"procedure_id": P})]
    yield
    db.procedures.replace_one({"_id": ObjectId(P)}, orig)
    db.torque_records.delete_many({"procedure_id": P, "_id": {"$nin": ids}})


def sec(s, ctx):
    r = s.get(f"{BASE}/procedures/{P}/screw-torque", params={"context": ctx})
    assert r.status_code == 200, r.text
    return r.json()


# Phase 2 torque save (seed reference values)
class TestPhase2Seed:
    def test_phase2_only_immediate_and_save(self, ic):
        d = sec(ic, "phase2_temporary")
        fdis = [c["fdi"] for c in d["implants"]]
        assert len(fdis) == 3, fdis  # 3 immediate idxs (0,1,2) of resolved implants -> ZR1/ZR2/ZL1 on this case
        imps = []
        for i, c in enumerate(d["implants"]):
            k = c["joints"][0]["kind"]
            STATE[c["fdi"]] = (k, 10 + i)
            imps.append({"fdi": c["fdi"], "retention": c["retention"],
                         "joints": [{"kind": k, "method": "torque_wrench", "applied_ncm": 10 + i, "reason_code": "temporary_reduced"}]})
        r = ic.post(f"{BASE}/procedures/{P}/screw-torque", json={"context": "phase2_temporary", "visit_date": "2026-01-10", "implants": imps})
        assert r.status_code == 200, r.text
        assert r.json()["saved"] is True


# phase2_reference on phase3_second_stage
class TestPhase2Reference:
    def test_phase3_joints_have_reference_and_empty_record(self, ic):
        d = sec(ic, "phase3_second_stage")
        cards = {c["fdi"]: c for c in d["implants"]}
        for fdi, (k, ncm) in STATE.items():
            assert fdi in cards, f"{fdi} missing from phase3_second_stage"
            j = next(x for x in cards[fdi]["joints"] if x["kind"] == k)
            assert j["phase2_reference"] == {"applied_ncm": ncm, "method": "torque_wrench", "visit_date": "2026-01-10"}, j["phase2_reference"]
            assert j["record"] is None
        for fdi, c in cards.items():
            if fdi not in STATE:
                assert all(x["phase2_reference"] is None for x in c["joints"])

    def test_reference_is_latest_phase2(self, ic):
        fdi = "ZR1"; k, _ = STATE[fdi]
        card = next(c for c in sec(ic, "phase2_temporary")["implants"] if c["fdi"] == fdi)
        r = ic.post(f"{BASE}/procedures/{P}/screw-torque", json={"context": "phase2_temporary", "visit_date": "2026-01-11", "implants": [
            {"fdi": fdi, "retention": card["retention"], "joints": [{"kind": k, "method": "torque_wrench", "applied_ncm": 20, "reason_code": "temporary_reduced"}]}]})
        assert r.status_code == 200, r.text
        STATE[fdi] = (k, 20)
        j = next(x for c in sec(ic, "phase3_second_stage")["implants"] if c["fdi"] == fdi for x in c["joints"] if x["kind"] == k)
        assert j["phase2_reference"]["applied_ncm"] == 20 and j["phase2_reference"]["visit_date"] == "2026-01-11"

    @pytest.mark.parametrize("ctx", ["phase2_temporary", "phase3_delayed_temporary", "phase4_final"])
    def test_other_contexts_reference_null(self, ic, ctx):
        d = sec(ic, ctx)
        assert all(j.get("phase2_reference") is None for c in d["implants"] for j in c["joints"])


# Stage 2 surgical submit stores provisional re-evaluation; then phase3 torque saves as new records
class TestStage2SubmitProvisional:
    def test_submit_stores_provisional(self, ic):
        r = ic.post(f"{BASE}/procedures/{P}/stage2/surgical", json={"checklist_items": {}, "provisional_prosthesis_type": "Other",
                                                                      "provisional_prosthesis_type_other": "TEST_PMMA bridge"})
        assert r.status_code == 200, r.text
        g = ic.get(f"{BASE}/procedures/{P}").json()
        p3 = g.get("phase3_data") or {}
        assert p3.get("provisional_prosthesis_type") == "Other"
        assert p3.get("provisional_prosthesis_type_other") == "TEST_PMMA bridge"
        assert (g.get("phase2_data") or {}).get("prosthesis_type") == "Fixed"  # Phase 2 value untouched

    def test_overlong_provisional_rejected(self, ic):
        r = ic.post(f"{BASE}/procedures/{P}/stage2/surgical", json={"provisional_prosthesis_type": "x" * 201})
        assert r.status_code == 422

    def test_phase3_torque_new_records_phase2_kept(self, ic):
        fdi = "ZL1"; k, ncm = STATE[fdi]
        card = next(c for c in sec(ic, "phase3_second_stage")["implants"] if c["fdi"] == fdi)
        r = ic.post(f"{BASE}/procedures/{P}/screw-torque", json={"context": "phase3_second_stage", "implants": [
            {"fdi": fdi, "retention": card["retention"], "joints": [{"kind": k, "method": "torque_wrench", "applied_ncm": 15, "reason_code": "temporary_reduced"}]}]})
        assert r.status_code == 200, r.text
        j = next(x for c in sec(ic, "phase3_second_stage")["implants"] if c["fdi"] == fdi for x in c["joints"] if x["kind"] == k)
        assert j["record"]["applied_ncm"] == 15 and j["record"]["context"] == "phase3_second_stage"
        assert j["phase2_reference"]["applied_ncm"] == ncm
        p2 = next(x for c in sec(ic, "phase2_temporary")["implants"] if c["fdi"] == fdi for x in c["joints"] if x["kind"] == k)
        assert p2["record"]["applied_ncm"] == ncm
