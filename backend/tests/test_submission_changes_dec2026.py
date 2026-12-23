"""
UI/UX plan item 8 — submission snapshots and "what changed" on resubmission
(`GET /api/procedures/{id}/submission-changes`).

Unit tests run anywhere. Live tests need a local backend:
    IMPLANR_LIVE_BASE=http://127.0.0.1:8001 IMPLANR_LIVE_PW=... \
        python -m pytest tests/test_submission_changes_dec2026.py -q
"""
import os
import sys
import uuid
from datetime import datetime, timedelta

import pytest
from bson import ObjectId

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_db")

import server  # noqa: E402


def test_clean_drops_volatile_and_identity_keys():
    oid = ObjectId()
    out = server._submission_clean({
        "_id": oid, "status": "pending_phase1", "updated_at": datetime.now(), "supervisor_phase1_approved": True,
        "rejection_reason": "x", "chief_complaint": "Missing 36", "phase2_data": {"implants": [{"torque": 35, "iopa_url": "u"}]},
        "ai_summary": "..", "student_id": str(oid), "photo_protocol_snapshots": {"1": []}, "_cache": 1,
    })
    assert "photo_protocol_snapshots" not in out and "_cache" not in out
    assert "_id" not in out and "status" not in out and "updated_at" not in out
    assert "supervisor_phase1_approved" not in out and "rejection_reason" not in out and "ai_summary" not in out
    assert out["chief_complaint"] == "Missing 36"
    assert out["phase2_data"] == {"implants": [{"torque": 35}]}


def test_diff_reports_changed_added_and_removed_fields():
    a = {"age": "52", "chief_complaint": "Missing tooth", "sites": ["36"], "phase2_data": {"implants": [{"torque": 30, "len": 10}]}}
    b = {"age": "53", "chief_complaint": "Missing tooth", "sites": ["36", "37"], "phase2_data": {"implants": [{"torque": 35, "len": 10}]}, "hba1c": "6.8"}
    d = {c["field"]: c for c in server._submission_diff(a, b)}
    assert set(d) == {"age", "sites", "phase2_data.implants[0].torque", "hba1c"}
    assert d["age"]["before"] == "52" and d["age"]["after"] == "53"
    assert d["hba1c"]["before"] == "—"
    assert d["phase2_data.implants[0].torque"]["label"] == "Phase 2 data › Implants 1 › Torque"


def test_diff_ignores_empty_to_empty_and_is_capped():
    assert server._submission_diff({"x": None, "y": ""}, {"x": "", "y": []}) == []
    big_a = {f"f{i}": i for i in range(200)}
    big_b = {f"f{i}": i + 1 for i in range(200)}
    assert len(server._submission_diff(big_a, big_b)) == 80


def test_show_formats_values():
    assert server._submission_show(True) == "Yes"
    assert server._submission_show(None) == "—"
    assert len(server._submission_show("x" * 500)) == 138


BASE = os.environ.get("IMPLANR_LIVE_BASE")
PW = os.environ.get("IMPLANR_LIVE_PW")
live = pytest.mark.skipif(not (BASE and PW), reason="needs a local backend")


def _login(u):
    import requests
    r = requests.post(f"{BASE}/api/auth/login", json={"identifier": f"{u}@local.test", "password": PW}, timeout=30)
    r.raise_for_status()
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture
def remove_test_cases():
    """The cases book real slots, so leaving them behind makes later runs clash."""
    yield
    from pymongo import MongoClient
    MongoClient("mongodb://127.0.0.1:27017")["implanr_local"].procedures.delete_many({"patient_name": {"$regex": "^Resub Test "}})


@live
def test_live_phase1_resubmission_shows_changed_fields(remove_test_cases):
    import requests
    stu, sup, inc, other = _login("qa.student"), _login("qa.supervisor"), _login("qa.incharge"), _login("qa.student2")
    users = requests.get(f"{BASE}/api/users", headers=stu, timeout=30).json()
    s_ = next(u for u in users if u.get("role") == "supervisor")
    i_ = next(u for u in users if u.get("role") == "implant_incharge")
    sfx = uuid.uuid4().hex[:6]
    d = datetime.now() + timedelta(days=40 + int(sfx, 16) % 200)
    while d.weekday() > 4:  # nothing on Sundays, only 10:00 on Saturdays
        d += timedelta(days=1)
    day = d.strftime("%Y-%m-%d")
    payload = {
        "patient_name": f"Resub Test {sfx}", "registration_number": f"RS-{sfx}", "supervisor_id": s_["id"], "supervisor_name": s_["name"],
        "implant_incharge_id": i_["id"], "implant_incharge_name": i_["name"], "receipt_number": f"R-{sfx}", "amount_paid": 1000.0,
        "procedure_date": day, "procedure_time": "16:00", "implant_procedure_type": "Single Conventional Implant",
        "loading_type": ["Delayed Loading"], "prosthetic_plan": "Cement Retained Crown - Zirconia", "edentulous_sites": ["46"],
        "missing_teeth": ["46"], "age": "45", "gender": "Male", "chief_complaint": "Missing lower molar", "medical_risk_level": "Low",
    }
    r = requests.post(f"{BASE}/api/procedures", json=payload, headers=stu, timeout=30)
    assert r.ok, r.text
    pid = r.json()["id"]
    assert requests.post(f"{BASE}/api/procedures/{pid}/request-phase1-approval", headers=stu, timeout=30).ok
    first = requests.get(f"{BASE}/api/procedures/{pid}/submission-changes", headers=sup, timeout=30).json()
    assert first["phase"] == "phase1" and first["has_previous"] is False and first["submissions"] == 1
    # Supervisor returns it; student edits and resubmits.
    rj = requests.post(f"{BASE}/api/procedures/{pid}/approve", json={"action": "reject", "rejection_type": "reconsider", "comment": "Recheck history"}, headers=sup, timeout=30)
    assert rj.ok, rj.text
    assert requests.get(f"{BASE}/api/procedures/{pid}", headers=stu, timeout=30).json()["status"] == "draft"
    up = requests.put(f"{BASE}/api/procedures/{pid}", json={"age": "46", "chief_complaint": "Missing lower molar, food lodgement"}, headers=stu, timeout=30)
    assert up.ok, up.text
    assert requests.post(f"{BASE}/api/procedures/{pid}/request-phase1-approval", headers=stu, timeout=30).ok
    ch = requests.get(f"{BASE}/api/procedures/{pid}/submission-changes", headers=sup, timeout=30).json()
    assert ch["has_previous"] is True
    fields = {c["field"]: c for c in ch["changes"]}
    assert fields["age"]["before"] == "45" and fields["age"]["after"] == "46"
    assert fields["chief_complaint"]["after"] == "Missing lower molar, food lodgement"
    assert "status" not in fields and not any(k.endswith("_at") for k in fields)
    # In-Charge on the case sees it too; another student does not.
    assert requests.get(f"{BASE}/api/procedures/{pid}/submission-changes", headers=inc, timeout=30).ok
    assert requests.get(f"{BASE}/api/procedures/{pid}/submission-changes", headers=other, timeout=30).status_code == 403
