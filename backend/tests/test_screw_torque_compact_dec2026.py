"""Dec 2026 — compact screw torque: starting retention, Phase 4 Step 2 gate, and the case summary PDF records.

In-process against mongomock (no live server needed):
    cd backend && MONGO_URL=mongodb://x DB_NAME=t python -m pytest tests/test_screw_torque_compact_dec2026.py -q
"""
import asyncio
import os

import pytest

os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_torque")

from bson import ObjectId  # noqa: E402
from fastapi import HTTPException  # noqa: E402
from fpdf import FPDF  # noqa: E402
from mongomock_motor import AsyncMongoMockClient  # noqa: E402

import screw_torque as st  # noqa: E402
import torque_pdf  # noqa: E402

SUP = {"_id": "sup1", "role": "supervisor", "name": "Dr Supervisor"}
OVERLAP = ["Immediate Implant", "Partial Extraction Therapy", "Implant Placement with Guided Bone Regeneration", "Guided Surgery", "Sinus Lift"]
ZYG = ["Quad Zygoma Implants", "Zygoma and Pterygoid Implants", "Zygoma and Conventional Implants", "Zygoma, Pterygoid and Conventional Implants"]


def temp(kind, choice, where="phase2_data"):
    key = {"phase2_data": "prosthesis_type", "phase3_data": "provisional_prosthesis_type"}[where]
    return st.guess_retention({"implant_procedure_type": kind, where: {key: choice}}, "temporary")


def final(kind, p4=None, **p1):
    return st.guess_retention({"implant_procedure_type": kind, "phase4_step1_data": p4 or {}, **p1}, "final")


# ── starting retention ──────────────────────────────────────────────────────
@pytest.mark.parametrize("kind", ["Single Conventional Implant", *OVERLAP])
def test_single_provisionals(kind):
    assert temp(kind, "Screw-retained provisional") == "screw_direct"
    assert temp(kind, "Cement-retained provisional") == "cement"
    assert temp(kind, "PMMA crown with Ti-Base") == "screw_direct"
    assert temp(kind, "CAD/CAM milled PMMA provisional") == "screw_direct"
    assert st.guess_retention({"implant_procedure_type": kind}, "temporary") == "screw_direct"  # "Placement" is not "cement"


@pytest.mark.parametrize("kind", ["Single Conventional Implant", *OVERLAP])
def test_single_finals(kind):
    assert final(kind, {"sc_final_retention_type": "Cement-retained crown"}) == "cement"
    assert final(kind, {"sc_final_retention_type": "Screw-retained crown"}) == "screw_direct"
    assert final(kind, {"sc_final_retention_type": "Screwmentable — Cement-retained, screw-retrievable"}) == "screw_direct"
    assert final(kind, {"sc_final_retention_type": "Screw-retained crown", "sc_final_abutment_type": "Multi-unit abutment (single-unit use)"}) == "mua_screw"
    assert final(kind, sc_retention_type="Cement-retained crown") == "cement"  # Phase 1 plan kept
    assert final(kind, {"sc_final_retention_type": "Screw-retained crown"}, sc_retention_type="Cement-retained crown") == "screw_direct"  # Step 1 wins


@pytest.mark.parametrize("kind", ["Multiple Implants", "Multiple Conventional Implants", *OVERLAP])
def test_multiple(kind):
    assert temp(kind, "Splinted screw-retained provisional FPD") == "screw_direct"
    assert temp(kind, "Splinted cement-retained provisional FPD") == "cement"
    assert final(kind, {"ma_final_prosthesis_type": "Splinted FPD, screw-retained on multi-unit abutments", "ma_final_retention_type": "Screw-retained crown"}) == "mua_screw"
    assert final(kind, {"ma_final_prosthesis_type": "Splinted FPD, cement-retained on custom abutments"}) == "cement"
    assert final(kind, {"ma_final_prosthesis_type": "Individual non-splinted crowns", "ma_final_retention_type": "Cement-retained crown"}) == "cement"
    assert final(kind, {"ma_final_prosthesis_type": "Malo prosthesis with Multiunit Abutment"}) == "mua_screw"
    assert final(kind, {"ma_final_prosthesis_type": "Segmented screwmentable bridge"}) == "screw_direct"


def test_pterygoid_and_conventional():
    k = "Pterygoid and Conventional Implants"
    assert temp(k, "Splinted screw-retained provisional FPD") == "mua_screw"
    assert temp(k, "Splinted cement-retained provisional FPD") == "cement"
    assert temp(k, "PMMA Crowns with Ti-Base") == "screw_direct"
    assert final(k, {"ma_final_retention_type": "Cement-retained crown"}) == "cement"


@pytest.mark.parametrize("kind", ["All on 4", "All on 6", "All on X"])
def test_full_arch(kind):
    for x in ("Chairside denture conversion", "Pre-milled CAD/CAM PMMA immediate provisional", "3D-printed immediate provisional", "Long-term provisional (Diagnostic prosthesis)"):
        assert temp(kind, x) == "mua_screw"
    for x in ("Monolithic zirconia full-arch (full-contour)", "Milled titanium bar + individually bonded ceramic crowns", "Zirconia superstructure on a milled titanium substructure",
              "Monobloc composite/nanoceramic disc on a metal bar"):
        assert final(kind, {"fa_final_prosthetic_plan": x}) == "mua_screw", x
    assert final(kind, {"fa_final_prosthetic_plan": "Locator / Locator R-Tx stud attachment"}) == "stud_attachment"
    assert final(kind, {"fa_final_prosthetic_plan": "Hader bar with clips"}) == "bar_on_mua"


def test_overdenture():
    k = "Implant Overdenture"
    for x in ("Locator / Locator R-Tx stud attachment", "Ball / O-ring attachment", "Magnetic attachment", "Equator / Novaloc / ERA low-profile studs",
              "Overdenture base with cast metal reinforcement", "Telescopic / conical double-crown overdenture"):
        assert final(k, {"fa_final_prosthetic_plan": x}) == "stud_attachment", x
    for x in ("Hader bar with clips", "Dolder bar", "CAD/CAM milled titanium bar, parallel-walled", 'Fixed-removable hybrid ("wrap-around")'):
        assert final(k, {"fa_final_prosthetic_plan": x}) == "bar_on_mua", x
    assert final(k, fa_prosthetic_plan="Dolder bar") == "bar_on_mua"
    assert temp(k, "Direct (chairside) attachment pick-up") == "stud_attachment"
    assert temp(k, "Chairside denture conversion") == "mua_screw"


@pytest.mark.parametrize("kind", ZYG)
def test_zygoma(kind):
    for x in ("Immediate metal-reinforced screw-retained acrylic interim", "Photogrammetry-captured, same-day milled PMMA provisional", "Reinforced denture conversion", "Long-term provisional"):
        assert temp(kind, x) == "mua_screw"
    assert final(kind, {"zp_final_prosthetic_plan": "Monolithic zirconia full-arch"}) == "mua_screw"
    assert final(kind, {"zp_final_prosthetic_plan": "Milled titanium bar + acrylic or composite teeth (FP-3)"}) == "mua_screw"
    assert final(kind, {"zp_final_prosthetic_plan": "Fixed-removable hybrid on a milled bar"}) == "bar_on_mua"


def test_phase3_provisional_and_other_text():
    p = {"implant_procedure_type": "Multiple Implants", "phase2_data": {"prosthesis_type": "Splinted screw-retained provisional FPD"},
         "phase3_data": {"provisional_prosthesis_type": "Splinted cement-retained provisional FPD"}}
    assert st.guess_retention(p, "temporary") == "cement"
    assert st.guess_retention(p, "temporary", "PMMA Crowns with Ti-Base") == "screw_direct"  # picked on screen
    assert temp("Multiple Implants", "Other") == "screw_direct"
    assert st.guess_retention({"implant_procedure_type": "Multiple Implants", "phase2_data": {"prosthesis_type": "Other", "prosthesis_type_other": "bridge on multiunit abutments"}}, "temporary") == "mua_screw"


def test_angle_comes_from_the_case():
    p = {"phase2_data": {"multi_unit_abutment_details": [{"tooth": "45", "angulation": "30°"}, {"tooth": "42", "angulation": 0}]}}
    assert st.mua_angulation(p, "45") == 30 and st.mua_angulation(p, "42") == 0 and st.mua_angulation(p, "35") is None


# ── endpoints ───────────────────────────────────────────────────────────────
class Photos:
    def __init__(self, db):
        self.db = db

    async def load_proc(self, pid, user):
        return await self.db.procedures.find_one({"_id": ObjectId(pid)})

    def can_edit(self, proc, user):
        return True

    async def notify(self, *a, **k):
        return None


def app(db):
    async def log(**k):
        return None
    r = st.build_router(db, lambda: None, Photos(db), log, lambda p: p.get("implant_plans"), [])
    return r, {x.endpoint.__name__: x.endpoint for x in r.routes}


def models(ep):
    return ep.__annotations__["body"]


async def seed(db, status="stage2_prosthetic_step1_approved"):
    await db.implant_catalog.insert_one({"brand": "TestCo", "name": "TestSys", "components": [
        {"type": "multi_unit_abutment", "subtype": "Straight MUA", "angulation_deg": 0, "torque_ncm": 25},
        {"type": "multi_unit_abutment", "subtype": "Angled MUA", "angulation_deg": 30, "torque_ncm": 15},
        {"type": "prosthetic_screw", "subtype": "Multi-unit bridge screw", "torque_ncm": 15}]})
    sites = [("32", 45), ("35", 40), ("42", 20), ("45", 35)]
    pid = (await db.procedures.insert_one({
        "status": status, "implant_procedure_type": "All on 4", "patient_name": "Test", "phase2_actual_done_date": "2026-06-01",
        "implant_plans": [{"position": s, "brand": "TestCo", "system": "TestSys", "insertion_torque_ncm": t} for s, t in sites],
        "phase2_data": {"prosthetic_components": ["Immediate Loading Done"] * 3 + ["Healing Abutment Placed"], "prosthesis_type": "Chairside denture conversion",
                        "multi_unit_abutment_details": [{"tooth": "35", "angulation": "30"}, {"tooth": "32", "angulation": "0"}]},
        "phase4_step1_data": {"fa_final_prosthetic_plan": "Monolithic zirconia full-arch (full-contour)"}})).inserted_id
    return str(pid)


def body(ep, context, rows, **k):
    joints = lambda a, b, **x: [{"kind": "multi_unit_abutment", "applied_ncm": a, **x}, {"kind": "prosthetic_screw_on_mua", "applied_ncm": b, "retorqued_10min": True}]  # noqa: E731
    return models(ep)(context=context, implants=[{"fdi": f, "retention": "mua_screw", "mua_angled": ang, "joints": joints(a, b, **x)} for f, ang, a, b, x in rows], **k)


def test_final_torque_only_in_step2():
    async def go():
        db = AsyncMongoMockClient()["t"]
        _, ep = app(db)
        pid = await seed(db, "pending_stage2_prosthetic")
        assert (await ep["section"](pid, "phase4_final", None, SUP))["can_edit"] is False
        b = body(ep["save_section"], "phase4_final", [("32", False, 25, 15, {})])
        with pytest.raises(HTTPException) as e:
            await ep["save_section"](pid, b, SUP)
        assert e.value.status_code == 403 and "Step 2" in e.value.detail
        await db.procedures.update_one({"_id": ObjectId(pid)}, {"$set": {"status": "stage2_prosthetic_step1_approved"}})
        sec = await ep["section"](pid, "phase4_final", None, SUP)
        assert sec["can_edit"] and [c["fdi"] for c in sec["implants"]] == ["32", "35", "42", "45"]
        by = {c["fdi"]: c for c in sec["implants"]}
        assert by["35"]["mua_angled"] is True and by["35"]["joints"][0]["recommended"]["min"] == 15
        assert by["32"]["mua_angled"] is False and by["32"]["joints"][0]["recommended"]["min"] == 25
        assert by["42"]["mua_angled"] is None and by["42"]["joints"][0]["recommended"]["min"] is None  # angle not recorded: no value is guessed
        assert (await ep["save_section"](pid, b, SUP))["saved"]
    asyncio.run(go())


async def full_case(db):
    r, ep = app(db)
    pid = await seed(db, "phase2_approved")
    save = ep["save_section"]
    wid = str((await db.torque_wrenches.insert_one({"label": "W-01", "type": "toggle", "last_calibrated_on": "2026-08-01", "org_id": None})).inserted_id)
    await save(pid, body(save, "phase2_temporary", [("32", False, 25, 15, {}), ("35", True, 15, 15, {}), ("42", False, 20, 15, {"reason_code": "low_primary_stability", "pending_final_torque": True})],
                         visit_date="2026-06-01", wrench={"id": wid}), SUP)
    await save(pid, body(save, "phase3_second_stage", [("32", False, 25, 15, {}), ("35", True, 15, 15, {}), ("42", False, 25, 15, {})], visit_date="2026-09-01"), SUP)
    dt = await ep["add_dt"](pid, models(ep["add_dt"])(temporary_type="3D-printed immediate provisional", implant_fdis=["45"], delivered_on="2026-09-15"), SUP)
    await save(pid, body(save, "phase3_delayed_temporary", [("45", True, 15, 15, {})], delayed_temporary_id=dt["id"], visit_date="2026-09-15"), SUP)
    await db.procedures.update_one({"_id": ObjectId(pid)}, {"$set": {"status": "pending_final_delivery", "phase4_step2_done_date": "2026-12-10"}})
    rows = [("32", False, 25, 15, {"carried_forward": True}), ("35", True, 20, 15, {"reason_code": "other", "reason_note": "Checked twice <ok>"}), ("42", False, 25, 15, {}), ("45", True, 15, 15, {})]
    b = body(save, "phase4_final", rows, visit_date="2026-12-10", wrench={"id": wid})
    for i in b.implants:
        i.joints[1].new_screw = True
    await save(pid, b, SUP)
    ev = ep["save_events"]
    await ev(pid, models(ev)(visit_id="v1", visit_date="2027-01-10", events=[
        {"fdi": "32", "joint_kind": "prosthetic_screw_on_mua", "finding": "checked_tight"},
        {"fdi": "35", "joint_kind": "prosthetic_screw_on_mua", "finding": "loose_screw_replaced", "applied_ncm": 15, "note": "Patient heard a click"}]), SUP)
    proc = await db.procedures.find_one({"_id": ObjectId(pid)})
    return r, ep, pid, proc


def test_report_has_every_record():
    async def go():
        db = AsyncMongoMockClient()["t"]
        r, ep, pid, proc = await full_case(db)
        rep = await ep["report_view"](pid, SUP)
        assert [s["key"] for s in rep["sections"]] == ["phase2", "phase3", "phase3_delayed_1", "phase4"]
        assert [len(s["rows"]) for s in rep["sections"]] == [6, 6, 2, 8]
        p2, _, dly, p4 = rep["sections"]
        low = next(x for x in p2["rows"] if x["fdi"] == "42" and x["kind"] == "multi_unit_abutment")
        assert low["applied"] == "20 Ncm" and low["recommended"] == "25 Ncm" and low["result"] == "Below recommended" and low["flag"]
        assert any("primary stability" in n for n in low["notes"]) and "Brought to full torque later" in low["notes"]
        assert p2["wrenches"] == ["W-01, Toggle (break-away or friction), last calibrated 2026-08-01"] and p2["prosthesis"] == "Chairside denture conversion"
        assert dly["prosthesis"] == "3D-printed immediate provisional" and "Delivered 2026-09-15" in dly["details"]
        assert p4["prosthesis"].startswith("Monolithic zirconia")
        assert next(x for x in p4["rows"] if x["fdi"] == "32")["notes"] == ["Carried forward, not re-tightened"]
        over = next(x for x in p4["rows"] if x["fdi"] == "35")
        assert over["result"] == "Above recommended" and "Reason: Checked twice <ok>" in over["notes"]
        assert "New screw" in p4["rows"][1]["checks"] and "Re-tightened after 10 min" in p4["rows"][1]["checks"]
        assert p4["recorded"] == ["Dr Supervisor on 2026-12-10"]
        assert [e["finding"] for e in rep["events"]] == ["Checked – tight", "Loose – screw replaced"]
        assert {x["fdi"]: x["loading_date"] for x in rep["loading"]}["45"] == "2026-09-15"
        pdf = FPDF()
        pdf.set_auto_page_break(True, 15)
        pdf.add_page()

        def title(t, *c):
            pdf.set_font("Helvetica", "B", 14)
            pdf.cell(0, 10, t, ln=True)
        torque_pdf.render(pdf, lambda t: str(t).encode("latin-1", "replace").decode("latin-1"), title, rep, await st.comparison(db, proc))
        out = bytes(pdf.output())
        assert out[:4] == b"%PDF"
        if os.environ.get("TORQUE_OUT"):
            import json
            open(os.environ["TORQUE_OUT"] + "/server.pdf", "wb").write(out)
            json.dump(rep, open(os.environ["TORQUE_OUT"] + "/report.json", "w"))
    asyncio.run(go())


def test_cement_and_empty_report():
    async def go():
        db = AsyncMongoMockClient()["t"]
        r, ep = app(db)
        pid = str((await db.procedures.insert_one({"status": "stage2_prosthetic_step1_approved", "implant_procedure_type": "Implant Placement with Guided Bone Regeneration",
                                                   "implant_plans": [{"position": "12"}], "phase4_step1_data": {"sc_final_retention_type": "Cement-retained crown"}})).inserted_id)
        assert (await ep["report_view"](pid, SUP))["empty"] is True
        c = (await ep["section"](pid, "phase4_final", None, SUP))["implants"][0]
        assert c["retention"] == "cement" and [j["kind"] for j in c["joints"]] == ["abutment_screw"]
        save = ep["save_section"]
        await save(pid, models(save)(context="phase4_final", implants=[{"fdi": "12", "retention": "cement", "cement": {"type": "Glass ionomer", "product": "Fuji I"},
                                                                       "joints": [{"kind": "abutment_screw", "applied_ncm": 30}]}]), SUP)
        s = (await ep["report_view"](pid, SUP))["sections"][0]
        assert s["cement"] == ["12: Glass ionomer (Fuji I)"] and s["rows"][0]["recommended"] == "Not on file"
    asyncio.run(go())
