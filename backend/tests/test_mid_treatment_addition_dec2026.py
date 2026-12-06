"""Dec 2026 — Mid-Treatment Implant Addition (after Phase 2).

Runs in-process against mongomock (no live server needed):
    cd backend && MONGO_URL=mongodb://x DB_NAME=t python -m pytest tests/test_mid_treatment_addition_dec2026.py -q

Covers: Phase-2-approved gate, multi-implant eligibility, required consent,
brand+system soft warning, arch restriction, merge into the existing Phase 2
record (old implants untouched), the consent attachment, and the automatic
full-arch type change on final approval (active implants only).
"""
import asyncio
import os

import pytest

os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_addition")

import server  # noqa: E402
from bson import ObjectId  # noqa: E402
from fastapi import HTTPException  # noqa: E402
from mongomock_motor import AsyncMongoMockClient  # noqa: E402

STUDENT = {"_id": "stu1", "role": "student", "name": "Student One"}
SUPERVISOR = {"_id": "sup1", "role": "supervisor", "name": "Dr Supervisor"}
INCHARGE = {"_id": "inc1", "role": "implant_incharge", "name": "Dr In-Charge", "is_super_admin": True}


def run(coro):
    return asyncio.run(coro)


@pytest.fixture(autouse=True)
def mock_db(monkeypatch):
    client = AsyncMongoMockClient()
    monkeypatch.setattr(server, "db", client["t"])

    async def _noop(*a, **k):
        return None
    monkeypatch.setattr(server, "_screw_torque_refresh", _noop)
    yield


def _plans(n, start=11, brand="Straumann", system="BLT"):
    teeth = ["15", "13", "12", "22", "23", "25", "16", "26"][:n]
    return [{"position": t, "brand": brand, "system": system, "diameter": "4.1", "length": "10"} for t in teeth]


def _case(ptype="All on 4", n=4, status="phase2_approved", arch="Maxillary", **extra):
    plans = _plans(n)
    return {
        "patient_name": "Test Patient",
        "implant_procedure_type": ptype,
        "arch": arch,
        "status": status,
        "student_id": "stu1", "supervisor_id": "sup1", "implant_incharge_id": "inc1", "created_by_id": "stu1",
        "patient_consent_form": {"filename": "orig_consent.pdf", "original_name": "Consent.pdf", "version": 1},
        "implant_plans": plans,
        "torque_values": [35.0] * n,
        "implants": [{"tooth_number": p["position"], "system": "Straumann", "brand": "Straumann",
                      "diameter": "4.1", "length": "10", "insertion_torque_ncm": 35.0} for p in plans],
        "phase2_data": {
            "torque_values": [35.0] * n,
            "iopa_files": [{"filename": f"iopa_{i}.png", "original_name": "x", "tooth_label": p["position"]}
                           for i, p in enumerate(plans)],
            "mua_placed": True,
            "mua_details": {p["position"]: {"cuff_height": "2", "angulation": "17", "placed": True} for p in plans},
            "per_implant": {},
        },
        **extra,
    }


async def _insert(doc):
    res = await server.db.procedures.insert_one(doc)
    return str(res.inserted_id)


def _payload(tooth="24", system="Straumann — BLT", **kw):
    base = dict(
        tooth_number=tooth, system=system, diameter=4.1, length=10, placement_date="2026-12-01",
        insertion_torque_ncm=40, isq=70, lot_number="LOT123", iopa_url="iopa_new.png",
        reason="Additional support for the prosthesis", prosthetic_component="Immediate Loading Done",
        access_channel_opening="Occlusal", mua_placed=True, mua_angulation="17", mua_cuff_height="2.5",
        consent_form={"filename": "addendum_consent.pdf", "original_name": "Addendum.pdf"},
    )
    base.update(kw)
    return server.ImplantAdditionCreate(**base)


# ── Pure rules ──────────────────────────────────────────────────────────
def test_full_arch_type_rule():
    f = server._full_arch_type_for_count
    assert f("All on 4", 5) == "All on X"
    assert f("All on 4", 6) == "All on 6"
    assert f("All on 4", 7) == "All on X"
    assert f("All on 6", 7) == "All on X"
    assert f("All on 6", 9) == "All on X"
    assert f("All on X", 6) == "All on 6"
    assert f("All on X", 5) == "All on X"
    assert f("All on 6", 5) == "All on 6"  # lost one, added one back → stays
    assert f("All on 4", 4) == "All on 4"  # replaced a failed one → stays
    assert f("Multiple Implants", 9) == "Multiple Implants"


def test_eligibility():
    e = server._addition_eligible
    assert not e({"implant_procedure_type": "Single Conventional Implant", "implant_plans": _plans(1)})
    assert not e({"implant_procedure_type": "Existing Implant", "implant_plans": _plans(3)})
    for t in ("Multiple Implants", "All on 4", "All on 6", "All on X", "Implant Overdenture",
              "Quad Zygoma Implants", "Zygoma and Conventional Implants"):
        assert e({"implant_procedure_type": t, "implant_plans": _plans(2)}), t
    assert e({"implant_procedure_type": "Immediate Implant", "num_implants": "Multiple Implants", "implant_plans": _plans(1)})
    assert not e({"implant_procedure_type": "Immediate Implant", "num_implants": "Single Implant", "implant_plans": _plans(1)})
    assert e({"implant_procedure_type": "Sinus Lift", "implant_plans": _plans(2)})


def test_system_mismatch_brand_and_system():
    proc = _case()
    assert server._system_mismatch(proc, "Straumann — BLT") is None
    mm = server._system_mismatch(proc, "Straumann — BLX")  # same brand, different system
    assert mm and "Straumann — BLT" in mm["existing_systems"]
    assert server._system_mismatch(proc, "Nobel Biocare — NobelActive")


# ── Endpoint behaviour ──────────────────────────────────────────────────
@pytest.mark.parametrize("status", ["phase1_approved", "pending_phase2", "rejected_phase2", "completed"])
def test_gate_requires_phase2_approved(status):
    async def go():
        pid = await _insert(_case(status=status))
        with pytest.raises(HTTPException) as ex:
            await server.request_implant_addition(pid, _payload(), STUDENT)
        assert "after Phase 2" in ex.value.detail
    run(go())


def test_single_implant_case_rejected():
    async def go():
        pid = await _insert(_case(ptype="Single Conventional Implant", n=1, arch=""))
        with pytest.raises(HTTPException) as ex:
            await server.request_implant_addition(pid, _payload(tooth="14"), STUDENT)
        assert "multiple implants" in ex.value.detail
    run(go())


def test_consent_required():
    with pytest.raises(Exception):
        server.ImplantAdditionCreate(**{**_payload().model_dump(), "consent_form": None})

    async def go():
        pid = await _insert(_case())
        with pytest.raises(HTTPException) as ex:
            await server.request_implant_addition(
                pid, _payload(consent_form={"filename": "../etc/passwd"}), STUDENT)
        assert "consent" in ex.value.detail.lower()
    run(go())


def test_arch_restriction():
    async def go():
        pid = await _insert(_case(arch="Maxillary"))
        with pytest.raises(HTTPException) as ex:
            await server.request_implant_addition(pid, _payload(tooth="36"), STUDENT)
        assert "arch" in ex.value.detail
    run(go())


def test_system_mismatch_needs_acknowledgement():
    async def go():
        pid = await _insert(_case())
        with pytest.raises(HTTPException) as ex:
            await server.request_implant_addition(pid, _payload(system="Nobel Biocare — NobelActive"), STUDENT)
        assert "Tick the acknowledgement" in ex.value.detail
        res = await server.request_implant_addition(
            pid, _payload(system="Nobel Biocare — NobelActive", system_mismatch_acknowledged=True), STUDENT)
        assert res["request"]["system_mismatch"]["new_system"] == "Nobel Biocare — NobelActive"
        assert res["request"]["status"] == "pending_supervisor"
    run(go())


def test_approval_merges_phase2_and_changes_type():
    async def go():
        pid = await _insert(_case())
        r = await server.request_implant_addition(pid, _payload(tooth="24"), STUDENT)
        rid = r["request"]["id"]
        # Nothing applied before final approval.
        doc = await server.db.procedures.find_one({"_id": ObjectId(pid)})
        assert len(doc["implant_plans"]) == 4 and doc["implant_procedure_type"] == "All on 4"
        await server.resolve_implant_addition(pid, rid, server.ImplantAdditionResolve(action="approve"), SUPERVISOR)
        doc = await server.db.procedures.find_one({"_id": ObjectId(pid)})
        assert doc["implant_procedure_type"] == "All on 4"  # still awaiting in-charge
        out = await server.resolve_implant_addition(pid, rid, server.ImplantAdditionResolve(action="approve"), INCHARGE)
        assert out["type_change"] == {**out["type_change"], "from": "All on 4", "to": "All on X", "active_implants": 5}
        doc = await server.db.procedures.find_one({"_id": ObjectId(pid)})
        assert doc["implant_procedure_type"] == "All on X"
        assert doc["implant_procedure_type_original"] == "All on 4"
        assert len(doc["implant_plans"]) == 5 and doc["implant_plans"][-1]["position"] == "24"
        assert len(doc["implants"]) == 5
        p2 = doc["phase2_data"]
        # Old implants' Phase 2 data untouched; new one appended.
        assert p2["torque_values"] == [35.0, 35.0, 35.0, 35.0, 40.0]
        assert [f["filename"] for f in p2["iopa_files"]][:4] == ["iopa_0.png", "iopa_1.png", "iopa_2.png", "iopa_3.png"]
        assert p2["iopa_files"][-1]["filename"] == "iopa_new.png"
        assert p2["mua_details"]["24"]["angulation"] == "17" and p2["mua_details"]["15"]["cuff_height"] == "2"
        assert p2["implant_traceability"]["24"]["lot"] == "LOT123"
        assert p2["per_implant"]["24"]["torque_ncm"] == 40 and p2["per_implant"]["24"]["insertion_date"] == "2026-12-01"
        assert p2["added_implants"][0]["tooth_number"] == "24"
        assert doc["torque_values"][-1] == 40
        # Original consent untouched, addendum attached.
        assert doc["patient_consent_form"]["filename"] == "orig_consent.pdf"
        assert doc["additional_consent_forms"][0]["filename"] == "addendum_consent.pdf"
        assert doc["procedure_type_changes"][0]["to"] == "All on X"
        assert any(e["field"] == "implant_procedure_type" for e in doc["edit_log"])
        # Second addition → 6 active implants → All on 6.
        r2 = await server.request_implant_addition(pid, _payload(tooth="14"), INCHARGE)
        assert r2["type_change"]["to"] == "All on 6"
        doc = await server.db.procedures.find_one({"_id": ObjectId(pid)})
        assert doc["implant_procedure_type"] == "All on 6"
        assert doc["implant_procedure_type_original"] == "All on 4"
        assert len(doc["additional_consent_forms"]) == 2
    run(go())


def test_all_on_6_plus_one_becomes_all_on_x():
    async def go():
        pid = await _insert(_case(ptype="All on 6", n=6))
        r = await server.request_implant_addition(pid, _payload(tooth="14"), INCHARGE)
        assert r["type_change"]["to"] == "All on X"
    run(go())


def test_declined_changes_nothing():
    async def go():
        pid = await _insert(_case())
        r = await server.request_implant_addition(pid, _payload(), STUDENT)
        await server.resolve_implant_addition(pid, r["request"]["id"],
                                              server.ImplantAdditionResolve(action="decline"), SUPERVISOR)
        doc = await server.db.procedures.find_one({"_id": ObjectId(pid)})
        assert doc["implant_procedure_type"] == "All on 4" and len(doc["implant_plans"]) == 4
        assert not doc.get("additional_consent_forms")
    run(go())


def test_failed_implant_not_counted():
    async def go():
        case = _case()
        # Implant index 0 failed and was not replaced → only 3 active.
        case["phase2_survival_review"] = {"implants": {"0": {"status": "Failed"}}}
        pid = await _insert(case)
        r = await server.request_implant_addition(pid, _payload(), INCHARGE)
        assert r["type_change"] is None  # 3 active + 1 = 4 → stays All on 4
        doc = await server.db.procedures.find_one({"_id": ObjectId(pid)})
        assert doc["implant_procedure_type"] == "All on 4"
    run(go())


def test_multiple_implants_case_type_unchanged():
    async def go():
        pid = await _insert(_case(ptype="Multiple Implants", n=3, arch=""))
        r = await server.request_implant_addition(
            pid, _payload(tooth="46", prosthetic_component="Healing Abutment Placed",
                          healing_abutment_cuff_height="3", access_channel_opening="", mua_placed=False), INCHARGE)
        assert r["type_change"] is None
        doc = await server.db.procedures.find_one({"_id": ObjectId(pid)})
        assert doc["implant_procedure_type"] == "Multiple Implants"
        assert "46" in doc.get("missing_teeth", [])
    run(go())


def test_addendum_pdf_builds():
    async def go():
        proc = _case()
        add = server._addition_addendum(proc, "24", "Straumann — BLT", "4.1", "10", "More support")
        assert add["type_change"] == {"from": "All on 4", "to": "All on X"}

        async def _brand(_p):
            return {"name": "Test College"}
        server._get_procedure_org_branding = _brand
        pdf = await server._build_consent_pdf(proc, addendum=add)
        assert pdf[:4] == b"%PDF"
    run(go())


def test_isq_optional_for_every_case_type():
    async def go():
        for ptype, tooth in (("All on 4", "24"), ("Zygoma and Conventional Implants", "24"),
                             ("Multiple Implants", "46")):
            pid = await _insert(_case(ptype=ptype, arch="" if ptype == "Multiple Implants" else "Maxillary"))
            r = await server.request_implant_addition(pid, _payload(tooth=tooth, isq=None), INCHARGE)
            assert r["request"]["status"] == "approved", ptype
    run(go())
