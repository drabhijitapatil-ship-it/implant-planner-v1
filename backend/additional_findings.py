"""Optional Phase 1 "Additional diagnostic findings" (Atlas gap items).

Stored on the procedure as `additional_findings`:
    {
      plaque_pct, bop_pct,                 # full-mouth scores, %
      perio_stage, perio_grade,            # periodontitis staging
      bruxism,                             # None / Possible / Probable / Definite
      dexterity,                           # full-arch / overdenture / zygoma
      ap_spread_mm,                        # full-arch / overdenture / zygoma
      inter_implant_mm,                    # multiple implants
      lip_support, transition_line,        # full-arch fixed / overdenture
      sites: { "<FDI>": { ian_mm, rbh_mm, buccal_mm, sagittal } }
    }
Every field is optional. Filled values are graded (favourable / modify / high)
by `findings()` and drop off the not-assessed list in `diagnosis_engine`.
"""
from __future__ import annotations

from typing import Any, Dict, List, Optional

LO, MOD, HI = "favourable", "modify", "high"

ANTERIOR_MAXILLA = {"11", "12", "13", "21", "22", "23"}
POSTERIOR_MAXILLA = {"14", "15", "16", "17", "18", "24", "25", "26", "27", "28"}
POSTERIOR_MANDIBLE = {"34", "35", "36", "37", "38", "44", "45", "46", "47", "48"}

SITE_MODS = {"single", "multiple", "immediate", "gbr", "sinus"}
ARCH_MODS = {"full_arch_fixed", "overdenture", "zygoma"}

PERIO_STAGES = ["No periodontitis", "Stage I", "Stage II", "Stage III", "Stage IV"]
PERIO_GRADES = ["Grade A", "Grade B", "Grade C"]
BRUXISM = ["None", "Possible", "Probable", "Definite"]
DEXTERITY = ["Good", "Limited", "Poor"]
LIP_SUPPORT = ["Adequate without flange", "Deficient — flange required"]
TRANSITION = ["Hidden at full smile", "Visible at full smile"]
SAGITTAL = ["Class I", "Class II", "Class III", "Class IV"]

# Completely edentulous case types: Periodontal & hygiene and Occlusion can be marked "Not applicable".
EDENTULOUS_NA_TYPES = {"All on 4", "All on 6", "All on X", "Implant Overdenture", "Quad Zygoma Implants",
                       "Zygoma and Conventional Implants", "Zygoma, Pterygoid and Conventional Implants", "Zygoma and Pterygoid Implants"}
NA_SECTIONS = {"perio_na": ("plaque_pct", "bop_pct", "perio_stage", "perio_grade"), "occlusion_na": ("bruxism",)}
NA_TEXT = "Not applicable — completely edentulous"

_NUM_LIMITS = {"plaque_pct": 100, "bop_pct": 100, "ap_spread_mm": 40, "inter_implant_mm": 30}
_ENUMS = {"perio_stage": PERIO_STAGES, "perio_grade": PERIO_GRADES, "bruxism": BRUXISM, "dexterity": DEXTERITY,
          "lip_support": LIP_SUPPORT, "transition_line": TRANSITION}
_SITE_NUM = {"ian_mm": 30, "rbh_mm": 30, "buccal_mm": 10}


def _num(v: Any) -> Optional[float]:
    if v is None:
        return None
    try:
        s = str(v).strip().replace("mm", "").replace("%", "").strip()
        return float(s) if s else None
    except (TypeError, ValueError):
        return None


def _clean_num(v: Any, hi: float) -> Optional[float]:
    n = _num(v)
    return n if n is not None and 0 <= n <= hi else None


def sanitize(raw: Any, missing_teeth: Optional[List[str]], procedure_type: Optional[str] = None) -> Dict[str, Any]:
    """Keep only known keys with valid values; sites limited to missing teeth."""
    if not isinstance(raw, dict):
        return {}
    out: Dict[str, Any] = {}
    for k, hi in _NUM_LIMITS.items():
        n = _clean_num(raw.get(k), hi)
        if n is not None:
            out[k] = n
    for k, opts in _ENUMS.items():
        if raw.get(k) in opts:
            out[k] = raw[k]
    teeth = {str(t) for t in (missing_teeth or [])}
    sites: Dict[str, Dict[str, Any]] = {}
    for tooth, row in (raw.get("sites") or {}).items() if isinstance(raw.get("sites"), dict) else []:
        if str(tooth) not in teeth or not isinstance(row, dict):
            continue
        clean: Dict[str, Any] = {}
        for k, hi in _SITE_NUM.items():
            n = _clean_num(row.get(k), hi)
            if n is not None:
                clean[k] = n
        if row.get("sagittal") in SAGITTAL:
            clean["sagittal"] = row["sagittal"]
        if clean:
            sites[str(tooth)] = clean
    if sites:
        out["sites"] = sites
    edentulous = str(procedure_type or "").strip() in EDENTULOUS_NA_TYPES
    for flag, keys in NA_SECTIONS.items():
        if edentulous and raw.get(flag) is True:
            out[flag] = True
            for k in keys:
                out.pop(k, None)
    return out


def is_na(proc: Dict[str, Any], flag: str) -> bool:
    """Section marked Not applicable (only honoured for completely edentulous case types)."""
    return bool(_af(proc).get(flag)) and str(proc.get("implant_procedure_type") or "").strip() in EDENTULOUS_NA_TYPES


def site_fields(tooth: str) -> List[str]:
    """Per-tooth measurements that apply to this FDI site."""
    t = str(tooth)
    if t in POSTERIOR_MANDIBLE:
        return ["ian_mm"]
    if t in POSTERIOR_MAXILLA:
        return ["rbh_mm"]
    if t in ANTERIOR_MAXILLA:
        return ["buccal_mm", "sagittal"]
    return []


def _af(proc: Dict[str, Any]) -> Dict[str, Any]:
    v = proc.get("additional_findings")
    return v if isinstance(v, dict) else {}


def site_value(proc: Dict[str, Any], tooth: str, key: str) -> Any:
    return ((_af(proc).get("sites") or {}).get(str(tooth)) or {}).get(key)


def value(proc: Dict[str, Any], key: str) -> Any:
    return _af(proc).get(key)


def _f(code, section, label, val, band, implication, site=None):
    d = {"code": code, "section": section, "label": label, "value": val, "band": band, "implication": implication}
    if site:
        d["site"] = site
    return d


def _band3(n: float, lo_min: float, mod_min: float) -> str:
    """Higher is better: ≥ lo_min favourable, ≥ mod_min modify, else high."""
    return LO if n >= lo_min else (MOD if n >= mod_min else HI)


def findings(proc: Dict[str, Any], mod: str, teeth: List[str]) -> List[Dict[str, Any]]:
    af = _af(proc)
    if not af or mod == "existing":
        return []
    out: List[Dict[str, Any]] = []
    P, O, FA, S = "Patient-level risk", "Prosthetic & occlusal", "Full-arch assessment", "Site diagnosis"
    perio_na, occl_na = is_na(proc, "perio_na"), is_na(proc, "occlusion_na")
    if perio_na:
        out.append(_f("P-PNA", P, "Periodontal & hygiene", NA_TEXT, LO, "No natural teeth — periodontal scores and staging do not apply."))
        af = {k: v for k, v in af.items() if k not in NA_SECTIONS["perio_na"]}
    if occl_na:
        out.append(_f("F-ONA", O, "Occlusion", NA_TEXT, LO, "Natural-dentition occlusal assessment does not apply."))
        af = {k: v for k, v in af.items() if k not in NA_SECTIONS["occlusion_na"]}

    plq = _num(af.get("plaque_pct"))
    if plq is not None:
        b = LO if plq <= 20 else (MOD if plq <= 40 else HI)
        out.append(_f("P-PLQ", P, "Full-mouth plaque score", f"{plq:g} %", b, {
            LO: "Plaque control adequate for implant surgery.",
            MOD: "Reinforce oral hygiene and re-score before surgery; target ≤ 20 %.",
            HI: "Defer placement until plaque control improves to ≤ 20 % on repeat scoring.",
        }[b]))
    bop = _num(af.get("bop_pct"))
    if bop is not None:
        b = LO if bop <= 10 else (MOD if bop <= 30 else HI)
        out.append(_f("P-BOP", P, "Full-mouth bleeding score", f"{bop:g} %", b, {
            LO: "Gingival health; no active inflammation.",
            MOD: "Localised inflammation: complete supportive therapy and re-score before surgery.",
            HI: "Generalised inflammation: complete periodontal therapy and achieve stability before implant surgery.",
        }[b]))

    stage, grade = af.get("perio_stage"), af.get("perio_grade")
    if stage == "No periodontitis":
        out.append(_f("P-PSG", P, "Periodontitis", "None", LO, "No periodontal contraindication."))
    elif stage:
        val = stage + (f", {grade}" if grade else "")
        if grade == "Grade C":
            out.append(_f("P-PSG", P, "Periodontitis", val, HI,
                          "Rapid progression: defer implants until periodontitis is treated and stable; strict supportive recall afterwards."))
        else:
            sev = stage in ("Stage III", "Stage IV")
            out.append(_f("P-PSG", P, "Periodontitis", val, MOD,
                          ("Complete periodontal therapy and confirm stability (no pockets ≥ 5 mm with bleeding) before placement; 3-monthly peri-implant recall."
                           if sev else "Treat and stabilise before placement; higher peri-implantitis risk — closer recall.")))

    brx = af.get("bruxism")
    if brx == "None":
        out.append(_f("F-BRX", O, "Bruxism", "Not present", LO, "Standard occlusal design."))
    elif brx in ("Possible", "Probable"):
        out.append(_f("F-BRX", O, "Bruxism", brx, MOD,
                      "Narrow occlusal table, shallow cusps, light centric contacts and a night guard; avoid cantilevers where possible."))
    elif brx == "Definite":
        out.append(_f("F-BRX", O, "Bruxism", "Definite", HI,
                      "Increase implant number / diameter, splint units, metal-reinforced or monolithic restorations, night guard; avoid immediate loading."))

    if mod == "multiple":
        iid = _num(af.get("inter_implant_mm"))
        if iid is not None:
            b = _band3(iid, 3, 2)
            out.append(_f("M-IID", O, "Inter-implant distance", f"{iid:g} mm", b, {
                LO: "Inter-implant crest and papilla preserved.",
                MOD: "Below 3 mm the inter-implant crest resorbs: re-space the fixtures or replace one with a pontic.",
                HI: "Implants too close: re-plan positions or reduce the implant number — crestal bone loss and no papilla expected.",
            }[b]))

    if mod in ARCH_MODS:
        dex = af.get("dexterity")
        if dex:
            b = {"Good": LO, "Limited": MOD, "Poor": HI}[dex]
            out.append(_f("F-DEX", FA, "Hygiene capability / dexterity", dex, b, {
                LO: "Fixed design with standard cleaning access is appropriate.",
                MOD: "Design for cleanability (convex intaglio, wide embrasures, interdental brushes) and train the patient / carer.",
                HI: "Prefer a removable or highly cleanable design; involve a carer and shorten the recall interval.",
            }[b]))
        aps = _num(af.get("ap_spread_mm"))
        if aps is not None:
            b = _band3(aps, 10, 6)
            out.append(_f("F-APS", FA, "Antero-posterior spread", f"{aps:g} mm", b, {
                LO: "Distal cantilever up to ~1.5× spread (mandible) / ~1× (maxilla).",
                MOD: "Limited spread: shorten the cantilever or tilt the distal implants further back.",
                HI: "Spread too small for a cantilevered fixed prosthesis: add posterior / pterygoid implants or eliminate the cantilever.",
            }[b]))
    if mod in ("full_arch_fixed", "overdenture"):
        lip = af.get("lip_support")
        if lip == "Adequate without flange":
            out.append(_f("F-LIP", FA, "Lip support", "Adequate without flange", LO, "Fixed prosthesis without a flange is possible."))
        elif lip:
            out.append(_f("F-LIP", FA, "Lip support", "Deficient — flange required", MOD,
                          "Lip support comes from the flange: fixed design needs a buccal pink contour with designed-in cleanability, otherwise a removable flange."))
        trl = af.get("transition_line")
        if trl == "Hidden at full smile":
            out.append(_f("F-TRL", FA, "Transition line", "Hidden at full smile", LO, "Prosthesis–mucosa junction concealed; no alveolar reduction needed for esthetics."))
        elif trl:
            out.append(_f("F-TRL", FA, "Transition line", "Visible at full smile", MOD,
                          "Plan alveolar reduction to move the junction above the smile line and transfer it with a reduction guide."))

    if mod in SITE_MODS:
        for t in teeth:
            ian = _num(site_value(proc, t, "ian_mm"))
            if ian is not None and "ian_mm" in site_fields(t):
                b = _band3(ian, 3, 2)
                out.append(_f("S-IAN", S, "Clearance to the inferior alveolar canal", f"{ian:g} mm", b, {
                    LO: "Safe margin for the planned length.",
                    MOD: "Little margin: shorter implant, depth-stop drills and guided surgery; allow for drill-tip overshoot.",
                    HI: "Less than 2 mm: shorter implant or re-plan position — risk of nerve injury.",
                }[b], t))
            rbh = _num(site_value(proc, t, "rbh_mm"))
            if rbh is not None and "rbh_mm" in site_fields(t):
                b = _band3(rbh, 8, 5)
                out.append(_f("S-RBH", S, "Residual bone below the sinus", f"{rbh:g} mm", b, {
                    LO: "Standard-length implant without sinus augmentation.",
                    MOD: "Short implant or transcrestal sinus elevation with simultaneous placement.",
                    HI: "Lateral-window sinus augmentation; staged placement if primary stability cannot be achieved.",
                }[b], t))
            bbt = _num(site_value(proc, t, "buccal_mm"))
            if bbt is not None and "buccal_mm" in site_fields(t):
                b = LO if bbt >= 2 else (MOD if bbt > 1 else HI)
                out.append(_f("S-BBT", S, "Buccal plate thickness", f"{bbt:g} mm", b, {
                    LO: "Buccal plate likely to remain stable.",
                    MOD: "Palatal implant position with a buccal gap graft; consider contour augmentation.",
                    HI: "Thin plate will resorb: palatal position, gap graft and connective-tissue graft, or early (type 2) placement.",
                }[b], t))
            srp = site_value(proc, t, "sagittal")
            if srp in SAGITTAL and "sagittal" in site_fields(t):
                b = {"Class I": LO, "Class II": MOD, "Class III": MOD, "Class IV": HI}[srp]
                out.append(_f("S-SRP", S, "Sagittal root position", srp, b, {
                    LO: "Root against the buccal plate with palatal bone: favourable for immediate placement.",
                    MOD: "Limited palatal bone for anchorage: guided placement and careful primary-stability check; immediate placement only with adequate apical bone.",
                    HI: "Bone deficient both buccally and palatally: immediate placement not advised — staged augmentation.",
                }[b], t))
    return out
