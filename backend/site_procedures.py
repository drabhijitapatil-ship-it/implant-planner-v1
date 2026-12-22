"""Per-site implant procedures (Phase 1 site plan + Phase 2 per-site grafting).

Why this module exists
----------------------
Until now a case carried ONE `implant_procedure_type` for every implant in it.
A "Multiple Conventional Implants" case with 45 on a healed ridge and 46 placed
into a fresh extraction socket could not say so, and Phase 2 grafting was a
single case-level Yes/No that never named the site.

This module adds, without breaking older cases or older app builds:

Phase 1 — `site_plan`  (keyed by FDI tooth, one entry per marked tooth)
    { "45": {"site_type": "healed"},
      "46": {"site_type": "immediate", "tooth_condition": "Root stump / retained root",
             "socket_type": "Type I", "buccal_plate": "Intact, thick (≥1 mm)",
             "infection": "None", "roots": "Two roots"},
      "16": {"site_type": "healed", "sinus_lift": "indirect"} }        # Sinus Lift cases only

Phase 2 — `phase2_data.site_outcomes` (keyed by implant position)
    { "46": {"site_type_planned": "immediate", "site_type_done": "immediate",
             "extraction_atraumatic": "Yes", "buccal_plate_after_extraction": "Intact",
             "jumping_gap_mm": "2"} }

Phase 2 — `phase2_data.augmentation_by_site` (keyed by FDI tooth; may include a
    tooth that received no implant, e.g. socket preservation at a pontic site)
    { "46": {...AugStep2 schema..., "implant_site": true} }

Placement types follow the ITI classification (Gallucci et al. 2018):
    immediate = Type 1, early = Types 2/3, healed = Type 4 (conventional / late).

Everything here is pure (no DB access) so it can be unit-tested directly.
"""
from __future__ import annotations

from typing import Any, Dict, Iterable, List, Optional, Tuple

# ── Procedure-type names ──────────────────────────────────────────────────
MULTIPLE_IMPLANTS = "Multiple Implants"
LEGACY_MULTIPLE = "Multiple Conventional Implants"
MULTIPLE_IMPLANT_TYPES = {MULTIPLE_IMPLANTS, LEGACY_MULTIPLE}
SINGLE_CONVENTIONAL = "Single Conventional Implant"
IMMEDIATE_IMPLANT = "Immediate Implant"
PET = "Partial Extraction Therapy"
GBR = "Implant Placement with Guided Bone Regeneration"
SINUS_LIFT = "Sinus Lift"
# Retired from the "Type of Implant Procedure" picker (Dec 2026). Guided vs
# free-hand drilling is recorded by the separate `procedure_surgery_type`
# cascade. Old cases keep the value and are still read correctly.
LEGACY_GUIDED_SURGERY = "Guided Surgery"
RETIRED_PROCEDURE_TYPES = {LEGACY_GUIDED_SURGERY}


def normalize_procedure_type(t: Optional[str]) -> str:
    """Map legacy names onto the current ones. Unknown values pass through."""
    t = (t or "").strip()
    if t == LEGACY_MULTIPLE:
        return MULTIPLE_IMPLANTS
    return t


def is_multiple_implants(t: Optional[str]) -> bool:
    return (t or "").strip() in MULTIPLE_IMPLANT_TYPES


def procedure_type_aliases(t: Optional[str]) -> List[str]:
    """All stored spellings that mean the same procedure (for DB queries and
    implant-library `indicated_procedures` matching)."""
    n = normalize_procedure_type(t)
    if n == MULTIPLE_IMPLANTS:
        return [MULTIPLE_IMPLANTS, LEGACY_MULTIPLE]
    return [n] if n else []


# ── Site types ────────────────────────────────────────────────────────────
SITE_HEALED = "healed"
SITE_EARLY = "early"
SITE_IMMEDIATE = "immediate"
SITE_PET = "pet"
# Dec 2026: re-implantation at a site where an earlier implant failed.
SITE_FAILED = "failed_implant"
SITE_TYPES = [SITE_HEALED, SITE_EARLY, SITE_IMMEDIATE, SITE_PET, SITE_FAILED]
SITE_TYPE_LABELS = {
    SITE_HEALED: "Healed site (conventional)",
    SITE_EARLY: "Early placement (4–16 weeks after extraction)",
    SITE_IMMEDIATE: "Immediate implant (extract and place)",
    SITE_PET: "Partial Extraction Therapy (socket shield)",
    SITE_FAILED: "Previously failed implant site",
}
SITE_TYPE_SHORT = {
    SITE_HEALED: "Healed",
    SITE_EARLY: "Early placement",
    SITE_IMMEDIATE: "Immediate",
    SITE_PET: "PET",
    SITE_FAILED: "Previously Failed Implant",
}
# ITI placement-protocol code — useful for research exports.
SITE_TYPE_ITI = {SITE_IMMEDIATE: "Type 1", SITE_PET: "Type 1", SITE_EARLY: "Type 2/3", SITE_HEALED: "Type 4"}
# Sites where the tooth is still present at Phase 1 and is extracted at surgery.
EXTRACTION_SITE_TYPES = {SITE_IMMEDIATE, SITE_PET}

ALLOWED_SITE_TYPES: Dict[str, List[str]] = {
    SINGLE_CONVENTIONAL: [SITE_HEALED, SITE_EARLY, SITE_FAILED],
    MULTIPLE_IMPLANTS: [SITE_HEALED, SITE_EARLY, SITE_IMMEDIATE, SITE_PET, SITE_FAILED],
    IMMEDIATE_IMPLANT: [SITE_IMMEDIATE],
    PET: [SITE_PET],
    GBR: [SITE_HEALED, SITE_EARLY, SITE_IMMEDIATE, SITE_FAILED],
    SINUS_LIFT: [SITE_HEALED, SITE_EARLY, SITE_IMMEDIATE, SITE_FAILED],
    LEGACY_GUIDED_SURGERY: [SITE_HEALED, SITE_EARLY, SITE_IMMEDIATE, SITE_PET, SITE_FAILED],
}
SITE_PLAN_PROCEDURE_TYPES = set(ALLOWED_SITE_TYPES)


def allowed_site_types(proc_type: Optional[str]) -> List[str]:
    return ALLOWED_SITE_TYPES.get(normalize_procedure_type(proc_type), [])


def default_site_type(proc_type: Optional[str]) -> str:
    n = normalize_procedure_type(proc_type)
    if n == IMMEDIATE_IMPLANT:
        return SITE_IMMEDIATE
    if n == PET:
        return SITE_PET
    return SITE_HEALED


def uses_site_plan(proc_type: Optional[str]) -> bool:
    return normalize_procedure_type(proc_type) in SITE_PLAN_PROCEDURE_TYPES


# ── Sinus lift (per site, Sinus Lift cases only) ─────────────────────────
SINUS_NONE, SINUS_INDIRECT, SINUS_DIRECT = "none", "indirect", "direct"
SINUS_LIFT_VALUES = [SINUS_NONE, SINUS_INDIRECT, SINUS_DIRECT]
SINUS_LIFT_LABELS = {SINUS_NONE: "No sinus lift", SINUS_INDIRECT: "Indirect Sinus Lift", SINUS_DIRECT: "Direct Sinus Lift"}
SINUS_LIFT_VALID_TEETH = {"14", "15", "16", "17", "24", "25", "26", "27"}
_LEGACY_SINUS = {"Direct Sinus Lift": SINUS_DIRECT, "Indirect Sinus Lift": SINUS_INDIRECT}

# ── Extraction-socket findings (Phase 1, immediate / PET sites) ──────────
TOOTH_CONDITIONS = [
    "Root stump / retained root", "Fractured tooth", "Non-restorable caries",
    "Failed endodontic treatment", "Periodontally compromised", "Other",
]
SOCKET_TYPES = ["Type I", "Type II", "Type III"]  # Elian
BUCCAL_PLATE_OPTIONS = [
    "Intact, thick (≥1 mm)", "Intact, thin (<1 mm)", "Dehiscence", "Fenestration", "Absent",
]
INFECTION_OPTIONS = [
    "None", "Chronic periapical lesion", "Acute infection / abscess", "Periodontal infection",
]
ROOT_OPTIONS = ["Single root", "Two roots", "Three roots", "Root remnant only"]
SOCKET_REQUIRED_FIELDS = [
    ("tooth_condition", "Tooth condition"),
    ("socket_type", "Socket type (Elian)"),
    ("buccal_plate", "Buccal plate"),
    ("infection", "Infection"),
]

# ── Phase 2 extraction details ───────────────────────────────────────────
BUCCAL_PLATE_AFTER_OPTIONS = ["Intact", "Fractured / dehiscence", "Lost"]

ALL_FDI_TEETH = {str(q * 10 + t) for q in (1, 2, 3, 4) for t in range(1, 9)}


class SiteError(ValueError):
    """Validation problem the API should return as HTTP 400."""


def _txt(v: Any, maxlen: int = 300) -> str:
    s = "" if v is None else str(v)
    s = s.replace("<", "").replace(">", "").strip()
    return s[:maxlen]


def _enum(v: Any, allowed: Iterable[str], label: str, tooth: str) -> str:
    s = _txt(v, 80)
    if not s:
        return ""
    if s not in allowed:
        raise SiteError(f"{label} for tooth {tooth}: '{s}' is not a valid option.")
    return s


def _fdi_sort_key(t: str) -> Tuple[int, int]:
    try:
        n = int(t)
        return (n // 10, n % 10)
    except (TypeError, ValueError):
        return (99, 99)


def sorted_teeth(teeth: Iterable[str]) -> List[str]:
    return sorted({str(t) for t in teeth}, key=_fdi_sort_key)


# ══════════════════════════════════════════════════════════════════════════
# Phase 1
# ══════════════════════════════════════════════════════════════════════════
def derive_site_plan(proc: Dict[str, Any]) -> Dict[str, Dict[str, Any]]:
    """Site plan for a case that has none (older cases / older app builds)."""
    ptype = proc.get("implant_procedure_type")
    if not uses_site_plan(ptype):
        return {}
    st = default_site_type(ptype)
    legacy_sinus = _LEGACY_SINUS.get(proc.get("sinus_lift_type") or "")
    socket_types = proc.get("socket_types") or {}
    plan: Dict[str, Dict[str, Any]] = {}
    for t in sorted_teeth(proc.get("missing_teeth") or []):
        if t not in ALL_FDI_TEETH:
            continue
        entry: Dict[str, Any] = {"site_type": st}
        if normalize_procedure_type(ptype) == SINUS_LIFT:
            entry["sinus_lift"] = legacy_sinus or SINUS_NONE
        if st in EXTRACTION_SITE_TYPES and socket_types.get(t) in SOCKET_TYPES:
            entry["socket_type"] = socket_types[t]
        plan[t] = entry
    return plan


def clean_site_plan(raw: Any, proc_type: Optional[str], missing_teeth: Iterable[str]) -> Dict[str, Dict[str, Any]]:
    """Sanitise a client-sent site plan. Drops teeth no longer marked on the
    chart; rejects invalid option values. Does NOT require completeness."""
    if not isinstance(raw, dict):
        return {}
    ptype = normalize_procedure_type(proc_type)
    allowed = allowed_site_types(ptype)
    marked = {str(t) for t in (missing_teeth or [])}
    out: Dict[str, Dict[str, Any]] = {}
    for tooth, entry in raw.items():
        tooth = str(tooth)
        if tooth not in marked or tooth not in ALL_FDI_TEETH or not isinstance(entry, dict):
            continue
        st = _txt(entry.get("site_type"), 20)
        if st and st not in allowed:
            names = ", ".join(SITE_TYPE_SHORT[a] for a in allowed) or "none"
            raise SiteError(
                f"Tooth {tooth}: '{SITE_TYPE_SHORT.get(st, st)}' is not available for {ptype}. Allowed: {names}."
            )
        e: Dict[str, Any] = {"site_type": st}
        if st == SITE_EARLY:
            w = _txt(entry.get("weeks_since_extraction"), 6)
            if w:
                try:
                    wf = float(w)
                except ValueError:
                    raise SiteError(f"Tooth {tooth}: weeks since extraction must be a number.")
                if wf < 0 or wf > 104:
                    raise SiteError(f"Tooth {tooth}: weeks since extraction must be between 0 and 104.")
                e["weeks_since_extraction"] = w
        if st in EXTRACTION_SITE_TYPES:
            e["tooth_condition"] = _enum(entry.get("tooth_condition"), TOOTH_CONDITIONS, "Tooth condition", tooth)
            if e["tooth_condition"] == "Other":
                e["tooth_condition_other"] = _txt(entry.get("tooth_condition_other"), 150)
            e["socket_type"] = _enum(entry.get("socket_type"), SOCKET_TYPES, "Socket type", tooth)
            e["buccal_plate"] = _enum(entry.get("buccal_plate"), BUCCAL_PLATE_OPTIONS, "Buccal plate", tooth)
            e["infection"] = _enum(entry.get("infection"), INFECTION_OPTIONS, "Infection", tooth)
            e["roots"] = _enum(entry.get("roots"), ROOT_OPTIONS, "Roots", tooth)
        if ptype == SINUS_LIFT:
            sl = _txt(entry.get("sinus_lift"), 10) or SINUS_NONE
            if sl not in SINUS_LIFT_VALUES:
                raise SiteError(f"Tooth {tooth}: sinus lift must be none, indirect or direct.")
            if sl != SINUS_NONE and tooth not in SINUS_LIFT_VALID_TEETH:
                raise SiteError(f"Tooth {tooth}: a sinus lift is only possible at 14–17 and 24–27.")
            e["sinus_lift"] = sl
        notes = _txt(entry.get("notes"), 300)
        if notes:
            e["notes"] = notes
        out[tooth] = {k: v for k, v in e.items() if v != "" or k == "site_type"}
    return out


def validate_site_plan_final(plan: Dict[str, Dict[str, Any]], proc_type: Optional[str],
                             missing_teeth: Iterable[str], require_socket_findings: bool = True) -> None:
    """Completeness check at submission for Phase 1 approval."""
    ptype = normalize_procedure_type(proc_type)
    if not uses_site_plan(ptype):
        return
    problems: List[str] = []
    for t in sorted_teeth(missing_teeth or []):
        e = plan.get(t) or {}
        if not e.get("site_type"):
            problems.append(f"Tooth {t}: choose the site type")
            continue
        if require_socket_findings and e["site_type"] in EXTRACTION_SITE_TYPES:
            for key, label in SOCKET_REQUIRED_FIELDS:
                if not e.get(key):
                    problems.append(f"Tooth {t}: {label}")
            if e.get("tooth_condition") == "Other" and not e.get("tooth_condition_other"):
                problems.append(f"Tooth {t}: describe the tooth condition")
    if ptype == SINUS_LIFT and plan and not any(
        (plan.get(t) or {}).get("sinus_lift") in (SINUS_INDIRECT, SINUS_DIRECT) for t in plan
    ):
        problems.append("Sinus Lift case: choose Indirect or Direct sinus lift for at least one site")
    if problems:
        raise SiteError("Site Plan incomplete — " + "; ".join(problems) + ".")


def sinus_lift_sites(plan: Dict[str, Dict[str, Any]]) -> Dict[str, str]:
    """{tooth: 'indirect'|'direct'} for sites that have a sinus lift."""
    return {t: e["sinus_lift"] for t, e in (plan or {}).items()
            if (e or {}).get("sinus_lift") in (SINUS_INDIRECT, SINUS_DIRECT)}


def sinus_lift_case_label(plan: Dict[str, Dict[str, Any]]) -> str:
    """Case-level `sinus_lift_type` kept for PDFs / older readers."""
    kinds = set(sinus_lift_sites(plan).values())
    if kinds == {SINUS_DIRECT}:
        return "Direct Sinus Lift"
    if kinds == {SINUS_INDIRECT}:
        return "Indirect Sinus Lift"
    if kinds:
        return "Direct and Indirect Sinus Lift"
    return ""


def sinus_lift_detail(plan: Dict[str, Dict[str, Any]]) -> str:
    """'Direct: 26 · Indirect: 16' — empty when no sinus-lift sites."""
    sites = sinus_lift_sites(plan)
    parts = []
    for kind in (SINUS_DIRECT, SINUS_INDIRECT):
        teeth = sorted_teeth(t for t, k in sites.items() if k == kind)
        if teeth:
            parts.append(f"{'Direct' if kind == SINUS_DIRECT else 'Indirect'}: {', '.join(teeth)}")
    return " · ".join(parts)


def sites_by_type(plan: Dict[str, Dict[str, Any]]) -> Dict[str, List[str]]:
    out: Dict[str, List[str]] = {}
    for t, e in (plan or {}).items():
        st = (e or {}).get("site_type")
        if st:
            out.setdefault(st, []).append(t)
    return {k: sorted_teeth(v) for k, v in out.items()}


def extraction_teeth(plan: Dict[str, Dict[str, Any]]) -> List[str]:
    return sorted_teeth(t for t, e in (plan or {}).items() if (e or {}).get("site_type") in EXTRACTION_SITE_TYPES)


def procedure_components(plan: Dict[str, Dict[str, Any]], proc_type: Optional[str]) -> List[str]:
    """Distinct procedures in the case — for filters / analytics.
    e.g. ['Conventional implant', 'Immediate implant']."""
    names = {
        SITE_HEALED: "Conventional implant",
        SITE_EARLY: "Early placement",
        SITE_IMMEDIATE: "Immediate implant",
        SITE_PET: "Partial Extraction Therapy",
        SITE_FAILED: "Implant at previously failed site",
    }
    comps: List[str] = []
    for st in SITE_TYPES:
        if any((e or {}).get("site_type") == st for e in (plan or {}).values()):
            comps.append(names[st])
    ptype = normalize_procedure_type(proc_type)
    if ptype == GBR:
        comps.append("Guided Bone Regeneration")
    if sinus_lift_sites(plan):
        comps.append("Sinus lift")
    return comps


def procedure_summary(plan: Dict[str, Dict[str, Any]], proc_type: Optional[str]) -> str:
    """Human label, e.g. 'Multiple Implants — Healed: 45 · Immediate: 46'."""
    ptype = normalize_procedure_type(proc_type)
    by = sites_by_type(plan)
    if not by:
        return ptype
    parts = [f"{SITE_TYPE_SHORT[st]}: {', '.join(by[st])}" for st in SITE_TYPES if st in by]
    sl = sinus_lift_detail(plan)
    if sl:
        parts.append(f"Sinus lift — {sl}")
    return f"{ptype} — " + " · ".join(parts)


def apply_phase1_site_fields(payload: Dict[str, Any], existing: Optional[Dict[str, Any]] = None,
                             final: bool = False, require_socket_findings: Optional[bool] = None) -> None:
    """Normalise procedure type + site plan on a create/update payload (mutates).

    * Renames the legacy multiple-implant type.
    * Cleans `site_plan` (or derives one when the client sent none).
    * Mirrors Elian socket types into `socket_types` (Research Module field).
    * Derives the case-level `sinus_lift_type` for Sinus Lift cases.
    * Stamps `procedure_components` / `procedure_summary`.
    * When `final`, enforces completeness.
    Raises SiteError on bad input.
    """
    existing = existing or {}
    merged = {**existing, **payload}
    if "implant_procedure_type" in payload:
        payload["implant_procedure_type"] = normalize_procedure_type(payload["implant_procedure_type"])
        merged["implant_procedure_type"] = payload["implant_procedure_type"]
    ptype = normalize_procedure_type(merged.get("implant_procedure_type"))
    missing = [str(t) for t in (merged.get("missing_teeth") or [])]

    touches = any(k in payload for k in ("site_plan", "missing_teeth", "implant_procedure_type", "sinus_lift_type"))
    if not touches and not final:
        return
    if not uses_site_plan(ptype):
        if "site_plan" in payload or existing.get("site_plan"):
            payload["site_plan"] = {}
            payload["site_plan_source"] = ""
            payload["procedure_components"] = []
            payload["procedure_summary"] = ptype
        return

    client_sent = isinstance(payload.get("site_plan"), dict) and bool(payload.get("site_plan"))
    if client_sent:
        plan = clean_site_plan(payload["site_plan"], ptype, missing)
        source = "entered"
    elif existing.get("site_plan") and existing.get("site_plan_source") == "entered":
        plan = clean_site_plan(existing["site_plan"], ptype, missing)
        source = "entered"
    else:
        plan = derive_site_plan({**merged, "implant_procedure_type": ptype})
        source = "derived"

    # When the case type allows only one site type (Immediate, PET), a newly
    # marked tooth can be filled in without asking.
    only = allowed_site_types(ptype)
    if source == "entered" and len(only) == 1:
        for t in missing:
            if t in ALL_FDI_TEETH and t not in plan:
                plan[t] = {"site_type": only[0]}

    if final:
        need_socket = (source == "entered") if require_socket_findings is None else require_socket_findings
        validate_site_plan_final(plan, ptype, missing, require_socket_findings=need_socket)

    payload["site_plan"] = plan
    payload["site_plan_source"] = source
    # Research Module reads `socket_types`; keep it in step with the site plan.
    st_map = dict(merged.get("socket_types") or {}) if source == "derived" else {}
    for t, e in plan.items():
        if e.get("socket_type"):
            st_map[t] = e["socket_type"]
    payload["socket_types"] = {t: v for t, v in st_map.items() if t in plan}
    if ptype == SINUS_LIFT and source == "entered":
        payload["sinus_lift_type"] = sinus_lift_case_label(plan)
    payload["procedure_components"] = procedure_components(plan, ptype)
    payload["procedure_summary"] = procedure_summary(plan, ptype)


def site_plan_for(proc: Dict[str, Any]) -> Dict[str, Dict[str, Any]]:
    """Stored site plan, or the derived default for older cases."""
    plan = proc.get("site_plan")
    if isinstance(plan, dict) and plan:
        return plan
    return derive_site_plan(proc)


def library_procedure_names(site_type: Optional[str], proc_type: Optional[str]) -> List[str]:
    """`indicated_procedures` labels that fit this site (implant library match)."""
    names = set(procedure_type_aliases(proc_type))
    if site_type in (SITE_HEALED, SITE_EARLY, SITE_FAILED):
        names |= {SINGLE_CONVENTIONAL, LEGACY_MULTIPLE, MULTIPLE_IMPLANTS}
    elif site_type == SITE_IMMEDIATE:
        names |= {IMMEDIATE_IMPLANT}
    elif site_type == SITE_PET:
        names |= {PET, IMMEDIATE_IMPLANT}
    return sorted(names)


# ══════════════════════════════════════════════════════════════════════════
# Phase 2
# ══════════════════════════════════════════════════════════════════════════
def _is_fdi(p: Any) -> bool:
    return str(p) in ALL_FDI_TEETH


def clean_site_outcomes(raw: Any, plan: Dict[str, Dict[str, Any]], positions: Iterable[str],
                        proc_type: Optional[str], final: bool = True) -> Dict[str, Dict[str, Any]]:
    """Per-implant 'done as planned' + extraction details.

    Every FDI implant position gets an entry; missing client data defaults to
    'as planned'. Extraction details are required (when `final`) for any site
    actually treated as immediate / PET."""
    raw = raw if isinstance(raw, dict) else {}
    out: Dict[str, Dict[str, Any]] = {}
    problems: List[str] = []
    for pos in positions:
        pos = str(pos)
        if not _is_fdi(pos):
            continue
        planned = (plan.get(pos) or {}).get("site_type") or default_site_type(proc_type)
        r = raw.get(pos) if isinstance(raw.get(pos), dict) else {}
        done = _txt(r.get("site_type_done"), 20) or planned
        if done not in SITE_TYPES:
            raise SiteError(f"Implant {pos}: '{done}' is not a valid site type.")
        # A deviation may be any recognised site type (surgery can differ from
        # the plan), so `allowed` is not enforced here — the reason is.
        e: Dict[str, Any] = {"site_type_planned": planned, "site_type_done": done}
        if done != planned:
            reason = _txt(r.get("deviation_reason"), 300)
            if final and not reason:
                problems.append(f"Implant {pos}: give the reason the site was treated as "
                                f"'{SITE_TYPE_SHORT[done]}' instead of the planned '{SITE_TYPE_SHORT[planned]}'")
            e["deviation_reason"] = reason
        if done in EXTRACTION_SITE_TYPES:
            e["extraction_atraumatic"] = _enum(r.get("extraction_atraumatic"), ["Yes", "No"], "Atraumatic extraction", pos)
            e["buccal_plate_after_extraction"] = _enum(r.get("buccal_plate_after_extraction"),
                                                       BUCCAL_PLATE_AFTER_OPTIONS, "Buccal plate after extraction", pos)
            gap = _txt(r.get("jumping_gap_mm"), 6)
            if gap:
                try:
                    g = float(gap)
                except ValueError:
                    raise SiteError(f"Implant {pos}: jumping gap must be a number (mm).")
                if g < 0 or g > 10:
                    raise SiteError(f"Implant {pos}: jumping gap must be between 0 and 10 mm.")
            e["jumping_gap_mm"] = gap
            if final:
                for key, label in (("extraction_atraumatic", "atraumatic extraction (Yes/No)"),
                                   ("buccal_plate_after_extraction", "buccal plate after extraction"),
                                   ("jumping_gap_mm", "jumping gap (mm)")):
                    if not e.get(key):
                        problems.append(f"Implant {pos}: {label}")
        out[pos] = e
    if problems:
        raise SiteError("Implant sites incomplete — " + "; ".join(problems) + ".")
    return out


def clean_augmentation_by_site(raw: Any, positions: Iterable[str], final: bool = True) -> Dict[str, Dict[str, Any]]:
    """Per-site grafting record. Keys are FDI teeth; a key that is not an
    implant position is a non-implant site (e.g. socket preservation)."""
    if not isinstance(raw, dict):
        return {}
    pos_set = {str(p) for p in positions}
    out: Dict[str, Dict[str, Any]] = {}
    problems: List[str] = []
    for tooth, aug in raw.items():
        tooth = str(tooth)
        if not _is_fdi(tooth):
            raise SiteError(f"Grafting site '{tooth}' is not a valid FDI tooth number.")
        if not isinstance(aug, dict):
            continue
        procs = aug.get("procedures_performed") or []
        if not isinstance(procs, list):
            procs = [procs]
        procs = [_txt(p, 80) for p in procs if _txt(p, 80)]
        if final and not procs:
            problems.append(f"Site {tooth}: choose the augmentation procedure performed")
        clean = {k: v for k, v in aug.items() if k not in ("implant_site",)}
        clean["procedures_performed"] = procs
        clean["implant_site"] = tooth in pos_set
        out[tooth] = clean
    if problems:
        raise SiteError("Grafting details incomplete — " + "; ".join(problems) + ".")
    return out


def resolve_phase2_grafting(bone_graft_used: bool, augmentation_by_site: Any, legacy_augmentation: Any,
                            positions: List[str], final: bool = True) -> Tuple[Dict[str, Dict[str, Any]], Optional[Dict[str, Any]], bool]:
    """Returns (augmentation_by_site, legacy_augmentation_to_store, site_unrecorded).

    * New clients send `augmentation_by_site` → stored per site; legacy field cleared.
    * Older clients send only `augmentation`: with exactly one implant the
      record is assigned to that implant; with several it is kept as the
      legacy case-level record and flagged `augmentation_site_unrecorded` so
      the Implant In-Charge can assign it later.
    """
    fdi_positions = [str(p) for p in positions if _is_fdi(p)]
    if not bone_graft_used:
        return {}, None, False
    by_site = clean_augmentation_by_site(augmentation_by_site, fdi_positions, final=final)
    if by_site:
        return by_site, None, False
    if isinstance(legacy_augmentation, dict) and legacy_augmentation:
        if len(fdi_positions) == 1:
            one = clean_augmentation_by_site({fdi_positions[0]: legacy_augmentation}, fdi_positions, final=False)
            return one, None, False
        # Several FDI implants → site unknown (flag for the In-Charge). No FDI
        # positions at all (zygoma / pterygoid only) → case-level is correct.
        return {}, legacy_augmentation, len(fdi_positions) > 1
    if final:
        raise SiteError("Bone and Soft Tissue Augmentation is marked Yes — select the site(s) where it was done.")
    return {}, None, False


def implant_site_meta(position: Any, plan: Dict[str, Dict[str, Any]], outcomes: Dict[str, Dict[str, Any]],
                      aug_by_site: Dict[str, Dict[str, Any]]) -> Dict[str, Any]:
    """Fields copied onto each `implants[]` entry at Phase 2."""
    pos = str(position)
    if not _is_fdi(pos):
        return {}
    o = outcomes.get(pos) or {}
    planned = o.get("site_type_planned") or (plan.get(pos) or {}).get("site_type")
    done = o.get("site_type_done") or planned
    meta: Dict[str, Any] = {}
    if done:
        meta["placement_protocol"] = done
        meta["placement_protocol_label"] = SITE_TYPE_LABELS.get(done, done)
        meta["placement_protocol_iti"] = SITE_TYPE_ITI.get(done, "")
    if planned:
        meta["placement_protocol_planned"] = planned
    if done in EXTRACTION_SITE_TYPES:
        meta["extraction"] = {k: o.get(k) for k in ("extraction_atraumatic", "buccal_plate_after_extraction", "jumping_gap_mm")}
    sl = (plan.get(pos) or {}).get("sinus_lift")
    if sl in (SINUS_INDIRECT, SINUS_DIRECT):
        meta["sinus_lift"] = sl
    aug = aug_by_site.get(pos)
    meta["augmentation"] = aug if aug else None
    meta["grafted"] = bool(aug)
    return meta


def augmentation_records(proc: Dict[str, Any]) -> List[Tuple[Optional[str], Dict[str, Any]]]:
    """[(site or None, augmentation dict)] for Phase 2 grafting, per-site first,
    legacy case-level record (site None) as fallback. Used by PDFs/analytics."""
    p2 = proc.get("phase2_data") or {}
    if not isinstance(p2, dict):
        return []
    by_site = p2.get("augmentation_by_site") or {}
    out: List[Tuple[Optional[str], Dict[str, Any]]] = []
    if isinstance(by_site, dict):
        for t in sorted_teeth(by_site.keys()):
            if isinstance(by_site[t], dict):
                out.append((t, by_site[t]))
    legacy = p2.get("augmentation")
    if isinstance(legacy, dict) and legacy:
        out.append((None, legacy))
    return out


def has_phase2_augmentation(proc: Dict[str, Any]) -> bool:
    return bool(augmentation_records(proc))
