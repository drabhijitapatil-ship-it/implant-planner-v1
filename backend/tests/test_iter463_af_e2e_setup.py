"""iter-463: E2E grading of additional_findings — student creates case via public URL, diagnosis graded."""
import os
import json
from datetime import datetime, timedelta

import pytest
import requests

BASE = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/") + "/api"
STATE = "/tmp/iter463_pid.json"


def _login(ident, pw):
    r = requests.post(f"{BASE}/auth/login", json={"identifier": ident, "password": pw}).json()
    return {"Authorization": f"Bearer {r.get('access_token') or r.get('token')}"}


@pytest.fixture(scope="module")
def ctx():
    hs = _login("Gaurav.pandey", "Student@123")
    ha = _login("Abhijit.patil", "Admin@123")
    me = requests.get(f"{BASE}/auth/me", headers=hs).json()
    adm = requests.get(f"{BASE}/auth/me", headers=ha).json()
    sup = _login("Paresh.gandhi", "Supervisor@123")
    supme = requests.get(f"{BASE}/auth/me", headers=sup).json()
    return {"hs": hs, "ha": ha, "me": me, "adm": adm, "sup": supme}


# Student creates Single Conventional Implant case with additional_findings
def test_student_create_and_grade(ctx):
    me, adm, sup = ctx["me"], ctx["adm"], ctx["sup"]
    d = datetime.utcnow() + timedelta(days=5)
    while d.weekday() >= 5:
        d += timedelta(days=1)
    payload = {
        "student_name": me["name"], "patient_name": "TEST_AF_E2E_463",
        "registration_number": f"TEST-AF463-{int(datetime.utcnow().timestamp())}",
        "implant_site": "Lower Left 36", "receipt_number": "TEST-AF-R463", "amount_paid": 100.0,
        "procedure_date": d.strftime("%Y-%m-%d"), "procedure_time": "10:00",
        "supervisor_id": sup["id"], "supervisor_name": sup["name"],
        "implant_incharge_id": adm["id"], "implant_incharge_name": adm["name"],
        "implant_procedure_type": "Single Conventional Implant", "procedure_surgery_type": "Free Hand Sequential Drilling",
        "site_prep_technique": "Conventional Drilling", "loading_type": ["Delayed Loading"], "missing_teeth": ["36"],
        "medical_assessment": {"asa_class": "I"}, "periodontal_status": "Good",
        "additional_findings": {"plaque_pct": 45, "bruxism": "Definite", "sites": {"36": {"ian_mm": 1.5}}},
    }
    c = requests.post(f"{BASE}/procedures", json=payload, headers=ctx["hs"])
    assert c.status_code in (200, 201), c.text
    body = c.json()
    pid = body.get("id") or body.get("_id")
    json.dump({"pid": pid}, open(STATE, "w"))
    assert "_id" not in body or isinstance(body.get("_id"), str)
    g = requests.get(f"{BASE}/procedures/{pid}", headers=ctx["hs"]).json()
    assert g["additional_findings"] == {"plaque_pct": 45.0, "bruxism": "Definite", "sites": {"36": {"ian_mm": 1.5}}}
    dx = requests.post(f"{BASE}/procedures/{pid}/diagnosis/generate?force=true", headers=ctx["hs"])
    assert dx.status_code == 200, dx.text
    dj = dx.json()
    print(json.dumps({k: dj.get(k) for k in ("verdict", "not_assessed")}, indent=1))
    for f in dj["findings"]:
        print(f.get("code"), f.get("site"), f.get("band"), f.get("label") or f.get("name"), "|", f.get("value"))
    by = {(f["code"], f.get("site")): f for f in dj["findings"]}
    assert ("P-PLQ", None) in by and ("F-BRX", None) in by and ("S-IAN", "36") in by
    na = " ".join(dj["not_assessed"]).lower()
    assert "plaque" not in na and "bruxism" not in na and "inferior alveolar" not in na
    assert dj["verdict"] == "Defer"
    if not os.environ.get("KEEP_TEST_CASE"):
        assert requests.delete(f"{BASE}/procedures/{pid}", headers=ctx["ha"]).status_code == 200
        assert requests.get(f"{BASE}/procedures/{pid}", headers=ctx["ha"]).status_code == 404
