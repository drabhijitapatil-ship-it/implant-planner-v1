# Implanr AI Agent (Implanr Tutor) — Developer Handoff

> **Built (21 Dec 2026).** This plan is now implemented on `conflict_3`; see `docs/tutor/HANDOVER.md` for the code, API, data model and QA checklist.

| | |
|---|---|
| Branch | `conflict_3` |
| Date | 12 Dec 2026 |
| Product owner | Dr. Abhijit Patil |
| Spec | `docs/ai-agent/Implanr_AI_Agent_Build_Spec_v2.1.md` (source of truth) |
| Reference prototype | `prototypes/implanr-tutor/` (stand-alone, synthetic cases) · live copy: https://claude.ai/artifact/VNpwfpjC1KF6iKvbZKzvUc |
| App code changed by this push | **None.** This push adds documentation and a reference prototype only. |

---

## 1. What you are building

A clinical-teaching agent that runs inside each case, Phases 1–5. After a PG student **commits** a phase decision and rationale, the agent:

1. runs a deterministic, faculty-owned **rulebook** for that phase (the model never evaluates a rule);
2. calls read-only, **phase-capped** tools (case record, additional data, implant library, evidence library, similar cases, knowledge base);
3. returns Socratic findings with a three-level hint ladder, every point cited to an ID a tool returned;
4. hands the session to faculty to grade, agree/disagree per finding, and sign.

v2.1 adds three features (spec §18–20):

- **Per-case tutor switch.** Supervisor and (if department policy allows) student can switch the tutor off/on per case. The supervisor can lock it and hide rule results while it is off. Every change is audit-logged.
- **Continuous learning.** The agent builds a governed department knowledge base from student and faculty feedback and from signed phases. A curator role proposes items; **faculty approve before the tutor uses anything**. This is retrieval, not model training.
- **Literature watch.** A weekly job searches PubMed on 13 watched topics. A curator triages new records against the evidence library and rules. Faculty approve additions, mark entries superseded, and get rule-review flags. **Thresholds never change automatically.**

Hard rules (spec §0, §2.6): the agent never writes clinical fields, never approves/releases a phase, never interprets images, never uses the ITI SAC classification, never states a threshold that is not in a rule result, the implant library or a cited evidence entry, and never sees data from a later phase than the one being tutored.

---

## 2. Files in this push

```
docs/ai-agent/
  AI_AGENT_DEVELOPER_HANDOFF.md            ← this file
  Implanr_AI_Agent_Build_Spec_v2.1.md      ← full spec, §0–§20
prototypes/implanr-tutor/
  README.md                                ← how to run and test the prototype
  index.html                               ← built single-file prototype (open in a browser)
  src/data.js        ← cases, rulebooks (36 rules), evidence library (32 entries), superseded register,
                       known keys, objectives, corpus, literature watchlist (W01–W13), KB types
  src/rules.js       ← deterministic rule engine for Phases 1–5  ← PORT THIS TO PYTHON
  src/app.js         ← UI, tutor tools, system prompt, citation check, tutor switch,
                       knowledge base + curator, literature watch + triage
  src/template.html  ← page shell and CSS
  src/lib.json       ← DIO implant library (92 fixtures; no torque values yet)
  build.py           ← concatenates src/ into index.html
  test.js            ← rule-engine reference tests (spec Appendix A)
```

The prototype is a **reference implementation**, not production code. It is plain JS in one page, keeps state in `localStorage`, and calls Claude through the claude.ai artifact runtime. In production, everything except the UI runs server-side (spec §0 item 6).

---

## 3. Where it fits in the current codebase

What already exists on `conflict_3` and should be reused (spec §0 item 2, "extend, don't fork"):

| Need | Existing code | Notes |
|---|---|---|
| Auth / current user | `get_current_user` (`backend/server.py`) | Roles seen: `student`, `supervisor`, `implant_incharge`, `nurse`, `super_admin`, plus org admin |
| Case access | `_assert_procedure_org_access`, `_is_case_readable` | Call both on every tutor endpoint, as `/procedures/{id}/clinical-evaluation` does |
| AI blocked roles | `_AI_BLOCKED_ROLES = {"nurse", "dental_assistant"}` | Tutor is for students and faculty (supervisor, implant in-charge); keep these blocked |
| AI consent | `GET/POST /api/ai/consent`, `LlmChat.send_message` consent guard | Tutor calls must pass the same consent check (see §5.3) |
| Model access | `LlmChat` wrapper → Anthropic (`claude-sonnet-5`), `_get_anthropic_key()` | `LlmChat` has **no tool-use support**; the tutor needs tool use (see §5.3) |
| AI logging | `db.ai_logs` (TTL 365 d, indexed by `feature`, `ok`, `at`) | Log every tutor/curator/triage run with `feature="tutor"` etc. |
| Case context | `_build_case_context_full(proc, user)` | Useful as a reference for field access; the tutor must NOT use it as-is because it is not phase-capped |
| Deterministic rules | `backend/clinical_rules/` (`evaluate_case`, `RuleHit`, `_citations.py`) | 5 cross-phase banner rules. See conflict note §6.1 |
| Background jobs | `pre_surgery_reminder_loop` pattern (asyncio loop started at startup) | Use the same pattern for the weekly literature job |
| Implant library | `db.implant_library`, `db.implant_catalog`, `dio_catalog.py` | `lookup_fixture` / `lookup_component` read from here |
| Push / in-app notifications | `send_expo_push_notifications`, `db.notifications` | Notify faculty when items await review |
| Case data | `db.procedures` with `phase2_data`, `phase3_data`, `phase4_step1_data`, `phase4_step2_data`, `stage2_prosthetic_data`, `followups`, `medical_history`, `medical_assessment`, `implant_plans` | Map in M0 (§4) |

Not in the repo yet:
- `implanr_redaction.py` (redaction engine, spec §0 item 1). The owner has it; add it under `backend/` before any tutor payload goes to the model.
- Any NCBI E-utilities client (needed for §5.6).

---

## 4. M0 task: phase and field mapping

The spec uses five logical phases. The app's status machine and data keys differ. Before writing tools, fill in this table in `docs/agent/00-codebase-map.md` (spec §0 item 1). The first column is fixed; the rest is a starting guess from the code. **Confirm each row.**

| Spec phase | App statuses (from `server.py`) | Data keys on `procedures` | Notes |
|---|---|---|---|
| 1 Diagnosis & Treatment Planning | `pending_phase1` → `phase1_approved` | root fields, `medical_history`, `medical_assessment`, `implant_plans`, CBCT fields, per-site plans | Per-site procedure work (Dec 2026) changes site structure: tutor must work **per site** |
| 2 Implant Surgery | `pending_phase2` → `phase2_approved` | `phase2_data` (incl. `implant_plans` with ISQ, insertion torque) | Mid-Treatment Implant Addition appends implants after Phase 2 approval |
| 3 Healing & Second Stage | `pending_stage2_surgical`, `pending_stage2_verification` → `phase3_approved` | `phase3_data` | Healing abutment, delayed temporary prosthesis, Phase 3 torque |
| 4 Prosthetic Rehabilitation | `pending_stage2_prosthetic`, `pending_phase4_step1`, `pending_phase4_step2`, `pending_final_delivery` → `phase4_approved` | `stage2_prosthetic_data`, `phase4_step1_data`, `phase4_step2_data` | Screw torque fields per implant (FDI) feed P4-R01/R02 |
| 5 Maintenance | after final delivery | `followups` | Recall PD, BOP, suppuration, bone level |

For every field each phase screen collects, record whether it is **core** (spec §9.1) or **additional data** (spec §7). Every non-core field reaches the agent automatically as an `AdditionalDataItem` through one adapter (spec §7.2). New app fields must appear without agent code changes (AC-07).

Phase cap (AC-03): a tool called for Phase *n* returns nothing from a later phase. This includes later-phase additional data, corpus outcomes and learned cases.

---

## 5. Build plan

Work milestone by milestone (spec §14). Stop for owner review after each, with that milestone's acceptance tests passing.

### 5.1 Suggested backend layout

`server.py` is about 34,000 lines. Put the agent in its own package and mount its router.

```
backend/tutor/
  __init__.py
  routes.py            # APIRouter, mounted under /api/tutor
  phase_map.py         # spec phase ↔ app status/data keys (from §4)
  adapter.py           # procedure → core record (phase-capped) + AdditionalDataItem[]
  rulebook/
    engine.py          # evaluate(phase, case, decision, rulebook, library, additional) → RuleResult[]
    phase1.py … phase5.py   # ported from prototypes/implanr-tutor/src/rules.js
    defaults.py        # seed rulebook v1 (from src/data.js RULEBOOK), per-institution, versioned
  evidence.py          # library, statuses, superseded register, search_evidence
  tools.py             # the 11 tool implementations (spec §9)
  prompts.py           # SYSTEM_PROMPT v2.1, CURATOR_PROMPT, TRIAGE_PROMPT (copy verbatim from src/app.js)
  llm.py               # Anthropic tool-use loop with consent check and ai_logs
  citation_check.py    # spec §11.3 backend checks
  hints.py             # server-side hint gate
  knowledge.py         # KB items, learned cases, department patterns, curator
  literature.py        # watchlist, PubMed client, triage, proposals, weekly loop
  tests/
    test_rulebook_appendix_a.py   # must reproduce spec Appendix A exactly
```

### 5.2 Port the rule engine first (M0)

`src/rules.js` is the reference. Port it to Python as pure functions. Do not reuse `clinical_rules` for this (see §6.1).

- Statuses: `pass | flag | fail | na | missing_data`. Severity: `critical | major | minor`.
- Parameters come from the rulebook version, never from code. `DEPT` sources mark department defaults (shown with a dashed chip in the UI).
- Known keys from additional data (`hba1c_percent`, `anterior_loop_excluded`, `manufacturer_torque_ncm`, `periodontal_status`) feed their rules. If a needed value is absent, the rule returns `missing_data`; it does not guess.
- **Acceptance:** `test_rulebook_appendix_a.py` reproduces every row of spec Appendix A (run `node prototypes/implanr-tutor/test.js` to see the expected output for the 15 test decisions).

### 5.3 Model calls with tool use (M1–M2)

The tutor needs Claude **tool use**; `LlmChat` only sends a single message. Add `tutor/llm.py`:

- Use `anthropic.AsyncAnthropic` with the key from `_get_anthropic_key()` and the same model the app standardises on.
- Before every call, apply the same AI-consent check `LlmChat.send_message` applies (factor the guard out of `server.py` or call it). If consent is declined, return 403 with the app's existing consent message.
- Loop: send system prompt + task, execute tool calls server-side against `tools.py`, return tool results, and stop on the final JSON. Cap at about 20 tool calls per run.
- Keep the system prompt, tool definitions and evidence summaries byte-stable, so prompt caching applies (spec §4).
- Store `model_id`, `prompt_version`, `rulebook_version`, `evidence_version` on every `AgentRun`, and write one `db.ai_logs` entry per run.
- Pass every payload through the redaction engine before it reaches the model.

The exact prompts are in `src/app.js` (`SYSTEM_PROMPT`, `CURATOR_PROMPT`, `TRIAGE_PROMPT`). `SYSTEM_PROMPT` is also reproduced in spec §12. Add the three production changes listed under spec §12.

### 5.4 Tools (spec §9)

All tools are read-only, run with the requesting user's permissions, are capped at the tutored phase, and return redacted data:

`get_case`, `get_additional_data`, `get_student_decision`, `run_rulebook`, `lookup_fixture`, `lookup_component`, `search_evidence` (never returns superseded entries), `find_similar_cases` (corpus + learned cases from the same institution, excluding the student's own case, nothing if fewer than 3 match), `get_learning_objectives`, `search_knowledge_base` (**approved items only**), `get_department_patterns`.

The prototype's implementations (the `const tools = [` block in `src/app.js`) show the exact input and output shapes.

### 5.5 Proposed API (adapt names to house style)

| Method & path | Who | Purpose |
|---|---|---|
| `POST /api/tutor/sessions/{procedure_id}/{phase}/commit` | student | Save an immutable decision version; run the rulebook; return rule results (or none if hidden, §18) |
| `POST /api/tutor/sessions/{session_id}/run` | student | Start a tutor run (refused if the tutor is off for the case) |
| `GET /api/tutor/sessions/{session_id}` | student, faculty | Session, versions, rule runs, findings (gated by hint level) |
| `POST /api/tutor/findings/{finding_id}/hint` | student | Reveal level 2/3 if allowed; writes a `HintEvent` |
| `POST /api/tutor/findings/{finding_id}/feedback` | student, faculty | Helpful/disagree (student) or agree/disagree (faculty) + note |
| `POST /api/tutor/sessions/{session_id}/review` | faculty | Grades, comment, hint level, unlock, override reason |
| `POST /api/tutor/sessions/{session_id}/sign` | faculty | Sign, create learned case, trigger curator. Does **not** change clinical phase status (AC-17) |
| `GET/PUT /api/tutor/settings/{procedure_id}` | student (if allowed), faculty | Tutor on/off, lock, hide rules (§18) |
| `GET/PUT /api/tutor/policy` | HOD/admin | `student_can_toggle` |
| `GET/POST/PUT /api/tutor/knowledge` | faculty, student (propose only) | List, add, approve/edit, reject, retire |
| `GET /api/tutor/patterns/{phase}` | faculty | Common first-attempt errors |
| `GET/POST /api/tutor/literature/...` | evidence editor | Watchlist, run now, proposals, approve/dismiss, run history |
| `GET/PUT /api/tutor/rulebooks/{phase}` | rulebook admin | Versioned rulebooks; review flags |
| `GET/POST /api/tutor/evidence` | evidence editor | Library, statuses, superseded register |

### 5.6 Literature watch in production (spec §20)

- Replace the prototype's PubMed connector with **NCBI E-utilities** (`esearch` → `esummary`/`efetch`). Register an NCBI API key (10 requests/s) and identify the tool and email per NCBI policy.
- Run weekly as an asyncio loop started at startup (same pattern as `pre_surgery_reminder_loop`), with a date window starting at the last successful run. Faculty can also trigger a run on demand.
- Filter each query by publication type (see `PT_FILTER` in `src/data.js`). Skip PMIDs already in the library or already seen.
- Triage with `TRIAGE_PROMPT`; validate the output server-side (ids must exist, key point ≤ 45 words, paraphrased).
- Store abstracts for triage only; do not store or display full text.
- Approval creates an `EvidenceEntry` with a verified DOI/PMID (AC-05), optionally supersedes entries, and adds a `RuleReviewFlag` per affected rule.

### 5.7 Frontend (Expo)

Minimum screens (mirror the prototype's views):

1. **Tutor card per phase** on `app/procedures/[id].tsx`: commit form → rule results → "Ask the tutor" → findings with hint ladder, citation chips, student feedback.
2. **Tutor switch bar** on the case header, with switch, lock, hide rules, policy (faculty only) and switch history.
3. **Faculty review** per phase: versions side by side, rule results v1 vs latest, findings with agree/disagree + note, grades, override, sign/return.
4. **Knowledge base** (faculty and students): review queue, approved items, add/propose, common errors, learned cases.
5. **Literature watch** (evidence editors): run, proposals with DOI/PubMed links, supersede checkboxes, watchlist editor, history.
6. **Rulebooks** and **Evidence library** admin screens, with review flags and superseded register.

Reuse `AiConsentGate.tsx` in front of anything that calls the tutor.

---

## 6. Conflicts and decisions to raise with the owner

### 6.1 Existing `clinical_rules` vs the tutor rulebooks

`backend/clinical_rules/_citations.py` has `ITI_2023_GROUP3_LOADING`, cited as "Group 3: Loading Protocols, Clin Oral Implants Res. 2024", with the takeaway "ISQ ≥ 70 **or** insertion torque ≥ 35 Ncm". The spec's verified entry is **E05: Morton D, et al. Group 5 ITI Consensus Report: Implant placement and loading protocols. Clin Oral Implants Res. 2023;34 Suppl 26:349-356 (PMID 37750529)**. It supports immediate loading under favourable conditions **without fixing numeric thresholds**. The spec therefore treats 35 Ncm / ISQ 70 as **department defaults** (`DEPT`), required together (P2-R01, critical).

Do not change `clinical_rules` in the tutor work. Raise it with the owner: the existing banner's citation and its OR logic should probably be aligned with E05 and P2-R01. Until then the two engines can disagree on the same case. The tutor treats its own rulebook as authoritative (spec §2.7).

### 6.2 Other open items (spec §17 defaults apply until decided)

- Q4: every `DEPT` parameter is a draft until faculty confirm it.
- Q5: DIO torque values are not loaded. P4-R01 returns `missing_data` until they are, or until the app supplies `manufacturer_torque_ncm`.
- Q10: switch per case only (no per-phase override).
- Q11: knowledge items stay per institution.
- Q12: supervising faculty approve KB items from their cases; evidence editors approve literature.
- Q13: weekly literature run.
- New: confirm the phase mapping in §4 and how per-site procedures (Dec 2026) map to tutor sessions. Suggested default: one session per phase per case, with rules evaluated per site.

---

## 7. Data model (MongoDB)

Suggested collections. Every write is audit-logged.

| Collection | Key fields |
|---|---|
| `tutor_sessions` | institution_id, procedure_id, phase, student_id, supervisor_id, state, allowed_hint_level, unlock_answers, needs_faculty |
| `tutor_submissions` | session_id, version, payload, committed_at (immutable) |
| `tutor_rule_runs` | submission_id, rulebook_version_id, results[] (rule_id, status, severity, value, detail, sources, params_snapshot, additional_items_read) |
| `tutor_agent_runs` | session_id, model_id, prompt_version, evidence_version, phase, tool_calls[], removed_citations, withheld_findings, additional_items_used, missing_data |
| `tutor_findings` | run_id, topic, severity, rule_ids, level1, level2, level3, citations |
| `tutor_hint_events`, `tutor_finding_feedback` | finding_id, user, role, verdict, note, at |
| `tutor_reviews` | session_id, grades, comment, verdicts, override_reason, signed_by, signed_at |
| `tutor_settings`, `tutor_setting_events` | procedure_id, on, locked, hide_rules, set_by; append-only events |
| `tutor_policy` | institution_id, student_can_toggle |
| `tutor_rulebooks` | institution_id, phase, version, rules[], params, created_by |
| `tutor_evidence` | spec §6.2 schema + source, from_proposal_id, superseded_by |
| `tutor_knowledge` | spec §19.2 schema |
| `tutor_learned_cases` | spec §10 |
| `tutor_watch_topics`, `tutor_lit_runs`, `tutor_lit_proposals`, `tutor_rule_review_flags` | spec §10 |

Indexes: `(institution_id, procedure_id, phase)` on sessions; `(institution_id, status, phase)` on knowledge; `(pmid)` unique per institution on proposals.

---

## 8. Definition of done

- Spec acceptance tests **AC-01 to AC-27** pass (spec §15). The tutor switch, knowledge base and literature watch are AC-18 to AC-27.
- Appendix A reproduced by the Python rule engine.
- Evaluation gates in spec §13 met on the BVDU gold set before the pilot uses the tutor.
- No SAC field, rule, prompt text or output anywhere (AC-06).
- New changes are tested in the Emergent / Expo Go build before anything goes to `prod_v3`. **Push only to `conflict_3`** until the owner says otherwise.

---

## 9. Running the prototype

See `prototypes/implanr-tutor/README.md`. In short:

```bash
cd prototypes/implanr-tutor
python3 build.py          # rebuilds index.html from src/
node test.js              # prints rule results for the 15 Appendix A decisions
open index.html           # rulebooks, forms, KB, switch and evidence work offline;
                          # the tutor, curator and PubMed watch need the claude.ai live copy
```
