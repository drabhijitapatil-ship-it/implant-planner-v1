"""Implanr Tutor — deterministic rulebook engine, Phases 1–5 (spec v2.1 §5).

Ported line by line from the reference prototype (prototypes/implanr-tutor/src/rules.js).
`evaluate(phase, site, decision, rulebook, library, additional)` is a pure function:
the model never evaluates a rule, and every threshold comes from the rule's
parameters, the implant library or a known additional-data key.

Statuses: pass | flag | fail | na | missing_data. A missing input never raises and
never guesses: the rule returns `missing_data` and names what to record.

`site` is one implant site in the record shape the prototype uses (history, site,
imaging, measures, p2…p5). `adapter.build_sites` builds it from a real case.
Differences from the prototype, all of which only apply when a value is absent or
the app records it differently, are marked "app:" below. With complete inputs the
output is identical to the prototype (tests/test_tutor_engine_dec2026.py).
"""
from __future__ import annotations

import math
import re
from typing import Any, Dict, List, Optional

PROSTHESIS_LABEL = {
    "screw_implant_level": "Screw-retained crown, implant level (Ti-base)",
    "screw_abutment_level": "Screw-retained crown, abutment level",
    "cement": "Cement-retained crown",
}
AUG_LABEL = {"none": "None", "gbr_simultaneous": "GBR, simultaneous", "gbr_staged": "GBR, staged",
             "sinus_lateral": "Sinus floor elevation, lateral", "sinus_transcrestal": "Sinus floor elevation, transcrestal"}
TIMING_LABEL = {"late": "Late placement in a healed ridge (Type 4)", "early": "Early placement (Type 2/3)",
                "immediate": "Immediate placement (Type 1)"}
LOADING_LABEL = {"immediate": "Immediate (within 1 week)", "early": "Early (1 week to 2 months)",
                 "conventional": "Conventional (after 2 months)"}
ABX_LABEL = {"none": "None", "single_preop": "Single preoperative dose", "multi_day": "Multi-day course"}
SOFT_LABEL = {"none": "None", "fgg_km": "Free gingival graft (keratinized mucosa)",
              "ctg_thickness": "Connective tissue graft (thickness)"}
DIAG_LABEL = {"health": "Peri-implant health", "mucositis": "Peri-implant mucositis", "peri_implantitis": "Peri-implantitis"}
MGMT_LABEL = {"spc_only": "Supportive care only", "ohi_pmpr": "Oral hygiene + professional mechanical plaque removal",
              "nonsurgical_reeval": "Non-surgical therapy, then re-evaluate", "surgical_now": "Surgical therapy now",
              "explant": "Explantation"}
MATERIAL_LABEL = {"zirconia_mono": "Monolithic zirconia", "metal_ceramic": "Metal-ceramic",
                  "lithium_disilicate": "Lithium disilicate on Ti-base"}
YESNO = {"yes": "Yes", "no": "No"}
PROCEED_LABEL = {"load_now": "Proceed to loading / definitive impression", "wait": "Wait and reassess"}

NERVE = ("ian_canal", "mental_foramen")


# ── number formatting identical to the prototype ─────────────────────────────
def r2(n: float) -> float:
    return math.floor(n * 100 + 0.5) / 100 if n >= 0 else -math.floor(-n * 100 + 0.5) / 100


def fmt(n: float) -> str:
    v = r2(float(n))
    return f"{v:.1f}" if float(v * 10).is_integer() else f"{v:.2f}"


def js(n: Any) -> str:
    """How JavaScript prints a number inside a template string."""
    if n is None:
        return "null"
    if isinstance(n, bool):
        return "true" if n else "false"
    if isinstance(n, (int, float)):
        f = float(n)
        if f.is_integer():
            return str(int(f))
        return repr(f)
    return str(n)


def num(v: Any) -> Optional[float]:
    """Coerce app values ("8.5", "8.5 mm", 8) to float; None when absent or unreadable."""
    if v is None or isinstance(v, bool):
        return None
    if isinstance(v, (int, float)):
        return float(v)
    m = re.search(r"-?\d+(?:\.\d+)?", str(v))
    return float(m.group(0)) if m else None


# ── library helpers ─────────────────────────────────────────────────────────
def find_fixture(library: Dict[str, Any], system: Any, d: Any, l: Any) -> Optional[Dict[str, Any]]:
    D, L = num(d), num(l)
    for f in library.get("fixtures") or []:
        if f.get("sys") == system and f.get("d") == D and f.get("l") == L:
            return f
    return None


def nearest_fixtures(library: Dict[str, Any], system: Any, d: Any, l: Any, n: int = 4) -> List[Dict[str, Any]]:
    D, L = num(d) or 0.0, num(l) or 0.0
    cand = [f for f in library.get("fixtures") or [] if f.get("sys") == system]
    cand.sort(key=lambda f: abs(f["d"] - D) * 2 + abs(f["l"] - L))
    out: List[Dict[str, Any]] = []
    for f in cand:
        if not any(g["d"] == f["d"] and g["l"] == f["l"] for g in out):
            out.append(f)
    return out[:n]


def add_val(additional: List[Dict[str, Any]], key: str, max_phase: Optional[int] = None,
            site: Optional[str] = None) -> Optional[str]:
    """Latest additional-data value for a known key, up to `max_phase`.
    app: an item may be tied to one implant site; items without a site apply to every site."""
    rows = [a for a in (additional or []) if a.get("key") == key
            and (max_phase is None or (a.get("phase") or 0) <= max_phase)
            and (site is None or not a.get("site") or str(a.get("site")) == str(site))]
    return str(rows[-1].get("value")).strip() if rows else None


def _lbl(table: Dict[str, str], key: Any, fallback: str = "None") -> str:
    return table.get(key) or (str(key) if key else fallback)


# ── the engine ──────────────────────────────────────────────────────────────
def evaluate(phase: int, c: Dict[str, Any], d: Dict[str, Any], rulebook: Dict[str, Any],
             library: Dict[str, Any], additional: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    R = {r["id"]: r for r in rulebook["rules"]}
    disabled = {r["id"] for r in rulebook["rules"] if r.get("enabled") is False}
    out: List[Dict[str, Any]] = []
    d = d or {}
    site_id = c.get("fdi")

    def push(rid: str, status: str, value: str, detail: str, extra: Optional[Dict[str, Any]] = None) -> None:
        if rid not in R or rid in disabled:
            return
        r = R[rid]
        extra = dict(extra or {})
        if status in ("pass", "na"):
            sev = "none"
        else:
            sev = extra.get("severity") or ("major" if status == "missing_data" else r["severity"])
        row = {"rule_id": rid, "name": r["name"], "status": status, "severity": sev, "value": value,
               "detail": detail, "sources": r["sources"]}
        row.update(extra)
        row["severity"] = sev
        out.append(row)

    def P(rid: str) -> Dict[str, Any]:
        return R[rid]["params"]

    m = c.get("measures") or {}
    h = c.get("history") or {}
    s = c.get("site") or {}

    def heavy_smoker(limit: float) -> bool:
        spd = h.get("smoking_per_day")
        if spd is not None:
            return spd > limit
        return bool(h.get("smoking_heavy"))  # app: smoking is recorded as No / Light (<10/day) / Heavy (>10/day)

    def smoking_text() -> str:
        spd = h.get("smoking_per_day")
        return f"{js(spd)}/day" if spd is not None else "Heavy (>10/day)"

    if phase == 1:
        D, L = num(d.get("diameter")), num(d.get("length"))
        aug = d.get("augmentation") or "none"
        lm = m.get("landmark")
        hl = num(m.get("height_to_landmark_mm"))
        # R01 nerve
        if lm in NERVE:
            mn = P("P1-R01")["min_margin_mm"]
            if hl is None or L is None:
                push("P1-R01", "missing_data", "Not recorded",
                     "Bone height to the nerve or implant length not recorded; measure it on the CBCT.")
            else:
                margin = hl - L
                if margin >= mn:
                    push("P1-R01", "pass", f"{fmt(margin)} mm margin",
                         f"{fmt(hl)} − {fmt(L)} = {fmt(margin)} mm; minimum {fmt(mn)} mm.")
                else:
                    push("P1-R01", "fail", f"{fmt(margin)} mm margin",
                         f"{fmt(hl)} − {fmt(L)} = {fmt(margin)} mm; minimum {fmt(mn)} mm. Longest length that meets the rule: {fmt(hl - mn)} mm.",
                         {"max_length_mm": r2(hl - mn)})
        else:
            push("P1-R01", "na", "—", "No nerve landmark at this site.")
        # R02 anterior loop
        if lm == "mental_foramen":
            v = add_val(additional, "anterior_loop_excluded", 1, site_id)
            if v is None:
                push("P1-R02", "missing_data", "Not recorded",
                     "No record of anterior loop assessment. Add it to additional data (anterior_loop_excluded).")
            elif re.match(r"^y", v, re.I):
                push("P1-R02", "pass", "Excluded", "Anterior loop excluded on CBCT.")
            else:
                push("P1-R02", "flag", "Loop present",
                     "An anterior loop is present or not excluded; confirm the implant is distal to it or account for its length.",
                     {"severity": "major"})
        else:
            push("P1-R02", "na", "—", "Not a mental-foramen site.")
        # R03 sinus / nasal floor
        if lm in ("sinus_floor", "nasal_floor"):
            if hl is None or L is None:
                push("P1-R03", "missing_data", "Not recorded", "Residual bone height or implant length not recorded.")
            else:
                deficit = L - hl
                sinus_aug = aug in ("sinus_lateral", "sinus_transcrestal")
                if deficit <= 0:
                    push("P1-R03", "pass", f"{fmt(hl)} mm available", f"Implant {fmt(L)} mm fits within {fmt(hl)} mm.")
                elif sinus_aug and lm == "sinus_floor":
                    push("P1-R03", "flag", f"needs {fmt(deficit)} mm gain",
                         f"Implant exceeds residual height by {fmt(deficit)} mm; {AUG_LABEL[aug].lower()} planned. Check the approach suits the gain.",
                         {"severity": "minor"})
                else:
                    push("P1-R03", "fail", f"{fmt(deficit)} mm short",
                         f"Implant {fmt(L)} mm exceeds {fmt(hl)} mm residual height by {fmt(deficit)} mm with no elevation planned.")
        else:
            push("P1-R03", "na", "—", "No sinus or nasal floor landmark.")
        # R04 ridge width
        p = P("P1-R04")
        rw = num(m.get("ridge_width_mm"))
        if rw is None or D is None:
            push("P1-R04", "missing_data", "Not recorded", "Ridge width or implant diameter not recorded.")
        else:
            need = D + p["facial_min_mm"] + p["lingual_min_mm"]
            deficit = need - rw
            gbr = aug in ("gbr_simultaneous", "gbr_staged")
            if deficit <= 0.0001:
                push("P1-R04", "pass", f"{fmt(rw)} ≥ {fmt(need)} mm",
                     f"Needs {fmt(D)} + {fmt(p['facial_min_mm'])} + {fmt(p['lingual_min_mm'])} = {fmt(need)} mm.")
            elif gbr:
                push("P1-R04", "flag", f"{fmt(deficit)} mm deficit, GBR planned",
                     f"Needs {fmt(need)} mm; ridge {fmt(rw)} mm. {AUG_LABEL[aug]} planned.", {"severity": "minor"})
            else:
                push("P1-R04", "fail", f"{fmt(deficit)} mm deficit",
                     f"Needs {fmt(D)} + {fmt(p['facial_min_mm'])} + {fmt(p['lingual_min_mm'])} = {fmt(need)} mm; ridge {fmt(rw)} mm; no GBR planned.")
        # R05 implant to adjacent tooth
        mn = P("P1-R05")["min_mm"]
        md = num(m.get("mesiodistal_mm"))
        if c.get("adjacent_teeth") is False:
            push("P1-R05", "na", "—", "No natural tooth next to this implant.")  # app: full-arch / adjacent implants
        elif md is None or D is None:
            push("P1-R05", "missing_data", "Not recorded", "Mesiodistal space not recorded for this site.")
        else:
            side = (md - D) / 2
            if side >= mn:
                push("P1-R05", "pass", f"{fmt(side)} mm each side", f"({fmt(md)} − {fmt(D)}) ÷ 2 = {fmt(side)} mm; minimum {fmt(mn)} mm.")
            else:
                push("P1-R05", "fail", f"{fmt(side)} mm each side",
                     f"({fmt(md)} − {fmt(D)}) ÷ 2 = {fmt(side)} mm; minimum {fmt(mn)} mm. Widest diameter that meets it: {fmt(md - 2 * mn)} mm.")
        # R06 implant to implant (app: multiple adjacent implants)
        if not c.get("adjacent_implant"):
            push("P1-R06", "na", "—", "Single-implant case." if not c.get("multi_implant") else "No implant at an adjacent site.")
        else:
            mn6 = P("P1-R06")["min_mm"]
            iv = num(add_val(additional, "inter_implant_distance_mm", 1, site_id))
            if iv is None:
                push("P1-R06", "flag", "Not measured",
                     f"Implant planned at an adjacent site ({c['adjacent_implant']}); measure the distance between implant shoulders on the plan (department default {fmt(mn6)} mm) and record inter_implant_distance_mm.")
            elif iv >= mn6:
                push("P1-R06", "pass", f"{fmt(iv)} mm", f"{fmt(iv)} mm between shoulders; department default {fmt(mn6)} mm.")
            else:
                push("P1-R06", "flag", f"{fmt(iv)} mm", f"{fmt(iv)} mm between shoulders, under the department default {fmt(mn6)} mm; E13 found no optimal distance can be defined.")
        # R07 restorative space
        p = P("P1-R07")
        chs = num(m.get("crown_height_space_mm"))
        t = d.get("prosthesis")
        if t == "screw_implant_level":
            mn7, ideal = p["screw_implant_level_min"], p["screw_implant_level_ideal"]
        elif t == "screw_abutment_level":
            mn7 = ideal = p["screw_abutment_level_min"]
        else:
            mn7, ideal = p["cement_min"], p["cement_ideal"]
        plabel = PROSTHESIS_LABEL.get(t, "The planned prosthesis")
        if chs is None:
            push("P1-R07", "missing_data", "Not recorded", "Crown height space not recorded for this site.")
        elif chs < mn7:
            push("P1-R07", "fail", f"{fmt(chs)} < {fmt(mn7)} mm", f"{plabel} needs at least {fmt(mn7)} mm; available {fmt(chs)} mm.")
        elif chs < ideal:
            push("P1-R07", "flag", f"{fmt(chs)} mm (ideal {fmt(ideal)})",
                 f"{plabel}: meets the minimum {fmt(mn7)} mm but below {fmt(ideal)} mm.", {"severity": "minor"})
        else:
            push("P1-R07", "pass", f"{fmt(chs)} mm",
                 f"{plabel} needs {fmt(mn7)}{('–' + fmt(ideal)) if ideal > mn7 else ''} mm; available {fmt(chs)} mm.")
        # R08 CBCT
        if (c.get("imaging") or {}).get("cbct"):
            push("P1-R08", "pass", "On record", "CBCT of the site is on record.")
        else:
            push("P1-R08", "fail", "Missing", "No CBCT of the site on record.")
        # R09 library
        if library.get("mode") == "app" and not library.get("fixtures_for_system", {}).get(d.get("system")):
            push("P1-R09", "missing_data", "Library has no sizes",
                 f"The implant library holds no sizes for {d.get('system') or 'this system'}; ask the In-Charge to load them.")
        else:
            f = find_fixture(library, d.get("system"), D, L)
            if not f:
                near = ", ".join(f"{js(x['d'])} × {js(x['l'])}" for x in nearest_fixtures(library, d.get("system"), D, L, 4))
                push("P1-R09", "fail", "Not in library",
                     f"{d.get('system')} {fmt(D or 0)} × {fmt(L or 0)} mm is not in the catalogue. Nearest: {near}.")
            elif re.search("anterior", f.get("note") or "", re.I) and not str(s.get("region") or "").startswith("anterior"):
                push("P1-R09", "fail", "Restricted",
                     f"{f['code']}: manufacturer note \"{f['note']}\", but the site is {str(s.get('region_label') or '').lower()}.")
            else:
                push("P1-R09", "pass", f.get("code") or "In library",
                     f"{d.get('system')} {fmt(D)} × {fmt(L)} mm found ({f.get('code') or 'library'}{('; ' + f['note']) if f.get('note') else ''}).")
        # R10 medical and medication
        p = P("P1-R10")
        items: List[str] = []
        sev: Optional[str] = None
        if h.get("antiresorptive") == "iv_high_dose":
            items.append("High-dose antiresorptive therapy: high MRONJ risk [E24, E23]")
            sev = "critical"
        elif h.get("antiresorptive"):
            items.append("Low-dose oral antiresorptive: MRONJ risk assessment and documented consent [E24]; survival high in osteoporosis patients [E23]")
            sev = sev or "major"
        if heavy_smoker(p["smoking_flag_per_day"]):
            items.append(f"Smokes {smoking_text()}: higher early failure [E20]; cessation advice")
            sev = sev if sev == "critical" else "major"
        hb = add_val(additional, "hba1c_percent", 1)
        if hb is not None and num(hb) is not None and num(hb) > p["hba1c_flag_percent"]:
            items.append(f"HbA1c {hb}% above {js(p['hba1c_flag_percent'])}% (department default): glycaemic control [E21, E04]")
            sev = sev if sev == "critical" else "major"
        meds = " ".join(h.get("medications") or []).lower()
        if re.search(r"ppi|prazole", meds):
            items.append("Prolonged PPI use: associated with more failure or bone loss [E22]")
            sev = sev or "minor"
        if re.search(r"ssri|sertraline|fluoxetine|escitalopram|paroxetine", meds):
            items.append("SSRI use: associated with more failure [E22]")
            sev = sev or "minor"
        if re.search(r"warfarin|apixaban|rivaroxaban|dabigatran|anticoag", meds):
            items.append("Anticoagulant: associated with more failure; bleeding plan [E22]")
            sev = sev or "minor"
        if h.get("radiotherapy"):  # app: head-and-neck radiotherapy is recorded in the medical assessment
            items.append("Head-and-neck radiotherapy: lower implant survival [E23]")
            sev = sev if sev == "critical" else "major"
        if h.get("diabetes") and hb is None:  # app: diabetic without an HbA1c value
            items.append(f"Diabetes recorded ({h['diabetes'].lower()}) without an HbA1c value; record hba1c_percent [E21]")
            sev = sev if sev == "critical" else "major"
        if not items:
            push("P1-R10", "pass", "No flags", "No medical or medication risk flags." + (f" HbA1c {hb}% noted." if hb is not None else ""))
        else:
            push("P1-R10", "flag", f"{len(items)} flag{'s' if len(items) > 1 else ''}", "; ".join(items) + ".",
                 {"severity": sev, "items": items})
        # R11 placement and loading plan
        t = d.get("timing") or "late"
        ld = d.get("loading_plan") or "conventional"
        if t == "immediate" or ld == "immediate":
            prob = []
            if t == "immediate" and s.get("facial_wall_intact") is False:
                prob.append("facial wall not intact")
            if s.get("phenotype") == "Thin":
                prob.append("thin phenotype")
            if prob:
                push("P1-R11", "fail", "Unfavourable site",
                     f"{TIMING_LABEL.get(t, t)} / {LOADING_LABEL.get(ld, ld)} planned with {' and '.join(prob)}.")
            elif t == "immediate" and s.get("facial_wall_intact") is None:
                push("P1-R11", "missing_data", "Facial wall not recorded",
                     "Immediate placement planned but the facial (buccal) wall of the socket is not recorded.")
            else:
                push("P1-R11", "flag", "Conditional",
                     "Immediate protocol planned; it depends on primary stability recorded at surgery (Phase 2).", {"severity": "minor"})
        else:
            push("P1-R11", "pass", f"{t} / {ld}", f"{TIMING_LABEL.get(t, t)}; {LOADING_LABEL.get(ld, ld)} loading.")
        # R12 soft tissue
        p = P("P1-R12")
        km, mt = num(s.get("km_width_mm")), num(s.get("mucosal_thickness_mm"))
        prob = []
        unknown = []
        if km is None and s.get("km_category") == "below":  # app: recorded as a category, not mm
            prob.append(f"keratinized mucosa recorded as '{s.get('km_text')}'")
        elif km is None and s.get("km_category") != "adequate":
            unknown.append("keratinized mucosa width")
        elif km is not None and km < p["km_min_mm"]:
            prob.append(f"keratinized mucosa {fmt(km)} mm")
        if s.get("esthetic_zone"):
            if mt is None and s.get("mt_category") == "below":
                prob.append(f"mucosal thickness recorded as '{s.get('mt_text')}' in the esthetic zone")
            elif mt is None and s.get("mt_category") != "adequate":
                unknown.append("mucosal thickness")
            elif mt is not None and mt < p["mt_min_mm"]:
                prob.append(f"mucosal thickness {fmt(mt)} mm in the esthetic zone")
        soft = d.get("soft_tissue_plan")
        if not prob and unknown:
            push("P1-R12", "flag", "Not measured",
                 f"{' and '.join(unknown).capitalize()} not recorded in mm; record km_width_mm{' and mucosal_thickness_mm' if 'mucosal thickness' in unknown else ''}.",
                 {"severity": "minor"})
        elif not prob:
            kmt = f"{fmt(km)} mm" if km is not None else f"recorded as '{s.get('km_text')}'"
            mtt = f"{fmt(mt)} mm" if mt is not None else (f"recorded as '{s.get('mt_text')}'" if s.get("mt_text") else "not recorded")
            if km is not None and mt is not None:
                push("P1-R12", "pass", "Adequate", f"Keratinized mucosa {fmt(km)} mm; thickness {fmt(mt)} mm.")
            else:
                push("P1-R12", "pass", "Adequate", f"Keratinized mucosa {kmt}; thickness {mtt}.")
        elif soft and soft != "none":
            push("P1-R12", "pass", "Plan recorded", f"{'; '.join(prob)}; plan: {SOFT_LABEL.get(soft, soft)}.")
        else:
            push("P1-R12", "flag", f"{len(prob)} issue{'s' if len(prob) > 1 else ''}", "; ".join(prob) + "; no soft-tissue plan recorded.")
        # R13 periodontal
        ps = add_val(additional, "periodontal_status", 1) or h.get("periodontal_status") or ""
        if re.search(r"untreated|active", ps, re.I):
            push("P1-R13", "fail", ps, "Active or untreated periodontitis recorded.")
        else:
            push("P1-R13", "pass", ps or "Not recorded", "No active periodontitis recorded." if ps else "Periodontal status not recorded.")

    if phase == 2:
        p2 = c.get("p2") or {}
        it, isq = num(p2.get("insertion_torque_ncm")), num(p2.get("isq"))
        it_s, isq_s = js(p2.get("insertion_torque_ncm")), js(p2.get("isq"))
        # R01 stability vs loading
        p = P("P2-R01")
        if d.get("loading") == "immediate":
            if it is None or isq is None:
                push("P2-R01", "missing_data", "Not recorded", "Insertion torque or ISQ missing.")
            elif it >= p["it_min_ncm"] and isq >= p["isq_min"]:
                push("P2-R01", "pass", f"{it_s} Ncm · ISQ {isq_s}", f"Meets ≥ {js(p['it_min_ncm'])} Ncm and ISQ ≥ {js(p['isq_min'])}.")
            else:
                push("P2-R01", "fail", f"{it_s} Ncm · ISQ {isq_s}",
                     f"Immediate loading chosen, but the department requires ≥ {js(p['it_min_ncm'])} Ncm and ISQ ≥ {js(p['isq_min'])}.")
        else:
            lab = LOADING_LABEL.get(d.get("loading")) or d.get("loading") or "—"
            push("P2-R01", "pass", lab, f"{LOADING_LABEL.get(d.get('loading'), js(d.get('loading')))} chosen with {it_s} Ncm and ISQ {isq_s}.")
        # R02 buccal wall
        mn = P("P2-R02")["min_mm"]
        bw = num(p2.get("buccal_bone_after_osteotomy_mm"))
        deh = bool(p2.get("dehiscence"))
        if bw is None:
            push("P2-R02", "missing_data", "Not recorded", "Buccal wall thickness not recorded.")
        elif bw >= mn and not deh:
            push("P2-R02", "pass", f"{fmt(bw)} mm", f"Buccal wall {fmt(bw)} mm ≥ {fmt(mn)} mm.")
        elif d.get("contour_gbr") == "yes":
            push("P2-R02", "pass", f"{fmt(bw)} mm + GBR", f"Buccal wall {fmt(bw)} mm{' with dehiscence' if deh else ''}; contour augmentation chosen.")
        else:
            push("P2-R02", "fail", f"{fmt(bw)} mm{', dehiscence' if deh else ''}",
                 f"Buccal wall under {fmt(mn)} mm{' with a dehiscence' if deh else ''} and no contour augmentation chosen.")
        # R03 antibiotics
        a = d.get("antibiotic")
        if a == "single_preop":
            push("P2-R03", "pass", ABX_LABEL[a], "Single preoperative dose, as supported by E25.")
        elif a == "multi_day":
            push("P2-R03", "flag", ABX_LABEL[a], "Multi-day course: no shown benefit over a single dose in placement without augmentation; resistance concern.")
        else:
            push("P2-R03", "flag", ABX_LABEL.get(a) or "None", "No prophylaxis: E25 found it probably reduces early failure in placement without augmentation.")
        # R04 record complete
        miss = []
        if it is None:
            miss.append("insertion torque")
        if isq is None:
            miss.append("ISQ")
        if bw is None:
            miss.append("buccal wall")
        if miss:
            push("P2-R04", "missing_data", f"{len(miss)} missing", "Missing: " + ", ".join(miss) + ".")
        else:
            push("P2-R04", "pass", "Complete", "Insertion torque, ISQ and buccal wall recorded.")
        # R05 placed fixture re-check
        pl = p2.get("placed") or {}
        pd_, pl_ = num(pl.get("d")), num(pl.get("l"))
        hl = num(m.get("height_to_landmark_mm"))
        if pd_ is None or pl_ is None:
            push("P2-R05", "missing_data", "Not recorded", "Placed implant diameter or length not recorded.")
        else:
            no_sizes = library.get("mode") == "app" and not library.get("fixtures_for_system", {}).get(pl.get("system"))
            f = None if no_sizes else find_fixture(library, pl.get("system"), pd_, pl_)
            probs = []
            if not f and not no_sizes:
                probs.append(f"{pl.get('system')} {js(pl.get('d'))} × {js(pl.get('l'))} not in library")
            if m.get("landmark") in NERVE and hl is not None and hl - pl_ < P("P1-R01")["min_margin_mm"]:
                probs.append(f"nerve margin {fmt(hl - pl_)} mm")
            if m.get("landmark") == "sinus_floor" and hl is not None and pl_ > hl and not c.get("sinus_elevated"):
                probs.append("length exceeds residual height")
            if probs:
                push("P2-R05", "fail", f"{len(probs)} issue{'s' if len(probs) > 1 else ''}", "; ".join(probs) + ".")
            else:
                code = (f or {}).get("code") or "Placed"
                push("P2-R05", "pass", code, f"Placed {pl.get('system')} {fmt(pd_)} × {fmt(pl_)} mm ({code}) meets the nerve and sinus rules.")
        # R06 smoking
        if heavy_smoker(P("P2-R06")["per_day"]):
            if d.get("smoking_advice") == "yes":
                push("P2-R06", "pass", "Advice recorded", f"Smokes {smoking_text()}; cessation advice recorded.")
            else:
                push("P2-R06", "fail", smoking_text(), "Heavy smoker; no cessation advice recorded.")
        else:
            push("P2-R06", "na", "—", "Not a heavy smoker.")

    if phase == 3:
        p3 = c.get("p3") or {}
        proceed = d.get("proceed") == "load_now"
        # R01 healing time
        p = P("P3-R01")
        proto = p3.get("recorded_protocol")
        weeks = num(p3.get("weeks_since_placement"))
        if not proceed:
            push("P3-R01", "pass", "Waiting", "Student chose to wait.")
        elif proto == "immediate":
            push("P3-R01", "na", "—", "Immediate loading recorded at surgery.")  # app: loaded in Phase 2
        elif weeks is None or not proto:
            push("P3-R01", "missing_data", "Not recorded", "Surgery date or recorded loading protocol missing.")
        else:
            need = p["conventional_min_weeks"] if proto == "conventional" else p["early_min_weeks"]
            if weeks >= need:
                push("P3-R01", "pass", f"{js(p3.get('weeks_since_placement'))} weeks",
                     f"{proto} protocol needs ≥ {js(need)} weeks; {js(p3.get('weeks_since_placement'))} weeks elapsed.")
            else:
                push("P3-R01", "fail", f"{js(p3.get('weeks_since_placement'))} weeks",
                     f"{proto} protocol needs ≥ {js(need)} weeks; only {js(p3.get('weeks_since_placement'))} elapsed.")
        # R02 ISQ
        mn = P("P3-R02")["isq_min"]
        isq = num(p3.get("isq"))
        if isq is None:
            push("P3-R02", "missing_data", "Not recorded", "ISQ at re-entry not recorded.")
        elif not proceed or isq >= mn:
            push("P3-R02", "pass", f"ISQ {js(p3.get('isq'))}", f"ISQ {js(p3.get('isq'))} (department minimum {js(mn)} to load).")
        else:
            push("P3-R02", "fail", f"ISQ {js(p3.get('isq'))}", f"ISQ {js(p3.get('isq'))} is under {js(mn)}; loading now is against department policy.")
        # R03 keratinized mucosa
        mn = P("P3-R03")["km_min_mm"]
        km = num(p3.get("km_width_mm"))
        if km is None and p3.get("km_category") == "below":
            if d.get("soft_tissue") == "fgg_km":
                push("P3-R03", "pass", "Below 2 mm + graft", "Free gingival graft planned.")
            else:
                push("P3-R03", "flag", "Below 2 mm", f"Keratinized mucosa recorded as '{p3.get('km_text')}' and no graft planned.")
        elif km is None and p3.get("km_category") == "adequate":
            push("P3-R03", "pass", "Adequate", f"Keratinized mucosa recorded as '{p3.get('km_text')}'.")
        elif km is None:
            push("P3-R03", "flag", "Not measured", "Keratinized mucosa width not recorded in mm; record km_width_mm.", {"severity": "minor"})
        elif km >= mn:
            push("P3-R03", "pass", f"{fmt(km)} mm", f"Keratinized mucosa {fmt(km)} mm.")
        elif d.get("soft_tissue") == "fgg_km":
            push("P3-R03", "pass", f"{fmt(km)} mm + graft", "Free gingival graft planned.")
        else:
            push("P3-R03", "flag", f"{fmt(km)} mm", f"Keratinized mucosa under {fmt(mn)} mm and no graft planned.")
        # R04 mucosal thickness (esthetic)
        if (c.get("site") or {}).get("esthetic_zone"):
            mn = P("P3-R04")["mt_min_mm"]
            mt = num(p3.get("mucosal_thickness_mm"))
            if mt is None:
                push("P3-R04", "flag", "Not measured", "Mucosal thickness not recorded in mm; record mucosal_thickness_mm.", {"severity": "minor"})
            elif mt >= mn:
                push("P3-R04", "pass", f"{fmt(mt)} mm", "Adequate thickness.")
            elif d.get("soft_tissue") == "ctg_thickness":
                push("P3-R04", "pass", f"{fmt(mt)} mm + CTG", "Connective tissue graft planned.")
            else:
                push("P3-R04", "flag", f"{fmt(mt)} mm", f"Thickness under {fmt(mn)} mm in the esthetic zone and no graft planned.")
        else:
            push("P3-R04", "na", "—", "Not in the esthetic zone.")
        # R05 inflammation
        infl = p3.get("inflammation")
        if infl and proceed:
            push("P3-R05", "fail", "Inflamed", "Loading through active inflammation.")
        elif infl is None and proceed:
            push("P3-R05", "missing_data", "Not recorded", "Soft-tissue inflammation at re-entry not recorded; record inflammation_at_reentry.")
        else:
            push("P3-R05", "pass", "Inflamed; waiting" if infl else "No inflammation",
                 "Student chose to wait." if infl else "No inflammation at re-entry.")

    if phase == 4:
        p4 = c.get("p4") or {}
        # R01 torque = manufacturer value (no tolerance)
        lib = p4.get("manufacturer_torque")  # app: {min, max, text} from the implant library via screw-torque records
        ad = add_val(additional, "manufacturer_torque_ncm", 4, site_id)
        tq = num(d.get("torque_ncm"))
        if lib and lib.get("min") is not None:
            lo, hi = float(lib["min"]), float(lib.get("max") if lib.get("max") is not None else lib["min"])
            want = f"{js(lo)}" if lo == hi else f"{js(lo)}–{js(hi)}"
            if tq is None:
                push("P4-R01", "missing_data", "Torque not planned", f"Enter the planned screw torque; manufacturer value {want} Ncm.")
            elif lo <= tq <= hi:
                push("P4-R01", "pass", f"{js(tq)} Ncm", f"Matches the manufacturer's {want} Ncm (implant library).")
            else:
                push("P4-R01", "fail", f"{js(tq)} vs {want} Ncm", f"Planned {js(tq)} Ncm; manufacturer value {want} Ncm; no tolerance.")
        else:
            mv = num(ad) if ad is not None else None
            if mv is None:
                push("P4-R01", "missing_data", "No manufacturer value",
                     "The implant library has no torque for this system yet. Add the manufacturer's value as additional data (manufacturer_torque_ncm).")
            elif tq == mv:
                push("P4-R01", "pass", f"{js(d.get('torque_ncm'))} Ncm", f"Matches the manufacturer's {js(mv)} Ncm (from additional data).")
            else:
                push("P4-R01", "fail", f"{js(d.get('torque_ncm'))} vs {js(mv)} Ncm",
                     f"Planned {js(d.get('torque_ncm'))} Ncm; manufacturer value {js(mv)} Ncm; no tolerance.")
        # R02 retorque
        if d.get("retorque") == "yes":
            push("P4-R02", "pass", "Planned", "Retorque after 10 minutes planned.")
        else:
            push("P4-R02", "fail", "Not planned", "No retorque after 10 minutes.")
        # R03 emergence
        mx = P("P4-R03")["max_angle_deg"]
        ang = num(d.get("emergence_angle_deg"))
        prof = d.get("profile")
        if ang is None or not prof:
            push("P4-R03", "missing_data", "Not recorded", "Emergence angle or profile not entered.")
        else:
            probs = []
            if ang > mx:
                probs.append(f"angle {js(ang)}° over {js(mx)}°")
            if prof == "convex":
                probs.append("convex profile")
            if probs:
                push("P4-R03", "fail", ", ".join(probs), "Bone-level implant: " + " and ".join(probs) + " raise peri-implantitis risk.")
            else:
                push("P4-R03", "pass", f"{js(ang)}°, {prof}", f"Emergence {js(ang)}° with a {prof} profile.")
        # R04 abutment height
        mn = P("P4-R04")["min_mm"]
        ah = num(d.get("abutment_height_mm"))
        if ah is None:
            push("P4-R04", "missing_data", "Not recorded", "Abutment height not entered.")
        elif ah >= mn:
            push("P4-R04", "pass", f"{fmt(ah)} mm", f"Abutment height {fmt(ah)} mm.")
        else:
            push("P4-R04", "flag", f"{fmt(ah)} mm", f"Abutment height under {fmt(mn)} mm.")
        # R05 restorative space for retention
        p = P("P4-R05")
        chs = num(p4.get("crown_height_space_mm"))
        t = d.get("retention")
        mn = p["screw_implant_level_min"] if t == "screw_implant_level" else p["screw_abutment_level_min"] if t == "screw_abutment_level" else p["cement_min"]
        plabel = PROSTHESIS_LABEL.get(t, "The chosen retention")
        if chs is None:
            push("P4-R05", "missing_data", "Not recorded", "Crown height space not recorded for this site.")
        elif chs >= mn:
            push("P4-R05", "pass", f"{fmt(chs)} mm", f"{plabel} needs ≥ {fmt(mn)} mm.")
        else:
            push("P4-R05", "fail", f"{fmt(chs)} < {fmt(mn)} mm", f"{plabel} needs ≥ {fmt(mn)} mm; available {fmt(chs)} mm.")
        # R06 cement
        if t == "cement":
            if d.get("cement_protocol") == "yes":
                push("P4-R06", "pass", "Protocol + radiograph", "Excess-cement protocol and radiographic check planned.")
            else:
                push("P4-R06", "fail", "Not planned", "Cement-retained without an excess-cement protocol and radiographic check.")
        else:
            push("P4-R06", "na", "—", "Not cement-retained.")
        # R07 baseline
        if d.get("baseline") == "yes":
            push("P4-R07", "pass", "Planned", "Baseline radiograph and probing at delivery.")
        else:
            push("P4-R07", "fail", "Not planned", "No baseline radiograph and probing at delivery.")

    if phase == 5:
        p5 = c.get("p5") or {}
        p = P("P5-R01")
        bop, sup = p5.get("bop"), p5.get("suppuration")
        inflamed = bool(bop or sup)
        pd_max = num(p5.get("pd_max_mm"))
        expected: Optional[str] = None
        basis = ""
        missing: List[str] = []
        if bop is None:
            missing.append("bleeding on probing")
        if p5.get("baseline_available"):
            bc = num(p5.get("bone_change_from_baseline_mm"))
            if bc is None:
                missing.append("bone change from baseline (bone_change_mm)")
            else:
                loss = bc > p["bone_change_threshold_mm"]
                pdb = num(p5.get("pd_baseline_mm"))
                pd_up = pdb is not None and pd_max is not None and pd_max > pdb
                if not inflamed and not loss:
                    expected, basis = "health", "no BOP/suppuration and no bone loss beyond the threshold"
                elif inflamed and not loss:
                    expected, basis = "mucositis", "BOP/suppuration without bone loss beyond the threshold"
                elif inflamed and loss:
                    expected, basis = "peri_implantitis", f"BOP/suppuration with {fmt(bc)} mm bone loss from baseline{' and increased PD' if pd_up else ''}"
                else:
                    expected, basis = "health", "bone loss without inflammation: health with reduced support; re-check measurement"
        else:
            bl = num(p5.get("bone_level_from_shoulder_mm"))
            if inflamed and (bl is None or pd_max is None):
                missing.append("bone level from the implant shoulder (bone_level_mm)" if bl is None else "probing depth")
            elif inflamed and bl >= p["no_baseline_bone_mm"] and pd_max >= p["no_baseline_pd_mm"]:
                expected, basis = "peri_implantitis", f"no baseline: bone level {fmt(bl)} mm ≥ {js(p['no_baseline_bone_mm'])}, BOP, PD {js(p5.get('pd_max_mm'))} ≥ {js(p['no_baseline_pd_mm'])}"
            elif inflamed:
                expected, basis = "mucositis", "no baseline: inflammation without the absent-baseline peri-implantitis criteria"
            else:
                expected, basis = "health", "no baseline: no inflammation"
        if expected is None or (bop is None and not sup):
            push("P5-R01", "missing_data", "Cannot classify", "Needed to apply the 2017 case definitions: " + ", ".join(missing or ["recall findings"]) + ".")
        elif d.get("diagnosis") == expected:
            push("P5-R01", "pass", DIAG_LABEL[expected], f"Matches the case definition ({basis}).", {"expected": expected})
        else:
            push("P5-R01", "fail", f"{DIAG_LABEL.get(d.get('diagnosis')) or 'None'} ≠ {DIAG_LABEL[expected]}",
                 f"Case definition gives {DIAG_LABEL[expected].lower()} ({basis}).", {"expected": expected})
        # R02 management
        if expected is None:
            push("P5-R02", "missing_data", "Cannot check", "Management depends on the diagnosis, which needs the missing recall findings.")
        else:
            want = {"health": ["spc_only"], "mucositis": ["ohi_pmpr"], "peri_implantitis": ["nonsurgical_reeval"]}[expected]
            mg = d.get("management")
            if mg in want:
                push("P5-R02", "pass", MGMT_LABEL[mg], "Matches the step-wise approach for the diagnosis.")
            elif expected == "peri_implantitis" and mg == "surgical_now":
                push("P5-R02", "flag", MGMT_LABEL[mg], "E01 sets non-surgical therapy and re-evaluation before surgery.", {"severity": "minor"})
            else:
                push("P5-R02", "fail", MGMT_LABEL.get(mg) or "None", f"For {DIAG_LABEL[expected].lower()}, expected: {MGMT_LABEL[want[0]]}.")
        # R03 interval
        pr = P("P5-R03")
        basis_dx = expected or (d.get("diagnosis") or "health")
        mx = pr["health_max_months"] if basis_dx == "health" else pr["disease_max_months"]
        ivm = num(d.get("recall_months"))
        dx_label = DIAG_LABEL.get(expected or d.get("diagnosis") or "health", "health").lower()
        if ivm is None:
            push("P5-R03", "missing_data", "Not entered", "Next recall interval not entered.")
        elif ivm <= mx:
            push("P5-R03", "pass", f"{js(d.get('recall_months'))} months", f"Within {js(mx)} months.")
        else:
            push("P5-R03", "flag", f"{js(d.get('recall_months'))} months", f"Longer than {js(mx)} months for {dx_label}.")
        # R04 baseline
        if p5.get("baseline_available"):
            push("P5-R04", "pass", "Available", "Baseline radiograph and probing on record.")
        else:
            push("P5-R04", "flag", "Missing", "No baseline: absent-baseline definition used; record a new baseline now.")
        # R05 risk factors
        rf = []
        if heavy_smoker(10):
            rf.append(f"smoking {smoking_text()}")
        if p5.get("plaque"):
            rf.append("plaque present")
        km = num(p5.get("km_width_mm"))
        if km is not None and km < 2:
            rf.append(f"keratinized mucosa {fmt(km)} mm")
        if not rf:
            push("P5-R05", "pass", "None", "No persisting risk factors recorded.")
        elif d.get("risk_plan") == "yes":
            push("P5-R05", "pass", f"{len(rf)} addressed", "; ".join(rf) + "; plan recorded.")
        else:
            push("P5-R05", "flag", f"{len(rf)} open", "; ".join(rf) + "; not addressed in the plan.")

    for row in out:
        row["site"] = site_id
    return out


def summarise(results: List[Dict[str, Any]]) -> Dict[str, int]:
    s = {"critical": 0, "major": 0, "minor": 0, "pass": 0, "na": 0, "missing": 0}
    for r in results:
        if r["status"] == "pass":
            s["pass"] += 1
        elif r["status"] == "na":
            s["na"] += 1
        else:
            if r["status"] == "missing_data":
                s["missing"] += 1
            s[r["severity"]] = s.get(r["severity"], 0) + 1
    return s


def evaluate_sites(phase: int, sites: List[Dict[str, Any]], decision: Dict[str, Any], rulebook: Dict[str, Any],
                   library: Dict[str, Any], additional: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Run one phase for every implant site. `decision` holds case-level fields plus
    `sites: {fdi: {...}}` for site-level fields (system, diameter, length, torque …)."""
    out: List[Dict[str, Any]] = []
    per_site = (decision or {}).get("sites") or {}
    for site in sites:
        d = {k: v for k, v in (decision or {}).items() if k != "sites"}
        d.update(per_site.get(str(site.get("fdi"))) or {})
        out.extend(evaluate(phase, site, d, rulebook, library, additional))
    return out
