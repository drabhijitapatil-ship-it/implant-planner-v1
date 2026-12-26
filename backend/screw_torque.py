"""Prosthetic screw tightening torque (spec v1.3, /app/memory/SCREW_TORQUE_SPEC_v1_3.md).

Records the torque (Ncm) read off the torque wrench per implant (FDI) and screw joint at:
phase2_temporary · phase3_second_stage · phase3_delayed_temporary · phase4_final · phase5_recall.
The app records; it never measures. Recommendations come only from the implant library (BR-06).
Collections: torque_records, screw_events, torque_wrenches, delayed_temporaries, user_prefs.torque_wrench.
"""
import re
from datetime import datetime, timezone, date
from typing import Any, Callable, Dict, List, Optional

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

CONTEXTS = ["phase2_temporary", "phase3_second_stage", "phase3_delayed_temporary", "phase4_final", "phase5_recall"]
STAGE = {"phase2_temporary": "temporary", "phase3_second_stage": "temporary", "phase3_delayed_temporary": "temporary",
         "phase4_final": "final", "phase5_recall": "final"}
RETENTIONS = [
    {"key": "screw_direct", "label": "Screw-retained on the implant (Ti-base / UCLA)"},
    {"key": "cement", "label": "Cement-retained on an abutment"},
    {"key": "mua_screw", "label": "Screw-retained on a multi-unit abutment"},
    {"key": "stud_attachment", "label": "Overdenture on stud attachment (Locator / ball)"},
    {"key": "bar_on_mua", "label": "Overdenture bar on multi-unit abutments"},
    {"key": "bar_direct", "label": "Overdenture bar directly on the implant"},
    {"key": "no_screw", "label": "No screw joint (one-piece / friction-fit)"},
]
JOINT_LABEL = {"abutment_screw": "Abutment screw", "prosthetic_screw_direct": "Prosthetic screw", "multi_unit_abutment": "Multi-unit abutment",
               "attachment_abutment": "Attachment abutment", "bar_screw": "Bar screw", "prosthetic_screw_on_mua": "Prosthetic screw"}
MATRIX = {  # §6.1 joint matrix: retention → [(level, kind)]
    "screw_direct": [("implant_level", "prosthetic_screw_direct")],
    "cement": [("implant_level", "abutment_screw")],
    "mua_screw": [("implant_level", "multi_unit_abutment"), ("abutment_level", "prosthetic_screw_on_mua")],
    "stud_attachment": [("implant_level", "attachment_abutment")],
    "bar_on_mua": [("implant_level", "multi_unit_abutment"), ("abutment_level", "bar_screw")],
    "bar_direct": [("implant_level", "bar_screw")],
    "no_screw": [],
}
NEW_SCREW_KINDS = {"abutment_screw", "prosthetic_screw_direct", "prosthetic_screw_on_mua", "bar_screw"}  # BR-21
LIB_TYPES = {  # component types in implant_catalog used for each joint kind
    "abutment_screw": ["final_abutment", "esthetic_abutment", "screw_retained_abutment"],
    "prosthetic_screw_direct": ["ti_base", "variobase_crown", "screw_retained_abutment"],
    "multi_unit_abutment": ["multi_unit_abutment"],
    "prosthetic_screw_on_mua": ["prosthetic_screw"],
    "attachment_abutment": ["overdenture_attachment", "locator_abutment", "novaloc_abutment", "ball_attachment"],
    "bar_screw": ["prosthetic_screw"],
}
TEMP_LIB_TYPES = {"abutment_screw": ["temporary_abutment"], "prosthetic_screw_direct": ["temporary_abutment", "ti_base"],
                  "prosthetic_screw_on_mua": ["temporary_cylinder", "prosthetic_screw"]}
REASONS = [
    {"code": "low_primary_stability", "label": "Insertion torque or primary stability too low for full torque", "for": ["W1", "W3"]},
    {"code": "temporary_reduced", "label": "Temporary prosthesis – torque reduced on purpose", "for": ["W1"]},
    {"code": "hand_tightened", "label": "Hand-tightened – no torque wrench used", "for": ["W4"]},
    {"code": "wrench_unavailable", "label": "Torque wrench or matching driver not available", "for": ["W1", "W4"]},
    {"code": "access_limited", "label": "Limited access or angulated screw channel", "for": ["W1", "W4"]},
    {"code": "screw_or_driver_damaged", "label": "Screw or driver damaged", "for": ["W1", "W2", "W4"]},
    {"code": "patient_discomfort", "label": "Patient discomfort", "for": ["W1"]},
    {"code": "supervisor_instruction", "label": "As instructed by the supervising faculty", "for": ["W1", "W2", "W3"]},
    {"code": "not_applicable", "label": "No torque applicable to this joint", "for": ["W4"]},
    {"code": "other", "label": "Other (note required)", "for": ["W1", "W2", "W3", "W4"]},
]
CEMENTS = ["Temporary cement – zinc oxide, non-eugenol", "Temporary cement – zinc oxide eugenol", "Temporary cement – resin-based",
           "Zinc phosphate", "Zinc polycarboxylate", "Glass ionomer", "Resin-modified glass ionomer", "Self-adhesive resin cement",
           "Adhesive resin cement", "Other"]
WRENCH_TYPES = [{"key": "toggle", "label": "Toggle (break-away or friction)"}, {"key": "beam", "label": "Beam (spring or deflection)"},
                {"key": "electronic", "label": "Electronic or motor-driven"}, {"key": "other", "label": "Other"}]
FINDINGS = [
    {"key": "checked_tight", "label": "Checked – tight", "tightened": False, "complication": False},
    {"key": "loose_retightened", "label": "Loose – retightened", "tightened": True, "complication": True},
    {"key": "loose_screw_replaced", "label": "Loose – screw replaced", "tightened": True, "complication": True},
    {"key": "screw_fractured", "label": "Screw fractured", "tightened": False, "complication": True},
    {"key": "abutment_loose_retightened", "label": "Abutment loose – retightened", "tightened": True, "complication": True},
    {"key": "prosthesis_removed_and_reseated", "label": "Prosthesis removed and re-seated", "tightened": True, "complication": False},
]
FINDING = {f["key"]: f for f in FINDINGS}
WRENCH_ROLES = {"supervisor", "implant_incharge", "administrator"}
FACULTY = {"supervisor", "implant_incharge", "administrator"}
CAL_INTERVAL_MONTHS = 12


def now_utc():
    return datetime.now(timezone.utc)


def oid(s):
    try:
        return ObjectId(s)
    except Exception:
        raise HTTPException(status_code=404, detail="Not found")


def _d(s) -> Optional[date]:
    try:
        return date.fromisoformat(str(s)[:10]) if s else None
    except ValueError:
        return None


def calibration_hint(cal: Optional[str], months: int = CAL_INTERVAL_MONTHS) -> Optional[str]:
    """W7 — hint only (BR-23). `months` is the account's calibration interval."""
    d = _d(cal)
    if not d:
        return "Calibration date not recorded"
    months = int(months or CAL_INTERVAL_MONTHS)
    due = date(d.year + (d.month - 1 + months) // 12, (d.month - 1 + months) % 12 + 1, min(d.day, 28))
    return f"Calibration overdue — last calibrated {d.strftime('%d %b %Y')}" if date.today() > due else None


def deviation(applied: Optional[int], lo: Optional[float], hi: Optional[float]) -> str:
    """BR-08 — no tolerance."""
    if applied is None or lo is None:
        return "not_assessed"
    if applied < lo:
        return "below"
    if applied > (hi if hi is not None else lo):
        return "above"
    return "none"


ARCH_TYPES = ("all on", "zygoma", "pterygoid", "full arch")
_MUA_RE = re.compile(r"multi[\s-]?unit|temporary cylinder")
_BAR_RE = re.compile(r"\bhader\b|\bdolder\b|bar with clips|parallel-walled|fixed-removable hybrid|overdenture bar|\bbar[- ]retained")
_STUD_RE = re.compile(r"\blocator\b|\bball\b|\bo-ring\b|\bmagnet|\bequator\b|\bnovaloc\b|\bstuds?\b|overdenture|attachment pick-up|double[- ]crown")
_FIXED_INTERIM_RE = re.compile(r"conversion|converted|immediate provisional|screw-retained acrylic|same-day milled")
_SCREW_RE = re.compile(r"screwmentable|\bti-?base\b|\bucla\b|screw-retained|temporary abutment")
_CEMENT_RE = re.compile(r"\bcement")  # whole word: never the "cement" inside "Placement"


def classify_retention(text: Optional[str]) -> Optional[str]:
    """Retention named by one prosthesis choice, or None when the choice does not say."""
    t = str(text or "").lower()
    if not t:
        return None
    if "screwmentable" in t:
        return "screw_direct"  # cemented to its abutment outside the mouth, delivered as one screwed unit
    for rx, key in ((_BAR_RE, "bar_on_mua"), (_MUA_RE, "mua_screw"), (_STUD_RE, "stud_attachment"),
                    (_CEMENT_RE, "cement"), (_SCREW_RE, "screw_direct"), (_FIXED_INTERIM_RE, "mua_screw")):
        if rx.search(t):
            return key
    return None


def _choices(src: Dict[str, Any], *keys: str) -> List[str]:
    return [str(src.get(k + "_other") if src.get(k) == "Other" and src.get(k + "_other") else src[k]) for k in keys if src.get(k)]


def _first_retention(texts: List[str]) -> Optional[str]:
    found = [x for x in (classify_retention(t) for t in texts) if x]
    if not found:
        return None
    if "mua_screw" in found and "cement" not in found and found[0] == "screw_direct":
        return "mua_screw"  # e.g. "Screw-retained crown" on a "Multi-unit abutment"
    return found[0]


def mua_angulation(proc: Dict[str, Any], fdi: str) -> Optional[float]:
    """Angulation of the multi-unit abutment recorded for this site (Phase 4 Step 1 override first), else None."""
    for src in (proc.get("phase4_step1_data") or {}, proc.get("phase2_data") or {}):
        rows = [x for x in (src.get("multi_unit_abutment_details") or []) if isinstance(x, dict) and str(x.get("tooth")) == fdi]
        one = (src.get("mua_details") or {}).get(fdi) if isinstance(src.get("mua_details"), dict) else None
        if isinstance(one, dict) and one.get("placed") is not False:
            rows.append(one)
        for x in rows:
            m = re.search(r"\d+(\.\d+)?", str(x.get("angulation") if x.get("angulation") is not None else ""))
            if m:
                return float(m.group())
    return None


def guess_retention(proc: Dict[str, Any], stage: str, choice: Optional[str] = None, fdi: Optional[str] = None) -> str:
    """Starting retention for a site; the clinician can change it on screen.

    The prosthesis actually chosen decides first, the procedure type only when the choice does not say.
    `choice` is the provisional picked on screen, or the delayed provisional's type."""
    p2, p3, p4 = proc.get("phase2_data") or {}, proc.get("phase3_data") or {}, proc.get("phase4_step1_data") or {}
    if stage == "final":
        # BR-02 — effective final prosthesis: the Phase 4 Step 1 plan when it names a retention, otherwise Phase 1.
        groups = [
            _choices(p4, "ma_final_prosthesis_type", "sc_final_retention_type", "ma_final_retention_type", "sc_final_abutment_type",
                     "ma_final_abutment_type", "fa_final_prosthetic_plan", "zp_final_prosthetic_plan", "final_prosthetic_plan"),
            _choices(proc, "ma_prosthesis_type", "sc_retention_type", "ma_retention_type", "sc_abutment_type", "ma_abutment_type",
                     "fa_prosthetic_plan", "zp_prosthetic_plan", "prosthetic_plan"),
        ]
    else:
        groups = [[choice]] if choice else [_choices(p3, "provisional_prosthesis_type"), _choices(p2, "prosthesis_type"),
                                            _choices(proc, "type_of_provisional")]
    ret = next((x for x in (_first_retention(g) for g in groups) if x), None)
    kind = str(proc.get("implant_procedure_type") or "").lower()
    arch = any(k in kind for k in ARCH_TYPES)
    if ret is None:
        ret = "stud_attachment" if "overdenture" in kind else "mua_screw" if arch else "screw_direct"
    elif ret == "screw_direct" and arch and not any(re.search(r"ti-?base|ucla|screwmentable", str(t).lower()) for g in groups for t in g):
        ret = "mua_screw"  # "screw-retained" on a full arch means onto the multi-unit abutments
    if ret == "screw_direct" and fdi and mua_angulation(proc, fdi) is not None:
        ret = "mua_screw"
    return ret


# Statuses in which the final prosthesis cannot have been placed yet: Phase 4 Step 1 records impression and shade only.
BEFORE_FINAL_DELIVERY = {"draft", "pending_phase1", "pending_phase1_approval", "phase1_approved", "rejected", "rejected_phase1", "permanently_rejected",
                         "augmentation_in_progress", "pending_phase2", "phase2_approved", "rejected_phase2", "pending_stage2_surgical",
                         "stage2_surgical_rejected", "stage2_surgical_approved", "pending_stage2_prosthetic", "stage2_prosthetic_rejected"}


def build_router(db, get_current_user: Callable, photo_svc, log_access: Callable, resolve_implants: Callable,
                 temporary_options: List[str]) -> APIRouter:
    r = APIRouter()

    async def load(pid: str, user: dict):
        return await photo_svc.load_proc(pid, user)

    def edit_guard(proc, user):
        if not photo_svc.can_edit(proc, user):
            raise HTTPException(status_code=403, detail="Read-only access")

    def implants_of(proc) -> List[Dict[str, Any]]:
        out = []
        for i, imp in enumerate(resolve_implants(proc) or []):
            if imp.get("treatment_ended") or str(imp.get("status") or "").lower() in ("failed", "removed"):
                continue
            fdi = str(imp.get("tooth_number") or imp.get("position") or imp.get("tooth") or f"#{i + 1}")
            out.append({"fdi": fdi, "idx": i, "brand": imp.get("brand"), "system": imp.get("system"), "diameter": imp.get("diameter"),
                        "length": imp.get("length"), "insertion_torque_ncm": imp.get("insertion_torque_ncm"),
                        "placement_date": imp.get("placement_date")})
        return sorted(out, key=lambda x: (x["fdi"][:1], x["fdi"]))

    def phase2_immediate_idxs(proc) -> Optional[set]:
        """Implant indexes marked 'Immediate Loading Done' in the Phase 2 Prosthetic Component; None until Phase 2 is submitted."""
        p2 = proc.get("phase2_data") or {}
        pcs, pc = p2.get("prosthetic_components"), p2.get("prosthetic_component")
        if isinstance(pcs, list) and pcs:
            return {i for i, v in enumerate(pcs) if v == "Immediate Loading Done"}
        if not pc:
            return None
        return {i["idx"] for i in implants_of(proc)} if pc == "Immediate Loading Done" else set()

    def phase3_provisional_idxs(proc) -> Optional[set]:
        """Phase 3 torque applies only to implants carrying a provisional prosthesis (Immediate Loading in
        Phase 2), minus any given a healing abutment in Phase 3. None until Phase 2 is submitted."""
        imm = phase2_immediate_idxs(proc)
        if imm is None:
            return None
        ha = ((proc.get("phase3_data") or {}).get("phase3_healing_abutment_config")) or []
        healed = {i for i, c in enumerate(ha) if isinstance(c, dict) and c.get("mode") in ("standard", "customised")}
        return imm - healed

    async def recommendation(imp: Dict[str, Any], kind: str, stage: str, mua_angled: Optional[bool]) -> Dict[str, Any]:
        """§6.2 — manufacturer value from the implant library for that system & component type, never a generic value."""
        none = {"min": None, "max": None, "source": "none", "text": "No manufacturer value on file", "library_record_id": None, "library_version": None}
        if not imp.get("system"):
            return none
        norm = lambda s: "".join(ch for ch in str(s or "").lower() if ch.isalnum())
        sysn, brn = norm(imp["system"]), norm(imp.get("brand"))
        cats = [c async for c in db.implant_catalog.find({}, {"components": 1, "brand": 1, "name": 1, "updated_at": 1})
                if (not brn or norm(c.get("brand")).startswith(brn) or brn.startswith(norm(c.get("brand")))) and sysn and (norm(c.get("name")).startswith(sysn) or sysn.startswith(norm(c.get("name"))))]
        if not cats:
            return none
        cat = cats[0]
        comps = [c for k in cats for c in (k.get("components") or [])]
        try:
            dia = float(imp.get("diameter") or 0)
        except (TypeError, ValueError):
            dia = 0
        if dia:
            near = [c for c in comps if not c.get("platforms_mm") or any(abs(float(p) - dia) <= 0.6 for p in c["platforms_mm"] if isinstance(p, (int, float)))]
            comps = near or comps
        if kind in ("prosthetic_screw_on_mua", "bar_screw"):
            # only screws made for the multi-unit / bar level — never the implant-level clinical or basal screw (BR-06)
            comps = [c for c in comps if c.get("type") != "prosthetic_screw" or any(w in str(c.get("subtype") or "").lower() for w in ("multi", "mua", "bridge", "bar"))
                     and not any(w in str(c.get("subtype") or "").lower() for w in ("basal", "abutment screw", "lab screw"))]
        types = (TEMP_LIB_TYPES.get(kind, []) if stage == "temporary" else []) + LIB_TYPES.get(kind, [])
        for t in types:
            vals, names, ver = [], [], None
            for c in comps:
                if c.get("type") != t:
                    continue
                if kind == "multi_unit_abutment" and mua_angled is not None:
                    ang = float(c.get("angulation_deg") or 0) if not isinstance(c.get("angulation_deg"), list) else max(c["angulation_deg"] or [0])
                    if (ang > 0) != mua_angled:
                        continue
                lo, hi = c.get("recommended_torque_min_ncm"), c.get("recommended_torque_max_ncm")
                tv = [lo, hi if hi is not None else lo] if lo is not None else c.get("torque_ncm")
                tv = tv if isinstance(tv, list) else ([tv] if tv is not None else [])
                tv = [float(x) for x in tv if isinstance(x, (int, float))]
                if tv:
                    vals += tv
                    names.append(c.get("subtype") or t)
                    ver = c.get("torque_ifu_version") or ver
            if vals:
                lo, hi = min(vals), max(vals)
                if kind == "multi_unit_abutment" and mua_angled is None and lo != hi:
                    # straight and angled abutments take different torque: never show one as if it applied to both
                    return {**none, "text": "Choose straight or angled to see the value"}
                num = f"{lo:g}" if lo == hi else f"{lo:g}–{hi:g}"
                return {"min": lo, "max": hi, "source": "library", "text": f"Recommended {num} Ncm",
                        "source_line": f"Manufacturer's recommended torque · {cat.get('brand')} {cat.get('name')} · {names[0]}" + (f" (+{len(names) - 1})" if len(names) > 1 else ""),
                        "library_record_id": str(cat["_id"]), "library_version": ver}
        return none

    async def active_records(pid: str, **q) -> List[Dict[str, Any]]:
        return [d async for d in db.torque_records.find({"procedure_id": pid, "superseded_by": None, "voided": {"$ne": True}, **q}).sort("recorded_at", 1)]

    def pub(d: Dict[str, Any]) -> Dict[str, Any]:
        d = dict(d)
        d["id"] = str(d.pop("_id"))  # pop before building the response so ObjectId never leaks
        for k in ("recorded_at",):
            if isinstance(d.get(k), datetime):
                d[k] = d[k].isoformat()
        return d

    async def loading_info(proc: Dict[str, Any]) -> Dict[str, Dict[str, Any]]:
        """§6.11 — computed per implant so it always follows corrections / deletions (BR-31..34)."""
        imps = implants_of(proc)
        p1_immediate = any("immediate" in str(x).lower() for x in (proc.get("loading_type") or []))
        imm = phase2_immediate_idxs(proc)
        surgery = proc.get("phase2_actual_done_date") or (proc.get("phase2") or {}).get("surgery_date")
        final = proc.get("phase4_step2_done_date")
        dts = [d async for d in db.delayed_temporaries.find({"procedure_id": str(proc["_id"]), "deleted": {"$ne": True}})]
        out = {}
        for imp in imps:
            first, label = None, None
            if (imp["idx"] in imm) if imm is not None else p1_immediate:
                first, label = imp.get("placement_date") or surgery, "temporary_immediate"
            if not first:
                ds = sorted(d["delivered_on"] for d in dts if imp["fdi"] in (d.get("implant_fdis") or []) and d.get("delivered_on"))
                if ds:
                    first, label = ds[0], "temporary_delayed"
            if not first and final:
                first, label = final, "final"
            text = {"temporary_immediate": "Loaded with temporary prosthesis (immediate)", "temporary_delayed": "Loaded with temporary prosthesis (delayed)",
                    "final": "Loaded with final prosthesis"}.get(label)
            out[imp["fdi"]] = {"loading_date": str(first)[:10] if first else None, "loaded_with": label, "label": text,
                               "final_loading_date": str(final)[:10] if final else None}
        return out

    CLINIC_ORIGINAL_ROLES = {"chief_dentist", "dentist", "dental_assistant"}

    async def is_clinic(proc: Dict[str, Any], user: dict) -> bool:
        """BR-17 — Dental Clinic accounts have no supervisor step."""
        if user.get("_original_role") in CLINIC_ORIGINAL_ROLES:
            return True
        org_id = proc.get("org_id") or user.get("org_id")
        if not org_id:
            return False
        try:
            org = await db.organizations.find_one({"_id": ObjectId(str(org_id))}, {"org_type": 1})
        except Exception:
            return False
        return (org or {}).get("org_type") == "clinic"

    adopted = {"done": False}

    async def adopt_legacy_wrenches():
        """Wrenches saved before the list became per-organization get their creator's organization (once per process)."""
        if adopted["done"]:
            return
        adopted["done"] = True
        async for w in db.torque_wrenches.find({"org_id": {"$exists": False}}, {"created_by": 1}):
            org_id = None
            try:
                u = await db.users.find_one({"_id": ObjectId(str(w.get("created_by")))}, {"org_id": 1})
                org_id = (u or {}).get("org_id")
            except Exception:
                pass
            await db.torque_wrenches.update_one({"_id": w["_id"]}, {"$set": {"org_id": org_id}})

    PHASE_NAME = {"phase2_temporary": "Phase 2 provisional", "phase3_second_stage": "Phase 3 second stage", "phase4_final": "Phase 4 final prosthesis"}

    async def release_notice(proc: Dict[str, Any], context: str, user: dict):
        """N1 — tell the approvers how many torque warnings the phase carries. Torque is saved after the phase form is
        submitted, so this is a separate notice that is replaced (not stacked) on every save."""
        if context not in PHASE_NAME:
            return
        pid = str(proc["_id"])
        kind = f"torque_warnings:{context}"
        n = sum(1 for x in await active_records(pid, context=context) if x.get("reason_code") or x["deviation"] in ("below", "above"))
        await db.notifications.delete_many({"procedure_id": pid, "type": kind, "read": False})
        if n and not await is_clinic(proc, user):  # BR-17: clinic warnings stay with the operator
            await photo_svc.notify([proc.get("supervisor_id"), proc.get("implant_incharge_id")], pid,
                                   f"{PHASE_NAME[context]} for {proc.get('patient_name', 'a case')}: {n} screw torque warning{'s' if n != 1 else ''} "
                                   f"with reasons — review before approval.", kind, exclude=user["_id"])

    async def refresh_summary(pid: str):
        """§6.7 — store per-implant torque values + loading dates on the case so Research Module linked variables
        (synchronous getters over the procedure document) can read them."""
        proc = await db.procedures.find_one({"_id": oid(pid)})
        if not proc:
            return
        try:
            vals = await research_values(db, proc)
            for fdi, ld in (await loading_info(proc)).items():
                v = vals.setdefault(fdi, {})
                v["loading.loading_date"] = ld.get("loading_date")
                v["loading.loaded_with"] = LOADED_WITH_LABEL.get(ld.get("loaded_with"))
                v["loading.final_loading_date"] = ld.get("final_loading_date")
            await db.procedures.update_one({"_id": proc["_id"]}, {"$set": {"screw_torque_summary": vals}})
        except Exception:
            pass  # never block a clinical save on the research cache

    r.refresh_summary = refresh_summary  # type: ignore[attr-defined]

    async def mark_prosthesis_changed(pid: str, user: dict, changes: List[Dict[str, Any]]):
        """BR-02 / AC-7 — the final prosthesis changed in Phase 4 Step 1 after torque was saved: retire the current
        phase4_final records (kept in history, flagged) so T3 asks for re-entry with the new joint layout."""
        recs = await active_records(pid, context="phase4_final")
        await db.procedures.update_one({"_id": oid(pid)}, {"$unset": {"screw_torque_cfg.phase4_final": ""}})
        if not recs:
            return 0
        await db.torque_records.update_many({"_id": {"$in": [x["_id"] for x in recs]}},
                                            {"$set": {"prosthesis_changed": True, "prosthesis_changed_at": now_utc(), "superseded_by": "prosthesis_changed"}})
        await log_access(action="torque.prosthesis_changed", resource_type="procedure", resource_id=pid, user=user,
                         extra={"records": len(recs), "changes": changes})
        await refresh_summary(pid)
        return len(recs)

    r.mark_prosthesis_changed = mark_prosthesis_changed  # type: ignore[attr-defined]

    @r.get("/procedures/{pid}/loading-dates")
    async def loading_dates(pid: str, current_user: dict = Depends(get_current_user)):
        """§6.11 / BR-32 — loading date always with its label, plus the final loading date."""
        proc = await load(pid, current_user)
        return {"implants": [{"fdi": k, **v} for k, v in (await loading_info(proc)).items()]}

    # ───────────────────────── meta & wrenches ─────────────────────────
    async def cal_interval(user: dict) -> int:
        """BR-23 — calibration interval per account (organization), default 12 months."""
        org_id = user.get("org_id")
        if not org_id:
            return CAL_INTERVAL_MONTHS
        try:
            org = await db.organizations.find_one({"_id": ObjectId(str(org_id))}, {"torque_calibration_interval_months": 1})
        except Exception:
            org = None
        return int((org or {}).get("torque_calibration_interval_months") or CAL_INTERVAL_MONTHS)

    def org_q(user: dict) -> Dict[str, Any]:
        """One wrench list per institution / clinic (§5.2). Legacy wrenches without org_id are hidden from org users."""
        return {"org_id": user.get("org_id")} if user.get("org_id") else {"org_id": {"$in": [None, ""]}}

    @r.get("/screw-torque/meta")
    async def meta(current_user: dict = Depends(get_current_user)):
        return {"retentions": RETENTIONS, "joint_labels": JOINT_LABEL, "reasons": REASONS, "cements": CEMENTS, "wrench_types": WRENCH_TYPES,
                "findings": FINDINGS, "calibration_interval_months": await cal_interval(current_user), "can_edit_wrenches": current_user.get("role") in WRENCH_ROLES}

    def pub_wrench(w, months: int = CAL_INTERVAL_MONTHS):
        return {"id": str(w["_id"]), "label": w.get("label"), "manufacturer": w.get("manufacturer"), "type": w.get("type"),
                "serial_number": w.get("serial_number"), "last_calibrated_on": w.get("last_calibrated_on"), "active": w.get("active", True),
                "calibration_hint": calibration_hint(w.get("last_calibrated_on"), months)}

    class WrenchBody(BaseModel):
        label: str = Field(..., min_length=1, max_length=60)
        manufacturer: Optional[str] = Field(None, max_length=60)
        type: str = "toggle"
        serial_number: Optional[str] = Field(None, max_length=60)
        last_calibrated_on: Optional[str] = Field(None, max_length=10)
        active: bool = True

    @r.get("/torque-wrenches")
    async def list_wrenches(current_user: dict = Depends(get_current_user)):
        await adopt_legacy_wrenches()
        months = await cal_interval(current_user)
        return {"wrenches": [pub_wrench(w, months) async for w in db.torque_wrenches.find(org_q(current_user)).sort("label", 1)],
                "can_edit": current_user.get("role") in WRENCH_ROLES, "calibration_interval_months": months}

    class IntervalBody(BaseModel):
        months: int = Field(..., ge=1, le=60)

    @r.put("/torque-wrenches/calibration-interval")
    async def set_interval(body: IntervalBody, current_user: dict = Depends(get_current_user)):
        if current_user.get("role") not in WRENCH_ROLES:
            raise HTTPException(status_code=403, detail="Only supervisors and the Implant In-charge can change the calibration interval")
        if not current_user.get("org_id"):
            raise HTTPException(status_code=400, detail="No organization on this account")
        await db.organizations.update_one({"_id": ObjectId(str(current_user["org_id"]))}, {"$set": {"torque_calibration_interval_months": body.months}})
        await log_access(action="torque_wrench.interval", resource_type="organization", resource_id=str(current_user["org_id"]), user=current_user, extra={"months": body.months})
        return {"calibration_interval_months": body.months}

    @r.post("/torque-wrenches")
    async def add_wrench(body: WrenchBody, current_user: dict = Depends(get_current_user)):
        if current_user.get("role") not in WRENCH_ROLES:
            raise HTTPException(status_code=403, detail="Only supervisors and the Implant In-charge can edit the wrench list")
        doc = {**body.model_dump(), "org_id": current_user.get("org_id"), "created_at": now_utc(), "created_by": current_user["_id"]}
        res = await db.torque_wrenches.insert_one(doc)
        await log_access(action="torque_wrench.created", resource_type="torque_wrench", resource_id=str(res.inserted_id), user=current_user, extra={})
        return pub_wrench({**doc, "_id": res.inserted_id}, await cal_interval(current_user))

    @r.put("/torque-wrenches/{wid}")
    async def edit_wrench(wid: str, body: WrenchBody, current_user: dict = Depends(get_current_user)):
        if current_user.get("role") not in WRENCH_ROLES:
            raise HTTPException(status_code=403, detail="Only supervisors and the Implant In-charge can edit the wrench list")
        if not await db.torque_wrenches.find_one({"_id": oid(wid), **org_q(current_user)}):
            raise HTTPException(status_code=404, detail="Torque wrench not found")
        await db.torque_wrenches.update_one({"_id": oid(wid)}, {"$set": {**body.model_dump(), "updated_at": now_utc()}})
        await log_access(action="torque_wrench.updated", resource_type="torque_wrench", resource_id=wid, user=current_user, extra=body.model_dump())
        return pub_wrench(await db.torque_wrenches.find_one({"_id": oid(wid)}), await cal_interval(current_user))

    # ───────────────────────── torque section (T1/T2/T3/T8) ─────────────────────────
    @r.get("/procedures/{pid}/screw-torque")
    async def section(pid: str, context: str, delayed_temporary_id: Optional[str] = None, current_user: dict = Depends(get_current_user),
                      all_implants: bool = False, prosthesis: Optional[str] = None):
        if context not in CONTEXTS[:4]:
            raise HTTPException(status_code=400, detail="Unknown context")
        proc = await load(pid, current_user)
        stage = STAGE[context]
        imps = implants_of(proc)
        imm = phase2_immediate_idxs(proc)
        if context == "phase2_temporary" and imm is not None and not all_implants:
            imps = [i for i in imps if i["idx"] in imm]  # only immediately loaded implants (Phase 2 Prosthetic Component)
        if context == "phase3_second_stage" and not all_implants:
            prov = phase3_provisional_idxs(proc)
            if prov is not None:
                imps = [i for i in imps if i["idx"] in prov]  # provisional prosthesis only; healing abutments have no screw torque
        choice = (prosthesis or "").strip()[:500] or None
        if delayed_temporary_id:
            dt = await db.delayed_temporaries.find_one({"_id": oid(delayed_temporary_id), "procedure_id": pid})
            if not dt:
                raise HTTPException(status_code=404, detail="Delayed temporary not found")
            imps = [i for i in imps if i["fdi"] in (dt.get("implant_fdis") or [])]
            choice = dt.get("temporary_type")
        q = {"context": context}
        if delayed_temporary_id:
            q["delayed_temporary_id"] = delayed_temporary_id
        mine = await active_records(pid, **q)
        all_active = await active_records(pid)
        cfg = (proc.get("screw_torque_cfg") or {}).get(context + (f":{delayed_temporary_id}" if delayed_temporary_id else ""), {})
        cards = []
        for imp in imps:
            fdi = imp["fdi"]
            c = cfg.get(fdi) or {}
            retention = c.get("retention") or guess_retention(proc, stage, choice, fdi)
            angle = mua_angulation(proc, fdi)
            angled = c["mua_angled"] if c.get("mua_angled") is not None else (angle > 0 if angle is not None else None)
            joints = []
            for level, kind in MATRIX.get(retention, []):
                rec = next((x for x in reversed(mine) if x["fdi"] == fdi and x["joint_kind"] == kind), None)
                earlier = next((x for x in reversed(all_active) if x["fdi"] == fdi and x["joint_kind"] == kind and x["context"] != context and not x.get("carried_forward")
                               and not (context == "phase3_second_stage" and x["context"] == "phase2_temporary")), None)  # Phase 3 re-evaluates Phase 2 fresh
                pending = next((x for x in all_active if x["fdi"] == fdi and x["joint_kind"] == kind and x.get("pending_final_torque") and not x.get("resolved_by_record_id")), None)
                rec_ = await recommendation(imp, kind, stage, angled)
                joints.append({"level": level, "kind": kind, "label": JOINT_LABEL[kind], "recommended": rec_,
                               "record": pub(dict(rec)) if rec else None, "new_screw_offered": kind in NEW_SCREW_KINDS and context in ("phase4_final", "phase5_recall"),
                               "phase2_reference": (lambda x: {"applied_ncm": x.get("applied_ncm"), "method": x.get("method"), "visit_date": x.get("visit_date")} if x else None)(
                                   next((x for x in reversed(all_active) if x["fdi"] == fdi and x["joint_kind"] == kind and x["context"] == "phase2_temporary"), None)) if context == "phase3_second_stage" else None,
                               "carry_forward": pub(dict(earlier)) if (kind == "multi_unit_abutment" and earlier and not c.get("mua_changed")) else None,
                               "pending": ({"applied_ncm": pending["applied_ncm"], "date": pending.get("visit_date"), "context": pending["context"],
                                            "message": f"FDI {fdi} was tightened to {pending['applied_ncm']} Ncm on {pending.get('visit_date')}. {rec_['text']}"}
                                           if pending and pending["context"] != context else None)})
            cards.append({**imp, "retention": retention, "mua_angled": angled, "mua_changed": bool(c.get("mua_changed")),
                          "healing_abutment_placed": c.get("healing_abutment_placed"), "cement": c.get("cement"), "joints": joints,
                          "w3_applies": context == "phase2_temporary" and imp.get("insertion_torque_ncm") is not None})
        prefs = await db.user_prefs.find_one({"user_id": current_user["_id"]}) or {}
        changed = None
        if context == "phase4_final" and not mine:
            last = await db.torque_records.find_one({"procedure_id": pid, "context": "phase4_final", "prosthesis_changed": True, "voided": {"$ne": True}},
                                                    sort=[("prosthesis_changed_at", -1)])
            if last:
                changed = ("The final prosthesis was changed in Phase 4 Step 1 after torque was recorded. "
                           "Please record the torque again — the earlier values stay in the torque history.")
        return {"context": context, "stage": stage, "implants": cards, "retentions": RETENTIONS, "loading": await loading_info(proc),
                "prosthesis_changed_note": changed,
                "wrench_default": prefs.get("torque_wrench"), "can_edit": torque_can_edit(proc, current_user, context)}

    class JointIn(BaseModel):
        kind: str
        method: str = "torque_wrench"
        applied_ncm: Optional[int] = None
        reason_code: Optional[str] = None
        reason_note: Optional[str] = Field(None, max_length=300)
        pending_final_torque: bool = False
        retorqued_10min: Optional[bool] = None
        new_screw: Optional[bool] = None
        carried_forward: bool = False

    class ImplantIn(BaseModel):
        fdi: str
        retention: str
        mua_angled: Optional[bool] = None
        mua_changed: bool = False
        healing_abutment_placed: Optional[bool] = None
        cement: Optional[Dict[str, Optional[str]]] = None
        joints: List[JointIn] = []

    class SectionIn(BaseModel):
        context: str
        delayed_temporary_id: Optional[str] = None
        visit_date: Optional[str] = Field(None, max_length=10)
        visit_id: Optional[str] = None
        wrench: Optional[Dict[str, Any]] = None  # {id} | {other: true, type, last_calibrated_on}
        implants: List[ImplantIn] = []

    async def save_joint(proc, user, context, imp, j: JointIn, stage, visit_date, wrench_snap, dtid=None, visit_id=None, angled=None, bar_on_mua=False, dry=False):
        pid = str(proc["_id"])
        if j.carried_forward:
            pass  # display-only copy of an earlier record (§6.4) — not a new tightening
        elif j.method == "torque_wrench":
            if j.applied_ncm is None or not (1 <= j.applied_ncm <= 80):
                raise HTTPException(status_code=422, detail=f"FDI {imp['fdi']}: torque must be a whole number from 1 to 80 Ncm")
        else:
            j.applied_ncm = None
        rec = await recommendation(imp, j.kind, stage, angled)
        dev = deviation(j.applied_ncm, rec["min"], rec["max"])
        it = imp.get("insertion_torque_ncm")
        exceeds = bool(context == "phase2_temporary" and it is not None and j.applied_ncm is not None and j.applied_ncm > float(it))
        needs_reason = dev in ("below", "above") or exceeds or j.method != "torque_wrench"
        if needs_reason and not j.reason_code and not j.carried_forward:
            raise HTTPException(status_code=422, detail=f"FDI {imp['fdi']} – {JOINT_LABEL[j.kind]}: choose a reason")
        if j.reason_code == "other" and not (j.reason_note or "").strip():
            raise HTTPException(status_code=422, detail="A note is required when the reason is Other")
        if dry:
            return None, []
        q = {"procedure_id": pid, "fdi": imp["fdi"], "joint_kind": j.kind, "context": context, "superseded_by": None, "voided": {"$ne": True}}
        if dtid:
            q["delayed_temporary_id"] = dtid
        if visit_id:
            q["visit_id"] = visit_id
        prev = await db.torque_records.find_one(q, sort=[("recorded_at", -1)])
        src = None
        if j.carried_forward:
            src = await db.torque_records.find_one({"procedure_id": pid, "fdi": imp["fdi"], "joint_kind": j.kind, "context": {"$ne": context},
                                                    "carried_forward": {"$ne": True}, "superseded_by": None, "voided": {"$ne": True}}, sort=[("recorded_at", -1)])
        doc = {"carried_from_record_id": str(src["_id"]) if src else None, "carried_from_delayed_temporary_id": (src or {}).get("delayed_temporary_id"),"procedure_id": pid, "fdi": imp["fdi"], "context": context, "delayed_temporary_id": dtid, "visit_id": visit_id,
               "prosthesis_stage": stage, "joint_level": "abutment_level" if j.kind == "prosthetic_screw_on_mua" or (j.kind == "bar_screw" and bar_on_mua) else "implant_level",
               "joint_kind": j.kind, "recommended_min_ncm": rec["min"], "recommended_max_ncm": rec["max"], "recommendation_source": rec["source"],
               "recommendation_text": rec["text"], "recommendation_source_line": rec.get("source_line"), "library_record_id": rec["library_record_id"],
               "library_version": rec["library_version"], "brand": imp.get("brand"), "system": imp.get("system"),
               "method": j.method, "applied_ncm": j.applied_ncm, "deviation": dev, "exceeds_insertion_torque": exceeds,
               "insertion_torque_ncm_at_save": it, "reason_code": j.reason_code if needs_reason else None,
               "reason_note": (j.reason_note or "").strip() or None, "pending_final_torque": bool(j.pending_final_torque and dev == "below"),
               "resolved_by_record_id": None, "carried_forward": j.carried_forward, "supersedes_record_id": str(prev["_id"]) if prev else None,
               "superseded_by": None, "retorqued_10min": j.retorqued_10min if j.method == "torque_wrench" and not j.carried_forward else None,
               "new_screw": j.new_screw if j.kind in NEW_SCREW_KINDS else None, **wrench_snap,
               "visit_date": visit_date, "recorded_by": user["_id"], "recorded_by_name": user.get("name"), "recorded_at": now_utc()}
        if prev and all(prev.get(k) == doc.get(k) for k in ("method", "applied_ncm", "reason_code", "reason_note", "pending_final_torque", "retorqued_10min", "new_screw", "carried_forward", "wrench_id")):
            return prev, []
        res = await db.torque_records.insert_one(doc)
        rid = str(res.inserted_id)
        if prev:
            await db.torque_records.update_one({"_id": prev["_id"]}, {"$set": {"superseded_by": rid}})
        if j.applied_ncm is not None and rec["min"] is not None and j.applied_ncm >= rec["min"]:
            await db.torque_records.update_many({"procedure_id": pid, "fdi": imp["fdi"], "joint_kind": j.kind, "pending_final_torque": True,
                                                 "resolved_by_record_id": None, "_id": {"$ne": res.inserted_id}}, {"$set": {"resolved_by_record_id": rid}})
        await log_access(action="torque.recorded" if not prev else "torque.superseded", resource_type="torque_record", resource_id=rid, user=user,
                         extra={"procedure_id": pid, "fdi": imp["fdi"], "joint": j.kind, "applied": j.applied_ncm, "deviation": dev, "reason": doc["reason_code"]})
        warns = []
        if dev in ("below", "above") or exceeds or j.method != "torque_wrench":
            warns.append({"fdi": imp["fdi"], "joint": JOINT_LABEL[j.kind], "deviation": dev, "exceeds_insertion_torque": exceeds, "reason_code": doc["reason_code"]})
        return {**doc, "_id": res.inserted_id}, warns

    async def wrench_snapshot(user, w: Optional[Dict[str, Any]]):
        if not w:
            return {"wrench_id": None, "wrench_type_at_save": None, "wrench_calibrated_on_at_save": None, "wrench_label_at_save": None}
        if w.get("id"):
            doc = await db.torque_wrenches.find_one({"_id": oid(w["id"]), **org_q(user)})
            if not doc:
                raise HTTPException(status_code=404, detail="Torque wrench not found")
            await db.user_prefs.update_one({"user_id": user["_id"]}, {"$set": {"torque_wrench": {"id": w["id"]}}}, upsert=True)
            return {"wrench_id": w["id"], "wrench_type_at_save": doc.get("type"), "wrench_calibrated_on_at_save": doc.get("last_calibrated_on"), "wrench_label_at_save": doc.get("label")}
        snap = {"other": True, "type": w.get("type") or "other", "last_calibrated_on": (w.get("last_calibrated_on") or None)}
        await db.user_prefs.update_one({"user_id": user["_id"]}, {"$set": {"torque_wrench": snap}}, upsert=True)
        return {"wrench_id": None, "wrench_type_at_save": snap["type"], "wrench_calibrated_on_at_save": snap["last_calibrated_on"], "wrench_label_at_save": "Other wrench"}

    @r.post("/procedures/{pid}/screw-torque")
    async def save_section(pid: str, body: SectionIn, current_user: dict = Depends(get_current_user)):
        if body.context not in CONTEXTS[:4]:
            raise HTTPException(status_code=400, detail="Unknown context")
        proc = await load(pid, current_user)
        edit_guard(proc, current_user)
        if not torque_can_edit(proc, current_user, body.context):
            raise HTTPException(status_code=403, detail="Final prosthesis torque is recorded in Phase 4 Step 2, once Step 1 is approved"
                                if body.context == "phase4_final" and str(proc.get("status")) in BEFORE_FINAL_DELIVERY
                                else "Phase 3 is approved — only a supervisor or in-charge can change this torque")
        stage = STAGE[body.context]
        imps = {i["fdi"]: i for i in implants_of(proc)}
        visit_date = body.visit_date or date.today().isoformat()
        snap = None
        warns, cfg, todo = [], {}, []
        imm = (phase2_immediate_idxs(proc) if body.context == "phase2_temporary"
               else phase3_provisional_idxs(proc) if body.context == "phase3_second_stage" else None)
        for ii in body.implants:
            imp = imps.get(ii.fdi)
            if not imp or ii.retention not in MATRIX or (imm is not None and imp["idx"] not in imm):
                continue
            cfg[ii.fdi] = {"retention": ii.retention, "mua_angled": ii.mua_angled, "mua_changed": ii.mua_changed,
                           "healing_abutment_placed": ii.healing_abutment_placed,
                           "cement": ii.cement if ii.retention == "cement" else None}
            if body.context == "phase3_second_stage" and ii.healing_abutment_placed:
                continue  # BR-19 — healing abutment placed: no torque fields
            allowed = {k for _, k in MATRIX[ii.retention]}
            for j in ii.joints:
                if j.kind not in allowed:
                    continue
                if j.method == "torque_wrench" and j.applied_ncm is None and not j.carried_forward:
                    continue  # blank — reported as W4 at completion, never blocks
                todo.append((imp, ii, j))
        for dry in (True, False):  # validate every joint first so a 422 never leaves a partial save (or changes the default wrench)
            if not dry:
                snap = await wrench_snapshot(current_user, body.wrench)
            for imp, ii, j in todo:
                _, w = await save_joint(proc, current_user, body.context, imp, j, stage, visit_date, snap, body.delayed_temporary_id,
                                        angled=ii.mua_angled if j.kind == "multi_unit_abutment" else None, bar_on_mua=ii.retention == "bar_on_mua", dry=dry)
                warns += w
        key = body.context + (f":{body.delayed_temporary_id}" if body.delayed_temporary_id else "")
        await db.procedures.update_one({"_id": proc["_id"]}, {"$set": {f"screw_torque_cfg.{key}": cfg}})
        # §5.2 CementRecord — one per cement-retained implant per seating; a new row only when the cement changes.
        for fdi, c in cfg.items():
            cem = c.get("cement") or {}
            if c.get("retention") != "cement" or not cem.get("type"):
                continue
            q = {"procedure_id": pid, "fdi": fdi, "context": body.context, "delayed_temporary_id": body.delayed_temporary_id, "voided": {"$ne": True}}
            last = await db.cement_records.find_one(q, sort=[("recorded_at", -1)])
            if last and last.get("cement_type") == cem.get("type") and (last.get("product_name") or None) == (cem.get("product") or cem.get("product_name") or None):
                continue
            await db.cement_records.insert_one({**{k: v for k, v in q.items() if k != "voided"}, "prosthesis_stage": stage,
                                                "cement_type": cem.get("type"), "cement_other_name": cem.get("other") or None,
                                                "product_name": cem.get("product") or cem.get("product_name") or None, "visit_date": visit_date,
                                                "recorded_by": current_user["_id"], "recorded_by_name": current_user.get("name"), "recorded_at": now_utc()})
        await release_notice(proc, body.context, current_user)
        await refresh_summary(pid)
        return {"saved": True, "warnings": warns, **(await section(pid, body.context, body.delayed_temporary_id, current_user))}

    @r.get("/procedures/{pid}/screw-torque/recommendation")
    async def joint_recommendation(pid: str, context: str, fdi: str, kind: str, mua_angled: Optional[bool] = None,
                                   current_user: dict = Depends(get_current_user)):
        """Manufacturer value for one joint — used when the retention is changed on screen."""
        if context not in STAGE or kind not in JOINT_LABEL:
            raise HTTPException(status_code=400, detail="Unknown context or joint")
        proc = await load(pid, current_user)
        imp = next((i for i in implants_of(proc) if i["fdi"] == fdi), None)
        if not imp:
            raise HTTPException(status_code=404, detail="Implant not found")
        return await recommendation(imp, kind, STAGE[context], mua_angled)

    @r.get("/procedures/{pid}/screw-torque/warnings")
    async def warnings(pid: str, context: Optional[str] = None, current_user: dict = Depends(get_current_user)):
        """Supervisor release list (§6.8) + W4 blanks for a context."""
        proc = await load(pid, current_user)
        q = {"context": context} if context else {}
        recs = await active_records(pid, **q)
        out = [{"fdi": x["fdi"], "context": x["context"], "joint": JOINT_LABEL.get(x["joint_kind"]), "applied_ncm": x.get("applied_ncm"),
                "deviation": x["deviation"], "exceeds_insertion_torque": x.get("exceeds_insertion_torque"), "method": x["method"],
                "reason": next((rr["label"] for rr in REASONS if rr["code"] == x.get("reason_code")), None), "note": x.get("reason_note"),
                "pending_final_torque": x.get("pending_final_torque") and not x.get("resolved_by_record_id")}
               for x in recs if x.get("reason_code") or x["deviation"] in ("below", "above")]
        blanks = []
        if context and context != "phase5_recall":
            sec = await section(pid, context, None, current_user)
            for c in sec["implants"]:
                if context == "phase3_second_stage" and c.get("healing_abutment_placed"):
                    continue
                for j in c["joints"]:
                    if not j["record"] and not j["carry_forward"]:
                        blanks.append({"fdi": c["fdi"], "joint": j["label"], "message": f"Torque not recorded for FDI {c['fdi']} – {j['label']}"})
        return {"warnings": out, "not_recorded": blanks}

    # ───────────────────────── history (T6) ─────────────────────────
    @r.get("/procedures/{pid}/screw-torque/history")
    async def history(pid: str, current_user: dict = Depends(get_current_user)):
        proc = await load(pid, current_user)
        recs = [pub(d) async for d in db.torque_records.find({"procedure_id": pid, "voided": {"$ne": True}}).sort("recorded_at", 1)]
        evs = [pub(d) async for d in db.screw_events.find({"procedure_id": pid}).sort("recorded_at", 1)]
        cems = [pub(d) async for d in db.cement_records.find({"procedure_id": pid, "voided": {"$ne": True}}).sort("recorded_at", 1)]
        by = {}
        for i in implants_of(proc):
            by[i["fdi"]] = {"fdi": i["fdi"], "system": " ".join(x for x in (i.get("brand"), i.get("system")) if x), "records": [], "events": [], "cements": []}
        for cm in cems:
            by.setdefault(cm["fdi"], {"fdi": cm["fdi"], "system": "", "records": [], "events": [], "cements": []})["cements"].append(cm)
        for x in recs:
            by.setdefault(x["fdi"], {"fdi": x["fdi"], "system": x.get("system"), "records": [], "events": [], "cements": []})["records"].append(x)
        for e in evs:
            by.setdefault(e["fdi"], {"fdi": e["fdi"], "system": "", "records": [], "events": [], "cements": []})["events"].append(e)
        return {"implants": list(by.values()), "loading": await loading_info(proc)}

    # ───────────────────────── case summary PDF ─────────────────────────
    async def report(proc: Dict[str, Any]) -> Dict[str, Any]:
        """Every screw torque record of the case, ready to print. One source for both case summary PDFs."""
        return await torque_report(db, proc, await loading_info(proc))

    r.report = report  # type: ignore[attr-defined]

    @r.get("/procedures/{pid}/screw-torque/report")
    async def report_view(pid: str, current_user: dict = Depends(get_current_user)):
        return await report(await load(pid, current_user))

    # ───────────────────────── delayed temporary (T8) ─────────────────────────
    def pub_dt(d):
        d = pub(dict(d))
        for k in ("approved_at", "submitted_at", "returned_at", "created_at", "updated_at"):
            if isinstance(d.get(k), datetime):
                d[k] = d[k].isoformat()
        return d

    def dt_implants(proc):
        """Delayed temporary only for implants NOT immediately loaded in Phase 2."""
        imm = phase2_immediate_idxs(proc) or set()
        return [i for i in implants_of(proc) if i["idx"] not in imm]

    def torque_can_edit(proc, user, context):
        """Phase 2 provisional and Phase 3 second-stage torque: after Phase 3 approval only supervisor / in-charge may edit."""
        if not photo_svc.can_edit(proc, user):
            return False
        if context == "phase4_final" and str(proc.get("status")) in BEFORE_FINAL_DELIVERY:
            return False
        return not (context in ("phase2_temporary", "phase3_second_stage") and phase3_approved(proc) and user.get("role") not in FACULTY)

    def phase3_approved(proc):
        return bool(proc.get("phase3_approved") or proc.get("status") in ("phase3_approved", "phase4_approved", "completed", "stage2_surgical_approved",
                                                                    "pending_stage2_prosthetic", "stage2_prosthetic_step1_approved", "pending_final_delivery")
                    or (proc.get("phase3_done_date") and str(proc.get("current_stage") or "").startswith("phase4")))

    @r.get("/procedures/{pid}/delayed-temporaries")
    async def list_dt(pid: str, current_user: dict = Depends(get_current_user)):
        proc = await load(pid, current_user)
        items = [pub_dt(d) async for d in db.delayed_temporaries.find({"procedure_id": pid, "deleted": {"$ne": True}}).sort("created_at", 1)]
        return {"items": items, "options": temporary_options, "implants": dt_implants(proc), "loading": await loading_info(proc),
                "procedure_type": proc.get("implant_procedure_type") or "", "num_implants": str(proc.get("num_implants") or ""),
                "teeth_count": len(proc.get("teeth_present") or []) if isinstance(proc.get("teeth_present"), list) else 0,
                "open": not proc.get("phase4_step2_done_date"), "phase3_approved": phase3_approved(proc),
                "can_edit": photo_svc.can_edit(proc, current_user), "can_approve": current_user.get("role") in FACULTY,
                "clinic": await is_clinic(proc, current_user)}

    class DtBody(BaseModel):
        temporary_type: str = Field(..., max_length=200)
        implant_fdis: List[str]
        delivered_on: str = Field(..., max_length=10)
        note: Optional[str] = Field(None, max_length=300)
        correction_reason: Optional[str] = Field(None, max_length=300)

    @r.post("/procedures/{pid}/delayed-temporaries")
    async def add_dt(pid: str, body: DtBody, current_user: dict = Depends(get_current_user)):
        proc = await load(pid, current_user)
        edit_guard(proc, current_user)
        if proc.get("phase4_step2_done_date"):
            raise HTTPException(status_code=409, detail="The final prosthesis has been delivered — delayed temporaries are closed")
        if not body.temporary_type.strip() or body.temporary_type.strip() in ("Other", "Other:"):  # same procedure-driven list as Phase 2/3 (picker)
            raise HTTPException(status_code=422, detail="Choose a temporary prosthesis from the list")
        fdis = [f for f in body.implant_fdis if f in {i["fdi"] for i in dt_implants(proc)}]
        if not fdis or not _d(body.delivered_on):
            raise HTTPException(status_code=422, detail="Choose at least one implant and a delivery date")
        addendum = phase3_approved(proc)
        role = current_user.get("role")
        clinic = await is_clinic(proc, current_user)
        status = ("approved" if (clinic or role in ("implant_incharge", "administrator")) else "submitted") if addendum else "draft"
        doc = {"procedure_id": pid, "temporary_type": body.temporary_type, "implant_fdis": fdis, "delivered_on": body.delivered_on, "note": body.note,
               "status": status, "added_after_phase3_approval": addendum, "recorded_by": current_user["_id"], "recorded_by_name": current_user.get("name"),
               "created_at": now_utc(), "approved_by_name": current_user.get("name") if status == "approved" else None,
               "approved_at": now_utc() if status == "approved" else None}
        res = await db.delayed_temporaries.insert_one(doc)
        await log_access(action="delayed_temporary.created", resource_type="delayed_temporary", resource_id=str(res.inserted_id), user=current_user,
                         extra={"procedure_id": pid, "fdis": fdis, "delivered_on": body.delivered_on, "loading_source": "delayed_temporary"})
        if status == "submitted":
            await photo_svc.notify([proc.get("supervisor_id")], pid, f"Delayed temporary prosthesis ({body.temporary_type}) at FDI {', '.join(fdis)} for {proc.get('patient_name', 'a case')} was added after Phase 3 approval and needs your approval.", "torque_addendum_submitted", exclude=current_user["_id"])
        await refresh_summary(pid)
        return pub_dt({**doc, "_id": res.inserted_id})

    @r.put("/procedures/{pid}/delayed-temporaries/{did}")
    async def edit_dt(pid: str, did: str, body: DtBody, current_user: dict = Depends(get_current_user)):
        proc = await load(pid, current_user)
        edit_guard(proc, current_user)
        d = await db.delayed_temporaries.find_one({"_id": oid(did), "procedure_id": pid, "deleted": {"$ne": True}})
        if not d:
            raise HTTPException(status_code=404, detail="Not found")
        if proc.get("phase4_step2_done_date"):
            raise HTTPException(status_code=409, detail="The final prosthesis has been delivered — delayed temporaries are closed")
        if not body.temporary_type.strip() or body.temporary_type.strip() in ("Other", "Other:"):  # same procedure-driven list as Phase 2/3 (picker)
            raise HTTPException(status_code=422, detail="Choose a temporary prosthesis from the list")
        body.implant_fdis = [f for f in body.implant_fdis if f in {i["fdi"] for i in dt_implants(proc)}]
        if not body.implant_fdis or not _d(body.delivered_on):
            raise HTTPException(status_code=422, detail="Choose at least one implant and a delivery date")
        if d["status"] == "approved" and not (body.correction_reason or "").strip():
            raise HTTPException(status_code=422, detail="Give a reason to correct an approved entry")
        upd = {"temporary_type": body.temporary_type, "implant_fdis": body.implant_fdis, "delivered_on": body.delivered_on, "note": body.note, "updated_at": now_utc()}
        if d["status"] == "returned":
            upd["status"] = "submitted"
        await db.delayed_temporaries.update_one({"_id": d["_id"]}, {"$set": upd})
        await log_access(action="delayed_temporary.corrected", resource_type="delayed_temporary", resource_id=did, user=current_user,
                         extra={"old_delivered_on": d.get("delivered_on"), "new_delivered_on": body.delivered_on, "reason": body.correction_reason})
        await refresh_summary(pid)
        return pub_dt(await db.delayed_temporaries.find_one({"_id": d["_id"]}))

    @r.delete("/procedures/{pid}/delayed-temporaries/{did}")
    async def delete_dt(pid: str, did: str, current_user: dict = Depends(get_current_user)):
        proc = await load(pid, current_user)
        edit_guard(proc, current_user)
        d = await db.delayed_temporaries.find_one({"_id": oid(did), "procedure_id": pid, "deleted": {"$ne": True}})
        if not d:
            raise HTTPException(status_code=404, detail="Not found")
        if proc.get("phase4_step2_done_date"):
            raise HTTPException(status_code=409, detail="The final prosthesis has been delivered — delayed temporaries are closed")
        await db.delayed_temporaries.update_one({"_id": d["_id"]}, {"$set": {"deleted": True, "deleted_at": now_utc()}})
        await db.torque_records.update_many({"procedure_id": pid, "delayed_temporary_id": did}, {"$set": {"voided": True}})
        await db.cement_records.update_many({"procedure_id": pid, "delayed_temporary_id": did}, {"$set": {"voided": True}})
        await db.torque_records.update_many({"procedure_id": pid, "carried_forward": True, "carried_from_delayed_temporary_id": did, "voided": {"$ne": True}},
                                            {"$set": {"voided": True}})
        await log_access(action="delayed_temporary.deleted", resource_type="delayed_temporary", resource_id=did, user=current_user, extra={"procedure_id": pid})
        await refresh_summary(pid)
        return {"deleted": True}

    class ReviewBody(BaseModel):
        action: str
        note: Optional[str] = Field(None, max_length=300)

    @r.post("/procedures/{pid}/delayed-temporaries/{did}/review")
    async def review_dt(pid: str, did: str, body: ReviewBody, current_user: dict = Depends(get_current_user)):
        proc = await load(pid, current_user)
        if current_user.get("role") not in FACULTY:
            raise HTTPException(status_code=403, detail="Only faculty can approve or return")
        d = await db.delayed_temporaries.find_one({"_id": oid(did), "procedure_id": pid})
        if not d or d["status"] != "submitted":
            raise HTTPException(status_code=409, detail="Not awaiting approval")
        if body.action == "approve":
            upd = {"status": "approved", "approved_at": now_utc(), "approved_by_name": current_user.get("name")}
        elif body.action == "return" and (body.note or "").strip():
            upd = {"status": "returned", "returned_at": now_utc(), "return_note": body.note.strip(), "returned_by_name": current_user.get("name")}
        else:
            raise HTTPException(status_code=422, detail="Approve, or return with a note")
        await db.delayed_temporaries.update_one({"_id": d["_id"]}, {"$set": upd})
        await log_access(action=f"delayed_temporary.{upd['status']}", resource_type="delayed_temporary", resource_id=did, user=current_user, extra={"note": body.note})
        await photo_svc.notify([d.get("recorded_by"), proc.get("student_id")], pid,
                               f"Delayed temporary prosthesis entry was {upd['status']} by {current_user.get('name')}" + (f": {body.note}" if body.action == "return" else "."),
                               "torque_addendum_" + upd["status"], exclude=current_user["_id"])
        return pub_dt(await db.delayed_temporaries.find_one({"_id": d["_id"]}))

    # ───────────────────────── Phase 5 screw log (T4) ─────────────────────────
    class EventIn(BaseModel):
        fdi: str
        joint_kind: str
        finding: str
        applied_ncm: Optional[int] = None
        method: str = "torque_wrench"
        new_screw: Optional[bool] = None
        reason_code: Optional[str] = None
        reason_note: Optional[str] = Field(None, max_length=300)
        note: Optional[str] = Field(None, max_length=300)

    class EventsBody(BaseModel):
        visit_id: str
        visit_date: Optional[str] = None
        wrench: Optional[Dict[str, Any]] = None
        events: List[EventIn] = []

    @r.get("/procedures/{pid}/screw-events")
    async def get_events(pid: str, visit_id: str, current_user: dict = Depends(get_current_user)):
        proc = await load(pid, current_user)
        sec = await section(pid, "phase4_final", None, current_user)
        evs = [pub(e) async for e in db.screw_events.find({"procedure_id": pid, "visit_id": visit_id, "superseded_by": None})]
        for c in sec["implants"]:
            for j in c["joints"]:
                j["event"] = next((e for e in evs if e["fdi"] == c["fdi"] and e["joint_kind"] == j["kind"]), None)
                j["new_screw_offered"] = j["kind"] in NEW_SCREW_KINDS
        return {"implants": sec["implants"], "findings": FINDINGS, "loading": sec["loading"], "can_edit": photo_svc.can_edit(proc, current_user),
                "wrench_default": sec["wrench_default"]}

    @r.post("/procedures/{pid}/screw-events")
    async def save_events(pid: str, body: EventsBody, current_user: dict = Depends(get_current_user)):
        proc = await load(pid, current_user)
        edit_guard(proc, current_user)
        imps = {i["fdi"]: i for i in implants_of(proc)}
        snap = await wrench_snapshot(current_user, body.wrench) if any(FINDING.get(e.finding, {}).get("tightened") for e in body.events) else await wrench_snapshot(current_user, None)
        visit_date = body.visit_date or date.today().isoformat()
        flags = []
        for e in body.events:
            f = FINDING.get(e.finding)
            imp = imps.get(e.fdi)
            if not f or not imp or e.joint_kind not in JOINT_LABEL:
                continue
            rid = None
            if f["tightened"] or (e.finding == "screw_fractured" and e.applied_ncm):
                if e.applied_ncm is None and e.method == "torque_wrench":
                    raise HTTPException(status_code=422, detail=f"FDI {e.fdi}: enter the tightening torque")  # BR-14
                rec, _ = await save_joint(proc, current_user, "phase5_recall", imp,
                                          JointIn(kind=e.joint_kind, method=e.method, applied_ncm=e.applied_ncm, reason_code=e.reason_code,
                                                  reason_note=e.reason_note, new_screw=True if e.finding == "loose_screw_replaced" else e.new_screw),
                                          "final", visit_date, snap, visit_id=body.visit_id)
                rid = str(rec["_id"])
            prev = await db.screw_events.find_one({"procedure_id": pid, "visit_id": body.visit_id, "fdi": e.fdi, "joint_kind": e.joint_kind, "superseded_by": None})
            doc = {"procedure_id": pid, "visit_id": body.visit_id, "visit_date": visit_date, "fdi": e.fdi, "joint_kind": e.joint_kind,
                   "joint_label": JOINT_LABEL[e.joint_kind], "finding": e.finding, "finding_label": f["label"], "torque_record_id": rid,
                   "applied_ncm": e.applied_ncm if rid else None, "new_screw": True if e.finding == "loose_screw_replaced" else e.new_screw,
                   "complication": f["complication"], "note": e.note, "superseded_by": None,
                   "recorded_by": current_user["_id"], "recorded_by_name": current_user.get("name"), "recorded_at": now_utc()}
            res = await db.screw_events.insert_one(doc)
            if prev:
                await db.screw_events.update_one({"_id": prev["_id"]}, {"$set": {"superseded_by": str(res.inserted_id)}})
            await log_access(action="screw_event.saved", resource_type="screw_event", resource_id=str(res.inserted_id), user=current_user,
                             extra={"procedure_id": pid, "fdi": e.fdi, "finding": e.finding})
            await db.procedures.update_one({"_id": proc["_id"]}, {"$pull": {"screw_complications": {"visit_id": body.visit_id, "fdi": e.fdi, "joint": JOINT_LABEL[e.joint_kind]}}})
            if f["complication"]:
                # link into the case's complications log (Phase 5) — one entry per visit / implant / joint
                await db.procedures.update_one({"_id": proc["_id"]}, {"$push": {"screw_complications": {
                    "event_id": str(res.inserted_id), "fdi": e.fdi, "visit_id": body.visit_id, "date": visit_date, "type": f["label"],
                    "joint": JOINT_LABEL[e.joint_kind], "note": e.note}}})
            if e.finding.startswith("loose") or e.finding == "abutment_loose_retightened":
                n = await db.screw_events.count_documents({"procedure_id": pid, "fdi": e.fdi, "superseded_by": None,
                                                           "finding": {"$in": ["loose_retightened", "loose_screw_replaced", "abutment_loose_retightened"]}})
                if n >= 2:  # W6 + N2
                    msg = f"Repeated screw loosening at FDI {e.fdi} for {proc.get('patient_name', 'a case')} — review fit, occlusion and screw."
                    flags.append({"fdi": e.fdi, "message": msg})
                    await photo_svc.notify([proc.get("supervisor_id"), proc.get("student_id")], pid, msg, "screw_loosening_repeated")
        await refresh_summary(pid)
        return {"saved": True, "flags": flags, **(await get_events(pid, body.visit_id, current_user))}

    # ───────────────────────── admin report (§6.8) ─────────────────────────
    @r.get("/screw-torque/missing-report")
    async def missing_report(current_user: dict = Depends(get_current_user)):
        if current_user.get("role") not in ("super_admin", "administrator", "implant_incharge"):
            raise HTTPException(status_code=403, detail="Admins only")
        rows = {}
        async for x in db.torque_records.find({"recommendation_source": "none", "voided": {"$ne": True}}, {"brand": 1, "system": 1, "joint_kind": 1, "procedure_id": 1}):
            k = (x.get("brand") or "?", x.get("system") or "?", x["joint_kind"])
            rows.setdefault(k, set()).add(x["procedure_id"])
        return {"rows": [{"brand": b, "system": s, "component": JOINT_LABEL.get(j, j), "cases": len(v)} for (b, s, j), v in sorted(rows.items())]}

    # ───────────────────────── library torque import (§6.2.7 / D11) ─────────────────────────
    class LibRow(BaseModel):
        brand: str = Field(..., min_length=1, max_length=80)
        system: str = Field(..., min_length=1, max_length=120)
        component_type: str = Field(..., min_length=1, max_length=60)
        subtype: Optional[str] = Field(None, max_length=120)
        min_ncm: float = Field(..., gt=0, le=100)
        max_ncm: Optional[float] = Field(None, gt=0, le=100)
        ifu_version: Optional[str] = Field(None, max_length=60)

    class LibImport(BaseModel):
        rows: List[LibRow] = Field(..., min_length=1, max_length=2000)
        dry_run: bool = False

    @r.get("/screw-torque/library-types")
    async def library_types(current_user: dict = Depends(get_current_user)):
        """Component types that carry a screw joint, for the import template."""
        types = sorted({t for v in list(LIB_TYPES.values()) + list(TEMP_LIB_TYPES.values()) for t in v})
        return {"component_types": types}

    @r.post("/screw-torque/library-import")
    async def library_import(body: LibImport, current_user: dict = Depends(get_current_user)):
        """Load manufacturer recommended torque into the implant library (e.g. DIO) without a code change.
        Saved torque records are never changed (BR-07 / BR-25 / AC-34)."""
        if current_user.get("role") != "super_admin":
            raise HTTPException(status_code=403, detail="Only the Implanr admin can import torque values")
        norm = lambda s: "".join(ch for ch in str(s or "").lower() if ch.isalnum())
        cats = [c async for c in db.implant_catalog.find({}, {"_id": 1, "brand": 1, "name": 1, "components": 1})]
        results, touched = [], {}
        for i, row in enumerate(body.rows):
            if row.max_ncm is not None and row.max_ncm < row.min_ncm:
                results.append({"row": i + 1, "status": "error", "message": "Max is below min"})
                continue
            cat = next((c for c in cats if norm(c.get("brand")) == norm(row.brand) and norm(c.get("name")) == norm(row.system)), None)
            if not cat:
                results.append({"row": i + 1, "status": "unmatched", "message": f"No library system '{row.brand} {row.system}'"})
                continue
            comps = touched.setdefault(cat["_id"], [dict(x) for x in (cat.get("components") or [])])
            hits = [x for x in comps if norm(x.get("type")) == norm(row.component_type)
                    and (not row.subtype or norm(row.subtype) in norm(x.get("subtype")))]
            if not hits:
                results.append({"row": i + 1, "status": "unmatched", "message": f"No '{row.component_type}{' / ' + row.subtype if row.subtype else ''}' component in {row.brand} {row.system}"})
                continue
            for x in hits:
                x["recommended_torque_min_ncm"] = row.min_ncm
                x["recommended_torque_max_ncm"] = row.max_ncm if row.max_ncm is not None else row.min_ncm
                x["torque_ifu_version"] = row.ifu_version or None
            results.append({"row": i + 1, "status": "ok", "message": f"{len(hits)} component{'s' if len(hits) != 1 else ''} updated"})
        if not body.dry_run:
            for cid, comps in touched.items():
                await db.implant_catalog.update_one({"_id": cid}, {"$set": {"components": comps, "updated_at": now_utc().isoformat(),
                                                                            "updated_by": current_user.get("name") or current_user.get("email")}})
            await log_access(action="torque_library.import", resource_type="implant_catalog", resource_id="bulk", user=current_user,
                             extra={"rows": len(body.rows), "ok": sum(1 for x in results if x["status"] == "ok")})
        return {"dry_run": body.dry_run, "results": results, "ok": sum(1 for x in results if x["status"] == "ok"),
                "failed": sum(1 for x in results if x["status"] != "ok")}

    return r


async def research_values(db, proc: Dict[str, Any]) -> Dict[str, Any]:
    """§6.7 linked variables (implant level, keyed by FDI). Carried-forward rows give no value (BR-13)."""
    pid = str(proc["_id"])
    out: Dict[str, Dict[str, Any]] = {}
    prefix = {"phase2_temporary": "phase2.provisional", "phase3_second_stage": "phase3.second_stage",
              "phase3_delayed_temporary": "phase3.delayed_temporary", "phase4_final": "phase4.delivery"}
    async for x in db.torque_records.find({"procedure_id": pid, "superseded_by": None, "voided": {"$ne": True}, "carried_forward": {"$ne": True}}):
        p = prefix.get(x["context"])
        if not p:
            continue
        v = out.setdefault(x["fdi"], {})
        lvl = x.get("joint_level") or "implant_level"
        v[f"{p}.{lvl}_torque_ncm"] = x.get("applied_ncm")
        if x["context"] == "phase4_final":
            v["phase4.delivery.torque_deviation"] = x["deviation"]
            v["phase4.delivery.retorqued_10min"] = x.get("retorqued_10min")
            if x.get("new_screw") is not None:
                v["phase4.delivery.new_screw_used"] = x.get("new_screw")
            v["phase4.delivery.wrench_type"] = x.get("wrench_type_at_save")
    cfg = (proc.get("screw_torque_cfg") or {}).get("phase4_final") or {}
    for fdi, c in cfg.items():
        if (c.get("cement") or {}).get("type"):
            out.setdefault(fdi, {})["phase4.delivery.cement_type"] = c["cement"]["type"]
    loosen = {}
    async for e in db.screw_events.find({"procedure_id": pid, "superseded_by": None}).sort("visit_date", 1):
        v = out.setdefault(e["fdi"], {})
        v["phase5.recall.screw_finding"] = e["finding_label"]
        if e["finding"] in ("loose_retightened", "loose_screw_replaced", "abutment_loose_retightened"):
            loosen.setdefault(e["fdi"], []).append(e.get("visit_date"))
    final = _d(proc.get("phase4_step2_done_date"))
    for fdi, ds in loosen.items():
        out[fdi]["phase5.screw_loosening_count"] = len(ds)
        first = _d(ds[0])
        if final and first:
            out[fdi]["phase5.days_to_first_screw_loosening"] = (first - final).days
    async for d in db.delayed_temporaries.find({"procedure_id": pid, "deleted": {"$ne": True}}).sort("delivered_on", 1):
        for fdi in d.get("implant_fdis") or []:
            v = out.setdefault(fdi, {})
            v.setdefault("phase3.delayed_temporary.type", d["temporary_type"])
            v.setdefault("phase3.delayed_temporary.delivered_on", d["delivered_on"])
    return out


LOADED_WITH_LABEL = {"temporary_immediate": "Temporary prosthesis (immediate)", "temporary_delayed": "Temporary prosthesis (delayed)",
                     "final": "Final prosthesis"}

COMPARE_COLS = [("phase2", ["phase2_temporary"]), ("phase3", ["phase3_second_stage", "phase3_delayed_temporary"]), ("phase4", ["phase4_final"])]


def _ptype(v, other):
    return (other or "Other") if v == "Other" else (v or None)


async def comparison(db, proc: Dict[str, Any]) -> Dict[str, Any]:
    """Phase 2 / 3 / 4 torque side by side per implant + joint (latest active record per phase)."""
    pid = str(proc["_id"])
    recs = [x async for x in db.torque_records.find({"procedure_id": pid, "superseded_by": None, "voided": {"$ne": True},
                                                       "context": {"$in": [c for _, cs in COMPARE_COLS for c in cs]}}).sort("recorded_at", 1)]
    rows: Dict[tuple, Dict[str, Any]] = {}
    for x in recs:
        row = rows.setdefault((x["fdi"], x["joint_kind"]), {"fdi": x["fdi"], "kind": x["joint_kind"], "label": JOINT_LABEL.get(x["joint_kind"], x["joint_kind"]),
                                                          "system": " ".join(v for v in (x.get("brand"), x.get("system")) if v)})
        for col, ctxs in COMPARE_COLS:
            if x["context"] in ctxs:
                cur = row.get(col)
                # Phase 3: second-stage beats a delayed temporary; otherwise the latest record wins.
                if cur and cur["context"] == "phase3_second_stage" and x["context"] != "phase3_second_stage":
                    continue
                row[col] = {"context": x["context"], "applied_ncm": x.get("applied_ncm"), "method": x.get("method"), "visit_date": x.get("visit_date"),
                            "deviation": x.get("deviation"), "recommendation_text": x.get("recommendation_text"), "carried_forward": bool(x.get("carried_forward"))}
    out = []
    for row in sorted(rows.values(), key=lambda r: (r["fdi"][:1], r["fdi"], r["label"])):
        prev = None
        for col, _ in COMPARE_COLS:
            c = row.get(col)
            if not c:
                continue
            c["delta"] = (c["applied_ncm"] - prev) if (prev is not None and c["applied_ncm"] is not None) else None
            if c["applied_ncm"] is not None:
                prev = c["applied_ncm"]
        out.append(row)
    p2, p3, p4 = proc.get("phase2_data") or {}, proc.get("phase3_data") or {}, proc.get("phase4_step1_data") or {}
    return {"rows": out, "prosthesis": {
        "final": next(iter(_choices(p4, "ma_final_prosthesis_type", "fa_final_prosthetic_plan", "zp_final_prosthetic_plan", "final_prosthetic_plan", "sc_final_retention_type")
                           + _choices(proc, "ma_prosthesis_type", "fa_prosthetic_plan", "zp_prosthetic_plan", "prosthetic_plan", "sc_retention_type")), None),
        "provisional_phase2": _ptype(p2.get("prosthesis_type"), p2.get("prosthesis_type_other")),
        "provisional_phase3": _ptype(p3.get("provisional_prosthesis_type"), p3.get("provisional_prosthesis_type_other"))}}


# ───────────────────────── case summary PDF data ─────────────────────────
METHOD_LABEL = {"hand_tightened": "Hand-tightened", "not_recorded": "Not recorded"}
DEV_LABEL = {"none": "As recommended", "below": "Below recommended", "above": "Above recommended"}
DT_STATUS = {"draft": "Draft", "submitted": "Awaiting approval", "approved": "Approved", "returned": "Returned"}
REASON_LABEL = {x["code"]: x["label"] for x in REASONS}
SITE_ORDER = {k: n for n, k in enumerate(JOINT_LABEL)}


def _num(v) -> str:
    return f"{v:g}" if isinstance(v, (int, float)) else str(v)


def _report_row(x: Dict[str, Any]) -> Dict[str, Any]:
    lo, hi = x.get("recommended_min_ncm"), x.get("recommended_max_ncm")
    applied = x.get("applied_ncm")
    checks, notes = [], []
    if x.get("carried_forward"):
        notes.append("Carried forward, not re-tightened")
    if x.get("retorqued_10min"):
        checks.append("Re-tightened after 10 min")
    if x.get("new_screw") is not None:
        checks.append("New screw" if x["new_screw"] else "Screw re-used")
    if x.get("exceeds_insertion_torque"):
        notes.append(f"Above insertion torque ({_num(x.get('insertion_torque_ncm_at_save'))} Ncm)")
    if x.get("reason_code"):
        reason = REASON_LABEL.get(x["reason_code"], x["reason_code"])
        notes.append("Reason: " + (x.get("reason_note") or "Other" if x["reason_code"] == "other" else reason + (f" ({x['reason_note']})" if x.get("reason_note") else "")))
    if x.get("pending_final_torque"):
        notes.append("Brought to full torque later" if x.get("resolved_by_record_id") else "To be brought to full torque later")
    dev = x.get("deviation")
    return {"fdi": x["fdi"], "joint": JOINT_LABEL.get(x["joint_kind"], x["joint_kind"]), "kind": x["joint_kind"],
            "applied": f"{applied} Ncm" if applied is not None else METHOD_LABEL.get(x.get("method"), "Not recorded"),
            "recommended": (_num(lo) if hi in (None, lo) else f"{_num(lo)}-{_num(hi)}") + " Ncm" if lo is not None else "Not on file",
            "result": DEV_LABEL.get(dev, "") if applied is not None else "", "flag": dev in ("below", "above") or bool(x.get("exceeds_insertion_torque")),
            "checks": checks, "notes": notes, "visit_date": x.get("visit_date"), "recorded_by": x.get("recorded_by_name")}


def _wrench_text(x: Dict[str, Any]) -> Optional[str]:
    kind = next((w["label"] for w in WRENCH_TYPES if w["key"] == x.get("wrench_type_at_save")), None)
    if not (x.get("wrench_label_at_save") or kind):
        return None
    cal = x.get("wrench_calibrated_on_at_save")
    return ", ".join(v for v in (x.get("wrench_label_at_save"), kind, f"last calibrated {cal}" if cal else "calibration date not recorded") if v)


def _uniq(items) -> List[str]:
    return list(dict.fromkeys(v for v in items if v))


async def torque_report(db, proc: Dict[str, Any], loading: Dict[str, Dict[str, Any]]) -> Dict[str, Any]:
    pid = str(proc["_id"])
    order = lambda x: (x["fdi"][:1], x["fdi"], SITE_ORDER.get(x["joint_kind"], 99))
    recs = [x async for x in db.torque_records.find({"procedure_id": pid, "superseded_by": None, "voided": {"$ne": True}}).sort("recorded_at", 1)]
    cements = [x async for x in db.cement_records.find({"procedure_id": pid, "voided": {"$ne": True}}).sort("recorded_at", 1)]
    prosthesis = (await comparison(db, proc))["prosthesis"]

    def build(key: str, title: str, context: str, name: Optional[str], details: List[str], dtid: Optional[str] = None):
        mine = sorted((x for x in recs if x["context"] == context and (x.get("delayed_temporary_id") or None) == dtid), key=order)
        cfg = (proc.get("screw_torque_cfg") or {}).get(context + (f":{dtid}" if dtid else "")) or {}
        last = {c["fdi"]: c for c in cements if c["context"] == context and (c.get("delayed_temporary_id") or None) == dtid
                and (cfg.get(c["fdi"]) or {}).get("retention", "cement") == "cement"}
        lines = []
        for fdi, c in sorted(last.items()):
            kind = (c.get("cement_other_name") or "Other") if c.get("cement_type") == "Other" else c.get("cement_type")
            lines.append(f"{fdi}: {kind}" + (f" ({c['product_name']})" if c.get("product_name") else ""))
        if not mine and not lines and not dtid:
            return None
        return {"key": key, "title": title, "prosthesis": name, "details": details, "rows": [_report_row(x) for x in mine],
                "wrenches": _uniq(_wrench_text(x) for x in mine if x.get("method") == "torque_wrench" and not x.get("carried_forward")), "cement": lines,
                "recorded": _uniq(" on ".join(v for v in (x.get("recorded_by_name"), x.get("visit_date")) if v) for x in mine)}

    sections = [build("phase2", "Phase 2 - Provisional Prosthesis", "phase2_temporary", prosthesis.get("provisional_phase2"), []),
                build("phase3", "Phase 3 - Provisional Prosthesis Re-check", "phase3_second_stage",
                      prosthesis.get("provisional_phase3") or prosthesis.get("provisional_phase2"), [])]
    n = 0
    async for d in db.delayed_temporaries.find({"procedure_id": pid, "deleted": {"$ne": True}}).sort("delivered_on", 1):
        n += 1
        info = [f"Delivered {d.get('delivered_on')}", "Sites " + ", ".join(d.get("implant_fdis") or []), DT_STATUS.get(d.get("status"), d.get("status") or "")]
        if d.get("approved_by_name"):
            info.append(f"by {d['approved_by_name']}")
        sections.append(build(f"phase3_delayed_{n}", "Phase 3 - Delayed Provisional Prosthesis", "phase3_delayed_temporary", d.get("temporary_type"), info, str(d["_id"])))
    sections.append(build("phase4", "Phase 4 Step 2 - Final Prosthesis", "phase4_final", prosthesis.get("final"), []))

    by_id = {str(x["_id"]): x for x in recs}
    events = []
    async for e in db.screw_events.find({"procedure_id": pid, "superseded_by": None}).sort([("visit_date", 1), ("fdi", 1)]):
        x = by_id.get(str(e.get("torque_record_id")))
        row = _report_row(x) if x else {}
        checks = row.get("checks") or (["New screw"] if e.get("new_screw") else [])
        events.append({"date": e.get("visit_date"), "fdi": e["fdi"], "joint": e.get("joint_label"), "finding": e.get("finding_label"),
                       "applied": row.get("applied") or (f"{e['applied_ncm']} Ncm" if e.get("applied_ncm") is not None else "-"),
                       "recommended": row.get("recommended") or "-", "flag": bool(row.get("flag") or e.get("complication")),
                       "notes": checks + (row.get("notes") or []) + ([e["note"]] if e.get("note") else []), "wrench": _wrench_text(x) if x else None,
                       "recorded_by": e.get("recorded_by_name")})
    load_rows = [{"fdi": k, **v} for k, v in loading.items() if v.get("loading_date") or v.get("final_loading_date")]
    out = [x for x in sections if x]
    return {"sections": out, "events": events, "loading": load_rows, "empty": not out and not events}
