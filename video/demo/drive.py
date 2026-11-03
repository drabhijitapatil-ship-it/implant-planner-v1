"""Drive the demo Multiple Conventional Implants case through Phases 1–5 via the real API."""
import requests, os, json
from datetime import datetime, timedelta

B = "http://localhost:8001/api"
STATE = "/app/video/demo/state.json"
CREDS = {"student": ("Gaurav.pandey@student.dental.edu", "Student@123"),
         "supervisor": ("Paresh.gandhi@dental.edu", "Supervisor@123"),
         "incharge": ("Abhijit.patil@dental.edu", "Admin@123")}


def tok(role):
    r = requests.post(B + "/auth/login", json={"identifier": CREDS[role][0], "password": CREDS[role][1]}).json()
    return {"Authorization": "Bearer " + r["access_token"]}


def st():
    return json.load(open(STATE)) if os.path.exists(STATE) else {}


def save(d):
    json.dump(d, open(STATE, "w"))


def call(method, path, role, **kw):
    r = getattr(requests, method)(B + path, headers=tok(role), timeout=180, **kw)
    if r.status_code >= 300:
        raise SystemExit(f"{method} {path} -> {r.status_code} {r.text[:400]}")
    return r.json()


def approve(path, comment_sup, comment_inc):
    call("post", path, "supervisor", json={"action": "approve", "comment": comment_sup})
    call("post", path, "incharge", json={"action": "approve", "comment": comment_inc})


def photo(pid, phase, tab, file, label):
    with open(file, "rb") as fh:
        call("post", f"/procedures/{pid}/photos", "student", files={"file": (os.path.basename(file), fh, "image/jpeg")},
             data={"phase": str(phase), "tab": tab, "label_text": label})


def step_create():
    users = call("get", "/users", "student")
    by = {u.get("email", "").lower(): u for u in users}
    sup, inc = by["paresh.gandhi@dental.edu"], by["abhijit.patil@dental.edu"]
    d = datetime.now() + timedelta(days=3)
    while d.weekday() >= 5:
        d += timedelta(days=1)
    body = {"patient_name": "Demo Patient", "age": "48", "gender": "Male",
            "registration_number": "DEMO-2026-025", "receipt_number": "RCPT-DEMO-025", "amount_paid": 60000.0,
            "procedure_date": d.strftime("%Y-%m-%d"), "procedure_time": "10:00",
            "supervisor_id": sup["id"], "supervisor_name": sup["name"],
            "implant_incharge_id": inc["id"], "implant_incharge_name": inc["name"],
            "implant_procedure_type": "Multiple Conventional Implants", "procedure_surgery_type": "Free Hand Sequential Drilling",
            "site_prep_technique": "Conventional Drilling", "loading_type": ["Delayed Loading"],
            "prosthetic_plan": "Screw-retained Bridge", "missing_teeth": ["25", "26"], "implant_site": "25, 26",
            "medical_assessment": {"asa_class": "I"}, "periodontal_status": "Good", "smoking_status": "Non-smoker",
            "additional_findings": {"plaque_pct": "15", "bop_pct": "8", "perio_stage": "No periodontitis", "bruxism": "None",
                                    "inter_implant_mm": "3.5", "sites": {"25": {"rbh_mm": "11"}, "26": {"rbh_mm": "9"}}}}
    p = call("post", "/procedures", "student", json=body)
    pid = p.get("id") or p.get("_id")
    save({"pid": pid})
    photo(pid, 1, "lat", "/app/video/demo/buccal.jpg", "Pre-op buccal occlusion")
    photo(pid, 1, "occ", "/app/video/demo/occlusal.jpg", "Pre-op occlusal")
    call("post", f"/procedures/{pid}/implant-plan", "student", json={"implants": [
        {"position": "25", "brand": "Straumann", "system": "BLX Roxolid SLActive - RB Platform", "diameter": 4.0, "length": 10.0,
         "bone_width": 7.5, "bone_height": 11.0, "bone_type": "D3"},
        {"position": "26", "brand": "Straumann", "system": "BLX Roxolid SLActive - RB Platform", "diameter": 4.5, "length": 8.0,
         "bone_width": 9.0, "bone_height": 9.0, "bone_type": "D3"}]})
    call("post", f"/procedures/{pid}/diagnosis/generate?force=true", "student")
    return pid


def step_request1():
    call("post", f"/procedures/{st()['pid']}/request-phase1-approval", "student")


def step_approve1():
    approve(f"/procedures/{st()['pid']}/approve", "Plan reviewed — proceed.", "Approved for surgery.")


def step_preop():
    keys = ["instruments_autoclaved", "patient_id_consent_verified", "saline_irrigation", "implant_verified", "vitals_ok",
            "imaging_chairside", "physiodispenser_ready", "drilling_sequence_ready", "team_briefed", "preop_chx_rinse",
            "drilling_kit_sterile", "suction_tested", "aseptic_field_draped"]
    call("post", f"/procedures/{st()['pid']}/phase2-preop", "student", json={"items": {k: True for k in keys}})


def step_consent():
    import math
    stroke = [[40 + i * 6, 60 + 25 * math.sin(i / 4)] for i in range(60)]
    call("post", f"/procedures/{st()['pid']}/consent/esign", "student", json={
        "strokes": [stroke, [[60, 90], [200, 95], [330, 88]]], "pad_width": 420, "pad_height": 140,
        "language": "en", "confirmed_explained": True})


def step_phase2():
    pid = st()["pid"]
    call("post", f"/procedures/{pid}/submit-phase2", "student", json={
        "pre_surgery_checklist": {k: True for k in ["patient_consent", "medical_clearance", "cbct_reviewed", "surgical_guide_ready",
                                                     "implant_components_available", "sterilization_complete", "patient_vitals_checked"]},
        "anesthesia_adequate": "Yes", "flap_design": "Full thickness", "drilling_type": "Sequential", "implant_seated_correctly": True,
        "torque_values": [35.0, 40.0], "prosthetic_component": "Healing abutment", "healing_abutment_cuff_height": ["3.5", "3.5"],
        "implant_site": "25, 26", "sutures_placed": True, "hemostasis_achieved": True,
        "post_op_checklist": {"post_op_instructions_given": True, "prescription_provided": True, "follow_up_scheduled": True},
        "student_notes": "Both implants placed with good primary stability."})
    photo(pid, 2, "rad", "/app/video/demo/iopa.jpg", "Post-op IOPA 25, 26")


def step_approve2():
    approve(f"/procedures/{st()['pid']}/approve", "Surgical record verified.", "Phase 2 approved.")


def step_phase3():
    call("post", f"/procedures/{st()['pid']}/stage2/surgical", "student", json={
        "checklist_items": {"healing_verified": True, "soft_tissue_healthy": True, "no_infection": True, "implant_stable": True},
        "isq_value": ["74", "76"], "healing_abutment_height": ["4.0", "4.0"], "student_notes": "Uneventful healing; ISQ 74/76."})


def step_approve3():
    approve(f"/procedures/{st()['pid']}/stage2/surgical/approve", "Osseointegration confirmed.", "Proceed to prosthetics.")


def step_phase4a():
    call("post", f"/procedures/{st()['pid']}/stage2/prosthetic", "student", json={
        "final_prosthetic_plan": "Screw-retained Bridge", "prosthetic_material": "Zirconia", "custom_abutment": "No",
        "payment_complete": True, "components_available": True, "impression_type": "intraoral_scans", "ios_scanner_company": "3Shape", "ios_scanner_model": "TRIOS 5", "ios_scan_body_material": "PEEK", "ios_scan_body_types": ["Conventional/Vertical Scan Body"], "ios_scan_level": "Implant level", "shade_values": ["A2", "A2"], "shade_layout": "per_implant", "ma_final_prosthesis_type": "Implant-supported bridge", "ma_final_abutment_type": "Ti-base", "ma_final_retention_type": "Screw-retained", "ma_final_crown_material": "Monolithic zirconia",
        "checklist": {"items": [{"label": "Abutment selected", "value": True}, {"label": "Shade selected", "value": True},
                                {"label": "Lab order placed", "value": True}]},
        "student_notes": "Digital impression with scan bodies."})


def step_approve4a():
    approve(f"/procedures/{st()['pid']}/stage2/prosthetic/approve", "Prosthetic plan approved.", "Proceed to trial.")


def temp_upload(file):
    with open(file, "rb") as fh:
        return call("post", "/uploads/media-temp", "student", files={"file": (os.path.basename(file), fh, "image/jpeg")})


def step_phase4b():
    up = temp_upload("/app/video/demo/iopa.jpg")
    call("post", f"/procedures/{st()['pid']}/stage2/prosthetic/step2", "student", json={
        "iopa_uploads": {"25": up, "26": up},
        "prosthesis_photos": [temp_upload("/app/video/demo/ph1.jpg"), temp_upload("/app/video/demo/ph2.jpg")],
        "trial_checklist": {"fit_verified": True, "occlusion_checked": True, "aesthetics_approved": True, "patient_satisfied": True},
        "student_notes": "Bridge delivered; passive fit confirmed.", "confirmation_statement": True})


def step_approve4b():
    approve(f"/procedures/{st()['pid']}/stage2/prosthetic/step2/approve", "Final delivery verified.", "Case completed.")


def step_card():
    call("post", f"/procedures/{st()['pid']}/implant-card/issue", "incharge", json={})


def step_followup():
    call("post", f"/procedures/{st()['pid']}/followups", "student", json={
        "date": datetime.now().strftime("%Y-%m-%d"), "survival_review": {"all_survived": True},
        "general": {"patient_comfortable": "Yes"}, "oral_hygiene": {"status": "Good"},
        "probing_depths": {"25": "3", "26": "3"}, "soft_tissue": {"bleeding_on_probing": "No", "suppuration": "No"},
        "prosthesis_occlusion": {"screw_loosening": "No", "occlusion": "Stable"}, "patient_feedback": "Chewing comfortably."})


def step_approve_fu():
    approve(f"/procedures/{st()['pid']}/followups/1/approve", "Peri-implant health stable.", "Recall approved.")


STEPS = [step_create, step_request1, step_approve1, step_phase2, step_approve2, step_phase3, step_approve3,
         step_phase4a, step_approve4a, step_phase4b, step_approve4b, step_card, step_followup]

if __name__ == "__main__":
    import sys
    for name in sys.argv[1:]:
        globals()[name]()
        print("ok", name)
