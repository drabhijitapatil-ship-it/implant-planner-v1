"""
New Case: going back to Case Details and pressing Continue again must update
the same draft, not create a second case.
Live part: IMPLANR_LIVE_BASE + IMPLANR_LIVE_PW against a local backend.
"""
import os
import sys
import uuid
from datetime import date, timedelta

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_db")
import server  # noqa: E402

PLANS = [{"position": "36", "brand": "A"}, {"position": "46", "brand": "B"}]


def test_plan_for_a_tooth_no_longer_missing_is_removed():
    ch, gone = server._draft_resave_plan(
        {"implant_plans": PLANS, "missing_teeth": ["36", "46"], "bridge_design": "x"},
        {"missing_teeth": ["46", "47"], "implant_procedure_type": "Multiple Implants"})
    assert gone == ["36"]
    assert [p["position"] for p in ch["implant_plans"]] == ["46"]
    assert ch["number_of_implants"] == 1 and ch["implant_site"] == "46" and ch["bridge_design"] == ""


def test_plan_is_untouched_when_teeth_do_not_change():
    assert server._draft_resave_plan({"implant_plans": PLANS, "missing_teeth": ["36", "46"], "bridge_design": "x"},
                                     {"missing_teeth": ["46", "36"], "implant_procedure_type": "Multiple Implants"}) == ({}, [])


def test_zygoma_positions_go_when_the_case_is_no_longer_zygoma():
    old = {"implant_plans": [{"position": "ZR1"}, {"position": "13"}], "missing_teeth": ["13"]}
    assert server._draft_resave_plan(old, {"missing_teeth": ["13"], "implant_procedure_type": "All on 4"})[1] == ["ZR1"]
    assert server._draft_resave_plan(old, {"missing_teeth": ["13"], "implant_procedure_type": "Zygoma and Conventional Implants"})[1] == []


BASE, PW = os.environ.get("IMPLANR_LIVE_BASE"), os.environ.get("IMPLANR_LIVE_PW")
live = pytest.mark.skipif(not (BASE and PW), reason="needs a local backend")


@pytest.fixture
def env():
    import requests
    from pymongo import MongoClient
    db = MongoClient("mongodb://127.0.0.1:27017")["implanr_local"]
    tag = "DR-" + uuid.uuid4().hex[:6]
    heads = {}

    def head(u):
        if u not in heads:
            r = requests.post(f"{BASE}/api/auth/login", json={"identifier": f"{u}@local.test", "password": PW}, timeout=30)
            r.raise_for_status()
            heads[u] = {"Authorization": f"Bearer {r.json()['access_token']}"}
        return heads[u]

    def call(method, path, user, body=None):
        return requests.request(method, f"{BASE}/api{path}", json=body, headers=head(user), timeout=60)

    ids = {k: str(db.users.find_one({"email": f"qa.{k}@local.test"})["_id"]) for k in ("supervisor", "incharge", "student2")}
    d = date.today() + timedelta(days=200 + int(tag[3:], 16) % 900)
    while d.weekday() > 4:
        d += timedelta(days=1)
    body = {
        "patient_name": "Draft Resave", "age": "45", "sex": "Female", "registration_number": tag, "mobile_number": "9876543210",
        "student_name": "QA Student", "supervisor_id": ids["supervisor"], "supervisor_name": "QA Supervisor",
        "implant_incharge_id": ids["incharge"], "implant_incharge_name": "QA Incharge", "receipt_number": "R1", "amount_paid": 10,
        "procedure_date": d.isoformat(), "procedure_time": "10:00", "implant_procedure_type": "Multiple Implants",
        "missing_teeth": ["36", "46"], "loading_type": ["Delayed Loading"], "medical_assessment": {"diabetes": "No"},
        "smile_line": "Medium", "ma_crown_material": "Zirconia", "cbct_files": [{"filename": f"{i}.pdf"} for i in "abc"],
    }
    yield db, call, body, tag, ids
    pids = [str(p["_id"]) for p in db.procedures.find({"registration_number": tag})]
    db.procedures.delete_many({"registration_number": tag})
    db.notifications.delete_many({"procedure_id": {"$in": pids}})


@live
@pytest.mark.parametrize("user", ["qa.student", "qa.supervisor", "qa.incharge"])
def test_live_resave_keeps_one_case(env, user):
    from bson import ObjectId
    db, call, body, tag, ids = env
    r = call("POST", "/procedures", user, body)
    assert r.ok, r.text
    pid = r.json()["id"]
    before = db.procedures.find_one({"_id": ObjectId(pid)})
    notes = db.notifications.count_documents({"procedure_id": pid})
    # Things done to the draft after it was created
    db.procedures.update_one({"_id": before["_id"]}, {"$set": {
        "implant_plans": PLANS, "number_of_implants": 2, "patient_consent_form": {"filename": "c.pdf"},
        "phase1_diagnosis": {"text": "auto text"}}})
    for _ in range(3):
        r = call("PUT", f"/procedures/{pid}/draft-details", user, body)
        assert r.ok, r.text
        assert r.json()["id"] == pid and r.json()["removed_implant_positions"] == []
    assert db.procedures.count_documents({"registration_number": tag}) == 1
    assert db.notifications.count_documents({"procedure_id": pid}) == notes, "nobody is told twice"
    after = db.procedures.find_one({"_id": before["_id"]})
    for k in set(before) - {"updated_at", "augmentation_checklist_generated_at", "implant_plans", "number_of_implants",
                            "patient_consent_form", "phase1_diagnosis"}:
        assert after.get(k) == before.get(k), k
    assert after["implant_plans"] == PLANS and after["patient_consent_form"] == {"filename": "c.pdf"}
    assert len(after["cbct_files"]) == 3

    # Changed details are saved, cleared fields are cleared, stale plan goes
    db.procedures.update_one({"_id": before["_id"]}, {"$set": {"phase1_diagnosis": {"text": "mine", "edited_by": "x"}}})
    r = call("PUT", f"/procedures/{pid}/draft-details", user,
             {**body, "age": "46", "smile_line": "", "missing_teeth": ["46", "47"], "medical_assessment": {"diabetes": "Yes"}})
    assert r.ok and r.json()["removed_implant_positions"] == ["36"], r.text
    after = db.procedures.find_one({"_id": before["_id"]})
    assert (after["age"], after["smile_line"], after["missing_teeth"]) == ("46", "", ["46", "47"])
    assert after["medical_assessment"] == {"diabetes": "Yes"} and "36" in after["teeth_present"]
    assert [p["position"] for p in after["implant_plans"]] == ["46"]
    assert after["phase1_diagnosis"]["text"] == "mine", "an edited diagnosis is kept"


@live
def test_live_who_and_when(env):
    from bson import ObjectId
    db, call, body, tag, ids = env
    pid = call("POST", "/procedures", "qa.student", body).json()["id"]
    path = f"/procedures/{pid}/draft-details"
    assert call("PUT", path, "qa.student2", body).status_code == 403
    assert call("PUT", path, "qa.nurse", body).status_code == 403
    assert call("PUT", path, "qa.incharge", body).ok
    doc = db.procedures.find_one({"_id": ObjectId(pid)})
    assert doc["student_name"] == "QA Student" and doc["created_by_role"] == "student", "still the student's case"
    # Same rules as a new case
    assert call("PUT", path, "qa.student", {**body, "procedure_date": date.today().isoformat()}).status_code == 400
    assert call("PUT", path, "qa.student", {**body, "implant_procedure_type": "Nonsense"}).status_code == 400
    # Not after it has been submitted, not on another kind of case, not if deleted
    db.procedures.update_one({"_id": doc["_id"]}, {"$set": {"case_origin": "existing_implants"}})
    assert call("PUT", path, "qa.student", body).status_code == 400
    db.procedures.update_one({"_id": doc["_id"]}, {"$set": {"case_origin": None, "status": "pending_phase1"}})
    assert call("PUT", path, "qa.student", {**body, "age": "99"}).status_code == 409
    assert db.procedures.find_one({"_id": doc["_id"]})["age"] == "45"
    assert call("PUT", "/procedures/000000000000000000000000/draft-details", "qa.student", body).status_code == 404
