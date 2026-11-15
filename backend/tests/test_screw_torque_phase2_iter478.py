# Screw torque iter 478 — Phase 2 'Immediate Loading Done' drives phase2_temporary implant filter + loading_info
import os, datetime as dt
import pytest, requests
from pymongo import MongoClient
from bson import ObjectId


def _env(k):
    for line in open('/app/frontend/.env'):
        if line.startswith(k + '='):
            return line.split('=', 1)[1].strip().strip('"')


BASE = (os.environ.get('EXPO_PUBLIC_BACKEND_URL') or _env('EXPO_PUBLIC_BACKEND_URL')).rstrip('/') + '/api'
P = "69f640160ae04a75cf8d0cd8"   # TEST_MUA_88c4430c — phase1_approved, Phase 1 Delayed Loading, FDIs 31/32/41/42
START = dt.datetime.now(dt.timezone.utc)
db = MongoClient(os.environ['MONGO_URL'])[os.environ['DB_NAME']]
FIELDS = ("phase2_data", "loading_type", "screw_torque_cfg")
ORIG = {}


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
    d = db.procedures.find_one({"_id": ObjectId(P)})
    for f in FIELDS:
        ORIG[f] = d.get(f, "__missing__")
    yield
    st, un = {}, {}
    for f, v in ORIG.items():
        (un if v == "__missing__" else st)[f] = "" if v == "__missing__" else v
    upd = {}
    if st: upd["$set"] = st
    if un: upd["$unset"] = un
    db.procedures.update_one({"_id": ObjectId(P)}, upd)
    db.torque_records.delete_many({"procedure_id": P, "recorded_at": {"$gte": START}})


def set_p2(**kv):
    p2 = dict(ORIG["phase2_data"] or {})
    p2.update(kv)
    db.procedures.update_one({"_id": ObjectId(P)}, {"$set": {"phase2_data": p2}})


def sec(s, **params):
    r = s.get(f"{BASE}/procedures/{P}/screw-torque", params={"context": "phase2_temporary", **params})
    assert r.status_code == 200, r.text
    return r.json()


def idx_map(s):
    return {c["idx"]: c["fdi"] for c in sec(s, all_implants="true")["implants"]}


class TestPhase2Filter:
    def test_no_pc_returns_all(self, ic):
        set_p2(prosthetic_component=None, prosthetic_components=None)
        assert sorted(c["fdi"] for c in sec(ic)["implants"]) == ["31", "32", "41", "42"]

    def test_per_implant_only_immediate(self, ic):
        m = idx_map(ic)
        idxs = sorted(m)
        pcs = ["Cover Screw"] * len(idxs)
        pcs[idxs[1]] = "Immediate Loading Done"; pcs[idxs[3]] = "Immediate Loading Done"
        set_p2(prosthetic_component=None, prosthetic_components=pcs)
        d = sec(ic)
        assert sorted(c["fdi"] for c in d["implants"]) == sorted([m[idxs[1]], m[idxs[3]]])
        # loading follows Phase 2 even though Phase 1 is Delayed Loading
        assert d["loading"][m[idxs[1]]]["loaded_with"] == "temporary_immediate"
        assert d["loading"][m[idxs[0]]]["loaded_with"] != "temporary_immediate"
        # all_implants=true returns everything
        assert len(sec(ic, all_implants="true")["implants"]) == 4

    def test_case_level_immediate_all(self, ic):
        set_p2(prosthetic_component="Immediate Loading Done", prosthetic_components=None)
        d = sec(ic)
        assert len(d["implants"]) == 4
        assert all(v["loaded_with"] == "temporary_immediate" for v in d["loading"].values())

    def test_case_level_other_none(self, ic):
        set_p2(prosthetic_component="Healing Abutment", prosthetic_components=None)
        assert sec(ic)["implants"] == []
        assert len(sec(ic, all_implants="true")["implants"]) == 4

    def test_phase1_immediate_overridden_by_phase2_cover_screw(self, ic):
        db.procedures.update_one({"_id": ObjectId(P)}, {"$set": {"loading_type": ["Immediate Loading"]}})
        set_p2(prosthetic_component="Cover Screw", prosthetic_components=None)
        d = sec(ic, all_implants="true")
        assert all(v["loaded_with"] != "temporary_immediate" for v in d["loading"].values()), d["loading"]
        # with no phase2 pc, Phase 1 immediate still applies (fallback)
        set_p2(prosthetic_component=None, prosthetic_components=None)
        d = sec(ic)
        assert all(v["loaded_with"] == "temporary_immediate" for v in d["loading"].values()), d["loading"]
        db.procedures.update_one({"_id": ObjectId(P)}, {"$set": {"loading_type": ORIG["loading_type"]}})


class TestPhase2SaveRegression:
    def test_post_and_warnings(self, ic):
        m = idx_map(ic)
        idxs = sorted(m)
        pcs = ["Cover Screw"] * len(idxs); pcs[idxs[0]] = "Immediate Loading Done"
        set_p2(prosthetic_component=None, prosthetic_components=pcs)
        card = sec(ic)["implants"][0]
        assert card["fdi"] == m[idxs[0]]
        kind = card["joints"][0]["kind"]
        body = {"context": "phase2_temporary", "implants": [{"fdi": card["fdi"], "retention": card["retention"],
                "joints": [{"kind": kind, "method": "torque_wrench", "applied_ncm": 15, "reason_code": "temporary_reduced"}]}]}
        r = ic.post(f"{BASE}/procedures/{P}/screw-torque", json=body)
        assert r.status_code == 200, r.text
        j = r.json()
        assert j["saved"] is True
        rec = [x for x in j["implants"][0]["joints"] if x["kind"] == kind][0]["record"]
        assert rec and rec["applied_ncm"] == 15 and rec["context"] == "phase2_temporary"
        assert db.torque_records.count_documents({"procedure_id": P, "context": "phase2_temporary", "fdi": card["fdi"], "applied_ncm": 15}) == 1
        w = ic.get(f"{BASE}/procedures/{P}/screw-torque/warnings", params={"context": "phase2_temporary"})
        assert w.status_code == 200, w.text
        assert "not_recorded" in w.json()
