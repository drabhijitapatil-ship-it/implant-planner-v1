"""API-level test for per-site procedures (Dec 2026) — runs the real FastAPI
app against an in-memory MongoDB (mongomock-motor), no network:

    pip install mongomock-motor pytest
    cd backend && MONGO_URL=mongodb://unused DB_NAME=test python -m pytest tests/test_site_procedures_api.py -q

Scenario (the case that prompted the change): Multiple Implants, 45 on a
healed ridge, 46 a root stump extracted and replaced immediately, bone graft
only at 46. Also covers the In-Charge correction of an older case, the
retired "Guided Surgery" type and per-site sinus lift.
"""
import os
import sys
from datetime import datetime, timedelta

import pytest

os.environ.setdefault("MONGO_URL", "mongodb://unused")
os.environ.setdefault("DB_NAME", "test")
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

mongomock_motor = pytest.importorskip("mongomock_motor")
from bson import ObjectId  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

import server  # noqa: E402

server.db = mongomock_motor.AsyncMongoMockClient()["test"]
db = server._case_numbers.db = server.db


def _next_weekday(days=10):
    d = datetime.now() + timedelta(days=days)
    while d.weekday() >= 5:
        d += timedelta(days=1)
    return d.strftime("%Y-%m-%d")


@pytest.fixture(scope="module")
def ctx():
    import asyncio

    async def seed():
        org = await db.organizations.insert_one({"name": "Test College", "enforce_scheduling_restriction": False})
        org_id = str(org.inserted_id)
        ids = {}
        for role, name in (("student", "Stu Dent"), ("supervisor", "Sup Visor"), ("implant_incharge", "In Charge")):
            r = await db.users.insert_one({"name": name, "role": role, "org_id": org_id, "username": role,
                                           "email": f"{role}@x.test"})
            ids[role] = str(r.inserted_id)
        return org_id, ids

    loop = asyncio.new_event_loop()
    org_id, ids = loop.run_until_complete(seed())
    client = TestClient(server.app)
    tok = {r: server.create_access_token({"user_id": i}) for r, i in ids.items()}
    hdr = {r: {"Authorization": f"Bearer {t}"} for r, t in tok.items()}
    return {"client": client, "ids": ids, "hdr": hdr, "loop": loop}


_DAY = [10]


def _case(ctx, **over):
    ids = ctx["ids"]
    _DAY[0] += 1
    body = {
        "patient_name": "Test Patient", "registration_number": f"REG{ObjectId()}"[:20], "age": "45", "sex": "Male",
        "supervisor_id": ids["supervisor"], "supervisor_name": "Sup Visor",
        "implant_incharge_id": ids["implant_incharge"], "implant_incharge_name": "In Charge",
        "receipt_number": "R1", "amount_paid": 100, "procedure_date": _next_weekday(_DAY[0]), "procedure_time": "10:00",
        "loading_type": ["Delayed Loading"], "procedure_surgery_type": "Free Hand Sequential Drilling",
    }
    body.update(over)
    return body


def _run(ctx, coro):
    return ctx["loop"].run_until_complete(coro)


SOCKET_46 = {"site_type": "immediate", "tooth_condition": "Root stump / retained root", "socket_type": "Type I",
             "buccal_plate": "Intact, thick (≥1 mm)", "infection": "None", "roots": "Two roots"}


def test_options_list_renamed_and_guided_removed(ctx):
    r = ctx["client"].get("/api/case-form-options")
    types = r.json()["procedure_types"]
    assert "Multiple Implants" in types
    assert "Multiple Conventional Implants" not in types
    assert "Guided Surgery" not in types


def test_guided_surgery_refused_for_new_case(ctx):
    r = ctx["client"].post("/api/procedures", headers=ctx["hdr"]["implant_incharge"],
                           json=_case(ctx, implant_procedure_type="Guided Surgery", missing_teeth=["36"]))
    assert r.status_code == 400 and "no longer a Type of Implant Procedure" in r.json()["detail"]


def test_full_45_46_case(ctx):
    c, h = ctx["client"], ctx["hdr"]["implant_incharge"]
    # Phase 1 — an older app build would still send the old name; it is renamed.
    r = c.post("/api/procedures", headers=h, json=_case(
        ctx, implant_procedure_type="Multiple Conventional Implants", missing_teeth=["45", "46"],
        site_plan={"45": {"site_type": "healed"}, "46": SOCKET_46}))
    assert r.status_code == 200, r.text
    pid = r.json()["id"]
    doc = _run(ctx, db.procedures.find_one({"_id": ObjectId(pid)}))
    assert doc["implant_procedure_type"] == "Multiple Implants"
    assert doc["site_plan"]["46"]["site_type"] == "immediate"
    assert doc["procedure_summary"] == "Multiple Implants — Healed: 45 · Immediate: 46"
    assert doc["socket_types"] == {"46": "Type I"}

    # Submitting with socket findings missing is refused
    r = c.put(f"/api/procedures/{pid}", headers=h, json={"site_plan": {"45": {"site_type": "healed"},
                                                                         "46": {"site_type": "immediate"}}})
    assert r.status_code == 200
    r = c.put(f"/api/procedures/{pid}", headers=h, json={"status": "pending_phase1"})
    assert r.status_code == 400 and "Tooth 46: Tooth condition" in r.json()["detail"]
    r = c.put(f"/api/procedures/{pid}", headers=h, json={"site_plan": {"45": {"site_type": "healed"}, "46": SOCKET_46}})
    assert r.status_code == 200

    # Jump the workflow to Phase 2 (approvals are not under test here)
    _run(ctx, db.procedures.update_one({"_id": ObjectId(pid)}, {"$set": {
        "status": "phase1_approved", "patient_consent_form": {"filename": "c.pdf"},
        "phase2_preop_completed_at": datetime.utcnow().isoformat(),
        "implant_plans": [{"position": "45", "brand": "B", "system": "S", "diameter": 4, "length": 10},
                          {"position": "46", "brand": "B", "system": "S", "diameter": 5, "length": 10}],
    }}))
    base_p2 = {"flap_design": "Crestal", "drilling_type": "Free Hand Sequential Drilling",
               "torque_values": [35, 40], "prosthetic_component": "Cover Screw", "actual_done_date": None,
               "iopa_files": [], "post_op_checklist": {}}

    # Yes to grafting but no site → refused
    r = c.post(f"/api/procedures/{pid}/submit-phase2", headers=h, json={
        **base_p2, "bone_graft_used": True, "augmentation_by_site": {},
        "site_outcomes": {"46": {"extraction_atraumatic": "Yes", "buccal_plate_after_extraction": "Intact",
                                 "jumping_gap_mm": "2"}}})
    assert r.status_code == 400 and "select the site" in r.json()["detail"]

    # Immediate site without extraction details → refused
    r = c.post(f"/api/procedures/{pid}/submit-phase2", headers=h, json={
        **base_p2, "bone_graft_used": False, "augmentation_by_site": {}, "site_outcomes": {}})
    assert r.status_code == 400 and "Implant 46" in r.json()["detail"]

    # Correct submission: graft at 46 only
    r = c.post(f"/api/procedures/{pid}/submit-phase2", headers=h, json={
        **base_p2, "bone_graft_used": True,
        "augmentation_by_site": {"46": {"procedures_performed": ["Socket Augmentation"],
                                        "other_graft_materials": ["Xenograft"], "membrane_used": "Yes",
                                        "membrane_types": ["Collagen membrane"]}},
        "site_outcomes": {"46": {"extraction_atraumatic": "Yes", "buccal_plate_after_extraction": "Intact",
                                 "jumping_gap_mm": "2"}}})
    assert r.status_code == 200, r.text
    doc = _run(ctx, db.procedures.find_one({"_id": ObjectId(pid)}))
    p2 = doc["phase2_data"]
    assert list(p2["augmentation_by_site"]) == ["46"]
    assert p2["augmentation"] is None
    imps = {i["tooth_number"]: i for i in doc["implants"]}
    assert imps["45"]["placement_protocol"] == "healed" and imps["45"]["grafted"] is False
    assert imps["46"]["placement_protocol"] == "immediate" and imps["46"]["grafted"] is True
    assert imps["46"]["extraction"]["jumping_gap_mm"] == "2"

    # Case report PDF, consent form and consent content render with per-site rows
    r = c.post(f"/api/procedures/{pid}/case-report", headers=h)
    assert r.status_code == 200 and r.content[:4] == b"%PDF", r.text[:300]
    r = c.get(f"/api/procedures/{pid}/consent-form-template", headers=h)
    assert r.status_code == 200 and r.content[:4] == b"%PDF", r.text[:300]
    assert "46: Socket Augmentation (Xenograft; Collagen membrane)" == server._phase2_graft_text(doc)
    rows = dict(server._site_plan_lines(doc))
    assert rows["Site 45"] == "Healed site (conventional)"
    assert rows["Site 46"].startswith("Immediate implant (extract and place); tooth to be extracted: Root stump")


def test_incharge_corrects_old_case(ctx):
    """An older case: 'Multiple Conventional Implants', no site plan, a single
    case-level graft record — the In-Charge sets 46 immediate and moves the
    graft to 46."""
    c, ids = ctx["client"], ctx["ids"]
    old = _run(ctx, db.procedures.insert_one({
        "implant_procedure_type": "Multiple Conventional Implants", "missing_teeth": ["45", "46"],
        "status": "phase2_approved", "student_id": ids["student"], "supervisor_id": ids["supervisor"],
        "created_by_id": ids["student"], "patient_name": "Old Case",
        "implant_plans": [{"position": "45"}, {"position": "46"}],
        "implants": [{"tooth_number": "45"}, {"tooth_number": "46"}],
        "phase2_data": {"bone_graft_used": True, "augmentation": {"procedures_performed": ["Socket Augmentation"]}},
    }))
    pid = str(old.inserted_id)
    body = {"site_plan": {"45": {"site_type": "healed"}, "46": {"site_type": "immediate"}},
            "bone_graft_used": True,
            "augmentation_by_site": {"46": {"procedures_performed": ["Socket Augmentation"]}},
            "reason": "46 was a root stump extracted at surgery; graft was only at 46"}
    # Supervisor / student may not
    for role in ("supervisor", "student"):
        r = c.put(f"/api/procedures/{pid}/site-details", headers=ctx["hdr"][role], json=body)
        assert r.status_code == 403
    r = c.put(f"/api/procedures/{pid}/site-details", headers=ctx["hdr"]["implant_incharge"], json=body)
    assert r.status_code == 200, r.text
    doc = _run(ctx, db.procedures.find_one({"_id": ObjectId(pid)}))
    assert doc["implant_procedure_type"] == "Multiple Implants"
    assert doc["site_plan"]["46"]["site_type"] == "immediate"
    assert list(doc["phase2_data"]["augmentation_by_site"]) == ["46"]
    assert doc["phase2_data"]["augmentation"] is None
    imps = {i["tooth_number"]: i for i in doc["implants"]}
    assert imps["46"]["grafted"] is True and imps["45"]["grafted"] is False
    assert doc["site_corrections"][0]["reason"].startswith("46 was a root stump")
    assert any(e["field"] == "site_plan" for e in doc["edit_log"])
    # Reason is mandatory
    r = c.put(f"/api/procedures/{pid}/site-details", headers=ctx["hdr"]["implant_incharge"],
              json={"site_plan": body["site_plan"], "reason": ""})
    assert r.status_code == 422


def test_sinus_lift_per_site(ctx):
    c, h = ctx["client"], ctx["hdr"]["implant_incharge"]
    r = c.post("/api/procedures", headers=h, json=_case(
        ctx, implant_procedure_type="Sinus Lift", missing_teeth=["15", "16"], num_implants="Multiple Implants",
        bone_graft_material_details="Xenograft 0.5 g",
        site_plan={"15": {"site_type": "healed", "sinus_lift": "none"},
                   "16": {"site_type": "healed", "sinus_lift": "indirect"}}))
    assert r.status_code == 200, r.text
    doc = _run(ctx, db.procedures.find_one({"_id": ObjectId(r.json()["id"])}))
    assert doc["sinus_lift_type"] == "Indirect Sinus Lift"
    assert doc["site_plan"]["15"]["sinus_lift"] == "none"
    # Mixed direct/indirect case: the patient briefing PDF still renders
    _run(ctx, db.procedures.update_one({"_id": doc["_id"]}, {"$set": {
        "site_plan.15.sinus_lift": "direct", "sinus_lift_type": "Direct and Indirect Sinus Lift"}}))
    r = c.post(f"/api/procedures/{doc['_id']}/preop-briefing", headers=h)
    assert r.status_code == 200 and r.content[:4] == b"%PDF", r.text[:300]
    # The tooth restriction is unchanged: a mandibular tooth cannot be in a Sinus Lift case
    r = c.post("/api/procedures", headers=h, json=_case(
        ctx, implant_procedure_type="Sinus Lift", missing_teeth=["16", "36"], num_implants="Multiple Implants",
        bone_graft_material_details="x",
        site_plan={"16": {"site_type": "healed", "sinus_lift": "direct"}, "36": {"site_type": "healed"}}))
    assert r.status_code == 400 and "maxillary posteriors" in r.json()["detail"]


def test_older_client_phase2_single_implant_graft(ctx):
    """An older build sends only the case-level `augmentation`; with one
    implant it is filed under that implant automatically."""
    c, ids, h = ctx["client"], ctx["ids"], ctx["hdr"]["implant_incharge"]
    res = _run(ctx, db.procedures.insert_one({
        "implant_procedure_type": "Single Conventional Implant", "missing_teeth": ["36"],
        "status": "phase1_approved", "patient_consent_form": {"filename": "c.pdf"},
        "phase2_preop_completed_at": datetime.utcnow().isoformat(),
        "student_id": ids["student"], "supervisor_id": ids["supervisor"],
        "implant_incharge_id": ids["implant_incharge"], "created_by_id": ids["implant_incharge"],
        "student_name": "", "patient_name": "Single", "procedure_date": _next_weekday(-1),
        "implant_plans": [{"position": "36", "brand": "B", "system": "S", "diameter": 4, "length": 10}],
    }))
    pid = str(res.inserted_id)
    r = c.post(f"/api/procedures/{pid}/submit-phase2", headers=h, json={
        "flap_design": "Crestal", "drilling_type": "Free Hand Sequential Drilling", "torque_values": [35],
        "prosthetic_component": "Cover Screw", "bone_graft_used": True,
        "augmentation": {"procedures_performed": ["Guided Bone Regeneration (GBR)"]}})
    assert r.status_code == 200, r.text
    doc = _run(ctx, db.procedures.find_one({"_id": ObjectId(pid)}))
    assert list(doc["phase2_data"]["augmentation_by_site"]) == ["36"]
    assert doc["implants"][0]["placement_protocol"] == "healed"


def test_migration_plan():
    import migrate_per_site_procedures as M
    # Older multiple-implant case, one case-level graft, two implants → flagged
    upd = M.plan_update({"implant_procedure_type": "Multiple Conventional Implants", "missing_teeth": ["45", "46"],
                         "implant_plans": [{"position": "45"}, {"position": "46"}],
                         "implants": [{"tooth_number": "45"}, {"tooth_number": "46"}],
                         "phase2_data": {"augmentation": {"procedures_performed": ["GBR"]}}})
    assert upd["implant_procedure_type"] == "Multiple Implants"
    assert upd["site_plan"] == {"45": {"site_type": "healed"}, "46": {"site_type": "healed"}}
    assert upd["phase2_data.augmentation_site_unrecorded"] is True
    assert upd["implants"][0]["placement_protocol"] == "healed"
    # Single implant → graft moved to that site
    upd = M.plan_update({"implant_procedure_type": "Immediate Implant", "missing_teeth": ["21"],
                         "implant_plans": [{"position": "21"}], "implants": [{"tooth_number": "21"}],
                         "phase2_data": {"augmentation": {"procedures_performed": ["Socket Augmentation"]}}})
    assert list(upd["phase2_data.augmentation_by_site"]) == ["21"]
    assert upd["implants"][0]["grafted"] is True and upd["implants"][0]["placement_protocol"] == "immediate"
    # Full-arch case untouched
    assert M.plan_update({"implant_procedure_type": "All on 4"}) == {}
