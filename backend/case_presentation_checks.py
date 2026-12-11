"""Planning checks for the case presentations (spec §6.5).

Each check compares a recorded Phase 1 measurement with a working range and
returns OK, Borderline, Review or "Check on CBCT". The ranges are teaching
defaults an institution can override (app_settings `_id: case_presentation_ranges`).
They are prompts for discussion, never limits: nothing here blocks anything.
"""
from __future__ import annotations

from typing import Any, Dict, List, Optional

DEFAULT_RANGES = {
    "bucco_lingual_margin_each_side": 1.5,   # bone width >= D + 2 x 1.5
    "vital_structure_safety": 2.0,           # bone height >= L + 2
    "tooth_implant_distance": 1.5,           # mesio-distal space >= D + 2 x 1.5
    "implant_implant_distance": 3.0,         # reminder only
    "crown_height_space_min": 7.0,           # screw-retained single crown
    "borderline_band": 0.5,                  # within 0.5 mm above the limit = borderline
}

OK, BORDERLINE, REVIEW, INFO = "OK", "Borderline", "Review", "Check on CBCT"


def _num(v: Any) -> Optional[float]:
    try:
        f = float(str(v).replace("mm", "").strip())
        return f if f > 0 else None
    except (TypeError, ValueError):
        return None


def _grade(value: float, required: float, band: float) -> str:
    margin = value - required
    if margin < 0:
        return REVIEW
    if margin < band:
        return BORDERLINE
    return OK


def site_checks(plan: Dict[str, Any], site: Dict[str, Any], meas: Dict[str, Any],
                ranges: Optional[Dict[str, float]] = None) -> List[Dict[str, Any]]:
    """Checks for one implant_plans[] item. `site` = site_plan entry, `meas` = edentulous_site_measurements entry."""
    r = {**DEFAULT_RANGES, **(ranges or {})}
    band = r["borderline_band"]
    pos = str(plan.get("position") or "")
    d, l = _num(plan.get("diameter")), _num(plan.get("length"))
    out: List[Dict[str, Any]] = []
    if not d or not l:
        return out
    w = _num(plan.get("bone_width"))
    if w:
        req = d + 2 * r["bucco_lingual_margin_each_side"]
        label = "Socket width" if (site or {}).get("site_type") in ("immediate", "pet") else "Bone width"
        out.append({"site": pos, "check": f"{label} vs Ø{d:.1f}", "measured": f"{w:.1f} mm", "needed": f"≥ {req:.1f} mm",
                    "rule": f"{r['bucco_lingual_margin_each_side']:g} mm bone each side of the implant",
                    "result": _grade(w, req, band)})
    h = _num(plan.get("bone_height"))
    if h:
        req = l + r["vital_structure_safety"]
        out.append({"site": pos, "check": f"Bone height vs {l:g} mm length", "measured": f"{h:.1f} mm", "needed": f"≥ {req:.1f} mm",
                    "rule": f"{r['vital_structure_safety']:g} mm short of the vital structure",
                    "result": _grade(h, req, band)})
    md = _num((meas or {}).get("md"))
    if md:
        req = d + 2 * r["tooth_implant_distance"]
        out.append({"site": pos, "check": f"Mesio-distal space vs Ø{d:.1f}", "measured": f"{md:.1f} mm", "needed": f"≥ {req:.1f} mm",
                    "rule": f"{r['tooth_implant_distance']:g} mm to each adjacent tooth", "result": _grade(md, req, band)})
    oc = _num((meas or {}).get("oc"))
    if oc:
        req = r["crown_height_space_min"]
        out.append({"site": pos, "check": "Crown-height space", "measured": f"{oc:.1f} mm", "needed": f"≥ {req:.1f} mm",
                    "rule": "screw-retained crown", "result": _grade(oc, req, band)})
    return out


def adjacency_reminders(plans: List[Dict[str, Any]], ranges: Optional[Dict[str, float]] = None) -> List[Dict[str, Any]]:
    r = {**DEFAULT_RANGES, **(ranges or {})}
    teeth = sorted({str(p.get("position")) for p in plans if str(p.get("position") or "").isdigit()}, key=int)
    out = []
    for a, b in zip(teeth, teeth[1:]):
        if a[0] == b[0] and abs(int(a) - int(b)) == 1:
            out.append({"site": f"{a}–{b}", "check": "Implant-implant distance", "measured": "Not measured in Phase 1",
                        "needed": f"≥ {r['implant_implant_distance']:g} mm", "rule": "between implant shoulders", "result": INFO})
    return out


def selection_guide_checks(plan: Dict[str, Any], site: Dict[str, Any], sheet: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Fit with the manufacturer's selection guide, where an imported data sheet has one."""
    out = []
    guide = (sheet or {}).get("selection_guide") or []
    line = (sheet or {}).get("line")
    for row in guide:
        crit, item, val = row.get("criterion", ""), row.get("item", ""), row.get("value", "")
        applies = (crit == "Bone" and item == plan.get("bone_type")) or \
                  (crit.startswith("Immediate") and (site or {}).get("site_type") in ("immediate", "pet"))
        if not applies or not val:
            continue
        res = OK if "Recommended" in val else (BORDERLINE if "Both" in val else REVIEW)
        better = [k for k, v in (row.get("others") or {}).items() if "Recommended" in str(v)]
        what = "immediate placement" if crit.startswith("Immediate") else f"bone {item}"
        say = (f"Site {plan.get('position')} — {what}: the manufacturer's selection guide rates {line} {val}"
               + (f" and {', '.join(better)} Recommended (○)." if better and res != OK else "."))
        out.append({"site": str(plan.get("position")), "check": f"Selection guide: {what}", "measured": f"{line}: {val}",
                    "needed": "Recommended (○)", "rule": (f"{', '.join(better)} rated Recommended" if better and res != OK else "manufacturer selection guide"),
                    "result": res, "say": say})
    return out
