"""
One-time migration for per-site implant procedures (Dec 2026).

What it does, per procedure:
  1. Renames implant_procedure_type / original_procedure_type
     "Multiple Conventional Implants" → "Multiple Implants".
  2. Back-fills `site_plan` (marked site_plan_source="derived") from the case
     type for cases that have none: Immediate → every site "immediate",
     PET → "pet", everything else → "healed"; Sinus Lift cases copy the old
     case-level sinus-lift type onto every site.
  3. Stamps `procedure_components` / `procedure_summary`.
  4. Phase 2 grafting: a case-level `phase2_data.augmentation` on a case with
     exactly ONE implant is moved to `phase2_data.augmentation_by_site[<tooth>]`
     and copied onto that implant. With SEVERAL implants it is left as it is and
     flagged `augmentation_site_unrecorded: true`, so the Implant In-Charge
     can assign it from the case page ("Correct site details").
  5. Stamps placement_protocol on implants[] from the site plan.

Cases with "Guided Surgery" as their procedure type keep that value (it is
still read correctly); only new cases can no longer choose it.

Usage (dry run by default — prints what would change):
    python migrate_per_site_procedures.py
    python migrate_per_site_procedures.py --apply
"""
import asyncio
import os
import sys
from pathlib import Path

from dotenv import load_dotenv
from motor.motor_asyncio import AsyncIOMotorClient

import site_procedures as S

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")


def plan_update(proc: dict) -> dict:
    """$set document for one procedure ({} when nothing changes)."""
    upd: dict = {}
    ptype = proc.get("implant_procedure_type")
    if ptype == S.LEGACY_MULTIPLE:
        upd["implant_procedure_type"] = S.MULTIPLE_IMPLANTS
    if proc.get("original_procedure_type") == S.LEGACY_MULTIPLE:
        upd["original_procedure_type"] = S.MULTIPLE_IMPLANTS
    eff = {**proc, **upd}

    if S.uses_site_plan(eff.get("implant_procedure_type")):
        plan = proc.get("site_plan") or {}
        if not plan:
            plan = S.derive_site_plan(eff)
            upd["site_plan"] = plan
            upd["site_plan_source"] = "derived"
        upd["procedure_components"] = S.procedure_components(plan, eff.get("implant_procedure_type"))
        upd["procedure_summary"] = S.procedure_summary(plan, eff.get("implant_procedure_type"))
        if proc.get("procedure_components") == upd["procedure_components"]:
            upd.pop("procedure_components")
        if proc.get("procedure_summary") == upd["procedure_summary"]:
            upd.pop("procedure_summary")
    else:
        plan = {}

    p2 = proc.get("phase2_data")
    positions = [str(p.get("position")) for p in (proc.get("implant_plans") or []) if p.get("position")]
    fdi_positions = [p for p in positions if p in S.ALL_FDI_TEETH]
    aug_by_site = (p2 or {}).get("augmentation_by_site") or {}
    if isinstance(p2, dict) and p2:
        legacy = p2.get("augmentation")
        if isinstance(legacy, dict) and legacy and not aug_by_site:
            if len(fdi_positions) == 1:
                aug_by_site = {fdi_positions[0]: {**legacy, "implant_site": True}}
                upd["phase2_data.augmentation_by_site"] = aug_by_site
                upd["phase2_data.augmentation"] = None
                upd["phase2_data.augmentation_site_unrecorded"] = False
            elif len(fdi_positions) > 1 and not p2.get("augmentation_site_unrecorded"):
                upd["phase2_data.augmentation_site_unrecorded"] = True

    implants = proc.get("implants") or []
    if implants and plan:
        new_imps = []
        changed = False
        for imp in implants:
            tooth = str(imp.get("tooth_number") or imp.get("tooth") or "")
            meta = S.implant_site_meta(tooth, plan, (p2 or {}).get("site_outcomes") or {}, aug_by_site)
            if not meta:
                new_imps.append(imp)
                continue
            if imp.get("added_in_phase") and imp.get("augmentation") and not meta.get("augmentation"):
                meta.pop("augmentation", None)
                meta.pop("grafted", None)
            # Fill only what the implant does not already carry; a site that
            # now has a per-site graft record always gets it.
            fill = {k: v for k, v in meta.items() if k not in imp}
            if tooth in aug_by_site:
                fill["augmentation"] = meta.get("augmentation")
                fill["grafted"] = True
            merged = {**imp, **fill}
            if merged != imp:
                changed = True
            new_imps.append(merged)
        if changed:
            upd["implants"] = new_imps
    return upd


async def main(apply: bool) -> None:
    client = AsyncIOMotorClient(os.environ["MONGO_URL"])
    db = client[os.environ["DB_NAME"]]
    cursor = db.procedures.find({}, {
        "implant_procedure_type": 1, "original_procedure_type": 1, "missing_teeth": 1, "sinus_lift_type": 1,
        "socket_types": 1, "site_plan": 1, "procedure_components": 1, "procedure_summary": 1,
        "phase2_data": 1, "implant_plans": 1, "implants": 1, "patient_name": 1,
    })
    n_total = n_changed = n_renamed = n_flagged = 0
    async for proc in cursor:
        n_total += 1
        upd = plan_update(proc)
        if not upd:
            continue
        n_changed += 1
        if upd.get("implant_procedure_type") == S.MULTIPLE_IMPLANTS:
            n_renamed += 1
        if upd.get("phase2_data.augmentation_site_unrecorded"):
            n_flagged += 1
            print(f"  needs In-Charge site assignment for grafting: {proc['_id']}")
        if apply:
            await db.procedures.update_one({"_id": proc["_id"]}, {"$set": upd})
    mode = "APPLIED" if apply else "DRY RUN (use --apply to write)"
    print(f"{mode}: {n_total} procedures scanned, {n_changed} updated, {n_renamed} renamed to "
          f"'Multiple Implants', {n_flagged} with grafting to assign to a site.")
    client.close()


if __name__ == "__main__":
    asyncio.run(main(apply="--apply" in sys.argv))
