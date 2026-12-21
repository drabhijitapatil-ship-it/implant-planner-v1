# Implanr Tutor — developer handover (branch `conflict_3`)

| | |
|---|---|
| Feature | Implanr Tutor: the AI clinical-teaching agent for dental implant cases, Phases 1–5 |
| Built to | *Implanr AI Agent Build Specification v2.1* (`docs/ai-agent/Implanr_AI_Agent_Build_Spec_v2.1.md`), owner decisions D1–D11 |
| Scope of this drop | M0 (rule engine, evidence library, additional-data adapter, phase cap, redaction on the agent path) + M2 (sessions, commit-first, rule run on commit, tutor run, citation check, hint gate, faculty review) + M2.5 (§18 per-case switch, §19 knowledge base and curator, learned cases, department patterns, §20 PubMed literature watch) |
| Not in this drop | M1 Case Q&A / phase readiness; M3 drafts; M4 research and competency dashboards |
| Base commit | `fe03d39` on `conflict_3` (Systematic Review module) |
| Reference prototype | `prototypes/implanr-tutor/` · live copy https://claude.ai/artifact/VNpwfpjC1KF6iKvbZKzvUc |
| Tests | 196 new backend tests (engine 180, API 16), all passing; no new TypeScript errors (the branch's 9 existing errors are unchanged) |

This replaces the earlier tutor patch (`Implanr-Tutor-conflict_3.patch`), which was never pushed and can no longer be applied. Everything here was rebuilt on the current branch from the spec and the prototype.

---

## 1. What the user sees

**Where it is.** An **Implanr Tutor** tile in the side menu, and a teal **school** button above the Ask Implanr AI bubble on every case that has an implant plan. Both appear for students, supervisors, the Implant In-Charge and administrators in college accounts. Nurses and Dental Clinic accounts do not see them.

**Student**
1. Opens a case and picks a phase tab. A phase opens once the case record holds that phase's data.
2. Reads the record up to that phase (never later phases) and the additional data.
3. The decision form is **prefilled from the case record**. Case-level fields sit at the top; site-level fields (system, diameter, length, timing, augmentation, torque, emergence …) appear per implant site. The student changes what they would decide differently and writes a rationale of at least 120 characters.
4. **Commit** runs the rulebook straight away and shows pass / flag / fail / missing data **per site**.
5. **Ask the tutor** makes Claude question the decision. Each finding opens with a Socratic question. *Show where to read* and *Show worked answer* open only at the hint level faculty allow.
6. Marks each finding **Helpful** or **I disagree**, with an optional note that helps the tutor learn.
7. Revises, commits v2, v3 … and asks again. The tutor says what is now resolved.
8. Adds additional data (e.g. anterior loop excluded, KM width in mm, bone change at recall), and can switch the tutor off for their own case if policy allows and the supervisor has not locked it.
9. Proposes knowledge items, which go to faculty review.

**Supervisor**
- Sees the same phase view, plus:
  - all three hint levels and the tutor's note for faculty;
  - numbers the model used that are not in any tool result;
  - tool calls, hint use, and rule results at v1 against the latest version.
- Sets the hint level (1–3) and can unlock worked answers.
- Grades decision safety and rationale quality (1–5).
- Marks each finding **agree / disagree**; on disagree, writes the correct teaching point.
- Comments, then **Saves**, **Returns** or **Signs**. Signing while a critical rule fails needs an override reason of ≥ 20 characters.
- Per case: switches the tutor on or off, **locks** the setting, and can **hide rule results** from the student while it is off.
- Reviews knowledge items from their cases: approve (optionally edited), reject or retire.

**Implant In-Charge / administrator**
- Everything a supervisor can do, for the institution.
- Institution settings:
  - tutor on or off for the college;
  - whether students may switch it;
  - default hint level;
  - weekly literature watch on or off.
- **Rulebooks:**
  - edit a rule's parameters, or switch a non-critical rule off; every edit creates a new rulebook version with a note;
  - clear review flags raised by new literature.
- **Literature watch:**
  - run a PubMed check now (for all topics or one);
  - review proposals with DOI and PubMed links: add each to the evidence library (optionally marking older entries superseded) or dismiss it;
  - edit the watched topics.

Signing a tutor session **never** changes a clinical phase, approval or field. The tutor writes only to its own `tutor_*` collections.

---

## 2. Files

### Backend — new package `backend/tutor/`

| File | What it does |
|---|---|
| `data/tutor_seed_v2_1.json` | Verified library exported from the prototype: 36 rules (5 rulebooks), 32 evidence entries, 6-row superseded register, objectives, phase guides, 13-topic watchlist, publication-type filter, KB types, and the three prompts (tutor, curator, triage) |
| `library.py` | Seed loader; `search_evidence` (current and foundational entries only); the 17 known keys; rule text with parameters filled in |
| `engine.py` | **Deterministic rule engine**: all 36 rules, run per implant site. A line-by-line port of `prototypes/implanr-tutor/src/rules.js`. Thresholds come only from rule parameters, the implant library or known keys. A missing value gives `missing_data`; it never guesses |
| `adapter.py` | Case record → per-site engine records and the phase-capped core record. Every other phase field becomes an additional-data item. Also holds the decision schema, the defaults prefilled from the record, and decision cleaning. Identifiers never leave this module |
| `checks.py` | JSON parsing and validation; citation check; coverage (a system finding for every uncovered non-pass rule, per site); number check; server-side hint gate |
| `prompt.py` | Tutor system prompt v2.1 plus the §12 production addendum (`PROMPT_VERSION = "2.1-app.1"`), the task text, and the curator and triage prompts |
| `pubmed.py` | NCBI E-utilities client (`esearch`, `efetch`), with retries and rate pacing |
| `service.py` | `TutorService`: policy and per-case switch, rulebooks, evidence, additional data, sessions, commit, tutor run (context pack + checks), knowledge base, learned cases, department patterns, the curator, the literature run and approval, and the weekly `literature_loop` |
| `routes.py` | 26 endpoints under `/api/tutor` (§4); `ensure_indexes` |

### Backend — changed

| File | Change |
|---|---|
| `server.py` | Mounts the router after Case Presentations. `_tutor_llm_send` → `_claude_send`, so the AI-consent check, outgoing PHI scrub and AI usage log all apply. Adds `("tutor", "Implanr Tutor")` first in `_AI_FEATURES`. Adds a start-up hook that creates the `tutor_*` indexes and starts the weekly literature watch (`TUTOR_LITERATURE_WATCH=0` turns it off) |

### Backend — tests

| File | Covers |
|---|---|
| `tests/test_tutor_engine_dec2026.py` | The engine reproduces the prototype **exactly** on the 15 Appendix A decisions and 150 random decisions across Phases 1–5. Also: every rule fires somewhere; known keys (AC-08, AC-09); disabled rules; no SAC (AC-06); the adapter on a real-shaped case (per-site records, phase cap, identifiers absent, new fields appear (AC-07), missing values give `missing_data`); decision cleaning; citation check, coverage and hint gate; number check; superseded entries excluded (AC-05) |
| `tests/test_tutor_api_dec2026.py` | HTTP routes on mongomock with a stubbed model and PubMed: AC-01–AC-03 and AC-10–AC-27; identifiers never in model input; retry on an unreadable reply; the AI-consent error passes through; rulebook versioning; evidence library |
| `tests/fixtures_tutor_vectors.json`, `tests/fixtures_tutor_dio_library.json` | Reference vectors generated from the prototype; the 92 DIO fixtures |

### Frontend

| File | What it does |
|---|---|
| `utils/tutorApi.ts` | API client, types, labels, `canUseTutor(user)` |
| `app/tutor/index.tsx` | Tutor home: my cases (student) or cases to review (faculty, awaiting review first); links; institution settings for the In-Charge / administrator |
| `app/tutor/[id].tsx` | One case: switch bar (on, lock, hide rules, history) and phase tabs 1–5 |
| `components/tutor/TutorPhasePanel.tsx` | One phase: objectives, record, additional data (add/remove, known keys, per site), decision form per site plus rationale and commit, rule check, tutor feedback with the hint ladder and citations, student feedback, faculty verdicts, faculty review |
| `app/tutor/knowledge.tsx` | Knowledge base: review queue, approved items, add / propose, common first-attempt errors, learned cases |
| `app/tutor/literature.tsx` | Literature watch: run, proposals (supersede, edit key point, DOI and PubMed links), topics, history |
| `app/tutor/rulebook.tsx` | Rulebooks per phase (edit for the In-Charge / administrator, review flags) and the evidence library with the superseded register |
| `app/_layout.tsx` | Registers the five tutor screens |
| `app/(tabs)/_layout.tsx` | "Implanr Tutor" menu tile (`tutorAllowed` prop) |
| `app/procedures/[id].tsx` | Tutor button on the case screen |

No new npm or pip packages (`httpx` is already in `requirements.txt`). Works in Expo Go.

---

## 3. How a tutor run works

1. **`commit`**
   - Cleans the decision against the phase schema (unknown fields and option values are dropped).
   - Builds one engine record per implant site, **capped at phase n**.
   - Runs the institution's current rulebook for every site.
   - Stores the results with the rulebook version.
2. **`ask`** builds the **context pack**. Each tool result is logged as a tool call:
   - `get_case`, `get_additional_data`, `get_student_decision`, `run_rulebook`;
   - `search_evidence` (per failing topic, plus every source a rule cites; superseded entries excluded);
   - `lookup_fixture`, `find_similar_cases` (learned cases from this institution, other cases only, nothing if fewer than 3);
   - `get_learning_objectives`, `search_knowledge_base` (**approved only**), `get_department_patterns`.

   Free text in the pack passes through `_redact_phi_from_ai_text`, and `_ai_track_proc` lets the outgoing guard scrub this patient's identifiers as well.
3. `_claude_send` calls Claude through the guarded `LlmChat`, using the customer's Anthropic key.
4. The reply is parsed and validated, with one retry. Then:
   - citations no tool returned are removed;
   - findings left uncited are withheld;
   - every fail / flag / missing-data rule without a finding (per site) gets a system finding;
   - numbers not present in any tool result are flagged to faculty;
   - each cited `K-…` item's use count goes up.
5. The run is stored. The student receives level 1 only; levels 2 and 3 arrive as the hint gate allows.

**Why a context pack, not live tool use.** The app's `LlmChat` wrapper is text-only, and every tool is read-only and deterministic. Running them first gives the same result, is cheaper, and is easier to audit (open question T9).

**On sign:**
- a de-identified **learned case** (`LC-…`) is written;
- the **knowledge curator** runs in the background and proposes at most three items.

Proposals are validated before saving: types and ids are checked, case ids are stripped, and any item with a number the session did not contain is dropped (AC-23). Everything stays `proposed` until faculty act.

**Literature watch.**
- Runs weekly per institution, from start-up; a Mongo lock means only one worker runs it.
- Faculty can also run it on demand.
- For each watched topic it searches PubMed for records published since the last successful run, restricted to systematic reviews, meta-analyses, guidelines, consensus statements and RCTs. PMIDs already in the library or seen before are skipped.
- It fetches abstracts and asks Claude to triage records in batches of six. Low relevance and not-relevant records are dismissed.
- Approval adds an `N…` entry; optionally marks named entries superseded (they leave `search_evidence` at once); and adds a review flag to each affected rule. **Rule thresholds never change automatically.**

---

## 4. API (`/api/tutor`)

| Method | Path | Who | Purpose |
|---|---|---|---|
| GET / PUT | `/policy` | college roles / In-Charge, admin | `enabled`, `student_can_toggle`, `default_hint_level`, `literature_auto` |
| GET | `/inbox` | college roles | Cases the viewer can tutor or review, with phase availability and session states |
| GET | `/cases/{id}` | owning student, faculty | Phases, switch setting, switch history, capabilities |
| PUT | `/cases/{id}/setting` | student (if allowed), faculty | `on`, `locked`*, `hide_rules`* (*faculty only) |
| GET | `/cases/{id}/phases/{n}` | student, faculty | Record, additional data, schema, defaults, objectives, session gated for the viewer |
| POST | `/cases/{id}/phases/{n}/commit` | owning student | `{decision, rationale}` → new version + rule run |
| POST | `/cases/{id}/phases/{n}/ask` | owning student | Tutor run for the latest version (once per version; 409 when the tutor is off) |
| POST | `/cases/{id}/phases/{n}/findings/{run}/{fid}/reveal` | student | `{level: 2\|3}`; refused unless the hint gate allows |
| POST | `/cases/{id}/phases/{n}/findings/{run}/{fid}/feedback` | student, faculty | Student: `helpful` / `disagree` + note. Faculty: `agree` / `disagree` + note |
| POST | `/cases/{id}/phases/{n}/additional` | student, faculty | Manual item (optional known `key`, `site`) |
| DELETE | `/cases/{id}/additional/{itemId}` | author or faculty | Soft delete |
| POST | `/cases/{id}/phases/{n}/review` | faculty | Hint level, unlock, grades, comment, verdicts, override reason, `action: save\|sign\|return` |
| POST | `/cases/{id}/phases/{n}/curate` | faculty | Run the curator again |
| GET | `/rulebook?phase=` | college roles | Current institution rulebook with review flags and version history |
| PUT | `/rulebook/rules/{ruleId}` | In-Charge, admin | `{params?, enabled?, note}` → new version (critical rules cannot be switched off) |
| POST | `/rulebook/flags/{flagId}/clear` | In-Charge, admin | Mark a review flag reviewed |
| GET | `/evidence` | college roles | Evidence library + superseded register |
| GET / POST | `/knowledge` | college roles | List (students: approved + their own); add (faculty → approved, student → proposed) |
| PUT | `/knowledge/{kid}` | faculty | `approve` (optionally edited), `reject`, `retire` |
| GET | `/literature` | college roles | Watchlist, pending and reviewed proposals, runs, added entries |
| POST | `/literature/run` | In-Charge, admin | `{since?, topic_ids?}` |
| POST | `/literature/proposals/{lid}` | In-Charge, admin | `approve` (`supersede[]`, `key_point`) or `dismiss` |
| POST / DELETE | `/literature/watchlist[/{tid}]` | In-Charge, admin | Add or remove a watched topic |

Errors are plain-language `detail` strings. When the user has not allowed AI features, `ask` returns 403 with `AI_CONSENT_REQUIRED: …` from the existing guard.

---

## 5. Data model (new collections only)

| Collection | Shape |
|---|---|
| `tutor_sessions` | One per `(case_id, phase)` (unique): `org_id, student_id, supervisor_id, state (draft → committed → tutored → signed / returned), allowed_hint_level, unlock_answers, needs_faculty, decisions[], rule_runs[], agent_runs[] {id, for_version, model_id, prompt_version, evidence_version, rulebook_version, tool_calls[], output, removed_citations, withheld_findings, system_findings, number_mismatches, …}, hints[], feedback.student{}, review {grades, comment, verdicts{run:finding → v, note}, override_reason, action}, learn_note` |
| `tutor_settings`, `tutor_setting_events` | Per-case switch; append-only change log (case and policy) |
| `tutor_policies` | Per institution: `enabled, student_can_toggle, default_hint_level, literature_auto` |
| `tutor_rulebooks` | Per-institution versions `2.1-org.N` (none = the seed `2.1`) |
| `tutor_additional` | Manual additional-data items (`key`, `site`, `source`, soft delete) |
| `tutor_rule_overrides` | Every sign-with-override, for the HOD's term review |
| `tutor_knowledge` | `K-…` items, spec §19.2 schema, `uses` counter |
| `tutor_learned_cases` | `LC-…` per signed phase (re-signing replaces it) |
| `tutor_evidence`, `tutor_superseded`, `tutor_rule_review_flags` | Institution additions from the literature watch |
| `tutor_watch_topics`, `tutor_lit_runs`, `tutor_lit_proposals`, `tutor_lit_seen` | Literature watch |
| `tutor_counters`, `tutor_locks` | Id sequences; the literature-loop lock |

---

## 6. Where each rule input comes from in the app

The engine works on one implant site at a time. `adapter.build_sites` fills it from the case:

| Engine input | App source | Note |
|---|---|---|
| Sites | `implant_plans[].position` (Phase 1); `phase2_data.implant_plans` from Phase 2 | Zygoma / pterygoid anchors are included; tooth-based rules return N/A for them |
| Ridge width, height to landmark | `implant_plans[].bone_width`, `bone_height` | `height_to_landmark_mm` key overrides |
| Landmark | **Default by tooth:** 34/35/44/45 mental foramen; 36–38/46–48 inferior alveolar canal; maxillary 14–18/24–28 sinus floor; 11–13/21–23 nasal floor; mandibular incisors and canines none | `landmark` key overrides (T1) |
| Esthetic zone | **Default:** maxillary 15–25 | `esthetic_zone` key overrides (T2) |
| Mesiodistal space, crown height space | `edentulous_site_measurements[fdi].md / oc`; single-site cases also `mesiodistal_space`, `occlusocervical_height`; full arch `available_interarch_space` | |
| Keratinized mucosa, mucosal thickness | `clinical_exam_per_site[fdi]` / root `keratinized_mucosa`, `soft_tissue_thickness` (recorded as categories) | `km_width_mm`, `mucosal_thickness_mm` keys give mm (T3) |
| Phenotype | `gingival_biotype` (Thin / Medium / Thick) | |
| Facial wall (immediate placement) | `site_plan[fdi].buccal_plate` | `facial_wall_intact` key overrides |
| Timing, augmentation | `site_plan[fdi].site_type`, sinus lift, graft | Prefill only; the student decides |
| Medical | `medical_assessment`: smoking (No / Light / Heavy), diabetes, HbA1c, anticoagulant, bisphosphonate, radiotherapy | `medications` key adds named drugs (PPI, SSRI …) |
| Periodontal status | `periodontal_status` | `periodontal_status` key overrides |
| CBCT on record | `cbct_file` / `cbct_files` | |
| Implant library | `db.implant_library` sizes for the planned system | No sizes → P1-R09 `missing_data` |
| Insertion torque, ISQ (Phase 2) | `phase2_data.implant_plans[]` or `phase2_data.per_implant[fdi]` | |
| Buccal wall after osteotomy, dehiscence | **Not recorded in mm by the app** | `buccal_wall_mm`, `dehiscence` keys (T3) |
| Weeks since placement, protocol (Phase 3) | `phase2_actual_done_date` … `phase3_done_date`; `loading_type` | |
| ISQ at re-entry | `phase3_data.per_implant[fdi].isq` or `phase3_data.isq_value` | |
| Inflammation at re-entry | Not recorded | `inflammation_at_reentry` key |
| Manufacturer torque (Phase 4) | `torque_records` (context `phase4_final`): `recommended_min/max_ncm`; applied torque prefills the decision | `manufacturer_torque_ncm` key when the library has none |
| Recall (Phase 5) | Latest `followups[]`: probing depths (max of vestibular, mesial, distal, lingual), `kgw`, `soft_tissue.bleeding_on_probing`, `oral_hygiene.plaque_index`; baseline from `baseline_probing_depths` | `bone_change_mm`, `bone_level_mm`, `suppuration` keys (T3) |

Every other field of phases ≤ n reaches the tutor as additional data automatically. Identifiers are denied by name pattern (names, ids, phone, e-mail, address, registration and receipt numbers, files, signatures, consent, approvals).

---

## 7. Deploying and testing

1. Pull `conflict_3` into a new Emergent task and restart backend and frontend.
2. Backend:
   - **no new packages**;
   - `ANTHROPIC_API_KEY` must be set (same as the other Claude features);
   - optional: `NCBI_API_KEY` and `NCBI_EMAIL` (faster PubMed, per NCBI policy), and `TUTOR_LITERATURE_WATCH=0` to stop the weekly job (for example on a test server);
   - indexes are created on start-up.
3. Frontend: no new packages. Restart Metro and reload Expo Go.
4. Test users need **AI features allowed** (Profile → Privacy → AI features); otherwise "Ask the tutor" shows the consent message.
5. **Before testing in Expo Go**, change `frontend/.env`. `EXPO_PUBLIC_BACKEND_URL` on this branch is `https://api.implanr.com`, the live server, which does not have this backend code. Point it at the Emergent preview backend first.

```bash
cd backend
python -m pytest tests/test_tutor_engine_dec2026.py tests/test_tutor_api_dec2026.py -q     # 196 passed
cd ../frontend && npx tsc --noEmit                                                          # only the 9 existing errors
```

---

## 8. Manual QA checklist

Use one college with an Implant In-Charge, a supervisor and two students.

**Visibility**
- [ ] Student, supervisor, In-Charge and administrator see **Implanr Tutor** in the menu; a nurse and a Dental Clinic account do not.
- [ ] A case with an implant plan shows the teal tutor button above the Ask Implanr AI bubble.

**Student, Phase 1**
- [ ] The Phase 1 tab opens; later tabs say "Not yet" until their data exists.
- [ ] The form shows the planned system, diameter and length per site, prefilled.
- [ ] Committing with a short rationale is refused, with the character count.
- [ ] After commit, rule results are listed per site. Example: a 46 with 11 mm bone height and a 10 mm implant gives P1-R01 fail, 1.0 mm margin, longest length 9.0 mm.
- [ ] "Ask the tutor" returns findings with questions only. At hint level 2, "Show where to read" works and "Show worked answer" says it is locked.
- [ ] Asking twice for the same version is refused. Change the length to 8.5 mm, commit v2 and ask again; the tutor treats it as a revision.
- [ ] On a 34/35/44/45 site, add additional data with key `anterior_loop_excluded` = yes and recommit: P1-R02 passes.

**Faculty**
- [ ] The case appears under "Awaiting review", with the note for faculty and all three hint levels.
- [ ] Hint level 3 or "unlock answers" lets the student open worked answers.
- [ ] Disagree with a finding and write the correct point. Signing with a critical failure asks for an override reason; with ≥ 20 characters it signs. The case's clinical status and approvals are unchanged.
- [ ] After signing, the Knowledge base shows a learned case and, within a minute, the curator's proposals under Review.
- [ ] Approve one proposal. On another student's case with the same topic, the next tutor run can cite its `K-…` id.
- [ ] Return lets the student commit a new version. Another student, or an In-Charge from another college, gets 403.

**Switch**
- [ ] The student switches the tutor off: commit still runs the rule check; "Ask the tutor" is replaced by the off notice.
- [ ] The supervisor locks the setting: the student's switch is disabled.
- [ ] "Hide rule results": the student sees a notice instead of results; faculty still see them.
- [ ] The In-Charge turns "Students may switch the tutor" off: the student's switch is disabled.
- [ ] Switch history lists every change with who and when.

**Rulebook, evidence and literature**
- [ ] The In-Charge edits P1-R01 `min_margin_mm` with a note: the version becomes `2.1-org.1` and the next commit uses it. Switching off a critical rule is refused.
- [ ] The evidence library shows 32 entries (foundational ones labelled) and the superseded register.
- [ ] Literature watch → "Check PubMed now" lists matches per topic and proposals with DOI and PubMed links.
- [ ] Approve one with a supersede box ticked: the entry appears as `N01`; the old entry shows "Superseded by N01"; the affected rule shows a review flag; its thresholds are unchanged.

**Phases 2–5** (on a case that has reached them)
- [ ] Phase 2 shows insertion torque and ISQ from the surgical record. Immediate loading with < 35 Ncm or ISQ < 70 gives P2-R01 fail. The buccal wall asks for `buccal_wall_mm`.
- [ ] Phase 4 reads the manufacturer torque from screw-torque records where loaded; otherwise P4-R01 asks for `manufacturer_torque_ncm`.
- [ ] Phase 5 reads PD, BOP and baseline probing from the latest follow-up; without a bone-change value, P5-R01 asks for it.

---

## 9. Acceptance tests (spec §15)

| ID | Status |
|---|---|
| AC-01–AC-03, AC-06–AC-27 | Automated, passing |
| AC-04 | Automated: the Python engine reproduces the prototype on Appendix A and 150 more decisions |
| AC-05 | Partly. `search_evidence` never returns superseded entries, and literature additions carry the PubMed PMID and DOI. An independent Crossref check of DOIs is not built |

---

## 10. Open questions for Dr Patil (defaults are built in)

| # | Question | Default built |
|---|---|---|
| T1 | Landmark per tooth position | Default by tooth (§6), with the `landmark` key to correct a site; a landmark picker on the CBCT step would be better |
| T2 | Esthetic zone | Maxillary 15–25 |
| T3 | Fields the app records as categories or not at all (KM and mucosal thickness in mm, buccal wall after osteotomy, inflammation at re-entry, bone change at recall) | Read from known keys; add real fields later — each needs one line in `adapter.build_sites` |
| T4 | Every `DEPT` parameter (spec Q4) | Drafts, shown with a dashed chip |
| T5 | Who approves knowledge items | The case's supervisor, the In-Charge or an administrator |
| T6 | Who runs and approves the literature watch | The In-Charge or an administrator |
| T7 | Weekly literature triage runs without a signed-in user | Consent is set for that call only; it sends PubMed abstracts and the evidence library, never patient data |
| T8 | One tutor session per phase per case, with rules per site | As built |
| T9 | Context pack vs live tool use | Context pack (same tools, run first) |
| T10 | The app's "Osteoporosis medication (bisphosphonate)" = low-dose oral antiresorptive | As built; oncology-dose therapy (zoledronic acid, pamidronate, denosumab 120 mg, antiangiogenics) is flagged critical when named in a `medications` additional-data entry |
| T11 | The existing `clinical_rules` banner says "ISQ ≥ 70 **or** ≥ 35 Ncm" and cites "ITI Group 3, 2024"; the tutor's P2-R01 requires **both** (department default) and cites Morton 2023 Group 5 | Unchanged; owner to decide |

---

## 11. Next steps

1. Faculty sign-off at the M0 review on T1–T11 and the `DEPT` parameters.
2. Close the data gaps in T3 by adding real fields.
3. **Gold set (§13):** 10 de-identified BVDU cases per phase with faculty answer keys. Run them on every change to the prompt, model, rulebook or adapter.
4. **M1:** Case Q&A and phase readiness using the same context pack.
5. Notifications: tell the supervisor when a session awaits review, and the In-Charge when literature proposals arrive (`send_expo_push_notifications`).
