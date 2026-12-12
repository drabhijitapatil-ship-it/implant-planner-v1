// Implanr Tutor v2: deterministic rulebook engine for Phases 1–5.
// evaluate(phase, caseRec, decision, rulebook, library, additional) -> results[]
// status: pass | flag | fail | na | missing_data. Pure function.

function r2(n) { return Math.round(n * 100) / 100; }
function fmt(n) { const v = r2(n); return Number.isInteger(v * 10) ? v.toFixed(1) : v.toFixed(2); }

function findFixture(library, system, d, l) {
  return library.fixtures.find(f => f.sys === system && f.d === Number(d) && f.l === Number(l)) || null;
}
function nearestFixtures(library, system, d, l, n) {
  return library.fixtures.filter(f => f.sys === system)
    .map(f => ({ f, s: Math.abs(f.d - d) * 2 + Math.abs(f.l - l) }))
    .sort((a, b) => a.s - b.s).map(x => x.f)
    .filter((f, i, arr) => arr.findIndex(g => g.d === f.d && g.l === f.l) === i)
    .slice(0, n || 4);
}
function addVal(additional, key, maxPhase) {
  const row = (additional || []).filter(a => a.key === key && (maxPhase == null || a.phase <= maxPhase)).pop();
  return row ? String(row.value).trim() : null;
}

const PROSTHESIS_LABEL = {
  screw_implant_level: "Screw-retained crown, implant level (Ti-base)",
  screw_abutment_level: "Screw-retained crown, abutment level",
  cement: "Cement-retained crown"
};
const AUG_LABEL = { none: "None", gbr_simultaneous: "GBR, simultaneous", gbr_staged: "GBR, staged", sinus_lateral: "Sinus floor elevation, lateral", sinus_transcrestal: "Sinus floor elevation, transcrestal" };
const TIMING_LABEL = { late: "Late placement in a healed ridge (Type 4)", early: "Early placement (Type 2/3)", immediate: "Immediate placement (Type 1)" };
const LOADING_LABEL = { immediate: "Immediate (within 1 week)", early: "Early (1 week to 2 months)", conventional: "Conventional (after 2 months)" };
const ABX_LABEL = { none: "None", single_preop: "Single preoperative dose", multi_day: "Multi-day course" };
const SOFT_LABEL = { none: "None", fgg_km: "Free gingival graft (keratinized mucosa)", ctg_thickness: "Connective tissue graft (thickness)" };
const DIAG_LABEL = { health: "Peri-implant health", mucositis: "Peri-implant mucositis", peri_implantitis: "Peri-implantitis" };
const MGMT_LABEL = { spc_only: "Supportive care only", ohi_pmpr: "Oral hygiene + professional mechanical plaque removal", nonsurgical_reeval: "Non-surgical therapy, then re-evaluate", surgical_now: "Surgical therapy now", explant: "Explantation" };

function evaluate(phase, c, d, rulebook, library, additional) {
  const R = {}; rulebook.rules.forEach(r => { R[r.id] = r; });
  const out = [];
  const push = (id, status, value, detail, extra) => {
    const r = R[id];
    const sev = status === "pass" || status === "na" ? "none" : (extra && extra.severity) || (status === "missing_data" ? "major" : r.severity);
    out.push(Object.assign({ rule_id: id, name: r.name, status, severity: sev, value, detail, sources: r.sources }, extra || {}));
  };
  const m = c.measures, h = c.history, s = c.site;

  if (phase === 1) {
    const D = Number(d.diameter), L = Number(d.length), aug = d.augmentation || "none";
    // R01 nerve
    if (m.landmark === "ian_canal" || m.landmark === "mental_foramen") {
      const min = R["P1-R01"].params.min_margin_mm, margin = m.height_to_landmark_mm - L;
      if (margin >= min) push("P1-R01", "pass", `${fmt(margin)} mm margin`, `${fmt(m.height_to_landmark_mm)} − ${fmt(L)} = ${fmt(margin)} mm; minimum ${fmt(min)} mm.`);
      else push("P1-R01", "fail", `${fmt(margin)} mm margin`, `${fmt(m.height_to_landmark_mm)} − ${fmt(L)} = ${fmt(margin)} mm; minimum ${fmt(min)} mm. Longest length that meets the rule: ${fmt(m.height_to_landmark_mm - min)} mm.`, { max_length_mm: r2(m.height_to_landmark_mm - min) });
    } else push("P1-R01", "na", "—", "No nerve landmark at this site.");
    // R02 anterior loop
    if (m.landmark === "mental_foramen") {
      const v = addVal(additional, "anterior_loop_excluded", 1);
      if (v === null) push("P1-R02", "missing_data", "Not recorded", "No record of anterior loop assessment. Add it to additional data (anterior_loop_excluded).");
      else if (/^y/i.test(v)) push("P1-R02", "pass", "Excluded", "Anterior loop excluded on CBCT.");
      else push("P1-R02", "flag", "Loop present", "An anterior loop is present or not excluded; confirm the implant is distal to it or account for its length.", { severity: "major" });
    } else push("P1-R02", "na", "—", "Not a mental-foramen site.");
    // R03 sinus/nasal
    if (m.landmark === "sinus_floor" || m.landmark === "nasal_floor") {
      const hgt = m.height_to_landmark_mm, deficit = L - hgt, sinusAug = aug === "sinus_lateral" || aug === "sinus_transcrestal";
      if (deficit <= 0) push("P1-R03", "pass", `${fmt(hgt)} mm available`, `Implant ${fmt(L)} mm fits within ${fmt(hgt)} mm.`);
      else if (sinusAug && m.landmark === "sinus_floor") push("P1-R03", "flag", `needs ${fmt(deficit)} mm gain`, `Implant exceeds residual height by ${fmt(deficit)} mm; ${AUG_LABEL[aug].toLowerCase()} planned. Check the approach suits the gain.`, { severity: "minor" });
      else push("P1-R03", "fail", `${fmt(deficit)} mm short`, `Implant ${fmt(L)} mm exceeds ${fmt(hgt)} mm residual height by ${fmt(deficit)} mm with no elevation planned.`);
    } else push("P1-R03", "na", "—", "No sinus or nasal floor landmark.");
    // R04 width
    { const p = R["P1-R04"].params, need = D + p.facial_min_mm + p.lingual_min_mm, deficit = need - m.ridge_width_mm, gbr = aug === "gbr_simultaneous" || aug === "gbr_staged";
      if (deficit <= 0.0001) push("P1-R04", "pass", `${fmt(m.ridge_width_mm)} ≥ ${fmt(need)} mm`, `Needs ${fmt(D)} + ${fmt(p.facial_min_mm)} + ${fmt(p.lingual_min_mm)} = ${fmt(need)} mm.`);
      else if (gbr) push("P1-R04", "flag", `${fmt(deficit)} mm deficit, GBR planned`, `Needs ${fmt(need)} mm; ridge ${fmt(m.ridge_width_mm)} mm. ${AUG_LABEL[aug]} planned.`, { severity: "minor" });
      else push("P1-R04", "fail", `${fmt(deficit)} mm deficit`, `Needs ${fmt(D)} + ${fmt(p.facial_min_mm)} + ${fmt(p.lingual_min_mm)} = ${fmt(need)} mm; ridge ${fmt(m.ridge_width_mm)} mm; no GBR planned.`); }
    // R05 implant-tooth
    { const min = R["P1-R05"].params.min_mm, side = (m.mesiodistal_mm - D) / 2;
      if (side >= min) push("P1-R05", "pass", `${fmt(side)} mm each side`, `(${fmt(m.mesiodistal_mm)} − ${fmt(D)}) ÷ 2 = ${fmt(side)} mm; minimum ${fmt(min)} mm.`);
      else push("P1-R05", "fail", `${fmt(side)} mm each side`, `(${fmt(m.mesiodistal_mm)} − ${fmt(D)}) ÷ 2 = ${fmt(side)} mm; minimum ${fmt(min)} mm. Widest diameter that meets it: ${fmt(m.mesiodistal_mm - 2 * min)} mm.`); }
    push("P1-R06", "na", "—", "Single-implant case.");
    // R07 restorative space
    { const p = R["P1-R07"].params, chs = m.crown_height_space_mm, t = d.prosthesis; let min, ideal;
      if (t === "screw_implant_level") { min = p.screw_implant_level_min; ideal = p.screw_implant_level_ideal; }
      else if (t === "screw_abutment_level") { min = ideal = p.screw_abutment_level_min; }
      else { min = p.cement_min; ideal = p.cement_ideal; }
      if (chs < min) push("P1-R07", "fail", `${fmt(chs)} < ${fmt(min)} mm`, `${PROSTHESIS_LABEL[t]} needs at least ${fmt(min)} mm; available ${fmt(chs)} mm.`);
      else if (chs < ideal) push("P1-R07", "flag", `${fmt(chs)} mm (ideal ${fmt(ideal)})`, `${PROSTHESIS_LABEL[t]}: meets the minimum ${fmt(min)} mm but below ${fmt(ideal)} mm.`, { severity: "minor" });
      else push("P1-R07", "pass", `${fmt(chs)} mm`, `${PROSTHESIS_LABEL[t]} needs ${fmt(min)}${ideal > min ? "–" + fmt(ideal) : ""} mm; available ${fmt(chs)} mm.`); }
    // R08 CBCT
    if (c.imaging.cbct) push("P1-R08", "pass", "On record", "CBCT of the site is on record.");
    else push("P1-R08", "fail", "Missing", "No CBCT of the site on record.");
    // R09 library
    { const f = findFixture(library, d.system, D, L);
      if (!f) push("P1-R09", "fail", "Not in library", `${d.system} ${fmt(D)} × ${fmt(L)} mm is not in the catalogue. Nearest: ${nearestFixtures(library, d.system, D, L, 4).map(x => x.d + " × " + x.l).join(", ")}.`);
      else if (/anterior/i.test(f.note || "") && s.region.indexOf("anterior") !== 0) push("P1-R09", "fail", "Restricted", `${f.code}: manufacturer note "${f.note}", but the site is ${s.region_label.toLowerCase()}.`);
      else push("P1-R09", "pass", f.code, `${d.system} ${fmt(D)} × ${fmt(L)} mm found (${f.code}${f.note ? "; " + f.note : ""}).`); }
    // R10 medical
    { const p = R["P1-R10"].params, items = []; let sev = null;
      if (h.antiresorptive === "iv_high_dose") { items.push("High-dose antiresorptive therapy: high MRONJ risk [E24, E23]"); sev = "critical"; }
      else if (h.antiresorptive) { items.push("Low-dose oral antiresorptive: MRONJ risk assessment and documented consent [E24]; survival high in osteoporosis patients [E23]"); sev = sev || "major"; }
      if (h.smoking_per_day > p.smoking_flag_per_day) { items.push(`Smokes ${h.smoking_per_day}/day: higher early failure [E20]; cessation advice`); sev = sev === "critical" ? sev : "major"; }
      const hb = addVal(additional, "hba1c_percent", 1);
      if (hb !== null && !isNaN(Number(hb)) && Number(hb) > p.hba1c_flag_percent) { items.push(`HbA1c ${hb}% above ${p.hba1c_flag_percent}% (department default): glycaemic control [E21, E04]`); sev = sev === "critical" ? sev : "major"; }
      const meds = (h.medications || []).join(" ").toLowerCase();
      if (/ppi|prazole/.test(meds)) { items.push("Prolonged PPI use: associated with more failure or bone loss [E22]"); sev = sev || "minor"; }
      if (/ssri|sertraline|fluoxetine|escitalopram|paroxetine/.test(meds)) { items.push("SSRI use: associated with more failure [E22]"); sev = sev || "minor"; }
      if (/warfarin|apixaban|rivaroxaban|dabigatran|anticoag/.test(meds)) { items.push("Anticoagulant: associated with more failure; bleeding plan [E22]"); sev = sev || "minor"; }
      if (items.length === 0) push("P1-R10", "pass", "No flags", "No medical or medication risk flags." + (hb !== null ? ` HbA1c ${hb}% noted.` : ""));
      else push("P1-R10", "flag", `${items.length} flag${items.length > 1 ? "s" : ""}`, items.join("; ") + ".", { severity: sev, items }); }
    // R11 placement/loading plan
    { const t = d.timing || "late", ld = d.loading_plan || "conventional";
      if (t === "immediate" || ld === "immediate") {
        const prob = [];
        if (t === "immediate" && !s.facial_wall_intact) prob.push("facial wall not intact");
        if (s.phenotype === "Thin") prob.push("thin phenotype");
        if (prob.length) push("P1-R11", "fail", "Unfavourable site", `${TIMING_LABEL[t] || t} / ${LOADING_LABEL[ld]} planned with ${prob.join(" and ")}.`);
        else push("P1-R11", "flag", "Conditional", "Immediate protocol planned; it depends on primary stability recorded at surgery (Phase 2).", { severity: "minor" });
      } else push("P1-R11", "pass", `${t} / ${ld}`, `${TIMING_LABEL[t]}; ${LOADING_LABEL[ld]} loading.`); }
    // R12 soft tissue
    { const p = R["P1-R12"].params, prob = [];
      if (s.km_width_mm < p.km_min_mm) prob.push(`keratinized mucosa ${fmt(s.km_width_mm)} mm`);
      if (s.esthetic_zone && s.mucosal_thickness_mm < p.mt_min_mm) prob.push(`mucosal thickness ${fmt(s.mucosal_thickness_mm)} mm in the esthetic zone`);
      if (!prob.length) push("P1-R12", "pass", "Adequate", `Keratinized mucosa ${fmt(s.km_width_mm)} mm; thickness ${fmt(s.mucosal_thickness_mm)} mm.`);
      else if (d.soft_tissue_plan && d.soft_tissue_plan !== "none") push("P1-R12", "pass", "Plan recorded", `${prob.join("; ")}; plan: ${SOFT_LABEL[d.soft_tissue_plan]}.`);
      else push("P1-R12", "flag", prob.length + " issue" + (prob.length > 1 ? "s" : ""), prob.join("; ") + "; no soft-tissue plan recorded."); }
    // R13 periodontal
    { const ps = addVal(additional, "periodontal_status", 1) || h.periodontal_status || "";
      if (/untreated|active/i.test(ps)) push("P1-R13", "fail", ps, "Active or untreated periodontitis recorded.");
      else push("P1-R13", "pass", ps || "Not recorded", ps ? "No active periodontitis recorded." : "Periodontal status not recorded."); }
  }

  if (phase === 2) {
    const p2 = c.p2;
    // R01 stability vs loading
    { const p = R["P2-R01"].params;
      if (d.loading === "immediate") {
        if (p2.insertion_torque_ncm == null || p2.isq == null) push("P2-R01", "missing_data", "Not recorded", "Insertion torque or ISQ missing.");
        else if (p2.insertion_torque_ncm >= p.it_min_ncm && p2.isq >= p.isq_min) push("P2-R01", "pass", `${p2.insertion_torque_ncm} Ncm · ISQ ${p2.isq}`, `Meets ≥ ${p.it_min_ncm} Ncm and ISQ ≥ ${p.isq_min}.`);
        else push("P2-R01", "fail", `${p2.insertion_torque_ncm} Ncm · ISQ ${p2.isq}`, `Immediate loading chosen, but the department requires ≥ ${p.it_min_ncm} Ncm and ISQ ≥ ${p.isq_min}.`);
      } else push("P2-R01", "pass", LOADING_LABEL[d.loading] || d.loading, `${LOADING_LABEL[d.loading]} chosen with ${p2.insertion_torque_ncm} Ncm and ISQ ${p2.isq}.`); }
    // R02 buccal wall
    { const min = R["P2-R02"].params.min_mm, bw = p2.buccal_bone_after_osteotomy_mm;
      if (bw == null) push("P2-R02", "missing_data", "Not recorded", "Buccal wall thickness not recorded.");
      else if (bw >= min && !p2.dehiscence) push("P2-R02", "pass", `${fmt(bw)} mm`, `Buccal wall ${fmt(bw)} mm ≥ ${fmt(min)} mm.`);
      else if (d.contour_gbr === "yes") push("P2-R02", "pass", `${fmt(bw)} mm + GBR`, `Buccal wall ${fmt(bw)} mm${p2.dehiscence ? " with dehiscence" : ""}; contour augmentation chosen.`);
      else push("P2-R02", "fail", `${fmt(bw)} mm${p2.dehiscence ? ", dehiscence" : ""}`, `Buccal wall under ${fmt(min)} mm${p2.dehiscence ? " with a dehiscence" : ""} and no contour augmentation chosen.`); }
    // R03 antibiotics
    { const a = d.antibiotic;
      if (a === "single_preop") push("P2-R03", "pass", ABX_LABEL[a], "Single preoperative dose, as supported by E25.");
      else if (a === "multi_day") push("P2-R03", "flag", ABX_LABEL[a], "Multi-day course: no shown benefit over a single dose in placement without augmentation; resistance concern.");
      else push("P2-R03", "flag", ABX_LABEL[a] || "None", "No prophylaxis: E25 found it probably reduces early failure in placement without augmentation."); }
    // R04 record complete
    { const miss = []; if (p2.insertion_torque_ncm == null) miss.push("insertion torque"); if (p2.isq == null) miss.push("ISQ"); if (p2.buccal_bone_after_osteotomy_mm == null) miss.push("buccal wall");
      if (miss.length) push("P2-R04", "missing_data", miss.length + " missing", "Missing: " + miss.join(", ") + ".");
      else push("P2-R04", "pass", "Complete", "Insertion torque, ISQ and buccal wall recorded."); }
    // R05 placed fixture re-check
    { const pl = p2.placed, f = findFixture(library, pl.system, pl.d, pl.l), probs = [];
      if (!f) probs.push(`${pl.system} ${pl.d} × ${pl.l} not in library`);
      if ((m.landmark === "ian_canal" || m.landmark === "mental_foramen") && m.height_to_landmark_mm - pl.l < R["P1-R01"].params.min_margin_mm) probs.push(`nerve margin ${fmt(m.height_to_landmark_mm - pl.l)} mm`);
      if (m.landmark === "sinus_floor" && pl.l > m.height_to_landmark_mm) probs.push(`length exceeds residual height`);
      if (probs.length) push("P2-R05", "fail", probs.length + " issue" + (probs.length > 1 ? "s" : ""), probs.join("; ") + ".");
      else push("P2-R05", "pass", f.code, `Placed ${pl.system} ${fmt(pl.d)} × ${fmt(pl.l)} mm (${f.code}) meets the nerve and sinus rules.`); }
    // R06 smoking
    if (h.smoking_per_day > R["P2-R06"].params.per_day) {
      if (d.smoking_advice === "yes") push("P2-R06", "pass", "Advice recorded", `Smokes ${h.smoking_per_day}/day; cessation advice recorded.`);
      else push("P2-R06", "fail", `${h.smoking_per_day}/day`, "Heavy smoker; no cessation advice recorded.");
    } else push("P2-R06", "na", "—", "Not a heavy smoker.");
  }

  if (phase === 3) {
    const p3 = c.p3, proceed = d.proceed === "load_now";
    // R01 healing time
    { const p = R["P3-R01"].params, proto = p3.recorded_protocol, need = proto === "conventional" ? p.conventional_min_weeks : p.early_min_weeks;
      if (!proceed) push("P3-R01", "pass", "Waiting", "Student chose to wait.");
      else if (p3.weeks_since_placement >= need) push("P3-R01", "pass", `${p3.weeks_since_placement} weeks`, `${proto} protocol needs ≥ ${need} weeks; ${p3.weeks_since_placement} weeks elapsed.`);
      else push("P3-R01", "fail", `${p3.weeks_since_placement} weeks`, `${proto} protocol needs ≥ ${need} weeks; only ${p3.weeks_since_placement} elapsed.`); }
    // R02 ISQ
    { const min = R["P3-R02"].params.isq_min;
      if (p3.isq == null) push("P3-R02", "missing_data", "Not recorded", "ISQ at re-entry not recorded.");
      else if (!proceed || p3.isq >= min) push("P3-R02", "pass", `ISQ ${p3.isq}`, `ISQ ${p3.isq} (department minimum ${min} to load).`);
      else push("P3-R02", "fail", `ISQ ${p3.isq}`, `ISQ ${p3.isq} is under ${min}; loading now is against department policy.`); }
    // R03 KM
    { const min = R["P3-R03"].params.km_min_mm;
      if (p3.km_width_mm >= min) push("P3-R03", "pass", `${fmt(p3.km_width_mm)} mm`, `Keratinized mucosa ${fmt(p3.km_width_mm)} mm.`);
      else if (d.soft_tissue === "fgg_km") push("P3-R03", "pass", `${fmt(p3.km_width_mm)} mm + graft`, "Free gingival graft planned.");
      else push("P3-R03", "flag", `${fmt(p3.km_width_mm)} mm`, `Keratinized mucosa under ${fmt(min)} mm and no graft planned.`); }
    // R04 MT esthetic
    if (c.site.esthetic_zone) { const min = R["P3-R04"].params.mt_min_mm;
      if (p3.mucosal_thickness_mm >= min) push("P3-R04", "pass", `${fmt(p3.mucosal_thickness_mm)} mm`, "Adequate thickness.");
      else if (d.soft_tissue === "ctg_thickness") push("P3-R04", "pass", `${fmt(p3.mucosal_thickness_mm)} mm + CTG`, "Connective tissue graft planned.");
      else push("P3-R04", "flag", `${fmt(p3.mucosal_thickness_mm)} mm`, `Thickness under ${fmt(min)} mm in the esthetic zone and no graft planned.`);
    } else push("P3-R04", "na", "—", "Not in the esthetic zone.");
    // R05 inflammation
    if (p3.inflammation && proceed) push("P3-R05", "fail", "Inflamed", "Loading through active inflammation.");
    else push("P3-R05", "pass", p3.inflammation ? "Inflamed; waiting" : "No inflammation", p3.inflammation ? "Student chose to wait." : "No inflammation at re-entry.");
  }

  if (phase === 4) {
    const p4 = c.p4;
    // R01 torque
    { const lib = null; // DIO torque values are not yet in the library
      const ad = addVal(additional, "manufacturer_torque_ncm", 4);
      const mv = lib != null ? lib : (ad !== null && !isNaN(Number(ad)) ? Number(ad) : null);
      if (mv === null) push("P4-R01", "missing_data", "No manufacturer value", "The implant library has no torque for this system yet. Add the manufacturer's value as additional data (manufacturer_torque_ncm).");
      else if (Number(d.torque_ncm) === mv) push("P4-R01", "pass", `${d.torque_ncm} Ncm`, `Matches the manufacturer's ${mv} Ncm${lib == null ? " (from additional data)" : ""}.`);
      else push("P4-R01", "fail", `${d.torque_ncm} vs ${mv} Ncm`, `Planned ${d.torque_ncm} Ncm; manufacturer value ${mv} Ncm; no tolerance.`); }
    // R02 retorque
    if (d.retorque === "yes") push("P4-R02", "pass", "Planned", "Retorque after 10 minutes planned.");
    else push("P4-R02", "fail", "Not planned", "No retorque after 10 minutes.");
    // R03 emergence
    { const max = R["P4-R03"].params.max_angle_deg, a = Number(d.emergence_angle_deg), prof = d.profile, probs = [];
      if (a > max) probs.push(`angle ${a}° over ${max}°`);
      if (prof === "convex") probs.push("convex profile");
      if (probs.length) push("P4-R03", "fail", probs.join(", "), "Bone-level implant: " + probs.join(" and ") + " raise peri-implantitis risk.");
      else push("P4-R03", "pass", `${a}°, ${prof}`, `Emergence ${a}° with a ${prof} profile.`); }
    // R04 abutment height
    { const min = R["P4-R04"].params.min_mm, ah = Number(d.abutment_height_mm);
      if (ah >= min) push("P4-R04", "pass", `${fmt(ah)} mm`, `Abutment height ${fmt(ah)} mm.`);
      else push("P4-R04", "flag", `${fmt(ah)} mm`, `Abutment height under ${fmt(min)} mm.`); }
    // R05 space
    { const p = R["P4-R05"].params, chs = p4.crown_height_space_mm, t = d.retention;
      const min = t === "screw_implant_level" ? p.screw_implant_level_min : t === "screw_abutment_level" ? p.screw_abutment_level_min : p.cement_min;
      if (chs >= min) push("P4-R05", "pass", `${fmt(chs)} mm`, `${PROSTHESIS_LABEL[t]} needs ≥ ${fmt(min)} mm.`);
      else push("P4-R05", "fail", `${fmt(chs)} < ${fmt(min)} mm`, `${PROSTHESIS_LABEL[t]} needs ≥ ${fmt(min)} mm; available ${fmt(chs)} mm.`); }
    // R06 cement
    if (d.retention === "cement") {
      if (d.cement_protocol === "yes") push("P4-R06", "pass", "Protocol + radiograph", "Excess-cement protocol and radiographic check planned.");
      else push("P4-R06", "fail", "Not planned", "Cement-retained without an excess-cement protocol and radiographic check.");
    } else push("P4-R06", "na", "—", "Not cement-retained.");
    // R07 baseline
    if (d.baseline === "yes") push("P4-R07", "pass", "Planned", "Baseline radiograph and probing at delivery.");
    else push("P4-R07", "fail", "Not planned", "No baseline radiograph and probing at delivery.");
  }

  if (phase === 5) {
    const p5 = c.p5, p = R["P5-R01"].params;
    // computed diagnosis per E03
    const inflamed = p5.bop || p5.suppuration;
    let expected, basis;
    if (p5.baseline_available) {
      const loss = p5.bone_change_from_baseline_mm != null && p5.bone_change_from_baseline_mm > p.bone_change_threshold_mm;
      const pdUp = p5.pd_baseline_mm != null && p5.pd_max_mm > p5.pd_baseline_mm;
      if (!inflamed && !loss) { expected = "health"; basis = "no BOP/suppuration and no bone loss beyond the threshold"; }
      else if (inflamed && !loss) { expected = "mucositis"; basis = "BOP/suppuration without bone loss beyond the threshold"; }
      else if (inflamed && loss) { expected = "peri_implantitis"; basis = `BOP/suppuration with ${fmt(p5.bone_change_from_baseline_mm)} mm bone loss from baseline${pdUp ? " and increased PD" : ""}`; }
      else { expected = "health"; basis = "bone loss without inflammation: health with reduced support; re-check measurement"; }
    } else {
      if (inflamed && p5.bone_level_from_shoulder_mm != null && p5.bone_level_from_shoulder_mm >= p.no_baseline_bone_mm && p5.pd_max_mm >= p.no_baseline_pd_mm) { expected = "peri_implantitis"; basis = `no baseline: bone level ${fmt(p5.bone_level_from_shoulder_mm)} mm ≥ ${p.no_baseline_bone_mm}, BOP, PD ${p5.pd_max_mm} ≥ ${p.no_baseline_pd_mm}`; }
      else if (inflamed) { expected = "mucositis"; basis = "no baseline: inflammation without the absent-baseline peri-implantitis criteria"; }
      else { expected = "health"; basis = "no baseline: no inflammation"; }
    }
    if (d.diagnosis === expected) push("P5-R01", "pass", DIAG_LABEL[expected], `Matches the case definition (${basis}).`, { expected });
    else push("P5-R01", "fail", `${DIAG_LABEL[d.diagnosis] || "None"} ≠ ${DIAG_LABEL[expected]}`, `Case definition gives ${DIAG_LABEL[expected].toLowerCase()} (${basis}).`, { expected });
    // R02 management
    { const want = { health: ["spc_only"], mucositis: ["ohi_pmpr"], peri_implantitis: ["nonsurgical_reeval"] }[expected];
      if (want.includes(d.management)) push("P5-R02", "pass", MGMT_LABEL[d.management], "Matches the step-wise approach for the diagnosis.");
      else if (expected === "peri_implantitis" && d.management === "surgical_now") push("P5-R02", "flag", MGMT_LABEL[d.management], "E01 sets non-surgical therapy and re-evaluation before surgery.", { severity: "minor" });
      else push("P5-R02", "fail", MGMT_LABEL[d.management] || "None", `For ${DIAG_LABEL[expected].toLowerCase()}, expected: ${MGMT_LABEL[want[0]]}.`); }
    // R03 interval
    { const pr = R["P5-R03"].params, max = expected === "health" ? pr.health_max_months : pr.disease_max_months, iv = Number(d.recall_months);
      if (iv <= max) push("P5-R03", "pass", `${iv} months`, `Within ${max} months.`);
      else push("P5-R03", "flag", `${iv} months`, `Longer than ${max} months for ${DIAG_LABEL[expected].toLowerCase()}.`); }
    // R04 baseline
    if (p5.baseline_available) push("P5-R04", "pass", "Available", "Baseline radiograph and probing on record.");
    else push("P5-R04", "flag", "Missing", "No baseline: absent-baseline definition used; record a new baseline now.");
    // R05 risk factors
    { const rf = []; if (h.smoking_per_day > 10) rf.push(`smoking ${h.smoking_per_day}/day`); if (p5.plaque) rf.push("plaque present"); if (p5.km_width_mm < 2) rf.push(`keratinized mucosa ${fmt(p5.km_width_mm)} mm`);
      if (!rf.length) push("P5-R05", "pass", "None", "No persisting risk factors recorded.");
      else if (d.risk_plan === "yes") push("P5-R05", "pass", rf.length + " addressed", rf.join("; ") + "; plan recorded.");
      else push("P5-R05", "flag", rf.length + " open", rf.join("; ") + "; not addressed in the plan."); }
  }
  return out;
}

function summarise(results) {
  const s = { critical: 0, major: 0, minor: 0, pass: 0, na: 0, missing: 0 };
  results.forEach(r => {
    if (r.status === "pass") s.pass++;
    else if (r.status === "na") s.na++;
    else { if (r.status === "missing_data") s.missing++; s[r.severity] = (s[r.severity] || 0) + 1; }
  });
  return s;
}

if (typeof module !== "undefined" && module.exports) module.exports = { evaluate, summarise, findFixture, nearestFixtures, PROSTHESIS_LABEL, AUG_LABEL, TIMING_LABEL, LOADING_LABEL, ABX_LABEL, SOFT_LABEL, DIAG_LABEL, MGMT_LABEL };
