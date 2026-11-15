# Iter 486 — Delayed temporary only for non-immediately-loaded implants + Phase 3 second-stage torque edit lock after Phase 3 approval
import os
import pytest, requests
from pymongo import MongoClient
from bson import ObjectId
from dotenv import load_dotenv
load_dotenv('/app/backend/.env')


def _env(k):
    for line in open('/app/frontend/.env'):
        if line.startswith(k + '='):
            return line.split('=', 1)[1].strip().strip('"')


BASE = (os.environ.get('EXPO_PUBLIC_BACKEND_URL') or _env('EXPO_PUBLIC_BACKEND_URL') or _env('EXPO_BACKEND_URL')).rstrip('/') + '/api'
P_DT = "6a8337dd64ad3269dc584a69"      # IC-created; phase2 prosthetic_components idx 0-2 'Immediate Loading Done'
P_ST = "69cf9bdfdafb502718057bcd"      # Gaurav's case, status stage2_surgical_approved, supervisor Paresh
db = MongoClient(os.environ['MONGO_URL'])[os.environ['DB_NAME']]


def login(ident, pw):
    r = requests.post(BASE + '/auth/login', json={"identifier": ident, "password": pw})
    assert r.status_code == 200, r.text
    j = r.json(); s = requests.Session(); s.headers["Authorization"] = "Bearer " + (j.get("access_token") or j.get("token"))
    return s


@pytest.fixture(scope="module")
def ic():
    return login("Abhijit.patil", "Admin@123")


@pytest.fixture(scope="module")
def stu():
    return login("Gaurav.pandey", "Student@123")


@pytest.fixture(scope="module")
def sup():
    return login("Paresh.gandhi", "Supervisor@123")


@pytest.fixture(scope="module", autouse=True)
def snapshot():
    snaps = {pid: db.procedures.find_one({"_id": ObjectId(pid)}) for pid in (P_DT, P_ST)}
    rec_ids = {pid: [d["_id"] for d in db.torque_records.find({"procedure_id": pid})] for pid in (P_DT, P_ST)}
    dt_ids = {pid: [d["_id"] for d in db.delayed_temporaries.find({"procedure_id": pid})] for pid in (P_DT, P_ST)}
    yield
    for pid, orig in snaps.items():
        db.procedures.replace_one({"_id": ObjectId(pid)}, orig)
        new_recs = [d["_id"] for d in db.torque_records.find({"procedure_id": pid}) if d["_id"] not in rec_ids[pid]]
        if new_recs:
            db.torque_records.delete_many({"_id": {"$in": new_recs}})
        new_dts = [d["_id"] for d in db.delayed_temporaries.find({"procedure_id": pid}) if d["_id"] not in dt_ids[pid]]
        if new_dts:
            db.delayed_temporaries.delete_many({"_id": {"$in": new_dts}})


def all_fdis(s, pid):
    r = s.get(f"{BASE}/procedures/{pid}/screw-torque", params={"context": "phase3_second_stage"})
    assert r.status_code == 200, r.text
    return [c["fdi"] for c in r.json()["implants"]]


def loaded_fdis(s):
    r = s.get(f"{BASE}/procedures/{P_DT}/screw-torque", params={"context": "phase2_temporary"})
    assert r.status_code == 200, r.text
    return [c["fdi"] for c in r.json()["implants"]]


def dt_list(s, pid=P_DT):
    r = s.get(f"{BASE}/procedures/{pid}/delayed-temporaries")
    assert r.status_code == 200, r.text
    return r.json()


class TestDelayedTemporaryImplants:
    # per-implant: idx 0,1,2 are Immediate Loading Done -> excluded
    def test_implants_exclude_loaded(self, ic):
        d = dt_list(ic)
        assert d["implants"] and all(i["idx"] not in (0, 1, 2) for i in d["implants"]), d["implants"]
        loaded = loaded_fdis(ic)
        assert sorted(loaded + [i["fdi"] for i in d["implants"]]) == sorted(all_fdis(ic, P_DT))

    # POST with only excluded fdis -> 422 ; with allowed -> 200 & filtered
    def test_post_excluded_422_and_allowed_ok(self, ic):
        loaded = loaded_fdis(ic)
        ok = [i["fdi"] for i in dt_list(ic)["implants"]]
        fdis = loaded[:3] + ok  # first 3 loaded, then allowed
        opt = dt_list(ic)["options"][0]
        r = ic.post(f"{BASE}/procedures/{P_DT}/delayed-temporaries", json={"temporary_type": opt, "implant_fdis": fdis[:3], "delivered_on": "2026-01-10"})
        assert r.status_code == 422, r.text
        r = ic.post(f"{BASE}/procedures/{P_DT}/delayed-temporaries", json={"temporary_type": opt, "implant_fdis": [fdis[0], fdis[3]], "delivered_on": "2026-01-10"})
        assert r.status_code == 200, r.text
        item = r.json()
        assert item["implant_fdis"] == [fdis[3]]
        # PUT with only excluded -> 422
        r = ic.put(f"{BASE}/procedures/{P_DT}/delayed-temporaries/{item['id']}", json={"temporary_type": opt, "implant_fdis": fdis[:2], "delivered_on": "2026-01-11"})
        assert r.status_code == 422, r.text
        assert any(i["id"] == item["id"] for i in dt_list(ic)["items"])

    # case-level 'Immediate Loading Done' (no per-implant list) -> all excluded
    def test_case_level_all_loaded(self, ic):
        db.procedures.update_one({"_id": ObjectId(P_DT)}, {"$unset": {"phase2_data.prosthetic_components": ""},
                                                           "$set": {"phase2_data.prosthetic_component": "Immediate Loading Done"}})
        try:
            assert dt_list(ic)["implants"] == []
        finally:
            orig = db.procedures.find_one({"_id": ObjectId(P_DT)})  # restore phase2 list for later tests
        db.procedures.update_one({"_id": ObjectId(P_DT)}, {"$set": {"phase2_data.prosthetic_components":
                                 ['Immediate Loading Done', 'Immediate Loading Done', 'Immediate Loading Done', 'Cover Screw Placed', 'Healing Abutment Placed']}})


def st_sec(s):
    r = s.get(f"{BASE}/procedures/{P_ST}/screw-torque", params={"context": "phase3_second_stage"})
    assert r.status_code == 200, r.text
    return r.json()


def st_post(s, d, val=20):
    imps = [{"fdi": c["fdi"], "retention": c["retention"], "mua_angled": False,
             "joints": [{"kind": j["kind"], "method": "torque_wrench", "applied_ncm": val, "reason_code": "temporary_reduced"} for j in c["joints"]]}
            for c in d["implants"]]
    return s.post(f"{BASE}/procedures/{P_ST}/screw-torque", json={"context": "phase3_second_stage", "visit_date": "2026-01-12", "implants": imps})


def set_status(st):
    db.procedures.update_one({"_id": ObjectId(P_ST)}, {"$set": {"status": st}})


class TestSecondStageLock:
    # before Phase 3 approval student can save
    def test_student_before_approval(self, stu):
        set_status("pending_stage2_surgical")
        d = st_sec(stu)
        assert d["implants"], "case has no implants"
        assert d["can_edit"] is True
        r = st_post(stu, d)
        assert r.status_code == 200, r.text

    # after Phase 3 approval statuses -> student read-only + 403
    @pytest.mark.parametrize("status", ["stage2_surgical_approved", "pending_stage2_prosthetic", "stage2_prosthetic_step1_approved", "pending_final_delivery", "completed"])
    def test_student_locked_after_approval(self, stu, status):
        set_status(status)
        d = st_sec(stu)
        assert d["can_edit"] is False, f"status {status}: student can_edit={d['can_edit']}"
        r = st_post(stu, d, 22)
        assert r.status_code == 403, f"status {status}: {r.status_code} {r.text}"
        assert "supervisor" in r.json().get("detail", "").lower()

    # faculty can still edit after approval
    @pytest.mark.parametrize("who", ["ic", "sup"])
    def test_faculty_can_edit_after_approval(self, who, request):
        s = request.getfixturevalue(who)
        set_status("stage2_surgical_approved")
        d = st_sec(s)
        assert d["can_edit"] is True
        r = st_post(s, d, 24)
        assert r.status_code == 200, r.text

    # other contexts unaffected for student after approval
    def test_student_other_context_unlocked(self, stu):
        set_status("stage2_surgical_approved")
        r = stu.get(f"{BASE}/procedures/{P_ST}/screw-torque", params={"context": "phase4_final"})
        assert r.status_code == 200 and r.json()["can_edit"] is True
