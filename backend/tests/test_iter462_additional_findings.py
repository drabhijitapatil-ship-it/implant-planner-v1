"""iter-462: Optional Atlas gap inputs (additional_findings) graded in the Phase 1 diagnosis."""
import os
from datetime import datetime, timedelta

import requests
import diagnosis_engine as dx
import additional_findings as AF

BASE = os.environ.get("BACKEND_URL", "http://localhost:8001").rstrip("/") + "/api"


def test_sanitize_drops_invalid_and_foreign_sites():
    s = AF.sanitize({"plaque_pct": "150", "bop_pct": "12", "bruxism": "Sometimes", "perio_stage": "Stage II",
                     "sites": {"36": {"ian_mm": "3.5", "junk": 1}, "47": {"ian_mm": 2}}}, ["36"])
    assert s == {"bop_pct": 12.0, "perio_stage": "Stage II", "sites": {"36": {"ian_mm": 3.5}}}


def test_grading_and_gap_removal():
    base = {"implant_procedure_type": "Single Conventional Implant", "missing_teeth": ["36"], "medical_assessment": {"asa_class": "I"}}
    r0 = dx.generate(base)
    assert "Clearance to the inferior alveolar canal (mm)" in r0["not_assessed"]
    assert any(f["code"] == "S-IAN" and f["value"].startswith("Clearance") for f in r0["findings"])
    p = {**base, "additional_findings": {"ian_mm": None, "plaque_pct": 10, "bop_pct": 5, "perio_stage": "No periodontitis",
                                         "bruxism": "None", "sites": {"36": {"ian_mm": 1.5}}}}
    r = dx.generate(p)
    by = {(f["code"], f.get("site")): f for f in r["findings"]}
    assert by[("S-IAN", "36")]["band"] == dx.HI
    assert not any(f["code"] == "S-IAN" and not f.get("site") for f in r["findings"])  # placeholder replaced
    for g in ("Clearance to the inferior alveolar canal (mm)", "Plaque and bleeding scores",
              "Periodontitis stage / grade", "Bruxism grade (possible / probable / definite)"):
        assert g not in r["not_assessed"]
    assert r["verdict"] == "Modify plan"  # site HI → modify, not defer


def test_patient_level_high_defers_and_full_arch():
    r = dx.generate({"implant_procedure_type": "Single Conventional Implant", "missing_teeth": ["46"],
                     "medical_assessment": {"asa_class": "I"}, "additional_findings": {"perio_stage": "Stage IV", "perio_grade": "Grade C"}})
    assert r["verdict"] == "Defer"
    fa = dx.generate({"implant_procedure_type": "All on 4", "arch": "Mandibular", "medical_assessment": {"asa_class": "I"},
                      "additional_findings": {"ap_spread_mm": 12, "dexterity": "Poor", "lip_support": "Adequate without flange",
                                              "transition_line": "Visible at full smile"}})
    c = {f["code"]: f for f in fa["findings"]}
    assert c["F-APS"]["band"] == dx.LO and c["F-DEX"]["band"] == dx.HI and c["F-TRL"]["band"] == dx.MOD
    assert c["F-APS"]["value"] == "12 mm"
    for g in ("Antero-posterior spread (mm)", "Hygiene capability / dexterity", "Lip support (flange test)", "Transition-line visibility at full smile"):
        assert g not in fa["not_assessed"]


def test_api_create_and_update_persist_sanitised():
    r = requests.post(f"{BASE}/auth/login", json={"identifier": "Abhijit.patil", "password": "Admin@123"}).json()
    h = {"Authorization": f"Bearer {r.get('access_token') or r.get('token')}"}
    me = requests.get(f"{BASE}/auth/me", headers=h).json()
    d = datetime.utcnow() + timedelta(days=4)
    while d.weekday() >= 5:
        d += timedelta(days=1)
    payload = {
        "student_name": me["name"], "patient_name": "TEST_AF_Iter462", "registration_number": f"TEST-AF-{int(datetime.utcnow().timestamp())}",
        "implant_site": "Lower Left 36", "receipt_number": "TEST-AF-R1", "amount_paid": 100.0,
        "procedure_date": d.strftime("%Y-%m-%d"), "procedure_time": "10:00",
        "supervisor_id": me["id"], "supervisor_name": me["name"], "implant_incharge_id": me["id"], "implant_incharge_name": me["name"],
        "implant_procedure_type": "Single Conventional Implant", "procedure_surgery_type": "Free Hand Sequential Drilling",
        "site_prep_technique": "Conventional Drilling", "loading_type": ["Delayed Loading"], "missing_teeth": ["36"],
        "medical_assessment": {"asa_class": "I"}, "periodontal_status": "Good",
        "additional_findings": {"plaque_pct": "18", "bruxism": "Probable", "sites": {"36": {"ian_mm": "4"}, "11": {"buccal_mm": 1}}},
    }
    c = requests.post(f"{BASE}/procedures", json=payload, headers=h)
    assert c.status_code in (200, 201), c.text
    pid = c.json().get("id") or c.json().get("_id")
    from pymongo import MongoClient
    from bson import ObjectId
    db = MongoClient(os.environ.get("MONGO_URL", "mongodb://localhost:27017"))[os.environ.get("DB_NAME", "test_database")]
    try:
        af = db.procedures.find_one({"_id": ObjectId(pid)})["additional_findings"]
        assert af == {"plaque_pct": 18.0, "bruxism": "Probable", "sites": {"36": {"ian_mm": 4.0}}}
        g = requests.post(f"{BASE}/procedures/{pid}/diagnosis/generate?force=true", headers=h).json()
        codes = {(f["code"], f.get("site")) for f in g["findings"]}
        assert ("S-IAN", "36") in codes and ("P-PLQ", None) in codes and ("F-BRX", None) in codes
        u = requests.put(f"{BASE}/procedures/{pid}", json={"additional_findings": {"bop_pct": "35", "dexterity": "Bad"}}, headers=h)
        assert u.status_code == 200, u.text
        assert db.procedures.find_one({"_id": ObjectId(pid)})["additional_findings"] == {"bop_pct": 35.0}
    finally:
        db.procedures.delete_one({"_id": ObjectId(pid)})
