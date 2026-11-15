# Screw torque iter 484 — Phase 3 (phase3_second_stage) must NOT carry forward Phase 2 MUA; blank MUA submit saves nothing; phase2_reference intact
import os, datetime as dt
import pytest, requests
from pymongo import MongoClient
from bson import ObjectId


def _env(k):
    for line in open('/app/frontend/.env'):
        if line.startswith(k + '='):
            return line.split('=', 1)[1].strip().strip('"')


BASE = (os.environ.get('EXPO_PUBLIC_BACKEND_URL') or _env('EXPO_PUBLIC_BACKEND_URL')).rstrip('/') + '/api'
P = "6a8337dd64ad3269dc584a69"
db = MongoClient(os.environ['MONGO_URL'])[os.environ['DB_NAME']]
S = {}


@pytest.fixture(scope="module")
def ic():
    r = requests.post(BASE + '/auth/login', json={"identifier": "Abhijit.patil", "password": "Admin@123"})
    assert r.status_code == 200, r.text
    j = r.json(); s = requests.Session(); s.headers["Authorization"] = "Bearer " + (j.get("access_token") or j.get("token"))
    return s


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


class TestPhase3NoCarryForward:
    # seed Phase 2 on both joints (MUA 25 / PS 15) for all immediate implants
    def test_seed_phase2_both_joints(self, ic):
        d = sec(ic, "phase2_temporary")
        S["fdis"] = [c["fdi"] for c in d["implants"]]
        assert len(S["fdis"]) == 3
        imps = [{"fdi": c["fdi"], "retention": c["retention"], "mua_angled": False,
                 "joints": [{"kind": j["kind"], "method": "torque_wrench", "applied_ncm": 25 if j["kind"] == "multi_unit_abutment" else 15,
                             "reason_code": "temporary_reduced"} for j in c["joints"]]} for c in d["implants"]]
        S["kinds"] = {c["fdi"]: [j["kind"] for j in c["joints"]] for c in d["implants"]}
        r = ic.post(f"{BASE}/procedures/{P}/screw-torque", json={"context": "phase2_temporary", "visit_date": "2026-01-10", "implants": imps})
        assert r.status_code == 200, r.text
        assert any("multi_unit_abutment" in v for v in S["kinds"].values()), S["kinds"]

    # GET phase3: no carry_forward from phase2, phase2_reference present, record null
    def test_phase3_mua_no_carry_forward(self, ic):
        d = sec(ic, "phase3_second_stage")
        by = {c["fdi"]: c for c in d["implants"]}
        n_mua = 0
        for f in S["fdis"]:
            assert f in by, f"{f} missing in phase3 implants {list(by)}"
            for j in by[f]["joints"]:
                assert j["carry_forward"] is None, (f, j["kind"], j["carry_forward"])
                assert j["record"] is None
                ref = j["phase2_reference"]
                assert ref and ref["applied_ncm"] == (25 if j["kind"] == "multi_unit_abutment" else 15), (f, j["kind"], ref)
                assert ref["visit_date"] == "2026-01-10"
                n_mua += j["kind"] == "multi_unit_abutment"
        assert n_mua >= 1
        assert not any(c["mua_changed"] for c in d["implants"])

    # Phase 2 section still shows its own records; phase2_reference null outside phase3
    def test_phase2_context_unaffected(self, ic):
        d = sec(ic, "phase2_temporary")
        for c in d["implants"]:
            for j in c["joints"]:
                assert j["record"] and j["record"]["applied_ncm"] in (25, 15)
                assert j["phase2_reference"] is None

    # Submit Phase 3 with blank MUA + PS value -> only PS saved, no carried_forward record
    def test_phase3_blank_mua_saves_nothing(self, ic):
        d = sec(ic, "phase3_second_stage")
        imps = []
        for c in d["implants"]:
            if c["fdi"] not in S["fdis"]:
                continue
            imps.append({"fdi": c["fdi"], "retention": c["retention"], "mua_angled": False, "mua_changed": False,
                         "joints": [{"kind": j["kind"], "method": "torque_wrench", "carried_forward": False,
                                     "applied_ncm": None if j["kind"] == "multi_unit_abutment" else 15,
                                     "reason_code": "temporary_reduced"} for j in c["joints"]]})
        r = ic.post(f"{BASE}/procedures/{P}/screw-torque", json={"context": "phase3_second_stage", "visit_date": "2026-01-20", "implants": imps})
        assert r.status_code == 200, r.text
        recs = list(db.torque_records.find({"procedure_id": P, "context": "phase3_second_stage"}))
        assert not [x for x in recs if x["joint_kind"] == "multi_unit_abutment"], [(x["fdi"], x.get("applied_ncm"), x.get("carried_forward")) for x in recs]
        assert not [x for x in recs if x.get("carried_forward")]
        ps = [x for x in recs if x["joint_kind"] != "multi_unit_abutment"]
        assert len(ps) == len(S["fdis"]) and all(x["applied_ncm"] == 15 for x in ps)

    # Phase 2 records untouched (not superseded) after Phase 3 save
    def test_phase2_records_not_superseded(self, ic):
        p2 = list(db.torque_records.find({"procedure_id": P, "context": "phase2_temporary", "superseded_by": None}))
        assert len(p2) == sum(len(v) for v in S["kinds"].values())
        # W4 blanks for phase3 should list MUA joints as not recorded
        r = ic.get(f"{BASE}/procedures/{P}/screw-torque/warnings", params={"context": "phase3_second_stage"})
        assert r.status_code == 200, r.text
        nr = r.json()["not_recorded"]
        assert any("Multi" in b["joint"] or "multi" in b["joint"].lower() for b in nr), nr

    # Explicit MUA value in Phase 3 saves as a new phase3 record with its own value
    def test_phase3_explicit_mua_saved(self, ic):
        d = sec(ic, "phase3_second_stage")
        c = next(c for c in d["implants"] if c["fdi"] in S["fdis"] and any(j["kind"] == "multi_unit_abutment" for j in c["joints"]))
        r = ic.post(f"{BASE}/procedures/{P}/screw-torque", json={"context": "phase3_second_stage", "visit_date": "2026-01-20", "implants": [
            {"fdi": c["fdi"], "retention": c["retention"], "mua_angled": False,
             "joints": [{"kind": "multi_unit_abutment", "method": "torque_wrench", "applied_ncm": 30, "reason_code": "temporary_reduced"}]}]})
        assert r.status_code == 200, r.text
        j = next(j for cc in r.json()["implants"] if cc["fdi"] == c["fdi"] for j in cc["joints"] if j["kind"] == "multi_unit_abutment")
        assert j["record"]["applied_ncm"] == 30 and not j["record"].get("carried_forward")
        assert j["phase2_reference"]["applied_ncm"] == 25
        assert j["carry_forward"] is None
