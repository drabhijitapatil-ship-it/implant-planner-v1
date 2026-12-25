"""Procedure document → what the tutor may see (spec v2.1 §7, §9.1).

* `available_phases(proc)` — which of the five logical phases have data yet.
* `build_core(proc, phase)` — the de-identified core record, capped at `phase` (AC-03).
* `build_sites(proc, phase, additional, extras)` — one engine record per implant site.
* `app_additional(proc, phase)` — every other phase field as an AdditionalDataItem
  (AC-07: new app fields appear without changes here).
* `decision_schema(phase)`, `decision_defaults(proc, phase, sites)`, `clean_decision(...)`.

Mapping of the app's data to the spec's five phases (confirm at the M0 review):
  1 Diagnosis & Treatment Planning → root fields, implant_plans, site_plan, medical_assessment
  2 Implant Surgery                → phase2_data (implant_plans, per_implant, augmentation_by_site …)
  3 Healing & Second Stage         → phase3_data, stage2_surgical_data
  4 Prosthetic Rehabilitation      → phase4_step1_data, phase4_step2_data, stage2_prosthetic_data,
                                     baseline_probing_depths, screw-torque records
  5 Maintenance                    → followups
Identifiers (name, phone, e-mail, address, registration and receipt numbers, file names,
people's names and ids) never leave this module.
"""
from __future__ import annotations

import re
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from . import engine
from .library import KNOWN_KEYS, labels

# ── identifiers that must never reach the model or another student ───────────
_DENY_EXACT = {
    "_id", "patient_name", "mobile_number", "patient_email", "email", "address", "registration_number", "case_number",
    "receipt_number", "amount_paid", "dob", "date_of_birth", "aadhaar", "phone", "student_id", "supervisor_id",
    "implant_incharge_id", "assistant_id", "created_by_id", "org_id", "department_id", "linked_parent_case_id",
    "student_name", "supervisor_name", "implant_incharge_name", "assistant_name", "created_by_name",
    "patient_consent_form", "signature", "esign", "otp", "token",
}
_DENY_PART = ("_id", "_by", "_name", "name_", "file", "url", "path", "photo", "image", "upload", "signature",
              "consent", "receipt", "invoice", "email", "mobile", "phone", "otp", "token", "password", "iopa",
              "opg", "cbct_file", "audit", "history", "comments", "cosign", "notification", "approval",
              "rejected", "lab_slip", "attachment", "thumbnail", "album", "presentation")
_ALLOW_PART = ("implant_name",)

PHASE_CONTAINERS = {
    2: ("phase2_data",),
    3: ("phase3_data", "stage2_surgical_data"),
    4: ("phase4_step1_data", "phase4_step2_data", "stage2_prosthetic_data", "baseline_probing_depths"),
    5: ("followups",),
}
_LATER_TOP = {  # root keys that belong to a later phase
    2: re.compile(r"^(phase2|augmentation|surgery_|surgical_|stage1_)"),
    3: re.compile(r"^(phase3|stage2_surgical|healing_)"),
    4: re.compile(r"^(phase4|stage2_prosthetic|final_|baseline_)"),
    5: re.compile(r"^(followup|survival_|recall_)"),
}
# Core root fields shown in Phase 1 (everything else at root becomes additional data).
CORE_P1 = {
    "age", "sex", "profession", "chief_complaint", "periodontal_status", "teeth_present", "missing_teeth",
    "implant_procedure_type", "num_implants", "sinus_lift_type", "loading_type", "prosthetic_plan",
    "prosthetic_plan_other", "medical_assessment", "medical_risk_level", "smile_line", "gingival_biotype",
    "keratinized_mucosa", "soft_tissue_thickness", "ridge_contour", "implant_plans", "site_plan",
    "edentulous_site_measurements", "clinical_exam_per_site", "occlusocervical_height", "mesiodistal_space",
    "available_interarch_space", "arch", "bone_graft_specifications", "bone_graft_material_details",
    "sc_retention_type", "sc_abutment_type", "sc_crown_material", "ma_retention_type", "ma_crown_material",
    "fa_prosthetic_plan", "zp_prosthetic_plan", "socket_types",
}
_SKIP_ROOT = {"status", "created_at", "updated_at", "is_deleted", "deleted", "procedure_date", "procedure_time",
              "checklist", "photo_section_migrated_v1", "intraoral_photos", "cbct_files", "cbct_file",
              "cbct_original_name", "cbct_content_type", "zygoma_pterygoid_cosigns"}

STATUS_RANK = [
    ("draft", 0), ("pending_phase1", 1), ("phase1_approved", 1), ("pending_phase2", 1), ("phase2_approved", 2),
    ("pending_stage2_surgical", 2), ("pending_stage2_verification", 2), ("stage2_surgical_approved", 3),
    ("phase3_approved", 3), ("pending_stage2_prosthetic", 3), ("pending_phase4_step1", 3),
    ("stage2_prosthetic_step1_approved", 3), ("pending_phase4_step2", 3), ("pending_final_delivery", 3),
    ("phase4_approved", 4), ("completed", 4), ("treatment_ended", 4),
]


def _denied(key: str) -> bool:
    k = key.lower()
    if k in _DENY_EXACT:
        return True
    if any(a in k for a in _ALLOW_PART):
        return False
    return any(p in k for p in _DENY_PART)


def _is_fdi(pos: Any) -> bool:
    return bool(re.fullmatch(r"[1-4][1-8]", str(pos or "")))


def _status_rank(proc: Dict[str, Any]) -> int:
    st = str(proc.get("status") or "")
    for k, v in STATUS_RANK:
        if st == k:
            return v
    return 0


def _plans(proc: Dict[str, Any], phase: int) -> List[Dict[str, Any]]:
    """Planned implants (Phase 1); from Phase 2 on, each placed implant carries `_placed`."""
    p1 = [p for p in (proc.get("implant_plans") or []) if isinstance(p, dict) and p.get("position")]
    if phase < 2:
        return p1
    p2 = [p for p in ((proc.get("phase2_data") or {}).get("implant_plans") or []) if isinstance(p, dict) and p.get("position")]
    if not p2:
        return p1
    by1 = {str(p["position"]): p for p in p1}
    out = [dict(by1.get(str(p["position"]), p), _placed=p) for p in p2]
    placed = {str(p["position"]) for p in p2}
    return out + [p for p in p1 if str(p["position"]) not in placed]


def available_phases(proc: Dict[str, Any]) -> Dict[int, bool]:
    rank = _status_rank(proc)
    p2 = proc.get("phase2_data") or {}
    return {
        1: bool(proc.get("implant_plans")),
        2: bool(p2.get("implant_plans") or p2.get("per_implant") or proc.get("phase2_actual_done_date") or rank >= 2),
        3: bool(proc.get("phase3_data") or proc.get("stage2_surgical_data") or proc.get("phase3_done_date") or rank >= 3),
        4: bool(proc.get("phase4_step1_data") or proc.get("phase4_step2_data") or proc.get("stage2_prosthetic_data") or rank >= 4),
        5: bool(proc.get("followups")),
    }


# ── small readers ───────────────────────────────────────────────────────────
def _text(v: Any) -> str:
    if v is None:
        return ""
    if isinstance(v, list):
        return ", ".join(_text(x) for x in v if _text(x))
    if isinstance(v, dict):
        return "; ".join(f"{k}: {_text(x)}" for k, x in v.items() if _text(x) and not _denied(str(k)))
    return str(v).strip()


def _yes(v: Any) -> Optional[bool]:
    if v is None or v == "":
        return None
    if isinstance(v, bool):
        return v
    t = str(v).strip().lower()
    if t in ("yes", "y", "true", "present", "positive", "+", "1"):
        return True
    if t in ("no", "n", "false", "absent", "negative", "-", "0", "none", "nil"):
        return False
    return None


def _add(additional: List[Dict[str, Any]], key: str, phase: int, site: Optional[str]) -> Optional[str]:
    return engine.add_val(additional, key, phase, site)


def _parse_date(v: Any) -> Optional[datetime]:
    if not v:
        return None
    if isinstance(v, datetime):
        return v if v.tzinfo else v.replace(tzinfo=timezone.utc)
    s = str(v).strip()
    for fmt in ("%Y-%m-%dT%H:%M:%S.%f%z", "%Y-%m-%dT%H:%M:%S%z", "%Y-%m-%dT%H:%M:%S.%f", "%Y-%m-%dT%H:%M:%S",
                "%Y-%m-%d", "%d %b %Y", "%d %B %Y", "%d/%m/%Y", "%d-%m-%Y"):
        try:
            d = datetime.strptime(s.replace("Z", "+00:00") if "%z" in fmt else s[:26], fmt)
            return d if d.tzinfo else d.replace(tzinfo=timezone.utc)
        except ValueError:
            continue
    return None


def region_of(pos: str) -> Tuple[str, str]:
    if not _is_fdi(pos):
        return ("advanced", "Zygomatic / pterygoid anchorage")
    q, t = int(pos[0]), int(pos[1])
    jaw = "maxilla" if q in (1, 2) else "mandible"
    zone = "anterior" if t <= 3 else "premolar" if t <= 5 else "posterior"
    lbl = {"anterior": "Anterior", "premolar": "Premolar", "posterior": "Posterior"}[zone]
    return (f"{'anterior' if zone == 'anterior' else 'posterior'}_{jaw}", f"{lbl} {jaw}")


def default_landmark(pos: str) -> str:
    """Department default by tooth position; a `landmark` additional-data item overrides it."""
    if not _is_fdi(pos):
        return "none"
    q, t = int(pos[0]), int(pos[1])
    if q in (3, 4):
        return "mental_foramen" if t in (4, 5) else "ian_canal" if t >= 6 else "none"
    return "sinus_floor" if t >= 4 else "nasal_floor"


def esthetic_default(pos: str) -> bool:
    """Department default: maxillary second premolar to second premolar (15–25)."""
    return _is_fdi(pos) and int(pos[0]) in (1, 2) and int(pos[1]) <= 5


def _neighbours(pos: str) -> List[str]:
    if not _is_fdi(pos):
        return []
    q, t = int(pos[0]), int(pos[1])
    out = []
    if t > 1:
        out.append(f"{q}{t - 1}")
    elif t == 1:
        out.append({1: "21", 2: "11", 3: "41", 4: "31"}[q])
    if t < 8:
        out.append(f"{q}{t + 1}")
    return out


def _km_category(text: str) -> Optional[str]:
    t = (text or "").lower()
    if not t:
        return None
    if "inadequate" in t or "absent" in t or "<" in t or "thin" in t:
        return "below"
    if "adequate" in t or "≥" in t or ">=" in t or "thick" in t:
        return "adequate"
    return None


def _loading_key(proc: Dict[str, Any]) -> str:
    lt = " ".join(proc.get("loading_type") or []).lower()
    if "immediate" in lt:
        return "immediate"
    if "early" in lt:
        return "early"
    if lt:
        return "conventional"
    return ""


def _medical(proc: Dict[str, Any], additional: List[Dict[str, Any]]) -> Dict[str, Any]:
    ma = proc.get("medical_assessment") or {}
    smoking = str(ma.get("smoking") or "")
    h: Dict[str, Any] = {"medications": [], "conditions": [], "antiresorptive": None,
                         "periodontal_status": proc.get("periodontal_status") or ""}
    if smoking.lower().startswith("heavy"):
        h["smoking_heavy"], h["smoking_per_day"] = True, None
    elif smoking.lower().startswith("light"):
        h["smoking_heavy"], h["smoking_per_day"] = False, None
    else:
        h["smoking_per_day"] = 0 if smoking in ("No", "") else None
    if _yes(ma.get("osteoporosis")):
        h["antiresorptive"] = "oral_low_dose"
        h["conditions"].append("Osteoporosis medication (bisphosphonate)")
    if _yes(ma.get("radiation")):
        h["radiotherapy"] = True
        h["conditions"].append("Head-and-neck radiotherapy")
    if _yes(ma.get("anticoagulant")):
        h["medications"].append("anticoagulant")
    dia = str(ma.get("diabetes") or "")
    if dia and dia != "No":
        h["diabetes"] = dia
        h["conditions"].append(f"Diabetes ({dia.lower()})")
    meds = _add(additional, "medications", 1, None)
    if meds:
        h["medications"] += [m.strip() for m in re.split(r"[,;]", meds) if m.strip()]
        if re.search(r"zoledron|pamidron|xgeva|denosumab\s*120|iv\s+bisphosph|bevacizumab|sunitinib", meds, re.I):
            h["antiresorptive"] = "iv_high_dose"  # oncology-dose antiresorptive / antiangiogenic → critical MRONJ flag
    return h


# ── engine records per site ─────────────────────────────────────────────────
def build_sites(proc: Dict[str, Any], phase: int, additional: List[Dict[str, Any]],
                extras: Optional[Dict[str, Any]] = None) -> List[Dict[str, Any]]:
    extras = extras or {}
    plans = _plans(proc, phase)
    positions = [str(p["position"]) for p in plans]
    present = {str(t) for t in (proc.get("teeth_present") or [])}
    full_arch = bool(re.search(r"all on|full arch|overdenture|zygoma", str(proc.get("implant_procedure_type") or ""), re.I))
    h = _medical(proc, additional)
    site_plan = proc.get("site_plan") or {}
    esm = proc.get("edentulous_site_measurements") or {}
    exam = proc.get("clinical_exam_per_site") or {}
    p2d = proc.get("phase2_data") or {}
    p3d = proc.get("phase3_data") or {}
    aug_by = p2d.get("augmentation_by_site") or {}
    biotype = str(proc.get("gingival_biotype") or "")
    phenotype = "Thin" if biotype.lower().startswith("thin") else "Thick" if biotype.lower().startswith("thick") else ("Medium" if biotype else None)
    fus = [f for f in (proc.get("followups") or []) if isinstance(f, dict)]
    fu = fus[-1] if fus else {}
    cbct = bool(proc.get("cbct_file") or proc.get("cbct_files"))
    out = []
    for plan in plans:
        pos = str(plan["position"])
        sp = site_plan.get(pos) or {}
        region, region_label = region_of(pos)
        lm = _add(additional, "landmark", 1, pos) or default_landmark(pos)
        hl = engine.num(_add(additional, "height_to_landmark_mm", 1, pos)) or engine.num(plan.get("bone_height"))
        m_site = esm.get(pos) or {}
        md = engine.num(m_site.get("md")) if m_site else None
        if md is None and len(plans) == 1:
            md = engine.num(proc.get("mesiodistal_space"))
        chs = engine.num(m_site.get("oc")) if m_site else None
        if chs is None:
            chs = engine.num(proc.get("occlusocervical_height")) if len(plans) == 1 else None
        if chs is None:
            chs = engine.num(proc.get("available_interarch_space")) if full_arch else None
        km_mm = engine.num(_add(additional, "km_width_mm", 1, pos))
        km_text = str((exam.get(pos) or {}).get("keratinized_mucosa") or proc.get("keratinized_mucosa") or "")
        mt_mm = engine.num(_add(additional, "mucosal_thickness_mm", 1, pos))
        mt_text = str((exam.get(pos) or {}).get("soft_tissue_thickness") or proc.get("soft_tissue_thickness") or "")
        if mt_mm is None and re.fullmatch(r"\s*\d+(\.\d+)?\s*(mm)?\s*", mt_text or ""):
            mt_mm = engine.num(mt_text)
        fw_add = _yes(_add(additional, "facial_wall_intact", 1, pos))
        bp = str(sp.get("buccal_plate") or sp.get("buccal_plate_after_extraction") or "")
        fw = fw_add if fw_add is not None else (True if bp.lower().startswith("intact") else (False if bp else None))
        esth = _yes(_add(additional, "esthetic_zone", 1, pos))
        neighbours = _neighbours(pos)
        adj_impl = next((n for n in neighbours if n in positions), None)
        adj_teeth: Optional[bool]
        if full_arch or not _is_fdi(pos):
            adj_teeth = False
        elif present:
            adj_teeth = any(n in present for n in neighbours)
        else:
            adj_teeth = None
        sinus = bool(re.search("sinus", _text(sp) + " " + _text(aug_by.get(pos)) + " " + str(proc.get("sinus_lift_type") or ""), re.I)) and lm == "sinus_floor"
        rec: Dict[str, Any] = {
            "fdi": pos, "history": h,
            "site": {"region": region, "region_label": region_label,
                     "esthetic_zone": esth if esth is not None else esthetic_default(pos),
                     "smile_line": proc.get("smile_line") or None, "phenotype": phenotype,
                     "timing": sp.get("site_type") or "healed", "facial_wall_intact": fw,
                     "km_width_mm": km_mm, "km_text": km_text or None, "km_category": _km_category(km_text) if km_mm is None else None,
                     "mucosal_thickness_mm": mt_mm, "mt_text": mt_text or None,
                     "mt_category": _km_category(mt_text) if mt_mm is None else None},
            "imaging": {"cbct": cbct},
            "measures": {"ridge_width_mm": engine.num(plan.get("bone_width")), "height_to_landmark_mm": hl, "landmark": lm,
                         "mesiodistal_mm": md, "crown_height_space_mm": chs, "bone_quality": plan.get("bone_type")},
            "planned": {"system": plan.get("system"), "brand": plan.get("brand"), "d": engine.num(plan.get("diameter")),
                        "l": engine.num(plan.get("length"))},
            "adjacent_teeth": adj_teeth, "adjacent_implant": adj_impl, "multi_implant": len(plans) > 1,
            "sinus_elevated": sinus,
        }
        if phase >= 2:
            placed = plan.get("_placed") or plan
            pi = (p2d.get("per_implant") or {}).get(pos) or {}
            it = engine.num(placed.get("insertion_torque_ncm"))
            if it is None:
                it = engine.num(pi.get("insertion_torque_ncm")) or engine.num(pi.get("torque_ncm"))
            isq = engine.num(placed.get("isq"))
            if isq is None:
                isq = engine.num(pi.get("isq"))
            bw = engine.num(_add(additional, "buccal_wall_mm", 2, pos))
            if bw is None:
                bw = engine.num(pi.get("buccal_mm"))
            rec["p2"] = {"placed": {"system": placed.get("system") or plan.get("system"), "brand": placed.get("brand") or plan.get("brand"),
                                    "d": engine.num(placed.get("diameter")), "l": engine.num(placed.get("length"))},
                         "insertion_torque_ncm": it, "isq": isq, "buccal_bone_after_osteotomy_mm": bw,
                         "dehiscence": _yes(_add(additional, "dehiscence", 2, pos)) or False,
                         "augmentation": _text(aug_by.get(pos)) or None}
        if phase >= 3:
            start = _parse_date(proc.get("phase2_actual_done_date") or proc.get("phase2_date") or proc.get("phase2_completed_at") or proc.get("procedure_date"))
            end = _parse_date(proc.get("phase3_done_date")) or extras.get("now") or datetime.now(timezone.utc)
            weeks = round((end - start).days / 7, 1) if start else None
            pi3 = (p3d.get("per_implant") or {}).get(pos) or {}
            isq3 = engine.num(pi3.get("isq") if pi3 else None)
            if isq3 is None:
                isq3 = engine.num(p3d.get("isq_value") or p3d.get("isq"))
            km3 = engine.num(_add(additional, "km_width_mm", 3, pos))
            km3_text = str(pi3.get("keratinized_mucosa") or p3d.get("keratinized_mucosa") or km_text or "")
            mt3 = engine.num(_add(additional, "mucosal_thickness_mm", 3, pos))
            rec["p3"] = {"weeks_since_placement": weeks, "recorded_protocol": _loading_key(proc) or None,
                         "isq": isq3, "km_width_mm": km3, "km_text": km3_text or None,
                         "km_category": _km_category(km3_text) if km3 is None else None,
                         "mucosal_thickness_mm": mt3,
                         "inflammation": _yes(_add(additional, "inflammation_at_reentry", 3, pos)),
                         "healing_abutment_height": p3d.get("healing_abutment_height")}
        if phase >= 4:
            rec["p4"] = {"crown_height_space_mm": chs, "manufacturer_torque": (extras.get("torque") or {}).get(pos)}
        if phase >= 5:
            pdp = (fu.get("probing_depths") or {}).get(pos) or {}
            pds = [engine.num(pdp.get(k)) for k in ("vestibular", "distal", "mesial", "lingual")]
            pds = [x for x in pds if x is not None]
            base = (proc.get("baseline_probing_depths") or {}).get(pos) or {}
            bpds = [engine.num(base.get(k)) for k in ("vestibular", "distal", "mesial", "lingual")]
            bpds = [x for x in bpds if x is not None]
            soft = (fu.get("soft_tissue") or {}).get(pos) or {}
            bop_raw = soft.get("bleeding_on_probing")
            bop = _yes(bop_raw.get("status") if isinstance(bop_raw, dict) else bop_raw)
            plaque_raw = (fu.get("oral_hygiene") or {}).get("plaque_index")
            pl_num = engine.num(plaque_raw)
            plaque = (pl_num > 0) if pl_num is not None else (_yes(plaque_raw) if plaque_raw else None)
            rec["p5"] = {"followup_label": fu.get("label"), "followup_date": fu.get("date"),
                         "baseline_available": bool(bpds), "pd_baseline_mm": max(bpds) if bpds else None,
                         "pd_max_mm": max(pds) if pds else None, "bop": bop,
                         "suppuration": _yes(_add(additional, "suppuration", 5, pos)),
                         "bone_change_from_baseline_mm": engine.num(_add(additional, "bone_change_mm", 5, pos)),
                         "bone_level_from_shoulder_mm": engine.num(_add(additional, "bone_level_mm", 5, pos)),
                         "plaque": plaque, "km_width_mm": engine.num(pdp.get("kgw"))}
        out.append(rec)
    return out


# ── the record the student and the model see ────────────────────────────────
def build_core(proc: Dict[str, Any], phase: int, sites: List[Dict[str, Any]]) -> Dict[str, Any]:
    ma = proc.get("medical_assessment") or {}
    core: Dict[str, Any] = {
        "phase_capped_at": phase,
        "patient": {"age": proc.get("age") or None, "sex": proc.get("sex") or None},
        "chief_complaint": proc.get("chief_complaint") or None,
        "procedure_type": proc.get("implant_procedure_type") or None,
        "medical": {k: v for k, v in ma.items() if not _denied(k)},
        "medical_risk_level": proc.get("medical_risk_level") or None,
        "periodontal_status": proc.get("periodontal_status") or None,
        "smile_line": proc.get("smile_line") or None, "gingival_biotype": proc.get("gingival_biotype") or None,
        "loading_type_planned": proc.get("loading_type") or [],
        "prosthetic_plan": proc.get("prosthetic_plan") or None,
        "cbct_on_record": bool(proc.get("cbct_file") or proc.get("cbct_files")),
        "sites": [],
    }
    for s in sites:
        row = {"fdi": s["fdi"], "region": s["site"]["region_label"], "esthetic_zone": s["site"]["esthetic_zone"],
               "landmark": s["measures"]["landmark"], "planned_implant": s["planned"],
               "ridge_width_mm": s["measures"]["ridge_width_mm"], "height_to_landmark_mm": s["measures"]["height_to_landmark_mm"],
               "mesiodistal_mm": s["measures"]["mesiodistal_mm"], "crown_height_space_mm": s["measures"]["crown_height_space_mm"],
               "bone_quality": s["measures"]["bone_quality"], "site_type": s["site"]["timing"],
               "facial_wall_intact": s["site"]["facial_wall_intact"], "phenotype": s["site"]["phenotype"],
               "keratinized_mucosa": s["site"]["km_width_mm"] if s["site"]["km_width_mm"] is not None else s["site"]["km_text"],
               "mucosal_thickness": s["site"]["mucosal_thickness_mm"] if s["site"]["mucosal_thickness_mm"] is not None else s["site"]["mt_text"],
               "adjacent_implant": s.get("adjacent_implant")}
        for k in ("p2", "p3", "p4", "p5"):
            if k in s and int(k[1]) <= phase:
                row[{"p2": "surgery", "p3": "healing", "p4": "prosthetic", "p5": "recall"}[k]] = s[k]
        core["sites"].append(row)
    return core


def app_additional(proc: Dict[str, Any], phase: int) -> List[Dict[str, Any]]:
    """Every non-core phase field up to `phase` as an AdditionalDataItem (§7.2)."""
    items: List[Dict[str, Any]] = []

    def add(ph: int, label: str, value: Any, screen: str) -> None:
        txt = _text(value)
        if not txt or len(items) >= 150:
            return
        items.append({"id": f"app:{ph}:{label}", "phase": ph, "label": label, "value": txt[:300], "unit": None,
                      "key": None, "note": None, "source": "app_field", "measured_or_reported": "measured",
                      "screen": screen, "site": None})

    def walk(ph: int, prefix: str, v: Any, screen: str, depth: int = 0) -> None:
        if isinstance(v, dict) and depth < 2:
            for k, x in v.items():
                if _denied(str(k)) or str(k).startswith("_"):
                    continue
                walk(ph, f"{prefix} · {k}" if prefix else str(k), x, screen, depth + 1)
        else:
            if isinstance(v, (str, int, float, bool, list, dict)) and v not in ("", None, [], {}):
                add(ph, prefix.replace("_", " "), v, screen)

    for k, v in proc.items():
        if k in CORE_P1 or k in _SKIP_ROOT or _denied(k) or k in sum(PHASE_CONTAINERS.values(), ()):
            continue
        later = next((p for p, rx in _LATER_TOP.items() if rx.match(k)), 1)
        if later <= phase:
            walk(later, k, v, f"Phase {later}")
    ma = proc.get("medical_assessment") or {}
    if engine.num(ma.get("hba1c")) is not None:
        items.append({"id": "app:1:hba1c", "phase": 1, "label": "HbA1c", "key": "hba1c_percent",
                      "value": str(engine.num(ma.get("hba1c"))), "unit": "%", "note": "From the medical assessment",
                      "source": "app_field", "measured_or_reported": "measured", "screen": "Phase 1 · Medical history", "site": None})
    for ph, keys in PHASE_CONTAINERS.items():
        if ph > phase:
            continue
        for key in keys:
            v = proc.get(key)
            if not v:
                continue
            if key == "followups":
                for fu in v[-2:]:
                    if isinstance(fu, dict):
                        walk(5, fu.get("label") or "Follow-up", {k: x for k, x in fu.items() if k not in ("number", "label", "status")}, "Phase 5 · Follow-up")
            elif isinstance(v, dict):
                skip = {"implant_plans"} if key == "phase2_data" else set()
                walk(ph, key.replace("_data", "").replace("_", " "), {k: x for k, x in v.items() if k not in skip}, f"Phase {ph}")
    return items


# ── decisions ───────────────────────────────────────────────────────────────
def _opts(table: Dict[str, str]) -> List[List[str]]:
    return [[k, v] for k, v in table.items()]


def decision_schema(phase: int) -> List[Dict[str, Any]]:
    L = labels()
    yesno = [["yes", "Yes"], ["no", "No"]]
    F = {
        1: [
            {"key": "system", "label": "Implant system", "type": "text", "scope": "site"},
            {"key": "diameter", "label": "Diameter (mm)", "type": "number", "scope": "site"},
            {"key": "length", "label": "Length (mm)", "type": "number", "scope": "site"},
            {"key": "augmentation", "label": "Hard-tissue augmentation", "type": "select", "options": _opts(L["augmentation"]), "scope": "site"},
            {"key": "timing", "label": "Placement timing", "type": "select", "options": _opts(L["timing"]), "scope": "site"},
            {"key": "prosthesis", "label": "Planned prosthesis", "type": "select", "options": _opts(L["prosthesis"]), "scope": "case"},
            {"key": "loading_plan", "label": "Intended loading", "type": "select", "options": _opts(L["loading"]), "scope": "case"},
            {"key": "soft_tissue_plan", "label": "Soft-tissue plan", "type": "select", "options": _opts(L["soft_tissue"]), "scope": "case"},
        ],
        2: [
            {"key": "loading", "label": "Loading protocol", "type": "select", "options": _opts(L["loading"]), "scope": "case"},
            {"key": "contour_gbr", "label": "Contour augmentation (GBR)", "type": "select", "options": yesno, "scope": "site"},
            {"key": "antibiotic", "label": "Antibiotic prophylaxis", "type": "select", "options": _opts(L["antibiotic"]), "scope": "case"},
            {"key": "smoking_advice", "label": "Smoking cessation advice recorded", "type": "select", "options": yesno, "scope": "case"},
        ],
        3: [
            {"key": "proceed", "label": "Next step", "type": "select", "options": _opts(engine.PROCEED_LABEL), "scope": "case"},
            {"key": "soft_tissue", "label": "Soft-tissue augmentation", "type": "select", "options": _opts(L["soft_tissue"]), "scope": "site"},
        ],
        4: [
            {"key": "retention", "label": "Retention", "type": "select", "options": _opts(L["prosthesis"]), "scope": "case"},
            {"key": "material", "label": "Crown material", "type": "select", "options": _opts(engine.MATERIAL_LABEL), "scope": "case"},
            {"key": "torque_ncm", "label": "Screw torque (Ncm)", "type": "number", "scope": "site"},
            {"key": "retorque", "label": "Retorque after 10 min", "type": "select", "options": yesno, "scope": "case"},
            {"key": "emergence_angle_deg", "label": "Emergence angle (°)", "type": "number", "scope": "site"},
            {"key": "profile", "label": "Emergence profile", "type": "select", "options": [["concave", "Concave"], ["straight", "Straight"], ["convex", "Convex"]], "scope": "site"},
            {"key": "abutment_height_mm", "label": "Abutment height (mm)", "type": "number", "scope": "site"},
            {"key": "cement_protocol", "label": "Excess-cement protocol + radiograph", "type": "select", "options": yesno, "scope": "case", "show_if": {"retention": "cement"}},
            {"key": "baseline", "label": "Baseline radiograph + probing at delivery", "type": "select", "options": yesno, "scope": "case"},
        ],
        5: [
            {"key": "diagnosis", "label": "Diagnosis", "type": "select", "options": _opts(L["diagnosis"]), "scope": "site"},
            {"key": "management", "label": "Management", "type": "select", "options": _opts(L["management"]), "scope": "site"},
            {"key": "recall_months", "label": "Next recall (months)", "type": "number", "scope": "case"},
            {"key": "risk_plan", "label": "Risk factors addressed in plan", "type": "select", "options": yesno, "scope": "case"},
        ],
    }
    return F[phase]


def decision_defaults(proc: Dict[str, Any], phase: int, sites: List[Dict[str, Any]],
                      extras: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """Prefill from the case record; the student changes what they would decide differently."""
    extras = extras or {}
    site_plan = proc.get("site_plan") or {}
    out: Dict[str, Any] = {"sites": {}}
    if phase == 1:
        ret = " ".join(str(proc.get(k) or "") for k in ("sc_retention_type", "ma_retention_type", "prosthetic_plan")).lower()
        out["prosthesis"] = "cement" if "cement" in ret else ("screw_abutment_level" if "abutment" in ret and "screw" in ret
                                                              else "screw_implant_level" if "screw" in ret else "")
        out["loading_plan"] = _loading_key(proc)
        out["soft_tissue_plan"] = "none"
        for s in sites:
            sp = site_plan.get(s["fdi"]) or {}
            st = str(sp.get("site_type") or "healed").lower()
            sinus = str(sp.get("sinus_lift") or sp.get("sinus_lift_type") or proc.get("sinus_lift_type") or "").lower()
            graft = _text(sp.get("graft") or sp.get("bone_graft") or "")
            aug = ("sinus_lateral" if "lateral" in sinus else "sinus_transcrestal" if sinus and sinus not in ("no", "none") else
                   "gbr_simultaneous" if graft and graft.lower() not in ("no", "none") else "none")
            out["sites"][s["fdi"]] = {"system": s["planned"]["system"], "diameter": s["planned"]["d"], "length": s["planned"]["l"],
                                      "augmentation": aug,
                                      "timing": "immediate" if st in ("immediate", "pet") else "early" if "early" in st else "late"}
    elif phase == 2:
        out.update({"loading": _loading_key(proc), "antibiotic": "", "smoking_advice": "no"})
        aug_by = (proc.get("phase2_data") or {}).get("augmentation_by_site") or {}
        for s in sites:
            out["sites"][s["fdi"]] = {"contour_gbr": "yes" if _text(aug_by.get(s["fdi"])) else "no"}
    elif phase == 3:
        out.update({"proceed": ""})
        for s in sites:
            out["sites"][s["fdi"]] = {"soft_tissue": "none"}
    elif phase == 4:
        p4 = proc.get("phase4_step1_data") or {}
        ret = " ".join(str(p4.get(k) or "") for k in ("retention_type", "ma_final_retention_type", "final_prosthetic_plan")).lower()
        out.update({"retention": "cement" if "cement" in ret else "screw_implant_level" if "screw" in ret else "",
                    "material": "", "retorque": "", "cement_protocol": "", "baseline": ""})
        applied = extras.get("applied_torque") or {}
        for s in sites:
            out["sites"][s["fdi"]] = {"torque_ncm": applied.get(s["fdi"]), "emergence_angle_deg": None, "profile": "",
                                      "abutment_height_mm": None}
    elif phase == 5:
        out.update({"recall_months": None, "risk_plan": "no"})
        for s in sites:
            out["sites"][s["fdi"]] = {"diagnosis": "", "management": ""}
    return out


def clean_decision(phase: int, raw: Dict[str, Any], site_ids: List[str]) -> Dict[str, Any]:
    """Keep only schema fields; coerce numbers; drop unknown option values."""
    schema = decision_schema(phase)
    raw = raw or {}
    out: Dict[str, Any] = {"sites": {}}

    def clean(f: Dict[str, Any], v: Any) -> Any:
        if v in (None, ""):
            return None
        if f["type"] == "number":
            return engine.num(v)
        if f["type"] == "select":
            ok = {o[0] for o in f["options"]}
            return v if v in ok else None
        return str(v).strip()[:80]

    for f in schema:
        if f["scope"] == "case":
            out[f["key"]] = clean(f, raw.get(f["key"]))
    rs = raw.get("sites") or {}
    for sid in site_ids:
        src = rs.get(sid) or {}
        out["sites"][sid] = {f["key"]: clean(f, src.get(f["key"], raw.get(f["key"]))) for f in schema if f["scope"] == "site"}
    return out


def known_keys() -> Dict[str, Dict[str, Any]]:
    return KNOWN_KEYS
