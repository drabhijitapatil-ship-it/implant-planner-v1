"""Dec 2026 — Case presentations (Pre-Surgical after Phase 1, Case Presentation after Phase 4).

Runs in-process against mongomock (no live server needed):
    cd backend && MONGO_URL=mongodb://x DB_NAME=t python -m pytest tests/test_case_presentation_dec2026.py -q

Covers: availability gates, privacy defaults (initials, no registration / mobile /
e-mail, masked face only), both decks build, locked slides, out-of-date detection,
implant data never generic, and the HTTP routes (text, build, download, presented).
"""
import asyncio
import io
import zipfile
from datetime import datetime
from pathlib import Path

import pytest
from bson import ObjectId
from fastapi import FastAPI
from fastapi.testclient import TestClient
from mongomock_motor import AsyncMongoMockClient
from PIL import Image

import case_presentation as cp
from case_photos_service import PhotoService

STUDENT = {"_id": "stu1", "role": "student", "name": "Dr Student"}
SUPERVISOR = {"_id": "sup1", "role": "supervisor", "name": "Dr Supervisor"}
PATIENT = "Rahul Sample"
REG = "SDC-24-11873"


def run(coro):
    return asyncio.run(coro)


async def _noop(**_):
    return None


def _jpg(path: Path, colour=(120, 140, 170), size=(800, 600)):
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.new("RGB", size, colour).save(path, "JPEG")


def _case(status="phase1_approved", **extra):
    doc = {
        "_id": ObjectId(), "status": status, "patient_name": PATIENT, "age": "46", "sex": "Male", "profession": "Teacher",
        "mobile_number": "+91 90000 00000", "patient_email": "p@example.com", "registration_number": REG,
        "chief_complaint": "Missing lower right back tooth.", "implant_procedure_type": "Multiple Implants",
        "student_id": "stu1", "supervisor_id": "sup1", "implant_incharge_id": "inc1", "created_by_id": "stu1",
        "student_name": "Dr Student", "supervisor_name": "Dr Supervisor", "implant_incharge_name": "Dr In-Charge",
        "missing_teeth": ["45", "46"], "teeth_present": ["17", "16", "15", "47", "44", "43"],
        "site_plan": {"46": {"site_type": "healed"}, "45": {"site_type": "immediate", "socket_type": "Type I", "buccal_plate": "Intact, thick (≥1 mm)"}},
        "edentulous_site_measurements": {"46": {"oc": 7.5, "md": 10.5}},
        "medical_assessment": {"diabetes": "Controlled", "smoking": "No", "hba1c": "6.8"}, "medical_risk_level": "Moderate Risk",
        "implant_plans": [
            {"position": "45", "brand": "DIO", "system": "UFII", "diameter": 4.0, "length": 11.5, "bone_width": 7.2, "bone_height": 15.0, "bone_type": "D2", "risk_level": "Moderate", "risk_score": 5},
            {"position": "46", "brand": "DIO", "system": "UFII", "diameter": 5.0, "length": 10, "bone_width": 8.6, "bone_height": 13.2, "bone_type": "D2", "risk_level": "Low", "risk_score": 3}],
        "loading_type": ["Delayed"], "prosthetic_plan": "Screw-retained zirconia crowns", "procedure_date": "18 Dec 2026",
        "phase1_supervisor_notes": "Approved.", "supervisor_phase1_approved_at": datetime(2026, 12, 10),
        "photo_section_migrated_v1": True,
    }
    doc.update(extra)
    return doc


DIO_SHEET = {"source": "DIO Implant System Product Catalog Ver 2.0 (IN)", "version": "2026-10-31", "active": True,
             "system": {"system_id": "DIO-UFII", "manufacturer": "DIO Implant (Korea)", "system_name": "UFII Int. Submerged System",
                        "implant_line": "UFII", "connection": "Internal hex + 11° Morse taper", "platform_switching": "Yes",
                        "surface": "Hybrid SLA (HSA)", "source_pages": "6, 8"},
             "fixtures": [{"diameter_mm": 4.0, "length_mm": 11.5, "order_code": "UF(II) 4011SF", "surface": "HSA", "cover_screw": "SSCS 3400"}],
             "selection_guide": [{"criterion": "Bone", "item": "D2", "UFIII": "Recommended (○)", "UFII": "Recommended (○)"},
                                 {"criterion": "Immediate implantation after extraction", "item": "", "UFIII": "Recommended (○)", "UFII": "Both (△)"}]}


@pytest.fixture
def env(tmp_path, monkeypatch):
    db = AsyncMongoMockClient()["t"]
    uploads = tmp_path / "uploads"
    uploads.mkdir()
    photos = PhotoService(db, uploads, _noop)
    monkeypatch.setattr(cp, "convert_to_pdf", lambda p: None)
    svc = cp.PresentationService(db, photos, uploads, _noop, cp.ImplantData(db), logo_path=None)
    return db, uploads, photos, svc


def _xml_text(pptx_bytes: bytes) -> str:
    with zipfile.ZipFile(io.BytesIO(pptx_bytes)) as z:
        return " ".join(z.read(n).decode("utf8", "ignore") for n in z.namelist() if n.endswith(".xml"))


def _built_bytes(svc, proc, doc) -> bytes:
    return svc.file_path(str(proc["_id"]), doc["files"]["pptx"]["name"]).read_bytes()


# ── availability ──
def test_availability_gates():
    assert not cp.availability(_case(status="pending_phase1"), "pre_surgical")["available"]
    assert cp.availability(_case(), "pre_surgical")["available"]
    assert cp.availability(_case(status="phase2_approved"), "pre_surgical")["available"]
    assert not cp.availability(_case(case_origin="existing_implants"), "pre_surgical")["available"]
    assert not cp.availability(_case(status="pending_final_delivery"), "case")["available"]
    assert cp.availability(_case(status="completed"), "case")["available"]


# ── pre-surgical deck ──
def test_pre_surgical_builds_with_privacy(env):
    db, uploads, photos, svc = env
    proc = _case()
    run(db.procedures.insert_one(proc))
    run(db.implant_datasheets.insert_one(DIO_SHEET))
    # face photo WITHOUT mask and no consent → must not be placed; intraoral photo → placed
    _jpg(uploads / "case_photos" / "face.jpg")
    _jpg(uploads / "case_photos" / "occ.jpg")
    run(db.case_photos.insert_many([
        {"procedure_id": str(proc["_id"]), "phase": 1, "tab": "eo", "status": "active", "path_rel": "uploads/case_photos/face.jpg", "label_text": "Face", "face_mask": {}},
        {"procedure_id": str(proc["_id"]), "phase": 1, "tab": "occ", "status": "active", "path_rel": "uploads/case_photos/occ.jpg", "label_text": "Occlusal view"},
    ]))
    doc = run(svc.build(proc, "pre_surgical", STUDENT, None, "test"))
    assert doc["status"] == "ready", doc.get("error")
    name = doc["files"]["pptx"]["name"]
    assert PATIENT.split()[0] not in name and REG not in name
    xml = _xml_text(_built_bytes(svc, proc, doc))
    for secret in (PATIENT, REG, "90000", "p@example.com"):
        assert secret not in xml
    assert "R. S." in xml
    assert "Pre-Surgical Case Presentation".upper() in xml or "PRE-SURGICAL CASE PRESENTATION" in xml
    assert "UFII Int. Submerged System" in xml and "Internal hex + 11° Morse taper" in xml
    assert "Not recorded in Implanr catalogue" in xml         # material / torque not in the sheet
    payload = run(svc.collect(proc, "pre_surgical", {}, "x"))
    assert payload["face"] == []                                # unmasked face without consent never placed
    assert len(payload["photos"]["1:clin"]) == 1
    checks = {(c["site"], c["check"]): c["result"] for c in payload["checks"]}
    assert checks[("45", "Socket width vs Ø4.0")] == "Borderline"
    assert checks[("45", "Selection guide: immediate placement")] == "Borderline"


def test_masked_face_is_used(env):
    db, uploads, photos, svc = env
    proc = _case()
    run(db.procedures.insert_one(proc))
    _jpg(uploads / "case_photos" / "face2.jpg")
    run(db.case_photos.insert_one({"procedure_id": str(proc["_id"]), "phase": 1, "tab": "eo", "status": "active",
                                   "path_rel": "uploads/case_photos/face2.jpg", "label_text": "Face",
                                   "face_mask": {"rects": [{"x": 0.2, "y": 0.3, "w": 0.6, "h": 0.1}]}}))
    payload = run(svc.collect(proc, "pre_surgical", {}, "x"))
    assert len(payload["face"]) == 1 and payload["face"][0]["masked"]
    with Image.open(payload["face"][0]["path"]) as im:   # mask baked into the pixels
        assert im.getpixel((400, 210))[0] < 30


def test_full_name_option_and_locked_slides(env):
    db, uploads, photos, svc = env
    proc = _case()
    run(db.procedures.insert_one(proc))
    doc = run(svc.build(proc, "pre_surgical", STUDENT, {"show_full_name": True, "hidden_slides": ["occlusal", "title", "discussion"]}, "test"))
    xml = _xml_text(_built_bytes(svc, proc, doc))
    assert PATIENT in xml
    assert "Occlusal and aesthetic assessment" not in xml
    assert "Points for discussion" in xml                       # locked: cannot be hidden


def test_withdrawn_consent_withholds_photos(env):
    db, uploads, photos, svc = env
    proc = _case()
    run(db.procedures.insert_one(proc))
    _jpg(uploads / "case_photos" / "occ.jpg")
    run(db.case_photos.insert_one({"procedure_id": str(proc["_id"]), "phase": 1, "tab": "occ", "status": "active", "path_rel": "uploads/case_photos/occ.jpg"}))
    run(db.photo_consents.insert_one({"procedure_id": str(proc["_id"]), "withdrawn_at": datetime(2026, 12, 1)}))
    payload = run(svc.collect(proc, "pre_surgical", {}, "x"))
    assert payload["photos_withheld"] and payload["photos"] == {}


def test_not_available_is_refused(env):
    db, uploads, photos, svc = env
    proc = _case(status="pending_phase1")
    run(db.procedures.insert_one(proc))
    with pytest.raises(Exception):
        run(svc.build(proc, "pre_surgical", STUDENT, None, "test"))


def test_out_of_date_after_change(env):
    db, uploads, photos, svc = env
    proc = _case()
    run(db.procedures.insert_one(proc))
    doc = run(svc.build(proc, "pre_surgical", STUDENT, None, "test"))
    assert svc.public(doc, run(svc.source_hash(proc, "pre_surgical")))["is_current"]
    proc["implant_plans"][1]["diameter"] = 4.5
    assert not svc.public(doc, run(svc.source_hash(proc, "pre_surgical")))["is_current"]


# ── complete case deck ──
def test_case_deck_after_phase4(env):
    db, uploads, photos, svc = env
    proc = _case(status="completed", treatment_completed_at=datetime(2027, 4, 2), phase2_actual_done_date="2026-12-18",
                 phase2_data={"per_implant": {"45": {"torque_ncm": 40, "isq": 72}, "46": {"torque_ncm": 35, "isq": 70}},
                              "implant_traceability": {"45": {"lot": "L123"}}, "flap_design": "Crestal"},
                 phase3_data={"isq_value": [76, 78]}, phase4_step1_data={"final_prosthetic_plan": "Screw-retained zirconia crowns"},
                 phase4_step2_done_date="2027-04-01",
                 implants=[{"tooth_number": "45", "brand": "DIO", "system": "UFII", "diameter": 4.0, "length": 11.5},
                           {"tooth_number": "46", "brand": "DIO", "system": "UFII", "diameter": 5.0, "length": 10}])
    run(db.procedures.insert_one(proc))
    for ph in (1, 4):
        _jpg(uploads / "case_photos" / f"c{ph}.jpg")
        run(db.case_photos.insert_one({"procedure_id": str(proc["_id"]), "phase": ph, "tab": "occ", "status": "active",
                                       "path_rel": f"uploads/case_photos/c{ph}.jpg", "label_text": f"Occlusal {ph}"}))

    async def torque(_db, _proc):
        return {"prosthesis": {"final": "Crown"}, "rows": [{"fdi": "45", "label": "Prosthetic screw", "phase2": None, "phase3": None,
                                                            "phase4": {"applied_ncm": 25, "deviation": "below"}}]}
    svc.torque_cb = torque
    doc = run(svc.build(proc, "case", SUPERVISOR, None, "test"))
    assert doc["status"] == "ready", doc.get("error")
    xml = _xml_text(_built_bytes(svc, proc, doc))
    for s in ("CASE PRESENTATION", "Implants placed", "L123", "40 Ncm", "Before and after", "Prosthetic rehabilitation", "25 Ncm"):
        assert s in xml, s
    payload = run(svc.collect(proc, "case", {}, "x"))
    assert any("outside the manufacturer" in d for d in payload["discussion"])


# ── implant data ──
def test_implant_data_never_generic(env):
    db, *_ = env

    async def drill(*a):
        return {"notes": ["Target insertion torque: 35-45 Ncm"], "steps": [{"drill_type": "Pilot", "diameter": 2.0}]}
    data = cp.ImplantData(db, drilling_cb=drill)
    sh = run(data.sheet("Unknown", "Nope", 4, 10, "D2"))
    assert not sh["found"]
    props = dict(sh["properties"])
    assert props["Material"] is None and props["Prosthetic torque"] is None


# ── routes ──
def test_routes(env, tmp_path):
    db, uploads, photos, svc = env
    proc = _case()
    run(db.procedures.insert_one(proc))
    pid = str(proc["_id"])
    who = {"u": STUDENT}
    scheduled = []
    svc.schedule = lambda *a: scheduled.append(a)   # first open schedules an automatic build

    async def get_user():
        return who["u"]

    async def from_token(_t):
        return who["u"]
    app = FastAPI()
    app.include_router(cp.build_router(db, get_user, from_token, photos, svc), prefix="/api")
    c = TestClient(app)
    r = c.get(f"/api/procedures/{pid}/case-presentations/pre_surgical")
    assert r.status_code == 200 and r.json()["available"] and r.json()["title"] == "Pre-Surgical Case Presentation"
    assert scheduled == [(pid, "pre_surgical", "first_open")]
    assert c.get(f"/api/procedures/{pid}/case-presentations/case").json()["available"] is False
    r = c.put(f"/api/procedures/{pid}/case-presentations/pre_surgical/text", json={"rationale": "Because the bone allows it.", "discussion_points": ["Check the buccal plate", ""]})
    assert r.status_code == 200 and r.json()["text"]["discussion_points"] == ["Check the buccal plate"]
    r = c.post(f"/api/procedures/{pid}/case-presentations/pre_surgical/build", json={})
    assert r.status_code == 200, r.text
    v = r.json()["version"]["version"]
    r = c.get(f"/api/procedures/{pid}/case-presentations/pre_surgical/{v}/file?fmt=pptx&token=t")
    assert r.status_code == 200 and r.content[:2] == b"PK"
    assert "Because the bone allows it." in _xml_text(r.content)
    assert c.post(f"/api/procedures/{pid}/case-presentations/pre_surgical/{v}/presented", json={"comment": "Good"}).status_code == 403
    who["u"] = SUPERVISOR
    r = c.post(f"/api/procedures/{pid}/case-presentations/pre_surgical/{v}/presented", json={"comment": "Good"})
    assert r.status_code == 200 and r.json()["presented"]["comment"] == "Good"
    got = c.get(f"/api/procedures/{pid}/case-presentations/pre_surgical").json()
    assert got["versions"][0]["presented"]["recorded_by_name"] == "Dr Supervisor"
