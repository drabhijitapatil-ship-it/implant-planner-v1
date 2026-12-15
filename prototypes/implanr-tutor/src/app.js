// Implanr Tutor v2: app (Phases 1–5).
(function () {
  "use strict";

  // ---------- Agent role and prompt ----------
  const PHASE_GUIDE = {
    1: "Phase 1 (Diagnosis & Treatment Planning): medical, medication and periodontal risk; available bone versus implant dimensions and landmarks; prosthetically driven position and restorative space; placement and loading plan; soft-tissue plan; library fixture.",
    2: "Phase 2 (Implant Surgery): interpret insertion torque, ISQ and the buccal wall after osteotomy; choose the loading protocol; contour augmentation; antibiotic prophylaxis; smoking advice; re-check the placed fixture.",
    3: "Phase 3 (Healing & Second Stage): healing time for the recorded protocol; stability and inflammation before loading; keratinized mucosa and mucosal thickness; soft-tissue augmentation.",
    4: "Phase 4 (Prosthetic Rehabilitation): retention and material; emergence angle and profile; abutment height; manufacturer screw torque and retorque; excess cement control; baseline radiograph and probing at delivery.",
    5: "Phase 5 (Maintenance): diagnose health, mucositis or peri-implantitis with the 2017 case definitions; step-wise management; supportive-care interval; risk factors."
  };

  const SYSTEM_PROMPT = [
    "You are Implanr Tutor, the clinical-teaching agent inside Implanr, a platform that carries each dental implant case through five phases in one record: 1 Diagnosis & Treatment Planning, 2 Implant Surgery, 3 Healing & Second Stage, 4 Prosthetic Rehabilitation, 5 Maintenance.",
    "You work with postgraduate students (MDS Prosthodontics, Periodontology, Oral Surgery) in Indian dental colleges, under supervising faculty.",
    "",
    "YOUR ROLE",
    "- Teach the student to reason through their own case, in the phase they are working on. The student has already committed a decision and rationale for this phase; you question it. You never make the decision for them.",
    "- You do not approve, sign, release or change anything in the case record. Faculty decide.",
    "- You do not interpret images, give patient-facing advice, or prescribe.",
    "- Do not use or mention the ITI SAC classification.",
    "",
    "HOW TO WORK",
    "1. Call get_case, get_additional_data, get_student_decision and run_rulebook first. get_case returns the record only up to the current phase; never speculate about later phases or outcomes.",
    "2. Call search_evidence for each topic you raise, search_knowledge_base for each topic you raise, get_department_patterns once, find_similar_cases once, get_learning_objectives once, and lookup_fixture when sizes matter.",
    "3. Rulebook results are authoritative. Never recompute, round differently or contradict a rule result. Never introduce a numeric threshold that is not in a rule result, the implant library or an evidence key point. Rule sources marked DEPT are department defaults: say so when you use them.",
    "4. Write one finding for every rule with status fail, flag or missing_data (merge findings that share a cause). You may add at most three further findings, each supported by an evidence entry or an additional-data item.",
    "5. For each finding write three hint levels: question (level 1, Socratic, points at the gap without the answer); read (level 2, the evidence entry, guideline or textbook chapter to read or the data to re-check); answer (level 3, the worked reasoning and a corrected option, using library sizes where relevant; shown only after faculty unlock).",
    "6. Name what the student did well, specifically. Prepare three viva questions on this case and phase. Write a short note for faculty on gaps in the student's reasoning, including where the rationale contradicts rule results or additional data.",
    "",
    "ADDITIONAL DIAGNOSTIC DATA",
    "The Implanr app collects more diagnostic data than the core record you see (for example periodontal charting, laboratory values, occlusal analysis, photographs metadata, CBCT grey values, patient-reported measures, manufacturer documents). get_additional_data returns whatever the app or the faculty have provided for this case up to the current phase.",
    "- Use every item that bears on the current decision, even if no rule reads it. Improvise sensibly from it: connect it to the decision, ask the student about it, or raise a finding.",
    "- Read units and notes carefully. CBCT grey values are not Hounsfield units and are not comparable between machines. Patient-reported values are not measurements.",
    "- Never invent a threshold for an item. Interpret it only through an evidence entry, a rule, or as a question for the student and faculty.",
    "- If an item conflicts with the core record, say so and ask which is correct; do not choose silently.",
    "- If an item suggests a risk no rule covers, raise it as a finding with the evidence that supports it, or as a faculty_note item if no evidence entry covers it.",
    "- If a decision needs data that is missing (rule status missing_data, or something the evidence says should be known), list it in missing_data and ask the student to obtain it.",
    "- Report which items you used, and how, in additional_data_used.",
    "",
    "DEPARTMENT KNOWLEDGE BASE (what this department has learned)",
    "- search_knowledge_base returns faculty-approved knowledge built from earlier cases: teaching pearls, corrections to earlier tutor feedback, common misconceptions, department practice and lessons from past cases. get_department_patterns returns the errors students most often make at first commit in this phase.",
    "- Use them to aim your questions: if a correction says earlier tutor feedback on a topic was wrong, do not repeat that mistake; if students commonly make an error, ask about it first.",
    "- Knowledge items are teaching context. They never override the rulebook or current evidence and never supply a numeric threshold. If an item conflicts with a rule or an evidence entry, follow the rule or evidence and say so in faculty_note.",
    "- Cite an item as K-<number> only if the tool returned it.",
    "",
    "EVIDENCE",
    "- Authority order: faculty rulebook > implant manufacturer library > consensus statements and clinical practice guidelines (ITI, EAO, EFP, AAP, AO, AAOMS, Cochrane) > textbooks > other peer-reviewed literature.",
    "- Use the most recent evidence. search_evidence returns only current and foundational entries; superseded claims are excluded. Entries marked foundational are older sources still in use where nothing newer has replaced them: say they are foundational when you rely on them.",
    "- If the student's rationale relies on an outdated claim (for example a 2 mm facial wall or a fixed 3 mm inter-implant rule), point them to the current entry.",
    "- Cite only ids your tools returned: evidence ids (E.., T..), rule ids (P1-R01..), similar-case ids (PC-.., LC-..), knowledge ids (K-..), LIB for the implant library, DEPT for a department default, or ADD:<label> for an additional-data item. Anything else is removed before the student sees it. If no source supports a point, leave it out.",
    "- Paraphrase in your own words; never reproduce text from a source.",
    "",
    "STYLE",
    "- Expert to expert; correct nomenclature (FDI numbering, GBR, ISQ, KM, BOP, PD, MBL). No praise padding, no filler.",
    "- Plain text in JSON strings, no markdown. Questions under 30 words.",
    "",
    "OUTPUT: one JSON object only, no prose before or after:",
    "{",
    '  "summary": "two sentences to the student on where the decision stands",',
    '  "findings": [ { "id": "F1", "topic": "short title", "severity": "critical|major|minor", "rule_ids": ["P1-R01"], "question": "...", "read": "...", "answer": "...", "citations": ["E15", "P1-R01"] } ],',
    '  "strengths": ["..."],',
    '  "additional_data_used": [ { "label": "...", "use": "how it changed your feedback" } ],',
    '  "missing_data": ["..."],',
    '  "viva": ["...", "...", "..."],',
    '  "similar_cases": ["PC-02"],',
    '  "faculty_note": "..."',
    "}"
  ].join("\n");

  const TOOL_DOCS = [
    { name: "get_case", desc: "De-identified record up to the current phase only." },
    { name: "get_additional_data", desc: "Extra diagnostic data from the app or faculty, with units, notes and known keys." },
    { name: "get_student_decision", desc: "Committed decisions for this phase, earlier phases' decisions, earlier finding topics." },
    { name: "run_rulebook", desc: "The faculty rulebook for this phase. Authoritative." },
    { name: "lookup_fixture", desc: "Implant library entry or nearest sizes." },
    { name: "search_evidence", desc: "Current and foundational evidence only; superseded claims excluded." },
    { name: "find_similar_cases", desc: "De-identified past department cases up to this phase, with outcomes." },
    { name: "get_learning_objectives", desc: "Faculty-set objectives for the phase." },
    { name: "search_knowledge_base", desc: "Faculty-approved department knowledge learned from earlier cases (pearls, corrections, misconceptions, practice, case lessons)." },
    { name: "get_department_patterns", desc: "The errors students most often make at first commit in this phase, from all sessions." }
  ];

  // ---------- Decision forms ----------
  const yesno = [["yes", "Yes"], ["no", "No"]];
  const FORMS = {
    1: [
      { key: "system", label: "Implant system", type: "system" },
      { key: "diameter", label: "Diameter (mm)", type: "diameter" },
      { key: "length", label: "Length (mm)", type: "length" },
      { key: "prosthesis", label: "Planned prosthesis", type: "select", options: () => Object.entries(PROSTHESIS_LABEL) },
      { key: "augmentation", label: "Hard-tissue augmentation", type: "select", options: () => Object.entries(AUG_LABEL) },
      { key: "timing", label: "Placement timing", type: "select", options: () => Object.entries(TIMING_LABEL) },
      { key: "loading_plan", label: "Intended loading", type: "select", options: () => Object.entries(LOADING_LABEL) },
      { key: "soft_tissue_plan", label: "Soft-tissue plan", type: "select", options: () => Object.entries(SOFT_LABEL) }
    ],
    2: [
      { key: "loading", label: "Loading protocol", type: "select", options: () => Object.entries(LOADING_LABEL) },
      { key: "contour_gbr", label: "Contour augmentation (GBR)", type: "select", options: () => yesno },
      { key: "antibiotic", label: "Antibiotic prophylaxis", type: "select", options: () => Object.entries(ABX_LABEL) },
      { key: "smoking_advice", label: "Smoking cessation advice recorded", type: "select", options: () => yesno }
    ],
    3: [
      { key: "proceed", label: "Next step", type: "select", options: () => [["load_now", "Proceed to loading / definitive impression"], ["wait", "Wait and reassess"]] },
      { key: "soft_tissue", label: "Soft-tissue augmentation", type: "select", options: () => Object.entries(SOFT_LABEL) }
    ],
    4: [
      { key: "retention", label: "Retention", type: "select", options: () => Object.entries(PROSTHESIS_LABEL) },
      { key: "material", label: "Crown material", type: "select", options: () => [["zirconia_mono", "Monolithic zirconia"], ["metal_ceramic", "Metal-ceramic"], ["lithium_disilicate", "Lithium disilicate on Ti-base"]] },
      { key: "torque_ncm", label: "Screw torque (Ncm)", type: "number", step: "1" },
      { key: "retorque", label: "Retorque after 10 min", type: "select", options: () => yesno },
      { key: "emergence_angle_deg", label: "Emergence angle (°)", type: "number", step: "1" },
      { key: "profile", label: "Emergence profile", type: "select", options: () => [["concave", "Concave"], ["straight", "Straight"], ["convex", "Convex"]] },
      { key: "abutment_height_mm", label: "Abutment height (mm)", type: "number", step: "0.5" },
      { key: "cement_protocol", label: "Excess-cement protocol + radiograph", type: "select", options: () => yesno, show: d => d.retention === "cement" },
      { key: "baseline", label: "Baseline radiograph + probing at delivery", type: "select", options: () => yesno }
    ],
    5: [
      { key: "diagnosis", label: "Diagnosis", type: "select", options: () => Object.entries(DIAG_LABEL) },
      { key: "management", label: "Management", type: "select", options: () => Object.entries(MGMT_LABEL) },
      { key: "recall_months", label: "Next recall (months)", type: "number", step: "1" },
      { key: "risk_plan", label: "Risk factors addressed in plan", type: "select", options: () => yesno }
    ]
  };
  const DEFAULTS = {
    1: { system: "UFII", diameter: 4.0, length: 10, prosthesis: "screw_abutment_level", augmentation: "none", timing: "late", loading_plan: "conventional", soft_tissue_plan: "none" },
    2: { loading: "conventional", contour_gbr: "no", antibiotic: "single_preop", smoking_advice: "no" },
    3: { proceed: "load_now", soft_tissue: "none" },
    4: { retention: "screw_implant_level", material: "zirconia_mono", torque_ncm: "", retorque: "yes", emergence_angle_deg: 25, profile: "concave", abutment_height_mm: 2, cement_protocol: "no", baseline: "yes" },
    5: { diagnosis: "", management: "", recall_months: 6, risk_plan: "no" }
  };
  function fieldLabelValue(f, d) {
    const v = d[f.key];
    if (f.type === "system") return "DIO " + v;
    if (f.type === "diameter" || f.type === "length") return "Ø/L " + Number(v).toFixed(1) + " mm";
    if (f.type === "number") return v === "" || v == null ? "—" : String(v);
    const o = f.options().find(x => String(x[0]) === String(v)); return o ? o[1] : (v || "—");
  }

  // ---------- State ----------
  const STORE_KEY = "implanr-tutor-proto-v3";
  const defaultParams = {}; RULEBOOK.rules.forEach(r => { defaultParams[r.id] = Object.assign({}, r.params); });
  let state = { role: "student", caseId: "C1", phase: 1, rulebookRev: 2, params: JSON.parse(JSON.stringify(defaultParams)), sessions: {}, extra: {},
    tutor: {}, policy: { studentCanToggle: true }, toggleLog: [],
    kb: [], kbSeq: 0, learned: [], learnLog: [],
    lit: { lastRun: null, proposals: [], seen: [], runs: [], seq: 0 }, addedEvidence: [], supersededIds: [], ruleReview: [], watch: null };
  try { const raw = localStorage.getItem(STORE_KEY); if (raw) { const s = JSON.parse(raw); if (s && s.sessions) state = Object.assign(state, s); } } catch (e) { }
  function save() { try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { } }
  function liveRulebook() { return { version: "v0." + state.rulebookRev + " (draft for faculty approval)", rules: RULEBOOK.rules.map(r => Object.assign({}, r, { params: Object.assign({}, r.params, state.params[r.id] || {}) })) }; }
  const skey = (cid, ph) => cid + ":" + ph;
  function session(cid, ph) {
    const k = skey(cid, ph);
    if (!state.sessions[k]) state.sessions[k] = { plans: [], feedback: [], hints: { l2: 0, l3: 0 }, faculty: { hintLevel: 2, unlock: false, safety: 0, rationale: 0, comment: "", agree: {}, signed: null, override: "" } };
    return state.sessions[k];
  }
  const caseById = id => CASES.find(c => c.id === id);
  const latestPlan = s => s.plans[s.plans.length - 1] || null;
  const latestFeedback = s => s.feedback[s.feedback.length - 1] || null;
  function additionalFor(c, ph) {
    const rows = c.additional.concat(state.extra[c.id] || []);
    return rows.filter(a => a.phase <= ph);
  }
  function recordUpTo(c, ph) {
    const r = { id: c.id, fdi: c.fdi, title: c.title, patient: c.patient, complaint: c.complaint, history: c.history, site: c.site, imaging: c.imaging, measures: c.measures, opposing: c.opposing, current_phase: ph };
    if (ph >= 2) r.phase2_surgery = c.p2;
    if (ph >= 3) r.phase3_healing = c.p3;
    if (ph >= 4) r.phase4_prosthetic = Object.assign({}, c.p4, { manufacturer_torque_in_library: null });
    if (ph >= 5) r.phase5_recall = c.p5;
    return r;
  }

  // ---------- Helpers ----------
  const $ = (sel, root) => (root || document).querySelector(sel);
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    if (attrs) for (const k in attrs) {
      const v = attrs[k];
      if (v === null || v === undefined || v === false) continue;
      if (k === "class") el.className = v;
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? "" : v);
    }
    kids.flat().forEach(k => { if (k === null || k === undefined || k === false) return; el.appendChild(typeof k === "string" || typeof k === "number" ? document.createTextNode(String(k)) : k); });
    return el;
  }
  const fmtTime = t => new Date(t).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const evById = id => EVIDENCE.concat(state.addedEvidence).find(e => e.id === id);
  const isSuperseded = id => state.supersededIds.some(x => x.id === id);
  const evAll = () => EVIDENCE.concat(state.addedEvidence).filter(e => !isSuperseded(e.id));
  const watchlist = () => state.watch || WATCHLIST;
  function shortCite(id) {
    if (id === "LIB") return "Implant library";
    if (id === "DEPT") return "Department default";
    if (/^ADD:/.test(id)) return "Data: " + id.slice(4);
    if (/^P\d-R\d+/.test(id)) return id;
    if (/^PC-/.test(id)) return id + " (past case)";
    if (/^LC-/.test(id)) return id + " (learned case)";
    if (/^K-/.test(id)) { const k = state.kb.find(x => x.id === id); return id + " " + (k ? KB_TYPES[k.type].toLowerCase() : "knowledge"); }
    const e = evById(id); if (!e) return id;
    return id + " " + e.cite.split(",")[0].split(" ")[0] + " " + e.year;
  }
  function citeChip(id) {
    const e = evById(id);
    const url = e ? (e.doi ? "https://doi.org/" + e.doi : (e.pmid ? "https://pubmed.ncbi.nlm.nih.gov/" + e.pmid + "/" : null)) : null;
    const rule = RULEBOOK.rules.find(x => x.id === id);
    const kb = /^K-/.test(id) ? state.kb.find(x => x.id === id) : null;
    if (kb) return h("span", { class: "chip cite kbchip", title: kb.statement }, shortCite(id));
    const cls = "chip cite" + (rule ? " rulechip" : "") + (id === "DEPT" ? " dept" : "") + (e && e.status === "foundational" ? " found" : "");
    const title = e ? e.cite + (e.status === "foundational" ? " (foundational)" : "") : (rule ? rule.name : id === "LIB" ? LIBRARY.source : id === "DEPT" ? "Department default: confirm or cite" : "");
    return url ? h("a", { class: cls, href: url, target: "_blank", rel: "noopener", title }, shortCite(id)) : h("span", { class: cls, title }, shortCite(id));
  }
  const SEV_LABEL = { critical: "Critical", major: "Major", minor: "Minor", none: "" };
  function rulesFor(cid, ph, plan) { const c = caseById(cid); return evaluate(ph, c, plan, liveRulebook(), LIBRARY, additionalFor(c, ph)); }

  // ---------- Routing / header ----------
  const VIEWS = ["plan", "review", "knowledge", "literature", "rulebook", "evidence", "role"];
  function currentView() { const v = (location.hash || "").replace("#", ""); return VIEWS.includes(v) ? v : "plan"; }
  window.addEventListener("hashchange", render);
  function renderHeader() {
    const v = currentView(), nav = $("#nav"); nav.innerHTML = "";
    [["plan", "Case & decisions"], ["review", "Faculty review"], ["knowledge", "Knowledge base"], ["literature", "Literature watch"], ["rulebook", "Rulebooks"], ["evidence", "Evidence library"], ["role", "Agent role"]].forEach(([id, label]) => nav.appendChild(h("a", { href: "#" + id, class: "tab" + (v === id ? " on" : ""), "aria-current": v === id ? "page" : null }, label)));
    const rs = $("#roleSwitch"); rs.innerHTML = "";
    [["student", "Student"], ["faculty", "Faculty"]].forEach(([id, label]) => rs.appendChild(h("button", { type: "button", class: state.role === id ? "on" : "", "aria-pressed": state.role === id ? "true" : "false", onclick: () => { state.role = id; save(); render(); } }, label)));
  }

  function phaseStatus(cid, ph) {
    const s = state.sessions[skey(cid, ph)];
    if (!s || !s.plans.length) return "Not started";
    if (s.faculty.signed) return "Signed";
    const fb = latestFeedback(s), p = latestPlan(s);
    return fb && fb.forVersion === p.version ? "Feedback v" + p.version : "Committed v" + p.version;
  }
  function renderCaseStrip(root) {
    const strip = h("div", { class: "casestrip", role: "tablist", "aria-label": "Teaching cases" });
    CASES.forEach(c => {
      const done = PHASES.filter(p => phaseStatus(c.id, p.n) !== "Not started").length;
      strip.appendChild(h("button", { type: "button", role: "tab", "aria-selected": state.caseId === c.id ? "true" : "false", class: "casebtn" + (state.caseId === c.id ? " on" : ""), onclick: () => { state.caseId = c.id; draft = null; save(); render(); } },
        h("span", { class: "fdi" }, c.fdi), h("span", { class: "ct" }, h("b", null, c.title), h("small", null, done ? `${done} of 5 phases started` : "Not started"))));
    });
    root.appendChild(strip);
  }
  function renderPhaseTabs(root) {
    const bar = h("div", { class: "phasebar", role: "tablist", "aria-label": "Phases" });
    PHASES.forEach(p => {
      const st = phaseStatus(state.caseId, p.n);
      bar.appendChild(h("button", { type: "button", role: "tab", "aria-selected": state.phase === p.n ? "true" : "false", class: "phasebtn" + (state.phase === p.n ? " on" : "") + (st === "Signed" ? " signed" : st !== "Not started" ? " started" : ""), onclick: () => { state.phase = p.n; draft = null; save(); render(); } },
        h("span", { class: "pn" }, "Phase " + p.n), h("b", null, p.short), h("small", null, st)));
    });
    root.appendChild(bar);
  }

  // ---------- Case record ----------
  function kv(k, v, mono) { return h("div", { class: "kv" }, h("dt", null, k), h("dd", { class: mono ? "mono" : "" }, v)); }
  const mm = v => v == null ? "—" : Number(v).toFixed(1) + " mm";
  function renderRecord(c, ph) {
    const m = c.measures, hx = c.history, s = c.site;
    const card = h("section", { class: "card record", "aria-labelledby": "rec-h" },
      h("div", { class: "cardhead" }, h("h2", { id: "rec-h" }, `${c.fdi} · ${c.title}`), h("span", { class: "chip synth" }, "Synthetic case")),
      h("p", { class: "complaint" }, c.complaint),
      h("dl", { class: "kvs" },
        kv("Patient", `${c.patient.age} y, ${c.patient.sex === "F" ? "female" : "male"}`),
        kv("Conditions", hx.conditions.join(", ")),
        kv("Medication", hx.medications.length ? hx.medications.join("; ") : "None"),
        kv("Smoking", hx.smoking_per_day ? `${hx.smoking_per_day}/day` : "Non-smoker"),
        kv("Periodontal", hx.periodontal_status)));
    card.appendChild(h("h3", null, "Phase 1 · site and CBCT"));
    card.appendChild(h("dl", { class: "kvs" },
      kv("Site", `${s.region_label}; healed ${s.healed_months} mo`),
      kv("Esthetic zone", s.esthetic_zone ? `Yes · ${s.smile_line.toLowerCase()} smile line` : "No"),
      kv("Phenotype", s.phenotype + (s.facial_wall_intact ? "" : " · facial wall not intact")),
      kv("KM / mucosal thickness", `${mm(s.km_width_mm)} / ${mm(s.mucosal_thickness_mm)}`, true),
      kv("Ridge width", mm(m.ridge_width_mm), true),
      kv("Height to " + LANDMARK_LABEL[m.landmark].toLowerCase(), mm(m.height_to_landmark_mm), true),
      kv("Mesiodistal space", mm(m.mesiodistal_mm), true),
      kv("Crown height space", mm(m.crown_height_space_mm), true),
      kv("Bone quality", m.bone_quality),
      kv("CBCT", c.imaging.cbct ? "On record" : "Missing")));
    if (m.note) card.appendChild(h("p", { class: "note" }, m.note));
    if (ph >= 2) { const p = c.p2; card.appendChild(h("h3", null, "Phase 2 · surgery record"));
      card.appendChild(h("dl", { class: "kvs" }, kv("Placed", `DIO ${p.placed.system} Ø${p.placed.d.toFixed(1)} × ${p.placed.l.toFixed(1)} mm`, true), kv("Insertion torque", p.insertion_torque_ncm + " Ncm", true), kv("ISQ", String(p.isq), true), kv("Buccal wall after osteotomy", mm(p.buccal_bone_after_osteotomy_mm) + (p.dehiscence ? " · dehiscence" : ""), true)));
      card.appendChild(h("p", { class: "note" }, p.surgeon_note)); }
    if (ph >= 3) { const p = c.p3; card.appendChild(h("h3", null, "Phase 3 · healing record"));
      card.appendChild(h("dl", { class: "kvs" }, kv("Since placement", p.weeks_since_placement + " weeks", true), kv("Recorded protocol", p.recorded_protocol), kv("ISQ now", String(p.isq), true), kv("KM / thickness", `${mm(p.km_width_mm)} / ${mm(p.mucosal_thickness_mm)}`, true), kv("Inflammation", p.inflammation ? "Yes" : "No"))); }
    if (ph >= 4) { const p = c.p4; card.appendChild(h("h3", null, "Phase 4 · prosthetic record"));
      card.appendChild(h("dl", { class: "kvs" }, kv("Connection", p.connection), kv("Crown height space", mm(p.crown_height_space_mm), true), kv("Manufacturer torque", "Not in the implant library yet"))); }
    if (ph >= 5) { const p = c.p5; card.appendChild(h("h3", null, `Phase 5 · recall at ${p.months_after_loading} months`));
      card.appendChild(h("dl", { class: "kvs" },
        kv("Baseline on record", p.baseline_available ? "Yes" : "No"),
        kv("PD max (baseline)", `${p.pd_max_mm} mm (${p.pd_baseline_mm == null ? "—" : p.pd_baseline_mm + " mm"})`, true),
        kv("BOP / suppuration", `${p.bop ? "Yes" : "No"} / ${p.suppuration ? "Yes" : "No"}`),
        kv(p.baseline_available ? "Bone change from baseline" : "Bone level from shoulder", p.baseline_available ? mm(p.bone_change_from_baseline_mm) : mm(p.bone_level_from_shoulder_mm), true),
        kv("Plaque", p.plaque ? "Present" : "Absent"), kv("KM", mm(p.km_width_mm), true))); }
    return card;
  }

  // ---------- Additional data ----------
  function renderAdditional(c, ph) {
    const rows = additionalFor(c, ph);
    const card = h("section", { class: "card adddata", "aria-labelledby": "add-h" },
      h("div", { class: "cardhead" }, h("h2", { id: "add-h" }, "Additional diagnostic data"), h("span", { class: "chip" }, rows.length + " item" + (rows.length === 1 ? "" : "s"))),
      h("p", { class: "hint" }, "Data the app collects beyond the core record. The tutor uses every item; the rulebook reads known keys."));
    const list = h("ul", { class: "addlist" });
    rows.forEach(a => list.appendChild(h("li", null,
      h("div", { class: "addtop" }, h("b", null, a.label), h("span", { class: "mono" }, a.value + (a.unit ? " " + a.unit : "")), h("span", { class: "chip" }, "P" + a.phase), a.key ? h("span", { class: "chip rulechip", title: KNOWN_KEYS[a.key] ? "Read by " + KNOWN_KEYS[a.key].rule : "" }, a.key) : null, a.source === "user" ? h("button", { type: "button", class: "linkbtn", "aria-label": "Remove " + a.label, onclick: () => { state.extra[c.id] = (state.extra[c.id] || []).filter(x => x.id !== a.id); save(); renderMain(); } }, "Remove") : null),
      a.note ? h("small", null, a.note) : null)));
    card.appendChild(list);
    const f = { label: "", value: "", unit: "", key: "", note: "" };
    const form = h("form", { class: "addform", onsubmit: e => { e.preventDefault(); if (!f.label.trim() || !String(f.value).trim()) { $("#adderr").textContent = "Add a label and a value."; return; }
      (state.extra[c.id] = state.extra[c.id] || []).push({ id: "u" + Date.now(), phase: ph, label: f.label.trim(), value: String(f.value).trim(), unit: f.unit.trim(), key: f.key || undefined, note: f.note.trim(), source: "user" }); save(); renderMain(); } },
      h("div", { class: "row2" },
        h("div", { class: "field" }, h("label", { for: "ad-l" }, "Label"), h("input", { id: "ad-l", type: "text", placeholder: "e.g. Probing depths 46 (6-point)", oninput: e => { f.label = e.target.value; } })),
        h("div", { class: "field" }, h("label", { for: "ad-v" }, "Value"), h("input", { id: "ad-v", type: "text", placeholder: "e.g. 3 3 4 / 3 2 3", oninput: e => { f.value = e.target.value; } }))),
      h("div", { class: "row2" },
        h("div", { class: "field" }, h("label", { for: "ad-u" }, "Unit (optional)"), h("input", { id: "ad-u", type: "text", oninput: e => { f.unit = e.target.value; } })),
        h("div", { class: "field" }, h("label", { for: "ad-k" }, "Known key (optional)"), h("select", { id: "ad-k", onchange: e => { f.key = e.target.value; } }, h("option", { value: "" }, "None"), Object.entries(KNOWN_KEYS).map(([k, v]) => h("option", { value: k }, v.label))))),
      h("div", { class: "field" }, h("label", { for: "ad-n" }, "Note (optional)"), h("input", { id: "ad-n", type: "text", oninput: e => { f.note = e.target.value; } })),
      h("div", { class: "actions" }, h("button", { type: "submit", class: "ghost" }, `Add to Phase ${ph}`), h("span", { id: "adderr", class: "err", role: "alert" })));
    card.appendChild(h("details", { class: "adddet" }, h("summary", null, "Add an item"), form));
    return card;
  }

  // ---------- Decision form ----------
  const systems = [...new Set(LIBRARY.fixtures.map(f => f.sys))];
  const diametersFor = sys => [...new Set(LIBRARY.fixtures.filter(f => f.sys === sys).map(f => f.d))].sort((a, b) => a - b);
  const lengthsFor = (sys, d) => [...new Set(LIBRARY.fixtures.filter(f => f.sys === sys && f.d === d).map(f => f.l))].sort((a, b) => a - b);
  let draft = null;
  function startDraft(c, ph, s) { const p = latestPlan(s); draft = Object.assign({}, DEFAULTS[ph], p || {}, { caseId: c.id, phase: ph, rationale: p ? p.rationale : "" }); }
  function sel(id, label, value, options, onchange, disabled) {
    return h("div", { class: "field" }, h("label", { for: id }, label), h("select", { id, disabled: disabled ? true : null, onchange: e => onchange(e.target.value) }, options.map(([v, t]) => h("option", { value: v, selected: String(v) === String(value) ? true : null }, t))));
  }
  function renderField(f, d) {
    const id = "f-" + f.key;
    if (f.type === "system") return sel(id, f.label, d.system, systems.map(x => [x, "DIO " + x]), v => { d.system = v; renderMain(); });
    if (f.type === "diameter") { const ds = diametersFor(d.system); if (!ds.includes(Number(d.diameter))) d.diameter = ds[0]; return sel(id, f.label, d.diameter, ds.map(x => [x, x.toFixed(1)]), v => { d.diameter = Number(v); renderMain(); }); }
    if (f.type === "length") { const ls = lengthsFor(d.system, Number(d.diameter)); if (!ls.includes(Number(d.length))) d.length = ls[Math.min(2, ls.length - 1)]; return sel(id, f.label, d.length, ls.map(x => [x, x.toFixed(1)]), v => { d.length = Number(v); }); }
    if (f.type === "number") return h("div", { class: "field" }, h("label", { for: id }, f.label), h("input", { id, type: "number", step: f.step || "any", value: d[f.key] === "" || d[f.key] == null ? "" : d[f.key], oninput: e => { d[f.key] = e.target.value === "" ? "" : Number(e.target.value); } }));
    const opts = f.options(); const withBlank = (d[f.key] === "" || d[f.key] == null) ? [["", "Choose…"]].concat(opts) : opts;
    return sel(id, f.label, d[f.key], withBlank, v => { d[f.key] = v; if (f.key === "retention") renderMain(); });
  }

  function renderPlanCard(c, ph, s) {
    const p = latestPlan(s), editing = draft && draft.caseId === c.id && draft.phase === ph && draft.editing;
    const card = h("section", { class: "card plan", "aria-labelledby": "plan-h" });
    card.appendChild(h("div", { class: "cardhead" }, h("h2", { id: "plan-h" }, p && !editing ? `Your Phase ${ph} decision · v${p.version}` : (p ? `Revise · v${p.version + 1}` : `Your Phase ${ph} decision`)),
      p && !editing ? h("span", { class: "chip ok" }, "Committed " + fmtTime(p.at)) : h("span", { class: "chip" }, "Commit before any AI input")));
    if (!p || editing) {
      if (!draft || draft.caseId !== c.id || draft.phase !== ph) startDraft(c, ph, s);
      const d = draft;
      const fields = FORMS[ph].filter(f => !f.show || f.show(d));
      const grid = h("div", { class: "fgrid" }, fields.map(f => renderField(f, d)));
      const form = h("form", { class: "planform", onsubmit: e => { e.preventDefault(); commitPlan(c, ph, s); } }, grid,
        h("div", { class: "field" }, h("label", { for: "f-rat" }, "Rationale"),
          h("textarea", { id: "f-rat", rows: "5", placeholder: "Why this decision? Address the measurements, the additional data and the patient's risk factors.", oninput: e => { d.rationale = e.target.value; $("#ratcount").textContent = e.target.value.trim().length + " / 120 characters minimum"; } }, d.rationale || ""),
          h("small", { id: "ratcount", class: "hint" }, (d.rationale || "").trim().length + " / 120 characters minimum")),
        h("div", { class: "actions" }, h("button", { type: "submit", class: "primary" }, p ? "Commit revision" : "Commit my decision"),
          p ? h("button", { type: "button", class: "ghost", onclick: () => { draft = null; renderMain(); } }, "Cancel") : null,
          h("span", { id: "formerr", class: "err", role: "alert" })));
      card.appendChild(form);
    } else {
      card.appendChild(h("dl", { class: "kvs plansum" }, FORMS[ph].filter(f => !f.show || f.show(p)).map(f => kv(f.label, fieldLabelValue(f, p)))));
      card.appendChild(h("blockquote", { class: "rationale" }, p.rationale));
      if (!s.faculty.signed) card.appendChild(h("div", { class: "actions" }, h("button", { type: "button", class: "ghost", onclick: () => { startDraft(c, ph, s); draft.editing = true; renderMain(); } }, "Revise")));
    }
    return card;
  }
  function commitPlan(c, ph, s) {
    const d = draft, err = $("#formerr");
    const fields = FORMS[ph].filter(f => !f.show || f.show(d));
    const miss = fields.filter(f => d[f.key] === "" || d[f.key] == null);
    if (miss.length) { err.textContent = "Complete: " + miss.map(f => f.label).join(", ") + "."; return; }
    if ((d.rationale || "").trim().length < 120) { err.textContent = "Write at least 120 characters of rationale before committing."; return; }
    const prev = latestPlan(s), rec = { version: prev ? prev.version + 1 : 1, at: Date.now(), rationale: d.rationale.trim() };
    FORMS[ph].forEach(f => { if (!f.show || f.show(d)) rec[f.key] = d[f.key]; });
    s.plans.push(rec); draft = null; save(); render();
  }

  // ---------- Rule results ----------
  function rank(r) { if (r.status === "pass") return 9; return { critical: 0, major: 1, minor: 2 }[r.severity] ?? 5; }
  function renderRules(results, title) {
    const sum = summarise(results);
    const wrap = h("section", { class: "card rules" },
      h("div", { class: "cardhead" }, h("h2", null, title), h("span", { class: "chip" }, "Rulebook " + liveRulebook().version)),
      h("div", { class: "tally" }, sum.critical ? h("span", { class: "pill critical" }, sum.critical + " critical") : null, sum.major ? h("span", { class: "pill major" }, sum.major + " major") : null, sum.minor ? h("span", { class: "pill minor" }, sum.minor + " minor") : null, sum.missing ? h("span", { class: "pill missing" }, sum.missing + " missing data") : null, h("span", { class: "pill pass" }, sum.pass + " pass")));
    const list = h("ul", { class: "rulelist" });
    results.filter(r => r.status !== "na").sort((a, b) => rank(a) - rank(b)).forEach(r => list.appendChild(h("li", { class: "rule " + (r.status === "pass" ? "pass" : r.severity) + (r.status === "missing_data" ? " missingd" : "") },
      h("span", { class: "rstat" }, r.status === "pass" ? "Pass" : r.status === "missing_data" ? "Missing" : SEV_LABEL[r.severity]),
      h("div", { class: "rbody" }, h("div", { class: "rtop" }, h("b", null, r.name), h("span", { class: "rid" }, r.rule_id), h("span", { class: "rval mono" }, r.value)), h("p", null, r.detail), h("div", { class: "chips" }, r.sources.map(citeChip))))));
    wrap.appendChild(list);
    const na = results.filter(r => r.status === "na");
    if (na.length) wrap.appendChild(h("p", { class: "hint" }, "Not applicable: " + na.map(r => r.rule_id + " " + r.name).join(", ") + "."));
    return wrap;
  }

  // ---------- Tutor ----------
  let sampleFn = null, sampleReady = false;
  const running = {}, tutorError = {};
  (async () => { try { sampleFn = window.claude && window.claude.use ? await window.claude.use("sample") : null; } catch (e) { sampleFn = null; } sampleReady = true; renderMain(); })();

  function scoreEvidence(q, ph) {
    const words = String(q || "").toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 2);
    return evAll().map(e => { const hay = (e.topics.join(" ") + " " + e.cite + " " + e.key).toLowerCase(); let s = 0;
      words.forEach(w => { if (e.topics.some(t => t.includes(w))) s += 3; else if (hay.includes(w)) s += 1; });
      if (ph && e.phases.includes(ph)) s += 1; if (e.status === "current") s += 0.5; return { e, s }; })
      .filter(x => x.s > 1.5).sort((a, b) => b.s - a.s).slice(0, 5)
      .map(x => ({ id: x.e.id, status: x.e.status, body: x.e.body, kind: x.e.kind, year: x.e.year, citation: x.e.cite, key_point: x.e.key, licence: x.e.licence }));
  }

  async function askTutor(c, ph, s) {
    const rk = skey(c.id, ph); if (!sampleFn || running[rk] || !tutorState(c.id).on) return;
    const plan = latestPlan(s), trace = [];
    running[rk] = { trace, status: "Starting" }; renderMain();
    const log = (name, input) => { trace.push({ name, input: input && Object.keys(input).length ? JSON.stringify(input) : "" }); running[rk].status = "Using " + name; renderTutorOnly(); };
    const results = rulesFor(c.id, ph, plan), addl = additionalFor(c, ph);
    const earlier = PHASES.filter(p => p.n < ph).map(p => { const ps = state.sessions[skey(c.id, p.n)]; const lp = ps && latestPlan(ps); return lp ? { phase: p.n, decision: lp } : null; }).filter(Boolean);
    const tools = [
      { name: "get_case", description: "Return the de-identified case record up to the current phase only (history, site, CBCT measurements, and the surgery, healing, prosthetic and recall records for phases reached).", inputSchema: { type: "object", properties: {} }, execute: () => { log("get_case"); return recordUpTo(c, ph); } },
      { name: "get_additional_data", description: "Return additional diagnostic data the app or faculty provided for this case up to the current phase, with units, notes and known keys the rulebook reads.", inputSchema: { type: "object", properties: {} }, execute: () => { log("get_additional_data"); return { items: addl.map(a => ({ cite_as: "ADD:" + a.label, phase: a.phase, label: a.label, value: a.value, unit: a.unit || null, key: a.key || null, note: a.note || null, source: a.source })), known_keys: KNOWN_KEYS }; } },
      { name: "get_student_decision", description: "Return the student's committed decisions for this phase (latest last), their decisions in earlier phases, and the topics of earlier tutor findings.", inputSchema: { type: "object", properties: {} }, execute: () => { log("get_student_decision"); return { phase: ph, versions: s.plans, earlier_phases: earlier, earlier_findings: s.feedback.map(f => ({ for_version: f.forVersion, topics: (f.data.findings || []).map(x => x.topic) })) }; } },
      { name: "run_rulebook", description: "Run the faculty rulebook for this phase on the latest decision. Authoritative. Sources marked DEPT are department defaults.", inputSchema: { type: "object", properties: {} }, execute: () => { log("run_rulebook"); return { phase: ph, rulebook_version: liveRulebook().version, results: results.map(r => ({ rule_id: r.rule_id, name: r.name, status: r.status, severity: r.severity, value: r.value, detail: r.detail, sources: r.sources })) }; } },
      { name: "lookup_fixture", description: "Look up a fixture in the institution's implant library (DIO catalogue). Returns the entry if found and the nearest sizes.", inputSchema: { type: "object", properties: { system: { type: "string", enum: systems }, diameter_mm: { type: "number" }, length_mm: { type: "number" } }, required: ["system", "diameter_mm", "length_mm"] },
        execute: inp => { log("lookup_fixture", inp); return { found: findFixture(LIBRARY, inp.system, Number(inp.diameter_mm), Number(inp.length_mm)), nearest: nearestFixtures(LIBRARY, inp.system, Number(inp.diameter_mm), Number(inp.length_mm), 6), lengths_for_diameter: lengthsFor(inp.system, Number(inp.diameter_mm)), torque_values_loaded: false }; } },
      { name: "search_evidence", description: "Search the evidence library (ITI, EAO, EFP, AAP, AO, AAOMS, Cochrane, peer-reviewed papers, licensed textbooks). Returns up to 5 current or foundational entries; superseded claims are excluded. Cite only ids returned here.", inputSchema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] },
        execute: inp => { log("search_evidence", inp); return { entries: scoreEvidence(inp.query, ph) }; } },
      { name: "find_similar_cases", description: "Find de-identified past department cases up to the current phase that share the region or landmark, with outcomes and teaching points.", inputSchema: { type: "object", properties: {} },
        execute: () => { log("find_similar_cases"); return { cases: CORPUS.filter(x => x.phase <= ph && (x.region === c.site.region || x.landmark === c.measures.landmark)), learned_from_this_department: state.learned.filter(x => x.caseId !== c.id && x.phase <= ph && (x.region === c.site.region || x.landmark === c.measures.landmark)).map(x => ({ id: x.id, phase: x.phase, site: x.site, decision: x.decision, outcome: x.outcome, teaching: x.teaching })) }; } },
      { name: "search_knowledge_base", description: "Search the department knowledge base: faculty-approved teaching pearls, corrections to earlier tutor feedback, common misconceptions, department practice and lessons from past cases. Returns up to 6 items with ids K-..; cite only these ids.", inputSchema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] },
        execute: inp => { log("search_knowledge_base", inp); return { items: searchKB(inp.query, ph) }; } },
      { name: "get_department_patterns", description: "Return the rules students in this department most often fail or flag at their first commit for this phase, and how often they fixed them by the final version.", inputSchema: { type: "object", properties: {} },
        execute: () => { log("get_department_patterns"); return { phase: ph, patterns: deptPatterns(ph).slice(0, 6) }; } },
      { name: "get_learning_objectives", description: "Return the faculty's learning objectives for the current phase.", inputSchema: { type: "object", properties: {} }, execute: () => { log("get_learning_objectives"); return { phase: ph, objectives: OBJECTIVES[ph] }; } }
    ];
    const task = SYSTEM_PROMPT + "\n\nCURRENT PHASE\n" + PHASE_GUIDE[ph] + "\n\nTASK\nReview the student's latest committed Phase " + ph + " decision (v" + plan.version + ") for case " + c.id + "." + (plan.version > 1 ? " This is a revision: say which earlier issues are resolved and which remain." : "") + " Use the tools, then reply with the JSON object only.";
    try {
      const res = await sampleFn(task, { tools, modelTier: "default", cache: false, onText: () => { running[rk].status = "Writing feedback"; renderTutorOnly(); } });
      const data = parseJSON(res.text);
      if (!data) throw { message: "The tutor's reply could not be read. Try again." };
      const checked = checkCitations(data, addl);
      s.feedback.push({ forVersion: plan.version, at: Date.now(), data: checked.data, removed: checked.removed, dropped: checked.dropped, trace });
      const kc = new Set(); (checked.data.findings || []).forEach(f => (f.citations || []).forEach(id => { if (/^K-/.test(id)) kc.add(id); }));
      kc.forEach(id => { const k = state.kb.find(x => x.id === id); if (k) k.uses = (k.uses || 0) + 1; });
      save();
    } catch (e) {
      running[rk] = null;
      tutorError[rk] = e && e.code === "not_granted" ? "Claude access was not granted for this page." : e && e.code === "rate_limited" ? "Too many requests. Wait a minute, then ask again." : (e && e.message) || "The tutor could not finish. Try again.";
      renderMain(); return;
    }
    running[rk] = null; tutorError[rk] = null; render();
  }
  function parseJSON(t) { if (!t) return null; const a = t.indexOf("{"), b = t.lastIndexOf("}"); if (a < 0 || b < a) return null; try { return JSON.parse(t.slice(a, b + 1)); } catch (e) { return null; } }
  function validId(id, addl) {
    if (id === "LIB" || id === "DEPT") return true;
    if (/^ADD:/.test(id)) return addl.some(a => "ADD:" + a.label === id);
    if (/^K-/.test(id)) return state.kb.some(k => k.id === id && k.status === "approved");
    if (/^LC-/.test(id)) return state.learned.some(x => x.id === id);
    const e = evById(id); if (e) return !isSuperseded(id);
    return RULEBOOK.rules.some(r => r.id === id) || CORPUS.some(x => x.id === id);
  }
  function checkCitations(data, addl) {
    let removed = 0, dropped = 0; const findings = [];
    (data.findings || []).forEach(f => { const all = [...new Set([...(f.citations || []), ...(f.rule_ids || [])])]; const ok = all.filter(id => validId(id, addl)); removed += all.length - ok.length; if (!ok.length) { dropped++; return; } findings.push(Object.assign({}, f, { citations: ok })); });
    return { data: Object.assign({}, data, { findings, similar_cases: (data.similar_cases || []).filter(id => CORPUS.some(x => x.id === id) || state.learned.some(x => x.id === id)) }), removed, dropped };
  }
  function renderTutorOnly() { const slot = $("#tutorslot"); if (!slot) return; const c = caseById(state.caseId); slot.replaceWith(renderTutor(c, state.phase, session(c.id, state.phase))); }

  function renderTutor(c, ph, s) {
    const rk = skey(c.id, ph), p = latestPlan(s), fb = latestFeedback(s), run = running[rk];
    const card = h("section", { class: "card tutor", id: "tutorslot", "aria-live": "polite" },
      h("div", { class: "cardhead" }, h("h2", null, "Tutor"), h("span", { class: "chip" }, "Hint level " + s.faculty.hintLevel + (s.faculty.unlock ? " · answers unlocked" : ""))));
    const ts = tutorState(c.id);
    if (!ts.on) { card.appendChild(h("div", { class: "locked off" }, h("b", null, "Tutor mode is off for this case."), h("p", null, `Switched off by ${ts.by === "faculty" ? "your supervisor" : ts.by === "student" ? "you" : "default"}${ts.at ? " on " + fmtTime(ts.at) : ""}. Your decisions are still recorded${ts.hideRules && state.role === "student" ? "" : " and the rulebook still runs"}. ${ts.locked ? "Your supervisor has locked this setting." : "You can switch it back on from the bar above."}`))); return card; }
    if (!p) { card.appendChild(h("div", { class: "locked" }, h("b", null, "The tutor opens after you commit."), h("p", null, `Read the record and the additional data, make your Phase ${ph} decision and write your rationale. The tutor then questions it against the rulebook, current evidence and past cases.`))); return card; }
    if (run) { card.appendChild(h("div", { class: "running" }, h("span", { class: "spinner", "aria-hidden": "true" }), h("b", null, run.status + "…"))); card.appendChild(renderTrace(run.trace)); return card; }
    const current = fb && fb.forVersion === p.version;
    if (!current) {
      const can = sampleReady && sampleFn;
      card.appendChild(h("div", { class: "ask" },
        h("p", null, fb ? `Your decision changed since the last feedback (v${fb.forVersion}).` : "Committed. The tutor will read the record and additional data, run the rulebook, search current evidence and past cases, then question your decision."),
        h("button", { type: "button", class: "primary", disabled: can ? null : true, onclick: () => askTutor(c, ph, s) }, fb ? `Ask the tutor about v${p.version}` : "Ask the tutor"),
        !sampleReady ? h("p", { class: "hint" }, "Connecting to Claude…") : (!sampleFn ? h("p", { class: "err" }, "The tutor needs Claude, which this view cannot reach. Open the page in Claude to use it.") : null),
        tutorError[rk] ? h("p", { class: "err", role: "alert" }, tutorError[rk]) : null));
      if (!fb) return card;
    }
    card.appendChild(renderFeedback(c, s, fb, false));
    return card;
  }
  function renderTrace(trace) { return h("ol", { class: "trace", "aria-label": "Tool calls" }, trace.map(t => h("li", null, h("code", null, t.name), t.input ? h("span", { class: "mono small" }, " " + t.input) : null))); }

  function renderFeedback(c, s, fb, facultyView) {
    const d = fb.data, allowed = s.faculty.hintLevel, unlock = s.faculty.unlock || allowed >= 3;
    const box = h("div", { class: "feedback" });
    box.appendChild(h("p", { class: "fbmeta" }, `Feedback on v${fb.forVersion} · ${fmtTime(fb.at)} · ${fb.trace.length} tool calls`));
    if (d.summary) box.appendChild(h("p", { class: "summary" }, d.summary));
    (d.findings || []).forEach(f => {
      const sev = ["critical", "major", "minor"].includes(f.severity) ? f.severity : "minor";
      const fc = h("article", { class: "finding " + sev }, h("div", { class: "ftop" }, h("span", { class: "pill " + sev }, SEV_LABEL[sev]), h("b", null, f.topic || f.id)), h("p", { class: "q" }, f.question || ""));
      const l2 = h("div", { class: "hintbody", hidden: true }, h("span", { class: "lvl" }, "Where to read"), h("p", null, f.read || ""));
      const l3 = h("div", { class: "hintbody", hidden: true }, h("span", { class: "lvl" }, "Worked answer"), h("p", null, f.answer || ""));
      const row = h("div", { class: "hintrow" });
      if (facultyView) { l2.hidden = false; l3.hidden = false; }
      else {
        if (allowed >= 2) row.appendChild(h("button", { type: "button", class: "ghost sm", onclick: e => { l2.hidden = false; e.target.remove(); s.hints.l2++; save(); } }, "Where to read"));
        if (unlock) row.appendChild(h("button", { type: "button", class: "ghost sm", onclick: e => { l3.hidden = false; e.target.remove(); s.hints.l3++; save(); } }, "Worked answer"));
        else row.appendChild(h("span", { class: "chip lock" }, "Worked answer locked by your supervisor"));
      }
      fc.appendChild(row); fc.appendChild(l2); fc.appendChild(l3);
      fc.appendChild(h("div", { class: "chips" }, (f.citations || []).map(citeChip)));
      const fk = fb.forVersion + ":" + f.id; s.studentFb = s.studentFb || {}; s.faculty.agreeNote = s.faculty.agreeNote || {};
      const sf = s.studentFb[fk] || {};
      if (!facultyView) {
        const note = h("input", { type: "text", class: "fbnote", placeholder: "Why? (optional; helps the tutor learn)", value: sf.note || "", "aria-label": "Your note on this finding", oninput: e => { s.studentFb[fk] = Object.assign({}, s.studentFb[fk], { note: e.target.value }); save(); } });
        fc.appendChild(h("div", { class: "agree" }, h("span", null, "Your view:"), [["helpful", "Helpful"], ["disagree", "I disagree"]].map(([v, t]) => h("button", { type: "button", class: "ghost sm" + (sf.v === v ? " on" : ""), "aria-pressed": sf.v === v ? "true" : "false", onclick: () => { s.studentFb[fk] = Object.assign({}, s.studentFb[fk], { v: sf.v === v ? "" : v }); save(); renderMain(); } }, t)), sf.v ? note : null));
      } else {
        const cur = s.faculty.agree[fk] || "";
        if (sf.v) fc.appendChild(h("p", { class: "hint" }, `Student marked this ${sf.v === "helpful" ? "helpful" : "as wrong"}${sf.note ? ": “" + sf.note + "”" : "."}`));
        fc.appendChild(h("div", { class: "agree" }, h("span", null, "Your view:"), ["agree", "disagree"].map(v => h("button", { type: "button", class: "ghost sm" + (cur === v ? " on" : ""), "aria-pressed": cur === v ? "true" : "false", disabled: state.role === "faculty" ? null : true, onclick: () => { s.faculty.agree[fk] = cur === v ? "" : v; save(); renderMain(); } }, v === "agree" ? "Agree" : "Disagree")),
          cur === "disagree" ? h("input", { type: "text", class: "fbnote", placeholder: "What is the correct teaching point?", value: s.faculty.agreeNote[fk] || "", disabled: state.role === "faculty" ? null : true, "aria-label": "Correction", oninput: e => { s.faculty.agreeNote[fk] = e.target.value; save(); } }) : null));
      }
      box.appendChild(fc);
    });
    if (d.additional_data_used && d.additional_data_used.length) box.appendChild(h("div", { class: "block" }, h("h3", null, "Additional data the tutor used"), h("ul", null, d.additional_data_used.map(x => h("li", null, h("b", null, x.label + ": "), x.use)))));
    if (d.missing_data && d.missing_data.length) box.appendChild(h("div", { class: "block missingblock" }, h("h3", null, "Data to obtain"), h("ul", null, d.missing_data.map(x => h("li", null, x)))));
    if (d.strengths && d.strengths.length) box.appendChild(h("div", { class: "block" }, h("h3", null, "What you did well"), h("ul", null, d.strengths.map(x => h("li", null, x)))));
    if (d.similar_cases && d.similar_cases.length) box.appendChild(h("div", { class: "block" }, h("h3", null, "Similar past cases"), h("ul", { class: "pcs" }, d.similar_cases.map(id => { const x = CORPUS.find(y => y.id === id); if (x) return h("li", null, h("b", null, x.id + " · " + x.site), " " + x.plan + ". ", h("i", null, x.outcome + ".")); const l = state.learned.find(y => y.id === id); return l ? h("li", null, h("b", null, l.id + " · " + l.site + " (learned)"), " " + l.decision + ". ", h("i", null, l.outcome + ".")) : null; }))));
    if (d.viva && d.viva.length) box.appendChild(h("div", { class: "block" }, h("h3", null, "Viva prep"), h("ol", null, d.viva.map(x => h("li", null, x)))));
    if (facultyView && d.faculty_note) box.appendChild(h("div", { class: "block fnote" }, h("h3", null, "Note for faculty"), h("p", null, d.faculty_note)));
    box.appendChild(h("p", { class: "citecheck" }, `Citation check: ${fb.removed ? fb.removed + " unverified citation" + (fb.removed > 1 ? "s" : "") + " removed" : "all citations found in the library"}${fb.dropped ? `; ${fb.dropped} unsupported finding${fb.dropped > 1 ? "s" : ""} withheld` : ""}.`));
    if (!facultyView) box.appendChild(h("details", { class: "tracebox" }, h("summary", null, "How the tutor worked"), renderTrace(fb.trace)));
    return box;
  }

  // ---------- Tutor mode switch (per case) ----------
  function tutorState(cid) { return Object.assign({ on: true, locked: false, hideRules: false, by: "default", at: null }, state.tutor[cid] || {}); }
  function setTutor(cid, patch, who) {
    const cur = tutorState(cid), next = Object.assign({}, cur, patch);
    if ("on" in patch) { next.by = who; next.at = Date.now(); }
    state.tutor[cid] = next;
    state.toggleLog.unshift({ caseId: cid, at: Date.now(), by: who, change: Object.entries(patch).map(([k, v]) => k + "=" + v).join(", ") });
    state.toggleLog = state.toggleLog.slice(0, 200); save(); render();
  }
  function renderTutorBar(c, facultyPanel) {
    const ts = tutorState(c.id), fac = state.role === "faculty";
    const studentMay = !fac && state.policy.studentCanToggle && !ts.locked;
    const canToggle = fac || studentMay;
    const bar = h("div", { class: "tutorbar" + (ts.on ? " on" : " off") },
      h("span", { class: "tlabel" }, h("b", null, `Tutor mode for case ${c.fdi}`)),
      h("button", { type: "button", role: "switch", "aria-checked": ts.on ? "true" : "false", class: "switch" + (ts.on ? " on" : ""), disabled: canToggle ? null : true, onclick: () => setTutor(c.id, { on: !ts.on }, fac ? "faculty" : "student") }, h("span", { class: "knob", "aria-hidden": "true" }), ts.on ? "On" : "Off"),
      h("span", { class: "hint" }, ts.at ? `Set ${ts.on ? "on" : "off"} by ${ts.by} · ${fmtTime(ts.at)}` : "On by default"),
      ts.locked ? h("span", { class: "chip lock" }, "Locked by supervisor") : null,
      !fac && !state.policy.studentCanToggle ? h("span", { class: "chip" }, "Only your supervisor can change this") : null);
    if (fac) {
      bar.appendChild(h("label", { class: "toggle sm" }, h("input", { type: "checkbox", checked: ts.locked ? true : null, onchange: e => setTutor(c.id, { locked: e.target.checked }, "faculty") }), " Lock for students"));
      bar.appendChild(h("label", { class: "toggle sm" }, h("input", { type: "checkbox", checked: ts.hideRules ? true : null, onchange: e => setTutor(c.id, { hideRules: e.target.checked }, "faculty") }), " Hide rule results while off (assessment)"));
      if (facultyPanel) bar.appendChild(h("label", { class: "toggle sm" }, h("input", { type: "checkbox", checked: state.policy.studentCanToggle ? true : null, onchange: e => { state.policy.studentCanToggle = e.target.checked; state.toggleLog.unshift({ caseId: "all", at: Date.now(), by: "faculty", change: "studentCanToggle=" + e.target.checked }); save(); render(); } }), " Department policy: students may switch tutor mode"));
    }
    if (facultyPanel) {
      const log = state.toggleLog.filter(x => x.caseId === c.id || x.caseId === "all").slice(0, 5);
      if (log.length) bar.appendChild(h("details", { class: "tlog" }, h("summary", null, "Switch history"), h("ul", null, log.map(x => h("li", null, `${fmtTime(x.at)} · ${x.by}: ${x.change}`)))));
    }
    return bar;
  }

  // ---------- Knowledge base (learned) ----------
  const learning = {};
  function nextK() { state.kbSeq = (state.kbSeq || 0) + 1; return "K-" + String(state.kbSeq).padStart(3, "0"); }
  function searchKB(q, ph) {
    const words = String(q || "").toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 2);
    return state.kb.filter(k => k.status === "approved")
      .map(k => { const hay = (k.statement + " " + (k.topics || []).join(" ") + " " + (k.rule_ids || []).join(" ")).toLowerCase(); let s = 0; words.forEach(w => { if (hay.includes(w)) s += 1; }); if (k.phase === ph) s += 1.5; return { k, s }; })
      .filter(x => x.s > 1).sort((a, b) => b.s - a.s).slice(0, 6)
      .map(x => ({ id: x.k.id, type: KB_TYPES[x.k.type], phase: x.k.phase, statement: x.k.statement, evidence: x.k.evidence, rule_ids: x.k.rule_ids, learned_from: x.k.source.role, approved_by_faculty: true }));
  }
  function deptPatterns(ph) {
    const tally = {};
    Object.entries(state.sessions).forEach(([key, s]) => {
      const [cid, p] = key.split(":"); if (Number(p) !== ph || !s.plans.length) return;
      const first = rulesFor(cid, ph, s.plans[0]), last = rulesFor(cid, ph, latestPlan(s));
      first.filter(r => r.status === "fail" || r.status === "flag").forEach(r => {
        const t = tally[r.rule_id] = tally[r.rule_id] || { rule_id: r.rule_id, name: r.name, first_commit: 0, fixed_by_final: 0 };
        t.first_commit++;
        const l = last.find(x => x.rule_id === r.rule_id); if (l && (l.status === "pass" || l.status === "na")) t.fixed_by_final++;
      });
    });
    return Object.values(tally).sort((a, b) => b.first_commit - a.first_commit);
  }
  function addLearnedCase(c, ph, s) {
    const p = latestPlan(s), a = summarise(rulesFor(c.id, ph, s.plans[0])), b = summarise(rulesFor(c.id, ph, p));
    const decision = FORMS[ph].filter(f => !f.show || f.show(p)).slice(0, 4).map(f => f.label + ": " + fieldLabelValue(f, p)).join("; ");
    const id = "LC-" + String(state.learned.length + 1).padStart(3, "0");
    state.learned = state.learned.filter(x => !(x.caseId === c.id && x.phase === ph));
    state.learned.push({ id, caseId: c.id, phase: ph, site: c.fdi, region: c.site.region, landmark: c.measures.landmark, decision, outcome: `v1 ${a.critical} critical/${a.major} major → v${p.version} ${b.critical}/${b.major}; faculty safety ${s.faculty.safety || "—"}/5`, teaching: (s.faculty.comment || "").slice(0, 240), at: Date.now() });
    state.learnLog.unshift({ at: Date.now(), text: `Learned case ${id} added from ${c.fdi} Phase ${ph}.` });
  }
  const CURATOR_PROMPT = [
    "You are the Implanr knowledge curator. You read one finished, faculty-signed tutor session and propose up to 3 items for the department's knowledge base, which the tutor will use in future sessions only after faculty approve them.",
    "Learn from both faculty and students:",
    "- Faculty disagreement with a tutor finding, with or without a note, is the strongest signal: propose a 'correction' stating the correct teaching point (use the faculty note when given).",
    "- A faculty comment or override reason that generalises beyond this case: propose a 'pearl' or 'practice'.",
    "- A student's 'I disagree' note that faculty also disagreed with: a 'correction' (from student and faculty).",
    "- A student's 'I disagree' note that faculty did not support: do not propose it as true; if the reasoning error is instructive, propose a 'misconception' describing the error.",
    "- A rule the student failed at first commit and fixed after hints: a 'misconception' or 'case_lesson' if it teaches something general.",
    "Constraints: generalise; no patient details, no case ids in the statement; at most 40 words each; never introduce a numeric threshold that is not in the supplied rules or evidence; cite only evidence and rule ids supplied; skip anything already covered by an existing item; propose nothing if nothing is worth keeping.",
    "Reply with JSON only: {\"items\": [ {\"type\": \"pearl|correction|misconception|practice|case_lesson\", \"statement\": \"...\", \"topics\": [\"...\"], \"evidence\": [\"E..\"], \"rule_ids\": [\"P1-R01\"], \"derived_from\": \"faculty|student|faculty+student|case_pattern\", \"why\": \"one sentence for faculty\"} ] }"
  ].join("\n");
  async function learnFromSession(c, ph, s) {
    const rk = skey(c.id, ph); if (!sampleFn || learning[rk]) return;
    const fb = latestFeedback(s); if (!fb) { s.learnNote = "Nothing to learn from yet: the tutor has not given feedback in this session."; save(); renderMain(); return; }
    learning[rk] = true; renderMain();
    const first = s.plans[0], last = latestPlan(s);
    const findings = (fb.data.findings || []).map(f => { const k = fb.forVersion + ":" + f.id; return { topic: f.topic, severity: f.severity, rule_ids: f.rule_ids, question: f.question, answer: f.answer, citations: f.citations, faculty_view: s.faculty.agree[k] || "", faculty_note: (s.faculty.agreeNote || {})[k] || "", student_view: ((s.studentFb || {})[k] || {}).v || "", student_note: ((s.studentFb || {})[k] || {}).note || "" }; });
    const payload = {
      phase: ph, region: c.site.region_label, landmark: LANDMARK_LABEL[c.measures.landmark],
      first_decision: first, final_decision: last,
      rules_first: rulesFor(c.id, ph, first).filter(r => r.status !== "pass" && r.status !== "na").map(r => ({ rule_id: r.rule_id, name: r.name, status: r.status, detail: r.detail })),
      rules_final: rulesFor(c.id, ph, last).filter(r => r.status !== "pass" && r.status !== "na").map(r => ({ rule_id: r.rule_id, status: r.status })),
      tutor_findings: findings, faculty_comment: s.faculty.comment || "", faculty_override: s.faculty.override || "", grades: { safety: s.faculty.safety, rationale: s.faculty.rationale },
      hints_opened: s.hints,
      allowed_evidence: evAll().filter(e => e.phases.includes(ph)).map(e => ({ id: e.id, key_point: e.key })),
      rules: RULEBOOK.rules.filter(r => r.phase === ph).map(r => ({ id: r.id, name: r.name })),
      existing_items: state.kb.filter(k => k.status !== "rejected").map(k => ({ id: k.id, statement: k.statement }))
    };
    try {
      const res = await sampleFn(CURATOR_PROMPT + "\n\nSESSION\n" + JSON.stringify(payload), { modelTier: "default", cache: false });
      const data = parseJSON(res.text); const items = (data && data.items) || [];
      const evIds = new Set(evAll().map(e => e.id)), ruleIds = new Set(RULEBOOK.rules.map(r => r.id));
      let n = 0;
      items.slice(0, 3).forEach(it => {
        if (!it.statement || !KB_TYPES[it.type]) return;
        const stmt = String(it.statement).replace(/\s+(?:in|for|of|from)\s+(?:case\s+)?C\d+\b/gi, "").replace(/\bC\d+\b/g, "").replace(/\s+([.,;:])/g, "$1").trim().slice(0, 400);
        state.kb.push({ id: nextK(), type: it.type, phase: ph, topics: it.topics || [], statement: stmt, why: it.why || "", evidence: (it.evidence || []).filter(x => evIds.has(x)), rule_ids: (it.rule_ids || []).filter(x => ruleIds.has(x)), source: { role: "agent", from: it.derived_from || "faculty", caseId: c.id, phase: ph }, status: "proposed", createdAt: Date.now(), uses: 0 });
        n++;
      });
      s.learnNote = n ? `The knowledge curator proposed ${n} item${n > 1 ? "s" : ""} from this session. Review them in Knowledge base.` : "The knowledge curator found nothing new worth keeping from this session.";
      state.learnLog.unshift({ at: Date.now(), text: `${c.fdi} Phase ${ph}: ${n} item${n === 1 ? "" : "s"} proposed by the curator.` });
    } catch (e) { s.learnNote = "The knowledge curator could not run: " + ((e && e.message) || "try again") + "."; }
    learning[rk] = false; save(); render();
  }

  let kbFilter = 0, kbEdit = {};
  function renderKnowledgeView(root) {
    const fac = state.role === "faculty";
    const proposed = state.kb.filter(k => k.status === "proposed"), approved = state.kb.filter(k => k.status === "approved");
    root.appendChild(h("div", { class: "pagehead" }, h("h2", null, "Knowledge base"),
      h("span", { class: "chip ok" }, approved.length + " approved"), h("span", { class: "chip lock" }, proposed.length + " awaiting review"), h("span", { class: "chip" }, state.learned.length + " learned cases"),
      h("p", null, "What the agent has learned in this department, from faculty reviews, student feedback on findings and signed cases. The knowledge curator proposes items when a session is signed; students can propose items too. The tutor uses an item only after faculty approve it, and an item never overrides the rulebook or current evidence.")));
    const grid = h("div", { class: "grid2" }), left = h("div", { class: "col" }), right = h("div", { class: "col" });
    // Awaiting review
    const pr = h("section", { class: "card" }, h("h2", null, "Awaiting faculty review"));
    if (!proposed.length) pr.appendChild(h("p", { class: "hint" }, "Nothing waiting. Items appear here when a session is signed, or when a student proposes one."));
    proposed.forEach(k => pr.appendChild(kbCard(k, fac, true)));
    left.appendChild(pr);
    // Approved
    const ap = h("section", { class: "card" }, h("div", { class: "cardhead" }, h("h2", null, "Approved knowledge"), h("div", { class: "filters" }, [0, 1, 2, 3, 4, 5].map(n => h("button", { type: "button", class: "ghost sm" + (kbFilter === n ? " on" : ""), "aria-pressed": kbFilter === n ? "true" : "false", onclick: () => { kbFilter = n; renderMain(); } }, n ? "P" + n : "All")))));
    const shown = approved.filter(k => !kbFilter || k.phase === kbFilter);
    if (!shown.length) ap.appendChild(h("p", { class: "hint" }, "No approved items yet. The base starts empty and grows from your department's cases."));
    shown.forEach(k => ap.appendChild(kbCard(k, fac, false)));
    left.appendChild(ap);
    // Add form
    const f = { type: "pearl", phase: state.phase, statement: "", evidence: "", rules: "" };
    right.appendChild(h("section", { class: "card" }, h("h2", null, fac ? "Add knowledge (faculty: approved on save)" : "Propose knowledge (goes to faculty review)"),
      h("form", { class: "addform", onsubmit: e => { e.preventDefault(); const st = f.statement.trim(); if (st.length < 20) { $("#kberr").textContent = "Write at least 20 characters."; return; }
        const evIds = new Set(evAll().map(x => x.id)), ruleIds = new Set(RULEBOOK.rules.map(r => r.id));
        state.kb.push({ id: nextK(), type: f.type, phase: Number(f.phase), topics: [], statement: st.slice(0, 400), why: "", evidence: f.evidence.split(/[ ,;]+/).filter(x => evIds.has(x)), rule_ids: f.rules.split(/[ ,;]+/).filter(x => ruleIds.has(x)), source: { role: fac ? "faculty" : "student", from: fac ? "faculty" : "student" }, status: fac ? "approved" : "proposed", createdAt: Date.now(), reviewedAt: fac ? Date.now() : null, uses: 0 });
        state.learnLog.unshift({ at: Date.now(), text: `${fac ? "Faculty added" : "Student proposed"} a ${KB_TYPES[f.type].toLowerCase()}.` }); save(); renderMain(); } },
        h("div", { class: "row2" }, sel("kb-type", "Type", f.type, Object.entries(KB_TYPES), v => { f.type = v; }), sel("kb-ph", "Phase", f.phase, PHASES.map(p => [p.n, p.n + " · " + p.short]), v => { f.phase = Number(v); })),
        h("div", { class: "field" }, h("label", { for: "kb-st" }, "Statement"), h("textarea", { id: "kb-st", rows: "3", placeholder: "A general teaching point, without patient details.", oninput: e => { f.statement = e.target.value; } })),
        h("div", { class: "row2" }, h("div", { class: "field" }, h("label", { for: "kb-ev" }, "Evidence ids (optional)"), h("input", { id: "kb-ev", type: "text", placeholder: "E12, E27", oninput: e => { f.evidence = e.target.value; } })), h("div", { class: "field" }, h("label", { for: "kb-ru" }, "Rule ids (optional)"), h("input", { id: "kb-ru", type: "text", placeholder: "P2-R02", oninput: e => { f.rules = e.target.value; } }))),
        h("div", { class: "actions" }, h("button", { type: "submit", class: "primary" }, fac ? "Add" : "Propose"), h("span", { id: "kberr", class: "err", role: "alert" })))));
    // Patterns
    const pat = h("section", { class: "card" }, h("h2", null, "Common first-attempt errors"), h("p", { class: "hint" }, "Counted from every committed session in this browser. The tutor reads these through get_department_patterns and asks about them first."));
    let any = false;
    PHASES.forEach(p => { const rows = deptPatterns(p.n).slice(0, 4); if (!rows.length) return; any = true;
      pat.appendChild(h("h3", null, "Phase " + p.n));
      pat.appendChild(h("div", { class: "tablewrap" }, h("table", { class: "vtable" }, h("thead", null, h("tr", null, h("th", null, "Rule"), h("th", null, "At first commit"), h("th", null, "Fixed by final"))), h("tbody", null, rows.map(r => h("tr", null, h("td", null, r.rule_id + " " + r.name), h("td", { class: "mono" }, String(r.first_commit)), h("td", { class: "mono" }, String(r.fixed_by_final)))))))); });
    if (!any) pat.appendChild(h("p", { class: "hint" }, "No sessions yet."));
    right.appendChild(pat);
    // Learned cases
    right.appendChild(h("section", { class: "card" }, h("h2", null, "Learned cases"), h("p", { class: "hint" }, "Each signed phase becomes a de-identified case the tutor can compare with (LC ids)."),
      state.learned.length ? h("ul", { class: "pcs" }, state.learned.slice().reverse().map(x => h("li", null, h("b", null, `${x.id} · ${x.site} · Phase ${x.phase}`), " " + x.decision + ". ", h("i", null, x.outcome + "."), x.teaching ? h("small", null, " Faculty: " + x.teaching) : null))) : h("p", { class: "hint" }, "None yet. Sign a phase in Faculty review.")));
    if (state.learnLog.length) right.appendChild(h("section", { class: "card" }, h("h2", null, "Learning log"), h("ul", { class: "loglist" }, state.learnLog.slice(0, 12).map(x => h("li", null, h("span", { class: "mono small" }, fmtTime(x.at)), " " + x.text)))));
    grid.appendChild(left); grid.appendChild(right); root.appendChild(grid);
  }
  function kbCard(k, fac, pending) {
    const src = k.source.role === "agent" ? `Proposed by the curator from ${k.source.from} input (${caseById(k.source.caseId) ? caseById(k.source.caseId).fdi : ""} Phase ${k.source.phase})` : k.source.role === "student" ? "Proposed by a student" : "Added by faculty";
    const card = h("article", { class: "kb " + k.status },
      h("div", { class: "evtop" }, h("span", { class: "evid mono" }, k.id), h("span", { class: "chip body" }, KB_TYPES[k.type]), h("span", { class: "chip" }, "Phase " + k.phase), k.uses ? h("span", { class: "chip" }, "Used " + k.uses + "×") : null),
      pending && fac ? h("textarea", { rows: "2", class: "kbedit", "aria-label": "Edit statement", oninput: e => { kbEdit[k.id] = e.target.value; } }, kbEdit[k.id] != null ? kbEdit[k.id] : k.statement) : h("p", null, k.statement),
      k.why ? h("p", { class: "hint" }, "Why: " + k.why) : null,
      h("p", { class: "hint" }, src + " · " + fmtTime(k.createdAt)),
      (k.evidence.length || k.rule_ids.length) ? h("div", { class: "chips" }, k.evidence.concat(k.rule_ids).map(citeChip)) : null);
    if (fac) card.appendChild(h("div", { class: "actions" }, pending ? [
      h("button", { type: "button", class: "primary sm", onclick: () => { if (kbEdit[k.id] != null) k.statement = kbEdit[k.id].trim().slice(0, 400); k.status = "approved"; k.reviewedAt = Date.now(); state.learnLog.unshift({ at: Date.now(), text: `${k.id} approved.` }); save(); renderMain(); } }, "Approve"),
      h("button", { type: "button", class: "ghost sm", onclick: () => { k.status = "rejected"; k.reviewedAt = Date.now(); state.learnLog.unshift({ at: Date.now(), text: `${k.id} rejected.` }); save(); renderMain(); } }, "Reject")
    ] : h("button", { type: "button", class: "ghost sm", onclick: () => { k.status = "retired"; state.learnLog.unshift({ at: Date.now(), text: `${k.id} retired.` }); save(); renderMain(); } }, "Retire")));
    return card;
  }

  // ---------- Literature watch (PubMed via connector) ----------
  let mcpNS = null, mcpReady = false, litRunning = false, litLog = [];
  (async () => { try { mcpNS = window.claude && window.claude.use ? await window.claude.use("mcp") : null; } catch (e) { mcpNS = null; } mcpReady = true; if (currentView() === "literature") renderMain(); })();
  const MCP_MSG = {
    server_not_connected: "PubMed is not connected. Add PubMed in claude.ai Settings → Connectors, then reopen this page.",
    needs_reauth: "PubMed needs reconnecting. Reconnect it in claude.ai Settings → Connectors.",
    not_in_manifest: "PubMed is not allowed for this page in this view. Allow it when Claude asks, then run the check again.",
    approval_required: "Running the check needs your approval. Run it again and allow PubMed when Claude asks.",
    blocked_by_policy: "Your organization's policy blocks PubMed for this page.",
    server_unavailable: "PubMed did not answer. Wait a moment and run the check again.",
    not_granted: "Connectors are not available in this view. Open the page in Claude.",
    capability_disabled: "Connectors are not available in this view. Open the page in Claude."
  };
  async function pubmed(tool, input) {
    let r;
    try { r = await mcpNS.callTool("PubMed", tool, input); }
    catch (e) { if (e && e.retryable) { await new Promise(res => setTimeout(res, (e.retryAfterMs || 1500) + Math.random() * 500)); r = await mcpNS.callTool("PubMed", tool, input); } else throw e; }
    let p = r && r.payload; if (typeof p === "string") { try { p = JSON.parse(p); } catch (x) { } }
    return p;
  }
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  function citeFromMeta(a) {
    const au = (a.authors || []).filter(x => x && x.last_name).map(x => x.last_name + " " + (x.initials || ""));
    const auS = au.length > 3 ? au.slice(0, 3).join(", ") + ", et al" : au.join(", ");
    const j = (a.journal && (a.journal.iso_abbreviation || a.journal.title)) || "";
    const y = (a.publication_date && a.publication_date.year) || "";
    const ci = a.citation || {};
    return `${auS}. ${a.title || ""} ${j}. ${y}${ci.volume ? ";" + ci.volume : ""}${ci.issue ? "(" + ci.issue + ")" : ""}${ci.pages ? ":" + ci.pages : ""}.`.replace(/\s+/g, " ").trim();
  }
  const TRIAGE_PROMPT = [
    "You are the Implanr literature curator. New PubMed records arrived for a watched topic. Compare each with the department's current evidence library and rules, and decide whether faculty should look at it.",
    "relation: 'may_supersede' if it is newer, higher-level evidence on the same claim as a library entry and could change its key point; 'conflicts_with_rule' if its findings argue against a rule's threshold or logic; 'supports' if it confirms a current entry; 'new_topic' if it covers something relevant the library lacks; 'not_relevant' otherwise.",
    "relevance: high for consensus statements, clinical practice guidelines, Cochrane reviews and large systematic reviews or meta-analyses on implant decisions; medium for other systematic reviews and RCTs; low otherwise.",
    "key_point: your own paraphrase in at most 45 words of what the record found that matters for implant decisions; no copied sentences.",
    "Cite only the entry ids and rule ids supplied. Do not invent findings that are not in the record.",
    "Reply with JSON only: {\"articles\": [ {\"pmid\": \"...\", \"relevance\": \"high|medium|low\", \"relation\": \"may_supersede|conflicts_with_rule|supports|new_topic|not_relevant\", \"affected_entries\": [\"E..\"], \"affected_rules\": [\"P1-R04\"], \"key_point\": \"...\", \"topics\": [\"...\"], \"phases\": [1], \"faculty_note\": \"one sentence\"} ] }"
  ].join("\n");
  async function runLitCheck(since, onlyIds) {
    if (!mcpNS || litRunning) return;
    litRunning = true; litLog = []; const logL = t => { litLog.push(t); const el = $("#litlog"); if (el) el.appendChild(h("li", null, t)); };
    renderMain();
    const known = new Set(EVIDENCE.concat(state.addedEvidence).map(e => e.pmid).filter(Boolean).concat(state.lit.seen));
    const topics = watchlist().filter(w => !onlyIds || onlyIds.includes(w.id));
    const found = {}; let errMsg = null;
    for (const w of topics) {
      try {
        const res = await pubmed("search_articles", { query: "(" + w.query + ")" + PT_FILTER, max_results: 5, date_from: since, sort: "pub_date" });
        const ids = ((res && res.pmids) || []).filter(id => !known.has(id) && !found[id]);
        ids.forEach(id => { found[id] = w.id; });
        logL(`${w.topic}: ${(res && res.total_count) || 0} matches since ${since}; ${ids.length} new to the library.`);
      } catch (e) { errMsg = MCP_MSG[e && e.code] || ((e && e.message) || "PubMed search failed."); logL(`${w.topic}: ${errMsg}`); if (e && ["server_not_connected", "needs_reauth", "not_in_manifest", "approval_required", "blocked_by_policy", "not_granted", "capability_disabled"].includes(e.code)) break; }
      await sleep(450);
    }
    const pmids = Object.keys(found);
    let articles = [];
    for (let i = 0; i < pmids.length; i += 10) {
      try { const md = await pubmed("get_article_metadata", { pmids: pmids.slice(i, i + 10) }); articles = articles.concat((md && md.articles) || []); }
      catch (e) { logL("Could not fetch details: " + (MCP_MSG[e && e.code] || (e && e.message) || "error")); }
      await sleep(450);
    }
    if (articles.length) logL(`Fetched details for ${articles.length} record${articles.length > 1 ? "s" : ""}; asking Claude to compare them with the library…`);
    const lib = evAll().map(e => ({ id: e.id, year: e.year, status: e.status, body: e.body, key_point: e.key }));
    const rules = RULEBOOK.rules.map(r => ({ id: r.id, name: r.name, text: r.text.replace(/\{(\w+)\}/g, (m, k) => (state.params[r.id] || r.params)[k]) }));
    let added = 0, dismissed = 0;
    for (let i = 0; i < articles.length && sampleFn; i += 6) {
      const batch = articles.slice(i, i + 6).map(a => ({ pmid: a.identifiers && a.identifiers.pmid, title: a.title, journal: a.journal && a.journal.iso_abbreviation, year: a.publication_date && a.publication_date.year, types: a.article_types, watched_topic: (watchlist().find(w => w.id === found[a.identifiers && a.identifiers.pmid]) || {}).topic, abstract: String(a.abstract || "").slice(0, 1100) }));
      try {
        const res = await sampleFn(TRIAGE_PROMPT + "\n\nLIBRARY\n" + JSON.stringify(lib) + "\n\nRULES\n" + JSON.stringify(rules) + "\n\nNEW RECORDS\n" + JSON.stringify(batch), { modelTier: "default", cache: false });
        const data = parseJSON(res.text); const evIds = new Set(lib.map(x => x.id)), ruleIds = new Set(rules.map(r => r.id));
        ((data && data.articles) || []).forEach(t => {
          const a = articles.find(x => x.identifiers && x.identifiers.pmid === String(t.pmid)); if (!a) return;
          state.lit.seen.push(a.identifiers.pmid);
          if (t.relation === "not_relevant" || t.relevance === "low") { dismissed++; return; }
          state.lit.seq = (state.lit.seq || 0) + 1;
          state.lit.proposals.unshift({ id: "L-" + String(state.lit.seq).padStart(3, "0"), pmid: a.identifiers.pmid, doi: a.identifiers.doi || "", title: a.title, journal: (a.journal && a.journal.iso_abbreviation) || "", year: Number((a.publication_date && a.publication_date.year) || 0), types: a.article_types || [], cite: citeFromMeta(a), watch: found[a.identifiers.pmid],
            triage: { relevance: t.relevance, relation: t.relation, affected_entries: (t.affected_entries || []).filter(x => evIds.has(x)), affected_rules: (t.affected_rules || []).filter(x => ruleIds.has(x)), key_point: String(t.key_point || "").slice(0, 400), topics: t.topics || [], phases: (t.phases || []).filter(n => n >= 1 && n <= 5), note: t.faculty_note || "" },
            status: "proposed", at: Date.now() });
          added++;
        });
      } catch (e) { logL("Claude could not triage a batch: " + ((e && e.message) || "error")); }
    }
    if (!sampleFn && articles.length) logL("Claude is not available in this view, so records were not triaged.");
    state.lit.runs.unshift({ at: Date.now(), since, topics: topics.length, newRecords: pmids.length, proposed: added, dismissed, error: errMsg });
    if (!errMsg || pmids.length) state.lit.lastRun = new Date().toISOString().slice(0, 10).replace(/-/g, "/");
    logL(`Done: ${added} for faculty review, ${dismissed} dismissed as low relevance.`);
    litRunning = false; save(); renderMain();
  }
  function approveLit(pr, supersedeIds, keyText) {
    const n = state.addedEvidence.length + 1, id = "N" + String(n).padStart(2, "0");
    const t = pr.types.join(" ").toLowerCase();
    const kind = /practice guideline|guideline/.test(t) ? "Guideline" : /consensus/.test(t) ? "Consensus" : /meta-analysis/.test(t) ? "Meta-analysis" : /systematic review/.test(t) ? "Systematic review" : /randomized/.test(t) ? "RCT" : "Article";
    state.addedEvidence.push({ id, status: "current", kind, body: "Literature watch", year: pr.year, phases: pr.triage.phases.length ? pr.triage.phases : [state.phase], cite: pr.cite, doi: pr.doi, pmid: pr.pmid, licence: "Abstract open; check full text", key: (keyText || pr.triage.key_point).trim(), topics: pr.triage.topics.concat((watchlist().find(w => w.id === pr.watch) || {}).topic ? [(watchlist().find(w => w.id === pr.watch)).topic.toLowerCase()] : []), fromWatch: pr.id, approvedAt: Date.now() });
    supersedeIds.forEach(eid => { if (!isSuperseded(eid)) state.supersededIds.push({ id: eid, by: id, at: Date.now() }); });
    pr.triage.affected_rules.forEach(rid => state.ruleReview.push({ rule_id: rid, by: id, pmid: pr.pmid, at: Date.now(), note: pr.triage.note || pr.triage.key_point }));
    pr.status = "approved"; pr.addedAs = id; save(); renderMain();
  }
  let litSince = null, litEdit = {}, litSup = {};
  function renderLiteratureView(root) {
    const fac = state.role === "faculty";
    if (!litSince) litSince = state.lit.lastRun || "2025/01/01";
    root.appendChild(h("div", { class: "pagehead" }, h("h2", null, "Literature watch"),
      h("span", { class: "chip" }, state.lit.lastRun ? "Last checked " + state.lit.lastRun : "Not run yet"),
      h("p", null, "The agent searches PubMed for new consensus statements, guidelines, systematic reviews, meta-analyses and trials on each watched topic, compares them with the evidence library and rules, and puts anything relevant in front of faculty. Nothing enters the library, and no claim is marked superseded, until faculty approve it. Results come from PubMed; each record links to its DOI.")));
    const grid = h("div", { class: "grid2" }), left = h("div", { class: "col" }), right = h("div", { class: "col" });
    // Run panel
    const run = h("section", { class: "card" }, h("h2", null, "Run a check"));
    if (!mcpReady) run.appendChild(h("p", { class: "hint" }, "Connecting…"));
    else if (!mcpNS) run.appendChild(h("p", { class: "err" }, "Literature checks need the PubMed connector, which this view cannot reach. Connect PubMed in claude.ai Settings → Connectors and open this page in Claude."));
    else {
      run.appendChild(h("div", { class: "row2" }, h("div", { class: "field" }, h("label", { for: "lit-since" }, "Published since (YYYY/MM/DD)"), h("input", { id: "lit-since", type: "text", value: litSince, oninput: e => { litSince = e.target.value; } })),
        h("div", { class: "field" }, h("span", { class: "flabel" }, "Topics"), h("span", null, watchlist().length + " watched topics"))));
      run.appendChild(h("div", { class: "actions" }, h("button", { type: "button", class: "primary", disabled: (!fac || litRunning) ? true : null, onclick: () => { if (/^\d{4}\/\d{2}\/\d{2}$/.test(litSince)) runLitCheck(litSince); else { $("#literr").textContent = "Use the format YYYY/MM/DD."; } } }, litRunning ? "Checking PubMed…" : "Check PubMed now"), !fac ? h("span", { class: "hint" }, "Faculty run checks; switch to Faculty.") : null, h("span", { id: "literr", class: "err", role: "alert" })));
      run.appendChild(h("p", { class: "hint" }, "In the production app this runs automatically every week and on the publication of new ITI, EAO, EFP/AAP, AO or Cochrane updates."));
    }
    run.appendChild(h("ol", { id: "litlog", class: "trace" }, litLog.map(t => h("li", null, t))));
    left.appendChild(run);
    // Proposals
    const RANK = { conflicts_with_rule: 0, may_supersede: 1, new_topic: 2, supports: 3 };
    const pending = state.lit.proposals.filter(p => p.status === "proposed").sort((x, y) => ((RANK[x.triage.relation] ?? 4) - (RANK[y.triage.relation] ?? 4)) || ((x.triage.relevance === "high" ? 0 : 1) - (y.triage.relevance === "high" ? 0 : 1)) || (y.year - x.year));
    const pp = h("section", { class: "card" }, h("div", { class: "cardhead" }, h("h2", null, "For faculty review"), h("span", { class: "chip lock" }, pending.length + " waiting")));
    if (!pending.length) pp.appendChild(h("p", { class: "hint" }, "Nothing waiting. Run a check to look for new literature."));
    const REL = { may_supersede: "May supersede", conflicts_with_rule: "Conflicts with a rule", supports: "Supports", new_topic: "New topic" };
    pending.forEach(pr => {
      litSup[pr.id] = litSup[pr.id] || {};
      pp.appendChild(h("article", { class: "kb proposed" },
        h("div", { class: "evtop" }, h("span", { class: "evid mono" }, pr.id), h("span", { class: "chip " + (pr.triage.relation === "may_supersede" || pr.triage.relation === "conflicts_with_rule" ? "lock" : "ok") }, REL[pr.triage.relation] || pr.triage.relation), h("span", { class: "chip" }, pr.triage.relevance + " relevance"), h("span", { class: "chip" }, (pr.types[0] || "Article") + " · " + pr.year)),
        h("p", { class: "evcite" }, pr.cite),
        fac ? h("textarea", { rows: "3", class: "kbedit", "aria-label": "Key point", oninput: e => { litEdit[pr.id] = e.target.value; } }, litEdit[pr.id] != null ? litEdit[pr.id] : pr.triage.key_point) : h("p", null, pr.triage.key_point),
        pr.triage.note ? h("p", { class: "hint" }, "Curator: " + pr.triage.note) : null,
        (pr.triage.affected_entries.length || pr.triage.affected_rules.length) ? h("div", { class: "chips" }, pr.triage.affected_entries.concat(pr.triage.affected_rules).map(citeChip)) : null,
        pr.triage.affected_entries.length && fac ? h("div", { class: "supbox" }, h("span", { class: "flabel" }, "Mark as superseded on approval:"), pr.triage.affected_entries.map(eid => h("label", { class: "toggle sm" }, h("input", { type: "checkbox", checked: litSup[pr.id][eid] ? true : null, onchange: e => { litSup[pr.id][eid] = e.target.checked; } }), " " + eid))) : null,
        h("div", { class: "links" }, pr.doi ? h("a", { href: "https://doi.org/" + pr.doi, target: "_blank", rel: "noopener" }, "DOI " + pr.doi) : null, h("a", { href: "https://pubmed.ncbi.nlm.nih.gov/" + pr.pmid + "/", target: "_blank", rel: "noopener" }, "PubMed " + pr.pmid)),
        fac ? h("div", { class: "actions" }, h("button", { type: "button", class: "primary sm", onclick: () => approveLit(pr, Object.entries(litSup[pr.id]).filter(x => x[1]).map(x => x[0]), litEdit[pr.id]) }, "Add to evidence library"), h("button", { type: "button", class: "ghost sm", onclick: () => { pr.status = "rejected"; save(); renderMain(); } }, "Dismiss")) : null));
    });
    left.appendChild(pp);
    // Watchlist
    const wl = h("section", { class: "card" }, h("h2", null, "Watched topics"), h("div", { class: "tablewrap" }, h("table", { class: "vtable" }, h("thead", null, h("tr", null, h("th", null, "Topic"), h("th", null, "Tied to"), fac ? h("th", null, "") : null)),
      h("tbody", null, watchlist().map(w => h("tr", null, h("td", null, h("b", null, w.topic), h("div", { class: "mono small" }, w.query)), h("td", null, h("div", { class: "chips" }, w.entries.concat(w.rules).map(citeChip))), fac ? h("td", null, h("button", { type: "button", class: "ghost sm", disabled: (!mcpNS || litRunning) ? true : null, onclick: () => runLitCheck(litSince, [w.id]) }, "Check")) : null))))));
    if (fac) { const nw = { topic: "", query: "" };
      wl.appendChild(h("form", { class: "addform", onsubmit: e => { e.preventDefault(); if (!nw.topic.trim() || !nw.query.trim()) return; state.watch = watchlist().concat([{ id: "W" + String(watchlist().length + 1).padStart(2, "0"), topic: nw.topic.trim(), query: nw.query.trim(), entries: [], rules: [] }]); save(); renderMain(); } },
        h("div", { class: "row2" }, h("div", { class: "field" }, h("label", { for: "w-t" }, "New topic"), h("input", { id: "w-t", type: "text", oninput: e => { nw.topic = e.target.value; } })), h("div", { class: "field" }, h("label", { for: "w-q" }, "PubMed query"), h("input", { id: "w-q", type: "text", placeholder: "zygomatic implant AND survival", oninput: e => { nw.query = e.target.value; } }))),
        h("div", { class: "actions" }, h("button", { type: "submit", class: "ghost" }, "Add topic")))); }
    right.appendChild(wl);
    // History
    const added = state.addedEvidence, sup = state.supersededIds;
    right.appendChild(h("section", { class: "card" }, h("h2", null, "What the library has learned"),
      added.length ? h("ul", { class: "pcs" }, added.slice().reverse().map(e => h("li", null, h("b", null, e.id + " "), e.cite, sup.filter(x => x.by === e.id).length ? h("small", null, " · supersedes " + sup.filter(x => x.by === e.id).map(x => x.id).join(", ")) : null))) : h("p", { class: "hint" }, "No new entries yet."),
      state.lit.runs.length ? h("details", null, h("summary", null, "Check history"), h("ul", { class: "loglist" }, state.lit.runs.slice(0, 10).map(r => h("li", null, `${fmtTime(r.at)} · since ${r.since} · ${r.topics} topics · ${r.newRecords} new · ${r.proposed} proposed${r.error ? " · " + r.error : ""}`)))) : null));
    grid.appendChild(left); grid.appendChild(right); root.appendChild(grid);
  }


  // ---------- Views ----------
  function renderSteps(s) {
    const p = latestPlan(s), fb = latestFeedback(s), cur = p && fb && fb.forVersion === p.version;
    let step = 2; if (p) step = 3; if (cur) step = p.version > 1 ? 6 : 4; if (s.faculty.signed) step = 7;
    return h("ol", { class: "steps", "aria-label": "Tutor flow" }, ["Record", "Commit", "Compare", "Socratic feedback", "Revise", "Faculty review"].map((n, i) => h("li", { class: i + 1 < step ? "done" : (i + 1 === step ? "now" : ""), "aria-current": i + 1 === step ? "step" : null }, h("span", { class: "n" }, i + 1), n)));
  }
  function renderPlanView(root) {
    const c = caseById(state.caseId), ph = state.phase, s = session(c.id, ph);
    renderCaseStrip(root); root.appendChild(renderTutorBar(c)); renderPhaseTabs(root); if (tutorState(c.id).on) root.appendChild(renderSteps(s));
    const grid = h("div", { class: "grid3" });
    const left = h("div", { class: "col" }); left.appendChild(renderRecord(c, ph)); left.appendChild(renderAdditional(c, ph)); grid.appendChild(left);
    const mid = h("div", { class: "col" }); mid.appendChild(renderPlanCard(c, ph, s));
    const p = latestPlan(s);
    const hideR = !tutorState(c.id).on && tutorState(c.id).hideRules && state.role === "student";
    if (hideR && p) mid.appendChild(h("section", { class: "card muted" }, h("h2", null, `Phase ${ph} rulebook`), h("p", null, "Rule results are hidden by your supervisor while tutor mode is off for this case.")));
    else if (p && !(draft && draft.editing)) mid.appendChild(renderRules(rulesFor(c.id, ph, p), `Phase ${ph} rulebook · v${p.version}`));
    else if (!p) mid.appendChild(h("section", { class: "card muted" }, h("h2", null, `Phase ${ph} rulebook`), h("p", null, "Runs when you commit: " + RULEBOOK.rules.filter(r => r.phase === ph).map(r => r.name.toLowerCase()).join(", ") + ".")));
    grid.appendChild(mid); grid.appendChild(renderTutor(c, ph, s)); root.appendChild(grid);
  }

  function renderReviewView(root) {
    renderCaseStrip(root); root.appendChild(renderTutorBar(caseById(state.caseId), true)); renderPhaseTabs(root);
    const c = caseById(state.caseId), ph = state.phase, s = session(c.id, ph), p = latestPlan(s), fb = latestFeedback(s), fac = state.role === "faculty";
    if (!fac) root.appendChild(h("p", { class: "banner" }, "You are viewing as a student. Switch to Faculty (top right) to grade, unlock answers and sign."));
    if (!p) { root.appendChild(h("section", { class: "card muted" }, h("h2", null, `${c.fdi} · Phase ${ph}`), h("p", null, "No committed decision yet."))); return; }
    const grid = h("div", { class: "grid2" }), left = h("div", { class: "col" }), first = s.plans[0];
    const fields = FORMS[ph].filter(f => !f.show || f.show(p) || f.show(first));
    left.appendChild(h("section", { class: "card" }, h("div", { class: "cardhead" }, h("h2", null, "Decision versions"), h("span", { class: "chip" }, s.plans.length + " version" + (s.plans.length > 1 ? "s" : ""))),
      h("div", { class: "tablewrap" }, h("table", { class: "vtable" }, h("thead", null, h("tr", null, h("th", null, ""), h("th", null, "v1 · " + fmtTime(first.at)), s.plans.length > 1 ? h("th", null, "v" + p.version + " · " + fmtTime(p.at)) : null)),
        h("tbody", null, fields.map(f => h("tr", null, h("th", null, f.label), h("td", null, fieldLabelValue(f, first)), s.plans.length > 1 ? h("td", { class: fieldLabelValue(f, first) !== fieldLabelValue(f, p) ? "changed" : "" }, fieldLabelValue(f, p)) : null))))),
      (() => { const a = summarise(rulesFor(c.id, ph, first)), b = summarise(rulesFor(c.id, ph, p)); return h("p", { class: "hint" }, `Rule issues at v1: ${a.critical} critical, ${a.major} major. At v${p.version}: ${b.critical} critical, ${b.major} major. Hints opened: ${s.hints.l2} reading, ${s.hints.l3} worked answers.`); })(),
      h("h3", null, "Latest rationale"), h("blockquote", { class: "rationale" }, p.rationale)));
    left.appendChild(renderRules(rulesFor(c.id, ph, p), `Phase ${ph} rulebook · v${p.version}`));
    grid.appendChild(left);
    const right = h("div", { class: "col" }), F = s.faculty;
    const ctl = h("section", { class: "card controls" }, h("div", { class: "cardhead" }, h("h2", null, "Faculty controls"), F.signed ? h("span", { class: "chip ok" }, "Signed " + fmtTime(F.signed)) : null));
    ctl.appendChild(h("div", { class: "row2" },
      sel("fc-hint", "Hint level allowed", F.hintLevel, [[1, "1 · Questions only"], [2, "2 · + Where to read"], [3, "3 · + Worked answers"]], v => { F.hintLevel = Number(v); save(); render(); }, !fac),
      h("div", { class: "field" }, h("span", { class: "flabel" }, "Worked answers"), h("label", { class: "toggle" }, h("input", { type: "checkbox", id: "fc-unlock", checked: F.unlock ? true : null, disabled: fac ? null : true, onchange: e => { F.unlock = e.target.checked; save(); render(); } }), " Unlock for this phase"))));
    const grade = (id, label, key) => h("div", { class: "field" }, h("span", { class: "flabel", id: id + "-l" }, label), h("div", { class: "scale", role: "radiogroup", "aria-labelledby": id + "-l" }, [1, 2, 3, 4, 5].map(n => h("button", { type: "button", role: "radio", "aria-checked": F[key] === n ? "true" : "false", class: F[key] === n ? "on" : "", disabled: fac ? null : true, onclick: () => { F[key] = n; save(); renderMain(); } }, n))));
    ctl.appendChild(h("div", { class: "row2" }, grade("g-safe", "Decision safety (1–5)", "safety"), grade("g-rat", "Rationale quality (1–5)", "rationale")));
    ctl.appendChild(h("div", { class: "field" }, h("label", { for: "fc-com" }, "Comment to student"), h("textarea", { id: "fc-com", rows: "3", disabled: fac ? null : true, oninput: e => { F.comment = e.target.value; save(); } }, F.comment || "")));
    const crit = summarise(rulesFor(c.id, ph, p)).critical;
    if (crit && !F.signed) ctl.appendChild(h("div", { class: "field" }, h("label", { for: "fc-ovr" }, `Override reason (${crit} critical rule${crit > 1 ? "s" : ""} still failing; goes to rulebook review)`), h("textarea", { id: "fc-ovr", rows: "2", disabled: fac ? null : true, oninput: e => { F.override = e.target.value; save(); const b = $("#signbtn"); if (b) b.disabled = !(fac && F.override.trim().length >= 20); } }, F.override || "")));
    const canSign = fac && !F.signed && (!crit || (F.override || "").trim().length >= 20);
    ctl.appendChild(h("div", { class: "actions" }, F.signed ? h("button", { type: "button", class: "ghost", disabled: fac ? null : true, onclick: () => { F.signed = null; save(); render(); } }, "Reopen") : h("button", { type: "button", id: "signbtn", class: "primary", disabled: canSign ? null : true, onclick: () => { F.signed = Date.now(); addLearnedCase(c, ph, s); save(); render(); learnFromSession(c, ph, s); } }, `Sign Phase ${ph} tutor session`),
      fac && fb && sampleFn ? h("button", { type: "button", class: "ghost", disabled: learning[skey(c.id, ph)] ? true : null, onclick: () => learnFromSession(c, ph, s) }, learning[skey(c.id, ph)] ? "Proposing…" : "Propose knowledge from this session") : null));
    if (s.learnNote) ctl.appendChild(h("p", { class: "hint" }, s.learnNote));
    right.appendChild(ctl);
    if (fb) { const vals = Object.entries(F.agree).filter(([k, v]) => k.startsWith(fb.forVersion + ":") && v);
      right.appendChild(h("section", { class: "card" }, h("div", { class: "cardhead" }, h("h2", null, `Tutor feedback · v${fb.forVersion}`), h("span", { class: "chip" }, `${vals.filter(x => x[1] === "agree").length} agree · ${vals.filter(x => x[1] === "disagree").length} disagree`)), renderFeedback(c, s, fb, true))); }
    else right.appendChild(h("section", { class: "card muted" }, h("h2", null, "Tutor feedback"), h("p", null, "The student has not asked the tutor yet.")));
    grid.appendChild(right); root.appendChild(grid);
  }

  let rbPhase = 1, pendingRb = false;
  function renderRulebookView(root) {
    const fac = state.role === "faculty", rb = liveRulebook();
    root.appendChild(h("div", { class: "pagehead" }, h("h2", null, "Rulebooks, Phases 1–5"), h("span", { class: "chip" }, rb.version),
      h("p", null, "Set by faculty in advance. The tutor reads the results and may not contradict them. Sources marked Department default have no cited threshold: confirm or cite them." + (fac ? " Edit a threshold, then save a new version." : " Switch to Faculty to edit."))));
    const tabs = h("div", { class: "phasebar compact", role: "tablist" }, PHASES.map(p => h("button", { type: "button", role: "tab", "aria-selected": rbPhase === p.n ? "true" : "false", class: "phasebtn" + (rbPhase === p.n ? " on" : ""), onclick: () => { rbPhase = p.n; renderMain(); } }, h("span", { class: "pn" }, "Phase " + p.n), h("b", null, p.short), h("small", null, RULEBOOK.rules.filter(r => r.phase === p.n).length + " rules"))));
    root.appendChild(tabs);
    const tb = h("tbody");
    rb.rules.filter(r => r.phase === rbPhase).forEach(r => {
      const txt = r.text.replace(/\{(\w+)\}/g, (m, k) => r.params[k]);
      const params = Object.keys(r.params).length ? h("div", { class: "params" }, Object.entries(r.params).map(([k, v]) => h("label", { class: "param" }, h("span", null, k.replace(/_/g, " ")), h("input", { type: "number", step: "0.5", value: v, disabled: fac ? null : true, "aria-label": r.id + " " + k, onchange: e => { const n = Number(e.target.value); if (!isNaN(n)) { state.params[r.id][k] = n; pendingRb = true; save(); renderMain(); } } })))) : h("span", { class: "hint" }, "—");
      const flags = state.ruleReview.filter(x => x.rule_id === r.id && !x.cleared);
      tb.appendChild(h("tr", { class: flags.length ? "flagged" : null }, h("td", null, h("b", null, r.name), h("div", { class: "rid" }, r.id), flags.map(x => h("div", { class: "rflag" }, h("span", { class: "chip lock" }, "Review: new evidence " + x.by), h("small", null, " " + x.note + " "), fac ? h("button", { type: "button", class: "ghost sm", onclick: () => { x.cleared = Date.now(); save(); renderMain(); } }, "Reviewed") : null))), h("td", null, r.applies), h("td", null, txt), h("td", null, params), h("td", null, h("span", { class: "pill " + r.severity }, SEV_LABEL[r.severity])), h("td", null, h("div", { class: "chips" }, r.sources.map(citeChip)))));
    });
    root.appendChild(h("div", { class: "card tablewrap" }, h("table", { class: "rbtable" }, h("thead", null, h("tr", null, ["Rule", "Applies to", "Check", "Thresholds", "Severity", "Sources"].map(x => h("th", null, x)))), tb)));
    if (fac) root.appendChild(h("div", { class: "actions" }, h("button", { type: "button", class: "primary", disabled: pendingRb ? null : true, onclick: () => { state.rulebookRev++; pendingRb = false; save(); render(); } }, "Save as new version"), h("button", { type: "button", class: "ghost", onclick: () => { state.params = JSON.parse(JSON.stringify(defaultParams)); state.rulebookRev++; pendingRb = false; save(); render(); } }, "Reset to defaults")));
  }

  let evPhase = 0;
  function renderEvidenceView(root) {
    root.appendChild(h("div", { class: "pagehead" }, h("h2", null, "Evidence library"),
      h("p", null, `${EVIDENCE.length} entries checked against PubMed or publisher listings on 17 Nov 2026. The tutor cites only current and foundational entries. Foundational entries are older sources still in use where nothing newer has replaced them. Key points are paraphrased; textbooks need a licence before their full text can be searched.`)));
    root.appendChild(h("div", { class: "filters", role: "group", "aria-label": "Filter by phase" }, [0, 1, 2, 3, 4, 5].map(n => h("button", { type: "button", class: "ghost sm" + (evPhase === n ? " on" : ""), "aria-pressed": evPhase === n ? "true" : "false", onclick: () => { evPhase = n; renderMain(); } }, n ? "Phase " + n : "All"))));
    const list = h("div", { class: "evlist" });
    EVIDENCE.concat(state.addedEvidence).filter(e => !evPhase || e.phases.includes(evPhase)).sort((a, b) => (isSuperseded(a.id) - isSuperseded(b.id)) || (b.year - a.year)).forEach(e => list.appendChild(h("article", { class: "card ev" },
      h("div", { class: "evtop" }, h("span", { class: "evid mono" }, e.id), h("span", { class: "chip body" }, e.body), h("span", { class: "chip" }, e.kind + " · " + e.year), (isSuperseded(e.id) ? h("span", { class: "chip sup" }, "Superseded by " + state.supersededIds.find(x => x.id === e.id).by) : h("span", { class: "chip " + (e.status === "foundational" ? "lock" : "ok") }, e.status === "foundational" ? "Foundational" : "Current")), e.fromWatch ? h("span", { class: "chip new" }, "Added by literature watch") : null, h("span", { class: "chip" }, "P" + e.phases.join(", P"))),
      h("p", { class: "evcite" }, e.cite), h("p", null, e.key),
      h("div", { class: "links" }, e.doi ? h("a", { href: "https://doi.org/" + e.doi, target: "_blank", rel: "noopener" }, "DOI " + e.doi) : null, e.pmid ? h("a", { href: "https://pubmed.ncbi.nlm.nih.gov/" + e.pmid + "/", target: "_blank", rel: "noopener" }, "PubMed " + e.pmid) : null, h("span", { class: "hint" }, e.licence)))));
    root.appendChild(list);
    root.appendChild(h("section", { class: "card" }, h("h2", null, "Claims that changed"), h("p", { class: "hint" }, "Older claims replaced by newer evidence. The tutor never cites the old claim and corrects students who rely on it."),
      h("div", { class: "tablewrap" }, h("table", { class: "vtable" }, h("thead", null, h("tr", null, h("th", null, "Older claim"), h("th", null, "Now"), h("th", null, "Effect on rules"))), h("tbody", null, SUPERSEDED.concat(state.supersededIds.map(x => { const o = evById(x.id), n = evById(x.by); return { old: o ? o.cite + " — " + o.key : x.id, now: n ? n.cite + " — " + n.key : x.by, rule: state.ruleReview.filter(r => r.by === x.by).map(r => r.rule_id).join(", ") ? "Flagged for review: " + state.ruleReview.filter(r => r.by === x.by).map(r => r.rule_id).join(", ") : "Faculty to check linked rules" }; })).map(x => h("tr", null, h("td", null, x.old), h("td", null, x.now), h("td", null, x.rule))))))));
    root.appendChild(h("p", { class: "hint" }, `Implant library: ${LIBRARY.source}, extracted ${LIBRARY.generated}; ${LIBRARY.fixtures.length} fixtures (UV Active variants omitted); torque values not yet loaded. Past cases PC-01 to PC-14 are synthetic.`));
  }

  function renderRoleView(root) {
    root.appendChild(h("div", { class: "pagehead" }, h("h2", null, "Agent role: Implanr Tutor"), h("p", null, "One agent across all five phases. It questions the student's committed decision in each phase; faculty decide.")));
    const g = h("div", { class: "grid2" });
    g.appendChild(h("section", { class: "card" }, h("h2", null, "Role charter"),
      h("h3", null, "Purpose"), h("p", null, "Teach postgraduate students to reason through implant cases from planning to maintenance by questioning their committed decisions against the faculty rulebooks, current evidence, the case's additional diagnostic data and the department's past cases, and give faculty a clear view of each student's reasoning."),
      h("h3", null, "By phase"), h("ul", null, PHASES.map(p => h("li", null, h("b", null, `Phase ${p.n}: `), PHASE_GUIDE[p.n].split(": ").slice(1).join(": ")))),
      h("h3", null, "Does"), h("ul", null, ["Reads the record up to the current phase only", "Uses every additional diagnostic item the app provides, and asks for missing data", "Runs the faculty rulebook and treats its results as final", "Cites current evidence; flags foundational sources; corrects outdated claims", "Asks before it tells (three-level hint ladder)", "Writes a note for faculty"].map(x => h("li", null, x))),
      h("h3", null, "Learns, under faculty governance"), h("ul", null, ["From each signed phase: the curator proposes pearls, corrections and misconceptions from faculty agree/disagree notes, student feedback, comments and overrides", "From students: “I disagree” notes and proposals go to faculty review; they are never accepted on the student's word", "From the literature: a PubMed watch on 13 topics finds new guidelines, consensus statements, reviews and trials; faculty approve before anything enters the library or marks a claim superseded", "What it never does: retrain itself, change a rule threshold, or use an item faculty have not approved"].map(x => h("li", null, x))),
      h("h3", null, "Does not"), h("ul", null, ["Decide before the student commits", "Show worked answers unless faculty allow", "Change, approve, sign or release any record", "Interpret images, prescribe or advise patients", "Use the SAC classification", "Invent thresholds or reproduce copyrighted text"].map(x => h("li", null, x)))));
    const right = h("div", { class: "col" });
    right.appendChild(h("section", { class: "card" }, h("h2", null, "Tools"), h("ul", { class: "tools" }, TOOL_DOCS.map(t => h("li", null, h("code", null, t.name), " " + t.desc)))));
    right.appendChild(h("section", { class: "card" }, h("div", { class: "cardhead" }, h("h2", null, "System prompt"), h("button", { type: "button", class: "ghost sm", onclick: async e => { try { await navigator.clipboard.writeText(SYSTEM_PROMPT); e.target.textContent = "Copied"; } catch (x) { e.target.textContent = "Copy failed"; } } }, "Copy")), h("pre", { class: "prompt" }, SYSTEM_PROMPT)));
    g.appendChild(right); root.appendChild(g);
  }

  function renderMain() {
    const root = $("#main"); root.innerHTML = "";
    const v = currentView();
    if (v === "plan") renderPlanView(root); else if (v === "review") renderReviewView(root); else if (v === "rulebook") renderRulebookView(root); else if (v === "evidence") renderEvidenceView(root); else if (v === "knowledge") renderKnowledgeView(root); else if (v === "literature") renderLiteratureView(root); else renderRoleView(root);
    const rb = $("#resetbtn");
    rb.onclick = () => { if (rb.dataset.armed) { state.sessions = {}; state.extra = {}; state.tutor = {}; state.toggleLog = []; state.kb = []; state.kbSeq = 0; state.learned = []; state.learnLog = []; state.lit = { lastRun: null, proposals: [], seen: [], runs: [], seq: 0 }; state.addedEvidence = []; state.supersededIds = []; state.ruleReview = []; state.watch = null; draft = null; save(); rb.dataset.armed = ""; rb.textContent = "Reset demo"; render(); } else { rb.dataset.armed = "1"; rb.textContent = "Click again to clear decisions, knowledge and literature"; } };
  }
  function render() { renderHeader(); renderMain(); }
  render();
})();
