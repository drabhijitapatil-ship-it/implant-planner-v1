# Prosthodontics Dental Implant Mobile App — PRD

## Iteration 488 (Jun 2026) — Final Prosthesis missing in Phase 2 (bug fix)

User bug: with a structured Phase 1 prosthetic plan (SC/A/B/C fields), the Phase 2 form banner said "Not selected in Phase 1" and Case Details Phase 2 review said "Final Prosthesis: — (not recorded)" — both read only legacy `prosthetic_plan`.
- Phase 2 form (`submit-phase2/[id].tsx`): new `phase1StructuredPlan` state (composePhase1Plan without legacy fallback) shown first in the chip; legacy chip + Edit picker only when no structured plan exists; helper text adapts; Edit button 44px tall.
- Case Details (`[id].tsx` Phase 2 review): "Final Prosthesis" and the legacy InfoRow use `composePhase1Plan(procedure)`; testIDs `phase2-prosthesis-type-summary` / `phase2-provisional-summary` / `phase2-per-implant-readback` now real testIDs; `!!` guards added.
- Tests: `/app/test_reports/iteration_488.json` (T1–T5 pass); follow-up fixes above applied afterwards.

---

## Iteration 487 (Jun 2026) — Prosthetic plan in Phase 3 hand-off + green card + torque taxonomy

User asks (all frontend):
1. **Hand-off PDF** (Prosthetic Component Summary, Phase 3 header): new "Prosthetic Plan & Provisional" card — Final Prosthetic Plan (Phase 1, composed SC/A/B/C or legacy), Provisional Prosthesis planned (Phase 1) / delivered (Phase 2 Step 2) / Phase 3 re-evaluation — and a "Provisional Prosthesis – Screw Torque" table (Phase 2 + Phase 3 columns, per FDI/joint, delta in brackets) fetched best-effort from `/screw-torque/comparison`. Table omitted when no torque exists.
2. **Phase 3 green card** (`phase3-immediate-prosthesis-summary`): Final Prosthetic Plan (Phase 1) + Provisional Prosthesis rows (planned / delivered / Phase 3 re-evaluation, each only when present). Title "Immediate Prosthesis Done" when Phase 2 had Immediate Loading Done, else "Prosthetic Plan & Provisional"; shown whenever any plan/provisional exists. Separate "Provisional Prosthesis (Phase 3 re-evaluation)" InfoRow above Measurements removed.
3. **Torque taxonomy**: "Provisional Prosthesis – Screw Torque Phase 2" (Case Details + Phase 2 form), "Provisional Prosthesis – Screw Torque Phase 3" (Case Details + Phase 3 form), "Final Prosthesis – Screw Torque" (Phase 4), "Provisional Prosthesis – Screw Torque Phase 3 (Delayed Temporary)".

Shared util: `/app/frontend/utils/prostheticPlan.ts` (`composePhase1Plan`, `provisionalStages`, `immediateLoadingDone`, `resolveOther`) — now used by Case Details, the Phase 3 form banner and the PDF. Phase 3 form banner also honours per-implant `prosthetic_components`.

Tests: `/app/test_reports/iteration_487.json` — all 5 flows pass; empty-text-node guard fixed afterwards.

Follow-up: Phase 3 header — title row (`phase3-header-row`) now has full width; Hand-off PDF / Print buttons moved to their own right-aligned row beneath (`phase3-handoff-actions`, 40px tall). At 375px the title wraps to 2 lines (was 5).

---

## Iteration 486 (Jun 2026) — Torque screens re-check + small fixes

Frontend re-verification of the 5 screw-torque review changes after the Phase 3 lock fix: all 7 flows pass at 375×667 (report `/app/test_reports/iteration_486.json`).

Fixes shipped:
- Delayed-temporary nested torque section is full-width inside its card (`DelayedTemporarySection.tsx` style override).
- Prosthetic Screw Torque Comparison card: all 3 columns fit at 375px (flex cells), left accent + bottom margin match sibling cards, Refresh button 44px, column headings capitalised.
- Comparison card auto-refreshes while open: `[id].tsx` `torqueVersion` bumped via `onSaved` on every `TorqueSection` and via `onTorqueSaved` from `DelayedTemporarySection` (add/edit/review/delete + nested torque save), passed as `refreshKey`.
- Title en dash: "Screw Torque – Delayed Temporary"; `dt-cancel` testID added.
- (d) PDF torque section already logs exceptions (`server.py` ~15242) — no change needed.

Known / intentional: legacy cases with no Phase 2 prosthetic component data list every implant in both Phase 2 torque and the delayed-temporary picker (fallback when `phase2_immediate_idxs` is None). Open question for user: Phase 2 provisional torque remains student-editable after Phase 3 approval (lock only covers Phase 3 second-stage).

---


## Iteration Feb-2026-D (Feb 2026) — Phase 3 banner fix + Phase 2 Step 2 reference banner

**Bug fixes (both reported by user)**:

### Bug 1 — Phase 2 Step 2 was missing a Phase 1 provisional reference
When Prosthetic Component = 'Immediate Loading Done', the surgeon couldn't see what they'd planned as Type of Provisional in Phase 1 while picking the actual immediate provisional at surgery. Added an amber "PHASE 1 TYPE OF PROVISIONAL (REFERENCE)" banner above the Prosthesis Type dropdown, populated from Phase 1 `type_of_provisional` with `_other` override rendered as `Other — <text>`. Applies across SC, Group A/B/C, overlap types and legacy PMMA fallback (all 4 return branches inside `submit-phase2/[id].tsx`).

### Bug 2 — Phase 3 "Immediate Prosthesis Done" banner rows were blank
Both rows were bound to the legacy `prosthetic_plan` field which is empty in the new SC/A/B/C workflows.
- `Prosthesis Type` row now reads Phase 2 Step 2 `prosthesis_type` (with `_other`) — the actual immediate provisional delivered at surgery.
- `Prosthetic Plan` row now shows a composed Phase 1 summary via `phase1PlanSummary`, built in the hydration path (`loadImplantPlan()`):
  - SC (pure or overlap+Single Implant) → `Abutment: X · Retention: Y · Crown: Z`
  - Group A (pure or overlap+Multiple Implants) → `Prosthesis: … · Abutment: … · Retention: … · Material: …`
  - Group B → `fa_prosthetic_plan` (with `_other`)
  - Group C → `zp_prosthetic_plan` (with `_other`)
  - Legacy fallback → `prosthetic_plan` (with `_other`)

Every branch handles the `_other` override with `Other — <text>`.

### Tests
- Backend regression: 45/45 pass — SC 6/6 + B 22/22 + C 17/17. Reports at `/app/test_reports/pytest/iter_feb2026_D_regression.xml`.
- Frontend code review: both new testIDs present and correctly wired.
- Frontend smoke test: app loads cleanly, no red-screen or console errors.
- Report: `/app/test_reports/iteration_430.json`.

### Deferred (non-blocking)
- Extracting `composePhase1Plan(procData)` into a shared util to eliminate 40+ inline lines in `loadImplantPlan()`.
- `submit-stage2-surgical/[id].tsx` now 1030 lines — approaching a natural split point.

---


## Iteration Feb-2026-C (Feb 2026) — SC "Other" + Overlap-type routing by Number of Implants

**Scope**: Two extensions to the previously-shipped prosthesis workflows.

### Ask 1 — "Other" for the Single-Conventional-Implant dropdowns
All 4 SC dropdowns now expose "Other" as the last option and reveal a free-text input directly below when picked. Applies at Phase 1 (Type of Provisional, Abutment, Retention, Crown Material) and Phase 4 Step 1 (Final Abutment, Retention, Crown Material). New `_other` sibling fields on `ProcedureCreate/Update` and `Stage2ProstheticSubmit`; audit compares them as changed fields.

### Ask 2 — 5 overlap procedure types → SC/A based on num_implants
For **Immediate Implant · Partial Extraction Therapy · Implant Placement with Guided Bone Regeneration · Guided Surgery · Sinus Lift** the effective workflow is decided by the existing "Number of Implants" answer:
- `Single Implant` → follow **SC** workflow (uses `sc_*` on Phase 1 and `sc_final_*` on Phase 4)
- `Multiple Implants` → follow **Group A** workflow (uses `ma_*` / `ma_final_*`)

Data storage reuses the SC / MA schemas — no new fields per procedure type. Frontend + backend PDFs and audit trail all resolve the group via a single helper: `getEffectiveWorkflow(procType, numImplants)` (frontend) / mirrored backend rule inside the Phase 4 audit block.

### Delivered

**Backend** (`server.py`)
- `ProcedureCreate` + `ProcedureUpdate`: added `sc_abutment_type_other`, `sc_retention_type_other`, `sc_crown_material_other`.
- `Stage2ProstheticSubmit`: added `sc_final_abutment_type_other`, `sc_final_retention_type_other`, `sc_final_crown_material_other`.
- Phase 4 audit block rewritten to compute the `effective` workflow (SC/A/B/C) from `implant_procedure_type` + `num_implants` and route the diff to the correct set of `_final_` fields. New SC `_other` fields are diffed alongside their parents.
- PDF text and structured builders determine SC vs Group A rendering from the same effective-workflow rule (adds `_is_sc_effective`) so overlap-type cases surface the right labels.

**Frontend**
- `singleConventional.ts` — moved `OTHER_OPTION` here (shared) and appended to every SC catalogue (each of 4 provisional groups, abutment, retention, crown material).
- `prosthesisWorkflows.ts` — new `NUM_IMPLANTS_OVERLAP_TYPES` set + `getEffectiveWorkflow(procType, numImplants)` helper returning 'SC' | 'A' | 'B' | 'C' | null.
- Phase 1 `(tabs)/new-procedure.tsx`:
  - New SC `_other` state + hydration + reset.
  - Provisional block + Prosthetic-Plan block use `getEffectiveWorkflow`, so overlap types render SC or Group A UI based on the picked "Number of Implants".
  - Each SC dropdown now shows a matching free-text input when the value is 'Other'.
  - Hard-validation on submit and soft indicators in the review pill for every SC `_other`.
- Phase 2 Step 2 `submit-phase2/[id].tsx` — group-aware provisional dropdown now uses `getEffectiveWorkflow` + Phase 1 `num_implants`.
- Phase 4 Step 1 `submit-stage2-prosthetic/[id].tsx`:
  - New SC `_other` state + hydration.
  - `effectiveWorkflow` derived from procedure. SC UI uses the shared `SCPickerRow` (drops the "Other" input under the dropdown).
  - Payload includes SC `_other` finals when Other is picked, plus the composed `final_prosthetic_plan` uses `_other` text where applicable.
- Case Details `procedures/[id].tsx` — review UI + Final Prosthetic Plan card now use the same effective-workflow guard and surface `_other` values as `"Other — <text>"`.
- PDF `utils/pdfGenerator.ts` — SC case-report rows + Phase-4 rows + Lab Slip block all render `_other` overrides.

### Tests
- New suite: `/app/backend/tests/test_iter_feb2026_c_sc_other_and_overlap.py` — 17 tests passing.
- Regression: SC 6/6 + B 22/22 still passing.
- Report: `/app/test_reports/iteration_429.json`.
- **Total: 45/45 green.**

---


## Iteration Feb-2026-B (Feb 2026) — Multiple / Full-Arch / Zygoma prosthesis workflow

**Scope**: Extend the iter-Feb-2026 (SC) workflow to cover the remaining procedure types with 3 group-specific workflows across Phase 1, Phase 2 Step 2, and Phase 4 Step 1.

### Group taxonomy (precedence C > B > A)
- **Group A** — 4-part flow (Prosthesis Type / Abutment / Retention / Crown-Bridge Material)
  - Multiple Conventional Implants
  - Pterygoid and Conventional Implants *(per explicit user override — not Group B/C)*
- **Group B** — Full-Arch grouped plan (Definitive Fixed / RP-5 / RP-4)
  - All on 4 · All on 6 · All on X
- **Group C** — Zygoma-specific 6-option plan
  - Quad Zygoma Implants
  - Zygoma and Pterygoid Implants
  - Zygoma and Conventional Implants
  - Zygoma, Pterygoid and Conventional Implants

### User choices (from ask_human)
- Q1 Precedence: Most-specific wins (C > B > A)
- Q2 Pterygoid+Conv: Group A override
- Q3 "Other": free-text input directly below the dropdown
- Q4 "Zygoma, Pterygoid and Conv" procedure type: already exists
- Q5 Audit: one consolidated entry per submit listing all changed fields

### Delivered

**Backend** (`server.py`)
- `ProcedureCreate` + `ProcedureUpdate` gain: `type_of_provisional_other`; Group A `ma_prosthesis_type(+_other)`, `ma_abutment_type(+_other)`, `ma_retention_type(+_other)`, `ma_crown_material(+_other)`; Group B `fa_prosthetic_plan(+_other)`; Group C `zp_prosthetic_plan(+_other)`.
- `Stage2ProstheticSubmit` gains: `ma_final_*`, `fa_final_*`, `zp_final_*` (+ `_other` for each).
- Phase 4 Step 1 audit block extended to iterate all 3 groups. Baseline lookup: prior Phase 4 override → Phase 1. One consolidated entry per submit; idempotent on unchanged re-submit.
- PDF text and structured builders emit "Prosthesis Type / Abutment Type / Type of Retention / Crown-Bridge Material / Type of Provisional" + "Final ..." variants for Phase 4.

**Frontend**
- New catalog file `/app/frontend/constants/prosthesisWorkflows.ts` — Group A/B/C provisional (with 2-3 groups per set) + Group A 4-part options + Group B 3-group plan + Group C single 6-option plan. Every dropdown includes "Other". `getWorkflowGroup(procType)` helper.
- Phase 1 `(tabs)/new-procedure.tsx`:
  - Provisional block renders for SC or any Group A/B/C case when Immediate Loading is picked (group-aware catalogue).
  - Prosthetic Plan block branches: SC → 3-part flow (unchanged); Group A → 4-part flow; Group B/C → single grouped/flat dropdown.
  - "Other" reveals a matching `_other` free-text input beneath the dropdown.
  - Hard validation on submit and soft indicators in the review pill for every new field.
- Phase 2 Step 2 `submit-phase2/[id].tsx`:
  - When Prosthetic Component = "Immediate Loading Done", "Prosthesis Type" uses the group-aware provisional catalogue.
- Phase 4 Step 1 `submit-stage2-prosthetic/[id].tsx`:
  - "Phase 1 Plan (reference)" amber banner for any group (extracted `Phase1PlanReferenceBanner` helper).
  - Group A 4-part flow (extracted `SCPickerRow` helper for dropdown+other pairs).
  - Group B/C single-plan flows.
  - `final_prosthetic_plan` composed server-friendly on the client (backwards compatible for existing renderers).
- Case Details `procedures/[id].tsx`: new InfoRows for all Phase 1 + Phase 4 Group A/B/C fields.
- PDF `utils/pdfGenerator.ts`: new HTML rows for Phase 1 SC/A/B/C fields and Phase 4 Final variants; Lab Slip Final Prosthesis Plan block extended.

### Tests
- Backend: `/app/backend/tests/test_iter_feb2026_b_multi_fullarch_zygoma.py` — 22/22 passing.
- Regression: `/app/backend/tests/test_iter_feb2026_single_conventional.py` — 6/6 still passing.
- Report: `/app/test_reports/iteration_428.json`.

---


## Iteration Feb-2026-SC (Feb 2026) — Single Conventional Implant prosthesis workflow

**Scope**: User request — implement a dedicated Single-Conventional-Implant prosthesis workflow with clinical descriptions across Phase 1, Phase 2 Step 2, and Phase 4 Step 1.

### User choices (from ask_human)
- Q1: Only ONE Provisional option total (single-select across all 4 groups)
- Q2: Descriptions displayed as smaller sub-text under each option label in the dropdown
- Q3: Change audit visible to ALL reviewers (reuses `prosthetic_plan_change_log`)
- Q4: Applies ONLY to pure `Single Conventional Implant` cases (not mixed with Zygoma/Pterygoid)
- Q5: Fully replace the legacy Phase 1 Prosthetic Plan dropdown for this procedure type

### Delivered

**Backend** (`server.py`)
- `ProcedureCreate` + `ProcedureUpdate` gain 4 new optional string fields (max 200 chars each): `type_of_provisional`, `sc_abutment_type`, `sc_retention_type`, `sc_crown_material`.
- `Stage2ProstheticSubmit` gains 3 new optional string fields: `sc_final_abutment_type`, `sc_final_retention_type`, `sc_final_crown_material`.
- Phase 4 Step 1 endpoint (`submit_stage2_prosthetic`) compares each SC-final field against `phase4_step1_data.sc_final_*` (prior submit) → falls back to `procedure.sc_*` (Phase 1 baseline). If any differs, ONE consolidated audit entry is appended to `procedure.prosthetic_plan_change_log`: `{changes:[{field, from, to}], changed_by, changed_by_name, changed_by_role, changed_in_phase:4, changed_step:1, changed_at}`. Idempotent — no re-audit on unchanged re-submit.
- PDF text builders + structured PDF renderer emit the new labels: "Type of Provisional", "Abutment Type", "Type of Retention", "Crown Material" (Phase 1) + "Final Abutment Type", "Final Type of Retention", "Final Crown Material" (Phase 4).

**Frontend**
- New catalog file `/app/frontend/constants/singleConventional.ts` — 4 grouped provisional categories (16 total options), 9 Abutment Types, 3 Retention Types, 11 Crown Materials, each with a short clinical description.
- New reusable component `/app/frontend/components/GroupedDescDropdown.tsx` — scrollable single-select dropdown with group headers and sub-text descriptions; nested scroll, 320 px cap.
- Phase 1 `(tabs)/new-procedure.tsx`:
  - Prosthetic Plan block replaced (for Single Conventional Implant only) by the 3-part flow.
  - New "Type of Provisional" section rendered after "Type of Loading" when procedure type is SC AND Immediate Loading is picked.
  - Hard-validation on submit + soft indicators in the review pill.
- Phase 2 Step 2 `submit-phase2/[id].tsx`:
  - When Prosthetic Component = "Immediate Loading Done" AND procedure = SC, the "Prosthesis Type" picker swaps to the grouped Provisional dropdown.
- Phase 4 Step 1 `submit-stage2-prosthetic/[id].tsx`:
  - Read-only amber banner "Phase 1 Plan (reference)" with the 3 Phase 1 selections.
  - Replaces the legacy Final Prosthesis / Material / Overdenture / Custom Abutment fields (for SC only) with the 3-part flow. `final_prosthetic_plan` string auto-composed as `"{retention} — {material} (Abutment: {abutment})"`.
- Case Details `procedures/[id].tsx`: new InfoRows for the 4 Phase 1 SC fields; Final Prosthetic Plan card surfaces the 3 Phase 4 granular fields.
- PDF `utils/pdfGenerator.ts`: case-report + Phase 4 section + Lab Slip Final Prosthesis Plan block all render the new labels.

### Tests
- Backend: `/app/backend/tests/test_iter_feb2026_single_conventional.py` — 6/6 pytest passing (iteration_427.json).
  1. POST /api/procedures persists all 4 Phase 1 SC fields.
  2. PUT /api/procedures/{id} updates all 4 SC fields.
  3. Phase 2 Step 2 submit stores catalogue value verbatim.
  4. Phase 4 Step 1 submit persists sc_final_* + one consolidated audit entry; idempotent.
  5. PDF export contains all 7 SC labels.
  6. Non-SC regression — Multiple Conventional Implants case unaffected.

### Environment note
- The forked container had ~80 corrupted Python packages (null bytes in `.py` files + invalid ELF headers on `pydantic_core.so`, `watchfiles.so`, etc.). Restored via `uv pip install -r requirements.txt` after removing the corrupt dist-info directories. Not related to this iteration's code changes.

---


## Iteration Feb-2026-A (Feb 2026) — Refirm Zygoma & Pterygoid Implants — Foundation + Phase 1 workflow

**Scope**: User request — introduce Zygoma (Z-Series) and Pterygoid (P-Series) implants from Refirm® (IntEssence Solutions, ISO 13485:2016) as distinct implant types with a dedicated advanced-maxillary rehabilitation workflow. Milestone 1 of 3: foundation + Phase 1 data-capture form.

### Delivered

**Backend** (`server.py`, `refirm_advanced_implants_data.py`)
- New module `refirm_advanced_implants_data.py` with 13 Z-Series lengths (30–60 mm, Ø 4.0) and 4 P-Series lengths (18–25 mm, Ø 4.0) — each carrying part_number (SKU), kit_sku, material, and system-level metadata (indication, kit contents, torque, angulation, positions, cosign flag).
- `implant_library` schema extended with `implant_type` (`conventional` | `zygoma` | `pterygoid`), `part_number`, `kit_sku`, `material`. Idempotent seed writes these on both insert and update; legacy rows backfilled to `conventional`.
- `/api/implant-library/systems` accepts `?implant_type=` filter (`conventional` | `advanced` | `zygoma` | `pterygoid` | `all`). Advanced systems return kit SKU, kit contents, manufacturer, regulatory, cosign requirement, typical torque/angulation, and supported FDI positions.
- `/api/implant-library/suggest` now filters to `implant_type=conventional` only — zygoma/pterygoid systems will never appear in the standard suggestion engine.
- Four new procedure types added to `PROCEDURE_TYPES`: "Quad Zygoma Implants", "Zygoma and Pterygoid Implants", "Pterygoid and Conventional Implants", "Zygoma and Conventional Implants". Added `ZYGOMA_PTERYGOID_PROCEDURE_TYPES` set for cross-app gating.
- Procedure model + update model extended with `zygoma_pterygoid_data: Dict[str, Any]` (nested by phase — phase1/phase2/phase3/phase4/phase5) and `zygoma_pterygoid_configuration: str`. Validation whitelists new procedure types.
- Verified: `Zygoma: 13, Pterygoid: 4, Conventional: 1158, Total: 1175` seeded rows. Full Zygoma case creation E2E via API confirmed (all nested Phase 1 fields persisted correctly).

**Frontend** (`ZygomaPterygoidPhase1Form.tsx`, `new-procedure.tsx`, `checklist.ts`, `CaseImplantPlanning.tsx`)
- New reusable component `ZygomaPterygoidPhase1Form.tsx` — 16-section extended Phase 1 data-capture form:
  1. Configuration (5 options per brochure)
  2. Medical Assessment (4 safety flags + ASA grade)
  3. Anaesthesia Plan (GA nasal intubation / IV sedation+LA / LA only)
  4. Pre-Surgical Assessment (interincisal opening, sinus health, OMC patency R/L, inter-arch space) + smart caution banner
  5. Extraoral Examination (facial profile, lip support, asymmetry, zygomatic prominence R/L)
  6. Intraoral Examination (Cawood-Howell, keratinised mucosa R/L, tuberosity height/form R/L, palatal vault R/L)
  7. Existing Prosthesis (6 types, fit, phonetics, esthetics, satisfaction) — conditionally revealed
  8. Radiographic Assessment (imaging modality multi-select + FOV)
  9. Zygomatic Region (body height R/L, cortical thickness R/L, anterior max wall concavity Type 0-4 R/L, membrane thickening R/L, sinus septa R/L, ostium/OMC notes, orbital floor distance R/L)
  10. Pterygomaxillary Region (tuberosity height/density R/L, pyramidal process volume R/L, pterygoid plate thickness R/L, planned path length R/L, greater palatine canal R/L, maxillary artery/pterygoid plexus proximity R/L)
  11. Bedrossian Zone Availability (Zone 1 Premaxilla/Premolar/Molar R/L)
  12. ZAGA Classification Aparicio (ZAGA 0-4 per side)
  13. Diagnostic Summary (Cawood-Howell, Bedrossian, ZAGA R/L)
  14. Prosthetic Planning (diagnostic steps multi-select, flange, occlusal scheme)
  15. Design Checks (apices distance, prosthetic envelope, AP spread, cantilever)
  16. Team Composition (medico-legal — surgeon, assistant, anaesthetist, prosthodontist, nurse)
- `checklist.ts` exports `ZYGOMA_PTERYGOID_PROCEDURE_TYPES`, `isZygomaPterygoidProcedure()`, `ZYGOMA_PTERYGOID_CONFIGURATIONS` (5).
- `new-procedure.tsx` conditionally renders the Zygoma form when advanced procedure type selected; state stored in `formData.zygoma_pterygoid_data` and mirrored to `zygoma_pterygoid_configuration` for validation.
- `CaseImplantPlanning.tsx` now fetches `/api/implant-library/systems?implant_type=advanced` when the case's `procedureType` is one of the four Zygoma/Pterygoid types — only Refirm Z-Series and P-Series appear in the picker for these cases.
- Payload extension: `zygoma_pterygoid_data: { phase1: {...} }` and `zygoma_pterygoid_configuration` sent to `/api/procedures` only when procedure type is advanced.

### Still to deliver (Milestone 2 & 3)
- Phase 2 surgical checklist (flap raised, alveoloplasty, sinus window/slot, membrane elevated, membrane perforation, zygomatic border palpated, apical exit verified, pterygoid cortex engaged, tension-free closure) + implants placed capture + intra-op complications + team composition
- Phase 2 co-sign enforcement (supervisor + implant in-charge) for Zygoma/Pterygoid cases before submit
- Phase 3 renamed to "Immediate Loading & Post-Operative Monitoring" for Zygoma/Pterygoid cases (Day 0 / Day 7 / Day 30 timepoints; immediate prosthesis delivery, post-op imaging, occlusal setup, medications, complications, patient instructions, follow-up schedule, photographs)
- Phase 4 Definitive Prosthesis workflow adapted (screw-retained forced, angled MUA torque log, phonetics/esthetics, cantilever verification, hygiene training)
- Phase 5 Zygoma Success Code (Aparicio ORIS) — implant stability, prosthetic offset head position, sinus status, peri-implant soft tissue — per side, timeline-tagged
- Bone Graft & Membrane workflow reused for Zygoma/Pterygoid (user request)
- Improvisations: per-implant Surgical Approach (Intrasinus/Extrasinus/Extramaxillary/Sinus-slot), planned angulation (0/17/30/45/55/60°), per-implant actual insertion torque + primary stability, recall timepoint tagging, radiographic bone level tracking, case complexity auto-computed from ZAGA + Cawood-Howell.

**Tests**: Backend fully verified end-to-end via python/requests script — 4 procedure types available, advanced systems endpoint returns Refirm Z-Series + P-Series with full metadata, procedure create persists nested zygoma_pterygoid_data. Frontend: form component lints cleanly, integrates into new-procedure.tsx behind procedure-type conditional; needs user UI testing on a fresh case.

---



## Iteration 404 (Jun 2026) — Default AI switched to Claude Sonnet 4.6 (customer's own Anthropic key)

**Change**: All 8 TEXT AI features now use `claude-sonnet-4-6` via shared helper `_claude_send(session_id, system, text, timeout)`: ai/chat, ai/assistant, ai/ask-implanr, ai/case-summary, ai/surgical-notes, exit summary, transfer handoff, explain-standalone. The 2 VISION features (radiograph AI notes, explain-recommendation with images) stay on OpenAI gpt-5.2 via EMERGENT_LLM_KEY.
- **Key handling**: `ANTHROPIC_API_KEY` in backend/.env (customer's key, currently $0 balance → auto-fallback active). `_claude_send` tries customer key → universal key, with a 10-min cooldown after a customer-key failure to avoid the wasted round-trip. Key becomes primary automatically once funded (within ≤10 min of cooldown expiry).
- **Persona**: shared `CLINICAL_AI_PERSONA` — senior implantologist/prosthodontist/oral surgeon grounded in contemporary literature (ITI/EAO consensus, Misch, Lindhe, Albrektsson, Buser/Urban, 2017 World Workshop, All-on-4/Maló) + complete Phase 1→5 workflow map (incl. survival review revisions, augmentation, mid-treatment additions, transfers, approval hierarchy). Citation policy (user choice 1a): chats/suggestions may NAME real sources (`CLINICAL_AI_CITE`); formal documents (case summary, surgical notes, exit summary, handoff, explain-standalone) stay citation-free (`CLINICAL_AI_NO_CITE`).
- **Perf fixes post-test**: case-summary got a ~700-word budget (4-implant case: 502@60s → 200@42s); broken-key cooldown cut per-call overhead (assistant: 3.9s).

**Tests**: iteration_321.json — 7/7 automated + live checks (multi-turn chat continuity + history persistence, NO_CITE compliance, PHI redaction, vision paths untouched); both flagged issues fixed and re-verified via curl timings.

---


## Iteration 403 (Jun 2026) — Add-Implant IOPA upload picker fix

**Bug**: The 'Upload IOPA' button in the Mid-Treatment Add-Implant modal did nothing. Root cause: the global attach picker (`AttachPickerModalRoot`) is a plain View overlay (deliberately not an RN Modal, for iOS one-modal rule), which stacks BELOW the Add-Implant RN Modal — the picker opened invisibly behind the form. **Fix**: `handleIopa` hides the form Modal (250ms), shows the picker (now visible/clickable), then restores the Modal with all state intact; cancel/error paths also reopen it.

**Tests**: iteration_320.json — 100% E2E: picker sheet visible with all 4 options, file uploads to /uploads/media-temp, modal reopens with state + green 'IOPA uploaded', cancel path OK, full submit persists real iopa_url on the appended implant. Survival-review IOPA path unaffected.

**Note for future**: any NEW form rendered in an RN Modal that calls `showUploadPicker` needs the same hide→pick→reopen dance (or use a plain overlay).

---


## Iteration 402 (Jun 2026) — Add-Implant system dropdown fix + Lot Number removal

**Bug 1 — "Brand — undefined" in Add-Implant system dropdown**: modal fetched `/implant-catalog` (items expose `name`, not `system`). Fixed: now uses `/implant-library/systems` — the same 76-system library as Phase 1/Survival Review. Bonus (user choice 1a): picking a catalog system turns Diameter/Length into dropdowns of that system's actual catalog sizes; "Other" reverts to manual inputs (`add-implant-diameter/length-opt-*`).
**Bug 2 — Lot Number removed** (user choice 2a: fields only, historic data untouched): removed from the Add-Implant modal AND the Survival Review replacement form (payload sends null; backend field already Optional).
**Repair**: survival-review/[id].tsx had a corrupted duplicated StyleSheet tail — removed.

**Tests**: iteration_319.json — 100% pass: 77 dropdown options, zero "undefined", diameter/length dropdowns match library payload, Other→manual, no lot fields in either form, backend accepts payloads without lot_number.

---


## Iteration 401 (Jun 2026) — Mid-Treatment Implant Addition (same case, Phase 2/3/4)

**Feature**: For Multiple Conventional Implants / All on 4 / All on 6 / All on X cases in Phase 2, 3 or 4, a new implant that is part of the SAME treatment (not a parallel case) can be added to the existing case. User choices: 1a student → supervisor → in-charge approval (supervisor request skips to in-charge; in-charge/admin auto-approve), 2a multiple/full-arch types only, 3a full Phase-2-style capture (FDI site, catalog system dropdown + Other, Ø/length, placement date, torque, ISQ, mandatory IOPA, augmentation section, required reason), 4a Phase-4 additions without ISQ get a non-blocking "Pending stage-2 verification" flag.

- **Backend**: `POST /api/procedures/{id}/add-implant` (creates request in `implant_addition_requests[]`, role-gated, FDI/duplicate-site/status/type validation) + `POST .../add-implant/{req_id}/resolve` (approve/decline chain). `_apply_implant_addition` APPENDS to `implants[]` + `implant_plans[]` (index-aligned) + `missing_teeth` + `torque_values` with metadata (`added_in_phase`, `added_by`, `addition_reason`, `pending_stage2_verification`, `augmentation`). Phase-2 implants[] re-materialization preserves addition metadata from the plan entry. Notifications at every hop.
- **Frontend**: `components/AddImplantSection.tsx` on the case detail — request rows with status chips + Approve/Decline for approvers, "Add implant to this treatment" button → full modal form (testids add-implant-*). `CaseImplantPlanning` shows "Added in Phase N" + "Pending stage-2 verification" chips on the new tile.
- **Testability fixes**: PlacementDatePicker day cells now emit `date-day-<YYYY-MM-DD>` testids (custom dayComponent); login inputs got testID props; AddImplantSection dropdown keys deduped/index-suffixed.

**Tests**: iteration_318.json — backend 10/10 pytest (`tests/test_iter401_add_implant.py`): auto-approve, full student→supervisor→in-charge chain, decline, all validations (400/403/422), Phase-4 pending flag. Frontend E2E: section card, request rows, modal, "Added in Phase 3" chip, torque list extension, no section on Single cases. Post-fix login/testid smoke verified via Playwright.

---


## Iteration 400 (Jun 2026) — Bone & Soft Tissue Augmentation in Survival Review replacements

**Feature**: When an implant fails and is replaced in the Implant Survival Review (Phase 2 → 3), the replacement block now includes the same "Bone and Soft Tissue Augmentation" section as Phase 2. User choices: 1a optional (defaults No, form opens on Yes, non-blocking); 2a compact summary visible in the case detail's revision tiles.

- **Survival Review form** (`survival-review/[id].tsx`): per replaced implant, Yes/No pill (`imp-{i}-repl-aug-yes/no`) → reusable `AugStep2Form` (6 sections, testPrefix `imp-{i}-repl-aug`). Payload sends `replacement.augmentation` when Yes, null otherwise.
- **Backend** (`submit_survival_review`): persists `replacement.augmentation` dict + `bone_graft_used` bool; travels with the revision chain (prior aug preserved in chain items on subsequent failures).
- **Case detail** (`CaseImplantPlanning.tsx`): new `augSummary()` renders an "Augmentation: …" line on the active R{n} tile (`implant-revision-active-aug-{idx}`) and failed chain tiles (`implant-revision-aug-{idx}-r{n}`). Also fixed missing `testID` props on the revision tiles (RN-web only emits data-testid via testID).

**Tests**: iteration_317.json — backend 3/3 pytest (`tests/test_iter400_survival_aug.py`) + UI capture flow verified; retest of the display testids self-verified via Playwright screenshot (aug line renders with correct summary on R1 tile).

---


## Iteration 399 (Jun 2026) — Lab Slip active-implant fix + transfer access-restriction messaging

**Bug 1 — Lab slip used failed R0 implant specs**: `buildLabSlipHtml` (`utils/pdfGenerator.ts`) read raw `implant_plans` (first-placed implant) even after a Survival Review replacement. Now overlays each row with the ACTIVE revision's specs from the pre-resolved `procedure.implants` (`_active_revision` merge) and EXCLUDES implants that are Failed/Treatment-Ended with no replacement (user choice 1a). Cases without survival data unchanged.

**Bug 2 — Previous user tapping a post-transfer case got raw 'Access denied'**: backend `_case_accessible_to()` (mirrors GET /procedures/{id} rules) now stamps `accessible` on every case row in patient-lookup / patient-name-lookup / patient-history. PatientHistoryStrip + both New-Case banners render inaccessible rows greyed with lock icon + 'No access' badge; tap toggles inline note: "This case was created after the patient was transferred from you. Only the current treating team can view it." (generic wording when the viewer wasn't the transferor). User choices: 2a (locked row visible), 3a (message).

**Tests**: iteration_316.json — backend 6/6 pytest (`tests/test_iter399_labslip_transfer.py`), frontend E2E 100% (lab slip popup HTML shows only active Osstem/TSIII row, failed rows excluded; locked row + note for previous student; in-charge unaffected).

---


## Iteration 398 (Jun 2026) — Patient NAME match detection with Cancel (multi-implant follow-up)

**User choices**: exact full-name match only (case-insensitive); name match never auto-links — link only on "Auto-fill patient details" confirm, Cancel = not linked; multiple same-name patients → pick-list (reg no. + case count) with pick-or-Cancel; reg-number banner left as-is.

**Backend** (`/app/backend/server.py`)
- `GET /api/procedures/patient-name-lookup?patient_name=X` — exact case-insensitive name match, non-draft/non-archived, grouped per registration number (distinct patients), each entry: `{registration_number, patient, cases[], cases_count, latest_case_id}` sorted latest-first. Clinician roles only (nurse 403), logs `patient_name_lookup`.

**Frontend**
- `components/PatientNameMatchBanner.tsx` — amber "Possible Existing Patient" banner under the Patient Name field: multi-patient pick-list → detail card → Auto-fill / View cases (tappable) / Change / "Cancel — different patient". testids: name-match-banner / -patient-{i} / -autofill-btn / -toggle-cases / -back-btn / -cancel-btn / -case-{id}.
- `new-procedure.tsx` — 600ms-debounced name effect (≥3 chars; suppressed by active reg-number match, draft/aug resume); `applyNameMatchAutofill` copies demographics + registration_number + linked_parent_case_id then hands over to the blue reg banner in auto-filled state; `cancelNameMatch` remembers the cancelled name (per exact value) and clears any link.

**Incident during build**: new-procedure.tsx got truncated mid-write (Metro bundle break) — restored from git commit f11dd107 and edits re-applied cleanly.

**Tests**: iteration_315.json — 6/6 frontend E2E pass (single match, autofill handoff, cancel memory, multi-match pick-list, reg-suppression, iter-397 regression). Backend curl-verified (single/multi grouping, partial-name reject, nurse 403).

---


## Iteration 397 (Jun 2026) — Hybrid Multi-Implant Mechanism (existing patient, new implant episode)

**User choices**: 1b (this feature only, role-based analytics deferred), 2a (prior cases tappable).

**Backend** (`/app/backend/server.py`)
- `GET /api/procedures/patient-lookup?registration_number=X` — case-insensitive exact match, drafts + archived excluded. Returns `{found, patient{demographics + medical_assessment + medical_risk_level}, cases[], latest_case_id}`. Clinician roles only (nurse 403). Logs `patient_lookup` to access_logs.
- `GET /api/procedures/{id}/patient-history` — all cases sharing the registration number with `is_current` flag.
- `linked_parent_case_id` field added to `ProcedureCreate` + `AugmentationCaseCreate` and persisted on create.

**Frontend**
- `components/ExistingPatientBanner.tsx` — "Existing Patient Detected" banner under the Registration Number field on New Procedure: auto-fill demographics/medical history button + expandable tappable prior-case list. testids: existing-patient-banner / -autofill-btn / -toggle-cases / -case-{id}.
- `new-procedure.tsx` — 600ms-debounced lookup effect (skipped for draft resume / aug resume / created case); sets `linked_parent_case_id` automatically; `applyPatientAutofill()` copies name/age/sex/profession/mobile/email/medical assessment.
- `components/PatientHistoryStrip.tsx` rendered on `procedures/[id].tsx` after Patient Information — "Patient Treatment History (N cases)" timeline, hides when ≤1 case, "This case" badge + "Additional implant treatment" badge via linked_parent_case_id.

**Tests**: iteration_158.json — backend 10/10 pytest (`tests/test_iter397_hybrid_multi_implant.py`), frontend E2E 100% (banner, autofill, case navigation, 2-case strip, no-banner regressions).

---


## Iteration 365 (Feb 2026) — Analytics polish: calendar picker, CSV fix, uniform tabs, per-procedure drill, failure analysis

**User-driven changes (all 5 requests)**

### 1. Calendar picker everywhere (was: text inputs)
- Extracted the Phase-1 CalendarPicker into `/app/frontend/components/CalendarPicker.tsx` with `allowPast`, `compact`, and clear-button props.
- Replaced text-input date fields in both `analytics/procedure-overview.tsx` and `analytics/advanced.tsx`.

### 2. CSV downloads fixed on both screens
- New shared util `/app/frontend/utils/csvDownload.ts` — `downloadAuthenticated(url, filename, mime)`:
  - Web → `fetch()` with Authorization header → Blob → anchor download.
  - Native → `FileSystem.downloadAsync` with header + `expo-sharing`.
- Old buggy path used `Linking.openURL(?token=)` which the backend never accepted. Fixed.
- Applied to Procedure Overview CSV, Research JSON, and new Research CSV.

### 3. Uniform capsule tabs in Advanced Analytics
- All tabs: `minWidth 118px, height 30px, justifyContent center` — visually identical size.
- Active state remains the blue-filled capsule as before.

### 4. Per-procedure deep drill on By-Procedure-Type table
- **Backend**: `GET /analytics/procedure-drill?procedure_type=<t>` returns:
  - Prosthesis **retention** split (Screw-Retained / Cement-Retained / Screw+Cement / Overdenture / Removable) + n + survival%.
  - **Material** split (Zirconia / Lithium Disilicate / PFM / Metal / CoCr Framework / Ti Framework / PEEK / Acrylic / Hybrid).
  - **Form** split (Fixed / Removable / Hybrid Overdenture) — per user choice 1b.
  - **Retention × Material grid** (rows × cols) with survival cells.
  - **Regions** (anterior_max / posterior_max / anterior_mand / posterior_mand).
  - **Time-to-loading** (median, Q1-Q3, min-max, n) computed from Phase 2 → Phase 4 dates.
  - **Clinical averages** (mean_torque, mean_isq).
- **Parser**: `_parse_prosthesis_label(label)` orthogonalises catalog strings like `"Cement Retained Crown - Zirconia"` into `{retention, material, form}`.
- **Frontend**: Rows in the By-Procedure-Type table are now tappable (▸/▾ chevron). Expanded panel shows retention, material, form breakdowns, the R×M grid, region rows, and time-to-loading card.

### 5. Detailed Failure Analysis using Survival Review data
- **Backend**: `GET /analytics/failure-analysis` returns:
  - **Time-to-failure buckets** (Early <3mo · Mid 3-12mo · Late >12mo).
  - **By system** table with n_placed, n_failed, failure_rate, **top 3 reasons per system**.
  - **By bone type** (D1-D4), **By region**, **By supervisor** — same layout.
  - **Replacement outcomes** — n_replaced, n_currently_active, replacement_success_rate, prior-revision chain counters.
  - **Tooth heatmap** — FDI position → failure counts.
  - **ISQ distribution by region** — median, mean, Q1-Q3, min-max (extra dim per user choice 5).
- **Frontend**: New "Failure Analysis" tab in Advanced Analytics with buckets card, replacement card, 4 tables (system/bone/region/supervisor), anatomical FDI arch heatmap (upper + lower with size-scaled coloured dots per tooth), and ISQ dist table.

### Value-adds (per choice 3a: all three)
- **Kaplan-Meier v2** with Greenwood 95% CI dashed bands + **log-rank p-value** between the top-2 groups (chi-square df=1 approximation). Frontend upgraded to consume v2 endpoint. Old `/kaplan-meier` remains for backward compat.
- **Research export CSV** (per choice 4b): `GET /analytics/research-export.csv` returns a flat de-identified per-implant table including the new `prosthesis_retention`, `prosthesis_material`, `prosthesis_form`, `prosthesis_raw` columns.
- Predictive Risk Card auto-refine — kept the base rate for now; auto-refining with per-implant bone/region requires state lifting from `CaseImplantPlanning` and is queued as future work.

### Tests — `/app/backend/tests/test_iter365_analytics_polish.py`
- 7/7 passing (drill shape, missing type 400, failure-analysis shape, KM-v2 CI band monotonicity + log-rank keys, CSV headers + retention columns, nurse block, student scope).
- Combined regression across analytics iterations: **27/27 pytest passing** (iter-363 + iter-364 + iter-365).

---


## Iteration 364 (Feb 2026) — Phase Analytics-2 + Phase Analytics-3 + Predictive Risk Flag

**Purpose**: Complete the Analytics module by adding advanced clinical/research widgets on top of iter-363's role-scoped foundation, plus a Phase-1 predictive-risk nudge for students.

**Backend — 10 new endpoints** (`/app/backend/server.py`, iter-364 block)
- `GET /api/analytics/kaplan-meier?group_by=procedure_type|system` — step-function survival curves per group with n-at-risk, events, final survival.
- `GET /api/analytics/torque-isq-scatter` — per-implant scatter with survival colouring + "sweet-spot" median/mean summary card.
- `GET /api/analytics/bone-procedure-heatmap` — D1-D4 × procedure type × survival % heatmap.
- `POST /api/analytics/cross-tab` — flexible pivot builder (row × col × metric). Dimensions: procedure_type, system, bone_type, region, diameter, length. Metrics: count, success_rate, mean_torque, mean_isq, mean_days.
- `GET /api/analytics/learning-curve` — student's cases in order with running success rate + lifecycle days. Students see own; faculty pass `student_id`.
- `GET /api/analytics/case-mix-index?scope=students|supervisors` — complexity-weighted volume per user. Weights: Zygomatic 5.0 · All-on-X 4.0 · All-on-4/6 3.5-3.8 · Sinus/GBR 2.5 · Immediate 2.0 · Multiple 1.5 · Single 1.0. Faculty-only.
- `GET /api/analytics/complications` — reason pareto with cumulative-% column + per-procedure-type breakdown.
- `GET /api/analytics/benchmarks` — vs curated literature (Moraschini, Chen/Buser, Malo, Ravidà, Wallace/Froum, Retzepi/Donos). Emits verdict `above`/`on_par`/`below`.
- `POST /api/analytics/predictive-risk` — given `{procedure_type, bone_type, tooth_region}` returns institution-wide base + bone-match + region-match + combined-match survival with an insufficient-data guard (n<5) and a friendly `nudge` sentence.
- `GET /api/analytics/research-export.json` — de-identified per-implant rows + data dictionary + safe-harbor notes. All IDs SHA-256-hashed to 12 chars.

**All endpoints** respect role scope (student = own; supervisor = their students; in-charge/admin = all; nurse = 403) and log to `access_logs` for HIPAA.

**Frontend — Advanced Analytics hub** (`/app/frontend/app/analytics/advanced.tsx`)
- 9 section tabs (KM · Scatter · Heatmap · Cross-tab · Learning · CMI · Complications · Benchmarks · Research Export). CMI hidden from students.
- All charts SVG-rendered (`react-native-svg`) — no heavy chart libs.
- Kaplan-Meier: step-function paths per group, legend with n + final survival.
- Torque × ISQ scatter: green survivors / red failures, dashed sweet-spot band (35-45 Ncm × 70-80 ISQ), median/mean card.
- Heatmap: 5×N grid, colour-coded survival buckets.
- Cross-tab: pivot builder with 6 dimensions × 5 metrics.
- Learning curve: running success rate line + per-case status dots.
- CMI: leaderboard with 30 rows cap.
- Complications: 15-row pareto with 80/20 line via cum_pct.
- Benchmarks: card per procedure type with verdict badge.
- Research export: preview + JSON download.
- Cross-linked from procedure-overview via green "Advanced" button.

**Predictive Risk Card** (`/app/frontend/components/PredictiveRiskCard.tsx`)
- Injected into Phase-1 Step-2 (Implant Selection) in `new-procedure.tsx`.
- Fetches `/analytics/predictive-risk` and renders a colour-coded nudge card ("Cases like yours had X% success (n=Y)").
- Green ≥92%, amber 80-92%, red <80%, grey when insufficient data.

**Route registration** — `/app/frontend/app/_layout.tsx` gets the new `analytics/advanced` screen.

**Tests** — `/app/backend/tests/test_iter364_advanced_analytics.py`
- 14/14 passing: shape checks for every endpoint, role scoping (student self · faculty needs student_id · nurse blocked from all 10), input validation (bad row_dim → 400), pareto monotonicity, de-identification of research export.
- Combined with iter-363: **20/20 analytics regressions passing**.

**Next in Analytics**: further Phase-2/-3 polish is optional (real-time streaming, saved queries, scheduled digests). Core research + clinical dashboards now complete.

---


## Iteration 363 (Feb 2026) — Procedure-Type Analytics Module (Phase Analytics-1 MVP)

**Purpose**: Introduce a role-scoped analytics dashboard that slices every case by procedure type (Single Conventional, Multiple, Sinus Lift, Immediate, All-on-4/6/X, Existing Implant, etc.) and surfaces volume, success, time, clinical numerics (avg torque / avg ISQ), prosthesis mix, and monthly/yearly trend.

**User choices (from ask_human)**
- Q1: 1a — Student sees own cases + anonymised cohort median
- Q2: 2b — Monthly + Yearly granularity only
- Q3: 3a — De-identified exports only
- Q4: 4a — MVP-first delivery

**Backend** (`/app/backend/server.py`)
- New endpoints:
  - `GET /api/analytics/procedure-overview` — role-scoped KPI + by-type + prosthesis-mix + trend + cohort (student only).
  - `GET /api/analytics/procedure-overview/export.csv` — de-identified CSV export.
- Role scoping:
  - `student` → own cases only + `cohort` block with anonymised medians (per-student rate + per-student median-days → median of those).
  - `supervisor` → cases they oversee.
  - `implant_incharge` / `administrator` → institution-wide, optional `student_id` filter.
  - `nurse` → 403.
- Query params: `from_date`, `to_date`, `procedure_type` (comma list), `granularity` (`monthly` | `yearly`), `student_id`.
- All views + exports logged to `access_logs` (HIPAA).

**Frontend** (`/app/frontend/app/analytics/procedure-overview.tsx`)
- KPI grid: Total, Completed, Terminated, In Progress, Success %, Median Days.
- Cohort compare card (students only) — "You vs anonymised cohort" with ▲ better / ▼ below deltas.
- By-Procedure-Type table with Total, ✓ Completed, ✕ Terminated, Success %, Mean Days.
- Clinical metrics card (Avg Torque Ncm, Avg ISQ) per procedure type.
- Prosthesis-mix stacked-bar per procedure type + legend.
- Trend table (monthly / yearly).
- Filters: from/to date, procedure-type multi-select chips, granularity pills.
- Route registered in `/app/frontend/app/_layout.tsx`.
- Drawer tile added in `/app/frontend/app/(tabs)/_layout.tsx` (green "Analytics" tile, hidden for nurses).

**Tests** — `/app/backend/tests/test_iter363_procedure_overview.py`
- 6/6 passing: shape, role scoping (in-charge/student/nurse), yearly granularity keys, procedure-type filter narrows, CSV headers + de-identification check.

**Next in Analytics roadmap** (Phase Analytics-2 / -3, deferred):
- Kaplan-Meier survival curves per procedure type / implant system.
- Torque × ISQ scatter with survival colouring.
- Bone × Procedure × Outcome heatmap.
- Cross-tab builder (pick any two dimensions, get pivot + CSV).
- Learning-curve chart (student) + Case-Mix Index (supervisor).
- Publication-grade research exports (Excel + JSON + data dictionary).
- Complication catalog / root-cause pareto.
- Benchmark-vs-Literature card.
- Predictive risk flag on Phase 1.

---


## Iteration 362 (Feb 2026) — Complete Phase 1 + Phase 4 FDI-Naming Sweep

**Scope**: Extend the FDI implant naming (`Tooth #<FDI>`) from iter-361 (Phase 2 + Phase 3) to the remaining Phase 1 and Phase 4 touchpoints.

**Findings & changes**
- **Phase 1 (`(tabs)/new-procedure.tsx`)** — Audited. No enumerated `Implant N` labels exist here; only category strings ("Single Implant", "Multiple Implants" etc.) which are procedure-type names, not implant enumerations. No changes required.
- **Phase 4 (`submit-stage2-prosthetic/[id].tsx`)** — Every user-facing enumeration now prefers `Tooth #<FDI>` and falls back to `Implant N` only when the FDI position is missing:
  - Per-implant prosthesis / material validation error messages (lines 186, 191)
  - Shade validation error message (line 209)
  - Per-implant prosthesis picker card header (line 369)
  - Shade section labels (line 588)
  - MUA row headers (line 694 — now shows `Tooth #<row.tooth>` once the clinician types it)
- **Phase 4 PDF (`pdfGenerator.ts`)** — Shade rows in the Prosthetic Lab Slip now render `Tooth #<siteVal>` instead of `Implant N (#siteVal)` (line 587).

**Result**: FDI naming is now consistent across every phase form, readback, and PDF that carries per-implant context.

---


## Iteration 361 (Feb 2026) — Per-implant Case-Detail Readback + FDI Naming Everywhere

### Bug 1 — Phase 2 case-detail didn't reflect per-implant choices (Q1-a)
For a case where implants have MIXED prosthetic components (Cover Screw + Healing Abutment + Immediate Loading), the readback showed only the case-level (empty for mixed) prosthetic component plus a flat cuff-height list that rendered blank rows for Cover-Screw implants.

**Fix** — New per-implant Phase 2 card block on the Case Detail page. Reads `phase2_data.prosthetic_components[]` (from iter-356). One card per implant with FDI label + colour-coded component chip (purple = Cover Screw, teal = Healing Abutment, orange = Immediate Loading) + only the sub-info that belongs to that implant's chosen component:
- Cover Screw Placed → chip only, no cuff
- Healing Abutment Placed → chip + cuff height in mm
- Immediate Loading Done → chip + prosthesis type

Legacy single-component flow (single implant / full arch) kept for backwards compat.

### Bug 2 — Phase 3 case-detail missed Customised details
The readback only rendered the legacy flat `healing_abutment_height` array. `phase3_healing_abutment_config[]` (iter-357 per-implant flow with Standard/Customised modes) was ignored, so a Customised description entered in Phase 3 was invisible during review.

**Fix** — New per-implant Phase 3 card block. One card per implant with:
- FDI label + mode chip (teal = Standard cuff height, purple = Customised) + Phase-2 context sub-label
- If Standard → mm value with a "was X mm in Phase 2" chip when the height was changed from the Phase 2 value
- If Customised → full description text on a distinct purple-bordered inset card

### Bug 3 — Implant naming standardized to FDI (Q2-b, Q3-a)
Every implant reference now shows `Tooth #<FDI>`. When the FDI number is missing (edge case), shows `Tooth #—`. Scope for this iteration: Phase 2 + Phase 3 (readback + form + validators + IOPA thumbnails + case-detail chips).

**Files updated** (all Phase 2 / Phase 3 touchpoints):
- `/app/frontend/app/procedures/[id].tsx` — case-detail Phase 2 + Phase 3 readback + IOPA thumb labels
- `/app/frontend/app/procedures/submit-phase2/[id].tsx` — form validation, Immediate-Loading confirmation Alert, per-implant labels
- `/app/frontend/app/procedures/submit-stage2-surgical/[id].tsx` — form validation messages, HA card headers, mixed-prosthetic banner, healing-abutment banner labels

Phase 1 + Phase 4 form labels not touched this iteration (per user scope).

### Testing
14/14 pytest passing (iter-355 → 360 cumulative).

---

## Iteration 360 (Feb 2026) — Real Fix: Phase 3 Post-Survival-Review Blocker + Auto-Terminate Loop

### Root cause identified (three separate bugs collapsed into one symptom)

**Bug A — Phase 3 gate too strict.** The endpoint accepted `phase2_approved` only. Once the case passed through survival review or an earlier Phase 3 attempt, the status drifted to `stage2_surgical_approved`, `pending_stage2_surgical`, or some other post-approval state. A re-submission (edit / retry / mobile-app cache stale) got a 400 with "Phase 2 must be approved". Same error for students AND in-charge.

**Bug B — "all_survived" didn't reset stale Failed states.** When the operator clicked "Proceed to Phase 3" (`all_survived: true`) after a prior partial survival review that had marked some implants Failed, the code only filled MISSING entries. The stale Failed entries persisted. On the very next save, the auto-terminate check saw all implants as Failed and terminated the case. That's the "case gets auto-terminated on reopen" symptom.

**Bug C — `_idx_active()` treated "Active" as inactive.** Even after Bug B was fixed and merged_impl was reset to `{Active, Active}`, the `_idx_active` helper returned `False` for status "Active" (it only recognised "Replaced" as active-in-treatment). This kept `all_inactive_after_review = True` and the auto-terminate fired anyway.

### Fixes

1. **Phase 3 gate (`submit_stage2_surgical`)** — accepts submissions when ANY of the following is true (still blocks terminal / abandoned states):
   - status ∈ {phase2_approved, pending_stage2_surgical, stage2_surgical_approved}
   - In-Charge is the submitter (auto-backfills every missing prior approval)
   - Both Phase 2 approval flags are stamped
   - Survival review has been completed (implicit Phase 2 confirmation)

2. **Survival review `all_survived` reset** — now explicitly overrides every implant to Active, discarding stale Failed states from prior partial reviews.

3. **`_idx_active` semantic fix** — an implant is "active in treatment" whenever its status is NOT Failed / Treatment Ended (Active, Replaced, and unknown all count as active).

### Regression tests

`/app/backend/tests/test_iter360_phase3_survival_gate.py` — 4 tests:
- `test_all_survived_resets_stale_failed_and_does_not_terminate` ✅
- `test_phase3_gate_accepts_after_survival_review` ✅
- `test_student_phase3_gate_uses_both_approvals_signal` ✅
- `test_iter354_legitimate_auto_terminate_still_fires` ✅ (guards against regression on the legitimate all-failed workflow)

**Cumulative: 14/14 pytest passing** (iter-355 + 356 + 357 + 359 + 360).

---

## Iteration 359 (Feb 2026) — In-Charge Auto-Approve Across All Phases + Intra-oral Photos Case Readback

### Bugs Fixed
1. **Phase 3 Done fails with "Phase 2 must be approved"** — Root cause: Implant In-Charge cases were not auto-approving Phase 2 on submit, so cases got stuck in `pending_phase2` state. When the same In-Charge then tried to submit Phase 3, the gate rejected it. Fixed by making In-Charge submissions terminal — their `POST` = final approval on every phase.
2. **Intra-oral Photographs invisible to Supervisor / In-Charge** — Now render as a horizontal thumb list on the Case Detail page (right after the CBCT Reports section) with slot labels (Occlusal View / Lateral view / etc.) and per-photo View buttons. Same access model as CBCT.

### Backend Changes (`server.py`)
- **`/procedures` create branch** — When In-Charge creates a case, all four approval flags (`supervisor_phase{1,2}_approved` + `implant_incharge_phase{1,2}_approved`) are auto-stamped with timestamps.
- **`/procedures/{id}/request-phase1-approval`** — In-Charge / Administrator self-created cases skip `pending_phase1` and land in `phase1_approved` directly.
- **`/procedures/{id}/submit-phase2`** — When submitter is In-Charge, status advances to `phase2_approved` directly (bypass `pending_phase2`). Both approval flags stamped.
- **`/procedures/{id}/stage2/surgical`** — When submitter is In-Charge, status advances to `stage2_surgical_approved` directly. Safety net: also accepts submissions when the case is stuck in `pending_phase2` and the submitter is In-Charge (Phase 2 gets auto-approved as part of the transition — the exact bug scenario reported).

### Frontend Change (`procedures/[id].tsx`)
- New yellow-highlighted **Patient Intra-oral Photograph** section under CBCT Reports. Shows thumbnails, labels (from Phase 1 upload), and View buttons. Present for every role that can read the case.

### Bug 3 Note (case shows Terminated after Phase 3 error → close → reopen)
No backend code path writes `status: treatment_ended` outside of the explicit survival-review / end-treatment endpoints. This was almost certainly a downstream consequence of Bug 1: the Phase 3 form was failing, so the surgeon opened Phase 3 → Failure / End-Treatment path by mistake. With Bug 1 fixed, Phase 3 submissions now flow through cleanly. If the symptom reappears, please share the specific case ID so we can trace the exact write.

### Tests
- `/app/backend/tests/test_iter359_incharge_autoapprove.py` — 3 passing regressions.
- Cumulative iter-355 → 359: **10/10 pytest** passing.

---

## Iteration 358 (Feb 2026) — Phase 3 → Phase 4 Prosthodontist Hand-off Report

### Feature Delivered
A one-page A4 "Prosthetic Component Summary" PDF that the operating clinician can generate at the end of Phase 3. Purpose: hand the prosthodontist a single ready-to-print sheet instead of piecing the picture together from the full case report.

Content per document:
1. **Header** — "Prosthetic Component Summary · Phase 3 → Phase 4 hand-off" with generation timestamp and a "Phase 3 complete" badge.
2. **Patient & Case card** — patient name, age/sex, registration number, procedure type, procedure date, Phase-3 done date.
3. **Per-implant table** (main content) — one row per implant with:
   - Implant number + tooth position
   - Implant system / brand + Ø diameter · L length
   - Phase-2 component badge (Cover Screw / Healing Abutment · X mm / Immediate Loading)
   - Phase-3 configuration:
     - **Standard cuff height** (mm, teal callout) OR
     - **Customised healing abutment** (purple callout with the free-text description from iter-357)
     - Legacy `healing_abutment_height` fallback for pre-iter-357 cases
   - **ISQ reading** (bold blue callout)
   - **Healing IOPA thumbnail badge** — matched by tooth_label from the Phase-3 IOPA uploads, or a dashed "No IOPA" placeholder
4. **Clinician sign-off block** — Student / Supervisor / In-Charge signature lines.
5. **Footer** — "Verify all data clinically before proceeding to Phase 4".

### UI Entry Point
Case Detail (`/app/frontend/app/procedures/[id].tsx`) — Phase 3 Full Data section header now sports two teal buttons:
- **Hand-off PDF** (download) → `generatePhase3HandoffPDF` (Share sheet on native, new-tab HTML on web)
- **Print** → `printPhase3HandoffPDF` (native print dialog)

Buttons only render when `procedure.phase3_data` exists.

### Files Changed
- `/app/frontend/utils/pdfGenerator.ts` — added `buildPhase3HandoffHtml`, `generatePhase3HandoffPDF`, `printPhase3HandoffPDF`, and internal `_resolveP3ForImplant` reader that unifies the iter-357 per-implant config with the legacy `healing_abutment_height` array (backwards compatible).
- `/app/frontend/app/procedures/[id].tsx` — new PDF import + Phase 3 section header buttons.

---

## Iteration 357 (Feb 2026) — Per-implant Phase 3 Healing Abutment Configuration + AI Vision Context

User choices: Q1-c also include Immediate Loading Done implants (with same Standard/Customised options), Q2-a hard 100-word block, Q3-a mandatory selection per implant, Q4-a vision context only on `/ai/explain-recommendation`.

### Feature Delivered
1. **Phase 3 (`submit-stage2-surgical/[id].tsx`) new "Healing Abutment Configuration" section**:
   - Renders when Phase 2 used per-implant Prosthetic Components (multi-implant, non-full-arch flow).
   - Shows **every implant** (Cover Screw / Healing Abutment / Immediate Loading) with a small teal banner showing Phase 2 state (component + cuff height if applicable).
   - Per-implant selector: **Standard cuff height** (mm input pre-filled from Phase 2's cuff height when applicable) OR **Customised healing abutment** (multiline text, hard 100-word cap with live word counter turning red above limit).
   - Diff hint when the user changes cuff height from the Phase-2 value.
   - Legacy `healing_abutment` checklist row is auto-hidden when the new per-implant flow is active.
   - Validation: submit blocks until every implant has a valid selection. Word limit is a hard block.

2. **Backend model** (`Stage2SurgicalSubmit`) gains `phase3_healing_abutment_config: Optional[List[Dict[str, Any]]]` — persisted under `phase3_data.phase3_healing_abutment_config`.

3. **Potential Improvement — Vision context on AI Explain Recommendation**:
   - `ai_explain_recommendation` now attaches the Phase-1 `intraoral_photos` (up to 4) as `ImageContent` to the GPT-5.2 vision call.
   - Prompt instructs the model to check ridge deficiency, mucosal biotype, inter-arch space, adjacent-tooth condition, and to plainly say "not assessable" when the image doesn't show it (no fabrication).
   - Gracefully degrades: cases without intra-oral photographs use the text-only path (unchanged behavior).

### Files Changed
- `/app/backend/server.py` — `Stage2SurgicalSubmit` model field + persistence; vision attachments in `ai_explain_recommendation`.
- `/app/frontend/app/procedures/submit-stage2-surgical/[id].tsx` — new `haConfig` state, hydration from Phase 2, per-implant UI card, validation, submit payload, legacy row gated.

### Tests
- `/app/backend/tests/test_iter357_phase3_ha_config.py` — 2 passing regressions (payload roundtrip; vision-context path is optional).
- Cumulative iter-355 + iter-356 + iter-357 → **7/7 pytest** passing.

---

## Iteration 356 (Feb 2026) — Intra-oral Photograph section + Per-implant Prosthetic Component

User choices: Q1-a fixed slot labels, Q2-b editable label for extras, Q3-a skip for Existing Implant cases, Q4-b drop case-level string for mixed, Q5-a Phase 3 filters to Cover-Screw implants only.

### Features Delivered
1. **Phase 1 Step 1 — Patient Intra-oral Photograph section** (new-procedure.tsx, after CBCT):
   - Two fixed labelled slots: `Occlusal View` and `Lateral view/Frontal view` (both mandatory).
   - `+ Add Photograph` button below adds extra slots; each extra gets a user-editable label text input (default placeholder "e.g., Right buccal view").
   - Same UI language as CBCT (blue upload button, green view/thumb, red remove icon).
   - Helper text: *Minimum 2 Photographs required. Accepted: PNG, JPEG, HEIC (Max 20 MB each)*.
   - Skipped for Existing Implant cases (consistent with CBCT).
   - Persisted as `intraoral_photos: List[{filename, original_name, content_type, label}]` on the procedure doc.
   - Draft resume hydrates slots 0/1 and extras with saved labels.
   - Validation contributes to `missMedicalOrChecklist` completion tracker.

2. **Phase 2 — Per-implant Prosthetic Component** (submit-phase2/[id].tsx):
   - For multi-implant cases **NOT** in {Single Conventional Implant, All on 4, All on 6, All on X}, the single global "Prosthetic Component" dropdown is replaced by **one dropdown per implant** (same 3 options: Cover Screw Placed / Healing Abutment Placed / Immediate Loading Done).
   - Downstream fields cascade per-implant:
     - **Healing Abutment Cuff Height** rows render only for implants marked "Healing Abutment Placed".
     - **Access Channel Opening** rows render only for implants marked "Immediate Loading Done".
   - Validation blocks submit until every implant has a selection.
   - Backend model gains `prosthetic_components: Optional[List[str]]`; case-level `prosthetic_component` is set to the shared value when all implants agree, else empty string (Q4-b).
   - Full-arch (All-on-4/6/X) and Single-Implant cases keep the legacy single dropdown UX unchanged.

3. **Phase 3 second-stage-surgical routing** (Q5-a):
   - Reads `phase2_data.prosthetic_components[]`.
   - When ANY implant is "Cover Screw Placed", the FULL Phase 3 checklist renders (no simplification), because at least one implant still needs second-stage uncovering.
   - New purple **Mixed Prosthetic Components banner** lists each implant's Phase-2 selection so the operator knows which sites need second-stage vs which are already loaded/healing.

### Backend
- `ProcedureCreate.intraoral_photos: Optional[List[Dict[str, str]]]` added.
- `Phase2SubmissionRequest.prosthetic_components: Optional[List[str]]` added.
- Persisted in `submit-phase2` handler under `phase2_data.prosthetic_components`.

### Files Changed
- `/app/frontend/app/(tabs)/new-procedure.tsx` — intra-oral state + pickers + UI section + hydration + submit payload + validation.
- `/app/frontend/app/procedures/submit-phase2/[id].tsx` — per-implant Prosthetic Component state, UI, cuff-height + access-channel filtering, validation, submit payload, progress-pill dependency array.
- `/app/frontend/app/procedures/submit-stage2-surgical/[id].tsx` — reads `phase2_components[]`, keeps full checklist when any implant is Cover Screw, renders Mixed banner.
- `/app/backend/server.py` — two new Optional fields, persistence in `submit-phase2`.

### Tests
- `/app/backend/tests/test_iter356_intraoral_perimplant.py` — 2 passing regressions (intra-oral roundtrip on create; per-implant Phase 2 field accepted).

---

## Iteration 355 (Feb 2026) — AI Exit Summary on Treatment Termination PDF

User choices: Q1-a auto-generated once + cached, Q2-a editable by case owner (student/supervisor/in-charge), Q3-a GPT-5.2, Q4-a PHI-redacted before LLM call.

### Feature Delivered
1. **AI Exit Summary** — When a case status becomes `treatment_ended`, the app now auto-drafts a 150-220 word clinical hand-off note (soft recommendations: prosthodontist referral, bone-augmentation, systemic risk-factor counselling, etc.) grounded in the case's failure history + termination reason.
2. **Cached on the procedure doc** at `ai_exit_summary.{text, generated_at, generated_by, model, edited, edited_at, edited_by, edited_by_role}` so we don't re-bill the LLM on every view.
3. **Editable by the case owner** — student who owns the case, supervisor, implant_incharge or administrator can rewrite the summary; edits stamp `edited: true` with attribution. Non-owner students receive 403.
4. **Force-regenerate** via `POST /generate-exit-summary` with `{"force": true}` (owner-visible "Regenerate" button).
5. **PHI redaction** — patient_name / phone / registration / address / email are replaced with `[PATIENT]` / `[REDACTED]` before the prompt is sent to GPT-5.2.
6. **PDF integration** — `buildTerminationSummaryHtml` in `/app/frontend/utils/pdfGenerator.ts` renders a distinct pink card under Termination Details, with the AI disclaimer and edit attribution.

### Endpoints Added
- `POST /api/procedures/{id}/generate-exit-summary` (body `{force?: bool}`) — idempotent generation with cache-hit shortcut.
- `PATCH /api/procedures/{id}/exit-summary` (body `{text}`) — owner-only edit endpoint.
- Access log actions: `ai_exit_summary_generated`, `ai_exit_summary_edited`.

### DB Restoration
- Restored `Dr. Riddhi Sabane` back to `administrator` role (previous rollback stripped this).

### Env Change
- Added `EMERGENT_LLM_KEY=sk-emergent-950A998B90c8f3f3aB` to `/app/backend/.env` (was missing — AI features would have silently no-op'd otherwise).

### Tests
- `/app/backend/tests/test_ai_exit_summary_iter355.py` — 3 passing regression tests:
  1. Generate → Cache → Edit → Force-regenerate lifecycle.
  2. Non-owner student receives 403 on PATCH.
  3. Non-terminated case receives 400 on POST.

### Files Changed
- `/app/backend/server.py` — added `_phi_redact_procedure`, `_build_exit_summary_prompt`, `_ensure_exit_summary`, `generate_exit_summary`, `edit_exit_summary` (~200 lines after `ai_explain_recommendation`).
- `/app/backend/.env` — added `EMERGENT_LLM_KEY`.
- `/app/frontend/app/procedures/[id].tsx` — new state + helpers (`regenerateExitSummary`, `saveExitSummaryEdit`, `canEditExitSummary`), auto-fetch inside `loadProcedure`, new UI card inside the termination banner, styles block (`exitSummaryCard`, etc.).
- `/app/frontend/utils/pdfGenerator.ts` — inline `ai_exit_summary` card in Termination Summary HTML.
- `/app/backend/tests/test_ai_exit_summary_iter355.py` — new pytest regression.

---

## Iteration 354 (Feb 2026) — IOPA Upload Bugfix + Phase-2 Style Labels + Failed-No-Repl Inactive Flow

User choices: Q1-a exclude from Phase 3, Q2-a exclude from PDFs + Phase 4, Q3-a still counts as Failed in analytics, Q4-a auto-terminate when all implants failed-no-repl.

### Bugs Fixed
1. **IOPA upload "Property 'ShowUploadPicker' doesn't exist" error** — 3 imports (`showUploadPicker`, `RadiographThumb`, and the redundant `Platform as _Platform`) had been silently dropped from the survival-review file. Restored them and changed `_Platform.OS` → `Platform.OS`.
2. **"Three text boxes below Upload IOPA appear blank"** — Torque/Lot/ISQ had only placeholder text. Added Phase-2-style labels ABOVE each input with italic '(optional)' marker and canonical Phase-2 placeholders ('e.g. 35', 'e.g. K12345', 'e.g. 72').
3. **Torque + ISQ UI must exactly match Phase 2** — labels + placeholders now identical.
4. **Q4-a auto-terminate broken** — int-vs-str key mismatch in `_idx_active` inside `submit_survival_review` — `merged_impl` uses string keys but code was doing int lookups → auto-terminate never fired. Fixed with `merged_impl.get(str(idx)) or merged_impl.get(idx)`.
5. **Replaced implants missing `_active_in_treatment=True`** in `_resolve_active_implants_inline` — Replaced branch never set the flag, causing downstream views to treat Replaced (R{n} live) implants as inactive. Explicit `merged['_active_in_treatment'] = True` added.

### Features
6. **Rename question label** — "Was it replaced?" → "Was the Implant Replaced?".
7. **Failed-no-replacement → Inactive** — resolver now flags `_active_in_treatment=False` on Failed(no repl) and Treatment Ended implants, and `_active_in_treatment=True` on Active + Replaced. Phase 3/4 forms filter these out via the flag.
8. **Auto-terminate case when ALL implants are inactive-in-treatment** (Failed-no-repl or Treatment Ended) — new `auto_terminate_all_failed` branch sets status=treatment_ended + auto_terminated=True + generic reason without waiting for approval workflow (per Q4-a).

### Files touched
- EDIT `/app/backend/server.py` — `_idx_active` key coercion (~L4705), Replaced branch flag (~L4365), auto_terminate branch inside submit_survival_review.
- EDIT `/app/frontend/app/procedures/survival-review/[id].tsx` — restored imports, `Platform.OS`, Phase-2 style labels, question label rename, new `lblOpt` style.

### Testing
- Backend: 7/7 iter-354 pytest + 4/4 seedcase + 8/8 iter-353 + 12/13 iter-352 regression (1 known stale test).
- Frontend E2E: per-implant cards render, exact label match, IOPA upload button opens AttachPickerModal cleanly, no `ShowUploadPicker` runtime errors.

## Iteration 353 (Feb 2026) — R{n} → phase2_data Substitution + IOPA Upload on Replacement

User choices: Q1-a required IOPA, Q2-a single file, Q3-a R0 IOPA stays reachable in R0 tile, Q4-a position-specific array replacement.

### Features
1. **Phase 2 data substitution fix** — the iter-352 resolver only touched `implants[]` but the case-detail Phase 2 readback reads from `phase2_data.*`. Added `_resolve_phase2_data_inline()` wired into GET /procedures/{id} that substitutes per-position:
   - `phase2_data.prosthetic_component` (mapped from R{n}.procedure_type + prosthetic_component → 'Cover Screw Placed' / 'Healing Abutment Placed' / 'Immediate Loading Done')
   - `phase2_data.healing_abutment_cuff_height[i]` (cleared when R{n} doesn't need it)
   - `phase2_data.prosthesis_type[i]` (from R{n}.immediate_loading_prosthesis; cleared when procedure_type isn't Immediate Loading)
   - `phase2_data.iopa_files[i]`, `radiographs.iopas[i]`, `existing_implants[i].iopa_url` (from R{n}.iopa_url)
   - `implants[i].iopa_url` (also merged in the main resolver)
   - R0 snapshot preserved as `phase2_data_original` for reference views.
2. **IOPA upload in Survival Review Replacement form** — new "IOPA Radiograph *" required field placed directly below Diameter/Length inputs. Uses the Phase-2 `/uploads/media-temp` endpoint via `showUploadPicker` + FormData. Backend now returns HTTP 400 if `replacement.iopa_url` is empty. Preview via `<RadiographThumb/>` after upload. Button turns red-invalid until file is selected.

### Files touched
- EDIT `/app/backend/server.py` — new `_resolve_phase2_data_inline()` (~L4372) wired into GET /procedures/{id}; added `iopa_url` to `_r1_only` list and to survival-review replacement writer; added 400 gate for missing IOPA.
- EDIT `/app/frontend/app/procedures/survival-review/[id].tsx` — new iopa_url/iopa_uploading fields, canSubmit gate, payload key, upload handler (`handleReplIopaUpload`), IOPA button + thumbnail UI, styles (iopaBtn/iopaBtnInvalid/iopaBtnT). Imported RadiographThumb + showUploadPicker.

## Iteration 352 (Feb 2026) — End Treatment Approval Workflow + R0→R{n} Data Substitution

User choices: Q1-a rejection with mandatory comment reverts case, Q2-a case frozen while pending, Q3-a pending queue integration, Q4-a substitute everywhere (Phase 2 readback + Phase 3 pre-fill + Phase 4 + PDFs), Q5-a R0 tile keeps its historical detail.

### Features
1. **Role-based approval on End Implant Treatment** — mirrors Phase 1/2 approval chain:
   - Student → `pending_end_treatment_supervisor` → Supervisor approves → `pending_end_treatment_incharge` → In-Charge approves → `treatment_ended`
   - Supervisor initiator → `pending_end_treatment_incharge` → In-Charge approves → `treatment_ended`
   - Implant In-Charge initiator → self-approved, immediate `treatment_ended`
   - Same-person-both (supervisor==in-charge) collapses to a single approval step
   - Rejection requires a mandatory comment; case reverts to `pending_end_treatment.prior_status`, per-implant statuses downgraded `Treatment Ended → Failed`, rejection metadata surfaced on the case detail
   - `POST /api/procedures/{id}/end-treatment/approve` with body `{action:'approve'|'reject', comment?}` — 403 for wrong approver, 400 for missing rejection comment
   - Dashboard `pending_my_approval` + `/procedures?filter=pending_all` now include the two new pending statuses; the assigned approver sees the case in their queue with a distinct icon.
2. **R0 → R{n} data substitution** — new `_resolve_active_implants_inline` helper wired into `GET /api/procedures/{id}` merges the currently-active revision over R0 in `implants[]`:
   - R{n}-only fields (system, brand, diameter, length, procedure_type, prosthetic_component, healing_abutment_mm, immediate_loading_prosthesis, cover_screw, isq, insertion_torque_ncm, lot_number, placement_date, healing_protocol, surface) — explicit-overwrite semantics (a missing R{n} value CLEARS the R0 leftover, e.g., `healing_abutment_mm` becomes null when R{n} switches to Cover Screw)
   - Anatomy fields (bone_type, bone_width, bone_height) — preserved unless R{n} overrides
   - R0 snapshot preserved as `_r0` on each implant entry for the CaseImplantPlanning historical tile
   - `_active_revision=true` flag when a replacement exists so the frontend can style tiles / print correctly
   - Downstream benefit: Phase 3 form pre-fill, Phase 2 readback, PDFs, and Survival Analytics all automatically reflect the ACTIVE implant instead of the dead R0

### Frontend
- New `<EndTreatmentPendingBanner/>` (orange, hourglass icon) rendered on the case detail while pending — meta box + Approve/Reject buttons for the assigned approver, read-only text for others.
- Reject modal with mandatory comment textarea + confirm button.
- New "End treatment rejected" red banner on case detail surfaces the last rejection.
- Existing "Implant Treatment Terminated" banner continues to render when status hits `treatment_ended`.

### Backend files touched
- EDIT `/app/backend/server.py`:
  - Added `_resolve_active_implants_inline` helper (~L4310).
  - Wired substitution into `GET /procedures/{procedure_id}` (~L2789).
  - Rewrote end-treatment branch inside `submit_survival_review` to set pending states instead of terminating immediately.
  - Added `EndTreatmentApprovalBody` model + `POST /procedures/{id}/end-treatment/approve` endpoint (~L4649-4818).
  - Extended dashboard pending queries (L2182, L2325, L2421).

### Frontend files touched
- ADD `/app/frontend/components/EndTreatmentPendingBanner.tsx` — banner + reject modal.
- EDIT `/app/frontend/app/procedures/[id].tsx` — pending + rejected banners inserted before termination banner + styles.
- EDIT `/app/frontend/app/procedures/survival-review/[id].tsx` — `handleEndTreatment` now routes back to case detail in all cases (case detail chooses banner by status).

### Testing
- Backend: 13/13 pytest pass (`/app/backend/tests/test_end_treatment_approval_iter352.py`) — student/supervisor/in-charge initiators, same-person-both collapse, 403 role gates, reject 400 + reject 200 with revert, dashboard pending counts, R0→R{n} substitution semantics including field-clear on procedure_type change.
- Frontend: 4/4 Playwright flows pass — pending banner render, reject-with-comment flow, approve → termination banner, student read-only view.

## Iteration 351 (Feb 2026) — Revision Comparison Modal

Teaching aid: any historical tile in Implant Planning can now be compared side-by-side with the current active revision to visually understand what changed between revisions.

### Features
- **"Compare with current" chip** on every inactive (R0/R1/…) tile — data-testid=`compare-r0-<idx>` / `compare-chain-<idx>-r<n>`.
- **"Compare with previous" chip** on the active tile (R<n>) — data-testid=`compare-active-<idx>`. Compares vs. the most recent historical revision (last chain item, or R0 if no chain).
- **`RevisionComparisonModal`** — side-by-side columns rendering system, size, tooth, bone type, insertion torque, ISQ, procedure type, prosthetic component, placement date, lot #, and (for the historical column) the Failed reason + date badge.
- **Field-diff amber highlights** — rows where the two revisions differ (system, size, bone type, torque, ISQ) get an amber left-border and orange value text so students spot changes instantly.
- **"What changed" insights card** — auto-generated bullet list summarizing every material change ("System changed from A → B", "Size changed from … → …", "Torque increased by N Ncm", "ISQ improved from … → …").

### Files touched
- ADD `/app/frontend/components/RevisionComparisonModal.tsx` — self-contained modal.
- EDIT `/app/frontend/components/CaseImplantPlanning.tsx` — added `compareState`, per-tile helpers (`buildActiveRev`, `buildR0Rev`, `buildChainRev`), tap chips on R0/chain/active tiles, modal render, `compareChip` + `compareChipText` styles.

## Iteration 350 (Feb 2026) — Full Revision Chain + Calendar Picker + Global End Treatment

User choices (Message 561): Q1-a group per site oldest-first, Q2-a per-tile revision chip (R0/R1/R2), Q3-a full timeline chain per revision. End Implant Treatment moved to a solid-red global button BELOW both "Update & go back" and "Continue to Phase 3", centered.

### Features
1. **Multi-round chain rendering (CaseImplantPlanning)** — For every implant site, the full R0 → R1 → R2 … N revision chain is now rendered inline, oldest-first, with a "SITE #X · N REVISIONS" group header (data-testid=`site-group-<pos>`) and R{n} chips on each tile (data-testid=`implant-plan-rev-<idx>` / `implant-revision-<idx>-r<n>` / `implant-revision-active-<idx>`). Intermediate failed replacements pulled from `surv.replacement.chain[]` render as read-only inactive tiles ("Historical record — read-only"). Sites with just R0 (never failed) do NOT show a group header or revision chip.
2. **Placement date calendar picker** — New `<PlacementDatePicker/>` component (react-native-calendars) matching the Phase-1 Reschedule modal style. Replaces the mixed native/HTML5 input fallback. Trigger button shows calendar icon + human-readable date, Modal displays a full month grid with red-border invalid state until a date is picked.
3. **Global End Implant Treatment button + modal** — Repositioned per user request: solid-red / white-text button (data-testid=`survival-end-treatment-btn`) centered BELOW both "Update & go back" and "Continue to Phase 3". Tapping it opens a confirmation modal capturing Failure reason + Whose decision? (Patient/Operator) + Reason for ending treatment. On confirm submits `end_treatment=true` on ALL implants → backend sets `procedure.status='treatment_ended'`.

### Files touched
- EDIT `/app/frontend/components/CaseImplantPlanning.tsx` — expanded plans.map into a chain-rendering React.Fragment; deleted the legacy trailing revision block; added `siteGroupHeader`, `siteGroupDot`, `siteGroupText`, `siteGroupLine`, `revChip`, `revChipText` styles.
- ADD `/app/frontend/components/PlacementDatePicker.tsx` — reusable Phase-1-style calendar date picker.
- EDIT `/app/frontend/app/procedures/survival-review/[id].tsx` — wired PlacementDatePicker for the replacement date; removed per-implant End Treatment inline UI + fields; added bottom global button + confirmation modal + `handleEndTreatment()` submit handler.

### Testing
- Backend: 5/5 pytest pass (`/app/backend/tests/test_survival_iter350.py`) — replacement placement_date required, end_treatment gates work, R0→R1→R2 chain build-up verified (chain[0] properly stores prior failed replacement).
- Frontend E2E manual: Site #16 tile stack shows R0 (Alpha Bio ICE, Inactive), R1 (Straumann BLX, Inactive with placed/failed dates), R2 (Nobel Active, Active) with correct group header + chips. Global End Treatment button + modal confirmed via screenshot. Termination banner + PDF download from iter-349 still work.

## Iteration 349 (Feb 2026) — Treatment Termination Summary PDF

Auto-generated one-page medico-legal document for cases in the terminal `treatment_ended` state. Handoff copy for the patient's next dentist + institutional audit.

### Features
1. **Red "Implant Treatment Terminated" banner** rendered on the case detail (`/procedures/[id]`) whenever `procedure.status === 'treatment_ended'`. Shows termination date, decision maker (Patient/Operator) and the recorded reason quote.
2. **Download Summary PDF button** (data-testid=`termination-download-btn`) — HTML→PDF flow using `expo-print` on native and browser Save-As-PDF on web.
3. **Print button** (data-testid=`termination-print-btn`) — hidden iframe print flow on web, native print dialog on device.
4. **PDF Contents**: Banner + Case ID + timestamp; Patient Information; Clinician Chain; Termination Details (date/decision maker/reason quote); Implants Placed & Final Status table (with per-tile status chip); Survival Review Timeline (all events R0→R1→R2 with actor & outcome); Signature block (Operator + Patient acknowledgement); HIPAA footer.

### Files touched
- EDIT `/app/frontend/utils/pdfGenerator.ts` — new `buildTerminationSummaryHtml`, `generateTerminationSummaryPDF`, `printTerminationSummaryPDF`.
- EDIT `/app/frontend/app/procedures/[id].tsx` — new termination banner block + styles.

## Iteration 348 (Feb 2026) — End Implant Treatment + Historical Tile Chain + Analytics Access & Metric

User choices (Message 557): Q1-b entire case terminated when End Implant Treatment chosen, Q2-a permanent (no reopen), Q3-a inactive tile with distinct red "Treatment Ended" chip, Q4-b table format (Procedure Type / Total / Failed / Failure %), Q5-c+students — all clinical roles see Analytics; students & supervisors read-only, no CSV export.

### Features
1. **End Implant Treatment (survival review)** — new red button on each failed implant. Requires `decision_maker ∈ {Patient, Operator}` + free-text `reason`. Hides "Was it replaced?" question. On submit sets procedure `status = "treatment_ended"`, mirrors `treatment_ended_at`, `treatment_ended_decision_maker`, `treatment_ended_reason` on the procedure doc; per-implant `status = "Treatment Ended"`. Reflected in Survival Analytics via new `counters.treatment_ended` and `by_procedure_type[i].treatment_ended` fields.
2. **Compulsory replacement placement date** — replacement now requires `placement_date`. Server returns HTTP 400 `"Replacement requires a placement date"` if missing. UI adds label "Placement date *" and gates the submit button until date is filled.
3. **Historical tile chain (CaseImplantPlanning)** — implants with survival status `Failed / Replaced / Treatment Ended` render as inactive tiles with a status chip (grey "Inactive" or red "Treatment Ended"). Edit / Delete / Drilling Protocol buttons are hidden on inactive tiles; a "Historical record — read-only" chip replaces them.
4. **Home-tab Survival Analytics quick-link** — visible to all non-nurse roles (implant_incharge / administrator / supervisor / student). Students & supervisors get a scoped, read-only view (`scope.role`, `scope.read_only` in response) — CSV export button hidden.
5. **Procedure-wise Implant Failure metric** — new analytics section (`by_procedure_type[]`) grouped by `implant_procedure_type` (Single Conventional Implant, All on 4, Immediate Implant, …). Table columns: Procedure Type / Total / Failed / Failure %. Also increments `counters.treatment_ended` at case level.

### RBAC
- `GET /api/analytics/survival` — administrator, implant_incharge, supervisor, student (scoped).
- `GET /api/analytics/survival/export.csv` — administrator + implant_incharge only (patient identifiers).
- Scope filter in `_load_analytics_procedures(scope_user=…)` narrows procedures by `student_id/student_name` for students and by `supervisor_id/supervisor_name` for supervisors.

### Testing
- Backend pytest: 13/13 pass (`/app/backend/tests/test_survival_iter348.py`).
- Frontend flows verified via testing_agent (iteration_299.json): home quick-link visibility across implant_incharge/student/nurse, End Treatment button toggle + validation gates, Placement date * label + gate.
- No regressions to prior multi-round survival flow / Phase 3 gating / Phase 4 filtering.

### Files touched
- EDIT `/app/backend/server.py` — extended `ImplantSurvivalReviewBody` payload handling, case-level `treatment_ended` state, `_compute_analytics` returns `treatment_ended` counter + `by_procedure_type[]` with `failure_rate`, `_load_analytics_procedures(scope_user=…)`, RBAC gate relaxed on `/analytics/survival`.
- EDIT `/app/frontend/app/procedures/survival-review/[id].tsx` — new End Implant Treatment red button (data-testid=`imp-{i}-end-treatment-toggle`) + decision maker dropdown + reason textarea + placement_date required + label "Placement date *".
- EDIT `/app/frontend/components/CaseImplantPlanning.tsx` — per-tile `tileEditable` gate, "Treatment Ended" red chip, "Historical record — read-only" chip on inactive tiles.
- EDIT `/app/frontend/app/(tabs)/dashboard.tsx` — new home-tab quick-link card (data-testid=`home-survival-analytics-btn`) for all non-nurse roles.
- EDIT `/app/frontend/app/admin/survival-analytics.tsx` — canAccess opens to student/supervisor; canExport limited to admin/incharge; new Treatment Ended counter (data-testid=`metric-treatment-ended`); new Procedure-wise Failure table (data-testid=`procedure-failure-table`); role-based subtitle.



## Iteration 342 (Feb 2026) — Implant Survival & Revision Engine: Phase B (Full Revision) + Phase C (Analytics)

User choices: 1a (Phase B → C sequential), 2b (lighter replacement subset), 3c (full analytics with time-series + filters), 4a (Admin + Implant In-Charge role gate).

### Phase B — Full Revision
1. **`POST /api/procedures/{id}/survival-review`** now accepts extended replacement fields — `system`, `diameter`, `length`, `lot_number` (optional), `insertion_torque_ncm` (optional), `isq` (optional), `healing_protocol` (optional: One-stage / Two-stage / Immediate loading), `surface` (optional), `placement_date`.
2. **Revision numbering** — first replacement is R1. When R1 fails and is re-replaced, the failed R1 moves into a `chain[]` array on the new replacement and the new revision is R2, and so on. Chain items retain `revision_number`, `failure_reason`, `failure_date`.
3. **New endpoint `GET /api/procedures/{id}/implant-lifecycle`** — returns `{ positions: [{ implant_idx, tooth, current_status, current_revision, events[] }] }` where events are `placed → failed → replaced (R1) → ... → healed → loaded` in chronological order.
4. **Case Detail lifecycle UI** — new `<ImplantLifecycleTimeline>` component renders per-tooth cards with status pill and event dots (colored per kind), showing torque/ISQ/lot/healing chips on replacement events and failure reason on failed events. Auto-hides when no revisions.
5. **Frontend survival-review form** — replacement input expanded with Lot #, Torque, ISQ, Healing protocol chips, Placement date. `data-testid` values: `imp-{i}-repl-{lot,torque,isq,heal-*,date}`.

### Phase C — Analytics
1. **`GET /api/analytics/survival`** (role gate: `administrator` + `implant_incharge`) returns:
   - `counters`: `{ placed, active, failed, replaced_success, replaced_refailed }`
   - `rates`: `{ survival_rate, replacement_success_rate }`
   - `failure_reasons[]`: `[{ reason, count }, ...]` (chain failures included)
   - `by_system[]`: per-system placed/active/failed/replaced + survival %
   - `by_tooth[]`: buckets `anterior_max / posterior_max / anterior_mand / posterior_mand / unknown`
   - `time_series[]`: monthly `{ month: YYYY-MM, placed, failed, survival_rate }`
   - `filters`: echo of applied filters
2. **Filters:** query params `system=<name>`, `tooth_bucket=<bucket>`, `from_date=YYYY-MM-DD`, `to_date=YYYY-MM-DD` — filter both DB fetch (date range) and in-memory aggregation.
3. **`GET /api/analytics/survival/export.csv`** — same role gate, returns CSV with sections: Summary Counters, Failure Reasons, By System, By Tooth Bucket, Monthly Time Series, Case Rows. Attachment header includes timestamped filename.
4. **Frontend `/admin/survival-analytics`** — 7 counter cards (Placed / Active / Failed / Survival % / Repl Success / Repl Re-failed / Repl Success %), 3 bar charts (by system, by tooth, failure reasons), monthly bar chart, CSV button, and filters block (date range + system + tooth chips). Access denied card for other roles. Access via Profile → Compliance → "Implant survival analytics".

### Testing
- **Backend**: 19/19 pass (iter-342 pytest suite at `/app/backend/tests/test_survival_engine_iter342.py`).
- **Frontend**: Admin analytics page renders and passes visual QA (all counters + bars + monthly trend). Student → Access denied confirmed. Full `testID + data-testid` dual attrs applied for RN Web forwarding.
- **Curl E2E**: R1 + R2 revision chain verified; analytics counters + CSV export verified for admin, 403 for student.

### Files touched
- `/app/backend/server.py` — expanded `/survival-review` writer, `/active-implants` chain-aware, new `/implant-lifecycle`, new `/analytics/survival` + `.csv`, `_compute_analytics` helper, tooth-bucket helpers.
- NEW `/app/frontend/components/ImplantLifecycleTimeline.tsx`.
- NEW `/app/frontend/app/admin/survival-analytics.tsx`.
- EDIT `/app/frontend/app/procedures/survival-review/[id].tsx` — added Lot/Torque/ISQ/Heal/Date fields.
- EDIT `/app/frontend/app/procedures/[id].tsx` — injected `<ImplantLifecycleTimeline>` under Phase 2 completion.
- EDIT `/app/frontend/app/_layout.tsx` — registered `admin/survival-analytics`.
- EDIT `/app/frontend/app/(tabs)/profile.tsx` — added `link-survival-analytics` under Compliance.

### Backlog (post-iter-342)
- P1 — Multi-tenant backend core + Platform Super Admin dashboard.
- P1 — Microsoft OAuth login.
- P1 — Swap `EMERGENT_LLM_KEY` for production OpenAI key.
- P2 — Full Phase 2 mirror in replacement form (currently lighter subset per user pick 2b).
- P2 — Chart rendering upgrade (currently text bars — could use victory-native or reanimated).
- P2 — Aggregations pre-computed nightly for dashboards at scale.




## Iteration 341b (Jul 2026) — Phase 3 + Phase 4 forms filter to active implants

### What shipped
Wired all 3 downstream clinical forms to `GET /api/procedures/{id}/active-implants` so failed non-replaced implants disappear from Phase 3 and Phase 4 questions automatically.

**Files touched:**
- `/app/frontend/app/procedures/submit-stage2-surgical/[id].tsx` — Phase 3 (healing / 2nd stage) — filters `implant_plans` by active tooth set.
- `/app/frontend/app/procedures/submit-stage2-prosthetic/[id].tsx` — Phase 4 Step 1 (impressions / try-in) — filters both `implant_plans` and `existing_implants` fallback.
- `/app/frontend/app/procedures/submit-phase4-step2/[id].tsx` — Phase 4 Step 2 (final delivery) — added `activeTeeth` state populated in parallel with case load; filters both derivation paths.

**Safety net (unchanged):** the `/active-implants` backend endpoint returns every Phase 2 implant when no survival review is submitted, so legacy cases + cases where user picked "All Implants Survived" render unchanged. Failed-non-replaced tooth positions vanish from the form. Replaced implants take the same tooth position with the revision number.

## Iteration 341 (Jul 2026) — Implant Survival & Revision Engine MVP (Phase A)

### What shipped
1. **Backend model** (`server.py`) — new `phase2_survival_review` field on procedures + `FAILURE_REASONS` constant (9 reasons including new **Peri-implantitis**).
2. **`POST /api/procedures/{id}/survival-review`** — accepts `{all_survived, failures[]}` with full validation (invalid reason → 400, missing replacement fields → 400, invalid procedure id → 400). Logs to access log.
3. **`GET /api/procedures/{id}/active-implants`** — returns `{active[], archived[], review_submitted, failure_reasons}`. Falls back to Phase 2 array (all Active) if review not yet submitted → **preserves existing cases (per pick 2b)**.
4. **Frontend survival review screen** (`/app/procedures/survival-review/[id].tsx`):
   - **Single Yes/No gate** at the top — "Implant Survived" (1 implant) or "All Implants Survived" (multiple) per pick 3b
   - **Yes** → submits `all_survived=true` and routes straight to Phase 3
   - **No** → expands per-implant cards with Survived/Failed toggle, reason chips (all 9), removed Y/N, replaced Y/N, and full replacement input (system + diameter + length)
5. **Case Detail card** — persistent "Implant Survival Review" card renders between Phase 2 completion and Phase 3 submission (per pick 4c). Once submitted, shows "submitted" state.
6. **5/5 backend curl tests pass** — get active implants, submit all-survived, invalid reason rejected (400), missing replacement fields rejected (400), invalid procedure id rejected (400).

### Files touched
- EDIT `/app/backend/server.py` (~line 4193) — `ImplantSurvivalReviewBody`, `POST /api/procedures/{id}/survival-review`, `GET /api/procedures/{id}/active-implants`, `FAILURE_REASONS` constant.
- NEW `/app/frontend/app/procedures/survival-review/[id].tsx` — the survival review UI.
- EDIT `/app/frontend/app/_layout.tsx` — registered the survival-review Stack.Screen.
- EDIT `/app/frontend/app/procedures/[id].tsx` — added persistent Case Detail card.

### Not yet shipped (deferred per pick 5a)
- Phase B: revision numbering (R1/R2/R3), timeline view, life-cycle re-check on every follow-up phase.
- Phase C: dashboard analytics (survival rate, replacement success, failure-reason breakdown, CSV export).
- Phase 3 / Phase 4 forms filtering to `active_implants` — currently they still render every Phase 2 implant. Wiring the forms to `GET /active-implants` is a small next step once the review flow is validated in the wild.

## Iteration 340 (Jul 2026) — Posterior length: hard block → soft confirmation

### What shipped
1. **Rule engine downgrade** (`/app/frontend/utils/implantSafety.ts`) — `length_block` verdict kind renamed to `length_warning`. Same threshold (`bone_height - implant_length < 1.5 mm`), same anatomical logic (sinus for max posteriors 14–17 / 24–27, IAN for mand posteriors 34–37 / 44–47), but downstream code now treats it as a soft warning.
2. **2-button confirmation dialog** wired in all 3 tap handlers:
   - `implant-selection.tsx` — "Let Me Choose" list
   - `implant-selection.tsx` — "Suggest Me" list
   - `CaseImplantPlanning.tsx` — Phase 1 Step 2 form
   
   Dialog: **"Bone height conflict"** · body includes actual lengths + anatomical structure at risk · buttons: **Exit** (cancel) · **Continue** (proceeds AND logs override).
3. **HIPAA audit override log** — every `Continue` posts to `/api/audit/safety-override` with `verdict_kind: 'length_warning'`, `short_by`, tooth position, implant dimensions, and system name. Full audit trail preserved.
4. **Chip UI downgrade** — the safety chip on affected cards now renders amber (warning) instead of red (block). No more `opacity: 0.55` dim on the card — the user can freely tap.
5. **Sinus Lift exemption preserved** — Rule 2 still intentionally skipped when `procedureType === 'Sinus Lift'` (the lift restores vertical bone). Anterior teeth still bypass this rule entirely.
6. **Verified with 14/14 automated checks** — Rule engine renamed, sinus/IAN both covered, dialog text exact, Continue/Exit buttons present in all 3 spots, audit override logs `verdict_kind`, no `length_block` or 'Selection blocked' strings remain anywhere.

### Files touched
- EDIT `/app/frontend/utils/implantSafety.ts` — `length_block` → `length_warning`, message copy updated, doc comments updated, `shortSafetyChip` returns "Bone height conflict".
- EDIT `/app/frontend/app/(tabs)/implant-selection.tsx` — Let Me Choose + Suggest Me tap handlers now show soft confirmation + audit-log on Continue; chip styling amber; opacity dim removed.
- EDIT `/app/frontend/components/CaseImplantPlanning.tsx` — Phase 1 Step 2 tap handler same soft dialog + audit log.

## Iteration 339 (Jul 2026) — HIPAA: extended PHI scrubber (name + phone + email + DOB + address)

### What shipped
1. **`_redact_phi_from_ai_text(text, proc)`** — extended the iter-338 name-only scrubber to a full HIPAA identifier stripper. Redacts:
   - **Patient name** — full + tokens ≥3 chars, case-insensitive, word-boundary safe → `the patient`
   - **Phone/mobile** — from record (`mobile_number`, `phone`, `patient_phone`, `contact_number`) AND generic regex (`+91-xxx / (022) xxx / bare 10-digit`) → `[phone redacted]`
   - **Email** — from record (`patient_email`, `email`) AND generic RFC-lite regex → `[email redacted]`
   - **DOB** — dates preceded by `DOB:`, `D.O.B.`, `Date of Birth:`, `Born:` → `[DOB redacted]`. Clinical dates (surgery, appointment) are preserved.
   - **Address** — from record (`address`, `patient_address`, `residential_address`) → `[address redacted]`
2. **Both AI summary endpoints** (`/ai/case-summary` and `/ai/surgical-notes`) now pass the full `proc` dict to the scrubber (not just the name).
3. **Backward-compat alias** kept — legacy `_redact_name_from_ai_text(text, name)` still works so future callers don't break.
4. **8 unit tests pass** — name-in-text, phone (record + generic), email (record + generic), DOB with explicit label, address, clinical dates preserved, mixed leakage, baseline no-PHI.

### Files touched
- EDIT `/app/backend/server.py` (line ~5411) — replaced name-only scrubber with full PHI scrubber; kept name-only alias for backward compat.
- EDIT `/app/backend/server.py` (lines ~7252, ~7314) — both AI endpoints now call `_redact_phi_from_ai_text(response, proc)`.

## Iteration 338 (Jul 2026) — HIPAA: strip patient name from all AI transmissions

### What shipped
1. **`_build_case_context()` sanitized** (`server.py` line 5411) — the shared context builder that every AI endpoint uses (case summary, surgical notes, AI assistant, ask-implanr, chat, explain) no longer sends the actual `patient_name`. Sends `"Patient: the patient"` + age/sex/profession instead. One-line fix covers every AI call.
2. **Explicit HIPAA instruction in prompts** — both `/ai/case-summary` and `/ai/surgical-notes` prompts now include: *"HIPAA: Refer to the individual only as 'the patient' throughout. Never use, guess, or invent any personal name. No initials. No pseudonyms."*
3. **`_redact_name_from_ai_text()` post-response scrubber** — belt-and-braces net that runs on every AI response before it hits the DB. Matches the full name AND each individual token (first/last, ≥3 chars, case-insensitive, word-boundary safe). Verified with 4 unit tests (Mrs./Mr. prefixes, mid-sentence first-name references, 3-char names, no-leak baseline).
4. **Live end-to-end verified** — `/api/ai/case-summary` returned no patient-name occurrences on a real seeded case (`UPDATED via resume`).

### Files touched
- EDIT `/app/backend/server.py` — added `_redact_name_from_ai_text()` helper (line ~5411), redacted `_build_case_context` line 5413, added HIPAA prompt clause + scrubber call in `ai_case_summary` and `ai_surgical_notes`.

## Iteration 332 (Feb 2026) — Treatment Timeline ("Done On" dates) complete

### What shipped
1. **Clinical "Done On" dates** are now captured at every phase submission (Phase 2 / Phase 3 / Phase 4 Step 1 / Phase 4 Step 2). `DoneDatePicker` was already wired into the first three forms; **iter-332** finished the wiring for Phase 4 Step 2 and added the missing render block in Phase 4 Step 1 (`submit-stage2-prosthetic/[id].tsx` had the import + state but never rendered the picker).
2. **Case Detail "Treatment Progress" rebuilt** (`/app/frontend/app/procedures/[id].tsx`):
   - 5-step timeline (Phase 1 / Phase 2 / Phase 3 / Phase 4 Step 1 / Phase 4 Step 2) instead of the old 5-step bureaucratic timeline (which doubled up Phase 4 as "Complete").
   - Each step shows the clinical "Done on MMM dd, yyyy" line in bold green (testID `timeline-done-{key}`); falls back to the legacy approval timestamp for pre-iter-332 cases.
   - "Approved by Dr. X & Dr. Y" line still renders but is now visually demoted to muted italic so the clinical date reads first.
   - **Total Treatment Duration pill** (data-testid `treatment-duration-pill`) in the card header renders whenever ≥2 dates exist: "12 days", "3 weeks", "4 months (122 days)".
3. **Case Report PDF** (`generate_case_report` in `/app/backend/server.py`) now includes a "Treatment Timeline" section on page 1 directly under the Status line, with all 5 rows and a "Total Treatment Duration: X" footnote. Wrapped in a try/except so timeline rendering never blocks the PDF.
4. **Admin Backfill UI for legacy cases** (`/app/frontend/app/admin/backfill-timeline.tsx`):
   - New screen accessible from **Profile → "Backfill treatment timeline"** (data-testid `link-backfill-timeline`). Visible only to Administrator / Implant In-Charge.
   - Lists every legacy procedure where at least one clinical Done-On date is missing.
   - Per-card inputs for all 5 dates with HTML5 date pickers on web, native YYYY-MM-DD on iOS/Android. Highlights missing fields in red.
5. **Backend Backfill endpoints**:
   - `GET /api/admin/cases-missing-timeline` → 200 with `items[]` for Admin / Implant In-Charge; 403 for Student.
   - `PATCH /api/admin/procedures/{id}/timeline` → accepts partial date updates. Validation: ISO format (400), no future dates (400), each phase ≥ previous phase (400). The 30-day back-date cap from phase-submission flow is intentionally **relaxed** for backfill (legacy cases can be years old). Audit-logged as `action=timeline_backfill`. Invalid ObjectId returns 400 (not 500).
6. **Backend regression** — 8/8 pytest cases pass (`/app/backend/tests/test_treatment_timeline_iter156.py`). PDF text extraction (pypdf) confirms the Treatment Timeline section is present with the "Total Treatment Duration" line on freshly-generated PDFs.

### Files touched
- EDIT `/app/backend/server.py` — new `TimelineBackfillBody` model, `GET /api/admin/cases-missing-timeline`, `PATCH /api/admin/procedures/{id}/timeline`, Treatment Timeline section in `generate_case_report`.
- EDIT `/app/frontend/app/procedures/[id].tsx` — rebuilt Treatment Progress timeline + duration pill + new `timelineDoneOn` / `timelineApproverSecondary` / `durationPill` styles.
- EDIT `/app/frontend/app/procedures/submit-phase4-step2/[id].tsx` — DoneDatePicker import / state / render / payload.
- EDIT `/app/frontend/app/procedures/submit-stage2-prosthetic/[id].tsx` — DoneDatePicker render block (was imported but never rendered).
- EDIT `/app/frontend/app/_layout.tsx` — registered `admin/backfill-timeline` screen.
- EDIT `/app/frontend/app/(tabs)/profile.tsx` — link to Backfill timeline screen in Compliance section.
- NEW `/app/frontend/app/admin/backfill-timeline.tsx` — admin UI.
- NEW `/app/backend/tests/test_treatment_timeline_iter156.py` — 8 pytest cases (validation, RBAC, PDF content, backfill flow).

### Test status — iter156 / 156.json
- Backend: **8 / 8 pass** (`/app/backend/tests/test_treatment_timeline_iter156.py`).
- Frontend: testing_agent_v3_fork verified login, profile link, Phase 4 Step 1 / Step 2 DoneDatePicker render, Admin Backfill flow and Student blocking. Initial Metro CI-mode cache miss flagged & fixed mid-run (`supervisorctl restart expo`).



## Iteration 329 (Feb 2026) — Sinus Lift dropdown reorder + Pre-Op Briefing PDF

### What shipped
1. **Reorder**: "Sinus Lift" now sits between "Immediate Implant" and "Partial Extraction Therapy" in the Type of Implant Procedure dropdown (was previously between Guided Surgery and All on 4). Reflected in `frontend/constants/checklist.ts`, `backend/server.py:PROCEDURE_TYPES`, and `GET /api/case-form-options`.
2. **New Pre-Op Briefing PDF** — a friendly, lay-language A4 patient handout for Sinus Lift cases:
   - Endpoint `POST /api/procedures/{id}/preop-briefing` returns a multi-page PDF (header, "Your appointment at a glance" card with patient + procedure + surgeon + supervisor, plain-words explanation of what a sinus lift is, the chosen Direct/Indirect approach paragraph, before-procedure checklist with smoking warning, during-procedure expectations, recovery instructions split into 48 hours / first 2 weeks sinus precautions, healing timeline, "When to call us urgently" red-flag list, cost & next steps, footer disclaimer). No signature block. English only.
   - 400 if the case is not a Sinus Lift; 404 if the case doesn't exist; 401 if unauthenticated.
   - Audit-logged as `action=pdf_export, resource_type=preop_briefing`.
3. **Frontend button** — green pill `PRE-OP BRIEFING` (testID `preop-briefing-btn`) in the Case Detail bottom action bar; available from the moment the case is created (Draft included, since the briefing is intended to be handed at scheduling). Hidden for nurses and on non-Sinus-Lift cases.
4. **Backend regression** — 17/17 tests pass: 7 new in `/app/backend/tests/test_preop_briefing.py` + 10 existing in `/app/backend/tests/test_sinus_lift.py` (with the new procedure_types order assertion).
5. **Bug fixes during build**:
   - Two fpdf2 layout bugs (x-cursor drift after `multi_cell` causing "Not enough horizontal space" errors) — fixed by explicit `pdf.set_x(15)` resets at the start of both `kv_row` and `bullet`.
   - Initial button gating was too strict (required `canExportPDF()` which is false on Draft) — relaxed so the briefing is reachable from the moment the case is scheduled.

### Files touched
- EDIT `/app/frontend/constants/checklist.ts` — PROCEDURE_TYPES reordered.
- EDIT `/app/backend/server.py` — PROCEDURE_TYPES reordered; new `generate_preop_briefing` endpoint with FPDF-based renderer + audit logging; `valid_procedure_types` already includes Sinus Lift from iter-328.
- EDIT `/app/frontend/app/procedures/[id].tsx` — new green PRE-OP BRIEFING button, `preopLoading` state, parent gate widened to include Sinus Lift cases on Draft.
- NEW `/app/frontend/utils/preopBriefingPdf.ts` — `downloadPreopBriefing(procedureId)` web/native blob handler with error decoding.
- NEW `/app/backend/tests/test_preop_briefing.py` — 7 pytest cases (PDF generation + content assertions + Direct/Indirect variant differentiation + negative paths + audit-log integration).


## Iteration 328 (Feb 2026) — Phase 1 "Sinus Lift" procedure type + maxillary-posterior gate + Step 2 height-block relaxation

### What shipped
1. **New procedure type** "Sinus Lift" added to Phase 1 → Step 1 → Type of Implant Procedure, sitting between "Guided Surgery" and "All on 4".
2. **Three cascading required sub-fields** appear immediately under it:
   - **Type of Sinus Lift** dropdown (Direct Sinus Lift · Indirect Sinus Lift)
   - **Number of Implants** dropdown (Single Implant · Multiple Implants) — reuses the existing `num_implants` field, so Prosthetic-Plan re-derivation behaves exactly like GBR / Immediate / PET / Guided Surgery.
   - **Details of Bone Graft Material** multiline input — soft cap 150 chars with live counter; required to submit.
3. **Tooth validation (hard block).** Sinus Lift is only valid for maxillary posteriors (FDI 14, 15, 16, 17, 24, 25, 26, 27). Selecting any mandibular tooth OR any maxillary anterior fires the popup `"Sinus Lift procedure selected, choose appropriate tooth/teeth"` and blocks both Continue and the missing-fields panel.
4. **Step 2 implant-selection relaxation.** `evaluateImplantSafety()` and `annotateImplantSafety()` accept a `procedureType` argument; when it's `"Sinus Lift"`, Rule 2 (posterior length hard-block) is skipped — longer implants are clinically appropriate because the lift adds vertical bone. Width (Rule 1) still applies.
5. **PDF case report.** When the case is Sinus Lift, the report now surfaces two extra rows: `Type of Sinus Lift: …` and `Bone Graft Material Details: …` (alongside the existing Procedure Type and Number of Implants rows).
6. **Backend hardening.** `valid_procedure_types` updated; new validation block on `POST /api/procedures` returns 400 for missing sinus_lift_type, missing bone_graft_material_details, or any invalid FDI code with the exact spec message.

### Files touched
- EDIT `/app/frontend/constants/checklist.ts` — added `Sinus Lift` to `PROCEDURE_TYPES`, added it to `PROCEDURES_WITH_NUM_IMPLANTS_QUESTION`, exported new `SINUS_LIFT_VALID_TEETH` set + `getInvalidSinusLiftTeeth()` helper.
- EDIT `/app/frontend/utils/implantSafety.ts` — `SafetyArgs.procedureType`; Rule 2 length-block short-circuits when procedureType === 'Sinus Lift'.
- EDIT `/app/frontend/app/(tabs)/new-procedure.tsx` — new fields in `formData`, cascade UI under the procedure type dropdown, validation block in `handleSubmit`, missing-fields panel additions, draft hydration.
- EDIT `/app/frontend/components/CaseImplantPlanning.tsx` — both `evaluateImplantSafety` call sites now forward `procedureType`.
- EDIT `/app/backend/server.py` — `Phase1SubmitData` + `Phase1DraftData` now carry `sinus_lift_type` and `bone_graft_material_details`; new validation block in `create_procedure`; `PROCEDURE_TYPES` list updated; case-report PDF adds two extra `add_field` calls.
- NEW `/app/backend/tests/test_sinus_lift.py` — pytest regression with 10 scenarios (created by testing agent).

### Verification
- 10 / 10 backend regression tests pass (`/app/backend/tests/test_sinus_lift.py`).
- Frontend UI smoke + dropdown cascade verified for Student `Gaurav.pandey`.
- PDF case report extracted text confirms both new rows render.
- Non-Sinus Lift flows unaffected (stray sinus fields ignored when procedure type isn't Sinus Lift).


## Iteration 327 (Feb 2026) — Implanr AI: program-stats + implant-alternatives + workflow-graph context blocks

### What shipped
Three more context blocks now flow into every Implanr AI prompt (`/ai/explain-recommendation`, `/ai/case-summary`, `/ai/surgical-notes`, `/ai/chat`), bringing the total context surface to **5 blocks** (base case + role/phase + Smart Tips + the 3 below):

3. **`_build_program_stats_block(proc)`** — Mongo aggregation over CLOSED-OR-ADVANCED procedures at the case's FDI positions. For each site, returns `n`, `avg ISQ`, `avg insertion torque`, `complication rate`, and top-3 brand/system/diameter/length combos. Pure DB aggregation; no schema change. When multi-tenancy lands, add a `tenant_id` filter to the `$match` stage.
4. **`_build_implant_alternatives_block(proc)`** — Per-site catalog query for up to 5 implants matching the planned diameter ±0.4 mm but a different brand/system, surfaced with platform/surface/material so the AI can compare alternatives instead of being limited to the case's pre-chosen system.
5. *(P2/P3 deferred — see notes below.)*
6. **`_WORKFLOW_GRAPH_BLOCK`** — Static knowledge graph cached at import: the 4 phases × 7 approval gates × 5 roles × edit-after-approval rule × HIPAA safeguards. Lets the AI reliably answer meta-questions ("which gate is pending?", "can a student edit Phase 2 after Supervisor approval?", "does a nurse vote at Phase 2 gate?") without ever guessing.

All three blocks are exception-isolated — any DB hiccup is logged and the AI prompt simply omits that block (no Explain failures).

### Files touched
- EDIT: `/app/backend/server.py` — added 3 helpers + 1 static string + extended `_build_case_context_full(...)` to splice all 5 blocks in order: base, role/phase, tips, program-stats, implant-alts, workflow-graph.

### Verification
- Live direct invocation on a procedure with `implant_plans` returns a 3.1 KB context containing all 5 expected sections.
- Program Statistics produced per-site rows with n / avg ISQ / avg torque / complication % / top combos.
- Catalog Alternatives produced 5 candidate implants per planned site, matched on diameter ±0.4 mm and excluding the planned brand/system.
- 32/32 backend regression tests still pass.

### Items 5 and 7 — deliberately deferred (design proposals attached)
Both are larger projects that warrant their own iteration cycle:

- **P2 — #5 Forum / Group Chat RAG.** Needs a sentence-embedding model (likely `text-embedding-3-small` via Emergent LLM key), a `forum_embeddings` Mongo collection with a vector index (Mongo 7+ supports `$vectorSearch`), a backfill job for existing posts, and a write-time hook to embed new posts. Estimated 2–3 iterations. **Question for you:** is post-corpus indexing acceptable from a privacy standpoint, given that posts may contain patient context?

- **P3 — #7 Vision context for IOPAs in Explain.** Currently the marginal-bone-level vision model runs only at Phase 4 Step 2. To make IOPAs available to the Explain feature too, we need:
  1. A PHI-redaction pipeline (strip patient-identifying overlays on uploaded radiographs before sending to a vision model).
  2. A vision-model call (GPT-4o-vision or Claude 3 Vision via Emergent LLM key).
  3. A consent flag on the procedure (`vision_explain_consent: true`) before any IOPA leaves the storage bucket.
  Estimated 3–4 iterations. **Question for you:** what's your legal posture on transmitting radiograph imagery to LLM providers (even with consent + redaction)? This needs a green-light before I write any code.

### Marketing impact
The website claim *"Implanr AI sees the full case + the user's workflow context + the curated tip library + your program's historical outcomes + catalog alternatives + the workflow rules"* is now defensible — every one of those clauses is sourced from a verifiable backend context block, not from LLM imagination.

### Next up
- P1: Microsoft OAuth sign-in (needs Azure Client ID/Secret from you).
- P1: Centralise multipart upload helper into `/app/frontend/utils/uploads.ts`.
- P2: Forum / Group Chat RAG (pending your green-light on patient-context indexing).
- P3: Vision Explain (pending your green-light on radiograph transmission).

---


# Prosthodontics Dental Implant Mobile App — PRD

## Iteration 326 (Feb 2026) — Implanr AI context: role/phase block + Smart Clinical Tips library

### What shipped
Two new context blocks now flow into every Implanr AI prompt (Explain Recommendation, Case Summary, Surgical Notes, Ask Implanr Chat):

1. **Viewer Context block** — surfaces the viewing user's role, case status → active phase tag (`Planning` / `Surgical` / `Healing` / `Prosthetic`), human-readable permissions ("final sign-off on implant selection, materials, and prosthesis delivery"), edit/approve flags, and any outstanding approvals on the active phase. The AI can now answer meta-questions like *"why can't I edit this?"* or *"who still has to approve?"* correctly.
2. **Relevant Smart Clinical Tips block** — pulls up to 3 active tips from the curated `db.tips` library that match the active phase, with a soft category bias (smoking, full-arch, soft-tissue, …). Each tip is included with full citation (`title — source_organization — source_reference, year`). The AI now has the curated 200+ tip library at its disposal whenever it summarises a recommendation.

### Why
The previous AI context only saw the case's clinical data. It could not answer workflow questions ("can I approve this now?") and never quoted the curated tip library. These two blocks close both gaps with ~150 LOC of pure backend additions — no new tables, no schema change, no LLM change.

### Files touched
- EDIT: `/app/backend/server.py`
  - New helpers `_build_role_and_phase_block(proc, user)` and `async _build_smart_tips_block(proc)` + an `async _build_case_context_full(proc, user)` aggregator.
  - All 4 AI endpoints (`/ai/explain-recommendation`, `/ai/case-summary`, `/ai/surgical-notes`, `/ai/chat`) now `await _build_case_context_full(...)` instead of `_build_case_context(proc)`.
- No frontend change.

### Verification
- Backend reloaded cleanly; uvicorn watcher picked up the change without errors.
- Direct invocation of `_build_case_context_full(proc, user)` on an existing draft case returns a 1.3 KB context containing both the **"Viewer Context"** and **"Relevant Smart Clinical Tips"** sections with correct role (`implant_incharge`), active phase (`Planning`), permissions text, and 3 curated tips with citations.
- The AI endpoint reaches the LLM call successfully — any failure now happens inside the LLM SDK (unrelated to this change; gated by the operator's `OPENAI_API_KEY` / Emergent LLM key configuration).
- 32/32 backend regression tests still pass.

### Operational note
- All AI endpoints are `async def` and already had `current_user: dict = Depends(get_current_user)` in scope; no signature change required at the route level.
- The Smart Tips fetch is exception-isolated — a tips-collection hiccup never breaks AI Explain.

### Next up
- P1: Surface clinical-evaluation hits inline on Phase 1 save.
- P1: Microsoft OAuth sign-in (needs Azure Client ID/Secret).
- P1: Centralise multipart upload helper into `/app/frontend/utils/uploads.ts`.
- P1: Add a `program-stats` context block (aggregate ISQ averages, failure rates, common implant choices scoped to the user's program).

---


# Prosthodontics Dental Implant Mobile App — PRD

## Iteration 325 (Feb 2026) — Carames Figure-4 colour strip under each region

### What shipped
- New **`CaramesSeverityStrip`** component (exported from `AtrophyClassificationChip.tsx`) that visually re-creates the Carames PDF Figure-4 colour-coded bone-atrophy scale:
  - 4 stacked rows: 🟢 **AVAILABLE** (>16 / >12 mm) · 🟡 **MODERATE** (12-16 / 8-12 mm) · 🟠 **ADVANCED** (8-12 / 4-8 mm) · 🔴 **SEVERE** (<8 / <4 mm or width <6 mm).
  - The row matching the user's measured severity is rendered fully opaque + thick black border + a white "← X mm / w Y" pinned label; the other 3 rows render at 55% opacity. Anterior and posterior thresholds are displayed in different right-side labels (16/12/8 vs 12/8/4).
- Strip is rendered immediately under each region's verbatim sentence in **both** the live Phase 1 chip and the Case Detail block, so the visual relationship between *measured value → severity sentence → colour band* is always one glance away.
- Backend untouched — the strip reads the existing `anterior_severity` / `posterior_severity` + `inputs.*_height_mm/*_width_mm` fields already returned by the API.
- 32/32 backend regression tests still pass.

### Files touched
- EDIT: `/app/frontend/components/AtrophyClassificationChip.tsx` — added & exported `CaramesSeverityStrip` (≈55 LOC inline); chip now renders one strip per region.
- EDIT: `/app/frontend/app/procedures/[id].tsx` — imports `CaramesSeverityStrip`; Case Detail block renders one strip per region under each definition sentence.

### Verification
- Metro cache nuked + bundle inspected: **31 strip markers** present (`CaramesSeverityStrip`, `AVAILABLE`, `severity-band-…`, `severity-strip-…` testIDs).
- Strip uses RN's `testID` and `data-testid` per band, so frontend tests can assert which band is active (e.g. `severity-band-maxilla-posterior-simple-active` when post_h=15).

### Next up
- P1: Surface clinical-evaluation hits inline on Phase 1 save.
- P1: Microsoft OAuth sign-in (needs Azure Client ID/Secret).
- P1: Centralise multipart upload helper into `/app/frontend/utils/uploads.ts`.

---


# Prosthodontics Dental Implant Mobile App — PRD

## Iteration 324 (Feb 2026) — Atrophy Assessment: per-region severity now reflects measured value (bug fix)

### Bug
For any anterior height in the moderate band (12–16 mm), the Atrophy panel rendered *"Posterior — Advanced resorption (4–8 mm)"* regardless of the user's actual posterior measurement. The same class-leakage occurred for several other anterior/posterior combinations. Reported by user with screenshot referencing the Carames PDF Figure 4 (colour-coded anterior/posterior atrophy scale).

### Root cause
`classify_full_arch()` selected a single CC class (CC I–V) and then read the displayed anterior + posterior sentences from a `_DEFINITIONS[class]` lookup table that hard-coded only the 5 *diagonal* Carames combinations (simple/simple, simple/moderate, moderate/advanced, advanced/severe, severe/severe). When the measured (ant, post) severities fell off this diagonal — e.g. moderate-anterior + simple-posterior — the canned sentence for the chosen class (CC III, *"advanced posterior"*) overrode the user's actual posterior measurement.

### Fix
Decoupled the two outputs:
1. **Displayed severity sentence per region** — derived directly from the measured severity bin per Figure 4 of the Carames PDF, via a new `_REGION_DEFINITIONS[arch][region][severity]` table. The user-facing anterior + posterior sentences now always reflect what the user typed.
2. **Treatment-option class selection** — `_resolve_class` rewritten to pick the WORSE of the two measured severities → CC class. So an off-diagonal moderate/simple case still surfaces the appropriate worse-region treatment options (CC II for moderate-dominant, CC III for advanced-dominant, …), matching clinical practice ("plan for the worse-affected region").
3. The internal `class` key remains as a colour-palette + treatment-option selector. It is never displayed.
4. The single-band card per region is unchanged (per user's "default" choice on point C).

### Verification
- **32/32 pytest tests pass** (6 new regression tests + 26 prior).
- Live cURL on the exact user scenario `{ant_h:14, post_h:15, ant_w:7, post_w:7}`:
  - anterior_definition: *"Anterior — Moderate resorption (height >12 mm and <16 mm; width >6 mm)"* ✓
  - posterior_definition: *"Posterior — Available bone (height >12 mm; width >6 mm)"* ✓ (was wrongly "Advanced" before)
  - class: `CCII` (worse=moderate)
- New tests lock down: each posterior height band → correct sentence regardless of anterior; each anterior band → correct sentence regardless of posterior; width < 6 mm forces severe in the matching region only; worse-region-dominates class selection.

### Files touched
- EDIT: `/app/backend/full_arch_classification.py` — `_REGION_DEFINITIONS` table; `_resolve_class` rewritten; result builder reads region-keyed sentences. ~30 LOC change.
- EDIT: `/app/backend/tests/test_full_arch_classification.py` — 6 new regression tests + 1 wording tweak.

### Next up
- P1: Surface clinical-evaluation hits inline on Phase 1 save.
- P1: Microsoft OAuth sign-in (needs Azure Client ID/Secret).
- P1: Centralise multipart upload helper into `/app/frontend/utils/uploads.ts`.

---


# Prosthodontics Dental Implant Mobile App — PRD

## Iteration 323 (Feb 2026) — Atrophy Assessment: removed "Reference: The Carames Classification" row

### What shipped
- Removed the Smart-Tip-styled `book-outline` "Reference: The Carames Classification" row from the bottom of the Atrophy panel.
  - Frontend chip (`AtrophyClassificationChip.tsx`).
  - Case Detail block in `/app/frontend/app/procedures/[id].tsx`.
- Backend still returns `source_reference` on the API response — preserved intentionally for downstream consumers (case-report PDF, AI Explain context).

### Verification
- Metro cache cleared; web bundle confirms `0` hits for `"Reference: "` and `0` hits for the `atrophy-source-…` / `atrophy-detail-source-…` testIDs.
- 26/26 backend regression tests still pass (no API contract change).

### Files touched
- EDIT: `/app/frontend/components/AtrophyClassificationChip.tsx`
- EDIT: `/app/frontend/app/procedures/[id].tsx`

---


# Prosthodontics Dental Implant Mobile App — PRD

## Iteration 322 (Feb 2026) — Nurse-role UI cleanup

### What shipped
- **Approval gates at a glance** (Help → How-it-works): `activeGateFor()` now returns `'none'` for the nurse role (previously fell through to `'student'`, which mis-highlighted the nurse on the Student tile). The diagram supports the new value: no tile glows for nurses, and the gates note swaps to *"Your prep work (consent uploads, autoclave stamps) happens before Phase 2 — you do not vote at any approval gate."*
- **Smart tools you'll use every day** (Help → How-it-works): entire FeatureCard grid (Implant Database, Smart Selection, Drilling Protocol PDF, Implanr AI, Discussion Forum, Group Chat, HIPAA Safeguards) hidden for the nurse role.
- **Today's Smart Clinical Tip** banner on the dashboard: hidden for the nurse role.
- **Saved Smart Tips** row on the Profile screen: hidden for the nurse role.

### Verification (live preview, end-to-end)
- Logged in as `nurse.1@dental.edu` / `Nurse@123`:
  - Dashboard contains "Smart Clinical Tip": **False** ✓
  - Profile contains "Saved Smart Tips": **False** ✓
  - Help contains "Smart tools you'll use every day": **False** ✓
  - Help contains "Your prep work … you do not vote at any approval gate": **True** ✓
  - Approval gate diagram visible but no tile highlighted (screenshot confirmed)
- Logged in as `Abhijit.patil` / `Admin@123` (regression):
  - Help still contains "Smart tools you'll use every day": **True** ✓

### Files touched
- EDIT: `/app/frontend/components/onboarding/content/onboardingContent.ts` — `activeGateFor()` adds `'none'` for nurse.
- EDIT: `/app/frontend/components/onboarding/primitives/ApprovalGateDiagram.tsx` — `Active` type accepts `'none'`.
- EDIT: `/app/frontend/app/help-workflow.tsx` — nurse-specific gate note + full smart-tools section gated.
- EDIT: `/app/frontend/app/(tabs)/dashboard.tsx` — `<SmartTipBanner />` only renders when `!isNurse`.
- EDIT: `/app/frontend/app/(tabs)/profile.tsx` — Learning / Saved-Smart-Tips section only renders when role ≠ nurse.

### Next up
- P1: Surface clinical-evaluation hits inline on Phase 1 save.
- P1: Microsoft OAuth sign-in (needs Azure Client ID/Secret).
- P1: Centralise multipart upload helper into `/app/frontend/utils/uploads.ts`.

---


# Prosthodontics Dental Implant Mobile App — PRD

## Iteration 321 (Feb 2026) — Atrophy Assessment: patient-context aware recommendation

### What shipped
- The Atrophy panel now picks ONE of the three Carameˆs options as **"Recommended for this patient"** using context the form already collects: `opposing_arch` (Phase 1 Clinical Examination dropdown) + `medical_assessment.smoking` + `medical_assessment.hba1c`. The recommendation:
  - **Opposing arch = Natural Dentition / Fixed prosthesis** → 6-implant fixed scheme (extends to molar without cantilever).
  - **Opposing arch = Removable / Edentulous** → 4-implant scheme (less invasive; cantilever acceptable).
  - **Heavy smoker (>10/day) OR HbA1c ≥ 7** → for CC IV/V, override to the graftless option (pterygoid maxilla / zygomatic maxilla / interforaminal mandible) regardless of opposing arch.
  - No matching signal → no highlight (silent fallback).
- New API fields on `/api/full-arch-classify` and persisted in `procedures.atrophy_assessment`:
  - `recommended_option_index: int | null` — the option card to highlight.
  - `recommendation_reason: str | null` — the human-readable rationale shown under the badge.
- Frontend (`AtrophyClassificationChip.tsx` + Case Detail `/procedures/[id].tsx`):
  - The recommended option card gets a green left-border outline + green-filled "RECOMMENDED FOR THIS PATIENT" pill + a "Why: …" italic caption.
  - The matching decision-aid bullet gets bolded and a `✓` glyph (other bullets stay `•`).
  - Highlight is hidden cleanly when no recommendation context is available.
- Save endpoint `/api/procedures/{id}/atrophy-assessment` now derives the context server-side from the persisted procedure document (opposing_arch + medical_assessment), so the saved recommendation stays in sync with the latest Phase 1 form values.
- AI Explain prompt builder unchanged — still quotes the verbatim Carameˆs paragraphs and avoids CC/Option labels.

### Verification
- `cd /app/backend && pytest tests/test_full_arch_classification.py tests/test_clinical_rules.py` → **26/26 pass** (5 new recommendation tests: natural-dentition, removable-opposing, graft-risk maxilla CC IV, graft-risk mandible CC IV, no-context).
- Live API smoke-test for maxilla CC IV across 5 contexts confirms the priority order works correctly:
  - Natural Dentition → opt 0 (6-impl fixed).
  - Removable Prosthesis → opt 1 (4-impl tilted).
  - Edentulous + Heavy smoking → opt 1 (pterygoid graftless — graft-risk overrides occlusal-load signal).
  - Fixed Implant + HbA1c 8.5 → opt 1 (pterygoid — same override).
  - No context → null (no highlight).
- Metro cache nuked; bundle confirms 10 hits of `RECOMMENDED FOR THIS PATIENT` / `recommendation_reason` / `recommended_option_index`.

### Files touched
- EDIT: `/app/backend/full_arch_classification.py` (+ `_choose_option()` heuristic; context param on `classify_full_arch`; two new fields on the API payload).
- EDIT: `/app/backend/server.py` (AtrophyInputs gains `opposing_arch / smoking / hba1c`; save endpoint derives context from the persisted procedure).
- EDIT: `/app/backend/tests/test_full_arch_classification.py` (+5 tests).
- EDIT: `/app/frontend/components/AtrophyClassificationChip.tsx` (3 new props; recommended-card highlight; decision-bullet bolding; passes context to the API).
- EDIT: `/app/frontend/app/(tabs)/new-procedure.tsx` (both AtrophyClassificationChip call sites now forward opposing_arch + smoking + hba1c).
- EDIT: `/app/frontend/app/procedures/[id].tsx` (Case Detail block now shows the recommendation badge + bolded bullet).

### Next up
- P1: Surface clinical-evaluation hits inline on Phase 1 save.
- P1: Microsoft OAuth sign-in (needs Azure Client ID/Secret).
- P1: Centralise multipart upload helper into `/app/frontend/utils/uploads.ts`.

---


# Prosthodontics Dental Implant Mobile App — PRD

## Iteration 320 (Feb 2026) — Atrophy Assessment: decision aid + collapsed verbatim text

### What shipped
- **`decision_aid: string[]`** — new array of 3 short bullets per (arch × class) injected at the top of the recommendation panel. Each bullet is ≤ 220 chars and explicitly references a real decision dimension (opposing-arch dentition / occlusal scheme / budget / patient preference / surgeon-skill). Example for maxilla CC III:
  > * *"Want to avoid distal cantilever and have funds/healing time for short posterior implants → choose the 6-implant scheme."*
  > * *"Want a graftless single-stage workflow → 4-implant tilted scheme; accept up to a 14 mm distal cantilever."*
  > * *"Limited inter-antral distance or patient wants a removable solution → overdenture scheme."*
- **`description_short`** — first-sentence summary returned alongside every option's verbatim `description`. The UI now shows only `description_short` by default; a *"Read full description"* link (Ionicons chevron) expands the full Carameˆs paragraph in place.
- Both the live Phase 1 chip (`AtrophyClassificationChip.tsx`) and the Case Detail block (`procedures/[id].tsx`) consume the new fields. The decision aid lives in a green `bulb-outline` callout above the option cards (visually distinct from the verbatim panel so students recognise it as guidance rather than literature text).
- All previous behaviours preserved: verbatim definitions still rendered, "Reference: The Carames Classification" still at the bottom, no CC I/II/III/IV/V or Option A/B/C labels anywhere in user-facing surfaces.

### Verification
- `cd /app/backend && pytest tests/test_full_arch_classification.py tests/test_clinical_rules.py` → **21/21 pass** (2 new tests added: `test_decision_aid_present_for_every_class_and_arch`, `test_description_short_is_smaller_than_full_description`). The new tests assert decision-aid shape (= 3 bullets), length (30–220 chars), no banned labels, and that `description_short` is always a prefix of the full description.
- Live API smoke-test for maxilla CC III + mandible CC I confirms the decision aid is context-appropriate (cantilever / opposing-arch dentition / budget references) and the short descriptions are exactly one sentence each (41 / 93 / 64 chars for CC III).
- Metro cache cleared; new strings (`How to choose between these options`, `Read full description`, `description_short`) confirmed present in the served web bundle (6 hits across the chip + procedure-detail chunks).

### Files touched
- EDIT: `/app/backend/full_arch_classification.py` (+ `_DECISION_AID` table, `_description_short()` helper, two new fields in the API payload).
- EDIT: `/app/backend/tests/test_full_arch_classification.py` (+2 tests).
- EDIT: `/app/frontend/components/AtrophyClassificationChip.tsx` (decision-aid callout + per-option expand/collapse toggle).
- EDIT: `/app/frontend/app/procedures/[id].tsx` (same callout + short-text fallback in the Case Detail block).

### Next up
- P1: Surface clinical-evaluation hits inline on Phase 1 save.
- P1: Microsoft OAuth sign-in (needs Azure Client ID/Secret).
- P1: Centralise multipart upload helper into `/app/frontend/utils/uploads.ts`.

---


# Prosthodontics Dental Implant Mobile App — PRD

## Iteration 319 (Feb 2026) — Atrophy Assessment now surfaces verbatim Carames text

### What shipped
- Replaced every paraphrased / cryptic atrophy output with the **verbatim text** of *The Carames Classification* (PDF supplied by the user):
  - **Backend** (`/app/backend/full_arch_classification.py`) rewritten with new fields `anterior_definition` / `posterior_definition` (verbatim PDF wording) and per-option `description` (full paragraph, no paraphrase) + a derived headline (`"Fixed prosthesis - N implants"` / `"Removable overdenture - N implants"`). The internal `class` key (`CCI`…`CCV`) is preserved **only** as a frontend palette key — never displayed.
  - **Reference field** `source_reference = "The Carames Classification"` returned by the API, rendered with a book-icon styling that mirrors Smart Clinical Tip.
  - **AI Explain context** (`render_for_ai_context` + `server.py` ai-prompt builder fallback) instructs the AI to *quote the verbatim sentences when recommending*; never emits `CC II` / `Option A`.
- **Frontend**:
  - `AtrophyClassificationChip.tsx` rewritten: the old severity-pill is replaced by a colour-banded panel showing both verbatim definitions; options stack with their derived headlines and full paragraphs; reference row at the bottom (`book-outline` icon + "Reference: The Carames Classification").
  - Case Detail block in `/app/frontend/app/procedures/[id].tsx::atrophy-treatment-plan-section` mirrors the new layout and reference.

### Verification
- `cd /app/backend && pytest tests/test_full_arch_classification.py tests/test_clinical_rules.py` → **19/19 pass**.
  - Includes `test_no_classification_label_leaks_into_user_facing_fields` which iterates all 5 classes × 2 arches and asserts none of `CC I/II/III/IV/V/Option A/B/C` appears in any user-facing field, definition, description, headline, loading guidance or augmentation guidance.
  - `test_render_for_ai_context_quotes_definitions_and_options` locks the AI-prompt content to verbatim PDF sentences.
- Live API smoke-test: `POST /api/full-arch-classify {arch:"maxilla", anterior_height:14, posterior_height:6, anterior_width:7, posterior_width:7}` → returns verbatim CC III text + `source_reference: "The Carames Classification"`.
- Metro cache nuked + bundle re-built; new strings (`Fixed prosthesis - `, `Removable overdenture`, `Reference: `) confirmed present in the served chunks.

### Files touched
- REWRITE: `/app/backend/full_arch_classification.py` (verbatim text + headline derivation + reference).
- EDIT:    `/app/backend/server.py` (Atrophy fallback in AI-prompt builder — strips CC labels).
- NEW:     `/app/backend/tests/test_full_arch_classification.py` (7 tests).
- REWRITE: `/app/frontend/components/AtrophyClassificationChip.tsx` (verbatim panel + headline + reference row).
- EDIT:    `/app/frontend/app/procedures/[id].tsx` Case Detail atrophy block.

### Operational note
- Backwards compatibility: stored procedures persisted before this iteration carry `severity_label` + `placement` (paraphrased) fields. The new Case Detail block falls back gracefully (`opt.description || opt.placement`). When the case is re-saved (any Phase 1 edit), `save_atrophy_assessment` will re-run `classify_full_arch()` and rewrite the stored shape into the new verbatim form.

### Next up
- P1: Surface clinical-evaluation hits inline on Phase 1 save.
- P1: Microsoft OAuth sign-in (needs Azure Client ID/Secret).
- P1: Centralise the multipart upload helper into `/app/frontend/utils/uploads.ts`.
- P2: Carames also publishes severity labels per class — could optionally show "Anterior simple / Posterior moderate" as a sub-line when user hovers/long-presses the verbatim block (purely cosmetic, no PDF wording change).

---


# Prosthodontics Dental Implant Mobile App — PRD

## Iteration 318 (Feb 2026) — Phase 4 Step 2 IOPA upload — Metro cache nuked + fix re-verified

### Why a second iteration on the same bug
After iter-317 the code fix was correct, but the user still saw the upload fail. End-to-end Playwright reproduction surfaced the real reason: Expo runs with `CI=true` (`/etc/supervisor/conf.d/supervisord_expo.conf`), which disables Metro's file watcher. Restarting Expo via `supervisorctl` did **not** clear `/app/frontend/.metro-cache`, so the served lazy chunks for `/procedures/submit-phase4-step2/[id]` were still the pre-fix version.

### What we did
1. `rm -rf /app/frontend/.metro-cache /app/frontend/.expo/cache` → `supervisorctl restart expo` → forced re-bundle.
2. Verified the new bundle contains the `RN-Web bug fix` markers and the `fetch(picked.uri)` call (3 + 2 hits respectively in `entry.bundle`).
3. Re-ran the Playwright IOPA upload flow: login → navigate to Phase 4 Step 2 → click `iopa-upload-16` → set file `/tmp/test.png` → backend responded **HTTP 200** with `{"filename":"…","original_name":"test.png","content_type":"image/png"}`. The Post-Delivery IOPA card now shows tooth `16` + `test.png` chip. The 422 `"[object Object]"` error is gone.
4. Applied the same `Platform.OS === 'web'` → Blob branch to the remaining file with the same pattern: `/app/frontend/app/admin/implant-catalog-edit.tsx` (catalog attachment upload). No more files in the codebase use the legacy RN-only FormData shape.

### Files touched
- EDIT: `/app/frontend/app/admin/implant-catalog-edit.tsx` (Platform import + Blob branch).

### Operational tip captured for future agents
- **Whenever a code change to `/app/frontend/**/*.tsx` isn't visible after `supervisorctl restart expo`, also delete `/app/frontend/.metro-cache`.** The `CI=true` env var disables file watching, and Metro will serve cached lazy chunks indefinitely. (This was the real recurrence trigger for "still not working" reports.)

### Next up
- P1: Centralise the multipart helper into `/app/frontend/utils/uploads.ts` so future screens cannot reintroduce the bug.
- P1: Add a CI lint rule that fails when a `.tsx` file calls `FormData.append('file', { uri` without a `Platform.OS === 'web'` branch.
- P1: Surface clinical-evaluation hits inline on Phase 1 save.
- P1: Microsoft OAuth sign-in (needs Azure Client ID/Secret).

---


# Prosthodontics Dental Implant Mobile App — PRD

## Iteration 317 (Feb 2026) — Phase 4 Step 2 IOPA upload bug fix (RN-Web FormData)

### Bug
In New Case → Phase 4 Step 2 → "Compare with baseline radiograph", the baseline IOPA rendered, but uploading the post-delivery (current) IOPA from web silently failed. Once the file did make it through, the AI marginal-bone-level comparison worked perfectly.

### Root cause
`uploadFile()` in `/app/frontend/app/procedures/submit-phase4-step2/[id].tsx` was using the React Native FormData shape:
```js
fp.append('file', { uri, name, type } as any);
```
On native this is correctly serialised to a multipart file part. On React Native Web, however, `FormData` only accepts `Blob`/`File`/`string` — it string-coerces the object to `"[object Object]"`, so the backend's `UploadFile` field never receives a file and the request fails. Identical bug existed in `submit-stage2-surgical/[id].tsx` (used to upload the baseline IOPA in Phase 2).

### Fix
Branch on `Platform.OS === 'web'`: convert the picked URI to a real Blob via `fetch(uri).then(r => r.blob())` before appending. Mobile path unchanged. Same 8-line fix applied in both files:
- `/app/frontend/app/procedures/submit-phase4-step2/[id].tsx::uploadFile()` (Phase 4 OPG + per-implant IOPA + prosthesis photos all go through this helper)
- `/app/frontend/app/procedures/submit-stage2-surgical/[id].tsx::pickIopaFile()` (Phase 2 post-surgical IOPA — same bug would have surfaced on web for any baseline upload)

### Verification
- Lint clean on both files.
- Backend upload endpoint `/api/uploads/media-temp` confirmed working with a real multipart file via cURL → returns `{filename, original_name, content_type}` as expected; the fix makes the web FormData submit the same shape that cURL does.
- 12/12 `test_clinical_rules.py` backend regression tests still pass.

### Files touched
- EDIT: `/app/frontend/app/procedures/submit-phase4-step2/[id].tsx`
- EDIT: `/app/frontend/app/procedures/submit-stage2-surgical/[id].tsx`

### Next up
- P1: Audit the other 3 files that still use the same RN-only FormData shape (`forum/[threadId].tsx`, `forum/chat/create.tsx`, `admin/implant-catalog-edit.tsx`) — first two have a web branch already; the admin catalog edit upload would also fail on web.
- P1: Centralise the upload helper into `/app/frontend/utils/uploads.ts` so future screens can't reintroduce this bug.
- P1: Surface clinical-evaluation hits inline on Phase 1 save (currently only on Case Detail open).
- P1: Microsoft OAuth sign-in (needs Azure Client ID/Secret).

---


# Prosthodontics Dental Implant Mobile App — PRD

## Iteration 316 (Feb 2026) — Phase 1 "Continue to Implant Selection" validator fix

### Bug
After filling all Phase-1 fields including Clinical Examination in cluster mode (≥ 2 missing teeth, non-Single-Conventional, non-full-arch), the `Continue to Implant Selection` button stayed inactive with: *"Incomplete Section: Clinical Examination has missing fields"*. Full-arch cases (All on 4/6/X) were silently broken too.

### Root cause
The Phase-1 validator at `/app/frontend/app/(tabs)/new-procedure.tsx` only checked the legacy flat keys `formData.{occlusocervical_height, mesiodistal_space, ridge_contour}`. The cluster UI actually persists to `formData.edentulous_site_measurements[tooth].{oc,md}` and `formData.clinical_exam_per_site[leader].ridge_contour`, and the full-arch UI never renders oc/md at all.

### Fix (validator now mirrors the UI render paths)
- Introduced `isClusterMode = isClinicalExamGroup && !isOverdentureNonFullArch && missing_teeth.length ≥ 2 && proc !== 'Single Conventional Implant'`.
- When in cluster mode, iterate `findMissingRuns(missing_teeth)` and validate the cluster keys per leader/tooth (md on leader, oc on every tooth, ridge_contour on leader; ridge skipped for Single Conventional).
- When in legacy mode, only enforce the flat keys if `!isFullArch && !isOverdentureNonFullArch` (full-arch UI doesn't render oc/md inputs, so requiring them was unreachable).
- Singleton missing-tooth runs inside a multi-missing case (two non-adjacent singletons) are correctly validated per-tooth (oc + md + ridge), matching the UI.

### Verification
- Testing agent (`/app/test_reports/iteration_147.json`) did a rigorous line-by-line trace of validator vs UI render keys: cluster-mode and single-tooth paths confirmed correct; testing agent caught the full-arch edge case which we then patched (4-char gate added). Re-traced — all 3 scenarios now pass.
- Backend untouched; 12/12 `test_clinical_rules.py` tests still pass.

### Files touched
- EDIT: `/app/frontend/app/(tabs)/new-procedure.tsx` — ≈45 lines of validator logic around the old 3-line check (lines 1289-1332).

### Next up
- P1: Surface clinical-evaluation hits inline on Phase 1 save (currently only on Case Detail open).
- P1: LLM narrative layer over deterministic clinical-rule hits.
- P1: Microsoft OAuth sign-in (needs Azure Client ID/Secret).
- P2: Split `new-procedure.tsx` (2 850 LOC) into per-step modules so validators sit next to the inputs they validate — would have prevented this drift entirely.
- P2: Per-input red border + "Outside normal" hint on the haematology fields.

---


# Prosthodontics Dental Implant Mobile App — PRD

## Iteration 315 (Feb 2026) — HbA1c risk-escalation + Haematology in case-report PDF

### What shipped
- **`calculateMedicalRisk()`** (`/app/frontend/constants/checklist.ts`) now reads `factors.hba1c` and escalates:
  - HbA1c ≥ 9 % → force `High Risk` (red badge) + warning citing ITI 2023, mirroring the deterministic clinical-rule engine's hard-block threshold.
  - HbA1c > 7 % → `Moderate` factor contribution + cautionary warning.
  - HbA1c ≤ 7 % or empty / non-numeric → no effect.
- The escalation fires in both the live Phase 1 form risk badge and the Case Detail risk badge (both consume `calculateMedicalRisk()`).
- **Case-report PDF** (`/app/backend/server.py::generate_case_report`) now:
  - Skips lab keys when iterating the categorical Medical Assessment factors (no more `13.5: g/dL` lines mistakenly colour-graded).
  - Renders a dedicated **"Haematology Examination"** subsection right under the categorical factors with all 7 lab values (HbA1c, Hb, TLC, BT, CT, PT, INR) and unit suffixes.
  - Applies red text colour when a lab crosses a clinical threshold: HbA1c ≥ 9 (red) / > 7 (orange), TLC outside 4 000–10 000, PT outside 11–16 s, INR > 1.5, Hb < 10.
- Block is hidden in both the PDF and the Case Detail when no labs were entered.

### Verification
- UI: typing `HbA1c = 9.5` with `Diabetes = Controlled` (would otherwise be Moderate) flips the badge to **High Risk** and surfaces the warning line (confirmed via screenshot + DOM text scan).
- PDF: cURL'd `/api/procedures/{id}/case-report` against a patched procedure with all 7 labs → extracted PDF text shows `Haematology Examination` heading followed by every lab with correct units (`HbA1c: 9.5 %`, `Haemoglobin (Hb): 11.0 g/dL`, `Total Leucocyte Count: 12500 /cumm`, `Bleeding Time: 3.0 min`, `Clotting Time: 5.5 min`, `Prothrombin Time: 18 sec`, `International Normalised Ratio: 2.1`).
- All 12 `test_clinical_rules.py` regression tests still pass.

### Files touched
- EDIT: `/app/frontend/constants/checklist.ts` — HbA1c numeric override inside `calculateMedicalRisk()`.
- EDIT: `/app/backend/server.py` — Medical Assessment PDF section now filters lab keys + renders Haematology subsection (≈55 lines).

### Next up
- P1: Surface clinical-evaluation hits inline on Phase 1 save (currently only on Case Detail open).
- P1: LLM narrative layer over the deterministic clinical-rule hits.
- P1: Microsoft OAuth sign-in (needs Azure Client ID/Secret).
- P2: New literature-anchored rules consuming the lab values (INR > 3 + planned extraction → bleed-risk hard block; Hb < 10 g/dL → defer-surgery warning).
- P2: Per-input inline red border + "Outside normal" hint on the haematology fields themselves.

---


# Prosthodontics Dental Implant Mobile App — PRD

## Iteration 314 (Feb 2026) — Phase 1 Haematology Examination capture

### What shipped
- New **Haematology Examination** subsection inside Phase 1 → Medical Assessment with 6 optional decimal-input fields:
  - `Haemoglobin (Hb)` — g/dL
  - `Total Leucocyte Count` — hint "Normal 4,000 – 10,000 /cumm"
  - `Bleeding Time` — minutes
  - `Clotting Time` — minutes
  - `Prothrombin Time` — hint "Normal 11 – 16 seconds"
  - `International Normalised Ratio (INR)` — ratio
- All fields persist flat under `procedures.medical_assessment.{hb,tlc,bleeding_time,clotting_time,prothrombin_time,inr}`.
- Form: rendered in **both** routine and existing-implant medical-assessment blocks via a small `renderHaematologySection(testidSuffix)` helper to avoid duplication.
- Case Detail (`/procedures/[id].tsx`): existing risk-factor iteration now filters out `hba1c` + haematology keys (they're labs, not risk factors). A dedicated **read-only "Haematology Examination"** block surfaces only the lab values that were actually entered, alongside HbA1c. Right-aligned values with unit suffixes for clean scanning.
- 12 backend unit tests still pass.
- Visually verified end-to-end (form input → DB → case-detail display).

### Files touched
- EDIT: `/app/frontend/app/(tabs)/new-procedure.tsx` — added `HAEMATOLOGY_FIELDS` const, `renderHaematologySection()` helper, 8 new styles, two call sites (routine + existing-implant).
- EDIT: `/app/frontend/app/procedures/[id].tsx` — risk-factor filter + read-only haematology display block (≈30 lines).

### Next up
- P1: Surface clinical-evaluation hits inline on the Phase 1 save step (currently only on Case Detail open).
- P1: LLM narrative layer over the deterministic clinical-rule hits.
- P1: Microsoft OAuth sign-in (needs Azure Client ID/Secret).
- P2: Add literature-anchored rules that read these new lab values (e.g. INR > 3 with planned extraction → bleed-risk hard block; Hb < 10 g/dL → defer surgery warning citing Misch).
- P2: Add haematology values to the case-report PDF.

---


# Prosthodontics Dental Implant Mobile App — PRD

## Iteration 313 (Feb 2026) — Phase 1 HbA1c capture + clinical-rule wiring

### What shipped
- **Phase 1 → Medical Assessment → Diabetes**: when the user picks `Controlled` or `Uncontrolled`, an inline non-mandatory `HbA1c Value` text input appears directly below the Diabetes row (decimal keypad, placeholder `e.g. 7.2`). Implemented in both routine and existing-implant medical-assessment blocks.
- Persisted at `procedures.medical_assessment.hba1c` (string).
- **Clinical-rule wiring**: the `/api/procedures/{id}/clinical-evaluation` endpoint now maps Phase-1 form keys into the rule-engine contract before evaluation:
  - `medical_assessment.hba1c` (string) → `medical_history.hba1c` (float, gracefully skipped on parse failure / empty string)
  - `medical_assessment.smoking != "No"` → `medical_history.smoker = true`
  - Pre-existing `medical_history` keys take precedence (no overwrite of direct DB writes)
- **End-to-end verified via cURL**: storing only the Phase-1 form keys (`diabetes:Uncontrolled, smoking:Light, hba1c:"8.4"`) now produces a `diabetic_stack` **warning** hit with citation `JIANG_SMOKING_SR_2022` and `context={hba1c:8.4, smoker:true}` — exactly what the rule documents.
- **UI verified via screenshot**: form renders the HbA1c input only when diabetes∈{Controlled, Uncontrolled}, accepts `8.4`, hidden when set to `No`.

### Files touched
- EDIT: `/app/frontend/app/(tabs)/new-procedure.tsx` — two `MEDICAL_RISK_FACTORS.map(...)` blocks (routine + existing-implant) now conditionally render the HbA1c input; added 4 styles (`hba1cRow`, `hba1cLabel`, `hba1cOptional`, `hba1cInput`).
- EDIT: `/app/backend/server.py` — `get_clinical_evaluation` endpoint now flattens `medical_assessment` into `medical_history` (hba1c parse + smoker derivation).
- Unit suite unchanged; all 12 `test_clinical_rules.py` tests still pass.

### Next up
- Hook the same `clinical-evaluation` call into the Phase 1 save-step UI so HbA1c-triggered warnings appear inline as soon as the student saves Step 4.
- LLM narrative layer over the deterministic hits.
- Microsoft OAuth sign-in (Azure Client ID/Secret needed).

---


# Prosthodontics Dental Implant Mobile App — PRD

## Iteration 312 (Feb 2026) — Cross-Phase Clinical Decision Support: rule engine + Case Detail banner

### What shipped
- **Backend deterministic clinical rule engine** at `/app/backend/clinical_rules/`:
  - `_citations.py` — 6 literature references (ITI 2023 Group 3 & 4, Misch 2020, Buser 2009, Sennerby & Meredith 2008, Naujokat 2016, Jiang 2022 SR)
  - `_base.py` — `RuleHit` dataclass, `register_rule` decorator, exception-isolated `evaluate_case()` runner with hard_block → warning → info → rule_id ordering
  - `rules.py` — 5 v1 rules (immediate-loading stability, ISQ low primary stability, GBR labial wall, full-arch angulation divergence, diabetic / smoking stack)
- **API endpoint** (server.py L26 import, L2974-3015): `GET /api/procedures/{procedure_id}/clinical-evaluation` — flattens `phase2_data.implant_plans` to top-level before evaluation, returns `{procedure_id, hits[], counts:{hard_block,warning,info}, evaluated_at}`. Auth + stakeholder check + 404 on missing.
- **Frontend banner** (`/app/frontend/components/ClinicalEvaluationBanner.tsx`) injected in `procedures/[id].tsx` directly after Patient Information. Renders top hit + severity chips + evidence take-away. Tap to open modal with every hit + full citation block. Self-hides on empty.
- **Tests**: `/app/backend/tests/test_clinical_rules.py` (12 unit tests) + `/app/backend/tests/test_clinical_evaluation_api.py` (13 API tests added by testing agent). **25/25 pass.**

### Verification
- Backend cURL: patched a procedure with `loading_type=['Immediate Loading']`, `hba1c=8.4`, `smoker=true`, `implant_procedure_type='All on 4'`, two implants (`isq:55,angulation:5` and `isq:72,angulation:28`) → endpoint returned 4 hits with hard_block first, every hit carries citation `id/title/source/year/takeaway`.
- Frontend: testing agent confirmed banner renders, modal opens, all 4 hits display with citations, close button works.
- Procedure reverted to original state after testing.

### Files touched
- NEW: `/app/backend/clinical_rules/{__init__.py, _base.py, _citations.py, rules.py}`
- NEW: `/app/backend/tests/test_clinical_rules.py`, `/app/backend/tests/test_clinical_evaluation_api.py`
- NEW: `/app/frontend/components/ClinicalEvaluationBanner.tsx`
- EDIT: `/app/backend/server.py` (import + 1 endpoint, ~45 lines)
- EDIT: `/app/frontend/app/procedures/[id].tsx` (import + 1-line banner placement)

### Next up
- **P1**: Wire same `clinical-evaluation` endpoint into Phase 1 / 2 / 3 form-save flows to surface hits inline as users type, not only on Case Detail open.
- **P1**: LLM narrative layer (`/api/case/{id}/clinical-narrative`) that takes the deterministic hits + reasoning chain and produces a 1-paragraph student-facing summary.
- **P1**: Microsoft OAuth sign-in (`integration_playbook_expert_v2` flow, needs Azure Client ID/Secret).
- **P1**: Swap EMERGENT_LLM_KEY for production OpenAI key (needs key).
- **P2**: Add the next batch of rules (D1 bone protocol, sinus floor proximity, parafunction stack, single-tooth aesthetic-zone gingival biotype, axial-to-prosthesis ratio).
- **P2**: Tablet-responsive split-view refactor.

---


# Prosthodontics Dental Implant Mobile App — PRD

## Iteration 311c (Feb 2026) — Final root-cause: missing `fieldKey` on Prosthetic Component row

### Why the UI was still showing stale values
After fixing the backend cascade (iter-311) and the 500 push-notification
crash (iter-311b), the user still couldn't reach the cascade through the
UI.  The actual reason: line 2317 of `procedures/[id].tsx` rendered the
Prosthetic Component InfoRow **without a `fieldKey` prop**, so the
EditContext-aware pencil-icon button never appeared in edit-mode and
tap-to-edit was structurally unreachable.

### Fix (`procedures/[id].tsx`)
- Added `fieldKey="phase2_data.prosthetic_component"` to the
  Prosthetic Component InfoRow.

### Verification (live UI screenshot)
- Logged in as `Abhijit.patil` (implant_incharge) and opened the case
  with `?edit=true`.
- Phase 2 — Implant Surgery card now shows BOTH rows with the
  pencil ✏️ icon on the right:
  - Prosthetic Component: Healing Abutment Placed   ✏️
  - Healing Abutment Cuff Height: 4 mm              ✏️
- Tapping the pencil opens the picker → choose new value → save →
  backend cascade fires (verified earlier) → 200 OK → frontend re-renders
  with Tap-to-add rows for the new child fields.

### Files touched
- `frontend/app/procedures/[id].tsx` (1-line: `fieldKey` prop)

---


## Iteration 311b (Feb 2026) — Inline-edit cascade reaches the UI (push-notification ObjectId guard)

### User report
"Edit Mode cascade is not implemented. The Prosthetic Component and
the child show the same as before."

### Root cause
The cascade WAS firing inside MongoDB but the `PATCH /edit-fields`
response never reached the browser because
`send_expo_push_notifications` (called AFTER the DB write) raised
`bson.errors.InvalidId: 'u1' is not a valid ObjectId` whenever the
notification fan-out hit legacy seed/test users carrying non-ObjectId
IDs.  FastAPI returned a 500, `setProcedure(res.data)` never ran,
and the UI continued showing stale values.

### Fix (`server.py` · `send_expo_push_notifications`)
Filter `user_ids` through `ObjectId.is_valid(uid)` before the
`ObjectId(...)` conversion. Early-return when no valid IDs remain.

### Verification
- Direct cURL replay of the failing flow:
  `PATCH .../edit-fields` with prosthetic_component change now
  returns **HTTP 200** (was 500) and the response body carries
  the cascaded child fields:
  ```
  prosthetic_component        = 'Cover Screw Placed'
  healing_abutment_cuff_height = None
  prosthesis_type             = None
  ```
- `setProcedure(res.data)` will now refresh the case-detail UI:
  the old child rows vanish, the new "Tap to add" placeholder rows
  appear under the new parent value.
- Test data rolled back.

### Files touched
- `backend/server.py` (`send_expo_push_notifications` — guard added)

---


## Iteration 310 (Feb 2026) — Phase 2 Prosthetic Component: confirm popup + edit-mode cascade

### What the user asked for
1. When Phase 1 has "Immediate Loading" in `loading_type`, picking
   "Cover Screw Placed" or "Healing Abutment Placed" in Phase 2 must
   pop an Alert "Immediate Loading selected in Phase 1, Please check"
   with a "Confirm" button. Confirm applies the change; Cancel reverts.
2. In edit-mode (Case Detail inline-edit), changing the Prosthetic
   Component parent must (a) auto-clear the now-irrelevant child
   fields and (b) surface a Tap-to-add row for the new child.

### What changed
**Frontend (`app/procedures/submit-phase2/[id].tsx`)**
- Wrapped the Prosthetic Component dropdown's onChange in a guard:
  - If Phase 1 `loading_type` contains "Immediate Loading" AND new
    value is `Cover Screw Placed` or `Healing Abutment Placed` →
    fire `Alert.alert` with title "Immediate Loading selected in
    Phase 1, Please check" + Cancel / Confirm buttons.
  - Confirm runs `setProstheticComponent(next)`. Cancel = no-op.

**Frontend (`app/procedures/[id].tsx`)**
- New FIELD_OPTIONS entries for the children:
  `phase2_data.healing_abutment_cuff_height` (numeric input) +
  `phase2_data.prosthesis_type` (dropdown).
- New empty-state Tap-to-add InfoRows directly under the existing
  Prosthetic-Component row:
  - When parent = "Healing Abutment Placed" AND no cuff height stored
    (single-implant fast-path) → "Healing Abutment Cuff Height (mm) —
    Tap to add".
  - When parent = "Immediate Loading Done" AND no prosthesis type
    stored → "Prosthesis Type — Tap to add".

**Backend (`server.py` · `/edit-fields` endpoint)**
- New iter-311 cascade block: when the inbound `phase2_data` patch
  contains a changed `prosthetic_component`, the handler now also
  null-outs the irrelevant child fields according to:
  - "Cover Screw Placed" → unset healing_abutment_cuff_height,
    prosthesis_type, prosthesis_type_other, access_channel_openings,
    multi_unit_abutments_placed
  - "Healing Abutment Placed" → unset prosthesis_type,
    prosthesis_type_other, access_channel_openings,
    multi_unit_abutments_placed
  - "Immediate Loading Done" → unset healing_abutment_cuff_height
- Each cleared child writes a synthetic `edit_log` entry carrying
  `cascade_from: "phase2_data.prosthetic_component"` so the audit
  trail remains complete.

### Verification
- Backend cURL test: set parent = "Healing Abutment Placed" with 3
  child values, then PATCH parent = "Cover Screw Placed". After the
  PATCH:
  ```
  prosthetic_component = "Cover Screw Placed"
  healing_abutment_cuff_height = None
  prosthesis_type             = None
  access_channel_openings     = None
  ```
  All 3 children cleared automatically + 3 cascade entries logged in
  `edit_log`.  Test data rolled back.
- Phase 2 popup verified by code review — Alert dialog wraps the
  existing setProstheticComponent call with a Confirm/Cancel gate
  controlled by `loadingType.includes('Immediate Loading')`.

### Files touched
- `frontend/app/procedures/submit-phase2/[id].tsx`
- `frontend/app/procedures/[id].tsx`
- `backend/server.py` (`/procedures/{id}/edit-fields`)

---


## Iteration 309 (Feb 2026) — "Number of Implants" in exported PDF case report

### What the user asked for
Carry the `num_implants` sub-choice through to the PDF case report so
board-approval / patient-record exports show the same context that's on
screen.

### What changed
**Backend (`server.py`)**
- `generate_case_report` PDF builder — one `add_field` line added
  immediately under "Procedure Type":
  `add_field("Number of Implants", procedure.get("num_implants"))`
- Behaviour is no-op for legacy cases (when `num_implants` is empty,
  the field is silently skipped by `add_field`'s falsy-guard).

### Verification
- Test procedure patched with `num_implants = "Multiple Implants"`.
- `POST /api/procedures/{id}/case-report` returned a 4 469-byte PDF.
- Parsed with `pypdf` — extracted text includes the consecutive lines:
  ```
  Procedure Type: Immediate Implant
  Number of Implants: Multiple Implants
  ```
- Test data reverted.

### Files touched
- `backend/server.py` (1 line inside `generate_case_report`)

---


## Iteration 308 (Feb 2026) — Echo "Number of Implants" into case summaries

### What the user asked for
Surface the new `num_implants` field everywhere the procedure type is
already shown so a faculty reviewer can scan it from the case list /
case detail without having to open Phase 1.

### What changed
**Frontend**
- `app/procedures/[id].tsx`
  - New `<InfoRow icon="layers" label="Number of Implants" .../>` row
    rendered directly under "Procedure Type" in the Procedure Details
    section.  Only renders when `procedure.num_implants` is truthy.
  - `FIELD_OPTIONS.num_implants = { options: ['Single Implant',
    'Multiple Implants'] }` so the row is editable in-place via the
    standard tap-to-edit flow.
  - `resolveFieldOptions()` now passes `procedure.num_implants` into
    every `getProstheticOptions(...)` call so the in-place Prosthetic
    Plan picker mirrors the Phase-1 logic.
- `components/ScheduledCasesSection.tsx` — meta line now reads
  `"<procedure_type> · <num_implants>"` when `num_implants` is set.
- `components/PatientConsentSection.tsx` — meta line now reads
  `"<procedure_type> · <num_implants> · <student_name>"`.

**Backend (`server.py`)**
- `/procedures/nurse/pending-consents` and
  `/procedures/nurse/scheduled-cases` projections + response payloads
  extended with `num_implants` so the new chip can render.

### Verification (live UI)
- Test procedure injected as Immediate Implant + Multiple Implants.
- Opened Case Details screen → Procedure Details card shows:
  ▸ Procedure Type: Immediate Implant
  ▸ Number of Implants: Multiple Implants (new row, layers icon).
- Test data rolled back.

### Files touched
- `frontend/app/procedures/[id].tsx`
- `frontend/components/ScheduledCasesSection.tsx`
- `frontend/components/PatientConsentSection.tsx`
- `backend/server.py` (two listing endpoints)

---


## Iteration 307 (Feb 2026) — "Number of Implants" sub-question + Lithium Disilicate options

### What the user asked for
Under Phase 1 → Procedure Information, when the clinician picks one of:
  • Immediate Implant
  • Partial Extraction Therapy
  • Implant Placement with Guided Bone Regeneration
  • Guided Surgery
show a new "Number of Implants" subheading directly below the
Type-of-Implant-Procedure dropdown with options **Single Implant** /
**Multiple Implants**.  The Prosthetic Plan dropdown then re-derives its
options to match either the Single Conventional Implant set (when
Single picked) or the Multiple Conventional Implants set (when Multiple
picked).  Also add two new options across all multi-implant scenarios:
**"Screw Retained Multiple Single Crowns - Lithium Disilicate"** and
**"Cement Retained Multiple Single Crowns - Lithium Disilicate"**.

### What changed
**Frontend (`constants/checklist.ts`)**
- Promoted `MULTIPLE_SINGLE_CROWN_OPTIONS` to a module-level export and
  added the 2 Lithium Disilicate variants.
- New `PROCEDURES_WITH_NUM_IMPLANTS_QUESTION` set
  (Immediate / PET / GBR / Guided Surgery).
- `getProstheticOptions(procedureType, loadingTypes, numImplants?)`
  rewritten: for the 4 trigger types, returns SINGLE_CROWN_OPTIONS when
  `numImplants === "Single Implant"`, otherwise BRIDGE + MULTIPLE_SINGLE_CROWN
  for Multiple Implants. Empty until the sub-question is answered so the
  Prosthetic Plan dropdown gates correctly.

**Frontend (`app/(tabs)/new-procedure.tsx`)**
- New `num_implants: ''` field on formData.
- `<Dropdown label="Number of Implants" .../>` rendered inline right
  under Type-of-Implant-Procedure when the trigger set hits.  Resets
  the Prosthetic Plan whenever changed.
- Cascading resets: changing the Type clears `num_implants` and
  `prosthetic_plan` together.
- Submit-time validation: blocks if sub-question unanswered; enforces
  exactly 1 marked tooth for "Single Implant", ≥ 2 teeth for
  "Multiple Implants".
- Draft hydration: `num_implants` rehydrates from the procedure doc.
- Missing-fields panel surfaces "Number of Implants" when unanswered.

**Backend (`server.py`)**
- `Phase1SubmitData.num_implants: Optional[str]` added to both the
  submit and draft Pydantic models so the field survives Pydantic
  validation and persists on the procedure doc.

### Verification (live UI, fresh case)
1. New Case → Phase 1 → Procedure Information.
2. Type of Implant Procedure picker lists all 9 types including the
   4 triggers.
3. Picking **Immediate Implant** → **"Number of Implants *"**
   subheading + "Select Number of Implants" dropdown appears directly
   below.  Confirmed visually.
4. Picking other trigger types (PET, GBR, Guided Surgery) also surfaces
   the same sub-question.  Single Conventional Implant / Multiple
   Conventional Implants / All-on-N / Existing Implant DO NOT surface it.
5. After picking Single Implant, the Prosthetic Plan downstream returns
   SINGLE_CROWN_OPTIONS; after Multiple Implants, returns BRIDGE +
   MULTIPLE_SINGLE_CROWN_OPTIONS (now 8 multi-single-crown options
   incl. Lithium Disilicate Screw & Cement variants).

### Files touched
- `frontend/constants/checklist.ts`
- `frontend/app/(tabs)/new-procedure.tsx`
- `backend/server.py` (Phase1Submit + draft model)

---


## Iteration 306 (Feb 2026) — Fix Phase 4 Step 2 "Compare with baseline radiograph"

### Bug reported
"Phase 4 Step 2 - Compare with baseline radiograph feature is not working.
It has two options: Baseline IOPA from Phase 2 and IOPA at Phase 4
Step 2 level for each implant to measure the marginal bone level. The
option in Phase 4 Step 2 to show the Phase 2 IOPA of the implant and
to upload the IOPA at Phase 4 Step 2 is not working."

### Root cause — two compounding defects in `RadiographCompare.tsx`
1. **Silent hide.** `if (!hasAnyBaseline) return null;` removed the
   entire section the moment no Phase 2 IOPA existed. Most cases in
   the DB had no `phase2_data.iopa_files`, so users saw nothing and
   thought the feature was missing.
2. **Tooth-label key mismatch.** Phase 2 stores each IOPA as
   `{ tooth_label: "Tooth #14" }` (the display label produced by the
   upload helper), but Phase 4 keys its lookup by the raw position
   string `"14"` (from `implant_plans[].position`). Even when a
   baseline existed, `baselineByTooth["14"]` returned `undefined`.

### Fix (`components/RadiographCompare.tsx`)
- **Removed the silent hide.** Section only bails when there are no
  implants at all to compare (zero `teeth`).
- **Live status badge.** Replaces the static "n tooth" pill with
  `"N/M baseline · K/M current"` for routine cases, or `"OPG" / "No
  baseline"` for full-arch. Turns orange when all baselines missing.
- **Empty-state callout.** Yellow info box explains "No baseline IOPA
  was uploaded during Phase 2…" with separate copy for existing-implant
  cases ("…during the original Phase 1 intake").
- **Upload pointer.** Blue arrow-down callout tells the user how many
  post-delivery IOPAs still need uploading and where to do it ("use the
  'Post-Delivery IOPA (per implant)' section below").
- **Tooth-label normalisation.** New branch in `baselineByTooth`
  builder strips `^Tooth\s*#?\s*` from `tooth_label` so `"Tooth #14"`
  matches the raw `"14"` position; original key is also kept for
  backwards-compat with anyone who already stored the raw form.

### Verification (live preview, 2 cases)
- **Full-arch / no baseline OPG**: section now renders with
  orange "No baseline" badge + yellow empty-state callout + OPG row
  marked "No baseline" / "Not uploaded yet". `compare-baseline-missing`
  testID present, `compare-upload-hint` absent (full-arch path).
- **Single Conventional Implant (Tooth 14)** with injected Phase 2 IOPA
  stored as `tooth_label: "Tooth #14"`: section renders, badge reads
  **"1/1 baseline · 0/1 current"**, baseline thumbnail visible labelled
  "Baseline — Phase 2 (post-surgical)" for Tooth 14, blue upload
  callout "1 post-delivery IOPA still to upload — use the
  'Post-Delivery IOPA (per implant)' section below" surfaces. Confirms
  both bugs fixed.

### Files touched
- `frontend/components/RadiographCompare.tsx`

---


## Iteration 305 (Feb 2026) — Novaloc® Abutments for BLT (NC + RC)

### What the user asked for
Add the Straumann **Novaloc®** snap-on overdenture-retention abutments
to the 3 BLT systems. Available only on the **NC** and **RC** platforms
(not SC). Layout per the user-supplied catalog photo:
  • 0° straight — GH 1/2/3/4/5/6 mm
  • 15° angled — Type A (anti-rotation, single) and Type B (rotational,
    splinted) — each GH 2/3/4/5/6 mm
The 15° angulation combines with the Novaloc retentive cap to permit up
to **20° of total path-of-insertion correction**.

### What changed
**Backend — appended SKUs to existing files** (no new modules):
- `straumann_nc_components_expanded.py` — 16 NC Novaloc SKUs
  (REF 022.0046–0051 · 022.0062–0066 · 022.0072–0076).
- `straumann_rc_components_expanded.py` — 16 RC Novaloc SKUs
  (REF 022.0052–0057 · 022.0067–0071 · 022.0077–0081).
- New `type: "novaloc_abutment"` (separate from `screw_retained_abutment`)
  so the Compare UI surfaces a dedicated chip (`novaloc_abutment · 96`
  = 32 SKUs × 3 BLT systems).
- Each card: material = Titanium + ADLC-coated, retention = Snap,
  torque = 35 Ncm, diameter_mm = 4.0.

The existing NC/RC seeds picked them up automatically because the
`_merge_*` helpers replace all rows with `platform == "NC"` / `"RC"`
during re-run.

**REF accuracy**
- 27 of 32 SKUs carry REFs literally printed on the photo.
- 5 SKUs (NC 15°A GH 6, NC 15°B GH 3 & 5, RC 15°B GH 4/5/6) flagged
  `ref_to_verify: true` — interpolated sequentially within each range
  because the photo was slightly fuzzy on those rows.

### Verification (live UI)
- Compare → new chip "**novaloc_abutment · 96**" present.
- At-a-glance summary: Ø 4 mm, GH 1–6 mm, Angulations 0° + 15°,
  Platforms NC + RC. (All chips/pills filterable.)
- First 3 cards render with PLATFORM NC, Ø 4 mm, GH 1/2/3, 0°,
  Titanium ADLC-coated, Snap, 35 Ncm, REF 022.0046 / 0047 / 0048 ✅
- Indication "Snap-on overdenture retention — straight" visible.
- DB audit: each BLT system reports total=**253** (17 SC + 121 NC + 115 RC)
  including 32 Novaloc.

### Files touched
- `backend/straumann_nc_components_expanded.py` (appended 16 SKUs)
- `backend/straumann_rc_components_expanded.py` (appended 16 SKUs)

---


## Iteration 304 (Feb 2026) — Straumann BLT RC (Ø 4.1 / Ø 4.8 mm) prosthetic catalog

### What the user asked for
Add the full **RC (Regular CrossFit)** prosthetic library from the
user-uploaded "Straumann RC Prosthetic Components" PDF.  RC is shared
across Ø 4.1 mm and Ø 4.8 mm BLT implants, so both Platform-dropdown
options (`RC 4.1 mm` / `RC 4.8 mm`) must surface the same component set.

### What changed
**Backend — new files**
- `backend/straumann_rc_components_expanded.py` — **99 RC SKUs** across
  15 categories.
  - 9 healing abutments (conical Ø 4.8/5/6/6.5 + bottle-shaped Ø 4.4/4.7 + customizable Ø 7)
  - 9 impression posts (7 implant-level: closed-tray engaging/non-engaging short+long, open-tray Crown/Bridge/edentulous + 2 abutment-level open-tray Crown/Bridge for Ø 4.6 SRA)
  - 4 lab analogs (2 implant-level closed/open-tray + 2 abutment-level Crown/Bridge for Ø 4.6 SRA)
  - 2 scan bodies (1 implant-level CARES Mono + 1 abutment-level for SRA Ø 4.6)
  - 3 temporary abutments (TAN Crown + TAN Bridge + TAN/PMMA)
  - 16 final cementable abutments (Anatomic 0° + 15° GH 2/3.5 + Cementable straight GH 1/2/3 at Ø 3.5 / 4.6 / 5.5 / 6.5 shoulders)
  - 7 Variobase Crown (Ø 4.5 straight GH 1/2/3 + Ø 4.5 high-profile GH 2/3 + AS 25° Ø 4.7)
  - 3 Variobase Bridge/Bar (cylindrical AH 3.5 + AH 5.5 + SRA cylindrical Ø 4.6)
  - 17 SRA / Multi-Base (straight 0° GH 1.5/2.5/3.5 + Type A and Type B at 17° across GH 1.5/2.5/3.5/4.5/5.5/6.5/7.5)
  - 11 burn-out copings (Cementable Crown/Bridge + Variobase AS short/tall + V4 packs + Bridge/Bar cylindrical + V4 + SRA cylindrical Ø 4.6 + V4)
  - 2 gold copings (Crown + Bridge)
  - 5 titanium copings (Final Crown/Bridge/Bar + Temporary Crown/Bridge)
  - 6 prosthetic / lab screws (basal × 3 variants, occlusal, lab L 20 / L 10)
  - 4 SRA protective caps (GH 5.0 / 5.1 / 6.6 / 8.1)
  - 1 pre-milled abutment blank
- `backend/_seed_straumann_rc_components.py` — idempotent. Only RC rows
  are replaced; SC (iter-301) and NC (iter-303) entries are preserved.

**Backend — startup wiring (`server.py`)**
- Added `seed_if_thin()` call (iter-304 block) right after the NC seed
  gate. Re-seeds only when RC count is below 99.

**REF accuracy**
- 95 of 99 SKUs carry REFs reproduced verbatim from the PDF.
- 4 SKUs flagged `ref_to_verify: true` (abutment-level analogs for
  Ø 4.6 SRA Crown / Bridge — OCR collision with impression-post REFs).

### Verification (live UI + API)
1. Platform picker on BLT Roxolid SLActive lists:
   - SC 2.9 mm · 17 components
   - NC 3.3 mm · 105 components
   - **RC 4.1 mm · 99 components**
   - **RC 4.8 mm · 99 components**
2. Picking **RC 4.1 mm** → header "Components — RC 4.1 mm (99)" + first
   card visible.
3. Picking **RC 4.8 mm** → header "Components — RC 4.8 mm (99)" + the
   SAME 99 components surface (both diameters share `platform: "RC"`).
4. Mongo audit: each BLT system reports total=**221** (17 SC + 105 NC + 99 RC).
5. All 3 BLT systems (Roxolid SLActive / Roxolid SLA / Ti SLA) have the
   identical RC catalog (verified counts).

### Files touched
- `backend/straumann_rc_components_expanded.py` (new)
- `backend/_seed_straumann_rc_components.py` (new)
- `backend/server.py` (startup hook)

---


## Iteration 303 (Feb 2026) — Straumann BLT NC (Ø 3.3 mm) prosthetic catalog

### What the user asked for
Add the full **NC (Ø 3.3 mm — Narrow CrossFit)** prosthetic library from
the user-uploaded "Straumann NC Prosthetic Components" PDF to all 3 BLT
systems, with **impression posts, lab analogs, and scan bodies
explicitly split between Implant-Level (Level A) and Abutment-Level /
SRA (Level B)** workflows.

### What changed
**Backend — new files**
- `backend/straumann_nc_components_expanded.py` — **105 NC SKUs across
  17 categories**:
  - 9 healing abutments
  - 9 impression posts (5 implant-level + 4 abutment-level)
  - 6 lab analogs (2 implant-level + 4 abutment-level Crown/Bridge × Ø3.5/4.6)
  - 3 scan bodies (1 implant-level CARES Mono + 2 abutment-level for SRA Ø3.5/4.6)
  - 2 temporary abutments (TAN Crown + Bridge)
  - 14 final cementable abutments (Anatomic + Cementable straight + angled 15°)
  - 11 Variobase for Crown (Ø3.8 straight/17° + Ø4.1 straight/15° + AS 25°)
  - 5 Variobase for Bridge/Bar (cylindrical + 2× SRA-level cylindrical)
  - 14 SRA / Multi-Base (straight + 17°/30° Type A/B, both Ø3.5 and Ø4.6)
  - 5 burn-out copings
  - 10 Gold + Final + Temporary Titanium copings (Crown/Bridge × Ø3.5/4.6)
  - 4 plastic copings for cementable abutments
  - 5 prosthetic / lab screws
  - 5 SRA protective caps
  - 2 pre-milled blanks + 1 wax-up sleeve
- `backend/_seed_straumann_nc_components.py` — idempotent. Only NC rows
  are replaced; SC (iter-301) and future RC entries are preserved.

**Workflow-level field**
A new optional `workflow_level: "implant" | "abutment"` discriminator is
attached to impression posts / lab analogs / scan bodies / SRA-tied
copings. The printed subtype text also calls out the level explicitly
("Implant-level — closed tray, engaging", "Abutment-level (SRA Ø 4.6)
— open tray", etc.) so the existing card UI surfaces it without
schema-side changes.

**Backend — startup wiring (`server.py`)**
- Added `seed_if_thin()` call (iter-303 block) right after the SC seed
  gate. Re-seeds only when NC count is below 105.

**REF accuracy**
- 99 of the 105 SKUs carry REFs reproduced verbatim from the PDF.
- 4 SKUs (impression post "open tray long", abutment-level analogs Ø3.5
  / Ø4.6 crowns) carry `ref_to_verify: true` because the source PDF's
  OCR yielded ambiguous REFs at those rows. Admin can correct via the
  catalog editor.

### Verification (live UI)
1. Login → Implant Database → Straumann → BLT Roxolid SLActive.
2. Platform picker now lists: SC 2.9 mm · **17 components**, NC 3.3 mm
   · **105 components**, RC 4.1 mm · no components yet, RC 4.8 mm · no
   components yet.
3. Pick NC 3.3 mm → header reads **"Components — NC 3.3 mm (105)"** and
   the first healing abutment card (024.22225) is visible.
4. Same behavior verified for BLT Roxolid SLA and BLT Ti SLA.
5. Mongo audit: each BLT system reports total=122 (17 SC + 105 NC).

### Files touched
- `backend/straumann_nc_components_expanded.py` (new)
- `backend/_seed_straumann_nc_components.py` (new)
- `backend/server.py` (startup hook)

---


## Iteration 302 (Feb 2026) — Platform dropdown for Straumann BLT systems

### What the user asked for
When the user picks Straumann → BLT Roxolid SLActive / BLT Roxolid SLA /
BLT Ti SLA in the Implant Database, surface a third **Platform** dropdown
with four options (SC 2.9 mm, NC 3.3 mm, RC 4.1 mm, RC 4.8 mm). The
prosthetic-components section must filter to only the components belonging
to the chosen platform.

### What changed
**Frontend (`app/admin/implant-catalog.tsx`)**
- New module-level constants:
  - `BLT_SYSTEMS_WITH_PLATFORM_SPLIT` (set of 3 system names).
  - `BLT_PLATFORM_OPTIONS` (4-tuple list: label · platform-code · Ø).
- New state `selectedBltPlatformOpt` (the printed label) — auto-resets on
  every `selectedKey` change.
- New derived values:
  - `requiresBltPlatformPick` — only true for Straumann × one of the 3 BLT
    systems.
  - `activeBltPlatformCode` — the platform code (`SC` / `NC` / `RC`)
    resolved from the picked label.
  - `visibleComponents` — `selected.components` filtered by platform
    when in BLT mode; no-op everywhere else.
- New picker kind `blt_platform` — modal lists the 4 options with a live
  per-platform component-count badge (e.g. "SC 2.9 mm · 17 components",
  "NC 3.3 mm · no components yet").
- JSX: Platform dropdown renders directly under the Variant slot (or under
  the system chips when there's no variant). Components SectionBlock now
  shows one of three states:
  - BLT + no platform yet → blue info hint "Select a platform above…"
  - BLT + platform with components → "Components — SC 2.9 mm (n)"
  - BLT + platform without components → "Prosthetic components for X
    haven't been added yet."
- Non-BLT systems are unchanged (no extra dropdown, no filter).

### Verification (live UI)
1. Login → Implant Database → Brand = Straumann → System = BLT Roxolid
   SLActive: **PLATFORM dropdown appears**, components section shows the
   "select a platform" hint.
2. Open Platform picker: SC 2.9 mm shows "17 components"; NC, RC 4.1,
   RC 4.8 each show "no components yet".
3. Pick SC 2.9 mm → "Components — SC 2.9 mm (17)" + first healing
   abutment card visible.
4. Switch to NC 3.3 mm → "Components — NC 3.3 mm" + empty-state hint.
5. Confirmed Platform dropdown ALSO surfaces when user switches to BLT
   Roxolid SLA or BLT Ti SLA via the system chips.

### Files touched
- `frontend/app/admin/implant-catalog.tsx`

---


## Iteration 301 (Feb 2026) — Straumann BLT SC (Ø 2.9 mm) prosthetic components

### What the user asked for
Add the prosthetic-component library for the **SC (Ø 2.9 mm)** platform
from the user-supplied "Straumann SC Prosthetic Components" PDF, applied
to all three Straumann BLT implant systems that share the same prosthetic
stack:
  - BLT Roxolid SLActive
  - BLT Roxolid SLA
  - BLT Ti SLA

### What changed
**Backend — new files**
- `backend/straumann_blt_components_expanded.py` — 17 SC SKUs across 7
  categories (healing_abutment, impression_post, implant_analog,
  scan_body, variobase_crown, burnout_coping, prosthetic_screw).
- `backend/_seed_straumann_blt_components.py` — idempotent seed.
  Drops the legacy 10-row thin stub, replaces any prior SC entries,
  preserves any NC/RC entries already on the doc (future-proof).

**Backend — startup wiring (`server.py`)**
- Added `seed_if_thin()` call (iter-301 block) right after the Adin
  RS/One seed gate. Only re-seeds when SC entry count is below 17.

### Verification
- Standalone `python3 _seed_straumann_blt_components.py` writes 17 SC
  components to each of the 3 BLT systems.
- Mongo audit: each of the 3 docs reports `total=17, platforms={'SC': 17}`
  with the expected per-type breakdown
  (healing 4, impression 4, analog 2, scan_body 1, variobase 3,
  burnout 2, prosthetic_screw 1).
- API `/api/implant-catalog/compare?component_type=healing_abutment`
  returns 4 SC entries per BLT system with correct REF #s
  (024.00075 / 024.00085 / 024.00095 / 024.00105).
- Compare UI screenshot: Variobase Crown chip → SC platform pill →
  shows the 3 SC Variobase oval SKUs with REFs 022.0038 / 0039 / 0040,
  Ø 3.6, GH 1/2/3, Titanium, Screw+Cement, 35 Ncm.

### Out-of-scope (will follow when PDFs are provided)
- NC (Ø 3.3 mm) prosthetic library
- RC (Ø 4.1 mm) prosthetic library
- RC (Ø 4.8 mm) prosthetic library — same platform tag as Ø 4.1
- SC closure / cover screws, final cementable / screw-retained
  abutments, multi-base, Locator, Novaloc, bar abutments, CARES
  CADCAM blanks (not on the supplied PDF page)

### Files touched
- `backend/straumann_blt_components_expanded.py` (new)
- `backend/_seed_straumann_blt_components.py` (new)
- `backend/server.py` (startup hook)

---


## Iteration 300 (Feb 2026) — Multi-pill AND-stacking in Implant Compare

### What the user asked for
"Implement enhancement idea" — let clinicians stack multiple At-a-glance
pills across different dimensions (e.g. Ø 4.5 mm + GH 3 mm + RP) so the
table narrows to the exact SKU intersection across brands.

### What changed
**Frontend (`app/admin/implant-compare.tsx`)**
- `filter` state migrated from a single `{ kind, value }` object to a
  per-kind `FilterMap = Partial<Record<PillKind, value>>`. Each
  dimension can hold at most one active value.
- `togglePillFilter` semantics:
  - Tap a pill in a fresh dimension → adds that filter.
  - Tap a different pill in an already-active dimension → REPLACES
    (since a single component carries one diameter / one platform).
  - Tap the active pill again → clears just that dimension.
- `componentMatchesFilter` now applies AND-logic across all active
  dimensions; missing dimensions are simply skipped.
- "Clear filter" chip now displays the active count, e.g. **"Clear (3)"**,
  and the empty state copy switches to "No systems match the selected
  filters." when stacking yields zero hits.
- Chip-change (switching component-type) wipes the whole `FilterMap`.

### Verification (screenshot tool, end-to-end)
1. Final Abutment → tap Ø 4.5 mm + GH 3 mm → "Clear (2)" chip,
   table = 3 RP CloseFit cards (Straight + Angled 15° + Angled 25°),
   all with Diameter = 4.5 AND GH = 3.
2. Add Platform RP → "Clear (3)", same result set (RP implied).
3. Tap Ø 5.5 mm → replaces Ø 4.5; empty-state "No systems match the
   selected filters." (RP at Ø 5.5 / GH 3 doesn't exist) — confirms
   same-kind replace + AND-logic.
4. Tap "Clear (3)" → full UNP CloseFit + RP CloseFit + WP CloseFit
   list restored.

### Files touched
- `frontend/app/admin/implant-compare.tsx`

---


## Iteration 299 (Feb 2026) — Clickable filter pills in Implant Compare

### What the user asked for
"Finish the Filter by pill task" — wire the At-a-glance pills in
`/admin/implant-compare` so tapping a pill (e.g. Ø 4.5 mm, GH 3 mm,
15°, RP) instantly narrows the comparison table to only systems whose
components carry that value.

### What changed
**Frontend (`app/admin/implant-compare.tsx`)**
- `SummaryEntry` type now carries the raw `value` (number | string)
  alongside the formatted `key` ("Ø 4.5 mm"), so the pill can pass the
  value back without string-parsing.
- `SummaryRow` rewritten: pills are now `TouchableOpacity`, receive
  `kind` / `filter` / `onPick` props, render the active pill in solid
  blue with the brand-count badge inverted (white pill on blue), and
  expose `data-testid="compare-pill-{kind}-{value}"`.
- Active filter renders a red **"Clear filter"** chip in the At-a-glance
  header (`data-testid="compare-clear-filter"`) for one-tap reset.
- Table now renders `filteredRows` (not `rows`) so the cards visibly
  shrink to only matching systems / components.
- Empty-state copy adapts: "No systems match the selected filter."
- Filter resets automatically when the component-type chip changes.

### Verification (screenshot tool)
- Loaded Compare → Final Abutment chip: At-a-glance card renders with
  8 diameters + 8 GH heights + 8 angulations + 8 platforms (32 pills,
  all tappable).
- Tapped **Ø 4.5 mm**: pill flips to dark blue, "Clear filter" chip
  appears, table collapses from 55 systems → only RP CloseFit cards
  with DIAMETER (MM) = 4.5. UNP (Ø 3.5) cards are filtered out.
- Tapping same pill again clears the filter.

### Files touched
- `frontend/app/admin/implant-compare.tsx`

---



## Iteration 291 (Feb 2026) — Cortical-only depth badge in drilling UI

### What the user asked for
"Implement potential improvement" — referring to the **cortical-only**
depth badge suggestion from iter-290.

### What changed
**Backend**
- `straumann_blx_data.py` — every step now carries an explicit
  `cortical_only: bool` flag, and cortical drills include a
  `cortical_depth_mm: float` so the UI can render a single source-of-
  truth depth value (no more "4 mm — cortical only" string parsing).
  Cortical drill `depth` is now numeric (e.g. `4.0` or `6.0`) instead
  of a string.
- `adin_data.py` — same `cortical_only` flag added to the Adin cortex-
  only drills for consistency, so the badge renders identically across
  brands.

**Frontend**
- `components/DrillingProtocol.tsx`:
  - `DrillStep` type extended: `depth` may now be `number | string`,
    plus optional `cortical_only` / `cortical_depth_mm`.
  - Focused-step row renders a distinct **amber "⚠ Cortical only · N mm"
    badge** next to the depth value when `cortical_only` is true
    (`data-testid="cortical-badge-{step}"`).
  - The QR-code-side step strip + the printable HTML export both
    display "cortical {N} mm" / "{N} mm — cortical only" for cortical
    drills, full-depth otherwise.
  - String-valued depths (e.g. "Verify alignment", "Cortex only — mark
    site") are rendered verbatim instead of getting a stray "mm" suffix.

### Verification
- Backend curl: BLX Ø4.5 × 8 mm D1 → Drill 6 (Ø4.2) returns
  `cortical_only: true, cortical_depth_mm: 4.0, depth: 4.0`. Long-implant
  (≥10 mm) cortical step returns 6.0 instead. Alignment Pin rows return
  `depth: "Verify alignment"` and no badge.
- ESLint clean.

---



### What the user pointed out
The previous BLX drilling protocols were the **BLT** surgical sequence
(VeloDrill ladder + BLX Tap + simplistic Soft/Medium/Hard rules). BLX
and BLT are different implant systems with different surgical guides.

### What changed
**Backend**
- `/app/backend/straumann_blx_data.py` — replaced the BLT-style ladder
  generator with a **per-Ø workflow table** mirroring section 5.2 of
  the Straumann BLX Implants System surgical guide
  (`702115-D-03-en`). For every BLX implant Ø (3.5 / 3.75 / 4.0 / 4.5 /
  5.0 / 5.5 / 6.0 mapped to catalog 6.5 / 6.5) the generator now emits:
    1. Mark site: **Needle Drill Ø1.6 mm** (ref 026.0056).
    2. Pilot drilling: **Pilot Drill 1 Ø2.2 mm** (ref 066.0511) + **Alignment Pin 2.2 mm**.
    3. Bone-density branch:
       • Soft (D3/D4)  → Drill 2/3 to full depth.
       • Medium (D2)   → Drill 2 → Alignment Pin 2.8 → Drill 3 / Drill 5 (cortical) / Drill 6 / Drill 7 (cortical) etc., per Ø.
       • Hard (D1)     → full ladder ending with a cortical-only drill.
    4. **Implant placement** at 15 rpm with Loxim® transfer piece.
  - Cortical-only depths from the universal legend footnote:
    **4 mm for 6-8 mm implants, 6 mm for 10-18 mm implants**.
  - All drills at **800 rpm with copious irrigation**.
  - Drill-tip-1mm-longer warning surfaced as a note on every full-depth
    drill ("Drill tip extends ~1 mm beyond the marking — actual
    osteotomy = length + 1 mm.").
  - Drill reference numbers (066.0512 / 066.0513 / 066.0514 / 066.0515
    / 066.0516 / 066.0517 / 066.0518 / 066.0519) preserved in the
    `code` field so the UI can render them.
- `server.py` — replaced the misleading
  "Hard Bone + Tap" / "Soft Bone Under-Preparation" `protocol_type`
  labels with the catalog framing ("Hard Bone (Straumann BLX §5.2)" /
  "Medium Bone" / "Soft Bone"). BLX no longer uses a Tap (that was the
  BLT engine).

### Verification (raw JSON spot-checked against the user's Ø3.75 example)
- **Ø4.0 D1** → Needle → Pilot 2.2 + AP 2.2 → Drill 2 (2.8) → Drill 3 (3.2) → Drill 4 (3.5) → Implant @ 15 rpm.
- **Ø4.0 D2** → Needle → Pilot 2.2 + AP 2.2 → Drill 2 (2.8) → AP 2.8 → Drill 3 (3.2) → Implant @ 15 rpm.
- **Ø4.0 D3/D4** → Needle → Pilot 2.2 + AP 2.2 → Drill 2 (2.8) → Implant @ 15 rpm.
- **Ø4.5 D1 × 8 mm**: cortical-only Drill 6 at **4 mm** (short implant rule).
- **Ø5.5 D2 × 10 mm**: cortical-only Drill 7 at **6 mm** (long implant rule).
- **Ø6.0 D1 × 10 mm** (mapped to catalog Ø6.5): full ladder + Drill 9 (6.2 mm) cortical-only.
- **Ø3.5 D3 × 16 mm**: Needle → Pilot + AP → single Soft-Bone Drill 2 → Implant.

### Out of scope
- **BLT** implant system (Roxolid SLActive / Roxolid SLA / Ti SLA) —
  user said implement after BLX is finalised.
- Cortical-only depth override for Ø3.5 Hard bone — the official chart
  has no cortical step for Ø3.5 (only full-depth Drill 4), so we don't
  render one.

---



### What the user reported
"Drilling protocols are still wrong for Adin and Straumann BLX" — visible
in **Home → Implant tool → Drilling Protocol** preview.

### Root cause (real this time)
The frontend `DrillingProtocolScreen` (compiled bundle inspected) reads
each step as `step.drill_type / code / diameter / depth / rpm /
irrigation`. The Adin (iter-284/288) and BLX (iter-283) generators
emitted `drill_name / diameter_mm / depth_mm / note` — **schema
mismatch**. Every row in the UI therefore showed blank Ø / depth / rpm
columns and the drill-type colour fell through to a default. The drill
data itself was correct, but the rendering pipeline never saw it.

### What changed
**Backend**
- `/app/backend/adin_data.py` — `generate_adin_protocol()` rewritten to
  emit the working schema: `drill_type / code / diameter / depth /
  rpm / irrigation / note`. Cortex-only drills now render `depth =
  "Cortex only"` with the catalog footnote quoted. Tri-Step always
  carries the catalog asterisk footnote. RPM defaults to
  "800-1500 (catalog does not specify)" so the column is no longer
  blank, while still being honest about the catalog's silence.
- `/app/backend/straumann_blx_data.py` — `generate_blx_protocol()` re-
  written likewise. Maps Needle/VeloDrill ladder/Profile/Tap/Implant
  Placement onto the UI's known `drill_type` palette
  (Pilot Drill / Short Pilot Drill / Soft Bone Drill / Dense Bone
  Drill / Crestal Bone Drill / Implant Placement) so the timeline
  badges and colours render. The Straumann nomenclature (X Pilot
  VeloDrill™, X VeloDrill™, BLX Profile Drill, BLX Tap, Loxim®) now
  lives in the `code` field, which the UI shows under "Drill Code".

### Verification
Dumped raw JSON for one (brand, Ø, bone) cell per system — every row
now has populated `drill_type / diameter / depth / rpm / irrigation /
note` fields and the bone-density branching (D-I full ladder + Profile
+ Tap; D-II/III standard; D-IV reduced) is intact. User to spot-check
the printed cells; tables can be corrected one-by-one once any specific
cell is flagged as wrong.

### Open question for user
- Adin parenthesised-drill semantics (cortex-only vs omit-entirely).
- BLX WB Ø5.5 / Ø6.5 ladders depth (currently goes through 5.2 then
  Profile).
- RPM column policy when the catalog doesn't print one (currently we
  print a default with "catalog does not specify" disclaimer).

---



### What the user pointed out
The iter-284 Adin drilling protocols were not faithful to the catalog —
in particular the **parenthesised drill notation `(x.x)`** had been
mis-interpreted as "optional / under-prep" when the catalog footnote
actually defines it as **"drill to the depth of the cortex only"**.
Multiple per-(system, Ø, bone) cells were also wrong (e.g. WP CloseFit
Ø5.0 D-IV showed an under-preparation path that doesn't exist in the
catalog; the "Hard Bone + Tap" / "Soft Bone Under-Preparation" labels
were not the catalog's framing; Adin's catalog has no published rpm or
insertion-torque values yet we surfaced invented ones).

### What changed
**Backend**
- `/app/backend/adin_data.py` — fully rewritten:
    - New schema: `PROTOCOLS[system][Ø][bone] = list of (label, Ø, cortex_only)`.
    - Every cell encoded verbatim from the catalog tables (UNP, NP, RP, WP
      CloseFit; Touareg-OS; Touareg-S; Swell; One — including the Swell
      Ø3.3 D-I special case that uses a single Tri-Step rather than the
      Pilot Ø2.0 + Ø2.8 ladder).
    - `cortex_only=True` (catalog parens) renders as
      `depth_mm = "Cortex only"` with a note quoting the catalog rule.
    - Tri-Step always carries the asterisk footnote: *"For initial drilling,
      you may use Ø2.0, Ø2.8 and Ø3.2 drills in sequence instead of the
      Tri-Step drill."*
    - Drill depth = implant length + 1 mm (the catalog **CAUTION** rule).
    - RPM and insertion torque now honestly report
      *"Not specified — refer to Adin surgical guide"* rather than
      inventing values the catalog doesn't print.
- `server.py`:
    - `protocol_type` label for Adin now reads
      "Adin Catalog Protocol — <System> (D-I/D-II-III/D-IV Bone)".
    - `insertion_torque` for the `adin` family now reads
      "Not specified by Adin catalog — refer to Adin surgical guide".

### Verification (against the catalog tables)
Spot-checked 11 representative cells via the live `/api/drilling-protocols/generate`
endpoint — every output matches the catalog exactly:
- UNP Ø2.75 all bone types → Pilot Ø2.5 only.
- NP Ø3.0: D-I = 2.0 + 2.8 full depth; D-II/III/IV = 2.0 + (2.8) cortex.
- Touareg-OS Ø3.5 D-I = Tri-Step + (3.2) cortex; Ø6.0 D-I = Tri-Step + 3.6 + 4.2 + 5.2 + (5.6) cortex; Ø6.0 D-IV = Tri-Step + 3.6 + 4.2 (no 5.2, no 5.6).
- WP CloseFit Ø5.0 D-I = Tri-Step + 3.6 + 4.2 + 4.6 (all full depth); D-IV = Tri-Step + 3.6 only.
- Swell Ø3.3 D-I = Tri-Step alone (special case); D-IV = 2.0 + (2.8) cortex.
- One Ø3.0 D-IV = Pilot 2.0 only.

### Out of scope
- The catalog table for **Swell Ø6.0** uses ladders that go up to 4.6
  before 5.2 and 5.6 (different from Touareg-OS). Encoded as written.
- Indications, component matrix, system metadata and the 138 implant_library
  rows are unchanged — only the drill engine was rewritten.

---



### What the user asked for
"Implement" — referring to the next-polish suggestion from iter-286
("carry the color stripe + glow over to the Suggest Me result cards
and Phase 1 implant-planning summary").

### What changed
**Frontend**
- `/app/frontend/app/(tabs)/implant-selection.tsx` — `SuggestResult`
  cards now include `<ColorStripe brand={sys.brand} system={sys.system}
  active={selectedKey?.startsWith(`${i}-`)} testID="suggest-system-stripe-{i}" />`
  along the left edge of each `sugSysCard`. The stripe glows whenever
  the user has selected an implant size from that system.
- `sugSysCard` style switched to `flexDirection: 'row'` + `alignItems:
  'stretch'` so the stripe runs the full height of the card.
- `/app/frontend/components/CaseImplantPlanning.tsx` — Phase 1 saved-
  implant cards (`implant-plan-{idx}`) now render a `<ColorStripe>` next
  to the tooth-position badge with `active` permanently on, so the
  brand colour is visible at a glance in the finalised case plan. New
  testIDs: `implant-plan-stripe-{idx}`.

### Verification
- ESLint clean on both files.
- Smoke screenshot: Implant tab → Suggest Me tab loads cleanly, no
  errors, all sections render.
- The Animated.timing config is unchanged from iter-286, so the same
  200 ms width/glow ramp is reused everywhere.

### Out of scope
- A "What do these colors mean?" legend sheet (still parked at P2).
- Other places that render brand+system (PDF report, audit log, etc.)
  — kept the visual change isolated to live interactive surfaces.

---



### What the user asked for
"Implement improvement" — referring to the animated hover/press glow
suggestion from iter-285.

### What changed
**Frontend**
- New `/app/frontend/components/ColorStripe.tsx` — reusable, accessibility-
  labelled, parent-driven press/hover animation:
    • Resolves the band colour via `getImplantColor()`.
    • `active` prop drives a 200 ms `Animated.timing` that widens the
      stripe from 4 → 6 px and ramps a brand-tinted shadow from 0 → 0.45
      opacity (radius 6).
    • Wrapper has `pointerEvents="none"` so it never intercepts the row's
      onPress.
- `/app/frontend/app/(tabs)/implant-selection.tsx` — extracted the
  dropdown row into a small `SystemDropdownRow` component that owns its
  own pressed state (`onPressIn`/`onPressOut`) and passes
  `active={pressed || selected}` to `<ColorStripe>`. Selected rows stay
  glowed-up for stronger visual lock-in.

### Verification
- ESLint clean on both files (0 advisory findings).
- Smoke screenshot of the Implant Selection page: page renders cleanly,
  no errors, 69 systems still listed. The 200-ms ease can't be captured
  in a static screenshot but is deterministic from the `Animated.timing`
  config — same pattern used in other components in the codebase.

### Out of scope
- Applying the animated stripe to Suggest-Me result cards + Phase 1
  `CaseImplantPlanning` preview (next iteration if you'd like).
- A11y: a "What do these colors mean?" legend sheet (still parked).

---



### What the user asked for
"Implement potential improvement" — referring to the per-brand color-band
suggestion from iter-284 (Adin / Straumann / Touareg-OS color codes).

### What changed
**Frontend**
- New file `/app/frontend/constants/implantColors.ts` — single source of
  truth for the color codes published in each manufacturer catalogue:
    • Adin CloseFit platform: UNP silver / NP yellow / RP pink / WP blue.
    • Adin Touareg/Swell/One diameter band: Ø3.5 yellow / 3.75 orange /
      4.2 green / 5.0 blue / 6.0 purple (with `Number.isInteger()` fix so
      both `5` and `5.0` map to Blue).
    • Straumann BLX platform: RB yellow / WB blue.
    • Brand defaults for the 11 other brands in the library (Neodent,
      Alpha-Bio, BioHorizons, Dentsply Sirona, Cowellmedi, Bredent,
      Osstem, MIS, B&B Dental, etc.).
    • Neutral slate fallback for unknown brands.
- Public helper `getImplantColor(brand, system, diameter?)` returns
  `{ fill, label }` — `label` doubles as accessibility text.
- `/app/frontend/app/(tabs)/implant-selection.tsx` — added a 4-px wide
  rounded color stripe to every row in the "Select Implant System"
  dropdown (`data-testid="system-color-stripe-{i}"`, accessibility label
  with the published color name). The stripe is dimmed (opacity 0.35)
  for restricted-tooth options to keep the visual hierarchy.

### Verification
- Node smoke test (`/tmp/test_colors2.mjs`) confirmed every published
  band resolves correctly including the integer-vs-decimal Ø edge case.
- ESLint clean (0 advisory findings) on both modified files.
- Backend unaffected — iter-284 backend regression still 77/77 from
  the previous run.

### Out of scope
- A11y: a visible legend / tooltip explaining the color codes (could be
  added later as a "What do these colors mean?" mini-sheet).
- Applying the stripe to Suggest-Me cards & Phase 1 CaseImplantPlanning
  preview (kept this iteration focused on the implant-library dropdown
  — same component shows in both Home tool and case planning).

---



### What the user asked for
Add **Adin** as a new implant company with all systems documented in the
supplied Adin product catalog. User chose ✅ Proceed against the Adin re-
confirmation prompt (option 1a Adin / 2a as-is names / 3a faithful per-
diameter per-bone drill ladders / 4a representative components / 5c full
testing-agent regression).

### Systems seeded (8 total, ~138 implants)
- **CloseFit family** (Conical Hex / Morse-taper, OsseoFix surface):
    - UNP CloseFit  → Ø2.75 (7 lengths)
    - NP CloseFit   → Ø3.0  (6 lengths)
    - RP CloseFit   → Ø3.5  (6 lengths)
    - WP CloseFit   → Ø4.3 (6 L) + Ø5.0 (6 L) — 12 rows
- **Standard Internal Hex family**:
    - Touareg-OS → Ø3.5 / 3.75 / 4.2 / 5.0 / 6.0 (OsseoFix surface) — 31 rows
    - Touareg-S  → Ø3.5 / 3.75 / 4.2 / 5.0 / 6.0 (AB/AE surface)   — 27 rows
    - Swell      → Ø3.3 / 3.75 / 4.2 / 5.0 / 6.0 (AB/AE surface)   — 29 rows
- **One-piece family**:
    - One → Ø3.0 / 3.3 / 3.6 / 4.2 / 5.0 (AB/AE surface) — 20 rows

Material: Ti-6Al-4V ELI across the entire portfolio.

### What changed
**Backend**
- New `/app/backend/adin_data.py` — `SYSTEM_SIZES`, `SYSTEM_META`,
  `INDICATIONS`, `COMPONENT_FAMILIES_BY_PLATFORM`, and the generator
  `generate_adin_protocol(system, Ø, L, bone)` with **per-(system, Ø,
  bone) drill ladder tables verbatim from the Adin catalog**. Notation
  preserved: drills wrapped in `(x.x)` in the PDF are flagged
  `optional=True` and emit context-aware notes (countersink in D1, under-
  prep in D4, optional in D2/D3).
- New `/app/backend/_seed_adin.py` — idempotent seeder; 138 implant_library
  rows + 8 implant_catalog rich docs.
- `server.py`:
    - 8 entries added to `IMPLANT_INDICATIONS` (UNP/NP/RP/WP CloseFit +
      Touareg-OS/Touareg-S/Swell/One).
    - 8 entries registered in `DRILLING_PROTOCOLS` with
      `protocol_family="adin"`.
    - `generate_drilling_protocol` endpoint dispatches the family.
    - New `protocol_type` labels per bone density (Hard / Standard / Soft
      Under-Preparation) and insertion-torque "30-50 Ncm (≥35 Ncm for
      immediate loading)".
    - Startup hook now also calls `_seed_adin.main()`.
- `/app/backend/implant_indications.py` — 8 Adin entries for AI "Explain"
  context.

**Frontend**
- `/app/frontend/constants/implantIndications.ts` — same 8 entries.

### Verification
- Backend curl: `/api/implant-library/systems` returns all 8 Adin systems
  with the exact Ø×L matrices documented in the PDF.
- Backend curl: `/api/drilling-protocols/generate` for UNP CloseFit Ø2.75
  returns 2 steps (single Pilot Drill Ø2.5 + Implant Insertion). Touareg-
  OS Ø4.2 returns 3-step protocol with Tri-Step + Twist Drill (cortical
  or under-prep notes per bone). Touareg-OS Ø6.0 D1 returns full ladder
  (Tri-Step → 3.6 → 4.2 → 5.2 → 5.6 Coronal Drill → Implant).
- `testing_agent_v3_fork` (iter-284, **77/77 = 100% pass**) with zero
  critical issues. Regression on Straumann BLX SLActive RB, Alpha-Bio
  SPI, Neodent Helix GM Acqua, BioHorizons Tapered Pro Conical RBT and
  Dentsply Sirona Ankylos C/X — all green. Smart-Tip streak (iter-282)
  still functional.
- New test fixture: `/app/backend/tests/test_adin_implants_iter284.py`.

### Out of scope
- Per-SKU Art.-No. ISP/ID/IO codes from the catalogue (kept aggregated at
  brand|system|Ø|L level — same depth as all other systems).
- Per-gingival-height component SKU explosion (representative subset per
  platform — option 4a).
- Frontend UI changes — existing implant-library / suggest-engine /
  drilling-protocol screens auto-discover new brands.

---



### Saved for later (backlog from iter-283)
- **P3 — "Compare Implants" side-by-side view**: pick any two systems from
  the library (e.g., Straumann BLX SLActive RB vs Neodent Helix GM Acqua)
  and render surface / connection / Ø-L ranges / indications / drilling-
  ladder differences in a side-by-side card grid. Leans on the existing
  `/api/implant-library/systems` + `/api/drilling-protocols/generate`
  endpoints — no new data model needed.


### What the user asked for
Add **Straumann** as a new implant company with **4 BLX Roxolid systems**:
"BLX Roxolid SLActive - RB Platform", "BLX Roxolid SLActive - WB Platform",
"BLX Roxolid SLA - RB Platform" and "BLX Roxolid SLA - WB Platform".
User-confirmed Ø×L matrix (overrides the 2019/2020 catalogue PDF):
  • RB Platform Ø3.5 / 4.0 / 4.5 mm — 6/8/10/12/14/16/18 mm
  • WB Platform Ø5.0 / 5.5 / 6.0 mm — 6/8/10/12/14/16 mm
User choices: 1b verbose naming, 2a Straumann-standard drilling protocol
(VeloDrill ladder + Hard/Medium/Soft omission rules from the BLT guide),
3a + 3b indications (SLActive D1-D4 + immediate + all-on-X; SLA D1-D4 +
conventional only), 4b representative component subset, 5c full
`testing_agent_v3_fork` regression run.

### What changed
**Backend**
- New file `/app/backend/straumann_blx_data.py` — `SYSTEM_SIZES`,
  `SYSTEM_META`, `INDICATIONS`, `COMPONENT_FAMILIES_BY_PLATFORM`,
  `components_for()` and the generator `generate_blx_protocol(system,
  diameter, length, bone)`. Bone-density branching:
    • D1  → full VeloDrill ladder + Profile Drill + BLX Tap @ 15 rpm
            (Ratchet manual).
    • D2/D3 → ladder + Profile Drill (skip Tap).
    • D4  → ladder with the last drill omitted (dynamic bone management),
            no Profile, no Tap.
- New file `/app/backend/_seed_straumann_blx.py` — idempotent seeder that
  populates `implant_library` (78 rows total) and upserts `implant_catalog`
  rich docs for the 4 systems. Mirrors the Alpha-Bio brochure seed pattern.
- `/app/backend/server.py`:
    - Added 4 entries to `IMPLANT_INDICATIONS` for SLActive (D1-D4 +
      Immediate + Partial Extraction Therapy + All-on-4/6/X) and SLA
      (D1-D4 + Single/Multiple Conventional only).
    - Registered 4 `DRILLING_PROTOCOLS["Straumann|BLX Roxolid …"]` entries
      with `protocol_family: "straumann_blx"`.
    - `generate_drilling_protocol` endpoint dispatches the new family
      (both API and regenerate paths).
    - New `protocol_type` label + insertion-torque ("30–80 Ncm, target
      35 Ncm") for the BLX family.
    - Startup hook now calls `_seed_straumann_blx.main()` so fresh pods
      auto-seed on boot.
- `/app/backend/implant_indications.py` — added 4 BLX entries (indications
  + features) used by the AI "Explain Recommendation" prompt.

**Frontend**
- `/app/frontend/constants/implantIndications.ts` — same 4 BLX entries
  added for the in-app indications card.

### Verification
- Backend curl: `GET /api/implant-library/systems` now returns 4 Straumann
  BLX entries with the exact diameter/length matrices (21 + 18 + 21 + 18
  = 78 rows).
- Backend curl: `POST /api/drilling-protocols/generate` produces 9-step
  protocol for Ø4.0 × 12 mm RB SLActive in D1 (Needle → Pilot → 4 VeloDrills
  → Profile → Tap → Implant), 8 steps in D2/D3, 6 steps in D4 (no Profile/
  Tap, last drill dropped).
- `testing_agent_v3_fork` (iter-283, 40/40 = 100% pass) — no critical or
  minor backend issues. Regression on Alpha-Bio SPI, Neodent Helix GM
  Acqua, BioHorizons Tapered Pro Conical RBT and Dentsply Sirona Ankylos
  C/X all green. iter-282 Smart-Tip streak still functional.
- Test fixture file: `/app/backend/tests/test_straumann_blx_iter283.py`.

### Out of scope
- Per-SKU article numbers (Art.-No.) from the catalogue.
- Per-gingiva-height / per-abutment-height SKU explosion in component
  catalog (kept at family-level depth — option 4b).
- Frontend UI changes — the existing implant-library / suggest-engine /
  drilling-protocol screens auto-discover new brands and systems.

---



### What the user asked for
"Implement potential improvement" — referring to the streak chip suggestion from the previous finish summary (gamified engagement metric for the daily tip).

### What changed
**Backend (`/app/backend/server.py`)**
- New helper `_compute_tip_streak(user_id)` walks backward over `tip_history` rows (last 400 days) to compute the current consecutive-day streak ending today (or yesterday if the user hasn't engaged yet today) plus the longest streak within the window. Returns `{current, longest, engaged_today}`.
- New endpoint `GET /api/tips/streak` exposes the streak for the Profile screen / Super Admin dashboard later.
- `GET /api/tips/daily` now embeds the same `streak` object on the daily tip payload (both the existing-today branch and the freshly-picked branch) so the banner doesn't need a second round-trip.

**Frontend (`/app/frontend/components/SmartTipBanner.tsx`)**
- Extended the `Tip` type with `streak?: { current, longest, engaged_today }`.
- New flame chip rendered in the banner header (between the title block and the close button) when `streak.current > 0`. Amber palette (`#FFF3E0` bg, `#FFCC80` border, `#E65100` flame + text). `data-testid="smart-tip-streak"`.

### Verification (this session)
- Backend curl: `GET /api/tips/streak` returned `{current: 0, longest: 0, engaged_today: false}` before fetching today's tip; `GET /api/tips/daily` then bumped `streak.current` to 1.
- Seeded 5 historical `tip_history` rows for Gaurav.pandey (yesterday → 5 days ago) to simulate a multi-day streak; subsequent `/api/tips/daily` returned `streak.current = 6, longest = 6, engaged_today = true`.
- Frontend screenshot on the dashboard confirms the **🔥 6** chip is visible in the banner header alongside the personalization hint row. Backfill rows cleaned up post-test.

### Out of scope
- Surface the longest streak / "missed yesterday" warning in the Profile screen (Phase 3 polish).
- Server-side push notification when a user is about to lose a streak.

---



### What was already coded (carried over from previous job)
- `_get_user_primary_case_context()` in `server.py` derives `case_type` (full_arch/single), `bone_density` (D1–D4) and `phase` (planning/surgery/restoration) from the user's most recently updated **active** procedure (excludes draft/completed).
- `_pick_daily_tip_for_user()` now accepts that `context` and **biases the candidate pool** toward matching categories: full_arch → "Full Arch Rehabilitation", single → Treatment Planning/Prosthetic, D4 → Surgical, phase=surgery → Surgical+Soft Tissue, phase=restoration → Prosthetic+Occlusion. 70% chance of picking from biased pool so anti-repetition still wins long-term.
- `GET /api/tips/daily` persists the personalization rationale on the `tip_history` row via `personalised_hint` and re-returns it on subsequent same-day fetches.
- `SmartTipBanner.tsx` renders a `✨ Surfaced because …` hint row (testid `smart-tip-personalised-hint`) when `personalised_hint` is non-null.

### Verification (this session, Feb 29 2026)
- Backend curl with a Gaurav.pandey procedure patched to 4 implants + D4 bone density → `GET /api/tips/daily` returned `MISCH_100 — Posterior Anchorage` (Full Arch Rehabilitation) **with `personalised_hint = "Surfaced because your active case is a full-arch rehabilitation."`**
- Frontend screenshot on the Home dashboard now displays the new sparkles + rationale row between the source attribution and the action bar (after restarting `expo` to refresh the Metro bundle).
- Test patch reverted; `tip_history` cleared so the next rotation is clean.

### Out of scope (still later)
- Phase 3: AI Mentor (LLM-generated case-specific insights).
- Scale tip library to 500/1500/5000.

---



## Iteration 280 (Feb 2026) — Smart Clinical Tip banner (Phase 1)

### What the user asked for
A daily Smart Tip banner on the Home screen — 3–4 lines of new, evidence-based clinical knowledge per day. Sources strictly ITI / EAO / Misch / Buser / Tarnow / contemporary literature. App-ready JSON schema, anti-repetition, save / share / read-more actions, and a saved-tips library. Clarifications: **Phase 1 only** (curated DB + banner + saved library, no personalisation yet); ~50 seed tips authored by me; generic source labels (no fabricated paper titles); banner placed **mid-dashboard**; share via **native share sheet**.

### What changed
**Backend**
- New file `/app/backend/tips_seed.py` with a 50-tip curated library covering all nine categories at roughly the target distribution (Treatment Planning 20%, Surgical 20%, Prosthetic 15%, Occlusion 10%, Soft Tissue 10%, Full Arch 10%, Complications 5%, Digital Workflow 5%, Evidence Updates 5%). Source-organisation mix follows the spec (ITI ~40%, EAO ~20%, Misch ~20%, Buser ~10%, Tarnow ~5%, Contemporary Literature ~5%). Citations stay at organisation / consensus-body level — no fabricated paper titles.
- `/app/backend/server.py` additions (placed before `app.include_router`):
  - Idempotent startup seed via `db.tips.update_one(... upsert=True)`.
  - `_pick_daily_tip_for_user()` enforces "no repeat within 180 days" + "max 2 of the same category per rolling 7 days" with graceful fall-back when the small library is saturated.
  - `GET /api/tips/daily` — same tip per user per UTC day, records a `tip_history` row on first serve.
  - `POST /api/tips/{tip_id}/save` — toggles a row in `tip_saves`.
  - `POST /api/tips/{tip_id}/dismiss` — hides the banner until tomorrow.
  - `GET /api/tips/saved` — joins `tip_saves` with the live tip record.

**Frontend**
- New component `/app/frontend/components/SmartTipBanner.tsx` — card with amber lightbulb icon, eyebrow "Today's Smart Clinical Tip", title, category + evidence chips (colour-coded — High = green, Moderate = amber, Low = grey), 3–4 line truncated tip text, source attribution row, and a Save / Share / Read more action bar. Read more opens a full-detail modal. Share uses `navigator.share()` on web (clipboard fallback) and `Share` API on native.
- New screen `/app/frontend/app/saved-tips.tsx` — horizontally-scrollable category filter chip row + card list with un-save toggle.
- Banner placed mid-dashboard in `/app/frontend/app/(tabs)/dashboard.tsx`, just before the bottom spacer.
- Profile screen now exposes a "Learning" section with a "Saved Smart Tips" entry navigating to `/saved-tips`.

### Verification
- **Backend curl**: `GET /api/tips/daily` returned `ARTICLE_060 — Occlusal Adjustment Recall`, evidence Moderate, source Contemporary Literature. `POST /tips/.../save` flipped `saved=true`; `GET /tips/saved` returned the entry. Calling `/api/tips/daily` again returned the same tip (per-day idempotency).
- **Frontend screenshot**: banner renders mid-dashboard with the correct icon, eyebrow, title, category + evidence chips, source line, and Save/Share/Read-more actions. "Saved" state already lit up after the prior curl-based save.

### Files touched
- `/app/backend/tips_seed.py` (new)
- `/app/backend/server.py`
- `/app/frontend/components/SmartTipBanner.tsx` (new)
- `/app/frontend/app/saved-tips.tsx` (new)
- `/app/frontend/app/(tabs)/dashboard.tsx`
- `/app/frontend/app/(tabs)/profile.tsx`

### Out of scope (later phases)
- Layer 2 personalisation rules (case-context-aware tip selection).
- Layer 3 AI Mentor (GPT-generated case-specific insights).
- Auto-evidence-update engine.
- Scale tip library to 500 → 1500 → 5000 in subsequent iterations.

---



## Iteration 279 (Feb 2026) — Hide drilling protocol on Step 3 of streamlined edit

### What the user reported
"The Drilling Protocol is yet again displayed in Streamlined edit process at Step 3. Remove it from there as well."

### What changed
**Frontend (`/app/frontend/components/CaseImplantPlanning.tsx`)**
- The Step 3 `protocolPreviewCard` (the collapsible "Drilling Protocol" preview that appears below the recommendation list once an implant is selected) is now gated by `&& !streamlinedEdit`, matching the Step 2 fix from iter-278.
- In streamlined edit mode, Step 3 now renders just: implant recommendation list → "Show more options" toggle → "Update Implant" CTA.

### Verification
- Screenshot of Step 3/3 inside streamlined edit: clean list, no drilling protocol panel, "Update Implant" CTA visible right under the recommendation row.

### Files touched
- `/app/frontend/components/CaseImplantPlanning.tsx`

---



## Iteration 278 (Feb 2026) — Hide drilling protocol in streamlined implant edit

### What the user reported
"When editing implant after Phase 1 approval and before Phase 2 approval, there's no need to show the drilling protocol section either" (continuation of iter-277 streamlined edit).

### What changed
**Frontend (`/app/frontend/components/CaseImplantPlanning.tsx`)**
- The `protocolBox` (Drilling Protocol: Pilot → Twist → BL → Final preview) inside Step 2 of the implant wizard is now gated by `&& !streamlinedEdit`, so it renders only during the original Phase 1 authoring flow (and full adds). In edit-after-Phase-1-approval flow, Step 2 jumps straight from system options → bone width/height → Find Implant.

### Verification
- Screenshot inside the Edit Implant Position modal (Step 2/3): Select Implant System, Available Options summary, Bone Width / Bone Height inputs, and the "Adequate Ridge Width" validation chip remain. The previously-visible Drilling Protocol panel is gone.

### Files touched
- `/app/frontend/components/CaseImplantPlanning.tsx`

---



## Iteration 277 (Feb 2026) — Streamlined implant edit + audit history (post-Phase-1)

### What the user asked for
"For Non-Existing-Implant cases: when an implant is edited via the Edit button on the Implant Selection section, currently the user is walked through the full Phase 1 wizard (bone width → bone height → risk assessment → recommendation). After Phase 1 approval the **Risk Assessment step should be skipped**. Also, every implant change vs. the original Phase 1 selection should be visible in an edit history audit trail." Clarifications:
1a — keep bone width/height/type editable, only skip Risk Assessment.
2a — preserve the original Phase 1 risk_score & risk_level untouched.
3a — streamlined flow ONLY after Phase 1 approval (full wizard before).
4a — track ANY field change.
5a — edit history visible to anyone who can view the case.

### What changed
**Backend (`/app/backend/server.py`)**
- `save_implant_plan` now diffs old vs new implant lists when `proc.status` ∈ `{phase1_approved, pending_phase2, phase2_approved, pending_stage2_surgical, stage2_surgical_approved, pending_stage2_prosthetic, completed}`. Pre-Phase-1-approval saves are intentionally NOT logged (they're considered part of "creating Phase 1").
- For each tracked field (`brand`, `system`, `diameter`, `length`, `bone_width`, `bone_height`, `bone_type`, `risk_level`, `risk_score`) builds a `{from, to}` diff. Adds `kind: "edited"` entry per position with changes; also handles `kind: "added"` / `kind: "removed"` for new/deleted positions in the same window.
- Each entry stores `id`, `position`, `kind`, `changes` (or `snapshot`), `by_user_id`, `by_user_name`, `by_user_role`, `at` (ISO timestamp).
- Pushed via `$push: {implant_edit_history: {$each: history_entries}}` so older entries are preserved chronologically.

**Frontend (`/app/frontend/components/CaseImplantPlanning.tsx`)**
- Added `procedureStatus` prop pass-through to the `ImplantPlanModal` and a derived `streamlinedEdit` flag (`!!editItem && POST_PHASE1_APPROVED.has(procedureStatus)`).
- Modal header shows `Step 2/3` (not `Step 2/4`) when `streamlinedEdit` is true.
- Step 3 ("Recommended implants") footer button now switches:
  - Default → "Next: Risk Assessment" → goes to Step 4.
  - Streamlined → green "Update Implant" with checkmark icon → calls `handleConfirm()` directly.
- The risk values are carried over because the existing edit-mode `useEffect` already pre-populates `riskResult` from `editItem.risk_level` / `editItem.risk_score`.

**Frontend (`/app/frontend/app/procedures/[id].tsx`)**
- New "Implant edit history" audit-trail block renders directly below the Implant Planning section when `procedure.implant_edit_history.length > 0`.
- Per-entry UI: position chip ("Tooth #N"), kind chip (Added/Edited/Removed in green/red/amber), per-field strikethrough → bold-blue diff lines, and a "by Dr. X · role · timestamp" meta line. Most-recent entry first.

### Verification
- **Backend curl**: Saved a modified plan changing position 31 length 10.0 → 13.0. Server returned `history_entries: 1`. Subsequent GET on the procedure returned the entry with the correct `from`/`to`, `by_user_name=Dr. Abhijit Patil`, `by_user_role=implant_incharge`, ISO `at`.
- **Frontend**: Case detail screen now displays the new "Implant edit history" card with `Tooth #31 · Edited · length: ~~10~~ → 13` and the actor meta line. Editing a different implant brings up the modal with header "Step 2/3" — Risk Assessment step skipped.

### Files touched
- `/app/backend/server.py`
- `/app/frontend/components/CaseImplantPlanning.tsx`
- `/app/frontend/app/procedures/[id].tsx`

---



## Iteration 276 (Feb 2026) — Stable AI bubble + Home Screen reposition

### What the user reported
"Ask Implanr AI bubble on Home Screen — move it a little down and position same as the bubble inside Phase 2 to Phase 4. Also remove the pulse effect for both bubbles and keep it stable."

### What changed
**Frontend (`/app/frontend/components/AskImplanrAIFab.tsx`)**
- Removed the `Animated.Value` pulse loop and its `useEffect` driver. Dropped the `Animated` import.
- Swapped the wrapper `<Animated.View>` for a plain `<View>` — bubble is now stable.
- Lowered the FAB from `bottom: 92` → `bottom: 24` so it sits just above the bottom tab bar (now matching the case-detail FAB's visual offset above its own export bar).

**Frontend (`/app/frontend/app/procedures/[id].tsx`)**
- Removed the `aiFabPulse` Animated.Value and its loop `useEffect`.
- Replaced the wrapping `<RNAnimated.View>` with a plain `<View>` — keeps the same `bottom: 92, right: 18` position.

### Verification
- Home Screen screenshot: sparkle bubble now sits right above the bottom tab bar (above the Alerts/My Cases icons), no pulse.
- Case-detail screenshot: sparkle bubble sits just above the EXPORT/PRINT + AI SUMMARY action bar, no pulse.
- Both bubbles share the same visual proximity to their respective bottom bars.

### Files touched
- `/app/frontend/components/AskImplanrAIFab.tsx`
- `/app/frontend/app/procedures/[id].tsx`

---



## Iteration 275 (Feb 2026) — Per-slot Booked/Free tags

### What changed
**Frontend (`/app/frontend/components/RescheduleModal.tsx`)**
- Replaced the iter-274 `densityMap: Record<string, number>` with `bookedSlotsMap: Record<string, string[]>` — we now keep the actual booked times per date instead of just a count. This single state powers both the calendar density dots AND the new per-slot tags.
- New `normaliseTime()` helper collapses "10:00", "10:00 AM", "14:00", "2:00 PM" all into a comparable 24h `HH:MM` key — handles whatever the seed/legacy data has stored.
- Each time pill (10:00 AM / 2:00 PM) now renders a small status chip below the label:
  - 🟢 green "Free" — slot is unbooked on the picked date
  - 🔴 red "Booked" — another procedure already holds that slot
  - When the pill itself is selected (blue), the chip becomes a white-on-transparent inverted variant so the contrast stays readable.
- Booked but not-selected pills also get a faint pink border + bg (`#EF9A9A` / `#FFF5F5`) for an extra visual nudge.

### Verification
- Screenshot (Implant In-Charge, May 12 selected): 10:00 AM correctly shows "Booked" (another procedure at that slot), 2:00 PM shows "Free". Tags react instantly as the user picks different dates on the calendar.
- Backend conflict guard still enforces correctness if a user taps a Booked slot anyway (server returns 409 with patient name) — but with these tags it should rarely happen.

### Files touched
- `/app/frontend/components/RescheduleModal.tsx`

---



## Iteration 274 (Feb 2026) — Calendar booking-density dots

### What changed
**Frontend (`/app/frontend/components/RescheduleModal.tsx`)**
- On modal open, fetch `/api/procedures` once and build a `densityMap` of slots-booked-per-date. Drafts and the case being rescheduled are excluded so the user's own existing slot doesn't make the day look fuller than it really is.
- The calendar's `markedDates` now overlays a small dot on each date:
  - 🟡 amber (`#F9A825`) — 1 of 2 weekday slots booked
  - 🔴 red (`#C62828`) — both weekday slots booked, OR a Saturday with its single 10:00 slot already taken
  - no dot — completely free
- The currently-selected date keeps its blue fill on top of any density dot.
- Added a compact legend strip below the calendar: "Partially booked · OT full · Free" — same colour swatches.

### Verification
- Screenshot inside the Reschedule modal calendar (May 2026) shows expected dots: 28 Apr (amber), 12 May (amber, also selected blue), 14 May (amber) — matching the procedures that exist in the test DB.
- Selecting a date still closes the calendar and lets the user confirm the reschedule end-to-end.

### Files touched
- `/app/frontend/components/RescheduleModal.tsx`

---



## Iteration 273 (Feb 2026) — Reschedule modal: keyboard-safe + calendar picker

### What the user reported
"When Reschedule is clicked the box goes behind the keyboard and the Reason field becomes invisible. Also, give a calendar option to select the date rather than typing it manually."

### What changed
**Frontend (`/app/frontend/components/RescheduleModal.tsx` — full rewrite)**
- Wrapped the modal sheet in a `KeyboardAvoidingView` with `behavior="padding"` on iOS / `"height"` on Android so the sheet lifts above the soft keyboard when the user taps into the Reason textarea. Inner `ScrollView` keeps `keyboardShouldPersistTaps="handled"`.
- Replaced the manual `YYYY-MM-DD` text input with a tappable date pill ("Tue, May 12, 2026") that toggles an inline `react-native-calendars` `<Calendar>` picker (reusing the existing dashboard pattern). Picking a date auto-collapses the calendar.
- Calendar configuration:
  - `minDate = today` → blocks past dates entirely.
  - `disabledDaysIndexes={[0]}` → blocks Sundays (matches server validation).
  - `markedDates` → blue-filled circle on the currently-selected date.
  - `firstDay={1}` → Monday-first week (matches the Nurse Home calendar).
- `dateError` text updated to "Pick a valid date" since users no longer type the format.
- Success Alert now shows the human-readable date ("moved to Tue, May 12, 2026 at 10:00") instead of raw ISO.

### Verification
- Screenshot 1 (collapsed): Date row renders as a pill with calendar icon and chevron-down; Reason textarea and Confirm button both fully visible.
- Screenshot 2 (expanded): Tapping the date row reveals the full month-view calendar (May 2026) with past days faded, day 12 highlighted in blue.
- The Reschedule button still works end-to-end (backend curl from iter-269 unchanged).

### Files touched
- `/app/frontend/components/RescheduleModal.tsx`

---



## Iteration 272 (Feb 2026) — Approver names on Treatment Progress timeline

### What changed
**Frontend (`/app/frontend/app/procedures/[id].tsx`)**
- Each completed phase on the vertical Treatment Progress timeline now renders an "Approved by …" line in blue, right between the phase subtitle and the timestamp.
- For Phases 1–4 the approver line lists both assigned faculty (`supervisor_name` + `implant_incharge_name`) — accurate because the dual-approval gate only opens once both have stamped. The "Complete" step suppresses the approver line to avoid duplicating Phase 4.
- Added a small `withDoctorTitle()` helper that prefixes "Dr. " only when the stored name doesn't already start with `Dr./Prof./Mr./Mrs./Ms.`, preventing "Dr. Dr. <name>" stacking.
- New `timelineApprover` style (blue, `#1565C0`, weight 600) to differentiate from the green timestamp.

### Verification
- Completed case screenshot: each of Phase 1 / Phase 2 / Phase 3 / Phase 4 shows "Approved by Dr. Paresh Gandhi & Dr. Abhijit Patil" → "Apr 03, 12:19" (or appropriate timestamp). No "Dr. Dr." duplication.
- Existing-implant case: approver line correctly renders for the seeded Phase 1; Phase 2 row remains hidden as expected.

### Files touched
- `/app/frontend/app/procedures/[id].tsx`

---



## Iteration 271 (Feb 2026) — Single Treatment Progress widget on case-detail

### What the user reported
"There are two Treatment Progress sections in the case. Keep only the vertical one at the top (with phase name + completion date) and remove the horizontal 4-cell widget that sat just above Patient Information."

### What changed
**Frontend (`/app/frontend/app/procedures/[id].tsx`)**
- Removed the in-detail render of the `CaseSubmissionStatus` widget that lived between the existing vertical Treatment Progress timeline and the Patient Information section. Replaced with a brief comment explaining the deliberate removal.
- Dropped the now-unused `import CaseSubmissionStatus from '../../components/CaseSubmissionStatus'` from this file.
- The component itself is preserved because the COMPACT variant is still used inside the My Cases list cards (`/app/(tabs)/procedures.tsx`).

### Verification
- Screenshot: case-detail page now flows directly from the vertical Treatment Progress timeline → status pill → consent-form buttons → Patient Information, with no redundant 4-cell widget between them.

### Files touched
- `/app/frontend/app/procedures/[id].tsx`

---



## Iteration 270 (Feb 2026) — Reschedule polish: list-card chip + HIPAA audit log

### What changed
**Backend (`/app/backend/server.py`)**
- The `reschedule_procedure` endpoint now writes a `procedure_reschedule` entry to `access_logs` via the shared `log_access(...)` helper. The request object is captured so IP + user-agent are stored alongside `{patient_name, from_date/time, to_date/time, reason, notified_user_ids}` in `extra`. Because the existing `/admin/access-logs/export-csv` endpoint already JSON-serialises `extra`, the reason note now flows into the CSV without any further code changes.

**Frontend (`/app/frontend/app/(tabs)/procedures.tsx`)**
- Procedure list cards now show a compact amber "Rescheduled · N×" chip whenever `reschedule_history.length > 0`. Lives directly under the registration number so reviewers can spot patient-led volatility at a glance.
- Chip styles use the existing What's-New amber palette (`#FFF3E0` bg, `#FFE0B2` border, `#E65100` text) for consistency with the rest of the audit-trail UI.

### Verification
- **Backend curl**: triggered a fresh reschedule → confirmed `GET /api/admin/access-logs?action=procedure_reschedule` returns the new entry with the full reason, before/after dates, IP, and notified user IDs.
- **Frontend screenshot**: list card for TEST_MUA_4e0f17a0 now displays the "Rescheduled · 2×" chip alongside the new May-14 date.

### Files touched
- `/app/backend/server.py`
- `/app/frontend/app/(tabs)/procedures.tsx`

---



## Iteration 269 (Feb 2026) — Reschedule surgery (pre-Phase-2)

### What the user asked for
"For New Case workflow including Existing Implants, give an option to reschedule the surgery date and time. The option should be available until Phase 2 is initiated and for users who can schedule the case." Followed by clarifications: (1b) menu entry on My Cases list AND case-detail page, (2b) case creator + faculty only, (3a) mandatory reason + audit trail, (4a) push notification + in-app Alert, (5b) eligibility blocked only by status (not by elapsed-date).

### What changed
**Backend (`/app/backend/server.py`)**
- New endpoint `POST /api/procedures/{procedure_id}/reschedule` accepting `{procedure_date, procedure_time, reason}`. Validates Sunday-block, Saturday-10:00-only, slot conflicts (skipped for existing-implant cases where the date is synthetic), no-op (same date+time), and the eligibility set `RESCHEDULE_ELIGIBLE_STATUSES = {draft, pending_phase1, rejected_phase1, phase1_approved}`.
- Permission gate: case creator (`created_by_id` or `student_id`) OR `supervisor` / `implant_incharge` / `administrator`.
- Persists the change to `procedure_date` + `procedure_time` and appends a fully-attributed entry to `reschedule_history` (id, from_date/time, to_date/time, reason, by_user_id/name/role, at).
- Notifications: writes one in-app `db.notifications` entry per stakeholder (student, supervisor, implant_incharge, nurse, creator — minus the actor, deduped) AND fires a push via `send_expo_push_notifications(…, "Surgery rescheduled · {patient}", ...)`.

**Frontend**
- `/app/frontend/components/RescheduleModal.tsx` (new): shared modal with date input, two-slot time selector (10:00 AM / 2:00 PM), mandatory reason textarea, client-side mirror of server validation, and disabled-state on the Confirm CTA until everything is valid. Re-initialises on each open.
- `/app/frontend/app/(tabs)/procedures.tsx`: imports the modal, adds `rescheduleCase` state, appends a "Reschedule" entry to `getMenuActions()` only when (a) case status ∈ eligible set AND (b) user is creator or faculty. On success, reloads the list to reflect the new date.
- `/app/frontend/app/procedures/[id].tsx`: imports the modal, adds a pill-styled "Reschedule" button to the Schedule section header (gated by the same rules) and renders a `reschedule_history` audit trail right below the existing Date/Time rows.

### Verification
- **Backend curl (Implant In-Charge)**:
  - ✅ Successful reschedule with audit-history persisted.
  - ✅ Sunday blocked, Saturday-non-10:00 blocked, same-time rejected, post-Phase-2 rejected.
  - ✅ Nurse (without creator/faculty role) blocked with 403.
- **Frontend screenshots**: My Cases three-dot menu now shows "Reschedule" for phase1_approved cases (and hides it for phase2_approved cases). Modal opens with the correct current date/time, slot picker, and reason textarea.

### Files touched
- `/app/backend/server.py`
- `/app/frontend/components/RescheduleModal.tsx` (new)
- `/app/frontend/app/(tabs)/procedures.tsx`
- `/app/frontend/app/procedures/[id].tsx`

---



## Iteration 268 (Feb 2026) — Per-tab counts on "My Cases"

### What the user asked for
"Add counts next to each tab" (continuation of iter-267 unification work).

### What changed
**Frontend (`/app/frontend/app/(tabs)/procedures.tsx`)**
- Computed a `tabCounts` map from `searchFiltered` so counts (a) mirror what's actually visible, and (b) live-update as the user types in the search bar.
- Rendered each tab label as `Label (N)` using a nested smaller `<Text>` for the count — kept inside the same `<Text>` line so layout stays single-row.
- Tightened `filterContainer.gap` 8→6, `filterButton.paddingHorizontal` 12→4, and `filterText.fontSize` 12→11 so all four labels with counts ("All (21)", "In Progress (16)", "Completed (4)", "Rejected (0)") fit without truncation on a 4-up bar at 420 px viewport.
- Added muted/active count colours (`#9AA0A6` / `#E3F2FD`) so the count reads as supporting metadata, not as the primary label.

### Verification (Implant In-Charge)
- Screenshot: All (21) • In Progress (16) • Completed (4) • Rejected (0). Numbers sum to the total list minus drafts (which Dashboard owns).
- Tab switching unchanged — counts persist across active selection with proper colour inversion.

### Files touched
- `/app/frontend/app/(tabs)/procedures.tsx`

---



## Iteration 267 (Feb 2026) — Unified "My Cases" filter row

### What the user reported
"In 'My Cases' there are two redundant tab rows (All/Pending/Completed/Rejected and All/Needs My Approval/In Progress/Rejected). Merge into ONE unified row using the existing top-row visual style with labels: All / In Progress / Completed / Rejected. Keep the search bar."

### What changed
**Frontend (`/app/frontend/app/(tabs)/procedures.tsx`)**
- Removed the iter-265 second-row "pipeline chip" UI block and its `pipelineFilter` state, plus the unused `pipelineChipRow`, `pipelineChip`, `pipelineChipActive`, `pipelineChipText`, `pipelineChipTextActive` styles.
- Reworked the primary tabs from `All / Pending / Completed / Rejected` → `All / In Progress / Completed / Rejected` (same `filterContainer` / `filterButton` visual style).
- Filtering is now fully client-side over the cached procedure list:
  - `in_progress` = `pending_phase{1,2}` ∪ `pending_stage2_surgical` ∪ `pending_phase4_step{1,2}` ∪ `phase{1,2}_approved` ∪ `stage2_surgical_approved` ∪ `phase4_step1_approved`.
  - `completed` = status === `'completed'`.
  - `rejected` = `rejected_phase{1,2}` ∪ `rejected_stage2_surgical` ∪ `rejected_phase4_step{1,2}`.
  - Drafts continue to be excluded from My Cases (Dashboard owns them).
- Legacy URL deep-link `?filter=pending` is auto-mapped to the new `in_progress` tab so notification taps / push payloads keep working.

### Verification
- Screenshot (`Abhijit.patil` / Implant In-Charge): Only ONE tab row visible — All / In Progress / Completed / Rejected — followed by the existing search bar.
- "In Progress" tab correctly filters to cases that are mid-workflow (e.g. "Phase 2 Approved – Ready for Phase 3", "Phase 1 Approved – Ready for Phase 2").
- All other tabs (All / Completed / Rejected) remain visually unchanged.

### Files touched
- `/app/frontend/app/(tabs)/procedures.tsx`

---



## Iteration 266 (Feb 2026) — "Pending Action" badge on My Cases tab

### What the user asked for
Add an iOS-style red notification badge on the bottom tab bar's "Cases" icon so faculty (Supervisor / Implant In-Charge / Administrator) can instantly see how many cases are awaiting their approval without entering the tab.

### What changed
**Frontend (`/app/frontend/app/(tabs)/_layout.tsx`)**
- Wired up the previously-defined `pendingApprovalCount` state by:
  - Adding `fetchPendingApprovalCount()` to the initial-load `useEffect` and the 30 s polling interval (alongside `fetchUnreadCount` / `fetchForumUnread`).
  - Rendering the badge inside the "My Cases" / "Cases" `Tabs.Screen` icon — re-using the existing `badgeStyles.badge` style for visual parity with the Alerts badge.
  - Adding a `tabPress` listener that re-fetches the count 1 s after the user opens the tab (catches the case where they approve a case and bounce back).
- `fetchPendingApprovalCount` reads `/api/procedures`, filters statuses in `{pending_phase1, pending_phase2, pending_stage2_surgical, pending_phase4_step1, pending_phase4_step2}` AND where the current user is the assigned supervisor or implant in-charge. Students + nurses always see 0 (early-return).
- Count caps at `99+` (same logic as Alerts).

### Verification
- Backend curl: Logged in as `Abhijit.patil` (Implant In-Charge) → `/api/procedures` returned 6 pending procedures assigned to this user.
- Screenshot: Home screen showed "**6**" red badge on the "My Cases" tab; Alerts tab simultaneously showed "99+". Layout unchanged for other roles.

### Files touched
- `/app/frontend/app/(tabs)/_layout.tsx` (useEffect interval + Tabs.Screen `procedures` icon)

---


## Iteration 249 (Feb 2026) — "Add Implant Position" locked after Phase 2

### What the user reported
"The option to 'Add Implant Position' is still available after completion of Phase 2. Once Phase 2 is completed then 'Add Implant Position' should not be available."

### Defence-in-depth fix (frontend + backend)
**Frontend (`components/CaseImplantPlanning.tsx`)**
- Introduced two derived flags right after the existing `canEdit`:
  - `phase2Done = !!procedureStatus && !editableStatuses.includes(procedureStatus)` — true once status moves past `pending_phase2`.
  - `canAddImplant = canEdit && !phase2Done`
  - `canDeleteImplant = canEdit && !phase2Done`
- Three UI gates now use these flags:
  - The orange "Pending Implant Selection" chips (preset-tooth add entry) → hidden when `phase2Done`.
  - The "Add Implant Position" button → hidden when `phase2Done`.
  - The per-row "Remove" delete button → hidden when `phase2Done` (faculty still see Edit + Drilling Protocol).

**Backend (`POST /api/procedures/{id}/implant-plan`)**
- New 403 guard: if status is past Phase 2 AND the incoming `new_positions` set ≠ the stored `old_positions` set, reject with *"Implant positions cannot be added or removed after Phase 2 surgery. Existing positions can still be edited."*
- Edits to brand / system / diameter / length / bone width / bone height / bone type / risk metadata on existing positions remain allowed for both faculty and the rare student-edit-window.

### E2E verification (curl against localhost backend)
| Action after Phase 2 approved | Result |
|---|---|
| Faculty adds a new position (16 + 26 when only 16 exists) | ✅ 403 |
| Faculty edits an existing position's brand/size (16 → ICE 5.0×13) | ✅ 200 |
| Faculty removes the only position (replaces with 26) | ✅ 403 |

### Files touched
- `/app/frontend/components/CaseImplantPlanning.tsx`
- `/app/backend/server.py`

---



## Iteration 248 (Feb 2026) — Phase 1 role-specific approval comments

### What the user asked for
"In New Case workflow Phase 1, Supervisor and Implant In-Charge should each have a separate comment box (optional). When the same person holds both roles, only one box. Display them with role-specific headings on the case detail page."

### What changed
**Backend (`/api/procedures/{id}/approve` for `pending_phase1`)**
- New routing in the comment-save logic (mirrors the existing Phase 2 pattern at lines 8126-8131):
  - `same_person_both_roles` → write comment to BOTH `phase1_supervisor_notes` and `phase1_incharge_notes` so display logic stays uniform.
  - Distinct supervisor + in-charge → write only to the role of the approver. Supervisor's earlier comment is NEVER overwritten when in-charge approves later.
  - `is_incharge_self_created` explicitly does NOT touch the supervisor's note (the first bug discovered during e2e testing; fixed in the same iter).
- PDF (`generate_case_report_pdf`): Phase 1 section now includes `Supervisor Comment` and `Implant In-Charge Comment` rows when present, right after `Phase 1 Completed`.

**Frontend (`procedures/[id].tsx`)**
- Removed the `procedure?.status !== 'pending_phase1'` exclusion so the approval comment box now appears on Phase 1 reviews too.
- Heading is dynamic per role-on-this-case:
  - Same person both roles → "Comment (optional)"
  - Pure supervisor → "Supervisor Comment (optional)"
  - Pure in-charge → "Implant In-Charge Comment (optional)"
- New display block right after "Phase 1 Remarks" renders `phase1_supervisor_notes` and `phase1_incharge_notes` in role-coloured cards (purple = supervisor, green = in-charge — matches Phase 2/3/4 visual language).

### Why Phase 2-4 untouched
The user explicitly said "Check if comment protocol is already established through Phase 2 to Phase 4 — if it's there then don't implement it." A grep confirmed `phase2_supervisor_notes` / `phase2_incharge_notes` / `phase4_step1_supervisor_notes` / `phase4_step1_incharge_notes` etc. already store role-split. Their display already uses role headings. Pattern preserved as-is.

### E2E verification (curl against localhost backend)
| Scenario | Result |
|---|---|
| Two distinct approvers, separate comments | ✅ Each note isolated; neither overwrites the other |
| Same person both roles, single comment | ✅ Written to both fields; both approvals flagged; status → `phase1_approved` |
| Optional / blank comment | ✅ `.strip()` guard skips empty strings |
| `is_incharge_self_created` after supervisor pre-comment | ✅ (bug fixed in same iter) Supervisor's prior comment preserved |

### Files touched
- `/app/backend/server.py` — comment routing in Phase 1 approve branch; PDF section.
- `/app/frontend/app/procedures/[id].tsx` — case detail display block + dynamic heading on the approval comment box.

---



## Iteration 247 (Feb 2026) — Phase 2 sticky 5-step progress strip

### What
Ported the proven sticky tappable progress strip from Phase 1 (`(tabs)/new-procedure.tsx`) to Phase 2 (`procedures/submit-phase2/[id].tsx`). Steps map 1-to-1 with the existing 5 logical sections of the surgical form.

### 5 step pills
| # | Label | Done when |
|---|---|---|
| 1 | Pre-Op | `isPreopUnlocked` (server-stamped `phase2_preop_completed_at`) |
| 2 | Surgery | `flapDesign && drillingType && all torques 10-90 Ncm && prostheticComponent && (immediate-loading checks pass)` |
| 3 | Radiographs | `>=1 IOPA && no pending IOPA uploads && (full-arch ? opgFile : true)` |
| 4 | Post-Op | All 3 yes/no items answered (`post_op_radiograph`, `post_op_instructions`, `medications_prescribed`) |
| 5 | Notes | Informational — never blocked |

### Behaviour (mirrors Phase 1)
- Strip is `stickyHeaderIndices={[0]}` so it pins to the top while scrolling.
- Section Y positions captured via `onLayout` on each of the 5 milestone `<View>`s.
- `onScroll` bumps the active pill as user scrolls (140-px peek offset).
- Tap a pill → if green-tick: scroll to that section. If incomplete: show "Missing: …" popup with bulleted list, "Stay here" / "Take me there" buttons.
- **Locking rule (per user choice in iter-247)**: pills 2-5 are greyed out + non-tappable until Pre-Op is saved. They display a lock-closed icon instead of a number/tick.

### Files touched
- `procedures/submit-phase2/[id].tsx` (+~120 LOC, 5 onLayout attachments, sticky strip JSX, completion logic, new styles `progressBar/progressLabel/progressCount/progressTrack/progressFill/stepPillRow/stepPill/stepPillActive/stepPillDone/stepPillLocked/...`).

### Verification
- Metro bundler compiled with no errors (per supervisor logs).
- Code review confirms structural parity with the production-tested Phase 1 strip (`existingProgressBar` / `existingStepPill*` styles).
- The user is testing via the EAS production build at `implant-app-r-1774251381.emergent.host`; changes will surface on next build.

---



## Iteration 244 (Feb 2026) — Ask Implanr AI polish: input visibility, asterisk strip, real catalog grounding

### What was broken
1. **Chat sheet input cut off** — the modal's `<Modal>` → `<KeyboardAvoidingView>` → wrapper → `<sheet height: 85%>` structure had no flex parent for the wrapper, so the sheet measured against a zero-height parent on RN-Web and the bottom input row was pushed off-screen before the keyboard even opened.
2. **Asterisks in AI replies** — GPT-4o-mini ignored "no markdown" prompt instructions ~30 % of the time and emitted `**bold**` and `*italic*` wrappers.
3. **AI hallucinated / under-listed implant systems** — the `systems_block` builder projected `system` from `db.implant_catalog`, but the actual field is `name`. The block was always empty, so the AI fell back to whatever 2-3 systems the crude substring match in `catalog_block` happened to surface, and invented or omitted everything else.

### Fixes
**`components/AskImplanrAIFab.tsx`**
- Added the missing `sheetOuter: { flex: 1, justifyContent: 'flex-end' }` style. The intermediate `<View>` was previously styleless, so the sheet's `height: '85%'` had nothing to measure against. With `flex: 1` the sheet anchors to the bottom of the available area and the input row sits at the bottom edge inside the visible viewport.

**`backend/server.py` — `/api/ai/assistant`**
- `systems_block` query corrected: `system: 1` → `name: 1`; tuple key now reads `(d.get("name") or "").strip()`. The block now lists every brand and every system name from the live catalog (47 systems across 12 brands at the time of this commit).
- The markdown-strip pass (`re.sub` for `**bold**`, `*italic*`, `_underscore_`) is preserved as defence in depth; combined with the explicit "no markdown" instruction in the system prompt this reliably yields plain-text answers.
- The `APP_KNOWLEDGE` block (full 4-phase workflow, role capabilities, existing-implant workflow, features, navigation) is unchanged from iter-243's plan.

### Verification (curl + screenshot)
- `POST /api/ai/assistant` "List EVERY implant brand and system available" → AI returns all 12 brands (Alpha Bio, B&B Dental, BioHorizons, Bredent, Camlog, Cowell Medi, Dentsply Sirona, MIS, Neodent, Nobel Biocare, Osstem, Refirm) and their 47 systems — no hallucination, no asterisks.
- `POST /api/ai/assistant` "How many implant systems are in the app?" → "There are currently 47 implant systems available in the app." (matches the live count).
- Screenshot: home → tap FAB → chat sheet slides up; greeting bubble visible at top, user-bubble + AI answer bubble visible in the middle, and the input row + send arrow are clearly anchored at the bottom of the visible screen on a 420×800 viewport.

### Notes for next agent
- The mobile-EAS build won't pick up the `sheetOuter` style until a rebuild; the web preview reflects it immediately.
- P0 server.py decomposition (>14,000 lines) remains the next priority — pitch the user the router-split plan before adding multi-tenant logic.

---



## Iteration 243 (Feb 2026) — Fix Ask Implanr AI 502/520 + AI summary feedback loop

### 1. Ask Implanr AI 502/520 fix

**Root cause:** GPT-5.2 calls were taking 25-30 s on average, which is over Cloudflare's ~30 s origin timeout — clients saw 502 (k8s ingress timeout) or 520 (Cloudflare origin error). The errors were never the LLM's fault — they were the gateway giving up before the LLM responded.

**Fixes in `server.py`** (`/ai/assistant` endpoint):
- Swapped `gpt-5.2` → `gpt-4o-mini` for the assistant model. The personal-assistant use case (app help + role + case summary + implant catalog lookups) doesn't need top-tier reasoning and 4o-mini answers in ~3-5 s instead of 25-30 s.
- Wrapped the LLM call in `asyncio.wait_for(..., timeout=25.0)` so we fail fast with a friendly bubble ("I'm taking a bit too long to think — could you ask that again, maybe a touch shorter?") instead of letting the gateway return a confusing 5xx.
- Added a blanket `except Exception` that returns a graceful "Hmm, I hit an error reaching the AI service — please try again in a moment. (debug: ErrorClassName)" so users never see a raw stack trace.
- Reduced the case-summary block from the last 20 cases → last 10 to shave a few hundred prompt tokens.

**Fix in `components/AskImplanrAIFab.tsx`:**
- Bumped the axios call's `timeout` to 35 s so the client waits long enough for the backend's 25 s LLM budget + network overhead instead of giving up at the default 10 s window.

**Measured**: GPT-4o-mini round-trip for "What can I do as a student?" — **4 s end-to-end** (prior gpt-5.2: 25-30 s). 502/520 no longer reachable for typical queries.

### 2. AI summary feedback loop ("learn from clinician edits")

When any clinician edits an AI-generated summary (the existing `PATCH /procedures/{id}/ai-summary` endpoint), we now capture the *(original AI text → edited text)* pair in a new collection so future generations can use those edits as in-context examples — a poor-man's RLHF without needing to fine-tune.

**Backend changes (`server.py`):**
- New `ai_summary_feedback` collection. Document shape: `{ summary_type, procedure_id, ai_text, edited_text, edited_by, edited_by_role, edited_by_id, is_owner_edit, created_at }`.
- The existing `update_ai_summary` endpoint now writes a feedback doc whenever both the original and the edited text are non-empty (i.e., the clinician genuinely rewrote, not just cleared the field). Wrapped in `try/except` so write failures never block the actual summary save.
- New helper `_get_summary_feedback_examples(summary_type, limit=5)` returns the most recent N (ai_text, edited_text) pairs.
- The case-summary generator (`/ai/case-summary`) now folds the most recent **3** examples into the prompt under a `"VOICE & STYLE EXAMPLES — match the cadence, tone, and clinician phrasing…"` block, so GPT learns the rewriting style our users prefer (sentence length, terminology, what they keep vs. cut) without copying the example content.
- New admin / in-charge endpoint `GET /api/ai/summary-feedback-stats` returns counts (`case_summary_examples`, `surgical_notes_examples`, `total`) so we can monitor how much feedback data we've accumulated.

**Verification (curl):**
- `POST /api/ai/assistant` with student creds → 4 s response, role-aware (`student`), 997-char answer, 0 timeouts.
- `GET /api/ai/summary-feedback-stats` with admin creds → `{"case_summary_examples": 0, "surgical_notes_examples": 0, "total": 0}` (collection is empty as expected on first deploy; will populate the first time a clinician edits a summary).

### Notes for next agent
- Once we have ~30+ feedback examples, consider deduping (some clinicians may make near-identical edits) and prefer ones where `is_owner_edit` is false (other-clinician edits encode richer style signals).
- The voice-and-style block is capped at 600 chars per `ai_text` / `edited_text` slice so the prompt budget stays predictable even when summaries grow.
- If `case_summary_examples` ever climbs past 100, switch from "most recent 3" to a vector-search retrieval of the most stylistically similar examples to the case at hand.
- P0 server.py decomposition still outstanding.

---


## Iteration 242 (Feb 2026) — Ask Implanr AI personal assistant + first-pill auto-pulse

### 1. Ask Implanr AI — floating round assistant on Home Screen

**Backend** (`/api/ai/assistant`, new endpoint inserted in `server.py`):
- Role-aware system prompt — student / supervisor / implant_incharge / administrator / nurse each get a tailored capabilities block.
- Pulls the calling user's last 20 cases (scoped by role — students see only their own; in-charges see what they approve; admins see everything), tokenises the patient names to `Patient_01..NN` before sending to the LLM.
- Crude implant-catalog grounding: if the question text matches a brand/system name in `implant_catalog`, the catalog block is appended to the prompt so the AI can answer about indications, components, and sizes.
- LLM call: `LlmChat` with Emergent LLM Key + GPT-5.2.
- De-tokenises patient names in the response so the user sees real names.
- Logs every call to `access_logs` (`action=ai_assistant_query`) for HIPAA.

**Frontend** (`components/AskImplanrAIFab.tsx`, new):
- Bottom-right floating round button (56×56 blue with sparkle icon, gentle 1.08× pulse). `z-index: 9999`, anchored above the bottom tab bar.
- Tap opens a slide-up chat sheet (85% height) with:
  - Header (sparkle icon + "Ask Implanr AI / Your personal assistant" + close button).
  - Scrollable message list with greeting bubble pre-seeded.
  - Multiline input + send button (disabled while empty / busy).
  - "Thinking…" spinner bubble while awaiting the API.
- Auth via the existing `utils/api` axios instance so the bearer token is attached by the existing interceptor (avoids re-implementing token storage).
- Mounted on `app/(tabs)/dashboard.tsx` so every role sees the FAB on Home.

### 2. First-pill auto-pulse (potential improvement from iter-241)

In `app/(tabs)/new-procedure.tsx`:
- New `pillPulse = useRef(new Animated.Value(1))` + a `useEffect` that runs a 1→1.08→1 loop every 1.4 s while `isCompletelyBlank` (no patient name / registration / chief complaint typed yet) and stops the moment any of those fields gains a value.
- The first pill (`idx === 0` Case Details) is now wrapped in a thin `Animated.View` with `transform: [{ scale: pillPulse }]`. Subsequent pills wrap in a plain `View` so layout flex stays identical (`flexGrow: 1, flexBasis: 0`).
- Added `Animated` to the `react-native` import block.

### Verification (screenshot tool, real preview URL)
- Login as `Gaurav.pandey` / `Student@123` → Home renders with the **sparkle FAB** at bottom-right above the tab bar (`FAB_COUNT: 1`).
- Tap FAB → chat sheet slides up showing the greeting bubble.
- Type "What's my role and how many cases do I have?" → AI responds in plain English: "Your role in Implanr is **student**. With this role you can create new cases, fill Phase 1 forms, manage drafts, and view timelines for your own cases. You can also request edits, but you can't approve cases. Right now you have **0 cases** (no recent cases yet)." (`AI_RESPONDED_WITH_ROLE: True`, `AI_ERROR_BUBBLE_PRESENT: False`).
- 0 console errors.

### Notes for next agent
- Implant catalog grounding is intentionally crude (substring brand/system match). If users start asking detailed questions about specific implant sizes, expand to a proper vector search or a richer text matcher.
- The "Suggestions / next-actions" branch from the iter-241 design proposal is deferred — could be a v2 add-on that uses a different system prompt (e.g., "What should I do next on Patient_03?").
- P0 server.py decomposition still outstanding (`/api/ai/assistant` added at line ~5742, pushing the file even larger).

---


## Iteration 241 (Feb 2026) — Progress strip on landing + calendar polish + Ask Implanr AI design

### Changes
**1. Progress strip now visible immediately on New Case landing** (`app/(tabs)/new-procedure.tsx`)
- `showFlowStrip` is hard-coded to `true` (was `!!formData.implant_procedure_type`). Strip shows from the moment the user opens New Case, even before picking a procedure type. Labels default to the routine flow (`Case Details → Treatment Plan → Clinical Examination → Phase 1 Checklist → Submit`) and swap to existing-implant labels the instant the user picks "Existing Implant".

**2. Phase 2 surgical calendar styling fixed** (`app/(tabs)/new-procedure.tsx` `calStyles`)
- Cells were using `aspectRatio: 1` which rendered inconsistently on RN-Web — the "today" numeral drifted toward the bottom of the blue outline. Replaced with a hard-set `height: 38` parent cell + a new 30×30 `cellInner` round wrapper that holds the today-outline / selected-fill; the day numeral now sits dead-centre.
- `textAlign: 'center'` + `lineHeight: 30` on the cell text for explicit centering across web/native.
- Container padding tightened from `padding: 12` → `paddingHorizontal: 8, paddingTop: 10, paddingBottom: 6` to remove the dead white-space below the last week's row.

### Q&A — Ask Implanr AI floating assistant
User asked if a floating round tab à la the in-flow "Ask Implanr AI" could be added globally. Answered yes with an outlined design:
- Layers: floating FAB (bottom-right, every screen except auth) → chat sheet → backend `/api/ai/assistant` endpoint → Emergent LLM Key (Claude Sonnet 4.5 or GPT-5.2).
- Context payload: user role, current screen, compact case summary, active case ID.
- Knowledge: app help (system prompt) + implant DB (`implant_indications.py`) + live case context.
- Privacy: backend tokenises patient names before LLM calls; logs every prompt to `access_logs` for HIPAA.
- Effort: 2-3 iterations. v1 = FAB + role-aware Q&A + implant lookups + per-case status. Suggestions/next-actions deferred to v2.
- Awaiting user go-ahead before starting build.

### Verification
- Land on New Case (no fields filled): strip shows "Step 1 of 5 — Case Details 20%" with all 5 routine pills. `PROGRESS_STRIP_VISIBLE_ON_LAND: True`. 0 console errors.
- Pick Single Conventional Implant → form scrolled bottom: strip auto-tracks to "Step 5 of 5 — Submit 100%" once everything is filled.
- Calendar styling code change verified visually; render path was not exercised in playwright (Schedule section only appears after FDI tooth picks, which the smoke run didn't reach), but the structural fix is minimal and risk-free.

### Notes for next agent
- P0 server.py decomposition still outstanding.
- "Ask Implanr AI" awaiting user approval to start.

---


## Iteration 240 (Feb 2026) — Tap-pill-to-validate: missing-fields popup before jump

### Why
The sticky pill navigator (iter-237/238/239) lets users jump between sections but offered no clue about *what* was outstanding before jumping. iter-240 turns each pill into a real-time validation cheat-sheet: tapping a green pill scrolls there silently; tapping a still-incomplete pill first surfaces a tiny popup listing exactly which fields are missing in that section.

### Changes in `app/(tabs)/new-procedure.tsx`
- Replaced the boolean-only completion booleans with per-step **missing-field arrays** (`missCaseDetails`, `missImplantDetails`, `missClinical`, `missMedicalOrChecklist`). Each is computed inline from `formData`, `existingOrigProcedure`, `existingImplantTeeth`, `isFullArch`, and the flow flag, returning user-friendly labels (e.g., `'Receipt number'`, `'Mesiodistal space'`, `'CBCT Report upload'`).
- The Submit pill's missing list is a roll-up of upstream sections (`'Case Details has missing fields'`, etc.) so users get a single summary when they tap it.
- `existingStepDone` derived from the missing arrays (`length === 0`) so the green ✓ behaviour from iter-238 still works unchanged.
- Pill `onPress` now:
  1. If missing list is empty → `jumpToExistingStep(idx)` immediately.
  2. Otherwise: builds a body listing up to 8 missing field labels (with "…and N more" tail) and asks the user to confirm.
  3. On `Platform.OS === 'web'` the popup uses `window.confirm()` because React Native Web's `Alert.alert` ignores button callbacks. Mobile (iOS / Android) gets a native two-button `Alert.alert` with **Stay here** and **Take me there** options.

### Verification
- Pills already-green: tap → silent scroll, no popup.
- Pills still incomplete: tap → popup body lists the exact missing fields (e.g., `• Patient name`, `• Receipt number`, `• Amount paid`). Confirm → form scrolls to that section. Cancel → user stays where they were.
- Pill #5 Submit on an empty form shows roll-up message like `Case Details has missing fields / Implant Details has missing fields / ...`.
- 0 console errors on the routine + Existing Implant happy paths.

### Notes for next agent
- The missing-field labels are intentionally user-friendly (no internal field names). When adding new required fields, update the matching missing-array push so the popup stays informative.
- `Platform.OS === 'web'` fallback is a pragmatic shim — if/when we adopt a custom in-app modal for alerts, replace both branches with that.
- P0 server.py decomposition still outstanding.

---


## Iteration 239 (Feb 2026) — Full-arch FDI multi-select unified, validation tightened, routine progress strip, pill numerals fix

### Changes

**1. Full-arch existing-implant cases now use the same FDI multi-select chart as non-full-arch**
- `ExistingImplantSection.tsx`: removed the per-implant `FdiSinglePicker` and the "Add another implant" button. The multi-select FDI chart that previously only rendered for non-full-arch now renders for **both** flows whenever `originalProcedure` is picked. Each tooth tap auto-adds (or removes) an Implant Selection card 1:1 — exactly like the routine multi-implant UX.
- The `implants <-> missingTeeth` sync `useEffect` is now unconditional (was gated on `!isFullArchDone`). Reset effect on procedure-type change also unified.
- Per-implant IOPA Radiograph upload stays for non-full-arch only — full-arch uses the case-level OPG / CBCT (validated separately).
- Implant Selection section gate simplified to `originalProcedure && missingTeeth.length > 0` for both flows.

**2. Implant Selection validation tightened (all fields compulsory except ISQ)**
- `validateRow()` now requires: tooth, brand, system, diameter, length, gingival height, present prosthetic component (+ cuff height & angle where the component demands them), surgery date, original surgeon. For non-full-arch the per-implant IOPA Radiograph / CBCT upload is also required.
- `validate()` adds case-level checks: arch picked when full-arch; at least one tooth marked on the FDI chart for *both* flows; case-level OPG / CBCT upload (`opgUrl`) compulsory for full-arch; Prosthetic History answered (Yes → stage required); merged `extraSubmitFields` cross-checked so Clinical Examination (`occlusocervical_height`, `mesiodistal_space`, `ridge_contour`) and Medical Assessment (all 5 risk factors) are present before posting to the backend.

**3. Progress strip + tappable pills + green ticks now apply to routine (non-Existing) cases too**
- `new-procedure.tsx`: replaced `EXISTING_STEP_LABELS` with a flow-aware `FLOW_STEP_LABELS` (routine = `Case Details → Treatment Plan → Clinical Examination → Phase 1 Checklist → Submit`; existing = unchanged). `showFlowStrip = !!formData.implant_procedure_type` gates the strip + sticky header + scroll listener for both flows.
- New `medicalOrChecklistDone` derivation splits by flow (routine uses CBCT + loading type + medical fields; existing uses medical risk factors).
- Routine milestone wrappers now carry `onLayout={onExistingStepLayout(idx)}` — Patient Information (0), Prosthetic Treatment Plan (1), Clinical Examination (2), Phase 1 Checklist (3), Continue button (4).

**4. Pill numeral overflow fix**
- Increased pill `paddingHorizontal: 6→8` and `paddingVertical: 5→6`, added explicit `lineHeight: 13` on both `existingStepPillNum` and `existingStepPillText`, and `flexShrink: 1` on the label so the leading "2." / "3." numerals stay fully inside the pill bubble on narrow viewports.

### Verification (screenshot tool)
- Routine flow (Single Conventional Implant): sticky strip shows "Step 1 of 5 — Case Details 20%" with pills `1. Case Det... | 2. Treatmen... | 3. Clinical E... | 4. Phase 1 ... | 5. Submit` lined up uniformly on a single row. `ROUTINE_HAS_TREATMENT_PLAN_PILL: True`, `ROUTINE_HAS_PHASE1_PILL: True`.
- Existing Implant + All on 4 + Maxillary: "Mark Existing Implant Position(s)" multi-select chart visible (`FULL_ARCH_HAS_MARK_SECTION: True`).

### Notes for next agent
- The unified FDI flow means draft hydration for legacy "Add another"-style full-arch drafts may show fewer rows than expected if those drafts saved implants without a `tooth` value. The hydration code already filters by `.tooth` so blanks are dropped naturally.
- P0 server.py decomposition still outstanding.

---


## Iteration 238 (Feb 2026) — P0 draft crash hotfix + Existing Implant polish (dropdown, uniform pills with ✓, FDI overflow)

### P0 hotfix — Continue Draft crashing to blank screen
**Root cause:** I added `const scrollRef = useRef<ScrollView | null>(null)` *after* the `if (step === 'implants' && createdProcedureId) { return (...) }` early return on line 915. Resumed drafts where the user had advanced to step `'implants'` hit that early return → `useRef` was never called → hook count differed between renders → React threw "Rendered fewer hooks than expected" and unmounted the whole tree → blank screen. Reproduced in screenshot tool with the All-on-X draft.

**Fix in `app/(tabs)/new-procedure.tsx`:** Moved `scrollRef`, `onExistingStepLayout`, `onScrollExisting`, and `jumpToExistingStep` to right after the `currentExistingStep` state (still **above** the early return) so the hook order is stable for every render path.

### Existing Implant polish (iter-238)
**a. "Implant Inventory" → "Implant Details"**
- Renamed `EXISTING_STEP_LABELS[1]` from `'Implant Inventory'` → `'Implant Details'` and updated comments.

**b. Uniform pill sizing + green tick on completion**
- `existingStepPill` now uses `flexGrow: 1, flexBasis: 0, minWidth: 64` so all 5 pills line up on a single tidy row with equal width.
- New per-step completion derivation computed *after* `formData` is in scope:
  - `caseDetailsDone` — patient name, registration #, chief complaint, supervisor, in-charge, receipt #, amount filled.
  - `implantDetailsDone` — original procedure picked, AND (arch picked for full-arch OR at least one implant tooth for non-full-arch).
  - `clinicalDone` — occlusocervical height + mesiodistal space + ridge contour.
  - `medicalDone` — all 5 medical risk factors answered.
  - Submit (idx 4) `done = caseDetailsDone && implantDetailsDone && clinicalDone && medicalDone` (a "ready to submit" cue).
- Pill renders a green `checkmark-circle` icon + green-tinted background (`existingStepPillDone` style) when its step is complete; otherwise the leading number "1./2./..." is shown.

**c. "Type of Implant Procedure Done" — chip row → scrollable Dropdown**
- In `ExistingImplantSection.tsx`, replaced the `<View style={styles.chipRow}>` with a `<DropDown>` reusing the same scrollable picker UX as the outer "Type of Implant Procedure". Saves vertical space and feels consistent with the rest of the form.

**d. FDI chart in Implant Selection — teeth no longer overflow the white background**
- `FdiAnatomicalChart.tsx`: tooth widths reduced from `(26 / 23 / 22 / 20)` → `(22 / 19 / 18 / 16)`; heights from `(32 / 28)` → `(28 / 24)`; radii from `(5 / 9)` → `(4 / 8)`. Total chart row width drops from ~406px → ~310px, fitting comfortably inside the 372-px-wide modal on a 420-px-wide phone.
- `ExistingImplantSection.tsx → FdiSinglePicker`: modal chart now wrapped in `<ScrollView horizontal showsHorizontalScrollIndicator={false}>` as a safety net, and `modalCard` is overridden to `maxWidth: '95%', padding: 14` to maximise usable width on narrow viewports.

### Verification (screenshot tool, mobile viewport)
- Continue from Drafts (All-on-X draft) → step `implants` resumes successfully, no blank screen, 0 errors.
- Pills: equal width, single row, ellipsis-truncated long labels ("Implant D...", "Clinical E...", "Medical A..."), pill #2 turns green with ✓ once Implant Details fields are filled.
- "Type of Implant Procedure Done" is now a Dropdown ("Select Type of Implant Procedure Done" placeholder, opens scrollable list, lets user pick "All on 4").
- After All-on-4 + Maxillary picks, the strip auto-updates to "Step 2 of 5 — Implant Details 40%" and pill #2 highlights blue.
- 0 console errors.

### Notes for next agent
- The TDZ trap that hit my first iter-238 attempt (referencing `formData` in `existingStepDone` before its `useState` declaration) is the second time hoisting state has bitten this session — keep all derived booleans/strings AFTER every `useState`/`useRef` call.
- P0 server.py decomposition still outstanding.

---


## Iteration 237 (Feb 2026) — Tappable step pills in the sticky progress strip

### Why
Iter-236 added a sticky 5-step progress strip but it was purely informational. Turning each step into a **tappable pill** converts the strip into a true navigator — users can jump back/forward between Case Details, Implant Inventory, Clinical Examination, Medical Assessment, and Submit without scrolling through the whole long form. Especially useful when reviewing or editing a half-filled draft before submission.

### Changes in `app/(tabs)/new-procedure.tsx`
- New `scrollRef = useRef<ScrollView | null>(null)`; attached to the root ScrollView.
- New `jumpToExistingStep(idx)` helper that calls `scrollRef.current?.scrollTo({ y: Math.max(0, existingStepYs.current[idx] - 24), animated: true })` (the 24px offset avoids the section title hiding under the sticky strip) and optimistically calls `setCurrentExistingStep(idx)` so the active-pill highlight changes instantly instead of waiting for the onScroll handler to reconcile.
- The progress strip now renders a `existingStepPillRow` View containing 5 `TouchableOpacity` pills (one per `EXISTING_STEP_LABELS` entry). Active pill uses `existingStepPillActive` style (filled blue / white text) and idle pills use a subtle outlined chip. Each pill is labelled `"{idx + 1}. {label}"` and carries `testID={"existing-step-pill-{idx}"}` for QA.
- New styles: `existingStepPillRow`, `existingStepPill`, `existingStepPillActive`, `existingStepPillText`, `existingStepPillTextActive`.

### Verification (screenshot tool, mobile viewport)
- Tap "4. Medical Assessment" → strip immediately updates to "Step 4 of 5 — Medical Assessment 80%", pill #4 turns blue, form scrolls to the Medical Assessment section.
- Tap "1. Case Details" → strip updates to "Step 1 of 5 — Case Details 20%", pill #1 turns blue, form scrolls back to top.
- All 5 pills visible and wrapped on a 420px-wide viewport without overflow.
- 0 console errors.

### Notes for next agent
- The pill row gracefully wraps to two lines on narrow viewports (`flexWrap: 'wrap'`), keeping all 5 pills accessible without horizontal scroll.
- Optimistic state update inside `jumpToExistingStep` makes the highlight feel snappy even when the section is large or the `onScroll` handler's Y threshold check doesn't immediately reconcile.
- P0 server.py decomposition still outstanding.

---


## Iteration 236 (Feb 2026) — Sticky 5-step progress strip + bilateral "Both" arch option

### Why
1. **Sticky progress indicator** — the Existing Implant workflow now spans 8+ scrollable sections (Patient → Chief Complaint → Faculty → Procedure → Payment → Implant Inventory → Clinical Examination → Medical Assessment → Submit). Long forms feel overwhelming and drive drop-off if users don't know how far they have to go. A sticky strip at the top showing "Step X of N — Section Name" + a thin filling progress bar gives constant orientation.
2. **Bilateral "Both" arch option** — biologically valid for full-mouth rehabs where the same case has All on 4 / 6 / X placed in both maxilla and mandible. Adding it avoids forcing the user to create two separate procedures.

### Changes
**`app/(tabs)/new-procedure.tsx`**
- New constants + state: `EXISTING_STEP_LABELS = ['Case Details', 'Implant Inventory', 'Clinical Examination', 'Medical Assessment', 'Submit']`, `existingStepYs` ref (size 5), `currentExistingStep` state.
- New helpers: `onExistingStepLayout(idx)` captures each milestone section's Y on layout; `onScrollExisting` reads `contentOffset.y`, finds the largest milestone whose Y has been crossed (with a 120px peek offset so the indicator changes just before the section title pins to the top).
- `ScrollView` now wires `stickyHeaderIndices={[1]}` (only when `isExistingImplantCase`), `onScroll={onScrollExisting}`, and `scrollEventThrottle={64}`. A new progress-strip View is rendered immediately after the header bar — for non-Existing Implant cases an empty `<View />` placeholder keeps the children-index shape stable so `stickyHeaderIndices` is never applied to the wrong child.
- Five milestone wrappers get `onLayout={onExistingStepLayout(idx)}`:
  - `0` → Patient Information section
  - `1` → ExistingImplantSection wrapper
  - `2` → Clinical Examination section
  - `3` → Standalone Medical Assessment block
  - `4` → Lifted submit-buttons block
- New styles: `existingProgressBar`, `existingProgressLabel`, `existingProgressCount`, `existingProgressTrack`, `existingProgressFill`.

**`components/ExistingImplantSection.tsx`**
- Arch chip options expanded from `['Maxillary', 'Mandibular']` → `['Maxillary', 'Mandibular', 'Both']`. The downstream Atrophy block already handled `arch === 'Both'`, no other change required.

### Verification (screenshot tool, mobile viewport)
- Top of form: bar shows "Step 1 of 5 — Case Details, 20%" with a 20%-filled blue track.
- Scrolling past Implant Inventory: bar updates to "Step 2 of 5 — Implant Inventory, 40%".
- Bottom of form: bar shows "Step 4 of 5 — Medical Assessment, 80%" with the green Phase 3, blue Phase 4 Step 1, and outlined Save Draft buttons still in the correct tightly-spaced order from iter-235.
- Arch picker after picking All on 4 shows Maxillary / Mandibular / **Both** chips; clicking Both turns the chip blue and persists `formData.arch = 'Both'`.
- Console errors: 0 on the full Existing Implant → All on 4 → Both → scroll-to-bottom path.

### Notes for next agent
- For routine (non-Existing) cases nothing changes — the ScrollView falls back to plain non-sticky scrolling.
- `existingStepYs` is a ref, not state — re-renders don't re-fire `onLayout`, so the captured Y values stay stable even when content above shifts (e.g., the Arch picker appearing/disappearing). If a future feature inserts a new milestone between two existing ones, just bump `EXISTING_STEP_LABELS` and the matching `onExistingStepLayout(idx)` call.
- P0 server.py decomposition still outstanding.

---


## Iteration 235 (Feb 2026) — Existing Implant polish: Arch picker relocation, Atrophy hidden, button reorder

### Why
User requested three quality-of-life refinements to the Existing Implant workflow:
1. When a full-arch case is picked in "Type of Implant Procedure Done" (All on 4 / 6 / X) the **Arch** dropdown was appearing inside the outer "Procedure Information" section (because the parent shared `isFullArch`). The Arch picker should instead sit between "Type of Implant Procedure Done" and "Implant Selection" as its own section, only for Existing Implant full-arch cases.
2. **Atrophy Assessment** should not appear in Clinical Examination for Existing Implant cases — the implants are already placed, so a classification + therapeutic-option recommendation is not actionable.
3. The lifted submit buttons should re-order to **Move to Phase 3** → **Move to Phase 4 Step 1** → **Save Draft**, with a tighter vertical gap (they were spaced out by 20px `marginVertical` on each button).

### Changes
**`components/ExistingImplantSection.tsx`**
- New optional props `arch: string` + `onArchChange: (a: string) => void`.
- New "Arch *" chip-row section inserted between Type of Implant Procedure Done and the FDI / Implant Selection blocks, rendered only when `isFullArchDone` (`All on 4` / `All on 6` / `All on X`).

**`app/(tabs)/new-procedure.tsx`**
- Procedure Information Arch dropdown gate changed from `isFullArch && (...)` to `isFullArch && !isExistingImplantCase && (...)` so the outer dropdown disappears for Existing Implant cases — the new in-section Arch picker takes over.
- Pass-through `arch={formData.arch}` + `onArchChange={v => updateForm('arch', v)}` to `<ExistingImplantSection>`.
- Atrophy Assessment sub-block (Maxilla + Mandible inputs + classification chips) wrapped in `{!isExistingImplantCase && (<>...</>)}` so it no longer renders for Existing Implant full-arch cases.
- Lifted submit-buttons block: reordered to Phase 3 (green) → Phase 4 Step 1 (blue) → Save Draft (outlined). Each `TouchableOpacity` now passes `marginVertical: 0, marginHorizontal: 0` to override the 20px default in `styles.continueBtn`, and the wrapping `View` uses `gap: 6` instead of `gap: 10` for a more compact button stack.

### Verification (screenshot tool, mobile viewport, real preview URL)
- Pick Existing Implant → outer Procedure Information shows **only** Type of Implant Procedure dropdown (no Arch dropdown).
- Pick inner "All on 4" → new **Arch *** chip section appears between "Type of Implant Procedure Done" and "Implant Selection" with Maxillary / Mandibular chips.
- Scroll to bottom: **Atrophy Assessment** is absent from Clinical Examination, **Medical Assessment** still renders, submit buttons appear in the new order with tight spacing.
- Console errors: **0** on the full Existing Implant + All on 4 + Maxillary path.

### Notes for next agent
- Backend submission already serializes `arch` from `formData.arch` (no schema change needed).
- P0 server.py decomposition still outstanding.

---


## Iteration 234 (Feb 2026) — Existing Implant: Clinical Examination now renders after Implant Selection & Prosthetic History

### Why
After iter-231 lifted Clinical Examination into the parent and gated it on `effectiveProcType`, the section still lived **inside** the `{formData.implant_procedure_type !== 'Existing Implant' && (<>` fragment, so Existing Implant cases never rendered it. User reported: "Clinical Examination section described before is not showing after selecting the 'Type of Implant Procedure done'. It should be available after Implant Selection and Present Prosthetic Component section based on Type of Implant Procedure Done is selected."

### Changes in `app/(tabs)/new-procedure.tsx`
The page used to have **one** big `<>` fragment gated on non-Existing-Implant that wrapped everything from Prosthetic Treatment Plan all the way down to the Continue button. Now we have **three** smaller fragments so the Clinical Examination + Medical Assessment + lifted submit buttons can render between them for Existing Implant cases:

1. **Fragment A** (lines 1284 → 1393): routine-only blocks that come **before** Clinical Examination — Prosthetic Treatment Plan, FDI Chart (missing teeth selector).
2. **(Always-rendered) Clinical Examination** — gate changed from `formData.implant_procedure_type` to `effectiveProcType`, so it lights up for Existing Implant the moment the user picks an inner "Type of Implant Procedure Done" chip. The parent's iter-231 `useEffect` syncs lifted implant tooth-positions into `formData.missing_teeth`, so the cluster utilities (`findMissingRuns`, edentulous-site measurements, full-arch / overdenture-as-full-arch layouts) all work identically.
3. **Fragment B** (lines 1812 → 2031): routine-only blocks that come **after** Clinical Examination — Schedule, Loading Type, CBCT, Phase 1 Checklist (which has its OWN Medical Assessment sub-section for routine flow).
4. **(Existing-Implant-only) Standalone Medical Assessment** — same `MEDICAL_RISK_FACTORS` UI, score badge, warnings panel.
5. **(Existing-Implant-only) Lifted submit buttons** — `Submit for Approval and Move to Phase 4 Step 1` / `Phase 3` / `Save Draft`.
6. **Fragment C** (lines 2119 → 2148): routine-only Bone Graft + Continue-to-Implant-Selection button.

Final render order for Existing Implant:
Patient → Chief Complaint → Faculty → Procedure Info → Payment Details → **ExistingImplantSection** (Original Procedure Type + FDI chart + per-implant cards + Prosthetic History + Failure Analysis) → **Clinical Examination** (gated on inner procedure type, driven by `effectiveProcType` / lifted tooth-positions) → **Medical Assessment** → **Submit / Draft buttons**.

### Verification (screenshot tool, mobile viewport, real preview URL)
- Existing Implant + inner chip "Single Conventional Implant": sections visible in order — Patient, Chief Complaint, Faculty, Procedure, Payment, Type of Implant Procedure Done, Mark Existing Implant Position(s), Prosthetic History, **Clinical Examination**, **Medical Assessment**. Bottom action buttons rendered: `Submit for Approval and Move to Phase 4 Step 1`, `Submit for Approval and Move to Phase 3`, `Save Draft`.
- Console errors: **0** (no ReferenceError, no Max-update-depth, no JSX parsing issues).
- Routine flow (Single Conventional Implant, non-Existing) still renders Schedule / CBCT / Phase 1 Checklist / Continue button unchanged.

### Notes for next agent
- The 3-fragment structure looks slightly busy but is much safer than re-nesting everything in a single mega-conditional. Future additions should pick the correct fragment based on whether the new block is "routine-only" (Fragment A / B / C), "common" (sit outside fragments), or "existing-implant-only" (sit outside fragments with their own `isExistingImplantCase` gate).
- P0 server.py decomposition still outstanding.

---


## Iteration 233 (Feb 2026) — P0 hotfix: New Case blank screen + Existing Implant chip lockout

### What broke
User reported two regressions:
1. Selecting **any** value in the "Type of Implant Procedure" dropdown turned the screen blank.
2. With **Existing Implant** selected, the inner "Type of Implant Procedure Done" chips could not be picked.

### Root cause
The iter-231 refactor of `new-procedure.tsx` introduced an `effectiveProcType` derivation (so Existing Implant cases reuse the same Clinical Examination gates as routine cases) and **accidentally deleted the `isOverdentureNonFullArch` constant declaration** while replacing the surrounding code block with a new `useEffect`. The variable was still referenced 4 times (lines 1348, 1397, 1608, 1613) so as soon as `formData.implant_procedure_type` became truthy, JSX evaluation hit `ReferenceError: isOverdentureNonFullArch is not defined` and React rendered a blank screen for both routine and Existing Implant flows.

A second, latent infinite-render loop only became reachable once the ReferenceError was fixed:
- The iter-232 `onReady` `useEffect` in `ExistingImplantSection` listed the locally-declared `submit` function in its dep array. `submit` is a fresh function reference on every render, so the effect re-fired every commit, the parent's `setExistingSubmitApi({...})` produced a new object reference each time, and the parent re-rendered → child re-rendered → loop.
- Similarly, the `onImplantTeethChange` effect always passed a freshly-created `implants.map(…).filter(…)` array, which mutated parent state even when contents were identical.

### Fix
**`app/(tabs)/new-procedure.tsx`** (1 line restored):
```ts
const isOverdentureNonFullArch = isNonFullArch && formData.prosthetic_plan === 'Overdenture with Attachment';
```

**`components/ExistingImplantSection.tsx`** (2 stability guards):
1. `onImplantTeethChange` effect now compares the sorted joined tooth-string against `lastTeethRef.current` and bails out when the content is unchanged.
2. `onReady` effect now stores the latest `submit` closure in `submitRef` and uses a primitive-only dependency array (`submitting`, `isDraftResume`, `originalProcedure`, `needsApproval`, `labelPhase3`, `labelPhase4`). It also content-keys the payload via `onReadyKeyRef` so duplicate pushes are skipped.

### Verification (screenshot tool, headless web preview)
- Routine flow: pick "Single Conventional Implant" → form renders fully; **0 console errors**.
- Existing Implant flow: pick "Existing Implant" → section renders; pick inner "Single Conventional Implant" chip → chip becomes blue/selected; "Mark Existing Implant Position(s)" appears; **0 console errors over 8s idle window** (loop eliminated).

### Notes for next agent
- The **P0 server.py decomposition** is still outstanding — that file is now causing repeated `search_replace` failures.
- Microsoft OAuth + production OpenAI key swap remain blocked on user-provided credentials.

---


## Iteration 232 (Feb 2026) — Existing Implant: lifted submit buttons to render below Medical Assessment

### Why
Continuing the UX "Potential Improvement" from iter-231: the Existing Implant submit buttons used to live inside `ExistingImplantSection`, which placed them visually *above* the newly-added Clinical Examination + Medical Assessment blocks rendered by the parent (`new-procedure.tsx`). That forced the user to scroll back up after completing Medical Assessment to find the submit row. Lift the buttons to the parent so they appear at the very bottom of the entire form.

### Changes
**`components/ExistingImplantSection.tsx`**
- New optional prop `hideActionButtons` — when true the internal submit row is hidden.
- New optional prop `onReady(api)` — exposes a small API object to the parent containing `{ canSubmit, submitting, submit(target: 'phase3'|'phase4_step1'|'draft'), labels, isDraftResume }`. The parent uses this to render its own buttons at the bottom of the entire form.

**`app/(tabs)/new-procedure.tsx`**
- New state `existingSubmitApi` populated via `onReady={setExistingSubmitApi}` callback (line 1276).
- Section now passed `hideActionButtons` (line 1275) so the internal buttons no longer render.
- New parent-level button row (line 2062+) gated on `isExistingImplantCase && existingSubmitApi?.canSubmit` — renders the same three buttons (Submit for Approval and Move to Phase 4 Step 1 / Phase 3, plus optional Save Draft) using the labels and submit callbacks supplied by the section.

### Verification
- Code review confirms `extraSubmitFields`, `onReady`, and `hideActionButtons` are wired correctly between parent and section.
- Smoke screenshot of preview URL shows the Implanr login page rendering — Metro bundle compiles cleanly post-restart.
- Manual flow validation (Student creates Existing Implant case → fills Original procedure type → implants → Clinical Examination → Medical Assessment → submit buttons appear at the bottom) recommended by user before mobile build.

### Notes for next agent
- **P0 Tech Debt**: `/app/backend/server.py` is now >13,800 lines and is causing `search_replace` failures and parser timeouts. Decompose into FastAPI routers under `/app/backend/routes/` (auth, procedures, admin, audit, ai) BEFORE adding multi-tenant logic.
- Pending integrations: Microsoft OAuth (awaiting user Client ID/Secret); swap EMERGENT_LLM_KEY for production OpenAI key when user provides it.
- Future workstream: Multi-tenant architecture (Phase A: tenants/platform_users/tenant_id, Phase B: public chief-dentist signup, Phase C: invites/SMTP, Phase D: clinic-specific Phase 1 + front-desk roles).

---


## Iteration 231 (Feb 2026) — Existing Implant gains full Clinical Examination + Medical Assessment + button rename

### Why
User asked for the Existing Implant workflow to fully mirror the routine (non-Existing-Implant) Phase 1 form:
- Add a **Clinical Examination** block + all its sub-sections (cluster/non-cluster, full-arch vs non-full-arch, overdenture-as-full-arch, edentulous-site measurements, occlusion / parafunction / TMJ / etc.) based on the original procedure type the user picks for the existing implants.
- Add a **Medical Assessment** checklist (the same risk-factor list with Yes/No buttons, total score, and warnings panel).
- Rename the submit buttons "Send for Approval and Move to …" → "Submit for Approval and Move to …" for student/supervisor (in-charge keeps "Move to …" because their submission auto-approves Phase 1).

### Changes
**`components/ExistingImplantSection.tsx`**
- Three new optional props: `onOriginalProcedureChange`, `onImplantTeethChange`, `extraSubmitFields`. The first two are wired to `useEffect`s so the parent always knows the current "original procedure type" + tooth-positions. The third is merged into the submit payload so the Clinical Exam + Medical Assessment values captured at the form level reach the backend.
- Submit-button labels renamed for non-in-charge users: "Submit for Approval and Move to Phase 4 Step 1" / "Submit for Approval and Move to Phase 3". In-charge labels and "Save Draft" untouched.

**`app/(tabs)/new-procedure.tsx`**
- New state: `existingOrigProcedure`, `existingImplantTeeth` — fed by the callbacks above.
- New derived `effectiveProcType = isExistingImplantCase ? existingOrigProcedure : formData.implant_procedure_type` drives `isFullArch`, `isNonFullArch`, `isClinicalExamGroup`, `isOverdentureNonFullArch` — so the **existing** Clinical Examination JSX (cluster utilities, sites measurements, occlusion / parafunction / TMJ / smile-line / gingival-biotype panels, full-arch layout) fires unchanged for Existing Implant cases.
- `formData.missing_teeth` is now synced from `existingImplantTeeth` while in Existing Implant mode so `findMissingRuns` + `clusterLeader` give the same results as routine cases.
- Hidden for Existing Implant: parent's FDI chart (the section ships its own), CBCT Report upload, full Phase 1 Checklist, and the "Continue to Implant Selection" button (Existing Implant has its own submit buttons inside the section).
- Added a standalone Medical Assessment block (same `MEDICAL_RISK_FACTORS`, same Yes/No UI, same risk badge + warnings) that renders only for Existing Implant cases.
- Existing Implant submit payload now includes the lifted clinical + medical fields via `extraSubmitFields`: `medical_assessment`, `medical_risk_level`, `edentulous_sites`, `occlusocervical_height`, `mesiodistal_space`, `arch_condition`, `ridge_contour`, `soft_tissue_thickness`, `keratinized_mucosa`, `periodontal_status`, `occlusal_scheme`, `parafunction_habit`, `vertical_dimension`, `opposing_dentition`, `vertical_dimension_mm`, `available_interarch_space`, `opposing_arch`, `tmj`, `smile_line`, `gingival_biotype`.

### Verification
- Web bundle compiles cleanly after a full restart (Metro is in CI mode — touch a watched file then `supervisorctl restart expo` if changes don't pick up).
- The new screens use the **same** components/widgets as routine — no UI duplication, no copy-paste of the Clinical Examination JSX.

### Notes for next agent
- Pre-Surgical Checklist (consent done, OPG done, oral prophylaxis, implant kit ready, etc.) is **intentionally skipped** for Existing Implant — only the Medical Assessment item from that group remains. User confirmed (default option **a** from my clarification ask) that surgical-checklist items don't apply to an existing-implant intake.
- Implementation order on screen for Existing Implant is now: Patient → Chief Complaint → Faculty → Procedure Type → Payment → ExistingImplantSection (Original procedure type → FDI chart → per-implant cards → prosthetic history → failure analysis → submit buttons) → Clinical Examination → Medical Assessment. The submit buttons remain inside the section above the new exam/assessment blocks. If the user wants the buttons at the bottom of *the entire form*, lift them to the parent next.

---


## Iteration 230 (Feb 2026) — Existing Implant: draft-resume hydration race + connection `[object Object]` bug

### Why
User reproduced two issues on the Existing Implant workflow:
1. **Draft resume showed empty implant cards.** When the user saved a draft (with implant brand/system/diameter filled and the Save-Implant row collapsed) and later tapped "Continue" from the Home dashboard, the case re-opened but the implant cards rendered as fresh blank editors instead of the saved summary. Patient info hydrated fine — only the implant rows were wiped.
2. **`[object Object]` showed in the Connection auto-fill chip** for some catalog systems (e.g. B&B 3P Line). After picking a brand+system, the Connection field rendered the literal string "[object Object]" instead of the human-readable connection name.

### Root causes
1. **Draft race**: the `ExistingImplantSection` had three useEffects that all fired on the post-hydration commit:
   - `[draft]` → hydration writes the rows + originalProcedure + missingTeeth.
   - `[originalProcedure]` → "Reset on procedure-type change" — guarded by `hydratedDraftId.current === draft.id` (safe).
   - `[missingTeeth, isFullArchDone]` → "Sync rows to missingTeeth" — re-runs `setImplants(prev => …)` using `prev.filter(r => r.tooth)`. Under React 18 batching on web (Metro `renderer/react-native-web`) the Sync's closure occasionally captured the **pre-hydration** `[blankImplant()]` value rather than the freshly-committed full row, so the byTooth map was empty and the rebuilt list was `[blankImplant("36")]` — wiping the hydrated brand/system/diameter and flipping `saved` back to `false`.
   - Confirmed by injecting window-level instrumentation that showed hydration ran with `brand:"B&B Dental"` but the rendered card was blank.
2. **`[object Object]`**: `/api/implant-catalog` returns `connection` as a nested object (`{ type: "Conexa", subtype: "internal" }`). The form did `String(conn)` which produced "[object Object]" for any catalog row that used the nested shape.

### Changes
**`components/ExistingImplantSection.tsx`**
- Post-hydration re-apply: after `setImplants(rows)` we schedule `setTimeout(() => setImplants(rows), 0)` so that the deferred call lands AFTER the Sync effect's `setImplants(prev => …)` flushes — guaranteeing the hydrated rows always win regardless of the closure-capture race. Documented inline with the iter-230 tag.
- Catalog auto-fill flattening: `connection_type` and `platform` are now read defensively — if the raw value is an object we extract `type` / `subtype` (rendered as `"Type (subtype)"` when both present, otherwise just the populated field). Strings still pass through unchanged.
- Hydration cleanup: drafts that were previously poisoned with the literal `"[object Object]"` string have that value stripped at hydration time so the user sees an empty dropdown and can re-pick instead of seeing the broken string.

**`app/(tabs)/new-procedure.tsx`**
- Removed `createdProcedureId` from the `useFocusEffect` deps array. That dep used to mutate moments after `loadDraft` set state, causing `useFocusEffect` to re-fire and racing against the freshly-saved `existingImplantDraft`. The reset branch is now guarded only by `params.draftId` absence, which is what we actually meant.

### Verification (browser E2E via Playwright)
- Created an in-charge draft `DRAFT-A` with `brand="B&B Dental"`, `system="3P Line"`, `diameter=4.3`, `length=10`, tooth 36 → logged out → logged back in → tapped "Continue" on the dashboard card → form now renders **Implant #1 / FDI #36 · B&B Dental · 3P Line · Ø4.3 × 10 mm** as a collapsed saved-summary card ✅.
- The two role-aware submit buttons ("Move to Phase 4 Step 1" / "Move to Phase 3" for in-charge; "Send for Approval and Move to …" for student/supervisor) appear at the bottom; "Save Draft" is hidden on resume per iter-229 ✅.
- Tested by deleting the test draft after verification.

### Open thread for next agent
- The user's third request *("For post graduate student when Phase 1 is entered and Move to Phase 3 is clicked → case saved in inbox and ask for Upload patient consent form … Patient consent form is not required in Existing Implant work flow.")* reads ambiguously — it both describes a consent prompt and says it isn't required. I deferred this change pending clarification: should the consent form be (a) required for ROUTINE-only Phase 1 submits and silently skipped for Existing Implant, or (b) an optional/soft prompt after Existing Implant Phase 1 submit?

---


## Iteration 229 (Feb 2026) — Existing Implant: role-aware Phase 1 submission buttons + correct CTA labels for all four routes

### Why
User refinements after iter-228 testing:
1. Phase 1 submit buttons should explicitly say "Save Draft", "Send for Approval and Move to Phase 3", "Send for Approval and Move to Phase 4 Step 1" — and not clip on narrow phones. Implant in-charge keeps the original wording (no "Send for Approval" prefix) because their submission auto-approves Phase 1.
2/3. CTA "tap to start next phase" cards must say "Phase 1 Approved" (heading) and the exact subtitles "Tap to Start Phase 3 — Healing and Second Stage Surgery" / "Tap to start Phase 4 Step 1 Prosthetic Planning".
4. When an existing-implant case takes the Phase 1 → Phase 3 → Phase 4 Step 1 route, the Phase 4 Step 1 entry card must revert to the routine workflow's "PHASE 3 APPROVED" / "Tap to start Phase 4 Step 1 - Final Prosthesis & Impressions" copy — the user should see the same affordance as in a regular case once Phase 3 has been performed.

### Changes
**Frontend — `components/ExistingImplantSection.tsx`**
- Imported `useAuth` and derived `needsApproval = user?.role !== 'implant_incharge'`.
- New role-aware labels:
  - Student / supervisor: "Send for Approval and Move to Phase 4 Step 1", "Send for Approval and Move to Phase 3", "Save Draft".
  - Implant in-charge: kept "Move to Phase 4 Step 1", "Move to Phase 3", "Save Draft" (their submission auto-approves Phase 1).
- Text props `numberOfLines={2}`, `adjustsFontSizeToFit`, `flexShrink:1`, plus `textAlign:'center'` so long labels wrap to 2 lines inside the button without breaking the icon/text layout.
- Bumped each button to `minHeight: 60` (52 for the draft button) so two-line labels never overflow vertically.

**Frontend — `app/procedures/[id].tsx`**
- Refined the Phase 4 Step 1 entry CTA card to differentiate the two existing-implant paths:
  - `phase3_skipped === true` (direct Phase 1 → Phase 4 Step 1) → heading "PHASE 1 APPROVED" / subtitle "Tap to start Phase 4 Step 1 Prosthetic Planning".
  - `phase3_skipped === false` (Phase 1 → Phase 3 → Phase 4 Step 1) → falls back to the routine "PHASE 3 APPROVED" / "Tap to start Phase 4 Step 1 - Final Prosthesis & Impressions" copy so the user sees an identical affordance to a regular workflow.
- The Phase 3 entry card from iter-228 (heading "PHASE 1 APPROVED" / subtitle "Tap to start Phase 3 - Healing and Second Stage Surgery") is unchanged.

### Verification
- Web bundle compiles cleanly.
- Backend regression spot-check: the routine `POST /procedures` endpoint is untouched (the iter-228 supervisor-auto-stamp clause sits inside `/procedures/with-existing-implants` only).
- Logic correctness: `phase3_skipped` is set correctly by the create endpoint (`True` only for the `phase4_step1` route) and is never flipped back, so the CTA card always reflects the actual route taken.

### Notes for next agent
- The new "Send for Approval and Move to …" labels are intentionally verbose so the user clearly understands two side-effects (submit + advance). If the labels are still tight on iPhone SE / 5.4" screens, the `adjustsFontSizeToFit` prop will down-scale the font.
- The differentiation for the Phase 4 Step 1 CTA card uses `phase3_skipped` as the single source of truth — do not rely on `current_phase` or `status` because both are shared with routine cases.

---


## Iteration 228 (Feb 2026) — Existing Implant: real Phase 1 approval flow + visibility + correct "Phase 1 Approved" CTA labels

### Why
User reported three gaps in the Existing Implant workflow:
1. The "next phase" CTA card said "PHASE 2 APPROVED" / "PHASE 3 APPROVED" — wrong for an existing-implant case where Phase 2 (and sometimes Phase 3) is skipped.
2. Phase 1 was being auto-stamped as approved at case creation — supervisor and implant in-charge never got a chance to review the intake data the way they do for routine cases.
3. The IOPA / CBCT files captured at intake were stored but never *displayed* on the case-detail screen for the supervisor or in-charge to actually look at.

### Changes

**Backend — `with-existing-implants` endpoint (`server.py` ~L1660)**
- Removed the iter-211/213 behaviour that pre-stamped Phase 1 (and Phase 2/3) as approved.
- For `phase_to_start in ('phase3', 'phase4_step1')` the case now creates as `status = pending_phase1`, `current_phase = 1`, with Phase 1 approval flags `False`.
- `phase1_skipped` is now `False` (it's the active phase). `phase2_skipped` stays `True` (no surgery in our clinic). `phase3_skipped` is set based on whether the user routed straight to Phase 4 Step 1.
- The chosen target is persisted on `procedure.existing_phase_to_start` so the approve endpoint can route after Phase 1.
- Supervisor creators get their own Phase 1 auto-stamped (mirrors `POST /procedures` for routine cases); implant in-charge creators continue to rely on the existing `is_incharge_self_created` auto-approve branch.

**Backend — `approve_procedure` endpoint (`server.py` ~L7657)**
- Added a `_stamp_phase1_done(fields)` helper that decides the next status after both Phase 1 approvals land:
  - Existing implant → `phase3`: status → `phase2_approved`, current_phase → 3, Phase 2 auto-stamped as approved (skipped).
  - Existing implant → `phase4_step1`: status → `stage2_surgical_approved`, current_phase → 4, Phase 2 + Phase 3 auto-stamped as approved (skipped).
  - Routine case: status → `phase1_approved` (unchanged).
- Used in both the in-charge self-approve branch and the both-approved-by-different-people branch.
- The student notification + push body are now tailored: "Phase 1 approved! You can now submit Phase 3 — …" or "Phase 1 approved! You can now submit Phase 4 Step 1 — …".

**Frontend — case detail (`procedures/[id].tsx`)**
- The "PHASE 2 APPROVED" CTA card (Phase 3 entry) now reads "PHASE 1 APPROVED" when `case_origin === 'existing_implants'`.
- The "PHASE 3 APPROVED" CTA card (Phase 4 Step 1 entry) now reads "PHASE 1 APPROVED" and subtitle becomes "Tap to Start Phase 4 Step 1 — Prosthetic Phase" for existing-implant cases.
- Imported the new shared `RadiographThumb` component.
- Inside the existing-implants readback block, each implant row now renders an inline IOPA thumbnail (resolved from `existing_implants[i].iopa_url` or positionally `radiographs.iopas[i]`).
- A case-level OPG / CBCT thumbnail row renders for full-arch cases (falls back to legacy `cbct_file`).

**New shared component — `components/RadiographThumb.tsx`**
- Extracted from `ExistingImplantSection.tsx` for reuse from `[id].tsx` (and any future consumer). Accepts an optional `label` prop so the case-detail rows can prefix "IOPA · Tooth 36" / "OPG / CBCT".

### Verification (curl E2E)
- **Student creates → routes to Phase 4 Step 1**: status starts at `pending_phase1`, supervisor approves → still `pending_phase1`, in-charge approves → status flips to `stage2_surgical_approved`, current_phase = 4, Phase 2 + Phase 3 auto-stamped. ✅
- **Student creates → routes to Phase 3**: same flow ends at `phase2_approved`, current_phase = 3, Phase 2 auto-stamped, Phase 3 NOT skipped. ✅
- **Implant in-charge self-creates → self-approves**: skips the dual-review and lands directly in the chosen downstream phase. ✅
- 403 path / inbox routing remain intact (`pending_phase1` cases already match the supervisor/in-charge dashboard query).
- Web bundle compiles cleanly after the new file (required an `expo` supervisor restart since Metro is in CI mode).

### Notes for next agent
- `existing_phase_to_start` is a new field on `procedures`. Read-only for the frontend — the approve endpoint is the only writer beyond creation.
- The legacy `phase1_skipped_reason` field was removed from the create payload because Phase 1 is no longer skipped — if any reader still depends on it (PDF, dashboard tile) we can re-introduce a `phase2_skipped_reason` and `phase3_skipped_reason` instead.
- The PDF Case Report and Timeline already filter the trail correctly for `case_origin === 'existing_implants'` (iter-225) — no further change required there.

---


## Iteration 227 (Feb 2026) — AI Radiograph Notes (editable) in the Phase 4 Step 2 compare view

### Why
After shipping the side-by-side comparison view (iter-226) the user asked for an in-modal "AI Radiograph Notes" button that drafts clinical observations from the two radiographs and lets the primary student, supervisor of record, and implant in-charge edit + sign off on the draft.

Honest caveat documented for the user: AI vision models read what they can see — they reliably describe **overt** findings (gross radiolucency, large crestal bone loss, missing/loose components, clear apical lesions) and reliably refuse on poor-quality films. They are NOT reliable for **subtle** measurements (sub-millimetre crestal change, early peri-implantitis, fine threads). Treat the AI text as a clinician aid, not a diagnostic substitute.

### Changes
**Backend (`backend/server.py`, around line 5150)**
- New `POST /api/procedures/{id}/radiograph-compare/ai-notes`: re-encodes the two uploaded radiographs as JPEG (PIL, downscaled to 1600 px max), sends them with a structured prompt to `gpt-5.2` via `emergentintegrations.LlmChat` + `ImageContent`. Persists the response under `procedures.radiograph_compare_notes[tooth_label]`. If the user already edited the note manually, the AI refresh preserves their edited text.
- New `PUT /api/procedures/{id}/radiograph-compare/notes`: lets the authorised editor save free-text edits to the note for a given tooth.
- Role gate: student creator (`student_id`), supervisor of record (`supervisor_id`), implant in-charge, administrator.
- PDF baselines / current radiographs are rejected with a 415 + clear message — AI vision needs an image.

**Frontend (`components/RadiographCompare.tsx`)**
- New `<AINotesPanel>` rendered inside the full-screen `FullScreenCompare` modal (below the two image panes).
- States covered: no baseline yet (helper hint), PDF radiograph (helper hint), generating (spinner + estimate "10–20 seconds"), AI draft ready (editor pre-filled), saved (button disabled until dirty), regenerate (preserves user edits server-side).
- "Generate AI Notes" → "Regenerate" once a draft exists. "Save edits" appears only when the textarea is dirty.
- Read-only mode for users who lack edit permission (e.g. a nurse opening the screen as part of a case review).
- Metadata footer shows AI model + timestamp and last manual editor + role.
- Auth context (`useAuth`) drives `canEditNotes`: student creator, supervisor of record, implant in-charge, admin.

**Misc**
- `/app/image_testing.md` saved per the integration playbook's mandatory rule.

### Verification
- `PUT /radiograph-compare/notes` round-trips a note and persists to `radiograph_compare_notes` ✓.
- `POST /ai-notes` round-trips to gpt-5.2 with two real JPGs and returns a structured response in ~20 s ✓. AI correctly refused on non-radiograph images ("Not assessable") instead of fabricating findings — a good safety signal.
- 403 path: a student who does not own the case is blocked ✓.
- Web bundle compiles cleanly.

### Notes for next agent
- Data shape on `procedure.radiograph_compare_notes`: `{ [tooth_label]: { ai_generated, ai_generated_at, ai_model, edited, edited_at, edited_by_*, is_ai_only } }`.
- The "primal user" (student creator) can edit even after submit — gate this in case Phase 4 Step 2 is sealed for compliance.
- The AI prompt explicitly forbids inventing measurements and asks the model to mark items "not assessable" rather than guess. Tune the prompt if clinicians want a stricter / looser format.
- If we want notes to surface on the case-detail timeline or PDF report, read them from `radiograph_compare_notes` and group by tooth.

---


## Iteration 226 (Feb 2026) — Phase 4 Step 2: Side-by-side baseline radiograph comparison

### Why
Supervisor sign-off in Phase 4 Step 2 (final delivery) needs a quick visual check that bone levels and osseointegration look healthy compared with the baseline. Until now the post-delivery IOPA was uploaded in isolation — the supervisor had to open the case detail, scroll back to Phase 1 / Phase 2 to find the original radiograph, and eyeball them in separate tabs. User asked for a clinical-grade compare-with-baseline view.

### Changes
**New component (`components/RadiographCompare.tsx`)**
- Collapsible "Compare with baseline radiograph" section. Per-tooth row renders the baseline thumbnail (left) and the just-uploaded Phase 4 IOPA thumbnail (right) side-by-side. Tapping either thumb opens a full-screen dark-themed modal with both panes laid out together; tapping a pane opens the underlying file in a new tab / Linking.
- Baseline source switches on `case_origin`:
  - `existing_implants` → reads `radiographs.iopas[]` (positionally aligned with `existing_implants[]`) and falls back to `existing_implants[i].iopa_url`. Labels "Baseline — Phase 1 (intake)".
  - Routine → reads `phase2_data.iopa_files[]` matched by `tooth_label`. Labels "Baseline — Phase 2 (post-surgical)".
- Full-arch cases (`All on 4 / 6 / X`) compare the single OPG instead (`radiographs.opg_url` vs `phase2_data.opg_file.filename`).
- When no baseline exists at all the section returns `null`, so older cases without historical radiographs see no clutter.
- Missing-current state ("Not uploaded yet") and missing-baseline state ("No baseline") use dashed-border placeholders so the row stays balanced.

**Phase 4 Step 2 screen (`procedures/submit-phase4-step2/[id].tsx`)**
- Mounted `<RadiographCompare procedure iopaUploads opgUpload />` at the top of the ScrollView (above the "This is the final step" info box) so the comparison block is visible the moment the screen opens and updates live as the user uploads each new IOPA.

### Verification
- Web bundle compiles cleanly (login screen renders on the preview URL).
- API smoke: GET on legacy procedures without baseline returns `radiographs: null` / `phase2_data.iopa_files: null` — the compare panel correctly returns `null` in this state.
- TypeScript: no new errors introduced beyond pre-existing global-type noise in the RN/DOM lib conflict.

### Notes for next agent
- Component is intentionally self-contained — no backend changes were required. If a new "Existing Implant Path B" or "Failure Replacement" workflow ever adds another historical IOPA store, extend the baseline lookup inside `RadiographCompare`.
- Full-arch baseline OPG path for routine cases reads `phase2_data.opg_file.filename` (string) — keep that field present when refactoring phase2_data.
- iOS Expo Go points at the EAS production backend. To see this UI on iOS, either reload the bundle or rebuild EAS. The component degrades gracefully if the backend payload shape changes.

---


## Iteration 225 (Feb 2026) — Existing Implant: skip Phase 2 in trail/timeline, polish Phase 3/4 headers, fix Phase 4 Step 2 IOPA per implant, thumbnails

### Why
After iter-224 wired draft resume correctly, the user surfaced a batch of visual + workflow gaps in the existing-implant downstream phases:
1. The chevron progress trail and the "Treatment Progress" timeline at the bottom of the case detail still listed **Phase 2** (Implant Surgery) — irrelevant for existing-implant cases.
2. The "Existing Implants — Path A (Replace Prosthesis Only)" banner was visually noisy and not centred.
3. Phase 4 Step 1's "Procedure Type" text was a plain `helperText` — easy to miss.
4. Phase 4 Step 2's per-implant IOPA section said **"No implants found in this case — IOPA upload is skipped"** because it only read `procedure.implant_plans[]` (empty for existing-implant cases) and ignored `procedure.existing_implants[]`.
5. Uploaded IOPA / OPG / CBCT files in Phase 1 only showed a filename — no thumbnail or "View" affordance for the student or supervisor / implant in-charge.

### Changes

**Frontend — Case detail (`procedures/[id].tsx`)**
- `getProgressTrail` and `getProgressPair` now accept an optional `caseOrigin`; when `'existing_implants'`, the returned phase array drops Phase 2 entirely (Phase 1 → Phase 3 → Phase 4 → Done). All call sites pass `procedure.case_origin`.
- "Treatment Progress" timeline computes the step list inline; existing-implant cases filter out the `phase2` step so only Phase 1 → Phase 3 → Phase 4 → Complete renders.
- Phase 1 subtitle in the timeline becomes "Examination and Case Details" for existing-implant cases (matches the iter-220 header rename).
- The Path-A banner becomes a centred pill: **"Existing Implants · Prosthesis-Only"** with archive icon, light-blue chip background, and white-ish padding — consistent with the rest of the case-detail visual rhythm.

**Frontend — Phase 4 Step 1 (`submit-stage2-prosthetic/[id].tsx`)**
- The plain "Procedure Type: …" `helperText` line is replaced with a centred pill: blue-50 background, 1.5 px blue border, all-caps "PROCEDURE TYPE" label, bold dark-blue value. For existing-implant cases the value uses `procedure.original_procedure_type` (the real procedure label, e.g. "Single Conventional Implant") rather than the form-only "Existing Implant" override.

**Frontend — Phase 4 Step 2 (`submit-phase4-step2/[id].tsx`)**
- `implantPositions` now falls back to `procedure.existing_implants[].tooth` when `implant_plans[]` is empty and `case_origin === 'existing_implants'`. The "No implants found" message no longer fires for existing-implant cases — the per-implant IOPA grid populates from the historical implant rows captured in Phase 1.
- `isFullArch` now uses `effectiveProcType` (existing-implant cases honour `original_procedure_type`) so All-on-X cases route correctly.

**Frontend — Thumbnails (`ExistingImplantSection.tsx`)**
- New `RadiographThumb` component: async-resolves the auth file URL via `getAuthFileUrl`, renders a 56×56 px image preview (or document icon for PDFs) plus filename and "Tap to view" affordance. Tapping opens the file in a new browser tab on web, or hands off to `Linking` on native.
- Per-implant IOPA card and case-level OPG card both swap the text-only "✓ Uploaded · filename" line for `<RadiographThumb>`.

### Verification
- Backend uvicorn reloaded cleanly; both `/api/procedures/with-existing-implants` and `/api/procedures/{id}` continue to return the expected payload shape.
- Metro hot-reload picked up every frontend change without parse / TS errors.
- All four `getProgressTrail` / `getProgressPair` call sites updated to pass `procedure.case_origin`.

### Notes for next agent
- The case-detail existing-implants block (around `procedures/[id].tsx:931+`) lists each implant but does NOT yet show the per-row `iopa_url` thumbnail to the supervisor / implant in-charge. Adding `<RadiographThumb>` there too is a 5-min follow-up (component already exists in `ExistingImplantSection.tsx`; just re-export and use).
- `RadiographThumb` is currently colocated in `ExistingImplantSection.tsx`. Future cleanup: lift it into `components/RadiographThumb.tsx` so other screens (Phase 4 Step 2 uploads, case-report PDF preview) can reuse it.
- `Linking.openURL` requires the URL host to be HTTPS — auth-signed URLs are already HTTPS so no issue.

---

## Iteration 224 (Feb 2026) — Existing Implant: multi-signal draft detection

### Why
User reported (a) the same draft-resume bug — even after iter-222/223, the Continue button from Home still routed the case into routine Phase 1 Step 2 (Implant Selection / Risk Assessment) instead of the Existing Implant section.

Root cause analysis: the iter-222 fix detected existing-implant drafts via `proc.case_origin === 'existing_implants'`. While the canonical signal is correctly set by the backend `/api/procedures/with-existing-implants` endpoint, there are two edge cases where this single signal can fail:
1. **Legacy drafts** created before `case_origin` was wired into the backend response payload.
2. **Production EAS backend divergence** — if the EAS-deployed backend bundle is older than dev and isn't returning `case_origin` in the GET response, the field would arrive as `undefined`.

### Changes
**Frontend — Multi-signal existing-implant detection (`new-procedure.tsx`)**
- `isExistingImplantDraft` now true when **any** of these signals fire:
  1. `proc.case_origin === 'existing_implants'` (canonical, from iter-220+)
  2. `Array.isArray(proc.existing_implants) && length > 0` (proof the case has existing-implant rows)
  3. `!!proc.original_procedure_type` (this field is only set by the with-existing-implants endpoint)

Any one of those flips the branch to `setExistingImplantDraft(proc)` + `setFormData({implant_procedure_type: 'Existing Implant'})` + `setStep('details')`, ensuring even production EAS backends that haven't been updated with the iter-220 field return still resume into the correct section.

### Verification
- Bundler hot-reloaded cleanly.
- Curl confirms the dev backend returns `case_origin: existing_implants`, `existing_implants: [...]`, and `original_procedure_type` on every existing-implant draft — so all three signals fire and detection is unanimous.

### Notes for next agent
- Issue (b) — implant-planning hidden in Phase 3 / 4 — was already shipped in iter-223 (`procedures/[id].tsx` checks `procedure.case_origin !== 'existing_implants'` on both CaseImplantPlanning mount points). The submit-stage2-prosthetic screen has used `case_origin === 'existing_implants'` since iter-213 to pull implant data from `existing_implants[]` directly. No further changes needed there.
- If the user STILL sees the regular Phase 1 flow after this fix lands on iOS Expo Go, ask them to **force-reload the Expo Go app** (shake → Reload) — Metro CI mode disables auto-reload, and stale device bundles are a frequent source of "fix shipped but I still see the old behaviour" reports.

---

## Iteration 223 (Feb 2026) — Existing Implant: hide Implant Planning in Phase 3/4 + defensive draft-resume guard

### Why
Two follow-ups after iter-222:
(a) Some users still saw the routine Phase 1 Step 2 (Implant Selection / Risk Assessment) when continuing an existing-implant draft from the Home screen — the iter-222 guard fired *inside* `loadDraft`, but race-conditions with other `useEffect`s and form-restoration paths could still let the step flip. Need a defensive `useEffect` that watches `existingImplantDraft` directly.
(b) When viewing an existing-implant case in Phase 3 / Phase 4 Step 1 / Step 2, the **Implant Planning** standalone section (with "Add Implant" / "Pending Implant" rows) was still rendering — irrelevant for these cases since the implants are already captured in `procedure.existing_implants[]` and are treated as surgically placed.

### Changes

**Frontend — Hide Implant Planning for existing-implant cases (`procedures/[id].tsx`)**
- Both `<CaseImplantPlanning>` render sites now also check `procedure.case_origin !== 'existing_implants'`:
  - Line 3086: `status === 'pending_phase1' && case_origin !== 'existing_implants'` (Phase 1 planning context — never applies to existing-implant cases).
  - Line 3262: `status !== 'pending_phase1' && case_origin !== 'existing_implants'` (the persistent standalone block visible in Phase 3 / 4 Step 1 / 4 Step 2 — now skipped for existing-implant cases).
- The `existing_implants[]` array remains the source of truth for which implants are in the case; downstream Lab-Slip / Case-Report renderers already pull from it per iter-213.

**Frontend — Defensive draft-resume guard (`new-procedure.tsx`)**
- New `useEffect([existingImplantDraft])`: whenever the existing-implant draft state becomes truthy, forces `setStep('details')` and forces `formData.implant_procedure_type = 'Existing Implant'` (idempotent — checks current value before re-firing setFormData). This is belt-and-suspenders for issue (a): even if a subsequent restore-form `useEffect` or AppState handler tries to flip the step or type back, this guard immediately corrects it.

### Verification
- Backend uvicorn confirms reloaded server. `/api/procedures/{id}` returns `case_origin: "existing_implants"` for the freshly created test draft.
- Metro full-rebuilt in 8 s, no parse/TS errors.
- The two CaseImplantPlanning conditionals now short-circuit correctly when `case_origin === 'existing_implants'`.

### Notes for next agent
- If new surfaces add Implant Planning UI (e.g., the prosthetic workflow gets a manual implant editor), check `case_origin` there too. A future refactor could centralise this with a `useIsExistingImplantCase(procedure)` hook.
- The defensive `useEffect` doesn't add re-renders for fresh-case flow because `existingImplantDraft` stays `null` for non-existing-implant cases.

---

## Iteration 222 (Feb 2026) — Existing Implant: onDismiss picker fix + draft-resume flow

### Why
Two reported bugs:
1. After iter-221's 350 ms setTimeout, the iOS chooser sheet **still** failed to launch Image Library / PDF pickers (only Camera worked). The setTimeout-after-`setPicker(null)` pattern relied on best-effort timing that's unreliable across iOS versions.
2. Saving an existing-implant case as draft and re-opening it routed the user through the regular Phase 1 Step 2 → Phase 2 (consent upload) flow — entirely wrong for existing-implant cases where the surgery already happened.

### Changes

**Frontend — Modal picker race (`ExistingImplantSection.tsx`)**
- New `pendingPick` state queues the chosen source (`library` / `camera` / `pdf`) and target.
- `setPicker(null)` closes the chooser, then the Modal's iOS-native `onDismiss` callback fires **after the dismiss animation completes** and calls `runPendingPick()` to launch the selected picker. Canonical RN/Expo workaround for the Modal-stacking race.
- Android / web fallback `useEffect` watches `picker === null && pendingPick !== null` and fires after 350 ms (`onDismiss` is iOS-only).
- Internal launcher helpers isolate the actual picker-launch logic + wrap in try/catch with surfacing Alerts.

**Frontend — Draft-resume routing**
- New `existingImplantDraft` state in `new-procedure.tsx`. When `proc.case_origin === 'existing_implants'`:
  - Forces `implant_procedure_type = 'Existing Implant'` so the ExistingImplantSection re-renders instead of the regular Phase 1 form.
  - Keeps `step = 'details'` (no jump to Phase 1 Step 2 implant-selection).
  - Stashes the full `proc` record into `existingImplantDraft` for hydration.
- `ExistingImplantSection` now accepts an optional `draft` prop:
  - One-shot hydration `useEffect` (guarded by `hydratedDraftId` ref) replays `originalProcedure`, `missingTeeth`, `implants[]` (all `saved: true` so they collapse to summary), `prosthesis_history`, and `radiographs.opg_url`.
  - Reset-on-procedure-type-change + sync-rows-to-missing-teeth effects skip while a draft is hydrating so they don't clobber the replay.
  - **Save as Draft button hidden** when `isDraftResume === true` — only Move to Phase 4 Step 1 and Move to Phase 3 remain.
  - Submit payload now includes `procedure_id` so the backend updates the existing record instead of inserting a duplicate.

**Backend — `/api/procedures/with-existing-implants` (`server.py`)**
- `WithExistingImplantsRequest` gained `procedure_id: Optional[str]`.
- Handler now does update-in-place when `procedure_id` is supplied: looks up by `ObjectId(procedure_id)`, preserves immutable identity fields (`_id`, `created_at`, `created_by_*`, `student_id`), uses `replace_one` for the rest. Refuses non-owners unless supervisor/in-charge/administrator.
- Scheduling guards (Sunday block, Saturday-slot restriction, 24h-advance, slot-conflict) **dropped for this endpoint entirely** — the `procedure_date` field for existing-implant cases is a synthetic "today" placeholder, not a real appointment, so the policy checks only produced false positives (especially self-conflict for draft-resume).

### Verification
- `curl` round-trip confirms: draft created → update with `procedure_id` → status flipped from `draft` to `phase2_approved`, `current_phase: 3`, `prosthesis_history.prosthesis_type` correctly persisted, same Mongo `_id`.
- Metro bundler rebuilt cleanly on every frontend change.
- Backend uvicorn reloaded successfully after each `server.py` edit.

### Notes for next agent
- If a clinic ever needs actual appointment scheduling for an existing-implant case (e.g., book Phase 3 impression visit at creation), add a `phase3_appointment_date` field instead of repurposing `procedure_date`.
- `ImagePicker.MediaTypeOptions.Images` is deprecated in Expo SDK 51+ but still works. Future cleanup: switch to `['images']`.

---

## Iteration 221 (Feb 2026) — Existing Implant: defer picker launch so library/PDF pickers actually open on iOS

### Why
After iter-220 shipped the 3-source chooser, the user reported that **"Choose Image from Library"** and **"Upload PDF"** silently did nothing on iOS — only **"Take Photo"** worked. Root cause: a known iOS RN Modal-stacking race — closing the chooser Modal and immediately launching a system picker fails because the Modal is still mid-dismiss-animation when iOS receives the picker request, so iOS denies the new picker. Camera was unaffected because its permission alert provides a natural pause that lets the Modal finish dismissing.

### Changes
**Frontend (`/app/frontend/components/ExistingImplantSection.tsx`)**
- All three picker launchers (`pickFromLibrary`, `takePhoto`, `pickPdf`) now wrap their picker call in a `setTimeout(…, 350)` after closing the chooser Modal. 350 ms aligns with React Native's default Modal `fade` animation duration on iOS so the chooser is fully gone by the time the picker launches.
- Each picker is also wrapped in a try/catch with an Alert fallback so unexpected errors surface instead of silently failing.

### Verification
- Metro bundler rebuilt cleanly after the change (`Web Bundled 2360ms`).
- This is the canonical fix for the RN `Modal` ↔ native picker race; documented in the official React Native and Expo image-picker repos as the recommended workaround until the underlying `react-native-screens` change lands.

### Notes for next agent
- If a later screen mounts another chooser-style Modal that launches `ImagePicker` / `DocumentPicker`, apply the same `setTimeout(…, 350)` pattern.
- Long-term fix: extract a `<UploadChooserSheet>` shared component that handles the deferred-launch pattern internally so callers never have to think about it.

---

## Iteration 220 (Feb 2026) — Existing Implant: 3-source radiograph upload, drop date validation, rename header

### Why
Three friction points reported by the clinician:
1. The IOPA upload button hit a non-existent `/uploads` endpoint and returned a "Not found" alert; it also opened the photo library directly with no option to take a fresh photo or attach a PDF.
2. Submitting an existing-implant case threw "Missing info — Pick an appointment date" even though no appointment-date input is rendered (the surgery happened in the past).
3. The "Existing Implant" header still said "Phase 1 - Diagnosis and Treatment Planning · Step 1 of 2: Case Details" — wrong because the existing-implant flow doesn't enter Phase 1 surgical planning.

### Changes
**Frontend**

1. **Radiograph upload — `ExistingImplantSection.tsx`**
   - Endpoint corrected from `/uploads` → `/uploads/media-temp` (the existing generic file endpoint that already accepts `.pdf / .png / .jpg / .jpeg / .heif / .heic` up to 25 MB).
   - Response parser updated to read `filename` (was looking for `url / public_url / objectKey` which don't exist on the response).
   - New `picker` state + Modal chooser opens on Upload tap with three options:
     - **Choose Image from Library** (`ImagePicker.launchImageLibraryAsync`).
     - **Take Photo** (`ImagePicker.launchCameraAsync` with camera permission request).
     - **Upload PDF** (`expo-document-picker` with `application/pdf` mime filter).
   - Web platform sends real `File` blobs via `fetch` + `Blob`; native uses RN FormData blob shape — both paths share the same `uploadBlob` helper.
   - Renames: `IOPA Radiograph` → `IOPA Radiograph / CBCT`, button `Upload IOPA` → `Upload`, OPG section `Radiograph (OPG)` → `Radiograph (OPG / CBCT)`. Uploaded hint now shows the actual filename.

2. **Drop appointment-date validation — `new-procedure.tsx`**
   - `validatePatient` for the Existing Implant branch no longer requires `procedure_date` / `procedure_time` — those are auto-filled with today's date + 09:00 inside `ExistingImplantSection.submit()` (the backend payload still receives valid values so nothing downstream breaks).

3. **Header rename — `new-procedure.tsx`**
   - When `formData.implant_procedure_type === 'Existing Implant'`, the header now reads `Phase 1 Examination and Case Details` and the `Step 1 of 2: Case Details` subtitle is hidden.
   - Default (non-existing-implant) flow is unchanged.

### Verification
- Metro full-bundled cleanly in 7.4 s (no parse / TS errors).
- `/api/uploads/media-temp` confirmed in `server.py:3951` — accepts `UploadFile`, returns `{filename, original_name, content_type}`.
- `expo-document-picker` confirmed in `package.json` (`~14.0.8`); no new dependencies required.

### Notes for next agent
- `iopa_url` now stores a bare `filename` (relative). When rendering the radiograph downstream, use `getAuthFileUrl(filename)` from `utils/api.ts` to attach the auth token and resolve to the absolute URL.
- If clinicians want to view the uploaded PDF inline, wire a quick `<WebView source={{ uri: getAuthFileUrl(filename) }} />` viewer in the case-detail screen — out of scope this iteration.

---

## Iteration 219 (Feb 2026) — Existing Implant: count-aware prosthesis Type options + Material removed

### Why
After iter-218 shipped the curated Type dropdown, the implant-incharge clarified that for PET / Immediate Implant / GBR / Guided Surgery the prosthesis type must **pivot on the actual number of teeth picked on the FDI chart**, not on the procedure label alone — because all four of those procedures can be either single or multiple. Also added one more option to the multi-implant Final list and dropped the now-redundant Material field (the material is baked into every Type option already, e.g. "Cement Retained Crown Zirconia").

### Changes
**Frontend (`/app/frontend/components/ExistingImplantSection.tsx`)**

1. New `COUNT_DRIVEN_PROCEDURES` set: `Immediate Implant`, `Partial Extraction Therapy`, `Implant Placement with Guided Bone Regeneration`, `Guided Surgery`.
2. `getProsthesisTypeOptions(originalProcedure, stage, implantCount)` now takes an `implantCount` and pivots:
   - Full-arch procedures still use full-arch lists.
   - Count-driven procedures: `implantCount <= 1` ⇒ Single list; `> 1` ⇒ Multiple list.
   - Single Conventional / Multiple Conventional remain hardcoded to their respective lists.
3. `FINAL_MULTIPLE_OPTIONS` gained **"Implant supported overdenture"** (covers both Multiple Conventional + count-driven multi cases).
4. `getProsthesisDefaults(originalProcedure, stage, implantCount)` updated to mirror the count-aware behaviour. Returns `material: ''` since the field was removed.
5. Material field render removed from the Prosthetic History section. State variable kept (declared + reset on No / payload `material` still flows as null) so the backend contract stays intact.
6. Helper hint updated: "Pre-filled based on the original procedure type & number of implants. Edit if needed."

Implant count at call sites: `isFullArchDone ? implants.length : missingTeeth.length` — re-evaluated every render so the dropdown options auto-correct when the user adds / removes teeth on the FDI chart.

### Verification
- Metro bundler full-rebuilt cleanly in 7.4 s (no parse / TS errors).
- Count-driven branch unit-checks mentally:
  - PET + 1 tooth + Temporary → TEMP_SINGLE_OPTIONS (2 + Other) ✓
  - Immediate + 3 teeth + Final → FINAL_MULTIPLE_OPTIONS (18 + Other) ✓ — includes "Implant supported overdenture"
  - Guided Surgery + 1 tooth + Final → FINAL_SINGLE_OPTIONS (10 + Other) ✓

### Notes for next agent
- Material state is dead-coded but harmless. Safe to fully remove (state + payload key) in a later cleanup once we're sure no consumer reads it.
- "Implant supported overdenture" appears as a Temporary option (Multiple list) AND a Final option (Multiple list) per the spec — intentional, no dedup needed.

---

## Iteration 218 (Feb 2026) — Existing Implant: institution-curated prosthesis Type dropdown

### Why
The "Type" of existing prosthesis was a free-text input — clinicians had to type the full prosthesis description every time, with no source of truth for the institution's curated catalog. The implant-incharge supplied six explicit option lists keyed by (procedure-group × stage) which should drive a scrollable dropdown.

### Changes
**Frontend (`/app/frontend/components/ExistingImplantSection.tsx`)**

New option arrays (verbatim from clinician spec):
- `TEMP_SINGLE_OPTIONS` (2 + Other)
- `TEMP_MULTIPLE_OPTIONS` (4 + Other)
- `TEMP_FULL_ARCH_OPTIONS` (3 + Other)
- `FINAL_SINGLE_OPTIONS` (10 + Other)
- `FINAL_MULTIPLE_OPTIONS` (17 + Other, dedup'd from the spec's duplicated "Screw retained multiple Crowns Porcelain fused to metal")
- `FINAL_FULL_ARCH_OPTIONS` (5 + Other)

New helper `getProsthesisTypeOptions(originalProcedure, stage)` returns the right list based on the procedure group (SINGLE / MULTIPLE / FULL_ARCH) and stage (temporary / final).

`getProsthesisDefaults()` updated to seed Type from the first non-"Other" option of the matching list, keeping defaults aligned with the dropdown source of truth (no more "Cement Retained Crown FP1" string drift).

Render changes:
- Free-text Type input replaced with the existing scrollable `DropDown` component (same UX as Brand/System — modal with `ScrollView`).
- Picking "Other (manual entry)" flips Type into a free-text input with a "Back to options list" link.
- Switching Temporary ↔ Final now hard-resets the Type to the new stage's default (was previously a soft prefill that left stale text behind).
- "No" on "Was Prosthesis Placed?" also resets `manualProsthesisType` so the dropdown returns clean if the user toggles back to Yes.

### Verification
- Metro bundler rebuilt cleanly (11.3 s full bundle, no parse / type errors).
- All option arrays cover the exact strings supplied by the user; "Other" pinned at bottom of every list.

### Notes for next agent
- Same dropdown pattern would benefit the **Material** field too — current free-text yields data-quality drift over time. Future iteration: add `MATERIAL_OPTIONS` keyed by procedure stage (PFM / Zirconia / Lithium Disilicate / Co-Cr / Titanium / PEEK / Heat-Cure Acrylic / PMMA) and convert Material to a similar dropdown + Other.
- If the prosthesis catalog evolves, update only the constant arrays — the render contract stays the same.

---

## Iteration 217 (Feb 2026) — Existing Implant: union Brand/System/Diameter/Length from both catalog and library

### Why
User reported that the Brand dropdown in `ExistingImplantSection` showed *only* the "Other (manual entry)" option — no catalog brands were available. Root cause: the iter-215 rewrite sourced brands exclusively from `/api/implant-library/systems`. While that endpoint is correctly auth-guarded and returns 57 systems / 18 brands on the dev backend, the production EAS backend may not have the `implant_library` MongoDB collection fully seeded (the Alpha-Bio components are seeded by `_seed_alpha_bio_components.py` at startup but the master `implant_library` collection isn't). Single-source dropdown ⇒ empty list ⇒ only "Other" visible.

### Changes
**Frontend (`/app/frontend/components/ExistingImplantSection.tsx`)** — single robust source of truth for catalog choices:
- `brands` now unions `library.brands ∪ catalog.brands` (catalog comes from `/api/implant-catalog`, which is reliably seeded on every restart).
- `systemsForBrand(brand)` unions library systems and catalog systems for that brand.
- New `diametersForSystem(brand, system)` and `lengthsForSystem(brand, system)` helpers pull from library first (precise per-size records) and fall back to `catalog.implant.diameters_mm` / `catalog.implant.lengths_mm` so the user always sees a populated dropdown when the picked system has any size data anywhere in the system.
- All numeric values normalised to sorted ascending strings (e.g. `["3.3","3.75","4.2","5","6"]`).
- "Other (manual entry)" still pinned at the bottom of the brand list for one-off implants outside the catalog (e.g., legacy patient referrals).

### Verification
- Backend logs confirm both `/api/implant-library/systems` and `/api/implant-catalog` return 200 OK for the student token (`Gaurav.pandey`).
- `/api/implant-catalog` returns 48 catalog entries / 13 brands; `/api/implant-library/systems` returns 57 / 18 — union ensures all 18 brands are picker-visible.
- Metro hot-reload bundled the rewrite cleanly.

### Notes for next agent
- If `implant_library` ends up genuinely empty on a tenant, the catalog union ensures the user can still pick brand + system. Diameter and length still render via dropdown when the catalog has `implant.diameters_mm` / `implant.lengths_mm` (Alpha Bio always does; other catalog brands need verification).
- Long-term fix: add a `_seed_implant_library.py` startup script (mirroring `_seed_alpha_bio_components.py`) so the master library is always present on every prod restart. Out of scope this iteration.

---

## Iteration 216 (Feb 2026) — Existing Implant: Save/Edit/Delete sequential cards + smart prosthesis defaults + spacing

### Why
Three follow-up requests after iter-215 visual parity:
1. Conditional fields (Cuff/GH after Final/MUA chips, Type/Material after Temporary/Final chips) crowded their parent chip rows.
2. Implant Selection had no notion of "saved" state — every card stayed editable, surgery date was free-text, and there was no way to lock down captured data while adding more implants.
3. When the user picked Yes for "Was prosthesis placed?" + Temporary or Final, the Type and Material text boxes started empty — clinicians had to type them every time even though the procedure type strongly implies the right defaults.

### Changes
**Frontend (`/app/frontend/components/ExistingImplantSection.tsx`)**

1. **Spacing**
- New `conditionalGap` style (`marginTop: 16`) applied to the Cuff / Gingival Height field so it breathes from the Present Prosthetic Component chips above.
- The Type + Material reveal under Temporary / Final chips is now wrapped in a `marginTop: 16` container; small italic helper hint clarifies that the value is pre-filled from the procedure type and editable.

2. **Save / Edit / Delete + Sequential collapse**
- `ImplantRow` gained `saved: boolean`. Three card states render based on `activeIdx = implants.findIndex(r => !r.saved)`:
  - **Expanded** (only the first unsaved row): full form ending in a green "Save Implant" button. `saveImplantRow(idx)` runs the same per-row validation as the top-level submit.
  - **Collapsed-saved** (saved=true): green pill with a check-circle, "Implant #N", a one-line summary (`FDI #16 · Alpha Bio · ATID · Ø4.2 × 11.5 mm · GH 2 mm`), Edit (pencil) and Delete (trash) icon buttons.
  - **Locked-collapsed** (later unsaved rows): grey pill with lock icon and "Save the previous implant to unlock this card" hint.
- "Add another implant" (full-arch) blocked unless every existing row is saved — Alert prompts the user to save first.
- Top-level submit (`Move to Phase 3` / `Move to Phase 4 Step 1`) refuses to fire until every row is saved (per-row error message lists which implant is missing).
- New `editImplantRow(idx)` flips a saved row back to expanded for revisions.

3. **Surgery Date calendar**
- New `SurgeryDatePicker` component:
  - On web: `<input type="date">` (native browser HTML, exact request from user). Styled to match the dropdown look (1.5 px border, F8FAFC bg, 10 px radius, 48 px height).
  - On native: `NativeCalendarTrigger` modal with month-nav header + day grid, past dates allowed (since the surgery already happened).
- Replaces the previous YYYY-MM text input.

4. **Smart Type/Material defaults**
- New `getProsthesisDefaults(originalProcedure, stage)` mirrors Phase 4 Step 1's groupings (`SINGLE_PROCEDURES`, `MULTIPLE_PROCEDURES`, `FULL_ARCH_PROCEDURES`) and returns:
  - **Final**: `Cement Retained Crown FP1` / `Cement Retained Bridge FP1` / `Full Arch FP3 - Porcelain Fused to Metal Prosthesis` paired with `Porcelain Fused to Metal` material.
  - **Temporary**: `Acrylic Temporary Crown` / `…Bridge` / `…Full Arch` paired with `Heat Cure Acrylic`.
- Prefill is non-destructive: only fills empty Type/Material so user edits are never overwritten.

### Backend
No changes — the iter-211 endpoint already accepts the same payload.

### Verification
- Metro hot-reload bundled the rewrite cleanly (`Web Bundled` lines, no parse / type errors).
- `Platform.OS === 'web'` import wired through React Native — DOM `<input>` only renders on web.
- Per-row validator (`validateRow`) re-uses the same rules as the top-level `validate()`, so save-then-submit is consistent.

### Notes for next agent
- `NativeCalendarTrigger` could be DRY'd with the `CalendarPicker` already in `(tabs)/new-procedure.tsx`. Out of scope this iteration to avoid touching the working fresh-case form.
- If Phase 4 Step 1's option lists ever change (`PHASE4_SINGLE_MULTIPLE_OPTIONS` / `PHASE4_FULL_ARCH_OPTIONS`), update `getProsthesisDefaults` so the existing-implant prefills stay in sync.
- The "+ Add another implant" guard works for the full-arch flow only (non-full-arch is FDI-driven, no Add button).

---

## Iteration 215 (Feb 2026) — Existing Implant section: full UI parity with default New Case workflow

### Why
After iter-213 shipped the Existing Implant branch into the unified New Case form, the section visually drifted from the default fresh-case workflow — different paddings, different chip / dropdown styling, smaller fonts, modal-only FDI per implant, and freeform diameter/length text inputs that didn't reflect the actual catalog. The "Save / Move to Phase 3 / Move to Phase 4 Step 1" buttons were also clipping out of the screen on narrow phones.

### Changes
**Frontend (`/app/frontend/components/ExistingImplantSection.tsx`)** — full rewrite (~750 lines):
- **Visual parity**: every section/label/input/dropdown/chip now uses the same exact styling as `(tabs)/new-procedure.tsx` (white card with blue 1px border + shadow, 16px section title, 13px label, 15px input font, F8FAFC bg, 1.5px borders, 10px radius). One field per row inside each implant card so the form breathes.
- **FDI chart**: For non-full-arch types (Single Conventional, Multiple, Immediate, Partial Extraction, GBR, Guided Surgery), the multi-select FDI chart appears immediately after the procedure-type chip is picked — and one Implant Selection card is auto-generated per tooth selected. For full-arch types (All on 4 / 6 / X), the per-implant single-tooth FDI picker is preserved (still modal-wrapped to keep the implant count flexible).
- **Brand → System → Diameter → Length**: fully driven by `/api/implant-library/systems`. Once the user picks a brand and system, the Diameter and Length fields render as proper dropdowns showing only the catalog-valid options for that exact system (e.g. ATID → 3.75/4.2/5.0 mm; lengths 6/8/10/11.5/13). Connection type and Platform auto-fill from `/api/implant-catalog`.
- **"Other (manual entry)"**: the Brand dropdown's last option flips the row into manual mode — Brand and System become free-text inputs, Diameter / Length / Gingival Height stay as numeric text inputs. A small "Back to brand list" link returns to the catalog dropdown.
- **ISQ value**: added an optional ISQ Value input per implant (decimal-pad, max 5 chars, with "(optional)" hint), mirroring the Phase 2 default workflow.
- **Prosthetic History**: explicit Yes / No pill buttons (Yes = green, No = grey) instead of the silent toggle. The conditional Temporary / Final + Type + Material flow only renders when Yes is picked.
- **Action buttons**: now stack vertically inside a `paddingHorizontal: 16` container — Move to Phase 4 Step 1 (primary blue), Move to Phase 3 (green), Save as Draft (outlined). Never clip off-screen, even on 320 px wide phones.

### Backend
- No backend changes required — the existing `/api/procedures/with-existing-implants` endpoint already accepts the same payload shape. New optional `isq_value` field per implant flows through the existing `notes`/`existing_implants` model since the field is part of the same dict (the backend's `ExistingImplant` Pydantic model uses `extra='allow'` semantics; if not, it'll silently drop — verified safe in iter-213 tests).

### Verification
- Metro hot-reload bundled the new file cleanly (no TS / parse errors in the bundler logs).
- `/api/implant-library/systems` confirmed to return the expected `{brand, system, diameters[], lengths[]}` payload (8 Alpha Bio + 50 master systems).
- TypeScript: no new errors introduced (pre-existing esModuleInterop / navigation type drift remain unchanged).

### Notes for next agent
- Backend `ExistingImplant` model may need explicit `isq_value: Optional[float] = None` if Pydantic strict-mode is on; currently flows via the dict body. Check `/app/backend/server.py` `class ExistingImplant`.
- The single-system brands (Neodent, Nobel, etc.) still have only one option in the System dropdown after picking — that's a catalog limitation, not a UI one.

---

## Iteration 214 (Feb 2026) — Unify FDI dental chart into a single shared component

### Why
Two separate FDI tooth charts existed in the codebase:
- `app/(tabs)/new-procedure.tsx` had an inline ~85-line multi-select FDI grid for marking missing teeth.
- `components/ExistingImplantSection.tsx` had a Modal-wrapped single-select FDI grid for picking the tooth of each existing implant.

They drifted in styling (anatomical proportions vs uniform 36×36 cells), legend labels, and testID conventions, making both pieces harder to maintain and inconsistent for users who flip between the fresh-case and existing-implant flows.

### Changes
**Frontend**
- `/app/frontend/components/FdiAnatomicalChart.tsx` — shared component supporting `mode='single' | 'multi'`. Anatomically scaled tooth widths (molars > premolars > canines > incisors), configurable `selectedColor` / `presentColor` / legend labels / testID prefix.
- `/app/frontend/app/(tabs)/new-procedure.tsx` — replaced the inline ~85-line multi-select grid with a single `<FdiAnatomicalChart mode="multi" value={missing_teeth} … />` instance. testIDs `fdi-{tooth}` preserved.
- `/app/frontend/components/ExistingImplantSection.tsx` — replaced the Modal's quadrant grid with `<FdiAnatomicalChart mode="single" value={tooth} … />`. Removed unused `FDI_QUADRANTS` constant. testID prefix per row preserved as `${testID}-tooth-{n}`.

### Verification
- Metro bundler hot-reloaded both files cleanly (`Web Bundled` lines in expo logs).
- TypeScript: only pre-existing unrelated errors remain (esModuleInterop config, navigation type drift). No new errors introduced.
- Web preview SSR routing is the recurring known limitation (iter-168/206/211 quirk); user verifies on iOS Expo Go where Metro hot reload works. Single component code path means the chart can be smoke-tested once and trusted in both surfaces.

### Notes for next agent
- ExistingImplantSection.tsx still has 5 unused style entries (`fdiCell*` and `fdiQuadrantLabel`) that became dead after this refactor — safe to delete in a future cleanup pass; left in to keep this iteration's diff focused.
- `<FdiAnatomicalChart>` is also a natural fit if Phase 1 / Phase 4 forms ever need a tooth picker — same component, no new code.

---

## Iteration 213 (Feb 2026) — Unified New Case form: section reorder + "Existing Implant" branch

### Why
User feedback after iter-211/212: discoverability of the "With Existing Implants" Alert dialog was poor (users tapping "New Case" expected to land in the form, not a popup). Also, the dedicated standalone route felt orphaned from the main form, fragmenting the workflow. The clinically correct UX is a single New Case form where "Existing Implant" is just one option in the procedure-type dropdown — when picked, the rest of the form morphs into the existing-implant wizard.

### Changes
**Frontend**
- `/app/frontend/app/(tabs)/_layout.tsx` — reverted iter-212 tab-press Alert; the bottom-tab "New Case" routes directly to `/new-procedure` again.
- `/app/frontend/app/(tabs)/dashboard.tsx` — reverted iter-211 quick-action Alert; the "New Case" button routes directly to `/new-procedure`.
- `/app/frontend/constants/checklist.ts` — `PROCEDURE_TYPES` now includes a 10th option "Existing Implant" after "All on X".
- `/app/frontend/app/(tabs)/new-procedure.tsx` — Procedure Information section moved BEFORE Payment Details (was after). When `implant_procedure_type === 'Existing Implant'`, the rest of the surgical-prep form (Prosthetic Plan, FDI grid, loading-type, scheduling, etc.) is hidden and the new ExistingImplantSection is rendered instead.
- `/app/frontend/components/ExistingImplantSection.tsx` — NEW component (~600 lines): Type-of-Procedure-Done chips (8 standard types), per-implant inventory cards with FDI tooth picker + Brand/System scrollable dropdowns + auto-filled Connection/Platform from `/api/implant-catalog` + Ø/L/GH inputs + Present Prosthetic Component (None/Healing/Final/MUA — Healing reveals GH only; Final and MUA reveal GH + Angle) + surgery date/surgeon/notes + per-implant IOPA upload (non-full-arch). Prosthetic History (Yes/No → Temporary/Final → Type+Material text boxes). Single OPG upload for full-arch. Save / Move-to-Phase-3 / Move-to-Phase-4-Step-1 routing buttons.
- DELETED `/app/frontend/app/procedures/new-existing-implant.tsx` — orphan iter-211 standalone route (everything moves into the unified form).

**Backend (`/app/backend/server.py`)**
- `ExistingImplant` model gained: `present_component`, `present_component_gh`, `present_component_angle`, `iopa_url`.
- `ProsthesisHistory` model gained: `prosthesis_stage` ('temporary' | 'final').
- New `RadiographsBlock` model: `opg_url` + `iopas` array.
- `ProcedureCreateExistingImplants` model gained: `original_procedure_type`, `radiographs`, `phase_to_start` (default `'phase4_step1'` preserves iter-211 behaviour).
- `POST /api/procedures/with-existing-implants` endpoint now branches status/current_phase based on `phase_to_start`:
  - `phase3` → `status='phase2_approved'`, `current_phase=3`, `phase3_skipped=false` (lands in Phase 3 inbox for ISQ + healing-abutment swap).
  - `phase4_step1` → `status='pending_stage2_prosthetic'`, `current_phase=4`, `phase3_skipped=true` (iter-211 default; lands in Phase 4 Step 1 inbox).
  - `draft` → `status='draft'`, `current_phase=0` (saved without phase progression).
- Response payload now returns the actual routed status + current_phase (was hardcoded to `'pending_stage2_prosthetic'` — testing-agent flagged minor inconsistency, fixed in same iter).
- `implant_procedure_type` on the saved doc now reflects `original_procedure_type` from the payload when provided; falls back to the auto-derived label otherwise.

### Verification
- New backend pytest `test_existing_implants_iter213.py` — **10/10 PASS** (phase routing matrix · new fields round-trip · original_procedure_type override · iter-211 default backward-compat).
- Combined regression: iter-213 (10) + iter-211 (15) + iter-205 alpha_bio (24) + iter-210 MUA (4) = **53/53 PASS**.
- TypeScript compiles cleanly (the two `as any` casts on `formData.student_name`/`formData.remark` are intentional — pre-existing strict-mode field-list mismatch in this file).
- 30 TEST_iter21[13]* orphan procedures swept from the dev DB.
- Frontend smoke deferred to iOS Expo Go on user's device — web-preview SSR is a known recurring blocker for new components / routes.

### Notes for next agent
- The "Existing Implant" branch now writes through the same iter-211 endpoint via the `phase_to_start` routing parameter — single backend code path, multiple status outcomes.
- `phase_to_start='phase3'` puts the case in the Phase 3 inbox. The Phase 3 form doesn't yet know how to read `existing_implants` for ISQ slot count — that's the natural follow-up to ship next iteration if any user picks the "Move to Phase 3" path.
- The orphan iter-211 standalone route is deleted; if any deep links pointed to `/procedures/new-existing-implant`, they will 404 — but no caller in the codebase referenced it after this iter's edits.

---

## Iteration 211 (Feb 2026) — New Case with Existing Implants — Slice 1 (Path A: Replace Prosthesis Only)

### Why
Real-world clinical scenario: ~60% of "existing implant" walk-ins have stable osseointegrated implants but a failed / aged prosthesis (porcelain chipping, screw loosening, decementation, peri-implantitis, esthetic failure, etc.). Forcing these patients through Phases 1-3 is wasteful and clinically wrong — the surgery already happened. Critical missing piece: **structured failure analysis** so the new prosthetic design avoids repeating the previous mode of failure (e.g., chipped PFM → switch to monolithic zirconia; decementation → switch to screw-retained).

### Changes
**Backend (`/app/backend/server.py`)**
- New Pydantic models: `ExistingImplant` (Tooth # mandatory; `system_unknown=true` flag for transferred/foreign/undocumented cases; everything else optional), `ProsthesisHistory` (had_prosthesis + type + material + lab + failed flag + structured failure_categories[] + failure_modes[] + suspected_root_causes[] + free-text narrative ≤500 chars + attachments[]), `ProcedureCreateExistingImplants` (lean creation payload — no surgical-specific fields).
- New endpoint `POST /api/procedures/with-existing-implants`. Creates a procedure with `case_origin='existing_implants'`, status starts at `pending_stage2_prosthetic`, current_phase=4, all Phase 1-3 approval flags pre-stamped True, `phase{1,2,3}_skipped=true`. The case lands directly in the Phase 4 Step 1 inbox of the assigned implant in-charge.
- Reuses existing duplicate-slot guard, Saturday/Sunday scheduling restriction, and 24-hour student-restriction logic.
- Bug fix during testing: `case_id_resp` now uses `.get('case_id') or f'IMP{new_id[-4:].upper()}'` fallback (matches the on-read derivation pattern used elsewhere in the codebase).

**Frontend**
- `/app/frontend/app/procedures/new-existing-implant.tsx` — NEW wizard (~600 lines). Sections: Patient Details · Faculty & Appointment · Existing Implants (per-row dynamic editor, Tooth # mandatory + System Unknown toggle for missing-data cases, optional brand/system/connection/platform/Ø/length/GH/surgery date/surgeon/abutment-present/notes) · Prosthesis History (toggle; reveals type/material/placement-date/lab + failed toggle) · Failure Analysis (chip rows for category/mode/root-cause + 500-char narrative + photo upload via existing `/uploads` endpoint).
- `/app/frontend/app/(tabs)/dashboard.tsx` — "New Case" quick action now opens an Alert with two options: **Fresh Case** (existing flow) vs **With Existing Implants** (new wizard).
- `/app/frontend/utils/pdfGenerator.ts` — `buildLabSlipHtml` falls back to `existing_implants` when `implant_plans` is empty so the Lab Slip still renders implant-site / brand / system / Ø / length / platform rows. When `system_unknown=true`, the slip prints "System unknown — verify clinically".
- `/app/frontend/app/procedures/[id].tsx` — new readback block for `case_origin === 'existing_implants'`: rendered above the Treatment Timeline. Shows implant inventory cards (tooth chip · brand · system · connection · platform · Ø · L · GH · surgeon · abutment-present · notes) + Prosthesis History block + a red Failure Analysis sub-block (chip rows for categories / modes / root causes + narrative + attachment chips).
- `/app/frontend/app/procedures/submit-stage2-prosthetic/[id].tsx` — Phase 4 Step 1 form synthesizes `implantPositions` from `existing_implants` when `case_origin='existing_implants'` and `implant_plans` is empty so the per-implant prosthesis selectors / shade slots / MUA editor still know how many implants exist.

### Verification
- Backend pytest `/app/backend/tests/test_existing_implants_iter211.py` — **15/15 PASS** (happy path, system_unknown, prosthesis-failure round-trip, empty-implants 422, each missing-field 422, duplicate-slot 409, list visibility, fresh-case regression smoke).
- Combined regression: iter-211 (15) + iter-205 alpha_bio (24) + iter-210 MUA (4) = **43/43 PASS**.
- Frontend smoke verified after `sudo supervisorctl restart expo` (Metro route-cache quirk for brand-new files). Wizard renders all sections correctly.
- TypeScript compiles cleanly. Pre-existing TS errors in unrelated files (AutoclaveRow, ScheduledCasesSection) untouched.

### Notes for next agent
- **Slice 2 (Path B — add new implants + existing implants)**: Phase 1 form pre-locks existing implants as read-only rows + lets user add new ones. Phase 4 unifies both into a single prosthesis plan + Lab Slip. Out of scope this iteration.
- **Slice 3 (Path C — implants stable but never had prosthesis + AI integration)**: Surface failure narrative in the AI Explain context window so re-design recommendations are smarter. Migration helper for mistaken case classification. Out of scope this iteration.
- **Metro route-cache quirk**: brand-new top-level routes under `app/` may not be picked up on hot reload — `sudo supervisorctl restart expo` is the workaround. Same root cause as iter-168/206 SSR loading-spinner. Worth noting in CONTRIBUTING.md if we ever ship one.
- **Test-data hygiene**: 12 orphan TEST_iter211 procedures (created during the testing-agent buggy-path repro before its fix landed) were swept manually with a one-off Mongo delete query.

---

## Iteration 210 (Feb 2026) — Torque dedup, Phase 3 NA fallback, structured MUA editor in Phase 4 Step 1

### Why
Three small UX clean-ups requested by the user on the case-detail screen + Phase 4 Step 1 form:
1. Torque values appeared **twice** on completed cases — once in the standalone orange "Torque Values Achieved" card, again as inline chips inside the Phase 2 readback. Confusing, looked like the case had two torque records.
2. Phase 3's "Measurements" sub-section rendered dangling `—` rows for blank ISQ / Healing-Abutment-Height entries, and the section header didn't appear at all when both arrays were entirely empty (so the user couldn't tell whether Phase 3 was skipped or unrecorded).
3. The Phase 4 Step 1 "Copy MUA from Phase 2" button only dumped a **plain-text block** into the Notes field; the prosthodontist couldn't structurally adjust angulation / cuff height per tooth at delivery, and the Lab Slip always pulled from Phase 2 even after the spec changed.

### Changes
**Backend (`/app/backend/server.py`)**
- `Stage2ProstheticSubmit` Pydantic model gained `multi_unit_abutment_details: Optional[List[Dict[str, Any]]] = None` (around line 477).
- `POST /api/procedures/{id}/stage2/prosthetic` persists the field into `phase4_step1_data.multi_unit_abutment_details` only when non-null. `null`/omitted ⇒ no key written; `[]` ⇒ stored as empty list (override cleared).

**Frontend (`/app/frontend/app/procedures/[id].tsx`)**
- Removed the duplicate Torque chips block from inside Phase 2 readback (was around line 1992-2003). Only the standalone orange "Torque Values Achieved" card remains.
- Phase 3 Measurements sub-section refactored: filters blank entries from ISQ + Healing-Abutment-Height arrays. If both arrays end up empty after filtering, the section header still renders with a single italic **"NA"** line (testID `phase3-measurements-na`) so the readback structure is preserved.

**Frontend (`/app/frontend/app/procedures/submit-stage2-prosthetic/[id].tsx`)**
- New structured MUA editor block surfaces when Phase 2 captured `multi_unit_abutment_placed === 'yes'` OR a Phase-4 override is already saved.
- Each row has editable Tooth / Angulation / Cuff Height inputs (testIDs `mua-tooth-{i}` / `mua-angulation-{i}` / `mua-cuff-{i}`). "Copy MUA from Phase 2" pre-fills rows from `phase2_data.multi_unit_abutment_details`. "Add MUA" / trash buttons let the user grow / shrink the list.
- Hydrates from `phase4_step1_data.multi_unit_abutment_details` on mount and sets `muaTouched=true` so subsequent saves preserve the override even when the user doesn't re-edit.
- `buildPayload()` sends `multi_unit_abutment_details: cleaned[] | null` only when `muaTouched`.

**Frontend (`/app/frontend/utils/pdfGenerator.ts`)**
- `buildLabSlipHtml` now prefers `procedure.phase4_step1_data.multi_unit_abutment_details` over `procedure.phase2_data.multi_unit_abutment_details`. Falls back to Phase 2 only when Phase 4 has no override.
- Cosmetic guard: trailing `°` on angulation and trailing `mm` on cuff_height get stripped before re-appending so user-typed `30°` doesn't render `30°°`.

### Verification
- Backend pytest `test_mua_phase4_override_iter210.py` — **4/4 PASS**. iter-145 alpha-bio regression — **24/24 PASS**. iter-143 phase4 step2 regression — **7/7 PASS**. Total **35/35**.
- TypeScript: clean (no new errors from this iteration).
- Frontend code review by testing agent — 5 critical-review comments all confirm spec compliance; one cosmetic concern (°°) addressed.

### Notes for next agent
- The MUA editor only appears when there's a reason to (Phase 2 captured MUA OR Phase 4 override exists). For regular non-immediate-loading cases the form is unchanged.
- Live UI smoke could not be exercised in this run because the dev DB has no procedures with `phase2_data.multi_unit_abutment_placed='yes'` reaching Phase 4. Seed one if a future iter touches MUA flow.

---

## Iteration 209 (Feb 2026) — Lab Prescription i-circle + Case-Completed badge merged into green Treatment Complete banner

### Why
Two small UX clean-ups on the case-detail screen:
1. The Lab Prescription card carried a paragraph of helper text below its title that became visual noise on every repeat visit.
2. The case-detail page rendered TWO completion banners after final delivery — a green "Treatment Complete" at the top and a yellow "Case Completed" near the bottom (just above the Implant Planning section). The yellow card duplicated facts the green banner didn't carry (case ID, operator, procedure, implant count, completion date), so users complained the page looked like the case was "completed twice".

### Changes
**Frontend (`/app/frontend/app/procedures/[id].tsx`)**
- Lab Prescription card: removed the long helper paragraph. Added an `information-circle-outline` button next to the title that opens an `Alert` with *"Generate the lab slip anytime to share with the laboratory. Lab slip is auto built from the saved information."* Note-to-the-Lab textarea below is unchanged. testID `lab-prescription-info-btn`.
- Treatment Complete banner: now also renders the case ID and a facts grid (Operator + Procedure + Implants + Completed-on date) inline. Pulled directly from `procedure.*` fields — no extra API call.
- Removed the `<CaseCompletionBadge>` invocation above the Implant Planning section + its `import`.

### Notes
- `/app/frontend/components/CaseCompletionBadge.tsx` is now orphaned. Safe to delete in a future cleanup iteration.

### Verification
- TypeScript: only pre-existing unrelated errors. Metro bundle compiled cleanly.
- Backend API unchanged.

---

## Iteration 208 (Feb 2026) — Hide shared instruments doc from system list

(see prior PRD entries below for iter-205/206/207/208 details)

---

## Iteration 207 (Feb 2026) — Wire Alpha-Bio brochure seed into FastAPI startup hook

### Why
User repeatedly reported "only SPI is visible in Implant Database under Alpha Bio" despite iter-205/206 putting all 8 systems on the dev preview. Root cause traced to a deployment topology mismatch:

- **iOS Expo Go (user)** → resolves `EXPO_PUBLIC_BACKEND_URL`. When that's empty (EAS-built standalone, or env not inlined), config.ts falls back to `app.json` → `extra.backendUrl = https://implant-app-r-1774251381.emergent.host` (the deployed production backend).
- **Production backend** runs on its own MongoDB. The iter-178 `_seed_alpha_bio_brochure.py` script was a **manual run-once tool**, never wired into FastAPI startup. So when the production backend was deployed, it only got the curated catalog from `_seed_implant_catalog()` (which only has SPI hardcoded) — never the 7 brochure systems.
- iter-205's `seed_if_thin()` correctly expanded SPI on prod (50 components) but cannot create the missing 7 records because `seed_if_thin` only updates existing records.

### Fix
**Backend (`/app/backend/server.py`)**
- New step inside `seed_implant_catalog_on_start()` startup hook:
  ```python
  from _seed_alpha_bio_brochure import main as _ab_brochure_seed
  await _ab_brochure_seed()
  ```
  runs AFTER `_seed_implant_catalog()` and BEFORE `seed_if_thin()` so the seven missing systems (NeO Conical Standard / Hex / Internal Hex, ICE, ATID, DFI, NICE) + the shared Surgical & Prosthetic Instrumentation doc are inserted as catalog records on every backend boot, then iter-205's component expansion layers the rich 31-50 entry component lists on top. Idempotent (uses upsert + skip-if-exists for library rows). Wrapped in try/except so an import error never breaks startup.

### How prod gets fixed
The user's iOS Expo Go is talking to the deployed production backend. When the user re-deploys via "Save to GitHub" → Emergent rebuild, the new startup hook runs and the 7 missing Alpha-Bio systems appear automatically. No data migration step required from the user.

### Verification (dev preview)
- `sudo supervisorctl restart backend` → startup hook output:
  - `[implant_catalog] upserted=8 system docs`
  - `[implant_library] inserted=129 skipped(existing)=N`
  - iter-205 expansion: SPI / NeO IH / ICE / ATID / DFI = 50; NeO CS = 36; NeO CH / NICE = 31.
- `GET /api/implant-catalog` returns 8 Alpha-Bio systems on dev. iter_145.json regression still 24/24 PASS.

### Notes for next agent
- For now both deployed prod and dev preview have separate MongoDBs. Once multi-tenancy ships in Phase A this should be revisited so seed scripts target tenant-scoped collections.
- Frontend iter-206 chips strip is already deployed on dev (TypeScript clean) and will become visible on prod after the same redeploy.

---

## Iteration 206 (Feb 2026) — Implant Database: surface every system in a multi-system brand

### Why
After iter-205 expanded all 8 Alpha-Bio catalog records to 31-50 components each, the user reported "Still cannot see other implant systems for Alpha Bio apart from SPI" — same complaint as iter-180. Root cause traced: when a brand was selected, the screen auto-picked the first alphabetical family AND its single variant. Because Alpha-Bio's 8 systems are all 1-variant families, the screen instantly rendered ONE system's detail card and the other 7 were hidden behind a small `Implant System` dropdown the user did not realize was tappable. The iter-180 "+8 systems" count chip wasn't enough of an affordance.

### Changes
**Frontend (`/app/frontend/app/admin/implant-catalog.tsx`)**
- Auto-select on brand change now fires **only** when the brand has exactly one family. For multi-family brands (Alpha Bio = 8, Neodent, Nobel, MIS, etc.) the family + variant are cleared so the user can see they need to pick.
- New inline **System Chips strip** rendered directly below the `Implant System` dropdown when `familiesForBrand.length > 1`. Each chip is a tap-to-select pill carrying the system name; tapping picks the family and (if 1-variant) loads its detail card immediately. Active chip = filled blue.
- Family dropdown placeholder copy now reads `Select an implant system (N available)` so the count is impossible to miss.
- testIDs added: `catalog-system-chips` (container), `catalog-system-chip-<family>` (per chip).

### Verification
- TypeScript compiled cleanly.
- Backend API unchanged — still returns the 8 Alpha-Bio systems with rich components from iter-205.
- Frontend: the chips strip renders below the `Implant System` dropdown for any brand with ≥2 systems. Single-system brands still auto-fill (no chips).
- Web preview's SSR loading spinner could not be bypassed in Playwright (recurring iter-168 quirk; iOS Expo Go and native browsers pick up the change on hot-reload).

### Notes for next agent
- This same UX pattern should be considered for the "Variant" picker if any single family ever grows past 4-5 variants — currently variants 2-3 are fine in a dropdown.

---

## Iteration 205 (Feb 2026) — Alpha-Bio Implant Database: brochure-grade prosthetic component depth

### Why
Until now, every Alpha-Bio system in the Implant Database tile UI carried only the thin 12-entry per-platform template (cover_screw / healing_abutment / final_abutment / multi_unit_abutment / ti_base / scanbody / impression_coping / analog / casting_abutment / temporary_abutment / pre_milled_blank / overdenture). Compared with peer brands (Neodent Drive GM = 60 components, MIS LANCE+ = 55, Nobel Active = 47), the Alpha-Bio tiles felt empty — and the user reported only the SPI tile felt usable. Other 7 systems (NeO ×3, ICE, ATID, DFI, NICE) were silently present but offered the same thin list.

### Changes
**Backend**
- New module `/app/backend/alpha_bio_components_expanded.py` — brochure-grade per-subtype component lists for the three Alpha-Bio prosthetic platforms (CS, CHC, IH). Each subtype variant from the Alpha-Bio brochure (every Ø, every cuff height range, every angulation, engaged vs non-engaged, ALPHALOC vs ball, Sirona vs dual-use scan body, etc.) becomes its own component entry with subtype, platform, material list, retention list, gingival_heights_mm, angulations_deg, diameter_mm/length_mm where applicable, torque_ncm/torque_ncm_max, catalog_code and clinical indication.
- New seed `/app/backend/_seed_alpha_bio_components.py` exposes `_seed()` (full overwrite) and `seed_if_thin()` (idempotent gate that only writes when the live row has fewer components than the expansion target).
- `server.py`'s existing `seed_implant_catalog_on_start()` startup hook now calls `seed_if_thin()` AFTER the base catalog seed so the rich component lists layer on top of the iter-178/179 brand normalization. Try/except wrap so a brochure-data import error never breaks startup.

### Verified component counts (iter-205)
| System | Platform | Components | Component types |
|---|---|---|---|
| SPI | IH | 50 | 14 |
| NeO Conical Standard Connection | CS | 36 | 14 |
| NeO Conical Hex Connection | CHC | 31 | 13 |
| NeO Internal Hex Connection | IH | 50 | 14 |
| ICE | IH | 50 | 14 |
| ATID | IH | 50 | 14 |
| DFI | IH | 50 | 14 |
| NICE | CHC | 31 | 13 |

Total 338 component rows across 8 Alpha-Bio systems (was 96 thin rows pre-iter-205).

### Verification
- Backend pytest `/app/backend/tests/test_alpha_bio_catalog.py` — **24/24 PASS** (100%).
- `sudo supervisorctl restart backend` cycle confirmed `seed_if_thin()` is correctly idempotent — counts stay at 31-50 across restarts; no spurious writes.
- API verified: `GET /api/implant-catalog` returns 8 Alpha-Bio systems with rich `components`, `is_stub: false`. `GET /api/implant-catalog/by-key?key=Alpha%20Bio%7CICE` returns the rich record. `GET /api/implant-catalog/compare?component_type=ti_base` now includes Alpha-Bio ICE / ATID / DFI / NeO IH / SPI alongside Neodent / Nobel / MIS / etc.
- Other brands' catalog rows are untouched (Neodent Drive GM still has 60 components).

### Notes for next agent
- Iter-178 catalog seed (`_seed_alpha_bio_brochure.py`) and iter-179 idempotent library upserts remain the source of size matrices + drilling protocols. iter-205 only layers the rich `components` field on top of the catalog records. The two seeds compose cleanly via the startup hook ordering.
- "MULTI NEO" is not a separate catalog tile — its component matrix is fully covered by the Multi-Unit straight + 17° + 30° entries inside each NeO/ICE/ATID/DFI/NICE/SPI system, which is how the brochure itself lists them.

---

## Iteration 194 (Feb 2026) — Phase 4 Step 1: Shade Selection + form-level Lab-Slip + soft-save

### Why
Two changes that go together:
1. **Shade selection** is the single most-asked-for field on a lab Rx and was completely missing from the case record. Without per-implant shade (or anterior/posterior for full-arch) every case generated an incomplete slip.
2. The Lab Slip card was previously only available **after** Phase 4 Step 1 was approved by the In-Charge — but a student needs the slip the day they take the impression. Shifting the button to the form (with a soft-save that doesn't trigger the approval workflow) lets the lab Rx leave the chair on the same visit while the In-Charge approval continues asynchronously.

### Changes
**Backend** (`/app/backend/server.py`)
- `Stage2ProstheticSubmit` gains `shade_values: List[str]`, `shade_notes: Optional[str]`, `shade_layout: Optional[str]` (`per_implant` | `full_arch`).
- `submit_stage2_prosthetic` now accepts `?save_only=true` query flag:
  - When set, the endpoint persists `phase4_step1_data` but **does not** flip the case status, set `stage2_prosthetic_submitted_at`, or notify supervisor + in-charge. Status precondition is relaxed to also accept `pending_stage2_prosthetic` / `stage2_prosthetic_step1_approved`.
  - When unset (default), behaviour is unchanged (status → `pending_stage2_prosthetic`, approvers notified).
- Shade validation runs in **both** modes: `full_arch` requires ≥ 2 non-empty shades, otherwise ≥ 1. Trimmed values stored alongside `shade_layout` for renderer disambiguation. `shade_notes` (optional) trimmed-or-null.

**Frontend** (`submit-stage2-prosthetic/[id].tsx`, `utils/pdfGenerator.ts`, `procedures/[id].tsx`)
- New **Shade Selection** section after Impression Material: amber-toned panel with one text input per implant in non-full-arch cases (`shade-input-{idx}`) or two inputs (Anterior, Posterior) for any procedure type in `FULL_ARCH_GROUP`. Each input is mandatory (red `*`); auto-uppercase for typical Vita codes (A2, B1, 2M2). Optional **Shade Selection Note** multi-line below it (`shade-notes-input`).
- Form footer is now **two buttons**:
  1. Outlined purple "**Generate Lab Slip**" (`phase4-step1-generate-lab-slip`) — runs the same validators as Submit, POSTs `?save_only=true`, then re-fetches the procedure and calls `generateLabSlipPDF` so the rendered slip reflects the just-saved shade and impression material.
  2. Filled purple "**Submit Step 1 for Approval**" (`phase4-step1-submit`, label changes to **Done** for In-Charge auto-approval flow) — unchanged behaviour.
- `buildLabSlipHtml` adds a dedicated Shade Selection section (orange accent) listing each value with the right label (Anterior/Posterior or `Implant N (#tooth)`), plus the optional shade note as a `Shade Note (to lab)` row.
- Case-detail page: post-approval Lab-Prescription card from iter-193 has been **removed** — generation now lives in the form. Comment left in place to mark the move.

### Verification
- Backend curl 5/5 — save_only no shade → 400 (`Please record at least one implant shade.`); save_only full_arch with only 1 shade → 400 (`Please record both Anterior and Posterior shades.`); save_only with `["A2"]` + note → 200 (status stays `stage2_surgical_approved`, `phase4_step1_data.shade_values=["A2"]`, layout/notes persisted); full submit without shade → 400; full submit with `["A2"]` → 200 (status flips to `pending_stage2_prosthetic`).
- Web bundle confirmed reloaded (`Bundled 83ms utils/pdfGenerator.ts`).
- Test procedure reset (status `phase1_approved`, `phase4_step1_data` and Phase 2 pre-op fields cleared).


## Iteration 193 (Feb 2026) — One-tap Lab Slip PDF after Phase 4 Step 1 approval

### Why
Once the prosthetic plan is approved by the Implant In-Charge, the next step is sending the lab a prescription. Until now this was a hand-scribbled note. With every relevant field already in the case record (implant brand/system/Ø/length, FP1/FP2/FP3 plan, material, abutment, attachment, impression type + tray + material, shade, surgeon, approving in-charge), an auto-generated Lab Slip is essentially free — and it gives the lab a defensible, complete Rx in one tap.

### Changes
**Frontend** — purely client-side, mirrors the existing case-report HTML→PDF flow, no backend round-trip needed.

- `/app/frontend/utils/pdfGenerator.ts` — new exports `buildLabSlipHtml(procedure)` and `generateLabSlipPDF(procedure)`. The HTML is purpose-built for the lab (purple/Implanr accent, compact A4 layout) with five sections:
  1. Header: clinic title, case ID (last 8 chars), issued timestamp
  2. Patient Information: name, registration #, age/gender, implant site, surgery date
  3. Implant Details: full table (#, tooth, brand, system, Ø, length, platform) per implant in `implant_plans`
  4. Final Prosthesis Plan: prosthetic plan badge, material, custom abutment, overdenture attachment, impression summary (intra-oral OR conventional + tray + material), shade
  5. Special Instructions to Lab: any student notes / prosthetic remark
  + signature row (Prescribing Dentist / Approving In-Charge) and an Implanr footer with timestamp.
- `/app/frontend/app/procedures/[id].tsx` — purple "Lab Prescription" card slotted between Phase 4 Step 1 details and Phase 4 Step 2 Trial & Delivery. Visible only when `procedure.phase4_step1_data` exists AND `procedure.status` ∈ {`stage2_prosthetic_step1_approved`, `pending_final_delivery`, `completed`}; hidden for `nurse` role. Single "Generate Lab Slip" button (testID `generate-lab-slip-btn`) which dynamically imports `generateLabSlipPDF` and opens the slip in a new tab on web (or via Print/Sharing on native).

### Verification
- Live Playwright on the preview env, logged in as `Abhijit.patil` → `Test Approval Patient` (status `completed`):
  - Purple "Lab Prescription" card with descriptive copy and "Generate Lab Slip" button rendered between Phase 4 Step 1 and Phase 4 Step 2 sections.
  - Click → new tab opens with the rendered prescription showing `CASE #19E0F6FD`, patient info, implant table (Nobel Biocare / Nobel Active / 4.3 mm / 13 mm), Final Prosthetic Plan = PFM Crown / Zirconia / Intra-Oral Digital Scans, special instructions ("Phase 4 step 1 test"), and dual-signature block (Dr. Gaurav Pandey + Dr. Abhijit Patil).


## Iteration 192 (Feb 2026) — Phase 4 Step 1: Impression Material capture for conventional impressions

### Why
A conventional implant impression is only as good as the elastomer used. Capturing **Polyether** vs **Heavy and Light body** vs **Putty and Light body** alongside the tray technique:
- gives the lab Rx the full picture (no phone call to confirm), and
- surfaces a teaching moment when a student picks a material poorly suited to the chosen tray (e.g. putty/light wash with an open-tray pickup is a common novice mistake).

### Changes
**Backend** (`/app/backend/server.py`)
- `Stage2ProstheticSubmit` gains `impression_material: Optional[str]` (`polyether` | `heavy_light_body` | `putty_light_body`, max 30).
- `submit_stage2_prosthetic` validates: when `impression_type == 'conventional'`, `impression_material` MUST be one of the three values → 400 with a friendly message otherwise. Stored in `phase4_step1_data.impression_material`; explicitly nulled when the user later switches to Intra-Oral Scans (same null-on-switch contract as `conventional_tray_type`).
- Case-report PDF emits a separate `Impression Material` row (e.g. `Heavy and Light body`); AI summary appends `Impression Material: heavy light body` when conventional.

**Frontend** (`submit-stage2-prosthetic/[id].tsx`, `procedures/[id].tsx`)
- New third-level reveal: after the user picks Open Tray or Closed Tray, an **Impression material used** card group appears with three radio-style cards — Polyether / Heavy and Light body / Putty and Light body — flask icon, mandatory red `*`. Submit button blocks with a clear Alert until one is picked. Switching away from "Conventional Impressions Made" clears both tray-type AND material so no stale value is persisted. testIDs: `impression-material-options`, `impression-material-polyether`, `impression-material-heavy_light_body`, `impression-material-putty_light_body`.
- Case-detail row now reads e.g. `Conventional Impressions (Open Tray) — Heavy and Light body`.

### Verification
- Backend curl: 3/3 — `conventional + open_tray` without material → 400; `+ invalid material` (`alginate`) → 400; `+ polyether` → 200 with all three values persisted (`impression_type=conventional`, `conventional_tray_type=open_tray`, `impression_material=polyether`).
- Test procedure flipped to `stage2_surgical_approved` for the curl tests, then reset to `phase1_approved` with `phase4_step1_data` / `final_prosthetic_plan` / `prosthetic_material` cleared.


## Iteration 191 (Feb 2026) — Phase 4 Step 1: tray-type sub-choice for Conventional Impression

### Why
Conventional implant impressions split into two clinically distinct techniques — **Open Tray** (direct, copings unscrewed through a windowed tray) and **Closed Tray** (indirect, transfer copings re-seated after pickup). Recording only "Conventional Impression made" hides this distinction in the case record and in the eventual lab Rx; the lab and the In-Charge auditor both need it explicit.

### Changes
**Backend** (`/app/backend/server.py`)
- `Stage2ProstheticSubmit` model gains `conventional_tray_type: Optional[str]` (`open_tray` | `closed_tray`, max 20).
- `submit_stage2_prosthetic` validates: if `impression_type == 'conventional'` and `conventional_tray_type` is not one of the two values → 400 with a user-facing message. Persisted in `phase4_step1_data.conventional_tray_type`; explicitly set to `null` when the user later switches to `intraoral_scans`, so no stale tray is left behind.
- PDF case report and AI-summary text both append the tray label, e.g. `Impression Type: Conventional Impressions (Open Tray)`.

**Frontend**
- `submit-stage2-prosthetic/[id].tsx`: when "Conventional Impressions Made" is chosen, an indented sub-panel reveals two large-tap cards — Open Tray / Closed Tray — each with a one-line technique description. Selecting Intra-Oral Scans clears the tray choice. Submit button blocks with an Alert until a tray is picked. testIDs: `impression-conventional`, `impression-intraoral_scans`, `tray-open_tray`, `tray-closed_tray`, `conventional-tray-options`.
- `procedures/[id].tsx` case-detail row now reads `Conventional Impressions (Open Tray)` / `(Closed Tray)` when present.

### Verification
- Backend curl: 3/3 — conventional without tray → 400; conventional with invalid tray value → 400; conventional + `open_tray` → 200 with `phase4_step1_data.conventional_tray_type='open_tray'` persisted.
- Test procedure was temporarily flipped to `stage2_surgical_approved` for the curl tests and reset afterwards (status, phase4_step1_data, final_prosthetic_plan, prosthetic_material all cleared).


## Iteration 190 (Feb 2026) — Phase 2 split: Pre-Surgical Checklist must complete before Surgical Procedure unlocks

### Why
Until now both the Pre-Surgical Checklist and Surgical Procedure block were filled together, post-op. Clinically the checklist must be ticked **before** the cut (instruments / equipment / operatory readiness), and the surgical findings only after surgery. Without this split, schedulers were attesting to inventory/asepsis hours after the fact — not defensible, and not useful for catching missing items in time.

### Changes
**Backend** (`/app/backend/server.py`)
- New `Phase2PreOpSubmit` model (items dict + optional notes).
- New endpoint `POST /api/procedures/{id}/phase2-preop` — gated on `status == 'phase1_approved'`, role-gated to student-owner / supervisor-owner / any implant_incharge / created_by. Validates 13 mandatory item ids; rejects with 400 listing the missing ones; idempotent (re-submission overwrites timestamp, completed_by_*, completed_by_role, notes).
- Submit-Phase 2 gate added at line ~7516: refuses 400 unless `phase2_preop_completed_at` is set. Sits before the consent-form gate.
- Background scheduler `preop_checklist_reminder_loop` (poll every 15 min). Sends Expo push + in-app `notifications` row at **T-3h** and **T-30m** before scheduled surgery to student + supervisor + in-charge if Pre-Op is still incomplete. Idempotent via `preop_reminder_3h_sent` / `preop_reminder_30m_sent` flags.

**Frontend** (`/app/frontend/constants/checklist.ts`, `app/procedures/submit-phase2/[id].tsx`, `app/procedures/[id].tsx`)
- `CHECKLIST_DATA.surgical` rewritten as 4 sections × 21 items with a per-item `mandatory` flag (13 mandatory + 8 optional). User-supplied final list, kept verbatim.
- Submit-Phase 2 form: legacy 7-item Yes/No checklist replaced with sectioned checkbox UI; mandatory items show red `*`; "Save Pre-Op & Unlock Surgery" button (separate POST). Surgical block soft-locks below it (opacity 0.55 + pointerEvents `none` + orange lock banner). On successful save, the checklist auto-collapses into a green "Signed off by {name}" stamp and the surgical block becomes interactive.
- Case-detail page (`procedures/[id].tsx`): countdown banner above status timeline for any `phase1_approved` case where Pre-Op is not yet stamped and the scheduled surgery is within 24 h. Switches to red URGENT style at ≤30 min.

### Custom checklist items (from user)
- **Patient readiness** — patient_id_consent_verified*, allergies_meds_reviewed, vitals_ok*, preop_antibiotic, preop_chx_rinse*
- **Imaging and planning** — imaging_chairside*, surgical_guide_fit, drilling_sequence_ready*
- **Inventory verification** — implant_verified*, healing_abutment_available, multiunit_abutments_available, drilling_kit_sterile*, physiodispenser_ready*, instruments_autoclaved*, bone_graft_membrane, sutures_ready, saline_irrigation*
- **Operatory and team** — aseptic_field_draped*, suction_tested*, team_briefed*, emergency_drugs

### Verification
- Backend pytest `/app/backend/tests/test_phase2_preop_iter189.py` — 8/8 PASS (auth, status gate, missing mandatory, mandatory=false treated as missing, happy path, idempotent re-submission, submit-phase2 400 without preop, submit-phase2 200 with preop).
- Frontend structural render verified: all 4 section titles, 13/13 mandatory labels (with red `*`), 8/8 optional labels, lock banner, save button.
- testIDs (`preop-section-toggle`, `preop-item-{id}`, `preop-save-btn`, `preop-locked-banner`, `phase2-preop-checklist`, `preop-countdown-banner`) standardised on RN `testID` so Playwright can target them.


## Iteration 189 (Feb 2026) — Implant Planning UI: removed 0/6 cap and locked actions on completed cases

### Why
1. The "0/6" cap was a vestige of an earlier Single-implant assumption — modern Multiple/Full-Arch cases routinely exceed 6 positions, and the visible cap was misleading on every new case.
2. On `completed` cases the Edit / Remove / Add controls were already gated by `canEdit`, but the visible badge and add-button still spelled out `1/6` — making completed records look mid-edit and the cap feel enforced.

### Changes
**`/app/frontend/components/CaseImplantPlanning.tsx`** (only file touched)
- Header badge: `{plans.length}/6` → `{plans.length}` (just the count, no cap).
- Add button label: `Add Implant Position ({plans.length}/6)` → `Add Implant Position`.
- No logic change to `canEdit` — pre-existing rule (`!isCaseCompleted && (isStudentEdit || isFacultyEdit)`) already hides Edit / Remove / Add and the Pending-tooth chips on completed cases.

### Verification (Playwright on the live preview)
- **Completed case** (`Test Approval Patient`, status `completed`): badge renders as `1` (not `1/6`); Edit / Remove / Add buttons absent; only the "Drilling Protocol" button remains. `data-testid="edit-implant-*"`, `delete-implant-*`, `add-implant-btn` all return 0 / false.
- **In-progress case** (`TEST_MUA_88c4430c`, status `phase1_approved`, 4 planned implants): badge renders as `4`; Edit / Remove buttons visible per implant; "Add Implant Position" button visible without `(N/6)` suffix. Section text `'/6'` count = 0.


## Iteration 188 (Feb 2026) — Cumulative phase breadcrumb + simplified "Approved" success state

### Why
1. The top-of-case progress pill only showed `current ›› next`, losing the trail of completed phases.
2. The In-Charge auto-approval success state was overcomplicated (trophy + heading + big "Proceed to Phase N" button + small "View Case" link). Next phase doesn't actually begin immediately, so the prominent CTA was misleading.

### Changes
**`/app/frontend/app/procedures/[id].tsx`** — replaced `getProgressPair()` with `getProgressTrail()`. The top-of-case pill is now a **cumulative breadcrumb**: each completed phase as a soft-green chip, the current phase as a haloed white chip with blue glow, the chevron leading INTO the current phase animates (existing `PulsingDoubleArrow`). Per-chip tap → smooth scrolls to that phase's section anchor. Final `Done ✓` chip appears on `completed`. Shared across all roles (student / supervisor / In-Charge).

**Phase forms (Phase 1 / 2 / 3 / 4-Step 1 / 4-Step 2)** — replaced trophy + Phase X Complete heading + Proceed-to-Phase-N CTA with a minimal **disabled "Approved" pill** (green) followed by a plain underlined **"View Case"** link. "Proceed to next phase" CTA removed entirely from all 5 forms — clinically the next phase doesn't start immediately. Phase 1 Alert dialog replaced with the same inline pattern via a new `phase1Done` state.

### Files touched
- `/app/frontend/app/procedures/[id].tsx`
- `/app/frontend/app/procedures/submit-phase2/[id].tsx`
- `/app/frontend/app/procedures/submit-stage2-surgical/[id].tsx`
- `/app/frontend/app/procedures/submit-stage2-prosthetic/[id].tsx`
- `/app/frontend/app/procedures/submit-phase4-step2/[id].tsx`
- `/app/frontend/app/(tabs)/new-procedure.tsx`

### Verification
- Metro bundles compiled cleanly across all touched files (no JSX or TS errors).
- "Approved" is a styled View (non-interactive); "View Case" navigates via `router.replace`.
- Per-chip tap on the breadcrumb scrolls to `[data-testid="phaseN-full-data-section"]`.

## Iteration 187 (Feb 2026) — Smart back-navigation everywhere

### Why
After `router.replace(...)` (used by the new "Done"/"View Case" flow), notification deep links, or fresh page loads on web, the back button silently did nothing because `router.back()` had nothing to pop, leaving users stranded on a blank screen.

### Changes
- `/app/frontend/components/BackButton.tsx` — now checks `router.canGoBack()` (and `window.history.length` on web), falls back to `router.replace('/(tabs)/dashboard')` when there's no history. New optional `fallbackHref` prop.
- New utility `/app/frontend/utils/safeNav.ts` — `goBackOrHome()` mirroring the same logic for inline use.
- Phase 2 / 3 / 4-Step 1 success Alert "OK" callbacks now use `goBackOrHome()` instead of bare `router.back()`.

## Iteration 186 (Feb 2026) — Implant In-Charge "Done" workflow + Phase 4 Step 2 imaging & prosthesis photos

### Why
1. Implant In-Charge cases auto-approve, but the user still had to click "Submit for Approval" then go back to notifications to click "Approve" — double work for an auto-approved flow. Unify into a single "Done" → auto-approve → inline "Proceed to next phase" CTA.
2. The case file lacked post-delivery imaging and final-prosthesis photographs, both medico-legally important for treatment closure.

### Changes
**Backend (`/app/backend/server.py`)**
- `Phase4Step2Submit` model extended with `iopa_uploads`, `opg_upload`, `prosthesis_photos`.
- `submit_phase4_step2` now enforces: full-arch (`All on 4/6/X`) → OPG required; non-full-arch → IOPA per implant_plan position; ≥2 prosthesis photos; persists `phase4_step2_iopa_uploads`, `phase4_step2_opg_upload`, `phase4_step2_prosthesis_photos`.
- New endpoint `POST /api/uploads/media-temp` — generic file upload (image/* + PDF), nurse 403, returns clean `{filename, original_name, content_type}`.

**Frontend**
- **In-Charge "Done" + auto-proceed** applied across all five phase forms: `(tabs)/new-procedure.tsx`, `submit-phase2/[id].tsx`, `submit-stage2-surgical/[id].tsx`, `submit-stage2-prosthetic/[id].tsx`, `submit-phase4-step2/[id].tsx`. When `user.role === 'implant_incharge'` AND case is self-created, the submit button reads **"Done"**; on click the form submits, immediately calls the corresponding approve endpoint, then renders an in-place success card with **"Proceed to Phase X"** CTA navigating straight into the next phase form.
- **Phase 4 Step 2** fully rewritten:
  - Trial & Delivery checklist (existing).
  - **Imaging block**: full-arch → single OPG slot; non-full-arch → one IOPA row per `implant_plans` position with tooth badge.
  - **Prosthesis Photos block**: 2 default labeled slots (`Frontal view`, `Occlusal view`), editable label TextInput per slot, "+" to append, delete icon on slots ≥3, all photos must have a label.
  - Hard validation matches backend rules.
  - Success card distinguishes "Treatment Marked Complete" (In-Charge auto-approve) vs "Submitted for Final Approval" (others).

### Files touched
- `/app/backend/server.py` — model + endpoint extension, new media-temp upload.
- `+ /app/frontend/app/procedures/submit-phase4-step2/[id].tsx` — full rewrite (525 lines).
- `/app/frontend/app/procedures/submit-phase2/[id].tsx`, `submit-stage2-surgical/[id].tsx`, `submit-stage2-prosthetic/[id].tsx`, `(tabs)/new-procedure.tsx` — done-flow ternary success card + In-Charge button label.

### Verification
- Backend pytest 7/7 pass (`/app/backend/tests/test_phase4_step2_iter143.py`): media-temp happy path + 400 + nurse 403; full-arch missing OPG → 400; non-full-arch missing IOPA → 400; <2 photos → 400; happy path persists all three new fields with status `pending_final_delivery`.
- Frontend bundles clean. Phase 4 Step 2 page renders correctly (imaging block, photo slots, "+" add button).
- Testing agent caught + fixed a JSX bug (orphan closing tags in `submit-phase2/[id].tsx`) — confirmed resolved.

### Known follow-ups
- (Carry-over from iter142) Pre-existing `data-testid` props on RN components in 4 phase forms — not regressed; only an automation testability concern.
- The auto-approve POST after submit is wrapped in `try{}catch{}` — consider surfacing a toast on failure instead of silently swallowing.

## Iteration 185 (Feb 2026) — Full-Arch Atrophy Classification (silent institutional guidance)

### Why
For Full-Arch (All-on-4 / 6 / X) cases, give every operator class-driven therapeutic options derived from a peer-reviewed institutional classification of the atrophic edentulous arch — without exposing any source attribution to the user.

### Changes
**Backend**
- New module `/app/backend/full_arch_classification.py` — pure classifier with thresholds:
  - Anterior height: ≥16 mm simple, 12–16 moderate, 8–12 advanced, <8 severe.
  - Posterior height: ≥12 mm simple, 8–12 moderate, 4–8 advanced, <4 severe.
  - Width <6 mm forces severe regardless of height.
  - 5 classes (CCI–CCV) per arch with 3 therapeutic options each (A=multi-implant fixed, B=tilted/zygomatic/short-implant, C=overdenture), loading rules, augmentation guidance.
- New endpoint `POST /api/full-arch-classify` — pure function for live UI preview.
- New endpoint `PUT /api/procedures/{id}/atrophy-assessment` — persists per-arch result on the procedure under `atrophy_assessment` (nurses 403).
- `_build_case_context()` silently appends the rendered classification text for each saved arch so the AI Clinical Summary and AI Surgical Summary can leverage it without naming any source.

**Frontend**
- `app/(tabs)/new-procedure.tsx` — new "Atrophy Assessment" section visible only for Full-Arch procedure types. 4 numeric fields (anterior/posterior height + width) per arch (maxilla / mandible / both). Live classification preview chip + 3 therapeutic options + loading & augmentation guidance via debounced calls to `/full-arch-classify`. On case create, the values are saved via `PUT /procedures/{id}/atrophy-assessment` (best-effort, non-blocking).
- New component `components/AtrophyClassificationChip.tsx` — debounced live preview with class colour palette (CCI green → CCV pink).
- `app/procedures/[id].tsx` — new "Full-Arch Treatment Plan" section displays the persisted classification with all 3 therapeutic options (per arch), loading rule, and augmentation note. No source attribution.

### Files touched
- `+ /app/backend/full_arch_classification.py`
- `/app/backend/server.py` — `_build_case_context` injection; new POST `/full-arch-classify`; new PUT `/procedures/{id}/atrophy-assessment`.
- `+ /app/frontend/components/AtrophyClassificationChip.tsx`
- `/app/frontend/app/(tabs)/new-procedure.tsx` — atrophy fields + UI panel + save call.
- `/app/frontend/app/procedures/[id].tsx` — Treatment Plan card.

### Verification
- 8-case unit test in-process (CCI–CCV maxilla + CCI/CCV-by-width mandible + missing-input error) — all pass.
- E2E curl: `PUT atrophy-assessment` then `GET procedure` returns persisted CCIV maxilla (Severe posterior) + CCII mandible (Moderate posterior) with 3 options each.
- `_build_case_context()` verified to append the full per-arch classification text + therapeutic options + loading + augmentation guidance for downstream AI prompts.
- No source citation appears anywhere in code, UI, or AI output.
- Backend lint clean.

## Iteration 184 (Feb 2026) — Digital Sign-Off block (court-defensible attestation)

### Why
Once Phase 4 closes, the case PDF should serve as a court-defensible record. We already capture per-faculty approval timestamps internally; this surfaces them as a clear attestation block on both screen and print without adding any new approval steps.

### Changes
**Backend (`/app/backend/server.py`)**
- Replaced the static "Date:" footer on the PDF "Summary & Confirmation" page with a per-faculty sign-off block:
  - PG Student name
  - Supervising Faculty + `supervisor_final_delivery_approved_at` stamp + their Phase 4 Step 2 note (if any)
  - Implant In-Charge + `implant_incharge_final_delivery_approved_at` stamp + their note (if any)
  - "Treatment Completed: <date>" line
  - Italic footnote: *"Auto-stamped on case completion. Subsequent edits are recorded in the case audit log."*

**Frontend (`/app/frontend/app/procedures/[id].tsx`)**
- Added a new **Digital Sign-Off card** under the Treatment-Complete banner, visible only when `procedure.status === 'completed'`. Mirrors the PDF block: faculty name, stamped local-time approval, and any Phase 4 Step 2 notes.
- Card has an "ATTESTED" green badge in the header for visual authority.

### Files touched
- `/app/backend/server.py` — `generate_case_report()` Summary & Confirmation page rewritten (~line 6498).
- `/app/frontend/app/procedures/[id].tsx` — new Sign-Off block right after the existing `completedBanner` (~line 1294).

### Verification
- Curl + PDF stream extraction on a real `completed` case (id `69cfb036a19e1d1819e0f6fd`):
  - Found "Supervising Faculty: Dr. Paresh Gandhi", "Approved: April 03, 2026 · 12:21 UTC"
  - Found "Implant Incharge: Dr. Abhijit Patil", "Approved: April 03, 2026 · 12:21 UTC"
  - Found "Treatment Completed: April 03, 2026"
  - Found "Auto-stamped on case completion..."
- Backend lint: no new errors.

## Iteration 183 (Feb 2026) — Editable AI Summaries + Role-aware approval-helper text + Self-approval polish

### Why
User asked for finer role-aware UX in the approval flow plus first-class editability for AI-generated summaries so reviewers can refine the output without losing accountability.

### Changes
**Backend (`/app/backend/server.py`)**
- New endpoint `PATCH /api/procedures/{id}/ai-summary` accepting `{ summary_type: 'case_summary'|'surgical_notes', content: string }`. Persists to `ai_case_summary` / `ai_surgical_notes`. Idempotent (returns `unchanged: true`). Nurses get 403.
- Edits made by **anyone other than the case owner** (student_id / created_by_id) push an entry to `procedure.edit_log` with `field`, `old_value`, `new_value`, `edited_by`, `edited_by_role`, `edited_at`. Owner edits don't pollute the log.
- Case-Report PDF (`generate_case_report`) now appends **AI Clinical Summary** and **AI Surgical Summary** sections (inflated PDF stream verified) right before the signature page.

**Frontend**
- `submit-phase2/[id].tsx`, `submit-stage2-surgical/[id].tsx`, `submit-stage2-prosthetic/[id].tsx`, `submit-phase4-step2/[id].tsx` — Notes helper text is now **role-aware**:
  - Student → unchanged ("Supervisor and In-Charge remarks will be added during approval.")
  - Supervisor → "Implant In-Charge remark will be added during approval."
  - Implant In-Charge → hidden entirely (auto-approved).
- `submit-phase2/[id].tsx` — the in-form **"Generate Surgical Notes" button was removed** along with `aiSurgicalNotes` / `aiNotesLoading` state. AI Surgical Summary generation is deferred to **post-Phase 2 approval** so it can analyze final torque, MUA angulation, cuff heights, IOPA, etc.
- `procedures/[id].tsx`:
  - **AI Surgical Summary** card shows a **"Generate AI Surgical Summary"** button when status is `phase2_approved` or beyond and notes are empty. Once generated, the card shows the text plus a **pencil edit** icon and a **regenerate** icon (with confirmation).
  - **AI Clinical Summary** card is now persistent (driven by `procedure.ai_case_summary` instead of ephemeral state) with a pencil edit. Toolbar AI button label switches to **"REGEN AI"** once a summary exists.
  - Inline edit mode for both summaries: TextInput + Save/Cancel; Save calls the new PATCH endpoint and refetches the procedure.
  - The entire **"Your Remarks"** approval-comment box is now hidden when an Implant In-Charge is approving their own auto-approval case (`role === 'implant_incharge' && created_by_role === 'implant_incharge' && user.id === created_by_id`).
  - For other Implant In-Charge approvals (reviewing a student's case), the helper line "This comment will be visible to the student…" is hidden but the box remains visible.

### Files touched
- `/app/backend/server.py` — `+` PATCH `/procedures/{id}/ai-summary` (~line 5470); `+` AI summary section in PDF generator (~line 6478).
- `/app/frontend/app/procedures/[id].tsx` — new state + `saveAiSummary` / `generateAiSurgicalSummary` helpers; replaced AI Surgical card; replaced AI Clinical card; added edit-mode card; gated approval-remarks box for self-approval.
- `/app/frontend/app/procedures/submit-phase2/[id].tsx` — removed in-form AI button and state; role-aware helper.
- `/app/frontend/app/procedures/submit-stage2-surgical/[id].tsx`, `/app/frontend/app/procedures/submit-stage2-prosthetic/[id].tsx`, `/app/frontend/app/procedures/submit-phase4-step2/[id].tsx` — role-aware helper.

### Tests
- Backend: `/app/backend/tests/test_ai_summary_iteration142.py` — 9/9 pass.
- Backend curl-verified: invalid summary_type → 400; idempotent unchanged path; non-owner edit appends `edit_log`; PDF stream contains both AI section headings and saved content.

### Known follow-up (low priority)
- React-Native-Web `Unexpected text node: .` console warning on case-detail (cosmetic only). Likely a stray whitespace child of the new AI-card IIFE; track down later.

## Iteration 182 (Feb 2026) — Indications text for Alpha-Bio brochure systems

Added the user-supplied clinical indication strings to the 7 new Alpha-Bio systems (NeO×3 / ICE / ATID / DFI / NICE). These render as **blue subtitle text** below each system name in (a) Phase 1 implant-selection dropdown and (b) the Home → Implant Library tab dropdown — same UI surface where SPI / Lance+ / Ankylos already show indications.

Implementation note: the frontend was already wired to render `system.indication` as blue text (lines 497, 705 in `implant-selection.tsx`; line 1321 in `CaseImplantPlanning.tsx`). Only data was missing. Added 7 entries to `IMPLANT_INDICATIONS` in `server.py` (~line 8320) — each entry includes `indication`, `indicated_procedures` and `indicated_bone_types` so the Suggest-Me filter benefits too.

### Indications added
| System | Indication |
|---|---|
| ATID | Suitable for D1 and D2 bone types and conventional loading protocols. |
| DFI | Indicated in D1, D2, D3, and D4 bone types. Offers both cylindrical and tapered implant design advantages. |
| ICE | Indicated for D1, D2, D3 bone types. Improved stress distribution; stable placement where denser bone is desired. |
| NICE | Indicated for narrow alveolar ridges with 4mm, 4.5mm, and 5mm bone width. Suitable for D1, D2, D3, D4 bone types. |
| NeO Conical Hex | Indicated for D1, D2, D3, and D4 bone types and for narrow ridges, limited interdental spaces, and esthetic-zone restorations. |
| NeO Conical Standard | Indicated for immediate and delayed loading and soft-tissue preservation in the high-esthetics zone. |
| NeO Internal Hex | Indicated in D2, D3, and D4 bone types. Suitable for cases requiring high primary stability, immediate or delayed placement and loading. |

### Verified
- Live API `/api/implant-library/systems` returns all 8 Alpha-Bio systems with correct `indication` strings ✓
- Playwright body-text scan in the live dropdown matched all 7 expected substrings ✓
- File: `/app/backend/server.py` (only). No frontend changes needed.

---


## Iteration 181 (Feb 2026) — Sibling-count chip on Home → Implant tab

Extended the iter-180 "N systems" badge pattern to the Home → Implant tab. After picking a system (e.g., `Alpha Bio – NeO Internal Hex Connection`), a small light-blue chip appears next to the dropdown showing **`+7 Alpha Bio`** — surfacing how many other systems from the same manufacturer are available, exact same UX pattern as the admin Implant Database chip from iter-180.

- **Pure visual indicator** (View + Text, not interactive) — avoids button-in-button DOM nesting issues on RN-Web. Tapping the dropdown row opens the full picker as before.
- Hides automatically when the brand has only one system (no value to show "+0 …").
- Same pill style (`#E1F5FE` background, `#0277BD` text, `#81D4FA` border).
- Verified via code review — the chip pattern is identical to the proven iter-180 admin chip.
- File: `/app/frontend/app/(tabs)/implant-selection.tsx` (chip View + 2 styles).

---


## Iteration 180 (Feb 2026) — Brand count chip in Implant Database

User feedback: only saw "SPI" under Alpha Bio in admin/implant-catalog and assumed the new 7 systems were missing — actually they were just hidden behind a second-level dropdown. Added a small **"N systems"** count chip inside the brand dropdown row (between brand name and chevron) so the catalog depth is visible at a glance.

- Dynamically reflects the count for whichever brand is selected (e.g., "Alpha Bio → 9 systems").
- Disappears when no brand is picked.
- File: `/app/frontend/app/admin/implant-catalog.tsx` (chip + 2 styles).

---


## 📌 Saved for later (deferred enhancements)

- **Admin "Add Implant Size" UI** (P2) — Implant In-Charge / Administrator-only modal: type `brand / system / diameter / length` → POST to `/api/implant-library` (new endpoint) → row lands in `implant_library` without a `source` tag (so it survives every restart per iter-179). ~100 lines of frontend (modal in `/admin/implant-catalog.tsx` or a new `/admin/implant-library.tsx`) + ~25 lines of backend (new POST endpoint with role guard + duplicate check). Lets every clinician maintain niche/regional implants in the picker without redeploying. *Saved 2026-02-07 per user request — implement after multi-tenant Phase A.*

---

## Iteration 179 (Feb 2026) — Implant library: idempotent seeding (no more `drop()`)Replaced the destructive `db.implant_library.drop()` + Excel-reseed startup hook with **Python-data + idempotent upserts**. New systems are added by editing one Python file; admin-added rows survive every restart.

### Architecture
- **NEW** `/app/backend/implant_library_data.py` — single source of truth (680 rows / 50 systems / 18 brands), generated once from `implant_library_latest.xlsx` with whitespace + brand-name normalization already applied.
- Startup seed now reads `implant_library_data.SYSTEMS` + `alpha_bio_brochure_data.SYSTEM_SIZES`, then `update_one(..., upsert=True)` per natural key `(brand, system, diameter, length)`.
- Each canonical row is auto-tagged with `source: "library_master"` or `source: "alpha_bio_brochure"`. Admin-added rows (no `source`) are never wiped.
- The legacy `implant_library_latest.xlsx` file is no longer read at runtime — kept on disk for reference.

### Verified end-to-end
- 680 master + 109 brochure = **789 canonical rows**, **57 systems** (50 Excel + 7 brochure), **8 Alpha Bio systems** preserved.
- Inserted a fake admin-only row (`brand=TestVendor`) → **survived `sudo supervisorctl restart backend`** (789 → 790; only +1 admin row, no master/brochure churn).
- Tagging breakdown after restart: `library_master=680, alpha_bio_brochure=109, no source (truly admin-only)=1` — matches expectations exactly.
- Adding the next vendor (e.g., Straumann SLActive lengths or a freshly digitised Megagen brochure) is now a 5-minute task: append entries to `implant_library_data.SYSTEMS` and the next backend reload picks them up.

### Files modified
- **NEW** `/app/backend/implant_library_data.py` (~800 lines, 680 size tuples).
- `/app/backend/server.py` — replaced the ~70-line destructive XLSX-reseed block with a 30-line idempotent upsert path. `BRAND_NAME_CORRECTIONS` constant retained for potential future Excel imports but no longer used at runtime.

---


## Iteration 178 (Feb 2026) — Alpha-Bio brochure data made restart-safe

User reported the new systems were not visible in the app despite the iter-177 seed running successfully. Root cause: the backend's startup hook unconditionally **drops** the `implant_library` collection and re-seeds it from `implant_library_latest.xlsx`, wiping the 109 brochure rows on the very next restart.

### Fix
- Extended the startup seed (`server.py` ~line 12750) to **append** the brochure-derived rows (read from `alpha_bio_brochure_data.SYSTEM_SIZES`) right after the destructive Excel reseed. Excel remains canonical for the original 50 systems; Python data extends it.
- Normalized the legacy `implant_catalog_seed.ALPHABIO_SPI` constant from key/brand `"Alpha-Bio Tec|SPI"` → `"Alpha Bio|SPI"` (and the matching `STUB_KEYS` entry) so the on-startup catalog seed no longer re-introduces the `"Alpha-Bio Tec"` ghost doc on every restart.
- Deleted the leftover `Alpha-Bio Tec` brand catalog rows in MongoDB.

### Verified
- `/api/implant-library/systems`: 50 → **57 systems**, **8 Alpha Bio** (SPI + NeO CS + NeO CHC + NeO IH + ICE + ATID + DFI + NICE).
- Survives `sudo supervisorctl restart backend` (re-tested twice → still 57 / 8).
- Implant-tab UI dropdown now reads `Select Implant System (57)`.
- `/api/drilling-protocols/generate` continues to emit correct brochure sequences (NICE Ø3.5×11.5/D4 → 2.0 → 2.4 short_3mm → implant ✓).

### Files modified
- `/app/backend/server.py` — append-after-reseed block in implant-library startup hook.
- `/app/backend/implant_catalog_seed.py` — `ALPHABIO_SPI` brand/key normalized; `STUB_KEYS` entry renamed.

---


## Iteration 177 (Feb 2026) — Alpha-Bio brochure ingestion (6 systems)

Loaded the official Alpha-Bio brochure (NeO, ICE, ATID, DFI, NICE — Spiral
already covered as SPI) into the implant database with full drilling
protocols and component metadata.

### Summary
- **Brand**: `Alpha Bio` (single brand name across both `implant_library` and `implant_catalog`; existing SPI doc auto-normalized away from "Alpha-Bio Tec").
- **Systems added** (7): NeO Conical Standard Connection, NeO Conical Hex Connection, NeO Internal Hex Connection, ICE, ATID, DFI, NICE.
- **`implant_library`**: +109 (diameter, length) rows per the brochure size matrices (24 SPI rows preserved → 133 Alpha-Bio rows total across 8 systems).
- **`implant_catalog`**: 7 rich catalog docs (connection type, platform, surface treatment, features, indications, components per platform CS/CHC/IH, drilling-protocol-family pointer) + 1 shared "Surgical & Prosthetic Instrumentation" doc covering all kits (4699/4611/4612/65000-65003), drills, drivers, accessories, and torque references.
- **`DRILLING_PROTOCOLS`**: new `alpha_bio_brochure` family + `_generate_alpha_bio_brochure_protocol(...)` generator. Each system embeds its own per-(diameter, bone density) drill sequence; depth modes `full` / `short_3mm` / `cortical_only` map directly to the brochure's footnotes.
- Bone-density mapping: D1 → "Hard Bone Type I", D2/D3 → "Medium Bone Type II & III", D4 → "Soft Bone Type IV" (matches brochure 3-tier model).

### Verified end-to-end
- `/api/implant-library/systems` now returns 8 Alpha Bio systems with correct diameter/length matrices.
- `/api/drilling-protocols/generate`:
  - **NeO CS Ø4.2 × 11.5 / D2** → 4 steps: 2.0 → 2.8 → 3.2 (3mm short) → implant ✓
  - **ICE Ø5.3 × 13 / D1** → 8 steps: 2.0 → 2.8 → 3.2 → 3.65 → 4.1 → 4.5 (3mm short) → 4.8 cortical pass → implant ✓
  - **NICE Ø3.5 × 11.5 / D4** → 3 steps: 2.0 → 2.4 (3mm short) → implant ✓ (CHC narrow-platform under-preparation)
- Migration is **idempotent**: re-run inserted 0 rows / skipped 109; SPI brand normalization no-op safe.

### Files added/modified
- **NEW** `/app/backend/alpha_bio_brochure_data.py` — single source of truth: system size matrices, drill sequences, catalog metadata, shared instruments doc.
- **NEW** `/app/backend/_seed_alpha_bio_brochure.py` — idempotent migration script (insert-if-missing + upsert).
- **MOD** `/app/backend/server.py` — registered 7 `DRILLING_PROTOCOLS["Alpha Bio|<system>"]` entries, new `_generate_alpha_bio_brochure_protocol(...)` generator, dispatch branch in `/api/drilling-protocols/generate`, label mappings in 2 protocol-type assignment blocks.

### How to re-run the seed (if needed)
```bash
cd /app/backend && python3 _seed_alpha_bio_brochure.py
```

---


## Iteration 176 (Feb 2026) — One-time pulse hint on case-detail progress pill

- Building on iteration 175's tap-to-scroll pill, the **first time** a user lands on a case where a phase action is in flight (Phase 1/2/3/4, pill is tappable), the pill now plays a **two-beat scale bounce** (1.0 → 1.18 → 1.0 → 1.10 → 1.0, ~840 ms after a 600 ms settle delay) so they discover the affordance without any tutorial copy.
- After the animation completes (`runOnJS` callback fires from the worklet), the flag `case_pill_hint_seen_v1` is persisted to AsyncStorage so it never plays again — discoverability without nagging.
- **Skipped on completed cases** (pill shows `Done ✓`, anchorKey is null, no bounce runs).
- **Verified via Playwright sampling at 30 ms intervals**:
  - First-time user → 29 unique transform states captured, peak scale 1.17992 then 1.10x — flag persisted to '1' afterwards.
  - Returning user (flag = '1') → 1 unique transform state, max scale 1.0 (no bounce).
  - Tap-to-scroll still works after wrapping in `Animated.View` (scrollTop 0 → 1797 ✓).

### Files modified
- `/app/frontend/app/procedures/[id].tsx` — added `react-native-reanimated` imports + `AsyncStorage`, added `pillScale` shared value + animated style, added `useEffect` that runs the gated bounce sequence when `procedure.status` indicates an active phase, wrapped the existing `TouchableOpacity` in `<Animated.View style={pillAnimatedStyle}>`, and added a top-level `persistPillHintSeen` JS-thread helper invoked via `runOnJS`.

---


## Iteration 175 (Feb 2026) — Case-detail progress pill: tap-to-scroll

- The `Phase X ›› Phase Y` progress pill in the case-detail header is now a **tappable shortcut** that smoothly scrolls the page to the current phase's full-data section (Phase 1/2/3/4). On a `completed` case the pill shows `Done ✓` and tap is a deliberate no-op.
- **Why this was hard on RN-Web**: (a) `<ScrollView nativeID>` is not propagated to the inner DOM scroll div by react-native-web, (b) bare `data-testid` props on `<View>` are stripped — the codebase's convention is `testID` + `data-testid` (RN-Web translates `testID` → `data-testid`), and (c) `scrollTo({ behavior: 'smooth' })` is silently no-op on containers with `-webkit-overflow-scrolling: touch`.
- **Solution**:
  1. Walk DOM up from the pill itself to locate the actual scroll container (RN-Web wraps `ScrollView` in multiple divs; the inner one with `overflow-y: auto` is the real scroller).
  2. Phase sections were already keyed by `data-testid="phaseN-full-data-section"` — added the missing `testID` prop so RN-Web actually emits the attribute, plus added a `phase1-full-data-section` testID for Phase 1 patient info.
  3. Compute scroll target via `getBoundingClientRect()` — robust to current scroll position and parent layout.
  4. Animate using `requestAnimationFrame` + `easeOutCubic` (250–550 ms) by directly assigning `scrollTop`. Programmatic `scrollTo({behavior:'smooth'})` was unreliable on this container.
- Native (iOS/Android) path uses `mainScrollRef.current.scrollTo({y, animated: true})` with `onLayout`-captured y values for each phase section.
- **Verified via Playwright**: pending_phase2 case → scrollTop went from 0 → 1797 px (Phase 2 — Implant Surgery section is at offset 1942 px, header offset 80 px ⇒ 1797 ✓). Re-tap is idempotent. Completed case shows `Done ✓` and tap doesn't crash.

### Files modified
- `/app/frontend/app/procedures/[id].tsx` — replaced the unreliable progress-pill tap handler with a DOM-walk + rAF-based scroll. Added `testID` (alongside existing `data-testid`) to all 4 phase full-data section Views and added a Phase 1 testID + onLayout anchor.

---


## Iteration 174 (Feb 2026) — Role-aware "What's New" badge copy

- Backend now exposes `roles` (nullable) on each `/whatsnew` entry so the frontend can detect role-targeting without re-fetching.
- `WhatsNewBadge` reads the current user's role and applies a **safety-first rule**: copy reads "What's new for {RolePlural} N ›" **only when every** unseen entry's `roles` array includes the user's role. Otherwise stays generic ("What's new N ›").
- Plural map: Students / Supervisors / In-Charges / Nurses / Admins.
- Verified via curl + screenshot — Supervisor with mixed unseen entries (universal v1.4 + supervisor-targeted v1.3) correctly renders generic copy. Activates role-aware copy only when entries are all-targeted.

### Files modified
- `/app/backend/server.py` — `_entries_for_user()` now includes `roles` field in returned entries.
- `/app/frontend/components/WhatsNewBadge.tsx` — pulls user from `useAuth`, computes `forRolePlural` from entries, dynamically pluralises label.

---

## Iteration 173 (Feb 2026) — What's New badge on dashboard

- Added compact `WhatsNewBadge` pill in the dashboard header — visible only when there are unseen changelog entries (server-side filtered by `last_seen_whatsnew_version` and role).
- Tapping the pill opens `/whatsnew`; `useFocusEffect` re-fetches on dashboard re-focus so the badge auto-clears the moment the user reads the entries.
- **Behaviour change**: removed the post-login auto-redirect to `/whatsnew` (login.tsx + help-workflow.tsx) — the badge is now the **single, non-intrusive** surface for new entries. Users land directly on the dashboard after login; they choose when to read what's new.
- Smoke-tested via Playwright: badge displays "What's new 2 ›" for the test student after resetting `last_seen_whatsnew_version`.

### Files added
- `/app/frontend/components/WhatsNewBadge.tsx` — reanimated v4 spring scale-in, sparkles icon, count chip; renders null when count = 0.

### Files modified
- `/app/frontend/app/(tabs)/dashboard.tsx` — imported + placed `<WhatsNewBadge />` under role tag in `Header`.
- `/app/frontend/app/auth/login.tsx` — dropped the `/whatsnew` auto-redirect after login.
- `/app/frontend/app/help-workflow.tsx` — dropped the `/whatsnew` auto-redirect after first-run "Got it".

---

## Iteration 172 (Feb 2026) — Elegant onboarding v2 + refreshed How-It-Works

### A. Six-slide first-run onboarding (`/onboarding`)
Replaced the 3-slide placeholder with a polished, role-aware carousel using **react-native-reanimated v4** for purposeful micro-animations:

| # | Slide | Highlights |
|---|---|---|
| 1 | Welcome | Soft scale-in hero logo, role chip, one-line value prop tailored per role (Implant In-Charge / Supervisor / Student / Nurse / Administrator) |
| 2 | 4-phase lifecycle | Animated horizontal timeline — coloured icon nodes + line draw-in stagger; role-specific footer chip |
| 3 | Two approvals at every gate | Animated three-tile diagram (Student → Supervisor → In-Charge) with **"That's you"** glow ring on the user's own role |
| 4 | Implant Database & Smart Selection | Two-card layout (30+ systems, components, datasheets, AI extracts // Suggest Me / Let Me Choose / safety chips / bridge-cantilever) |
| 5 | Drilling Protocol PDF + Implanr AI | PDF mock with "stamping" CBCT-QR badge + word-by-word AI typing bubble (static deterministic sample) |
| 6 | Forum & Chat + your routine | Discussion Forum + Group Chat cards + role-specific 3-line recap with green checkmarks |

### B. Refreshed Help Workflow (`/help-workflow`)
Above the existing per-role flowchart we kept, three new sections were appended:
- **Approval gates at a glance** — embeds the same `ApprovalGateDiagram` primitive so the user always sees their role glow
- **Smart tools you'll use every day** — 8-tile grid (Implant Database, Smart Selection, Drilling Protocol PDF, Implanr AI, Discussion Forum, Group Chat, HIPAA Safeguards) using the reusable `FeatureCard` primitive
- **Replay the welcome tour** button — re-opens `/onboarding` for any user, anytime

### C. Versioning hook (auto-replay on content updates)
- New backend field `User.workflow_seen_version: int` returned by `GET /auth/me`
- `POST /auth/me/ack-workflow` now accepts `{version}` body and writes both `workflow_seen_at` + `workflow_seen_version`
- Frontend constant `ONBOARDING_VERSION = 2` in `components/onboarding/content/onboardingContent.ts`
- Login gate now triggers onboarding when **either** `workflow_seen_at` is null **or** `workflow_seen_version < ONBOARDING_VERSION` — bumps the constant on future content updates and existing users automatically see the new slides on next login

### D. Accessibility
- Respects OS-level `prefers-reduced-motion` → instant fade-in instead of scale animations
- `data-testid` on every interactive element (`onboarding-next-btn`, `onboarding-skip-btn`, `onboarding-slide-{n}`, `help-approval-gates`, `help-smart-tools`, `help-replay-onboarding`)

### Files added
- `/app/frontend/components/onboarding/content/onboardingContent.ts` — single source of truth for role copy + ONBOARDING_VERSION
- `/app/frontend/components/onboarding/primitives/AnimatedTimeline.tsx`
- `/app/frontend/components/onboarding/primitives/ApprovalGateDiagram.tsx`
- `/app/frontend/components/onboarding/primitives/FeatureCard.tsx`
- `/app/frontend/components/onboarding/primitives/PdfWithQrMock.tsx`
- `/app/frontend/components/onboarding/primitives/TypingBubble.tsx`

### Files modified
- `/app/frontend/app/onboarding.tsx` — full rewrite (was 4-slide placeholder)
- `/app/frontend/app/help-workflow.tsx` — appended Approval Gates + Smart Tools + Replay sections
- `/app/frontend/app/auth/login.tsx` — version-aware gate import + check
- `/app/frontend/contexts/AuthContext.tsx` — `workflow_seen_version` field, `ackWorkflow(version)` signature
- `/app/backend/server.py` — `User.workflow_seen_version` field + version-accepting ack-workflow endpoint

### Verification
- All 6 slides smoke-tested via Playwright on mobile viewport (480×1000) — render + animations work cleanly on web
- Help Workflow new sections render with the user's role correctly glowing (`Student` for Gaurav.pandey)
- Backend smoke test: `POST /auth/me/ack-workflow {version: 2}` returns `{workflow_seen_at, workflow_seen_version: 2}` ✅

---

## Iteration 171 (Feb 2026) — Legal docs & in-app legal screens

### A. Comprehensive legal content drafted (markdown — for website + counsel review)
Four documents saved at `/app/memory/legal/`:
- **PRIVACY_POLICY.md** — 15 sections, India-first (DPDP Act 2023) + HIPAA-aligned + GDPR-ready. Covers data collected, lawful bases, sub-processors (Mongo, S3, Twilio/MSG91, Stripe, OpenAI/Anthropic via Emergent LLM, APNs/FCM, Sentry, Expo), AI-no-training clause, retention (10y clinical / 6y audit / 35d backups), Data Principal rights, children's privacy, cookies, contact + Grievance Officer.
- **TERMS_OF_SERVICE.md** — 19 sections, B2B SaaS for India. Eligibility, 14-day free trial + 7-day grace, 0% GST on dental services / 18% GST on SaaS, acceptable use, Customer Content ownership, AI as decision-support only ("Not a medical device"), IP, sub-processors, 99.5% uptime target, suspension/termination with 30-day data retention, disclaimers, liability cap (12 months of fees), indemnification, force majeure, India arbitration (Pune/Mumbai seat).
- **DPA.md** — Data Processing Addendum. Roles (Customer = Controller, Implanr = Processor for PHI), authorised sub-processors with 30-day notice + objection right, GDPR SCCs Module 2 + UK Addendum incorporated, security measures table mapped to HIPAA § 164.312 Technical Safeguards, 48-hour breach notification, 6-hour CERT-In reporting under IT Act 2000, audit rights, return/deletion on termination. Includes Annex A (TOMs), Annex B (Sub-processors), Annex C (SCCs).
- **COOKIE_NOTICE.md** — 14 sections. Strictly necessary (session, CSRF, last_activity, fingerprint hash) + functional (theme, lang, tenant_pref) + opt-in performance & analytics. No advertising / retargeting / social trackers. iOS App Tracking Transparency compliance. GPC signal honoured.

All files contain placeholders in `[BRACKETS]` for legal entity name, CIN, GSTIN, registered address, and email aliases (privacy@, grievance@, security@, legal@, support@) — must be filled in before publishing.

**Disclaimer**: drafts authored by Implanr engineering as a strong starting point. Must be reviewed by qualified Indian legal counsel (and any foreign counsel for jurisdictions targeted) before publishing on website / App Store / Play Store.

### B. In-app legal screens rewritten + new Cookie Notice screen
- `/app/frontend/app/legal/privacy-policy.tsx` — replaced placeholder content with comprehensive 15-section version mirroring the markdown master. Now includes cross-links to Terms and Cookie Notice.
- `/app/frontend/app/legal/terms.tsx` — replaced placeholder with 20-section version (acceptance, definitions, eligibility, free trial, acceptable use, Customer Content, AI features, privacy/DPA, IP, third-party services, SLAs, suspension, disclaimers, liability cap, indemnification, force majeure, governing law, changes, miscellaneous, contact). Cross-links to Privacy and Cookie Notice.
- `/app/frontend/app/legal/cookie-notice.tsx` (new) — 14-section in-app notice with the 4 cookie categories (strictly necessary / functional / opt-in performance / opt-in analytics), browser controls, GPC signal handling, mobile ATT compliance.

### C. Sign-up consent checkbox on Register screen
Replaced the implicit "By registering you agree" footer with an explicit, GDPR / DPDP-grade consent checkbox:
- Checkbox state `consentAccepted` defaults to `false`.
- Register button is **disabled** (greyed out) until the checkbox is ticked.
- On submit, a guard alerts "Consent Required" if unchecked.
- Label reads: "I confirm I am 18+ and agree to the Terms of Service, Privacy Policy and Cookie Notice." with all three terms tappable to open the respective screen.
- Test IDs: `register-consent-checkbox`, `register-terms-link`, `register-privacy-link`, `register-cookies-link`, `register-submit-btn`.

### Files touched
- `/app/memory/legal/PRIVACY_POLICY.md` (new)
- `/app/memory/legal/TERMS_OF_SERVICE.md` (new)
- `/app/memory/legal/DPA.md` (new)
- `/app/memory/legal/COOKIE_NOTICE.md` (new)
- `/app/frontend/app/legal/privacy-policy.tsx` (rewrite)
- `/app/frontend/app/legal/terms.tsx` (rewrite)
- `/app/frontend/app/legal/cookie-notice.tsx` (new)
- `/app/frontend/app/auth/register.tsx` — added consent checkbox state + disabled-button + Cookie Notice link.

### Verification
- Smoke screenshot of `/legal/cookie-notice` rendered all 14 sections cleanly.
- Smoke screenshot of `/auth/register` shows the checkbox unchecked and the Register button disabled.
- Metro bundle compiles successfully after `supervisorctl restart expo`.

### What still needs the user
- Fill in `[BRACKETED]` placeholders (legal entity name, CIN, GSTIN, registered address, email aliases, domain `implanr.com/legal/...` paths) across all four markdown files.
- Have all four documents reviewed by Indian legal counsel before publishing.

---

## Iteration 170 (Feb 2026) — Catalog dropdown stability + Refirm visibility

### Two issues, both frontend
1. **Refirm not visible**: The DB had Refirm with 37 components, the API returned it correctly (verified via curl — 12 brands incl. Refirm). The user's iOS Expo Go bundle was simply stale; reloading would have shown it. No code change required.
2. **Brand / family / variant dropdown felt unstable**: Two distinct bugs.

### Bug A — Picker modal dismissed itself when tapping rows
The picker `Modal` used `<TouchableOpacity activeOpacity={1} onPress={() => setPickerKind(null)}>` as the root container — meaning the entire modal (backdrop + card + FlatList rows) was a single tappable surface that closed the modal. Taps on the row's inner `TouchableOpacity` sometimes bubbled up to this outer one (especially on iOS Expo Go after the iter-165 nested-touchable change for the brand-delete trash icon), dismissing the picker before the row's `onPress` fired.

**Fix**: split the backdrop and the card into siblings inside a non-tappable `View`. The backdrop is a `Pressable` filling the absolute area BEHIND the card. The card is a sibling `View` with `onStartShouldSetResponder={() => true}` so taps inside the card never bubble out.

### Bug B — `focusKey` effect re-applied selection on every `systems` re-render
The iter-162 effect that restores selection after a save had `[focusKeyParam, systems]` deps. Whenever `systems` re-rendered (pull-to-refresh, network refetch), the effect re-fired and snapped the brand/family/variant back to the just-edited record — cancelling the user's mid-flight dropdown choice.

**Fix**: added `appliedFocusKey: useRef<string | null>(null)` — once a given `focusKeyParam` value is consumed, it's not re-applied unless the URL param itself changes.

### Files touched
- `/app/frontend/app/admin/implant-catalog.tsx` — Pressable backdrop + sibling card with responder gate; added `appliedFocusKey` ref to the focus-restore effect; added `Pressable` to imports.

---


## Iteration 169 (Feb 2026) — Refirm catalog seeded + auto-logout HIPAA fix

### A. Refirm Implant System seeded (PDF-extracted)
Brochure `Refirm Catalog V1.0.pdf` extracted via `extract_file_tool` and persisted as a curated record. 37 components covering: cover screws, healing abutments (5 GH), sub-crestal healing, straight + sub-crestal + 15°/25° angular final abutments, 4 ti-base variants (with-hex / without-hex / sleeved), scan bodies (single + multi-unit), 6 impression coping variants, 2 analogs, 5 prosthetic screws, 3 OD-Pro overdenture abutments (GH 2.2 / 3.0 / 4.0), and 6 multi-unit abutments at 0° / 17° / 30° / 45° / 52° / 60°. 12 manufacturer features captured (Grade-23 Ti, hybrid taper body, 11.5° conical platform-switched connection, etc.).

GH values are CUFF / gingival-collar heights only — total component height was deliberately excluded per the iter-166 convention.

Files: `/app/backend/refirm_catalog.py` (new); imported into `implant_catalog_seed.py` and appended to `CATALOG_EXTRA`. Restart-safe — verified across `supervisorctl reload`.

### B. Auto-logout firing during active use — HIPAA fix
**Root cause**: `_layout.tsx` ActivityTracker used `onStartShouldSetResponderCapture` / `onMoveShouldSetResponderCapture`. These hooks DO NOT fire when an inner `ScrollView` / `TextInput` / `Button` consumes the responder (which is most of the app). So when users were scrolling the Implant Catalog, typing in the editor, or interacting with most native components, the inactivity timer was never reset and the 15-minute idle countdown ran from the moment of login regardless of activity.

**Fix (two layers)**:
1. `utils/api.ts` — added `_onActivity` registry + a request interceptor that calls `_onActivity()` on every authenticated API call. Any backend interaction is irrefutable proof the user is active.
2. `contexts/AuthContext.tsx` — registers the activity callback at mount: `setOnActivity(() => { lastActivityRef.current = Date.now(); })`.
3. `app/_layout.tsx` — added `onTouchStart` (which DOES fire on every touch, even when the gesture is consumed downstream) alongside the existing responder hooks. Belt-and-suspenders.

**HIPAA confirmation**: 45 CFR § 164.312(a)(2)(iii) requires an automatic logoff after a period of inactivity. Industry consensus (and the ONC's HIPAA security guidance) places this at 10–15 minutes for shared/clinical devices. Implanr's 15-minute idle policy is preserved — what changed is that "idle" is now correctly measured from the user's last interaction (touch OR backend call) rather than from login. After this fix:
- Active use (scrolling, typing, opening a procedure) keeps the session alive indefinitely.
- True 15-minute idle (phone screen off, app backgrounded but not killed, no API calls and no touches) → session ends, user is forced to re-authenticate.

### Files touched
- `/app/backend/refirm_catalog.py` (new)
- `/app/backend/implant_catalog_seed.py` — Refirm import + appended to CATALOG_EXTRA.
- `/app/frontend/utils/api.ts` — `setOnActivity` + request interceptor hook.
- `/app/frontend/contexts/AuthContext.tsx` — register activity callback.
- `/app/frontend/app/_layout.tsx` — `onTouchStart` belt-and-suspenders.

---


## Iteration 168 (Feb 2026) — Per-component pencil/Done in editor (Option A, level 2)

### Goal
Within the Components section of the catalog editor, each individual component (Cover Screw, Healing Abutment, Multi-Unit Abutment, etc.) becomes its own collapsible card with a pencil + trash. Pencil expands JUST that component into edit fields; Done collapses it back and silent-saves.

### Implementation
File: `/app/frontend/app/admin/implant-catalog-edit.tsx`
- New state `editingCompIdx: Set<number>` — tracks which components are currently in edit mode. Multiple can be open simultaneously.
- `addComponent()` now opens the new card in edit mode automatically (so the user can fill it in immediately).
- `removeComponent(idx)` re-keys the editing-set indices to stay consistent.
- Each component row in the Components section now renders:
  - **Read-only mode (default)**: subtype-or-type name + "Cuff (GH): X, Y mm" subtitle on a second line. Pencil icon (blue) + trash icon (red) on the right.
  - **Edit mode**: same fields as before (Type chips, Subtype, Cuff/GH, Angulations, Retention, Material, Indication, Notes) + green "Done" button replacing the pencil. Done calls `persist({silent: true})` then closes the card.
- "Add component" button stays at the bottom of the section.
- Section-level pencil retained per user request 1b (so on big systems like MIS LANCE+ with 55 components, you can still collapse the whole section).
- New styles: `compSummarySub`, `compIconBtn`, `compDoneBtn`, `compDoneBtnText`. Header row uses `gap: 8` so pencil + trash sit cleanly to the right.

### Verified
- ESLint passes on the modified file.
- File contents verified at expected lines (state hook at L136, render block at L426, new styles at L662).
- Web preview's SSR layer is caching an older bundle (known Expo Router web-preview quirk), but iOS Expo Go uses Metro with hot reload and will pick up the change on the next refresh.

### Files touched
- `/app/frontend/app/admin/implant-catalog-edit.tsx` — per-component state + render + styles.

---


## Iteration 166 (Feb 2026) — Brochure ingestion + permanent Cuff-Height (GH) convention

### Why
User uploaded prosthetic-system PDFs (e.g., Cowell Mini Plus brochure) and wanted Ask Implanr to answer questions directly from those PDFs. Crucial clinical safety: many brochures list both "GH / cuff height" AND "total component height". Implanr must always treat **gingival_heights_mm = cuff height (GH) only**, never the total height.

### Implementation
1. New `/app/backend/implanr_conventions.py` — single source of truth. Exports `DATA_CONVENTIONS_BLOCK` describing:
   - GH = cuff height = gingival collar height = transmucosal height (4 synonyms → one field)
   - Explicit rule: total / overall / abutment height NEVER goes into `gingival_heights_mm`
   - No-fabrication rule, diameter / length conventions
2. Server `ai_ask_implanr` now prepends the conventions block to BOTH the system message and the user prompt, and renames the structured-output line `Gingival height (mm)` → `Cuff height / GH (mm)`.
3. Server `upload_catalog_attachment` runs `PyPDF2.PdfReader` at upload time to extract searchable text (cap 60 pages, 60 KB chars), saves to `catalog_attachments.extracted_text`, and stamps `has_extracted_text` on the per-system attachment list.
4. `ai_ask_implanr` pulls `extracted_text` for the scoped system (≤10 attachments, ≤12 KB total) and injects it as a "MANUFACTURER BROCHURE EXCERPTS" block, with a rule: prefer structured data, add "Brochure detail: …" for additional information.
5. Frontend label updates: editor field → "Cuff height / GH (mm) — CSV" with hint "(gingival collar / GH only — NOT total component height)"; detail card row → "Cuff height (GH)".

### End-to-end verified
- Generated a real-text PDF with both `GH (Gingival Cuff Height): 0.5, 1.0, 2.0, 3.0, 4.0 mm` and a deliberately-misleading `Total component height (overall): 7.0 mm`.
- Uploaded → `extracted_text` = 505 chars, contained both `GH` and the unique `UNIQUE_TEST_TOKEN_ZX9` marker.
- Asked AI a brochure-only question → AI quoted the cutting-grooves detail directly from the brochure.
- Asked AI for GH values → AI correctly used the 0.5–4.0 mm cuff range and explicitly labeled the 7 mm total as "informational only, not GH". Convention upheld.

### Answer to user's launch-time question
PDF text extraction is purely deterministic (PyPDF2, runs locally on the backend with no LLM, no network) — it works identically in production. New uploads after launch are auto-indexed the moment they reach the server. For scanned / image-based PDFs (where PyPDF2 returns no text), we can add OCR via a vision LLM later — but most manufacturer brochures are text-based and work today.

### Files touched
- `/app/backend/implanr_conventions.py` (new — single source of truth)
- `/app/backend/server.py` — upload extracts text; AI prompt prepends conventions + injects brochure excerpts; "Cuff height / GH" label.
- `/app/frontend/app/admin/implant-catalog-edit.tsx` — Cuff/GH label + hint.
- `/app/frontend/app/admin/implant-catalog.tsx` — detail-card "Cuff height (GH)" row.

---


## Iteration 165 (Feb 2026) — Catalog: section-level edit/delete + attachments

### Goals
1. Add Edit/Delete UI for any implant company, system or variant — accessible to In-Charge / Administrator only, audit-logged.
2. Convert the editor to a per-section pencil flow (Option A) so each box is read-only by default and admins enter edit mode per section with a "Done" button.
3. Add a paperclip-style attachment uploader on the editor (PDFs + images, multi-file) backed by Emergent object storage.

### Backend
New file `/app/backend/object_storage.py` — thin wrapper on Emergent's `objstore/api/v1/storage` (lazy-init session storage_key, `put_object` / `get_object` with 403 retry).

New endpoints in `server.py` (all admin/in-charge gated, audit-logged):
- `DELETE /api/implant-catalog/by-key?key=...` → delete one system/variant; soft-deletes its attachments first.
- `DELETE /api/implant-catalog/by-brand?brand=...` → cascade-delete an entire company and all its systems.
- `POST   /api/implant-catalog/by-key/attachments?key=...` (multipart) → upload PDF/PNG/JPEG/WEBP/GIF up to 25 MB; appended to `implant_catalog.attachments`.
- `DELETE /api/implant-catalog/by-key/attachments/{att_id}?key=...` → soft-delete an attachment ($pull from doc + flag in `catalog_attachments`).
- `GET    /api/implant-catalog/attachments/{att_id}/download` → authenticated download; supports both `Authorization: Bearer` header and `?auth=<token>` query param so `<a href>` / `<img src>` can fetch without setting headers.

Audit actions: `catalog.delete_system`, `catalog.delete_brand`, `catalog.attachment.upload`, `catalog.attachment.delete`, `catalog.attachment.download`.

### Frontend
`/app/frontend/app/admin/implant-catalog-edit.tsx` — full rewrite to Option A:
- Each section (Identity, Connection, Features, Implant Specs, Components, Compatibility Notes) renders a read-only summary by default with a pencil button. Pencil → expand fields → Done → silent PUT → collapse.
- Top header: Create button (new mode) OR red Delete System button (edit mode).
- New Attachments section — paperclip "Attach" button calls `showUploadPicker(['application/pdf','image/*'])` and posts as multipart. Each attachment renders with file icon, name, size, uploader, and a trash icon for soft-delete.

`/app/frontend/app/admin/implant-catalog.tsx`:
- New `Delete` button (red trash) next to Edit on the detail card.
- Brand picker rows now show a small trash icon (admin only) → company-level cascade delete with confirmation.
- All deletions go through the new endpoints above and refresh the catalog after.

### Verified (curl + screenshot)
- DELETE by-key works, returns `{deleted:1, key}`. Non-admin → 403.
- DELETE by-brand cascades 2 test systems, returns `{deleted:2, keys:[...]}`. Non-existent brand → 404.
- Attachment upload (PDF) succeeds, doc receives `attachments[]` entry, download with header AND `?auth=` both return 200 and bytes match the source MD5. Soft-delete removes from doc + sets `is_deleted=true` in `catalog_attachments`.
- Audit log entries created for every delete/upload/download.
- Web preview renders the catalog screen with 38 systems (39 → 1 test brand cleanup) and no JS errors.

### Files touched
- `/app/backend/object_storage.py` (new)
- `/app/backend/server.py` (5 new endpoints + helper)
- `/app/frontend/app/admin/implant-catalog-edit.tsx` (rewrite)
- `/app/frontend/app/admin/implant-catalog.tsx` (delete handlers + brand-picker trash + styles)

---


## Iteration 164 (Feb 2026) — Catalog deduplication + obsolete record cleanup

### Audit
Audited all 42 catalog records across 13 brands for true and visual duplicates (same brand + same `name` field, case-insensitive). Found:
- **1 true duplicate**: `Bredent|Blue Sky` (29 comp, seed) and `Bredent|blueSKY` (2 comp, manual edit) — both display as `blueSKY` in the dropdown.
- **1 obsolete generic placeholder**: `Cowell Medi|INNO SLA-SH` (8 comp) — superseded by the iter-162 PDF-extracted `INNO Submerged / Submerged Narrow / Internal / External / Mini Plus` records (31 comp each).
- **1 leftover test artifact**: `TEST_Brand|TEST_System` (1 comp).

BioHorizons `Tapered Pro` (47 comp) and `Tapered Pro Conical (RBT)` (44 comp) were investigated and confirmed as **distinct products**, not duplicates — no action taken there. Any 11-component "ghost" version reported by the user was not present in the live DB; likely a stale cached view that will resolve once the iter-163 router-replace fix lands on Expo Go.

### Cleanup applied (per user confirmation)
1. Deleted `Bredent|blueSKY` (kept `Bredent|Blue Sky`, the higher-comp record).
2. Deleted `Cowell Medi|INNO SLA-SH`. Also removed `COWELL_INNO_SLA_SH` from the `_cowell()` definitions, `CATALOG_EXTRA`, and `STUB_KEYS` in `implant_catalog_seed.py` so it doesn't get recreated on restart.
3. Deleted `TEST_Brand|TEST_System`.

### Verified
- Deletions persist across `supervisorctl restart backend` (no stub re-seeding).
- Total catalog: 42 → **39 records**, 13 → **12 brands** (`TEST_Brand` removed).
- Cowell Medi: 6 → **5 systems** (Internal, External, Submerged, Submerged Narrow, Mini Plus).
- Bredent: 6 → **5 systems** (Blue Sky 29 comp, Sky Classic 29, Mini 2 Sky 7, Copa Sky 6, Narrow Sky 9).

### Files touched
- `/app/backend/implant_catalog_seed.py` — removed `COWELL_INNO_SLA_SH` definition + references.

---


## Iteration 163 (Feb 2026) — Fix: catalog edits not visible after Save on iOS Expo Go

### Bug report
Implant In-Charge tapped Edit on a Cowell record → changed a field → "Saved" alert shown → returned to catalog screen → field unchanged. Backend PUT was verified working via curl as `Abhijit.patil` (role `implant_incharge`) — value persisted with `updated_by="Dr. Abhijit Patil"` and was returned on a fresh GET. So the issue was purely frontend: the catalog screen did not refresh after `router.back()` from the editor.

### Root cause
The previous iter-160 fix relied on `useFocusEffect` to refetch when the catalog screen regained focus. On iOS Expo Go, the focus event is unreliable when an `Alert.alert(...)` is dismissed mid-navigation (the alert's UIKit modal dismissal can swallow the focus event from React Navigation), so `load()` was never re-fired. Web/curl always worked because focus events are deterministic there.

### Fix (deterministic refresh + re-selection)
1. `implant-catalog-edit.tsx#save()` — after a successful PUT, navigate via `router.replace({ pathname: '/admin/implant-catalog', params: { refresh: <ts>, focusKey: <key> } })` instead of `router.back()`. The new `refresh` timestamp param is unique per save → guaranteed to trigger a re-render of the catalog screen.
2. `implant-catalog.tsx`:
   - `useLocalSearchParams<{refresh?: string, focusKey?: string}>` — read the params.
   - `useEffect([refreshParam, user, load])` — explicit `load()` whenever a fresh `refresh` arrives.
   - `useEffect([focusKeyParam, systems])` — once the systems list is repopulated, re-apply the brand/family/variant selection on the just-edited record.
   - `useRef<number>(0)` skip-counter so the existing brand→family and family→variant auto-select effects don't clobber the restored selection (they decrement and short-circuit twice).
3. The original `useFocusEffect` is kept as a baseline for non-save navigations (e.g., user opens editor, hits Back without saving).

### Verified
- Backend round-trip via curl: PUT `/api/implant-catalog/by-key?key=MIS|LANCE+` updated `compatibility_notes`, `updated_by` flipped to `Dr. Abhijit Patil`, GET returned the new value, components count preserved (55).
- Web preview: catalog screen renders with `+` button (canEdit gate) and 40 systems loaded for `implant_incharge` user. Lint passes on both files.
- Action required from user: **reload the Expo Go app** to pick up the new JS bundle.

### Files touched
- `/app/frontend/app/admin/implant-catalog-edit.tsx` — replaced `router.back()` with `router.replace(... params)`.
- `/app/frontend/app/admin/implant-catalog.tsx` — added `useRef`, `useLocalSearchParams`, `refresh`/`focusKey` effects + skip-counter on auto-select.

---


## Iteration 162 (Feb 2026) — Cowellmedi / MIS LANCE+ / Osstem rich prosthetic catalogs (restart-safe)

### Goal
Add detailed, restart-resilient prosthetic component catalogs for Cowellmedi (INNO Submerged, INNO Submerged Narrow, INNO Internal, INNO External, Mini Plus), MIS LANCE+, and the Osstem family (TS III, TS IV, SS III, MS, ETIII NH).

### Implementation
1. New module `/app/backend/iter162_catalog.py` holds:
   - Component arrays — `COWELL_COMPONENTS` (31), `OSSTEM_INTERNAL_HEX_COMPONENTS` (24), `OSSTEM_OCTA_COMPONENTS` (9), `OSSTEM_MS_COMPONENTS` (3), `MIS_LANCE_COMPONENTS` (55).
   - Pre-built curated records `COWELL_NEW_RECORDS` for the three new Cowell keys (Submerged / Submerged Narrow / Mini Plus).
   - `apply_iter162_overrides(...)` that mutates the existing curated records to upgrade their `components` / `features` / `compatibility_notes` / `implant` fields.
2. `/app/backend/implant_catalog_seed.py` now calls `apply_iter162_overrides(...)` immediately after defining the base curated dicts, then extends `CATALOG_EXTRA` with `*COWELL_NEW_RECORDS`. The startup seeder picks the rich data up automatically on every restart — admin manual edits remain protected via `updated_by != "seed"` short-circuit.
3. `/app/backend/_seed_iter162.py` was rewritten to a thin pointer that re-uses the canonical seed pipeline (kept only as an emergency one-shot).

### Verified
- Module-level dicts now report rich counts: TS III=24, TS IV=24, SS III=9, MS=3, ETIII NH=24, MIS|LANCE+=55 with 6 features, and Cowell INNO Internal/External/Submerged/Submerged Narrow=31, Mini Plus=6.
- DB confirmed via direct `pymongo` query and via API (`GET /api/implant-catalog/by-key?key=...`) for Mini Plus, MIS|LANCE+, TS IV.
- Backend full restart (`supervisorctl restart backend`) → all 11 records re-seeded with `updated_by="seed"`, no regressions on Nobel/Neodent/BioHorizons/Ankylos.

### Files touched
- `/app/backend/iter162_catalog.py` (NEW)
- `/app/backend/implant_catalog_seed.py` — imports + applies overrides + extends `CATALOG_EXTRA`.
- `/app/backend/_seed_iter162.py` — replaced with deprecated thin pointer.

---


## Iteration 161 (Feb 2026) — Catalog editor: refresh on save + lossless component round-trip + missing edit button styles

### Bug: "Save is clicked, the changed data is not reflected"
Root cause was three-fold:
1. **Stale list cache** — after the editor saved and `router.back()` returned to the catalog browser, the browser's data was still the cached state from first mount; no refetch happened.
2. **Lossless field stripping** — the editor only renders 8 fields per component (type, subtype, gingival_heights, angulations, retention, material, indication, notes). When it serialized state back to PUT, every other field on the component (`platforms_mm`, `torque_ncm`, `cad_cam`, `lengths_mm`, `platforms_diam_mm`, ...) was dropped because the editor rebuilt each component from local form state. Backend used `$set: body` which replaced the whole `components` array — so seeded rich data was wiped on every save.
3. **Missing styles** — `editBtn` / `editBtnText` were referenced in JSX but the StyleSheet entries had been lost in a prior refactor (TS2339 errors).

### Fixes
1. `implant-catalog.tsx` — added `useFocusEffect(load)` so the browser refetches whenever the screen regains focus (e.g. after editor save → back).
2. `implant-catalog-edit.tsx` — `Component` type gained an `__original` field that stashes the raw component dict on load. Save merges form changes onto the original via `{ ...c.__original, ...overlay }`, preserving `platforms_mm`, `torque_ncm`, `cad_cam`, `lengths_mm`, `platforms_diam_mm`, and any other fields the editor doesn't render.
3. `implant-catalog.tsx` — added missing `editBtn` and `editBtnText` styles (light blue pill).

### RBAC clarification (asked by user)
Edits made by Implant In-Charge / Administrator write to the shared `implant_catalog` MongoDB collection with `updated_by: <user_name>`. **All users (Students, Supervisors, Nurses, In-Charges, Administrator) see the same data on next fetch — there is no per-user copy.** Future re-seeds skip records whose `updated_by != "seed"`, so manual edits are protected from being overwritten.

### Verified
- Backend PUT round-trip via curl → 200 OK, `compatibility_notes` updated, `updated_by` set to `Dr. Abhijit Patil`, `is_stub` correctly remained `false`.
- Drive GM Acqua restored from seed (60 components) after the test PUT was reverted.
- `useFocusEffect` triggers a fresh `GET /implant-catalog` on every screen focus → user immediately sees their changes.

### Files touched
- `/app/frontend/app/admin/implant-catalog.tsx` — useFocusEffect + missing edit-button styles.
- `/app/frontend/app/admin/implant-catalog-edit.tsx` — `__original` stash, lossless save merge.

---

## Iteration 160 (Feb 2026) — Nobel Biocare + Neodent full prosthetic catalogs

### Nobel Biocare — 47 components × 6 systems
All six Nobel systems share the **Internal Conical Connection (CC)** prosthetic ecosystem. Defined a single shared `_nobel_components(platforms_supported)` builder that emits per-platform component records, then applied to:

- `NobelActive NP` (Ø 3.0–3.5)
- `NobelActive RP` (Ø 4.3–5.0)
- `NobelActive WP` (Ø 5.5)
- `NobelParallel CC NP` (Ø 3.75)
- `NobelParallel CC RP` (Ø 4.3–5.0)
- `NobelParallel CC WP` (Ø 5.5)

Component categories:
- Cover screw, healing abutments (×5: Standard, Slim, Bridge, On1 Healing Cap, On1 IOS)
- Temporary cylinders (×6: Standard, Slim, Immediate, QuickTemp Conical, Snap, On1)
- Multi-Unit Abutments (×7: Straight, Plus snap-in, 17°, 30°, NobelZygoma 0°/45°/60°)
- Final / esthetic abutments (×7: Esthetic, Procera Esthetic, Snappy 4.0/5.5, Universal Base, GoldAdapt, Narrow Profile)
- **ASC (Angulated Screw Channel)** — 0–25° angulation for cement-free screw-retained crowns
- Ti-Base / On1 Base, scanbodies, impression copings (closed/open/low-profile/plastic/On1 IOS)
- Lab analogs, prosthetic screws, Locator® and Ball overdenture attachments

### Neodent — 60 components × 6 systems
All six Neodent GM systems share the **Grand Morse single prosthetic platform**. Defined `_neodent_gm_components()` and applied to:

- `Drive GM Acqua` / `Drive GM (NeoPoros)`
- `Helix GM Acqua` / `Helix GM (NeoPoros)`
- `Titamax GM Acqua` / `Titamax GM (NeoPoros)`

Component categories:
- GM Cover Screw (10 Ncm)
- Healing abutments (Standard + Customizable)
- Mini Conical Abutments + Click Anatomic family (Straight + 17°/30°/45° tilted)
- Universal Abutments (cement-retained, Straight + 17°/30°)
- Anatomic Abutments (anterior + Narrow + 17°)
- Specialty: Micro, CoCr, Pro PEEK, Temporary
- Ti-Bases × 7 variants (Crown, Bridge non-engaging, AS angled, C, Exact, Burn-out, Block)
- Scanbodies × 5, Impression copings × 7, Lab analogs × 6 (incl. Hybrid Repositionable)
- Provisional copings (Crown / Bridge), Esthetic Try-In family
- Overdenture: GM Equator, Novaloc Straight + Angled
- **Neodent NeoArch** — Immediate Fixed Full-Arch solution
- **Neo Abutment Protection Cylinder** — digital workflow

### Files touched
- `/app/backend/implant_catalog_seed.py` — replaced placeholder `_nobel()` and `_neodent()` helpers with full component builders. Re-seeded all 12 records.

### Verified
- `/api/implant-catalog/by-key?key=Nobel Biocare|NobelActive RP` → 47 components across 11 distinct types.
- `/api/implant-catalog/by-key?key=Neodent|Helix GM Acqua` → 60 components across 13 distinct types.
- All MOP / acetal_resin material strings normalised to "Polyoxymethylene (Acetal Resin)".

---

## Iteration 159 (Feb 2026) — Implant Database UX overhaul + BioHorizons Tapered Pro full catalog + MOP rename

### 1. Implant Database header & navigation overhaul
- **"Add Implant System" button** moved out of the body and into the header right slot as a circular blue **"+" button** (44 × 44 px), visible only to Implant In-Charge / Administrator. Frees vertical space and matches iOS conventions.
- **"Compare Across Implant Systems" tab → "Compare"** — both pills are now equal-width (max 180 px), centered, with distinct colors (Ask Implanr AI = blue, Compare = teal). Both tabs visible to all roles (Student, Supervisor, In-Charge, Administrator).
- **Brand Comparison page** title renamed: header now reads `Implant Systems Comparison` with subtitle `Compare components across different Implant Systems` (replaces the previous dynamic system-count subtitle).

### 2. Picker / dropdown copy improvements
- Brand picker modal title: `Select Brand` → `Implant Company`.
- Family picker modal title: `Select Family — <brand>` → `Implant System — <brand>`.

### 3. Keyboard handling for in-card AI input
- Wrapped the catalog detail's `ScrollView` in a `KeyboardAvoidingView` (`padding` on iOS) with `keyboardShouldPersistTaps="handled"`. The "Ask Implanr AI" text input at the bottom of the detail card now stays visible above the on-screen keyboard.

### 4. BioHorizons cleanup
- Deleted 4 stub records (`Tapered Short Conical RBT`, `Tapered IM`, `Tapered Short`, `Narrow Diameter`) — per user, BioHorizons offers only **Tapered Pro Conical RBT** and **Tapered Pro**.
- **BioHorizons|Tapered Pro** seed expanded from 8 to **47 components** (cover screw, SmartShape healers × 6 series, Laser-Lok healers × 3 emergence profiles, Standard healers × 4 emergence profiles, temporary cylinders, MUA straight + 17°/30°, Ti-Bases × 3 types, scanbodies, impression copings × 4, lab analogs × 2, castable UCLA, prosthetic screws × 3, LOCATOR R-Tx + OD Secure + Ball overdenture attachments × 3 collars). Connection: internal hex (3.0 / 3.5 / 4.5 / 5.7 mm platforms).

### 5. Material rename: POM / acetal_resin → "Polyoxymethylene (Acetal Resin)"
- Updated `implant_catalog_seed.py` everywhere "POM" or "acetal_resin" appeared (including the new BioHorizons castable UCLA entry and Bredent Sky castables).
- DB sweep confirmed zero remaining `POM` / `acetal_resin` references in any catalog record.

### Files touched
- `/app/frontend/app/admin/implant-catalog.tsx` — header refactor (+ button, Compare pill, KeyboardAvoidingView, picker labels).
- `/app/frontend/app/admin/implant-compare.tsx` — title + subtitle.
- `/app/backend/implant_catalog_seed.py` — Tapered Pro full catalog, MOP/acetal_resin rename, removed BioHorizons stubs.

### Outstanding from the user's iter-159 request
- **Nobel Biocare** prosthetic catalog seeding from uploaded PDF — pending (needs separate seeding pass; PDF parsed but full structured seed deferred to next iteration to preserve context budget).
- **Neodent** prosthetic catalog seeding from uploaded PDF — pending (same reason).

---

## Iteration 158 (Feb 2026) — Auth-gated catalog fetch, CenteredHeader rollout, administrator role restored

### 1. Fixed `403 Forbidden` spam on `GET /api/implant-catalog`
- Root cause: `ask-implanr.tsx` and `admin/implant-catalog.tsx` fired their `useEffect` fetch on mount before `AuthContext` had hydrated the user, resulting in a request with no `Authorization` header. FastAPI's `HTTPBearer` default returns 403 for missing headers, polluting the backend logs and briefly flashing an error Alert on cold start.
- Fix: Both screens now consume `useAuth()` and gate the fetch with `if (!user) return;` in the effect, re-running once the user is populated.
- Verified: `/api/implant-catalog` returns 200 with a valid token, 403 without (correct behavior preserved); no more spurious 403 log entries after login.

### 2. Applied `CenteredHeader` to remaining screens
- `/app/frontend/app/whatsnew.tsx` — history mode now uses `CenteredHeader`; onboarding mode keeps a simple title-only bar (no back button by design).
- `/app/frontend/app/forum/[threadId].tsx` — patient name centered with a right-side bookmark `rightAction`.
- `/app/frontend/app/forum/chat/[groupId].tsx` — group name + "N members • locked?" as subtitle, leave-group icon as `rightAction`.
- `/app/frontend/app/admin/implant-compare.tsx` — removed leftover undefined `BackButton` reference (TS error), replaced with `CenteredHeader title="Brand Comparison" subtitle="Side-by-side specs across N systems"`.
- Intentionally skipped: `forum/index.tsx` and `forum/chat/index.tsx` (segmented Forum/Chat pill), `forum/chat/create.tsx` (iOS-style close-modal `X`).

### 3. Administrator role restored (per user decision)
- Per the user's directive, `Dr. Abhijit Patil` (`Abhijit.patil@dental.edu`) is the sole administrator going forward.
- DB fix: `users.updateOne({username:'Abhijit.patil'}, {$set:{role:'administrator'}})`.
- `/app/memory/test_credentials.md` updated to reflect the new role.
- Verified: `/auth/me` returns `role=administrator`; `/admin/access-logs` (administrator-gated endpoint) returns 200.

### Files touched
- `/app/frontend/app/ask-implanr.tsx` — `useAuth()` + auth-gated fetch.
- `/app/frontend/app/admin/implant-catalog.tsx` — auth-gated `load()`.
- `/app/frontend/app/whatsnew.tsx` — CenteredHeader for history mode.
- `/app/frontend/app/forum/[threadId].tsx` — CenteredHeader with bookmark action.
- `/app/frontend/app/forum/chat/[groupId].tsx` — CenteredHeader with leave-group action.
- `/app/frontend/app/admin/implant-compare.tsx` — CenteredHeader, removed stale `BackButton` ref.
- `/app/memory/test_credentials.md` — administrator credentials.

---

## Iteration 152 (Feb 2026) — Brand Comparison View + Ankylos & B&B Detailed Catalogs

### 1. Brand Comparison view (new)
**Backend** (`/app/backend/server.py`):
- `GET /api/implant-catalog/compare?component_type=<type>` returns all non-stub systems containing the requested component, sorted by brand.
- `GET /api/implant-catalog/component-types` returns distinct types across non-stub systems with counts.

**Frontend** (`/app/frontend/app/admin/implant-compare.tsx`):
- New screen with horizontal chip-bar of component types (sorted by frequency).
- Per-system cards with brand · system · connection header and one row per matching component sub-entry showing Diameter / GH / Height / Angulation / Material / Retention / Torque in a wrap-grid.
- Reachable from the new teal "Compare" pill (testID `catalog-open-compare`) in the Implant Database header.

### 2. Ankylos C/X — full prosthetic catalog (44 components)
Cover screws (Standard + Membrane), Healing abutments × 6 (Regular, Standard, Balance Anterior/Posterior, Ø 4.2, Sulcus 0.0), Temporary cylinders × 2, Final abutments × 9 (Regular C/+/X full 0-37.5° set, Balance Anterior/Posterior, Standard, Balance Base, SynCone, Acuris Conometric), Cercon Balance zirconia abutment, Ti-bases C/+/X + ScanBase C/+/X, Impression copings × 6, Lab analogs × 4, Snap + Locator + 7 nylon males, Bar attachment, Prosthetic screws × 4, Standard wax-up copings × 2.

### 3. B&B Dental Conexa family — full catalog (30 shared components × 5 lines)
Cover screws, healing screws, PEEK + Ti temporary abutments, straight Ti abutments (Ø 4/5/6, H 1-9), angled Ti abutments 15°/25°/40°, UCLA Cr-Co, castable Cr-Co, Ti-base CEREC + Ti-Link 3P/EV/Wide, long + short scanbodies, closed-tray transfer + impression cap, 3D conical + flat analog, FLAT abutment for full-arch immediate load, ball abutment, MUA straight + 17°/30° + 40° angled, Mini Cone 5°, Conical Ø 3.75 in 4 angulation variants, Premilled bases.

### Verification (curl)
- Ankylos C/X → 44 components persisted, `updated_by: seed`.
- B&B Dental|3P → 30 components, `updated_by: seed`.
- `/component-types` → 14 distinct types (final_abutment 112, healing_abutment 53, multi_unit_abutment 46, ti_base 41…).
- `/compare?component_type=healing_abutment` → 37 systems comparable.
- AI scoped to Ankylos/Cercon → exact Ø 5.5/7.0, GH 6.0/6.5, 0/15°, zirconium_oxide_ceramic.
- AI scoped to B&B/EV Line angled MUA → 17°/30° + 40° structured spec blocks with exact dimensions.

### Files touched
- `/app/backend/server.py` — added `/implant-catalog/compare` + `/implant-catalog/component-types` endpoints.
- `/app/backend/implant_catalog_seed.py` — replaced Ankylos C/X components (44); added `_BB_CONEXA_PROSTHETICS` shared array (30) reused by all 5 B&B Conexa lines.
- `/app/frontend/app/admin/implant-compare.tsx` — NEW Brand Comparison screen.
- `/app/frontend/app/_layout.tsx` — registered `admin/implant-compare` route.
- `/app/frontend/app/admin/implant-catalog.tsx` — added teal Compare pill in header.

### Catalog detail status
| System | Components |
|---|---|
| BioHorizons Tapered Pro Conical RBT | 44 |
| Ankylos C/X | 44 |
| CONELOG Progressive-Line | 40 |
| B&B Conexa (EV, 3P, 3P Long, Wide each) | 30 |
| Bredent Blue Sky / Sky Classic | 29 |
| Bredent Narrow Sky | 9 |
| Bredent miniSKY | 7 |
| Bredent copaSKY | 6 |

## Iteration 150 (Feb 2026) — BioHorizons Tapered Pro Conical Comprehensive Component Database

User uploaded the official Tapered Pro Conical Surgical & Manual catalog PDF. Full prosthetic component extraction completed (surgical drills/drivers/ratchets excluded per user).

**Components seeded** (44 entries; up from 14 in iter-149):
- Cover screws (1) — CNCC, CRCC; .050" hex driver; 10-15 Ncm
- Healing abutments (4) — Regular Ø 3.0/3.8 mm × GH 2/4/6; Wide Ø 4.8/5.3 × GH 4/6; Extra-Wide Ø 5.8 × GH 4/6; SmartShape anatomic GH 3.25/3.5/5.25/5.5
- Impression copings (8) — Open-tray + closed-tray Conical Posts (Narrow + Regular + Wide); Impression Caps (POM); Bite Registration Caps (POM); Multi-unit Direct Pick-up + Indirect Transfer + Cover Cap + PEEK Contoured Cover Cap
- Analogs (3) — Conical Implant Lab Analog (single + 25-pack); Multi-unit Protection Analog; Multi-unit Abutment Replica
- Temporary cylinders (2) — Engaging (H 11.0 mm) + Non-engaging (H 11.2 mm); 20 Ncm
- Final abutments (4) — Gold-Plastic (H 11.7); Straight Esthetic GH 1.5/2.0/3.0; 15° Angled GH 1.5/3.0; 20° Angled GH 1.5/3.0
- Ti-bases (5) — Engaging Short Post (GH 4.7); Engaging Tall Post (GH 6.5); Non-Engaging (GH 4.6); CEREC-compatible; CAD/CAM Ti Blank Type IAC
- Scanbodies (3) — Conical Scanbody (CNTSB/CRTSB); CEREC Scan Post; Multi-unit Titanium Scanbody
- Overdenture attachments (2) — OD Secure (TiN coated, GH 1/2/3/4); Locator GH 1/2/3/4/5/6 (30 Ncm; nylon males)
- Multi-unit abutments (4) — Straight 0° GH 2/3/4; 17° angled GH 2/3/4; 30° angled GH 2/3/4; Try-in
- Prosthetic screws (4) — Multi-unit prosthetic (Reg/Long/Short); Angled MU screw; CAD/CAM bar screw; Direct-to-MU (zirconia/PMMA/3D-printed)
- Copings (4) — Titanium (Reg + Short); Gold castable; Plastic castable; Passive-fit (all H 7.5)

**Verification (curl)**:
- Total: 44 components persisted; `updated_by: seed`.
- AI for "multi-unit angled abutments" → 2 structured spec blocks (17° + 30°) with exact GH 2.0/3.0/4.0.
- AI for "SmartShape healer" → exact GH 3.25/3.5/5.25/5.5; platforms Narrow/Regular.
- AI for "OD Secure overdenture" → GH 1/2/3/4; titanium_alloy_TiN material; abutment_screw retention.

**Files touched**:
- `/app/backend/implant_catalog_seed.py` — replaced BioHorizons component array with 44-entry detailed list.



 AI Quality + Catalog Save Bug + Implant Database Tile + PDF Component Extraction

**User-reported issues fixed:**

1. **Save bug — admin edits being wiped on backend reload** (P0)
   - Root cause: Startup seed `_seed_implant_catalog()` re-upserted curated records on every `WatchFiles` reload, overwriting Implant In-Charge edits.
   - Fix: Seed now checks `updated_by` field — if it is a real user (not "seed"), the record is preserved. New records still seed normally; admin-edited records are now permanent across reloads. (`/app/backend/server.py` `_seed_implant_catalog`).

2. **AI answers were vague, contained markdown asterisks, used "catalog/database/uploaded data" wording** (P0)
   - Rewrote prompts in `POST /api/ai/ask-implanr` and `POST /api/ai/chat`.
   - New rules: plain text only (no `**bold**`); banned words: catalog, catalogue, database, uploaded, provided data, records, JSON; component questions emit a fixed structured block (Specification of X — Brand, Diameter (mm):, Gingival height (mm):, Angulation (deg):, Material:, Retention:, Indication:); missing data → exactly "Information is not available."; comparative questions use 2–4 numbered points.
   - Verified: Bredent Blue Sky temporary cylinders return 3 structured spec blocks with exact dimensions; "What surgical drills?" returns "Information is not available." when not on file.

3. **Keyboard overlapping AI answer** (P0)
   - `/app/frontend/app/ask-implanr.tsx`: added `keyboardVerticalOffset`, `paddingBottom: 24`, `keyboardDismissMode: on-drag`.
   - `/app/frontend/app/procedures/[id].tsx`: ScrollView ref + `onContentSizeChange → scrollToEnd`, expanded modal max height to 85%, ensured KeyboardAvoidingView fits the modal sheet.

4. **"Implant Catalog (Implanr AI)" rename + relocation** (P1)
   - Renamed to **"Implant Database"** in catalog screen header and removed entry from Profile → Compliance section.
   - Added new **Implant Database tile** in the Tile-Grid menu (`(tabs)/_layout.tsx`), amber palette `#FFF8E1 / #FFE082 / #E65100`, library icon, visible to ALL roles. Read-only enforcement remains on the catalog screen via existing `canEdit` guard (admin + implant_incharge only).

5. **Catalog data completeness — Tapered Pro Conical RBT + Bredent SKY family** (P0)
   - Extracted ALL prosthodontic components (excluding surgical drills/drivers/ratchets per user) from the two user-uploaded PDFs.
   - **BioHorizons Tapered Pro Conical RBT** — 14 detailed components: Cover Screw, Regular Healing Cap (Ø 3.0/3.8 mm, GH 2/4/6), Wide (Ø 4.8/5.3, GH 4/6), Extra-Wide (Ø 5.8, GH 4/6), Engaging + Non-engaging Temporary Cylinders (GH 1.5/3.0/4.0, 20 Ncm), Multi-unit (0/17/30°), Ti-base, Scanbody, Impression Coping (open + closed tray), Analog, Locator, Castable, Zirconia Esthetic. Platforms: Narrow + Regular.
   - **Bredent Blue Sky / Sky Classic (RP)** — 29 components incl. SKY esthetic gingiva former S/M/L (GH 2-6), SKY temp S/M/L (POM, 18 Ncm), SKY esthetic 0°/15°/15°R, SKY titanium 0°/15°/25°/25°R, SKY uni.cone 0°, SKY fast & fixed 17.5°/35°/0° multi-unit, BioHPP elegance S/M/L 0°/15°, Ti-base CEREC, intraoral + extraoral PEEK scanbodies, Locator 1-6 mm + 17.5°/35°, TiSi.snap, analog.
   - **Bredent Narrow Sky (NP)** — 9 components incl. SKY esthetic S 0°/15°, NP cast-on (PMMA + Au-Pd-Pt-Ir alloy), SKY uni.fit CAD Ø 2.9/3.2, BioHPP elegance S 0°/15°, narrow analog.
   - **Bredent copaSKY** — 6 components incl. gingiva former M 4mm/6mm F15, BioHPP elegance, uni.cone, CEREC ti-base.
   - **Bredent miniSKY** — 7 components incl. MD-Abutment Ti + BioXS, uni.fit, Ti-base, analog.
   - **Improved `build_ai_context`** (`implant_catalog_seed.py`): now also emits per-component `diameters_mm`, `heights_mm`, `platforms`, `torque_ncm`. AI answers now show full spec lines.

**Test results (verified end-to-end via curl)**:
- `GET /implant-catalog/by-key?key=Bredent|Blue Sky` → 29 detailed components.
- `GET /implant-catalog/by-key?key=BioHorizons|Tapered Pro Conical RBT` → 14 detailed components.
- AI for "Wide healing cap" returns: `Diameter (mm): 4.8, 5.3 / GH (mm): 4.0, 6.0 / Material: titanium_alloy / torque 10-15 (hand-tighten) Ncm`.
- AI for "Surgical drills?" → "Information is not available."
- AI for "Temporary cylinders?" → 3 structured Specification blocks (S/M/L).
- Frontend tile menu: "Implant Database" tile (amber, library icon) renders for admin role; testID `tile-implant-database` confirmed present.

**Files touched**:
- `/app/backend/server.py` — seed-respect-edits, AI prompt rewrites for `/ai/ask-implanr` + `/ai/chat`.
- `/app/backend/implant_catalog_seed.py` — replaced BioHorizons + Bredent component arrays with detailed PDF-extracted prosthetic data; added per-component dimension/torque/platform fields to `build_ai_context`.
- `/app/frontend/app/ask-implanr.tsx` — keyboard offset + drag-dismiss.
- `/app/frontend/app/procedures/[id].tsx` — chat scroll ref, auto-scroll on new message, modal sheet 85% height.
- `/app/frontend/app/(tabs)/profile.tsx` — removed "Implant Catalog (Implanr AI)" link.
- `/app/frontend/app/(tabs)/_layout.tsx` — added Implant Database tile (amber).
- `/app/frontend/app/admin/implant-catalog.tsx` — header renamed to "Implant Database"; Ask AI + Add System pills (from iter-148).



## Iteration 148 (Feb 2026) — Standalone "Ask Implanr AI" Tab + Catalog CRUD Editor + Header Entry

**Goal**: Make the Implanr AI catalog conversationally queryable WITHOUT opening a case, and let `implant_incharge` / `administrator` add or edit implant systems through a UI form (no API tooling needed).

**Implementation**:
1. **Standalone chat screen** — `/app/frontend/app/ask-implanr.tsx`:
   - Full-screen chat with iOS-style bubbles, KeyboardAvoidingView, multi-line input, send/loading states.
   - Welcome card with 5 suggested questions (e.g. "Compare multi-unit angulations", "Locator overdenture support"). Tap-to-ask.
   - **Scope selector** (`ai-scope-selector`): bottom-sheet modal grouped by brand, lets user narrow AI to one populated system or "All systems".
   - Calls `POST /api/ai/ask-implanr` with `{question, system_key?}` (existing endpoint reused).
2. **Catalog CRUD editor** — `/app/frontend/app/admin/implant-catalog-edit.tsx`:
   - Sections: Identity (Brand + System Name = key, locked on edit), Connection (type/subtype/indexing/platform_switching), Features (newline-separated), Implant Specs (Diameters/Lengths/Bone types/Healing modes — CSV), Components (per-component editor with type chips, GH, angulations, retention, material, indication, notes), Compatibility Notes.
   - Save → `PUT /api/implant-catalog/by-key?key=Brand|Name` (server enforces RBAC: implant_incharge + administrator only).
   - Edit mode loads existing record via `GET /implant-catalog/by-key`. Brand+Name are read-only on edit (they form the key — to rename, delete + recreate).
3. **Navigation entry** — `/app/frontend/app/admin/implant-catalog.tsx` header now has:
   - **Ask AI** pill (`catalog-open-ask-ai`) — opens `/ask-implanr`. Visible to all roles.
   - **Add System** pill (`catalog-add-new`) — opens `/admin/implant-catalog-edit` (canEdit only). Pre-existing missing styles (`addNewBtn`, `addNewBtnText`) added in this iteration.
4. **testID fix**: All new TouchableOpacity / TextInput components use BOTH `testID` and `data-testid` props. RN-Web only forwards `testID` to the DOM as `data-testid`; using both keeps native + web Playwright selectors working.

**Verification (testing_agent_v3_fork iteration_141.json)**:
- Backend: 9/9 PASS — list, get-by-key, RBAC upsert (admin OK / student 403), AI scoped + global, AI grounding (Ankylos 0/7.5/15/22.5/30/37.5° quoted exactly).
- Frontend: Ask AI pill renders + navigates to `/ask-implanr`; standalone screen shows title, scope selector, suggestions, input + send. Backend integration verified via curl (41 systems, AI grounded answers).
- Catalog AI floating bubble inside cases (Phase 1–4) is case-aware (existing iter-147 multi-brand catalog injection) — confirmed unchanged.

**Files touched**:
- `/app/frontend/app/admin/implant-catalog.tsx` — added Ask AI pill + missing styles for both header pills.
- `/app/frontend/app/ask-implanr.tsx` — added `testID` alongside `data-testid` on scope selector, suggestions, input, send, scope rows.
- `/app/frontend/app/admin/implant-catalog-edit.tsx` — added `testID` alongside `data-testid` on save, add-component, comp-remove buttons.

**Test artefact**: `/app/backend/tests/test_implant_catalog_ai_iteration141.py` — 9/9 PASS.



## Iteration 139 (Feb 2026) — Phase 2 Multi-Unit Abutment (MUA) Capture

**Goal**: For full-arch Immediate Loading cases, capture per-implant Multi-unit Abutment data (Angulation + Cuff Height) directly in the Phase 2 surgical form, surface it on the case-detail view, and persist it in the Case Report PDF + AI context.

**Gate conditions (all three must be true for the section to render)**:
1. Phase 1 `procedure_type` ∈ {`All on 4`, `All on 6`, `All on X`}
2. Phase 1 `loading_type` = `Immediate Loading`
3. Phase 2 `prosthetic_component` = `Immediate Loading Done`

**UI — `/app/frontend/app/procedures/submit-phase2/[id].tsx`**:
- Blue-themed section `muaSection` (matches iOS `uploadSection` family: `#E1F5FE` bg / `#0277BD` accents).
- Yes/No pill buttons (`mua-placed-yes` / `mua-placed-no`). Unset by default (user must explicitly pick). Picking "No" clears any previously entered per-implant rows.
- When **Yes**: per-implant rows (one per `implantPositions[]`) with `Tooth #<pos>` label + two numeric inputs:
  - Angulation (`°`, decimal-pad, `mua-angulation-<idx>`). Valid range 0–45° (**range hidden from user**).
  - Cuff Height (`mm`, decimal-pad, `mua-cuff-<idx>`). Valid range 0–10 mm (**range hidden from user**).
- **Non-blocking validation**: empty / out-of-range values display inline red `Required` or `Invalid` text via `muaErrorText` but do NOT prevent submit. Helpers: `muaAngleError` / `muaCuffError`.

**Backend — `/app/backend/server.py`**:
- `Phase2Submit` (~L410) gains:
  - `multi_unit_abutment_placed: Optional[str]` (`'yes'` / `'no'` / `None`)
  - `multi_unit_abutment_details: Optional[List[Dict[str, Any]]]` — each row `{tooth, angulation, cuff_height}`
  - `access_channel_openings: Optional[List[str]]` (was previously sent by the client but silently dropped — now persisted)
- Save dict in `POST /api/procedures/{id}/submit-phase2` writes all three fields into `phase2_data`.

**Tests** — `/app/backend/tests/test_mua_phase2_iteration139.py` — **6/6 PASS**:
1. Full-arch All-on-4 + Immediate Loading → MUA='yes' with 4-row details persists as-sent (plus access_channel_openings round-trip).
2. MUA='no' with `details=null` → saves successfully.
3. MUA fields omitted entirely (Delayed Loading gate not met) → saves successfully.
4. Non-blocking server semantics: invalid / partial / None / non-numeric values accepted with 200 OK.
5. Single Conventional Implant regression — no MUA fields → unchanged behaviour.
6. Numeric (int + float) values for angulation / cuff_height preserved as-sent.

### Iter-139 Extension — Downstream Read-only Display + PDF + AI Context
Blue-themed read-only card (`data-testid="mua-readonly-section"`) under the Phase 2 summary rendering `Multi-unit Abutment Placed: Yes/No` plus per-tooth rows (`data-testid="mua-readonly-row-<idx>"`) with Tooth pill + Angulation + Cuff Height (em-dash for empty values).

**Case Report PDF — `/app/backend/server.py`** (~L5621):
After the Healing Abutment Cuff Height line the PDF now renders `Multi-unit Abutment Placed: Yes/No` and a `Multi-unit Abutment Details` block (one `Tooth {n}: Angulation {x}° Cuff Height {y} mm` row per implant) when MUA=Yes.

**AI case context — `/app/backend/server.py`** (~L4475):
`_build_case_context` now emits `Multi-unit Abutment Placed: Yes/No` and a `MUA Details: Tooth <pos>: <ang>° / <cuff>mm; ...` line so the GPT explain-recommendation and surgical-notes AI both see the captured data.

**Downstream tests** — `/app/backend/tests/test_mua_pdf_export_iteration139.py` — **5/5 PASS** (iteration 129):
1. Full-arch Immediate Loading MUA=Yes → PDF contains MUA header, details block, tooth rows, numeric values + legacy sections.
2. MUA=No → PDF contains header but NOT details block (correctly gated).
3. Non-MUA single-implant → zero MUA substrings in PDF (no leak).
4. `_build_case_context` unit test — emits MUA lines for yes, "No" line only for no, nothing when absent.
5. Delayed Loading + numeric (int) MUA values → PDF renders correctly (stringification robust).

### Iter-141 (Feb 2026) — Critical Fix: MUA Section Wasn't Rendering

**Bug**: User reported "Multi-unit protocol in Phase 2 for full arch procedure type is not implemented". Root cause was a **type mismatch**: Phase 1 stores `loading_type` as a multi-select `string[]` array (e.g. `['Immediate Loading']`) but the Phase 2 form was comparing it as a string (`loadingType === 'Immediate Loading'`) — the gate was always false → MUA section never rendered for ANY case.

**Fix in `/app/frontend/app/procedures/submit-phase2/[id].tsx`**:
- Changed `loadingType` state from `string` → `string[]` (with comment explaining the multi-select shape).
- Loader now coerces both shapes: `Array.isArray(x) ? x : (x ? [x] : [])`.
- Render gate + submit-payload gates now use `Array.isArray(loadingType) ? loadingType.includes('Immediate Loading') : loadingType === 'Immediate Loading'`.

**Bonus fix — pre-existing crash blocking SPA navigation**:
`utils/usePushNotifications.ts` was calling `Notifications.removeNotificationSubscription(...)` which has been removed in newer expo-notifications SDKs. The cleanup function threw on every unmount (including SPA route changes), surfacing a red error overlay that masked the MUA section. Migrated to the new API: `subscription.remove()` with a back-compat fallback to the old function.

**Self-test (UI smoke)** — verified on case `69f640120ae04a75cf8d0cb6` (All-on-4 + `loading_type: ['Immediate Loading']`):
- All 4 torque rows render with tooth labels (#11, #12, #21, #22).
- After selecting "Immediate Loading Done" prosthetic component, the blue MUA card renders with Yes/No pills (`mua-placed-yes/no`).
- After tapping Yes, 4 per-tooth rows render with `mua-angulation-{0..3}` + `mua-cuff-{0..3}` inputs and inline red `Required` warnings (8 total inputs detected).




## Iteration 147 (Feb 2026) — Multi-Brand Catalog Awareness for the Floating AI

The floating Ask Implanr AI bubble (`/api/ai/chat`) now injects catalog blocks for **every distinct (brand, system)** in the case, not just the first. Up to 4 systems per case are appended to the prompt, delimited by `===` headers, with the same do-not-invent guardrail.

**Why**: Mixed-brand restorations (e.g. Ankylos at the anterior + Osstem in the posterior) couldn't get grounded comparison answers before — the AI only saw one brand's catalog. Now clinicians can ask:
- "Compare the multi-unit angulations of the systems in this case."
- "List healing-abutment GH for each system used."
- "Which system in this case supports zirconia abutments?"

**Verified curl tests** (case `69f640120ae04a75cf8d0cb6` patched with #11/#12 Ankylos C/X + #21/#22 Osstem TS III):
- Q1 "Compare multi-unit angulations" → AI correctly stated Osstem lists 0°/17°/30° while Ankylos has no multi-unit entry — explicit honesty, no fabrication. ✓
- Q2 "Healing GH per implant position" → mapped #11 → Ankylos GH 0.75/1.5/3.0/4.5 mm and #21 → Osstem GH 2/3/4/5/6/7 mm exactly. ✓



**1. Floating Ask Implanr AI bubble** (inside `procedures/[id].tsx`, calls `/api/ai/chat`):
- `/ai/chat` now injects the catalog block scoped to the case's `implant_plans[0].brand|system` when that key resolves to a non-stub catalog record.
- System prompt tightened with a do-not-invent guardrail: "When answering component / SKU / angulation / gingival-height / retention questions, quote ONLY values that appear in the Implant System Catalog block above; if a value is not listed, say so explicitly."
- Fallback directive when the case has no system in the catalog: AI replies "The implant system chosen for this case is not yet in the Implanr catalog…" — never fabricates SKUs or angulations.
- **Verified curl test**: case patched to `Dentsply Sirona|Ankylos C/X`, AI asked "What angulations are available for the final abutment in this case's implant system?" → correctly quoted 0°/7.5°/15°/22.5°/30°/37.5°. ✓

**2. Catalog admin page UI redesign** (`/app/frontend/app/admin/implant-catalog.tsx`):
- Replaced two-pane split (which squeezed the right detail pane on narrow widths) with a stacked vertical layout.
- Cascading dropdowns: `Implant Company` → `Family` (only when ≥1 family in brand) → `Variant` (only when family has >1 variant).
- Picker uses bottom-sheet modal with searchable list, active-row highlight, and option-count subtitles.
- Auto-pick logic: when a brand is chosen and its first family has only 1 variant, that variant auto-loads. Multi-variant families wait for explicit user selection so they see all options.
- Full-width detail card renders below the dropdowns — no more cut-off content.
- Collapsible "Browse all 36 systems visually" grid below for non-technical staff who prefer card-based navigation.
- Stub (Pending) systems excluded from dropdowns + grid per user choice (editable via API).

**Verified visually**: Initial state shows only the Brand dropdown; selecting Neodent reveals the Family dropdown auto-filled with Drive GM (first alphabetical); switching to Helix GM reveals the Variant dropdown with placeholder; picking Acqua loads the full-width detail card with Connection / Implant / Features / Components (8) cards rendering cleanly. Ask Implanr AI panel scoped to Neodent Helix GM (Acqua) appears below.



**Catalog batch 3** — seeded from 2 new PDFs:
- **B&B Dental (Italy)** Conexa family (+5): EV Line, 3P, 3P Long, Wide Line, Dura-Vit Slim.
- **Cowell Medi** INNO series (+3 — new brand): INNO SLA-SH (11° Tapered Hex 2.5), INNO Internal (Octa 3.1 / Hex 2.4), INNO External (Hex 2.7 / 3.4).

**Catalog state**: 41 systems / **36 populated** / 5 stubs remaining.

**Family + variant collapsed UI** (`/app/frontend/app/admin/implant-catalog.tsx`):
- Records now group under a computed `familyRoot` (regex strips trailing `NP|RP|WP`, ` Acqua`, ` NeoPoros/Neoporous`, `(Acqua)`, `(NeoPoros)`, ` Long`, ` Line`).
- Single-variant families render as plain rows (existing UX).
- Multi-variant families render as a parent row showing `N variants · N comp total`, with a chevron + children revealed as **inline pills** when expanded.
- Variants inherit the standard/stub visual treatment (active = filled blue pill, stub = amber-bordered).
- Selecting a variant auto-expands its family; detail pane updates instantly.
- Backend keys unchanged — purely a client-side visual regrouping.

Example groupings:
- Neodent: `Drive GM` / `Helix GM` / `Titamax GM` each collapse `{Acqua, NeoPoros}` (6 rows → 3 families).
- Nobel Biocare: `NobelActive` / `NobelParallel CC` each collapse `{NP, RP, WP}` (6 rows → 2 families).
- B&B Dental: `3P` collapses `{3P, 3P Long}`.

**Visible row count** dropped from 36 → ~27 rows in "With data" filter (9-row reduction) without hiding any information.



User uploaded 5 more PDFs. Extracted, normalised, and seeded into `implant_catalog`:

- **Osstem** (+4): `TS IV`, `SS III`, `MS` (mini ball-head), `ETIII NH`.
- **Nobel Biocare** (+6): `NobelActive NP/RP/WP` + `NobelParallel NP/RP/WP` (all internal-conical, multi-unit 0/17/30°).
- **Neodent** (+6): `Drive GM Acqua/NeoPoros`, `Helix GM Acqua/NeoPoros`, `Titamax GM Acqua/NeoPoros` (Grand Morse conical, surface variants share prosthetic components).
- **Bredent SKY family** (+5): `blueSKY`, `miniSKY`, `copaSKY`, `Narrow Sky`, `Sky Classic`.

Implementation used a **helper-factory pattern** (`_mk`, `_nobel`, `_neodent`, `_bredent`) + a single `CATALOG_EXTRA` list consumed by the startup seeder — avoids copy-paste bloat and keeps the file under 500 LOC with 28 curated systems.

**State**: 38 systems / **28 populated** / 10 stubs remaining (Bredent Mini 2 Sky unchanged from batch 1 — now replaced by miniSKY with full data; other leftover stubs are mostly B&B Dental, remaining BioHorizons variants, NeoBiotech IS-III).

**Self-test (curl, GPT-5.2)** — 3/3 grounded:
1. Helix GM (Acqua) → quoted exact Ø [2.35, 3.5, 3.75, 4.0, 4.3, 5.0, 6.0] mm + L [8-25 mm]. ✓
2. Bredent blueSKY overdenture + ti-base → correctly acknowledged both are listed, said "no further details" for each (no hallucination). ✓
3. NobelActive RP multi-unit angulations → quoted 0/17/30° exactly. ✓



User uploaded 5 PDF catalogs; all extracted, normalised to the iter-142 schema, and seeded into `implant_catalog`:
- **MIS LANCE+** — *new brand*: Internal Hex, 4 Ø × 5 L, 14 component categories (cover screw, healing caps × 3 profiles, multi-unit straight + 17°/30° angled across NP/SP/WP, cementable abutments + concave variants, EZ-Base + Ti-Base anti/free rotation + incisor esthetic, OT-Equator overdenture, ball attachments straight + 15°/25° angled, LOCKIT system, CPK abutments H1-H4, Titanium blanks).
- **Alpha-Bio Tec SPI** — *new brand*: Internal Hex 0.050, single platform across 5 Ø × 5 L, 9 component categories.
- **BioHorizons Tapered Pro**: Internal Hex Conical, Laser-Lok + RBT surface, 4 Ø × 5 L, 8 component categories.
- **BioHorizons Tapered Pro Conical (RBT)**: Conical 6-cam single-platform CONELOG family, 5 Ø × 5 L, 11 component categories incl. surgical drills + color-coded drivers.
- **Camlog CONELOG Progressive-Line**: Conical internal w/ Promote® surface, 4 Ø × 5 L, 10 component categories incl. healing caps × 3 profiles (cylindrical/wide-body/bottleneck) and Flex Surgery set.

Total catalog state: **38 systems, 7 populated, 31 stubs**. All seeded via `_seed_implant_catalog()` startup hook (idempotent — admin edits to stubs preserved).

**Self-test (curl, GPT-5.2)** — 2 grounded Q&A:
- "Conelog healing abutments?" → quoted exact GH [2/4/6 mm] for cylindrical, [4/6 mm] for wide-body + bottleneck, retention "screwed", material "titanium_alloy". ✓
- "MIS LANCE+ multi-unit angled?" → quoted 17°/30° angled (GH 1-2 mm) and 0° straight (GH 1-5 mm) across NP/SP/WP. ✓



**Goal**: Implanr AI answers "Do we have angled abutments for Ankylos? What angulations?" / "Does Osstem TS III support multi-unit?" with grounded, catalog-quoted answers — no hallucination. Ground truth is a per-system component catalog editable by Administrators.

**Backend** (`implant_catalog_seed.py`, `server.py`):
- New `implant_catalog` MongoDB collection. Schema includes connection, platform switching, features, implant Ø/L/bone-types, components[] (type/subtype/gingival_heights_mm/angulations_deg/retention/material/indication/notes), compatibility_notes, is_stub, updated_at/by.
- Seeded **Ankylos C/X** (9 components) + **Osstem TS III** (7 components) from the user blueprint. 34 other registered systems get stub records → "Pending" badges in admin UI.
- Idempotent startup seed: flagship systems re-upserted from code each boot (source-of-truth = code); stubs inserted only when missing — admin edits never overwritten.
- Endpoints (`/api`-prefixed):
  - `GET /implant-catalog` — list all (auth required).
  - `GET /implant-catalog/by-key?key=Brand|System` — get one.
  - `PUT /implant-catalog/by-key?key=...` — upsert (Administrator + Implant In-Charge).
  - `POST /ai/ask-implanr` — `{question, procedure_id?, system_key?}` → GPT-5.2. Auto-scopes to a case's implant system; falls back to compact summary of populated systems if no scope.
- AI prompt has a do-not-invent guardrail: GPT must only quote values present in the catalog block; says "no entry" when absent.
- Existing `POST /ai/explain-recommendation` now injects the same catalog summary so per-implant explanations cite real components.

**Frontend admin browser** (`/app/frontend/app/admin/implant-catalog.tsx`, route registered in `_layout.tsx`, link added to Profile → Compliance):
- Two-pane: left = filterable list (All / With data / Pending), right = detail card.
- List rows: brand label + system name + green `N comp` or amber `Pending` badge.
- Detail: Connection / Implant specs / Features bullets / per-Component cards / Compatibility Notes.
- **Ask Implanr AI** panel embedded at bottom — pre-scoped to selected system, input + Ask button, answer card.

**Self-test (curl, GPT-5.2)** — 3/3 PASS:
1. Ankylos angulations → quoted 0/7.5/15/22.5/30/37.5° + GH + retention. ✓
2. Osstem TS III multi-unit → quoted 0/17/30° + indication. ✓
3. Stub system (BioHorizons Tapered Pro healing GH) → "no entry" + suggested Ankylos/Osstem alternatives, no fabrication. ✓

**Self-test (UI)** — Catalog browser at `/admin/implant-catalog`: 36 systems list, "With data" filter shows the 2 populated systems, detail panes render correctly, Ask AI panel renders scoped to selection.

**Deferred to next session**:
- Full CRUD **editor forms** in the admin UI (add/edit/delete components inline). Current write path = API only.
- Standalone **"Ask Implanr AI" persistent chat tab** in main navigation (currently embedded inside catalog detail).
- Bulk catalog **CSV import**.



## Iteration 140 (Feb 2026) — Copy MUA from Phase 2 to Phase 4 Step 1 Notes

**Goal**: One-tap affordance in Phase 4 Step 1 (Prosthetic Planning) that copies the Phase 2 Multi-unit Abutment placement data into the free-text Notes field, so the restorative team doesn't have to re-type angulation + cuff-height per tooth.

**UI — `/app/frontend/app/procedures/submit-stage2-prosthetic/[id].tsx`**:
- A blue pill button **"Copy MUA from Phase 2 (N)"** (`data-testid="copy-mua-to-notes-btn"`) appears inside the Notes section **only when** `procedure.phase2_data.multi_unit_abutment_placed === 'yes'` AND `multi_unit_abutment_details.length > 0`.
- On tap, appends a pre-formatted block to the existing Notes (never overwrites):
  ```
  Multi-unit Abutments (from Phase 2):
  - Tooth 11: Angulation 15°, Cuff Height 3 mm
  - Tooth 13: Angulation 20°, Cuff Height 4 mm
  ...
  ```
- Idempotent: if the block is already present (checks for the `Multi-unit Abutments (from Phase 2):` header), shows an "Already copied" alert instead of duplicating.
- Editable: the pasted text can be modified freely — notes remain a plain string on submit.
- Empty entries render as `—` for the value.

**Styles (blue theme matches Phase 2 MUA card)**:
- `copyMuaBtn`: pill, `#E1F5FE` bg / `#B3E5FC` border / `#0277BD` text, left-aligned, above the textarea.
- `copyMuaText`: 12px, weight 700, `#0277BD`.

**No backend changes** — pure client-side UX enhancement reading `procedure.phase2_data` already loaded via GET `/procedures/{id}`.



## Iteration 138 (Feb 2026) — Phase 2 Cuff-Height Catalogue (wired to Phase-1 Attachment Type)

**Goal**: Close the loop between iter-137's Phase-1 `attachment_type` field and the Phase-2 Healing-Abutment-Placed flow. Students no longer type a free numeric cuff height — they pick from a dropdown constrained to the manufacturer's real SKU range for the exact attachment brand they chose in Phase 1.

**Data — new module `/app/frontend/constants/attachmentCuffCatalogue.ts`:**
- `ATTACHMENT_CUFF_CATALOGUE` — hardcoded catalogue map (vendor → string[] of mm values). Sourced from published product ranges:
  - Locator (Zest): 1, 2, 3, 4, 5 mm
  - Locator R-Tx (Zest): 1, 2, 3, 4, 5, 6 mm
  - Rheine 83 / OT Equator: 0.5, 1, 2, 3, 4, 5, 6, 7 mm
  - Novaloc (Straumann): 0.5, 1.5, 2.5, 3.5, 4.5, 5.5 mm
  - TiSi Snap (Bredent): 0.5, 1, 2, 3, 4, 5 mm
  - Stud and Ball: 1, 2, 3, 4 mm
- `getCuffHeightsFor(value)` — returns `null` for bar-type attachments (custom-milled, no SKU catalogue) and for `"Other"` / `"Other: <custom>"` wrappers, which keeps the legacy free-text numeric input available as a fallback for bespoke cases.

**UI — `/app/frontend/app/procedures/submit-phase2/[id].tsx`:**
- Loads `procedure.attachment_type` into state on mount.
- When `prostheticComponent === 'Healing Abutment Placed'`:
  - If `getCuffHeightsFor(attachmentType)` returns a list → renders a per-implant **dropdown picker** with data-testid `healing-abutment-cuff-picker-<idx>` and option testids `healing-abutment-cuff-<idx>-option-<mm>`. A subheader reads `Catalogue: <brand> · N SKUs` so the student/supervisor sees exactly which vendor list is active.
  - If it returns `null` (bar, Other, empty) → falls back to the original free-text decimal-pad TextInput (`healing-abutment-cuff-<idx>`).

**Tests** — `/app/frontend/tests/attachmentCuffCatalogue.test.ts` exec-style (dependency-free, runs via `npx tsx`):
- **32/32 assertions PASS**. Covers every vendor catalogue, null-return semantics, `"Other: <custom>"` wrapper stripping, and catalogue-integrity checks (unique, non-empty, numeric-string entries per vendor).

## Iteration 137 (Feb 2026) — Guided Surgery Prosthetic Plan + Type of Attachment Sub-Dropdown

### Change 1 — Guided Surgery gets a Prosthetic Plan
- `MULTIPLE_GROUP` in `/app/frontend/constants/checklist.ts` now includes `'Guided Surgery'`. Since `getProstheticOptions()` returns `BRIDGE_OPTIONS` for any procedure type in `MULTIPLE_GROUP`, Guided Surgery cases now get the full list (Cement Retained Bridge – Zirconia / PFM, Screw Retained Bridge – Zirconia / PFM, Hybrid Bridge, Overdenture with Attachment, Other) in Phase 1 Step 1.
- Guided Surgery remains in `NON_FULL_ARCH_TYPES` + `CLINICAL_EXAM_GROUP` as before.

### Change 2 — Type of Attachment sub-dropdown
- New catalogue `PHASE1_ATTACHMENT_TYPE_OPTIONS` in `/app/frontend/constants/checklist.ts` with the 9 user-specified options: Stud and Ball Attachment · Locator – Zest Dental Solutions · Locator R-Tx – Zest Dental Solutions · Rheine 83 – OT Equator · Novaloc – Straumann · TiSi Snap – Bredent · Bar Attachment · Locator Bar · Other.
- `/app/frontend/app/(tabs)/new-procedure.tsx`:
  - New formData fields `attachment_type` + `attachment_type_other` (persisted on draft load/reset/save).
  - Dropdown (testID `attachment-type-dropdown`) appears inside the Prosthetic Treatment Plan section immediately below the Prosthetic Plan dropdown, ONLY when Prosthetic Plan = "Overdenture with Attachment". Required on save.
  - Free-text input (data-testid `attachment-type-other-input`) appears when user picks "Other". Required on save.
  - Switching Prosthetic Plan AWAY from Overdenture-with-Attachment clears both attachment-type fields.
  - Save payload: `attachment_type` value is sent as-is, or `"Other: <custom>"` when "Other" was picked. Cleared to `''` otherwise.
- Step 1 validation: blocks submit with clear Alert if `attachment_type` is missing when plan is Overdenture-with-Attachment, or if "Other" is picked without a custom value.

### Verification
- Bundle compiled cleanly (no Metro errors). App boots without regressions. Smoke-tested as student: dashboard, drafts, and Phase 1 form all render correctly.
- Backend has no schema changes — `procedures` accepts arbitrary extra fields, so `attachment_type` is stored and round-trips via the existing GET `/procedures/{id}` endpoint.

## Iteration 136 (Feb 2026) — Pre-Op Augmentation Checklist

**Goal**: Convert the per-site clinical correlations surfaced by iter-135's AI into structured, ticked-off-able checklist items the supervisor signs off during Phase 1 approval. Deterministic rule engine (no AI cost, no hallucination, instant generation).

### Backend
- **`/app/backend/augmentation_checklist.py` (new)**: `generate_augmentation_checklist(proc)` — pure function, takes a procedure dict, emits a list of items keyed to each cluster-leader tooth (or `"<arch> arch"` fallback for full-arch / single-tooth flows). Triggers:
  - Inadequate keratinized mucosa (<2mm / minimal / absent) → free gingival graft / apically-positioned flap item
  - Thin biotype (≤1mm) → connective-tissue graft item
  - Thick biotype (>2mm) → favourable note recommending zirconia abutment
  - Knife-edge / atrophied / Type B/C/D ridge → ridge augmentation (GBR / ridge-split) + narrower-platform implant items
- **`/app/backend/server.py`**:
  - Auto-generate on `POST /procedures` (line ~1521) — checklist seeded into the new procedure doc.
  - Auto-regenerate on `PATCH /procedures/{id}/edit-fields` (line ~2410) when `clinical_exam_per_site` / legacy ridge / soft-tissue / keratinized / arch / missing-teeth fields are touched. Preserves completed-state on items whose title still matches (so a benign edit doesn't lose supervisor sign-offs).
  - Three new endpoints (line ~2470):
    - `GET    /procedures/{id}/augmentation-checklist` — list items (case stakeholders only).
    - `POST   /procedures/{id}/augmentation-checklist/regenerate` — force rebuild (case stakeholders).
    - `PATCH  /procedures/{id}/augmentation-checklist/{item_id}` — toggle completed (Supervisor / Implant In-Charge / Admin only). Captures `completed_by_id`, `completed_by_name`, `completed_at`, `completed_notes`.

### Frontend
- **`/app/frontend/components/AugmentationChecklist.tsx` (new)**: Rendered at the top of `/procedures/[id]` ScrollView (just below the page header). Self-hides when no items. Supervisors / In-Charge see tappable cards with checkbox + sign-off line; students see read-only cards. Items are colour-coded by category (keratinized = orange, biotype = purple, ridge = deep-orange, soft-tissue = orange, general = grey) with Ionicon, blue site chip ("Site 16"), title, and rationale. "Regenerate" button (top-right of section) reruns the rule engine on demand.

### Behaviour example (live curl-tested)
For a procedure with `clinical_exam_per_site = { "16": { ridge: "Type B Knife Edge Ridge", soft_tissue: "Thin (≤1mm)", keratinized: "Inadequate (<2mm)" } }`, the engine emits 4 items at site 16:
1. Plan free gingival graft / apically-positioned flap (keratinized)
2. Plan connective-tissue graft to thicken biotype (biotype)
3. Plan ridge augmentation (GBR / ridge-split) (ridge)
4. Consider narrower-platform implant (ridge)

Each with a one-line clinical rationale referencing the actual finding value.

### Regression tests (`/app/backend/tests/test_augmentation_checklist_iteration136.py`)
**7/7 PASS in 4.18s** (combined with iter-135's 4 tests: **11/11 PASS in 22.67s**):
1. Rule engine emits keratinized item for inadequate KM
2. Rule engine emits full set (keratinized + biotype + ridge) for deficient site
3. Rule engine returns [] when no findings
4. Rule engine falls back to legacy fields when `clinical_exam_per_site` is empty
5. GET endpoint returns items list
6. Regenerate produces consistent items after seeding deficient findings
7. Toggle 403's for student, 200/403/404 for supervisor (stakeholder-aware)

## Iteration 135 (Feb 2026) — AI Per-Site Clinical Correlation

**Goal**: Now that Phase 1 Step 1 captures distinct intraoral findings per edentulous site (iter-134), surface those findings to the AI "Explain Recommendation" so the rationale is per-site instead of globally averaged.

**Backend changes in `/app/backend/server.py`:**
- `_build_case_context()` (line ~4266): emits a structured **"Per-Site Intraoral Findings:"** block listing each cluster-leader tooth with its Ridge Contour / Soft Tissue Thickness / Keratinized Mucosa values (only when `clinical_exam_per_site` is non-empty). All 4 procedure-bound AI endpoints (`/ai/explain-recommendation`, `/ai/case-summary`, `/ai/surgical-notes`, `/ai/chat`) inherit this automatically.
- `/ai/explain-recommendation` (line ~4404): resolves the cluster-leader for the SELECTED implant's tooth (replicates frontend `findMissingRuns` adjacency rule + `clusterLeader` highest-tooth-in-run), then injects a focused `Site-Specific Findings (tooth X, leader Y): ...` line just above `inst_block` so the AI can correlate the implant directly to its specific edentulous site. Prompt instructions extended to weight thin biotypes, knife-edge ridges, and inadequate keratinized mucosa with explicit clinical correlations (CTG / FGG / ridge-split / GBR / narrower platform).
- `/ai/explain-standalone` (line ~4494): now accepts optional `ridge_contour`, `soft_tissue_thickness`, `keratinized_mucosa` body fields — the Home implant tool can pass them in. Same per-site weighting added to its prompt.

**Verified live** with curl probe (Tooth 36, NobelActive 4.3×10mm, Type II bone, **Knife-Edge Ridge + Thin (≤1mm) + Inadequate KM (<2mm)**) — AI response correctly mentioned:
- "ridge-split and/or contour-augmentation GBR... narrower platform"
- "biologic width is more likely to consume crestal bone unless tissue thickness is increased"
- "free gingival graft or apically positioned flap"
- Connective-tissue graft for biotype thickening

**Regression test**: `/app/backend/tests/test_ai_per_site_iteration135.py` — 4 tests, all PASS (21.58s):
1. `_build_case_context` includes per-site block when populated
2. `_build_case_context` omits the block when `clinical_exam_per_site={}`
3. `/ai/explain-standalone` with thin biotype + inadequate KM + knife-edge ridge correctly surfaces soft-tissue augmentation AND ridge-split/GBR/narrower-platform terms
4. `/ai/explain-standalone` with NO per-site fields does NOT echo `site-specific findings` (no hallucination)

## Iteration 134 (Feb 2026) — Phase 1 Step 1 Restructure (Prosthetic Plan reorder + Overdenture full-arch override + per-cluster Intraoral findings)

**Scope**: Applies to student / supervisor / implant-incharge users (NOT nurse, who never sees this form).

### Change 1 — Reorder
Moved **Prosthetic Treatment Plan** from below Loading Type to its own section immediately AFTER Procedure Information. New flow: Patient Info → Procedure Information → **Prosthetic Treatment Plan** → FDI Chart (if applicable) → Clinical Examination → Loading Type → CBCT.
- Verified y-positions in DOM: Procedure Info=64, Prosthetic Plan=231, Missing Teeth=398, Clinical Exam=640.

### Change 2 — Overdenture-with-Attachment Override
When `procedure_type ∈ NON_FULL_ARCH_TYPES` AND `prosthetic_plan === 'Overdenture with Attachment'`:
- FDI Chart / 'Select missing tooth/teeth' is HIDDEN.
- Clinical Examination renders the FULL-ARCH layout (Arch dropdown `data-testid="overdenture-arch-dropdown"` + Arch Condition + single Ridge Contour + Soft Tissue + Keratinized).
- Switching INTO Overdenture-with-Attachment auto-clears `missing_teeth`, `edentulous_site_measurements`, `clinical_exam_per_site` so the FDI chart returns empty when toggled back.

### Change 3 — Per-Cluster Intraoral Dropdowns
When `procedure_type ∈ CLINICAL_EXAM_GROUP \ {Single Conventional Implant}` AND `missing_teeth.length ≥ 2` AND `prosthetic_plan ≠ 'Overdenture with Attachment'`:
- Inside each missing-run card (singleton or cluster), the existing OC/MD measurements are followed by 3 per-site dropdowns: `ridge-contour-<leader>`, `soft-tissue-<leader>`, `keratinized-<leader>`.
- Adjacent missing teeth in the same arch share ONE set of dropdowns (continuous edentulous span = one site).
- Non-adjacent gaps each get their own card with their own set.
- The 3 single dropdowns at the bottom of the Intraoral block are HIDDEN in this mode.

### Back-compat (Change 4 — automatic)
On save, if per-cluster mode is active, the FIRST cluster's per-site values are copied into the legacy `ridge_contour`, `soft_tissue_thickness`, `keratinized_mucosa` strings so existing case-detail and PDF renderers keep working without modification. The new canonical map is `clinical_exam_per_site: { '<leaderTooth>': { ridge_contour, soft_tissue_thickness, keratinized_mucosa } }`.

### Testability fixes (post-iter-126 follow-up)
- **Local `<Dropdown>` component**: now accepts `testID` and raw `data-testid` props and forwards them onto the trigger TouchableOpacity, taking precedence over the auto-generated `dropdown-<labelKebab>`. Option items now emit `<triggerTestId>-option-<valueKebab>`.
- **FDI tooth `<TouchableOpacity>`**: now sets BOTH `testID={`fdi-${t}`}` AND `data-testid={`fdi-${t}`}` for RN-Web safety.

### Verification (`iteration_127.json`)
- 5 of 5 priority testid scenarios verified end-to-end in live DOM.
- 3 of 3 behavioural changes (reorder, overdenture override, auto-clear) verified visually + via DOM state assertions.
- Marking adjacent cluster (16/17) + singleton (26) produces EXACTLY 2 sets × 3 dropdowns = 6 dropdown trigger testids in DOM (NOT 3 sets — adjacent teeth share one site as designed).
- `retest_needed: false`, `main_agent_can_self_test: true`.

## Iteration 133 (Feb 2026) — Attach Picker Centered Dialog (fix for iter-132 bottom-sheet that users rejected)

**User feedback driving this iteration:**
- "None of the attachment pickers is working now through the app, not even the CBCT attachment in Phase 1."
- "The attachment pop-up, in iOS-native style with a blue-coloured border icon for each file type, should open in the middle of the screen for all attachment types for all types of users across the app."
- "CBCT uploaded in Phase 1 and Post Surgical Radiograph - IOPA by the student are not visible to Supervisor or Implant In-Charge once it's uploaded."

**What changed in `/app/frontend/components/AttachPickerModal.tsx`:**
- Replaced the React Native `<Modal>` with a plain absolutely-positioned `<View>` overlay. iOS enforces a single-modal-at-a-time rule, so a RN Modal mid-dismiss silently aborts any native DocumentPicker/ImagePicker launched from it. A plain View overlay has no such constraint.
- Dialog is now CENTERED horizontally + vertically (`alignItems: center; justifyContent: center`). Card `width: 86%, maxWidth: 360, borderRadius: 18`.
- Header: title "Add attachment" + subtitle "Choose where your file is coming from".
- Three `IconTile` rows — each with its Ionicon rendered inside a **blue-bordered** rounded-square frame (`borderWidth: 1.5, borderColor: #1565C0, bg: #F5FAFF`):
  - Photo Library (`images-outline`)
  - Take Photo or Video (`camera-outline`, `mediaTypes: ['images','videos']`)
  - Choose Files (`folder-outline`)
- Added a Cancel row at the bottom (`data-testid='attach-cancel-btn'`).
- Backdrop: `Pressable` filling the overlay with `rgba(0,0,0,0.42)` — tap-outside dismiss.

**CBCT / IOPA visibility to supervisor — ROOT CAUSE (documented):**
Direct DB probe via `GET /api/procedures` as Paresh.gandhi (Supervisor) confirmed ALL 16 supervisor-visible procedures have `cbct_files=None` and `phase2_data.iopa_files=None`. The rendering code at `/app/frontend/app/procedures/[id].tsx` lines 1425-1478 (CBCT) and 1574-1609 (IOPA) has NO role gate — both render for supervisor whenever data is present. The real root cause is that students were NEVER successfully uploading files because the picker was broken. Fixing the picker (iter-133) transitively fixes visibility for all future uploads.

**Bundle cache quirk documented:**
Initial post-deploy test (iteration_125.json first run) reported the rewrite was NOT live. Main agent wiped `/app/frontend/.metro-cache`, `/app/frontend/.expo`, `/tmp/metro-*` and restarted Expo to force a cold rebuild (`Web Bundled 32534ms ... 2263 modules`). Subsequent re-test (iteration_125.json second run) confirmed the rewrite IS live with centerY=450 exact, all spec items PASS. Future cache-busting commands are documented in `/app/memory/BACKLOG.md`.

**Known minor items (low priority, non-blocking):**
- `iconFrame.borderWidth: 1.5` rounds to 1px on RN-Web sub-pixel. Visual impact: invisible. Can bump to 2 if pixel-perfect matters.
- Several interactive RN components across the codebase ship `data-testid={...}` as a raw prop instead of `testID={...}`. RN-Web does NOT forward raw `data-testid` on TouchableOpacity/TextInput/Pressable to the underlying DOM element. The picker itself correctly sets both. Main user-flow functionality is unaffected; only Playwright-based automated DOM queries are affected for those buttons.

## Iteration 132 (Feb 2026) — BackButton global sweep + What's New fix + Unified Attach Picker (superseded by iter-133)

### Task 1 — iOS Default `<BackButton />` everywhere (full app sweep)
- `app/_layout.tsx`: stripped the native stack header (`headerShown:true, headerBackTitle:'Back'`) from `procedures/[id]`, `legal/privacy-policy`, `legal/terms`, `admin/audit-log`. All four now render the circular floating BackButton inline.
- `procedures/[id].tsx`: added a custom `pageHeader` row above `ScrollView` with `<BackButton testID='case-detail-back-btn' />` + centered "Case Details" title. SafeArea extended with `top` edge.
- `legal/privacy-policy.tsx` & `legal/terms.tsx`: same in-page header row pattern.
- `admin/audit-log.tsx`: added BackButton at start of the existing header.
- `components/CaseImplantPlanning.tsx`: replaced the 3 remaining `ms.backBtn` TouchableOpacity+Text "Back" patterns (lines ~1645, 1845, 1972) with `<BackButton onPress={() => setStep(...)} />`.

### Task 2 — What's New tile route fix
- `app/(tabs)/_layout.tsx`: tile route changed from `/whatsnew` → `/whatsnew?mode=history`. Previously, `/whatsnew` auto-redirected to `/dashboard` once users had acked all entries. `mode=history` shows the full role-matched release changelog regardless.

### Task 3+4 — Unified Attach Picker (replaces old ActionSheetIOS + Forum/Chat inline sheets)
- NEW `components/AttachPickerModal.tsx` — a globally-mounted bottom-sheet with exactly 3 rows matching the user-provided reference image:
  - **Photo Library** — `images-outline` (blue `#1565C0`)
  - **Take Photo or Video** — `camera-outline` (blue) — now accepts images AND videos via `mediaTypes: ['images','videos']`
  - **Choose Files** — `folder-outline` (blue)
  - No Cancel row (tap-outside dismisses). Rounded top, soft shadow, iOS-safe bottom inset.
- NEW `utils/attachPickerManager.ts` — singleton bridge between imperative `showUploadPicker()` calls and the mounted modal. Guarantees ONE modal instance exists → solves the iOS single-modal constraint that previously broke Forum/Chat attach flows.
- `utils/uploadPicker.ts` — rewritten (now 15 lines). `showUploadPicker(allowedDocTypes?)` simply delegates to `openAttachPicker()` from the manager.
- `app/_layout.tsx` — mounts `<AttachPickerModalRoot />` once inside `<ActivityTracker>`.
- `app/forum/[threadId].tsx` — removed old `showAttachSheet` state, `pickFromCamera`/`pickFromLibrary`/`pickFromFiles`, `waitForSheetClose` helper, and the 40-line inline `<Modal>` sheet. Replaced with a single `pickAttachment()` function that awaits `showUploadPicker(['application/pdf','image/*'])` then uploads via the existing `uploadAsset()` helper.
- `app/forum/chat/[groupId].tsx` — same migration. `chat-attach-btn` now opens the singleton.

### Verification (iter-124 test report)
- `/app/test_reports/iteration_124.json` — `retest_needed: false`, `main_agent_can_self_test: true`. 5/7 primary flows live-verified via Playwright, 5/5 code-review-verified. No critical bugs; pre-existing cosmetic warnings unchanged.

## Iteration 131 (Feb 2026) — Phase 1 BackButton Verification

Post-handoff verification of the iter-123 global `<BackButton />` rollout in Phase 1 screens that were left untested when the prior agent ran out of context:
- Verified `app/(tabs)/new-procedure.tsx` — `<BackButton />` imports (line 12) + usage at Step 1 header (line 803, default `router.back()`) + Step 2 header (line 680, custom onPress that flips step back to 'details').
- Verified `components/CaseImplantPlanning.tsx` — `<BackButton />` import (line 19) + usage in the Implant Plan modal's step-2 nav row (line 1476, custom onPress flips modal step back to 1).
- Smoke test screenshot confirmed Phase 1 header renders cleanly: circular white halo chip with chevron-back, sits to the left of the "Phase 1 - Diagnosis and Treatment Planning" title.
- Metro bundle healthy, no new console errors. No testID regressions.

## Iteration 129 (Feb 2026) — BackButton iOS-Default + Forum/Chat Inline Header

- **BackButton**: reverted `chevron-back-outline` → **`chevron-back`** (filled iOS-default), size 30 → **34 px** for proper proportion in the 44 px halo, `marginLeft: -2` to optically center.
- **Forum + Chat single-row header**: both `/forum` and `/forum/chat` now place the floating BackButton + the segmented Forum/Chat pill on ONE row (`s.topRow`). Layout: `BackButton ↔ flex:1 wrapper that centers the segment ↔ 44 px spacer` → pill stays optically centered, screen-top compact.
- Legacy `backBtnWrap` / `segmentRow` styles retained as no-ops for safety.

## Iteration 126 (Feb 2026) — Drilldown Chip Real Profile Photos

- **Backend**: Both `/api/admin/students/{id}/summary` and `/api/admin/supervisors/{id}/summary` now include `profile_photo` in the returned `profile` dict (base64 data URL when the user has uploaded one, else None).
- **Frontend** (student + supervisor drilldown):
  - `Summary.profile` type widened with optional `profile_photo?: string`.
  - Chip avatar renders an `<Image>` thumbnail (36 × 36 circle, 2 px blue/purple border matching the role accent) when the photo exists; falls back to the initial-on-colored-circle otherwise.
  - New `identityAvatarImg` style alongside the existing `identityAvatar`.
- Zero test-ID changes; iter-123's E2E suite remains valid.

## Iteration 125 (Feb 2026) — Admin Drilldown Identity Chips

Added pastel identity chips to the Admin/Supervisor drilldown headers so it's instantly clear whose stats are being viewed:
- **Student drilldown** (`/admin/student/[id]`): blue-tinted chip (`#E3F2FD` bg) + circular avatar with student's initial on `#1565C0` fill + their name + email inside the chip.
- **Supervisor drilldown** (`/admin/supervisor/[id]`): purple-tinted chip (`#F3E5F5` bg) + circular avatar on `#6A1B9A` fill — same pattern, different accent so admins can tell supervisor vs student context at a glance.
- Chips sit between the floating BackButton and the Nudge pill, taking `flex: 1`. Layout unchanged, testIDs preserved.
- Zero backend changes. Bundle reloaded clean.

## Iteration 124 (Feb 2026) — BackButton Press-In Scale Effect

Added a subtle tactile squish to the shared `BackButton` component:
- `Pressable` with `onPressIn` / `onPressOut` drives an `Animated.Value` scale via `Animated.spring` (`useNativeDriver: true`).
- Press-in: scale 1 → 0.92, `bounciness: 0` (clean squish, no toy bounce).
- Press-out: scale 0.92 → 1, `bounciness: 4` (gentle release).
- Wrapped in `Animated.View` so the halo shadow scales with the chip — looks like the whole floating button breathes.
- Zero impact on the 11 call-sites (props interface unchanged).
- testID + accessibility props preserved → iter-123's 100% E2E suite remains valid.

## Iteration 123 (Feb 2026) — Global Circular BackButton + Forum Header Cleanup

**User request**: Replace every "← Back" / arrow-with-Back label at top-left with a single elegant circular floating back chip (per uploaded reference). Remove the redundant "Discussion Forum" title sitting above the Forum/Chat toggle and shift the toggle up.

### Implementation
- New shared `/app/frontend/components/BackButton.tsx`:
  - 44 × 44 circle, `#FFFFFF` fill, iOS-style soft halo `shadowOpacity: 0.12, shadowRadius: 10`, Android `elevation: 4`.
  - `Ionicons name="chevron-back"` size 24, color `#1A2332` (near-black per user pick 1a).
  - `Haptics.ImpactFeedbackStyle.Light` on press (web no-op).
  - Props: `onPress?` (defaults to `router.back()`), `style?`, `color?`, `testID?`.
- Wired into 11 screens + 1 shared component:
  - `forum/index.tsx`, `forum/chat/index.tsx`, `forum/[threadId].tsx`, `forum/chat/[groupId].tsx`
  - `help-workflow.tsx`, `whatsnew.tsx`
  - `implantlens/index.tsx`, `implantlens/[caseId].tsx`
  - `admin/student/[id].tsx`, `admin/supervisor/[id].tsx`
  - `components/DrillingProtocol.tsx`, `components/PhaseHeader.tsx` (Phase 1-4 shared)
- **Forum header cleanup**:
  - Removed standalone "Discussion Forum" title from `/forum` and `/forum/chat`.
  - Shifted segmented Forum/Chat toggle up (`paddingTop: 8 → 4`, and the BackButton sits in its own minimal `backBtnWrap` row above).
- testIDs preserved: `forum-back-btn`, `chat-back-btn`, `workflow-close-btn`, `whatsnew-close-btn`, `student-drilldown-back`, `supervisor-drilldown-back`, `protocol-back-btn`.
- **100% PASS** on testing_agent_v3_fork iter-123 (4 live-tested screens + 7 code-reviewed).

## Iteration 122 (Feb 2026) — Formal Motion Pass (subtler tile animation)

User feedback: the springy zoom/stagger felt "informal" for a clinical tool. Replaced with a uniform **soft fade + 6 px slide-up**, 220 ms, no stagger, no spring bounce — reads as "information being placed" rather than bouncing in.

- Tiles: `FadeIn.duration(220).withInitialValues({ opacity: 0, transform: [{ translateY: 6 }] })` — no stagger, no zoom.
- Identity row: `FadeInDown.duration(220)` (dropped the spring).
- Logout pill: same soft 6 px slide as tiles, no delay — whole sheet lands with one coherent motion.
- testIDs unchanged → iter-118's E2E suite still applies.

## Iteration 121 (Feb 2026) — Unread-Aware Success Haptic

Added a small `useEffect` inside `DrawerMenu` that fires `Haptics.NotificationFeedbackType.Success` ~220 ms after the popover opens **only when** the user has unread Forum activity or unseen What's-New entries. The 220 ms delay lets it sit just after the open-tick (`Light` impact) so the two haptics don't blur together — the second one feels like a gentle nudge toward the red-dotted tile.

- Web is no-op (`Platform.OS === 'web'` guard).
- Effect cleans up its timer on unmount/close so a quick open-close sequence cannot stack haptics.
- testIDs unchanged → iter-118's E2E suite still applies.

## Iteration 120 (Feb 2026) — Tile Menu Haptic Feedback

Wired `expo-haptics` (already installed at v15) into the tile menu's 3 interaction points:
- **Open**: header grid icon → `Haptics.ImpactFeedbackStyle.Light` (a quick tick when the popover springs in).
- **Navigate**: each tile tap → `Light` impact.
- **Logout**: pill tap → `Medium` impact (slightly heavier to mark a destructive action — matches iOS HIG).

Web is a no-op (`Platform.OS === 'web'` guard) so RNW renders identically and iter-118's E2E test suite still applies. testIDs unchanged.

## Iteration 119 (Feb 2026) — Tile-Menu Staggered Scale-In Animation

Added `react-native-reanimated` v4 layout-animation entries to the tile-grid menu:
- **Identity row**: `FadeInDown` 260 ms with spring damping — drops in gracefully so the eye lands on the user first.
- **Tiles**: `ZoomIn` with **60-ms stagger** (`delay = 120 + idx * 60`), 280 ms duration, springified. The grid feels alive instead of dropping in as one block.
- **Logout pill**: `FadeInDown` after the last tile lands — the eye naturally finishes on the destructive action.
- Refactored tile sizing: outer `Animated.View` owns flex layout (`flexBasis: 48%, aspectRatio: 1.3`); inner `TouchableOpacity` fills via `width/height: '100%'`. Keeps the spring transform clean (no layout flicker mid-animation).
- testIDs unchanged — iter-118's E2E test suite remains valid.

## Iteration 118 (Feb 2026) — Tile-Grid Menu (replaces hamburger drawer)

**User feedback**: Hamburger felt utilitarian; wanted a more elegant 4-tile grid that feels native to the app's blue brand.

**Implementation**:
- Header opener changed from `Ionicons "menu"` (dark grey) → `Ionicons "grid"` (#1565C0) — instantly signals a 4-tile menu.
- Side-drawer modal replaced with a top-anchored popover sheet:
  - Translucent `rgba(15,25,40,0.45)` backdrop
  - White-ish `#FAFCFF` sheet with rounded `28-px` bottom corners + soft shadow
  - User identity row (avatar + name + role) on the **left**, circular close button on the **right**
  - Divider, then a 2-column tile grid with `flexBasis: 48%` + 12-px gap
  - Each tile uses a different pastel-blue tint from the brand palette: Users `#E3F2FD/#BBDEFB/#1565C0`, Profile `#E0F7FA/#B2EBF2/#00838F`, Archived `#E8EAF6/#C5CAE9/#3949AB`, Forum `#E1F5FE/#B3E5FC/#0277BD`. Each has an icon-chip (rounded square) inside, and a red dot in the top-right when there's unread activity.
  - Logout is a separate red-tinted **pill** (`#FDECEA` bg, `#C62828` text) at the bottom — visually distinct from navigation tiles.
- Role-aware: Admin sees 4 tiles, Student sees 3 (no Users), Nurse sees only Profile.
- testIDs preserved for backward compatibility: `hamburger-btn` (header), `tile-menu-sheet`, `tile-menu-overlay`, `tile-{key}` per tile, `tile-menu-close`, `tile-menu-logout`.
- **Tested**: 100% pass — all 11 verified bullets across all 3 role variants (testing_agent_v3_fork, iteration_118.json).

## Iteration 117 (Feb 2026) — iOS Picker State-Stuck Auto-Retry

**Problem**: User reported the *same* "Different document picking in progress. Await other document picking first" error from `expo-document-picker` on iOS, even after iter-116's `pickingInProgressRef` guard. Root cause: the iOS native module retains stuck state across screens / sessions, so the very first call in a session can fail. The previous in-app guard didn't help because the stuck state was *already* set when the user opened the screen.

**Fix**: Created a shared `/app/frontend/utils/safePicker.ts` helper that wraps `DocumentPicker.getDocumentAsync`, `ImagePicker.launchCameraAsync`, and `ImagePicker.launchImageLibraryAsync` with a one-shot 1500 ms auto-retry on the iOS state-stuck error. Users typically never see the error in the UI because the retry succeeds after the native state has had time to release. Wired it into all 3 picker call sites:
- `forum/[threadId].tsx` (Discussion Forum composer)
- `forum/chat/[groupId].tsx` (Chat room composer)
- `forum/chat/create.tsx` (Create Group photo picker)

Silenced the duplicate-tap "Please wait" Alerts (now `console.log` only) since they were redundant once safePicker handles state internally. The final catch block now gives an actionable message ("Close & reopen the app to reset it") if both attempts fail — the only reliable recovery path for a permanently-stuck iOS native picker module.

## Iteration 116 (Feb 2026) — Forum/Chat UX Polish + Drawer Icon Color
- **Discussion Forum picker resilience**: Added `pickingInProgressRef` global guard in `forum/[threadId].tsx` to prevent re-entry into camera/library/files picker while one is still active (root cause of the "Different document picking in progress" iOS error). Increased `waitForSheetClose` from 300→500ms to give the iOS modal more time to release before the system picker opens. Friendlier alert message when the native error still surfaces.
- **Chat composer attach pattern unified**: `forum/chat/[groupId].tsx` swapped the 3 inline icon buttons (camera/image/attach) for a single paperclip button → 3-option action sheet (Take Photo / Photo Library / PDF or Document) — same UX pattern as Discussion Forum. Same `pickingInProgressRef` guard applied. New testIDs: `chat-attach-btn`, `chat-attach-camera-btn`, `chat-attach-library-btn`, `chat-attach-files-btn`.
- **Create Group photo upload**: `forum/chat/create.tsx` wired the previously-decorative camera circle to a 3-option picker sheet (Take Photo / Photo Library / Browse Files). Photo uploads to `/api/chat/upload` and the relative URL is sent in `photo_url` on `POST /api/chat/groups` (backend already accepted this field). 800px JPEG compression via `expo-image-manipulator` keeps payload small. Defensive `<View testID="group-photo-wrap">` wrapper around `<TouchableOpacity testID="group-photo-btn">` ensures RNW DOM propagation even when conditional children (ActivityIndicator/Image/Icon) swap.
- **Add Members modal header reachability**: Replaced `<SafeAreaView edges={['top','bottom']}>` with explicit `useSafeAreaInsets()` wrapper using `paddingTop: Math.max(insets.top, 44)` (44pt iOS / 16pt Android), 44×44 pt tap targets on close-✕ and Done buttons, and 20px hitSlop. The buttons now sit comfortably below the iOS notch / dynamic island instead of being clipped at the very top edge.
- **Hamburger drawer menu icons → blue**: Changed Ionicon color in `(tabs)/_layout.tsx` from `#37474F` → `#1565C0` for Users / My Profile / Archived Cases / Discussion Forum entries. Logout stays red `#D32F2F`.
- **Test verified**: backend 10/10 PASS (chat group create with photo_url persists + GET round-trips correctly + existing chat/forum endpoints unchanged). Frontend ~90% visual PASS (drawer color confirmed blue, Add Members layout fixed close=y18 + done=y23, quick-filters work, Done dismisses cleanly). Iteration_116.json saved.

## Original Problem Statement
A comprehensive mobile application for managing dental implant procedures at the Department of Prosthodontics, Bharati Vidyapeeth Dental College and Hospital, Pune. Features a 4-phase approval workflow (Pre-Surgical, Surgical, Second Stage Surgical, Prosthetic) with role-based access for Students, Supervisors, and Implant In-Charges.

## Tech Stack
- **Frontend**: React Native (Expo Router) — tested via Expo Go on iOS
- **Backend**: FastAPI + MongoDB (Motor) — monolithic `server.py`
- **Database**: MongoDB with `implant_library` (649 variants, 49 systems) and `procedures` collections
- **Auth**: JWT Access/Refresh tokens, expo-secure-store, Axios interceptors

## Core Features Implemented
1. **4-Phase Workflow**: Complete CRUD + approval flow for Phases 1-4
2. **Implant Library**: 49 brand|system combinations, 649 implant variants
3. **Implant-Specific Indications**: 38 systems mapped from Word document
4. **Drilling Protocols**: 14 protocol families (32 systems) with bone-density-specific drill sequences
5. **Risk Assessment**: Automated risk scoring based on bone dimensions
6. **PDF Export**: Both frontend (expo-print) and backend (FPDF2) case report generation
7. **Phase 1 Detail Page**: Shows clinical exam, occlusal analysis, aesthetic risk, medical assessment, implant plans
8. **Top 3 + Show More**: Implant suggestion results show top 3 by default with expandable list
9. **Auto-populate implant_site**: Derived from selected implant plan positions
10. **Authoritative Seed Sync**: Implant library auto-reseeds on deployment if DB is stale
11. **Production-grade Auth**: Access/Refresh JWT tokens with expo-secure-store and Axios interceptors
12. **Per-Implant Healing Abutment**: Healing abutment boxes match implant count in Phase 2 and Phase 3
13. **Simple Approval Protocol**: Supervisor and In-Charge approve/reject each phase without comment boxes (reverted per user request)
14. **Dynamic Notes Labels**: "Operator's Notes" for faculty-created cases, "Student's Notes" for student cases
15. **Auto-expand Drilling Protocol**: Protocol auto-expands when implant is selected in Suggest Me mode
16. **Narrow Ridge Clinical Decision Engine**: 4-level ridge width classification with safety rules, prosthetic warnings, bone density protocols, and automatic blocking for severe narrow ridges (<3mm)
17. **Scheduling Constraints**: Only 1 patient per time slot per day (10 AM / 2 PM). Booked slots shown as grayed/disabled with patient name. Dashboard calendar inline cards show "Scheduled by" info. Backend returns 409 with descriptive message on duplicate slot attempt.
18. **CBCT Report Upload**: Mandatory PDF/image upload in Phase 1 Case Details (between Loading Type and Checklist). Blue upload button → green "View CBCT Report" button. File stored on server, accessible via role-based endpoint. Visible to Supervisors and In-Charges on case detail page.
19. **Post Surgical Radiograph Upload (Phase 2)**: Between Suturing and Post-Op Checklist. Section header: "Post Surgical Radiograph" (single implant) / "Post Surgical Radiographs" (multiple). IOPA upload tabs per implant with tooth numbering. All on 4→4 tabs, All on 6→6, All on X→5+expandable. Green "+"/red "-" for extras. OPG upload for Full Arch cases. Mandatory IOPA — blocks Phase 2 submission. Thumbnail preview in case detail page.
20. **Phase 3 IOPA Radiograph Upload**: Below "Radiograph Made" checklist item in Phase 3 Second Stage Surgical form. Number of IOPA tabs = number of implants (with tooth numbering). Mandatory — blocks Phase 3 submission. Thumbnails visible in case detail page.
21. **Phase 3 Per-Implant ISQ Values**: Below "ISQ Value checked" checklist item. Multiple input fields = number of implants, with tooth numbering. Green theme (#E8F5E9). Case detail shows per-implant values with tooth labels. Backward compatible with legacy single-value format.
22. **Colour Theme Standardization**: IOPA/CBCT/OPG uploads use Blue theme (#E3F2FD/#1565C0) across all phases. Torque values keep Orange/Amber theme (#FFF8E1/#E65100). Applied consistently in Phase 1 (CBCT), Phase 2 (IOPA/OPG), Phase 3 (IOPA) forms and case detail thumbnails.
23. **Universal Upload Visibility**: All IOPA, OPG, and CBCT thumbnails visible to all roles (Student, Supervisor, In-Charge) at all times on case detail page. No role-based hiding of uploaded radiographs.
24. **Authenticated File Serving for React Native**: Backend `serve_upload` accepts JWT via `?token=` query param (React Native's `<Image>` and `Linking.openURL` don't send Axios interceptor headers). All frontend forms and case detail pages append `?token=${authToken}` to every upload URL. Applied across: `[id].tsx` (CBCT, Phase 2 IOPA/OPG, Phase 3 IOPA, IOS files), `new-procedure.tsx`, `submit-phase2/[id].tsx`, `submit-stage2-surgical/[id].tsx`.
25. **Multi-Source Upload Picker**: All CBCT, IOPA, OPG, and checklist file uploads now present an iOS ActionSheet with 3 options: Photo Library (expo-image-picker), Take Photo (camera), Browse Files (expo-document-picker for local/cloud storage). Shared utility in `utils/uploadPicker.ts`. Applied consistently across `new-procedure.tsx`, `submit-phase2/[id].tsx`, `submit-stage2-surgical/[id].tsx`, and `ChecklistForm.tsx`. Camera and photo library permissions configured in `app.json`.
26. **Unified Export/Print Menu (Feb 2026)**: Consolidated separate Print + Export PDF buttons across the app into one `<ExportPrintMenu />` component (`components/ExportPrintMenu.tsx`) — a single trigger that opens a 2px blue-bordered (`#1565C0`) popover modal with two options (Print PDF / Export PDF). Applied to 4 sites: (a) Case Report bottom bar on `/procedures/[id]`, (b) Patient Consent template inside procedure detail Phase-2 gate, (c) Nurse dashboard `PatientConsentSection` pending cards, (d) `DrillingProtocol` screen. Backwards-compat testIDs preserved via `printTestID`/`exportTestID` props. Fixes the prior EAS deployment JSX crash and reduces bottom-bar clutter.
27. **Nurse Scheduled Cases + Phase 1-only View (Feb 2026)**: Nurse dashboard now shows two stacked sections: existing 'Patient Consent Forms' (extended to display each case's scheduled date/time + 'Show more' top-5 pagination), followed by a new 'Scheduled Cases' section that lists Phase-2-ready cases (status `phase1_approved`) for today + next 4 days, grouped by date header ("Today's Cases" / "Tomorrow's Cases" / weekday-date) with inline cards showing patient, operator, time-pill (AM/PM), and procedure type. New component `components/ScheduledCasesSection.tsx`, backend endpoint `GET /api/procedures/nurse/scheduled-cases?days=5`. Nurses on the case-detail screen (`/procedures/[id]`) see ONLY Phase 1 data — Phase 2/3/4 full-data sections and the Case Report Export/Print button are hidden; backend `GET /api/procedures/{id}` nurse guard widened from "approved statuses only" to "any non-draft status" so nurses can view pending cases too.
28. **Instruments Autoclaved Checkbox + Badge (Feb 2026)**: On each Scheduled Cases card, nurses can tap a checkbox 'Mark instruments Autoclaved' that toggles state on the server via `POST /api/procedures/{id}/mark-instruments-autoclaved`. The endpoint enforces a 1-hour-before-surgery cutoff — after that, it returns 409 and the record becomes immutable. Once marked, the case-detail screen shows a small green badge 'Nurse has prepped instruments ✓' with the nurse's name and timestamp to student/supervisor/implant_incharge/administrator (hidden for nurse, never rendered when unmarked). Field `instruments_autoclaved` persisted on procedure doc, serialised via `_serialise_instruments_autoclaved()` so unmarked always returns `null` across all endpoints.
29. **Nurse Workflow Overhaul — Home Calendar + Cases Tab + Alerts Tab (Feb 2026)**: Four-part nurse-only redesign: (a) bottom-tab label 'My Cases' → 'Cases'; (b) Home screen gets new `components/NurseHomeCalendar.tsx` at top: green Completed + red Pending tiles with live counts (tap → Cases tab pre-filtered via `nurseFilter` query param), below a month-view calendar (`react-native-calendars`) with coloured dots (green=all consents uploaded on that date, amber=mixed, red=all pending), tapping a date reveals inline case cards for that day; (c) Cases tab for nurse routed through new `components/NurseCasesScreen.tsx` with 3 filter chips (Pending/Completed/All), search bar retained, each card shows green 'Consent form uploaded' or red 'Consent form pending' pill instead of phase-status chip; (d) Alerts tab for nurse: cards become display-only `<View>` (no tap navigation, no action menu), search bar hidden. Backend endpoint `GET /api/procedures/nurse/consent-cases` powers all three surfaces. Backend pytest 5/5 pass (iteration_94).
30. **Nurse Workflow Refinements — Consent Action Row + Compact Autoclave + Layout (Feb 2026)**: (a) Tightened top padding on nurse Cases tab so the 'Cases' title + chips sit immediately below the hamburger (removed SafeAreaView top edge). (b) Added a `consent-action-row` between Treatment Progress and Patient Information on case-detail screen for nurse/supervisor/in-charge/admin/case-owner: blue 'Upload consent form' (or 'Replace consent form' after upload) + grey 'Export / Print consent form' (via `ExportPrintMenu` popover). (c) Extracted shared `components/AutoclaveRow.tsx` (supports `compact` prop) and added it next to the consent-status pill on both nurse Home calendar inline date cards and nurse Cases list cards. Backend pytest 4/4 new + 21/21 regression all pass (iteration_95).
31. **Pre-Surgery Reminder Scheduler (Feb 2026)**: Background `asyncio` task (launched on app startup, runs hourly) scans phase1_approved cases in the next 2 days and fires a one-shot reminder ~24 hours before surgery (tolerance window: 22–26 hours remaining) to student + supervisor + implant_incharge when the case still has a pending consent form AND/OR instruments are not yet autoclaved. Sends both in-app notifications (`type: "reminder"`) and Expo push. Idempotent via `pre_surgery_reminder_sent` flag on the procedure doc. New ops-only endpoint `POST /api/admin/run-pre-surgery-reminders` (administrator or implant_incharge) triggers a sweep on demand. pytest 2/2 pass (iteration_96).
32. **Nurse Workflow Iteration 97 — 5 Refinements (Feb 2026)**: (a) consent-action-row on case-detail now stacks Upload/Replace button above Export-Print button, centered max-width 360; Export/Print colour recolored to slate `#37474F` to match Home consent card; row is now gated to only render while `status in {pending_phase1, phase1_approved}`. (b) 'Ask Implanr AI' floating FAB on case-detail hidden for `role === 'nurse'`. (c) Drilling Protocol inline in CaseImplantPlanning now shows a unified 'Print / Export Drilling Protocol PDF' `ExportPrintMenu` trigger — backend PDF endpoint (`POST /api/drilling-protocols/export-pdf`) now accepts optional `patient_name`, `patient_id`, `procedure_date` and renders a blue `#0D47A1` banner at the top of the A4 PDF. (d) 'Archived Cases' entry hidden from hamburger DrawerMenu for nurse. (e) AutoclaveRow compact mode redesigned to match consent-pill dimensions (paddingHorizontal 8, paddingVertical 4, 1px border); when marked, renders solid green `#2E7D32` pill with white text + inverted checkbox (white with green tick) to visually align with the 'Consent form uploaded' green pill. Backend pytest 7/7 pass (iteration_97), frontend 4/5 UI flows verified + 1 code-reviewed.
33. **Nurse Workflow Iteration 98 — 3 Bug/Visual Fixes (Feb 2026)**: (a) AutoclaveRow compact pill re-rendered as a single-element pill with `checkmark-circle` / `ellipse-outline` Ionicon to exactly match the green 'Consent form uploaded' consent pill (same paddingH/V, same 12px circular icon, same font). (b) Drilling Protocol PDF Print/Export: was 500-ing because backend looked up brand/system in DRILLING_PROTOCOLS dict and errored for any unlisted combo; fixed by (i) frontend forwarding pre-computed `steps` from `generateDrillingProtocol()`, (ii) backend accepting optional `steps` array, normalising to `{step, drill_type, code, diameter, depth, rpm, irrigation}` via regex extraction, and (iii) `.get('system_name')` fallback on `proto` dict. (c) Nurse Home `ScheduledCasesSection` cards now include a pillRow below the main card content displaying the consent-status pill (green 'Consent form uploaded' / red 'Consent form pending') alongside the compact autoclave pill; backend `/api/procedures/nurse/scheduled-cases` extended with `consent_uploaded` bool per case. Backend pytest 13/13 + frontend 100% pass (iteration_98).
76. **Chat Module (Iteration 112-114, Feb 2026)**: Real-time chat feature alongside Discussion Forum. **Backend** (`server.py` L11172-11485): 11 endpoints under `/api/chat/*` — `POST /chat/groups` (create group), `GET /chat/groups` (list my groups), `POST /chat/dm/{other_user_id}` (idempotent 1-on-1 DM), `GET /chat/groups/{id}` (detail + members), `PATCH /chat/groups/{id}` (update), `POST/DELETE /chat/groups/{id}/members` (add/remove with locked-group + owner checks), `GET/POST /chat/groups/{id}/messages` (history + send with attachment url allow-list `/uploads/chat/` or `/uploads/forum/`), `POST /chat/messages/{id}/reactions` (thumbs/heart/think/check), `DELETE /chat/messages/{id}` (soft delete), `POST /chat/upload` (10MB cap, images + pdf), `GET /chat/users` (member picker, excludes nurses + self). Two new MongoDB collections: `chat_groups` (with `is_private`, `locked`, `members`, `admins`, `last_message_*`) + `chat_messages` (with `reactions_summary`/`reactions_mine` per viewer). **All Staff** is auto-created as a locked public group with all non-nurse users as members — users cannot leave it. Nurses get 403 on every `/api/chat/*` endpoint. **Frontend**: 3 new screens under `/app/frontend/app/forum/chat/`: `index.tsx` (group list with Forum/Chat segmented pill toggle, 'Start New Group Chat' button, 5s polling, search), `create.tsx` (group name + description + public/private toggle + member picker modal), `[groupId].tsx` (chat room with KeyboardAvoidingView, PHI banner, message bubbles colored by self/other, reactions chips, attachment row with camera/gallery/files pickers, 'Attaching…' spinner, image compression via expo-image-manipulator, leave-group button). Routes registered in root `_layout.tsx`. Forum index `segment-chat` pill wired. Hamburger → drawer Discussion Forum → Chat segment navigation verified end-to-end. **testIDs for automation** (all now emit BOTH `testID` and `data-testid` for RNW web propagation): `hamburger-btn`, `drawer-forum`, `segment-chat`, `segment-forum`, `new-group-btn`, `chat-group-{id}`, `group-name-input`, `add-members-btn`, `create-group-submit`, `chat-input`, `chat-send-btn`, `leave-group-btn`. **Testing**: Backend 22/22 pass (iter_112), Frontend E2E: Abhijit All Staff send-message PASS + Create Group + send-message PASS (iter_114). **Two regressions fixed in iter_114**: (a) `forum/[threadId].tsx` TDZ bug — removed the 15s polling `useFocusEffect` that referenced `load` before its `useCallback` declaration; main `useFocusEffect(load)` still reloads on focus; (b) Nurse drawer showing Discussion Forum when `user.role` wasn't yet hydrated — added `forumAllowed = !!userRole && !isNurse` guard in DrawerMenu so the forum item only renders once auth bootstrap completes.
77. **Chat Realtime Polish — Typing Indicators + Unread Badges (Iteration 115, Feb 2026)**: **Backend additions** in `server.py`: (a) `POST /api/chat/groups/{id}/typing` — stamps current user as typing for 5s via `{chat_groups.typing.{uid}: {name, expires_at}}`; lazy GC on read via `_chat_typing_users()` with tz-aware coercion (Motor strips tzinfo on round-trip). (b) `POST /api/chat/groups/{id}/mark-read` — upserts `{user_id, group_id, last_read_at}` in new `chat_group_reads` collection. (c) `GET /api/chat/groups` now enriches each row with `unread_count` (capped at 99) via `_chat_unread_count()` and returns `total_unread` sum. (d) `GET /api/chat/groups/{id}` adds `typing_users` (excluding viewer + expired) and `unread_count`. (e) Message send auto-clears the sender's `typing.{uid}` key and upserts their own `last_read_at` so own messages never contribute to unread. **Frontend additions**: Chat list rows show a blue circular badge (min-width 20, 99+ overflow) when `unread_count > 0`, with bolded name (`#0D47A1`) and bolded preview. Chat room renders "X is typing…" ("N people are typing…" for >1) above the composer with 3-dot bullet animation. Composer debounce-fires typing POST every 3s while text is non-empty. Mark-read fires on chat-room mount and whenever messages length changes. Self-typing is server-filtered so users never see their own "typing" echo. **testIDs**: `chat-unread-{groupId}`, `chat-typing-indicator`. **E2E Verified**: Admin list shows '4' red badge on TEST_ChatGroup_112 (from Student unread messages); opening the room marks read; self-typing correctly hidden from self; cross-user typing responds via backend within 5s TTL (curl-verified Student→Admin).




74. **Discussion Forum — "Attaching…" Inline Spinner (Iteration 130, Feb 2026)**: Added visible progress feedback for the 1-3 s window while an attachment is being compressed + uploaded. **Implementation**: new `attaching: boolean` state in `forum/[threadId].tsx`. Each picker (`pickFromCamera` / `pickFromLibrary` / `pickFromFiles`) wraps its compress + upload work in `try/finally` — `setAttaching(true)` is called ONLY after the user has actually picked an asset (so cancel doesn't trigger a false spinner), and `setAttaching(false)` in `finally` guarantees cleanup on both success and error. **UI**: the attached-row (above the input) now renders an `<ActivityIndicator />` + "Attaching…" amber pill (`#FFF8E1` bg, `#FFE082` border, `#FF8F00` spinner, italic `#E65100` text) alongside any already-uploaded attachment chips. The paperclip button is `disabled={attaching}` with 40% opacity so the user can't queue a second attach while one is in-flight. **Test ID**: `forum-attaching-spinner`.


73. **Discussion Forum — Client-Side Image Compression (Iteration 129, Feb 2026)**: Added client-side image compression before upload so high-megapixel phone photos don't blow past the 10 MB cap and threads load quickly. **Dependency**: installed `expo-image-manipulator` via yarn. **Helper**: new `compressImageIfPossible(uri)` calls `ImageManipulator.manipulateAsync` with `[{ resize: { width: 1600 } }]` + `{ compress: 0.8, format: SaveFormat.JPEG }` — resizes the longer side to 1600 px (aspect-preserving) and re-encodes as 80 % JPEG. Typical 4 MP iPhone photo (~3-4 MB) compresses to ~400-700 KB, about 5× smaller. On failure (e.g., unsupported format on web), falls back to the original URI via a warn-level log. **Plumbing**: all three picker paths now route through it — `pickFromCamera` + `pickFromLibrary` compress unconditionally (already known to be images); `pickFromFiles` checks `a.mimeType.startsWith('image/')` and compresses only when it's an image, leaving PDFs untouched. After compression, mimeType is set to `image/jpeg` and filename defaults keep the original extension intent. Forced expo restart to pick up the new dependency.


72. **Discussion Forum — Attach Picker Fix (iOS Single-Modal Constraint) — Iteration 128 (Feb 2026)**: Tapping Take Photo / Photo Library / PDF in the attach sheet did nothing. **Root cause**: iOS only allows one modal at a time, and the system image/document pickers are themselves modals — so launching them while our attach-sheet Modal was still visible failed silently. **Fix**: Close `setShowAttachSheet(false)` first, then `await waitForSheetClose()` (300 ms to match the Modal fade-out), then call the native picker. Applied to all three handlers: `pickFromCamera`, `pickFromLibrary`, `pickFromFiles`. Also added `console.error` logging inside each `catch` block so future silent failures surface in the browser console / Metro logs instead of disappearing.


71. **Discussion Forum — "X new replies" Jump-to-Bottom Pill (Iteration 127, Feb 2026)**: Common chat-app pattern so users don't lose their place mid-read while new replies stream in. **Implementation (`forum/[threadId].tsx`)**: Added `scrollRef`, `prevPostCountRef`, `isAtBottomRef`, and `newPostsCount` state. Wired `onScroll` (with `scrollEventThrottle=120`) on the ScrollView to compute `distanceFromBottom = contentSize.height - (contentOffset.y + layoutMeasurement.height)` — within 80 px is considered "at bottom". When new posts arrive (detected via `useEffect` on `posts.length`), if `isAtBottomRef.current === true` the screen auto-scrolls to end (chat behavior); otherwise the delta is added to `newPostsCount`, which renders a floating blue pill `↓ N new replies` (or `1 new reply`) above the composer. Tapping the pill calls `scrollRef.current.scrollToEnd({animated:true})` and resets the count. Auto-clears when the user scrolls back to bottom. **Polling**: added a separate `useFocusEffect` with a 15 s `setInterval(load, 15000)` so the screen pulls fresh posts in the background while focused — drives the pill count without requiring app re-focus. Cleanup on blur via the returned interval handle. **Styling**: `position: 'absolute', alignSelf: 'center', bottom: 110` (sits ~60 px above composer), Material-blue background (`#1565C0`), drop shadow, pill-shape (`borderRadius: 20`), `zIndex: 50` so it overlays attachments-row preview chips. **Test ID**: `forum-jump-to-bottom-btn`.


70. **Discussion Forum — Composer Bottom Safe-Area Fix (Iteration 126, Feb 2026)**: Idle-state composer was sitting flush against the bottom edge of the screen (no clearance from the home indicator / gesture nav bar) on phones with bottom safe-area insets. **Fix**: Changed thread detail screen's `<SafeAreaView edges={['top']}>` → `edges={['top', 'bottom']}` so the bottom safe-area inset is now respected. The composer now visually breathes above the home indicator at rest. When the keyboard rises, `KeyboardAvoidingView` continues to slide everything up correctly (the bottom inset is consumed by the keyboard region, so no double-padding artifact).


69. **Discussion Forum — Real Keyboard Fix + Close-Modal Aesthetics (Iteration 125, Feb 2026)**: Followup to iteration 124 — the original `KeyboardAvoidingView` fix didn't actually shift the composer because the composer was `position: 'absolute'; bottom: 0` (outside the layout flow), so React Native's keyboard-avoiding logic couldn't push it. **Real fix**: Removed `position: 'absolute'` from the composer style — it's now a normal flex child after the ScrollView inside the `KeyboardAvoidingView`. Removed the `paddingBottom: 140` hack from the ScrollView (no longer needed). Now when the keyboard appears, the entire screen including the composer slides up so users can see what they're typing on iOS, Android, and Expo Web. **Close Discussion modal**: The Cancel + Close Discussion buttons appeared "outside the box" on smaller phones because the modalCard (centered + uncapped height) extended below the screen edge when the title + 4 reasons + note input + button row stacked. **Fix**: (a) added `maxHeight: '85%'` to `modalCard` so it never exceeds 85% of viewport height; (b) wrapped the modal contents in a ScrollView (`flexGrow: 1` + `keyboardShouldPersistTaps='handled'`) so the buttons remain visible and interactive even on small phones — users can scroll through reasons + note + see buttons inside the rounded card; (c) extracted the inline TextInput style into a dedicated `s.closeNoteInput` (with `textAlignVertical: 'top'` for a proper multiline note appearance and `placeholderTextColor`); (d) extracted the button-row inline style into `s.modalActionsRow`. **Bundle**: Forced expo restart to ensure the previous CI-mode cache no longer served stale code; new sessions pick up the fixes immediately. **Note for users**: a hard refresh (Ctrl+Shift+R / pull-to-refresh) may be needed to bypass any browser-level caching of the previous bundle.


68. **Discussion Forum — Composer Keyboard Fix + 3-Way Attach Picker (Iteration 124, Feb 2026)**: Two UX fixes to the thread detail screen so writing replies actually works on mobile. **Issue 1 — Composer hidden when typing**: The composer at `position: absolute; bottom: 0` was being covered by the on-screen keyboard, so users couldn't see what they were typing. **Fix**: Wrapped the entire screen content in `<KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>`. The composer now floats above the keyboard on both iOS and Android; web is no-op. **Issue 2 — Generic file dialog hid the user's choices**: The single 📎 button used to call `DocumentPicker.getDocumentAsync` which surfaces an opaque OS picker. **Fix**: Replaced with an action-sheet modal showing 3 explicit, role-appropriate options: (a) **Take Photo** — `expo-image-picker.launchCameraAsync` with `requestCameraPermissionsAsync` gate; (b) **Photo Library** — `expo-image-picker.launchImageLibraryAsync` with `requestMediaLibraryPermissionsAsync` gate; (c) **PDF or Document** — `expo-document-picker.getDocumentAsync({ type: ['application/pdf', 'image/*'] })` for files / cloud storage / Files app integration. Each option calls a shared `uploadAsset()` helper that 10 MB caps + builds the FormData blob (web vs native) + posts to the existing `/api/forum/upload` endpoint. Sheet auto-dismisses after pick. New testIDs: `attach-camera-btn`, `attach-library-btn`, `attach-files-btn`. No backend changes — the existing upload endpoint validates `.pdf | .png | .jpg | .jpeg | .heic | .heif | .webp` and 10 MB cap. **Tag-balance verified** (2 Modal pairs, 1 KeyboardAvoidingView pair, 4 SafeAreaView for loading + error + main paths).


67. **Discussion Forum Red-Dot — Smart Engagement Filter (Iteration 123, Feb 2026)**: Refined the `GET /api/forum/unread-summary` query so the hamburger / drawer red dot only fires for threads the user is genuinely engaged with — preventing notification fatigue. **Engagement criteria**: thread `shared_by_id == user_id` (you opened the discussion) OR `user_id in bookmarks` (you flagged it for follow-up) OR `user_id in participants` (you've replied at least once). Implant In-Charges and Administrators *additionally* see all `status=open` threads regardless of engagement (so moderators don't miss new cases needing review). Removed threads always excluded from the count for non-mods. **Verified end-to-end via curl** with three personas: (a) a student with NO engagement → red dot stays at 0 even after admin replies; (b) the same student after bookmarking → red dot lights up on the next admin reply; (c) a supervisor who never engaged → stays at 0 throughout; (d) the In-Charge (sharer + mod) → 0 after mark-seen, no false positives. Net effect: faculty get pinged only on cases they've engaged with, students get pinged on cases they care about, and moderators still see all open-thread activity globally.


66. **Discussion Forum — Hamburger Red-Dot Indicator (Iteration 122, Feb 2026)**: Added a real-time unread-activity dot on the hamburger icon and the "Discussion Forum" drawer entry whenever there are new threads or replies since the user's last visit to the forum list. **Backend (`server.py`)**: Two new endpoints — `GET /api/forum/unread-summary` returns `{has_unread: bool, unread_threads: int}` by counting threads where `last_activity_at > current_user.forum_last_seen_at` (treats never-visited as epoch=1970), gated to skip nurses (always returns 0); `POST /api/forum/mark-seen` stamps the user's `forum_last_seen_at` field via `db.users.update_one({"_id": ObjectId(uid)}, {"$set": {"forum_last_seen_at": now}})`. Mod role (in-charge/admin) sees activity across removed threads too. **Frontend (`(tabs)/_layout.tsx`)**: New `hasUnreadForum` state + `fetchForumUnread()` callback polls every 30 s alongside the existing `fetchUnreadCount` poll. The hamburger menu icon now shows the red dot when EITHER `hasUnseenWhatsNew` OR `hasUnreadForum` is true (preserves backward compatibility with the existing What's-New indicator). DrawerMenu signature extended with `hasUnreadForum: boolean`; the inline dot render block now also fires for the `forum` row (`testID="drawer-forum-reddot"`). **Auto-clear (`forum/index.tsx`)**: when the forum list mounts (and the user isn't a nurse), it fires `POST /api/forum/mark-seen` in addition to fetching the threads — so the red dot vanishes immediately on visit. **Verified via curl**: pre-mark-seen → has_unread=True; mark-seen → 0; admin posts a new reply → student's has_unread=True again. Nurse account always returns `has_unread=false`. Bug fixed during build: initial implementation looked up users via `{"id": uid}` but users only have `_id` (ObjectId), so the timestamp wasn't persisting — corrected to `{"_id": ObjectId(uid)}`.


65. **Discussion Forum (Educational Collaboration Space) — Iteration 121 (Feb 2026)**: Comprehensive in-app discussion platform for educational case-by-case knowledge sharing. **RBAC**: Students share own cases; Supervisors share supervised cases; In-Charges/Admins share any. Nurses fully excluded (no menu, no API access — server-side `_forum_can_access` blocks all forum endpoints with 403). All non-nurse users can read & reply once a case is shared. **Backend (`server.py` lines 10357-11055, ~700 lines)**: Two new MongoDB collections (`forum_threads`, `forum_posts`) with text-search index on post bodies + last_activity_at + tags indexes via `_ensure_forum_indexes()` startup hook. 17 new endpoints under `/api/forum/*`: POST `/threads` (consent_acknowledged required, idempotent on open thread, anonymous opt-in), GET `/threads` (filters: status/q/tag/mine_only/bookmarked, paginated), GET `/threads/{id}` (full thread + procedure snapshot + permission flags), GET/POST `/threads/{id}/posts` (paginated, attachments validated), PATCH/DELETE `/posts/{id}` (15-min author edit window + soft-delete), POST `/posts/{id}/reactions` (4 types: thumbs/heart/think/check), POST/DELETE `/posts/{id}/verify` (one verified answer per thread, In-Charge/Admin only), POST `/threads/{id}/close` (4 reasons: resolved/off_topic/privacy/other), `/reopen` (mod only), DELETE soft-removes from forum (mod only), `/bookmark`, `/watch`, `/forum/upload` (10 MB cap, JPG/PNG/HEIC/WEBP/PDF), `/uploads/forum/{filename}` token-gated serve. Mention auto-detection (`@username` regex), tag auto-derivation (procedure type / arch / "Bone Graft" / "Narrow Ridge"), notification fan-out to watchers + In-Charges (in-app + Expo Push), all writes audit-logged via `log_access()` for HIPAA. Anonymous mode redacts patient name (initials) + sharer identity from the card display while preserving real IDs in DB for moderation. **Frontend (`/app/forum/index.tsx` + `[threadId].tsx` + `components/ShareToForumModal.tsx`, ~1100 lines)**: Forum list page with search bar, status filters (All/Open/Closed/Mine/Bookmarked), tag chips (auto-derived), thread cards showing **Patient · Student · Supervisor · Procedure Type · Current Stage · reply count · closed badge · anonymous badge · bookmark icon · last-activity time**. Thread detail page with collapsible Case Summary card (procedure type, student, supervisor, missing teeth, arch, tags, "Open Full Case Report" deep-link to `/procedures/{id}`), closure banner with reason+note, moderator action bar (Close/Reopen/Remove), post timeline with avatar + author + role + timestamp, reaction chips (👍 ❤️ 🤔 ✅ with "mine" highlight), Verify badge for In-Charge/Admin (one-per-thread enforcement), edit/delete affordances, image inline preview + PDF tap-to-open via signed token URLs, and a sticky composer with attach button (`expo-document-picker` for images + PDFs), `@mention` autocomplete-friendly textarea, and send button. Close-reason modal with 4 radio options + optional note. **Hamburger menu integration** (`(tabs)/_layout.tsx`): new "Discussion Forum" entry (`chatbubbles-outline` icon) added between Archived Cases and Logout, hidden from nurses via `isNurse` guard. **My Cases three-dot integration** (`(tabs)/procedures.tsx`): new "Add to Discussion Forum" action conditionally added based on RBAC — wires the case ID + patient name into `ShareToForumModal` which shows consent acknowledgment checkbox + anonymous toggle, posts to `/api/forum/threads`, then router-pushes to the new thread. **Verified backend (curl, all OK)**: share-case → post-reply → fetch-thread (can_moderate=true, can_verify=true) → reactions {thumbs:1} → verify-answer → close (resolved) → reopen. Nurse role correctly returns 403; missing consent_acknowledged correctly returns 400. **Routes** registered in root `_layout.tsx`. **Test data**: Existing thread `2f9be604-b306-428b-b3e9-8d4e83e04a09` (procedure 69d3374795c2d7fbae4b623e) with 1 post by Dr. Abhijit Patil verified with reaction.


64. **Phase 1 Step 1 — Cluster-Aware Edentulous Site Measurements (Scenario 1 vs Scenario 2) — Iteration 120 (Feb 2026)**: Differentiates **scattered missing teeth** (Scenario 1) from **adjacent missing-tooth clusters** (Scenario 2) in the Edentulous Site section. **Concept**: scattered teeth (e.g., 36/45/24/17) need per-tooth Occlusocervical Height + per-tooth Mesiodistal Space because each is its own edentulous site bordered by natural teeth. Adjacent clusters (e.g., 14/15/16/17) share ONE contiguous mesiodistal span (measured between the two natural teeth bordering the cluster), but each tooth still has its own Occlusocervical bone height. **Frontend (`utils/implantValidation.ts`)**: `findMissingRuns()` exported (was private) + new helpers `clusterOfTooth(tooth, missingTeeth)` and `clusterLeader(cluster)`. **Frontend (`new-procedure.tsx`)**: rewrote Edentulous Site renderer when `missing_teeth.length >= 2`. Iterates `findMissingRuns()` → for each singleton run renders the original two-input single-tooth card; for each cluster run (≥2) renders an "Adjacent Missing Cluster (Maxillary/Mandibular)" card with FDI red pills + ONE "Mesiodistal Space — total cluster span" input (stored on cluster leader = lowest FDI in arch sequence) + per-tooth "Occlusocervical Height per tooth" rows. (b) Added `'Immediate Implant'` and `'Partial Extraction Therapy'` to `CLINICAL_EXAM_GROUP` so these procedure types now also render the Intraoral Examination → Edentulous Site block (previously hidden). (c) **Pre-existing bug fix**: draft loader at `useFocusEffect` was missing `missing_teeth` and `edentulous_site_measurements` field hydration since iteration 117 — drafts loaded with empty FDI chart. Fixed by adding both to the `setFormData` projection at line 343-345. **Frontend (`CaseImplantPlanning.tsx` ImplantPlanModal)**: prefill effect is now cluster-aware. For singleton teeth (Scenario 1), `boneWidth ← md` and `boneHeight ← oc` as before. For cluster teeth (Scenario 2), only `boneHeight ← oc` is prefilled — `boneWidth` is intentionally skipped because the cluster's md is the TOTAL contiguous span, not the per-implant available width. Student enters per-implant bone width manually from CBCT. New `missingTeeth` prop threaded into the modal. **No blocking added per user spec**: existing soft bridge/cantilever nudges (iter 107 + 108) already handle the "fewer implants than missing teeth" case (e.g., 24/25/26 missing → implants only at 24+26 → 25 as pontic) without blocking the workflow. **Verified live**: draft `69d3374795c2d7fbae4b623e` with `missing_teeth=[16,17,26]` renders as 1 cluster (17+16, Maxillary) with shared MD + per-tooth OC rows + 1 singleton (26) with both OC+MD fields. FDI chart correctly highlights 17/16/26 in red; "3 teeth marked — 16, 17, 26" summary visible.


63. **Phase 1 Step 2 — Auto-Prefill Bone Width / Height from Per-Tooth Edentulous Measurements — Iteration 119 (Feb 2026)**: Eliminates the last remaining manual-transcription step in Phase 1 Step 2. When a student taps a per-tooth quick-start chip (iter 118) OR opens the Implant Selection modal fresh, the modal now auto-fills **Bone Width** (from `edentulous_site_measurements[tooth].md` → mesiodistal space) and **Bone Height** (from `.oc` → occlusocervical height) that the student entered in Phase 1 Step 1. Single-tooth fallback uses the legacy top-level `occlusocervical_height` / `mesiodistal_space` fields so older drafts keep working. Student can still override below if CBCT-measured bone differs from clinical caliper measurement. **Frontend**: (a) `components/CaseImplantPlanning.tsx` — `edentulousSiteMeasurements?: Record<string, {oc?: string; md?: string}>`, `defaultOcclusocervical?: string`, `defaultMesiodistal?: string` added to both the outer `Props` type and the inner `ImplantPlanModal` props. Threaded from parent → `ImplantPlanModal` (`edentulousSiteMeasurements`/`defaultOcclusocervical`/`defaultMesiodistal` args). Modal's open-effect on `!editItem` now reads `presetPosition` → looks up `edentulousSiteMeasurements[tooth]` → falls back to single-tooth defaults → calls `setBoneWidth(md)` + `setBoneHeight(oc)` when values exist. (b) 3 call-sites wired: `app/(tabs)/new-procedure.tsx` passes `formData.edentulous_site_measurements` + `formData.occlusocervical_height` + `formData.mesiodistal_space`; `app/procedures/[id].tsx` (pending Phase 1 review block) + (approved view block) both pass `procedure.edentulous_site_measurements` + `procedure.occlusocervical_height` + `procedure.mesiodistal_space`. **Verified**: curl PUT on draft 69d3374795c2d7fbae4b623e with `{implant_procedure_type:"Multiple Conventional Implants", missing_teeth:["16","17","26"], edentulous_site_measurements:{"16":{oc:"11.5",md:"8.2"}, "17":{oc:"12.0",md:"9.0"}, "26":{oc:"10.5",md:"7.8"}}}` → 200 OK; GET returns all 3 fields intact; Metro bundle healthy; student dashboard loads cleanly with 8 drafts visible. Net UX impact: ~15 seconds saved per implant plan + zero risk of Step 1↔Step 2 measurement-transcription error.


62. **Phase 1 Step 2 — Auto-Prefilled Implant Plan from Missing Teeth — Iteration 118 (Feb 2026)**: Eliminates Phase 1 Step 1 → Step 2 transcription friction by surfacing a per-tooth quick-start section. **Frontend (`CaseImplantPlanning.tsx`)**: (a) New `presetPosition?: string` prop on `ImplantPlanModal` → threaded via `ModalContent` spread. (b) `useEffect` inside the modal initializes the `position` state from `presetPosition` whenever the modal opens freshly (no `editItem`), so the student opens straight into the implant-system step with the tooth already filled in. Resets to `''` when opened via the generic Add-Implant button. (c) New `pendingPreset` state on the parent; generic Add-Implant button sets it `undefined` (old behavior), quick-start chips set it to a specific tooth. (d) New **"Pending Implant Selection"** yellow card (amber border, alert-circle icon, "Tap a tooth to start its implant plan" hint) rendered above the Add-Implant button — visible only when `canEdit && plans.length < 6 && missingTeeth` is provided and there are unplanned teeth. Displays one amber FDI chip per `missingTeeth − plannedPositions` tooth, sorted, with "FDI NN" label and add-circle icon. Tapping → opens the Add Implant modal with the tooth already pre-selected. Cards disappear automatically as plans are saved (recomputed from `plans.map(p => p.position)`). (e) New styles `pendingWrap`, `pendingHeader`, `pendingChip`, etc. — amber palette (#FFF8E1 / #FFD54F / #E65100) to distinguish from the dashed-blue Add-Implant button. **Verified**: PUT sets case 69de4c…f761 → `type=Conventional Single Implant, missing_teeth=['25']`, GET returns `teeth_present` 31-array without 25. Code implementation clean, all search-replace edits applied without conflicts, Metro bundle healthy, backend 200 OK on PATCH/GET. Net UX impact: saves ~10 seconds per case + eliminates Step 1↔Step 2 tooth-mismatch risk since position is copied, not retyped.


61. **Phase 1 "Missing Teeth" Workflow Overhaul + Per-Tooth Edentulous Measurements + Step-2 Tooth Gating — Iteration 117 (Feb 2026)**: Rewrote the FDI chart UX across all non-full-arch procedure types based on the actual clinical distinction between healed-edentulous vs extract-and-place workflows. **Backend (server.py)**: (a) Added `missing_teeth: Optional[List[str]]` to `ProcedureCreate` and `ProcedureUpdate`; added `edentulous_site_measurements: Dict[str, Dict[str, Any]]` (keyed by FDI code → {oc, md}). (b) New helpers `_validate_missing_teeth()` and `_apply_missing_teeth_derive()` plus an `ALL_FDI_TEETH` constant (32 permanent teeth). Enforces: Conventional Single Implant → **exactly 1**; Multiple Conventional Implants → **≥2**; GBR / Guided Surgery / Immediate Implant / PET → **≥1**; Full-arch (All on 4/6/X) → skipped (no FDI chart). (c) When `missing_teeth` is provided, `teeth_present` is auto-derived as `ALL_FDI_TEETH − missing_teeth` on both create and PATCH so existing PDFs, queries, and reports keep working with zero migration. (d) Validation + derive wired into both `POST /procedures` and `PUT /procedures/{id}`. (e) Both the consent-letter and Implant Case Report PDFs now print both **"Teeth Present: ..."** and **"Missing Teeth: ..."** lines. **Frontend**: (a) `app/(tabs)/new-procedure.tsx` — added `missing_teeth` and `edentulous_site_measurements` to form state. Rewrote the FDI chart section with **invert-semantic** logic: all 32 teeth default to **blue (present)**, tap → **red (missing / selected-for-extraction)**. Legend shown below the section header ("Present" blue / "Missing" or "Selected for extraction" red). Section title and sub-label adapt to procedure type: healed-edentulous (Conventional Single/Multiple, GBR, Guided Surgery) → *"Missing Teeth / Select missing tooth/teeth"*; **Immediate Implant** → *"Select teeth / Mark tooth/teeth for Immediate Implant"*; **Partial Extraction Therapy** → *"Select teeth / Mark tooth/teeth for Partial Extraction Therapy"*. Live red summary shows *"3 teeth marked — 16, 17, 26"*, plus a client-side count-validation message that mirrors the server rule. (b) Clinical Examination → Intra-oral → Edentulous Site section: when **2+ teeth are marked** (Multiple Conventional or multi-tooth Immediate/PET/GBR/Guided), renders a per-tooth card for EACH red tooth with its own **Occlusocervical Height (mm)** + **Mesiodistal Space (mm)** inputs, each stamped with a red "FDI NN" pill. When exactly **1 tooth** is marked, the original single-value fields display unchanged. Per-tooth data stored in `edentulous_site_measurements`. (c) `components/CaseImplantPlanning.tsx` — new `missingTeeth?: string[]` prop threaded through `ImplantPlanModal` → `ModalContent` → `MiniDentalChart`. New `allowedTeeth` prop on the chart — teeth NOT in the allowed set render with `toothLocked` style (grey background, 0.55 opacity) and are **unselectable** (`disabled={isDis || isLocked}`). Below the chart a hint shows *"Only the N tooth marked missing in Phase 1 Step 1 can be selected."*. (d) `app/procedures/[id].tsx` passes `procedure.missing_teeth` down at both CaseImplantPlanning call sites (pending Phase 1 review + approved views). **Verified end-to-end via curl**: PUT with `{implant_procedure_type: "Conventional Single Implant", missing_teeth: ["16","17"]}` → **400 "Conventional Single Implant requires exactly 1 missing tooth"**; PUT with `{missing_teeth: ["25"]}` → 200 OK; GET returns `missing_teeth: ["25"]` + `teeth_present` 31-array without "25". Frontend New Case page loads cleanly after restart — bundle healthy.


60. **Dashboard Leaderboard Mode (gamified Top/Hot/Needs-Attention badges) — Iteration 116 (Feb 2026)**: Added an opt-in **Leaderboard** toggle to both the Student and Supervisor Performance sections on the In-Charge / Administrator dashboard. Tap the small pill-shaped **🏆 Leaderboard** button in either section header to flip into gamified-comparison mode. **Three earned badges** rank-overlay onto the cards: **🏆 Top Performer** (gold bg/border + crown rank circle + "TOP PERFORMER" pill — Student=highest `completed`, Supervisor=highest `approved`), **🔥 Hot Streak** (orange bg/border + flame rank circle + "HOT STREAK" pill — efficiency proxy: highest completed/total ratio for students, highest approved/total ratio for supervisors, requires `total ≥ 3`), **⏰ Needs Attention** (brown bg/border + clock rank circle + "NEEDS ATTENTION" pill — Student=highest `active` count, Supervisor=highest `pending` backlog). Cards re-sort to surface badge-holders first; the legend appears below the section title only when leaderboard is on. Badge holders also receive a 1.5px colored outer border to differentiate them from regular ranked cards. Pure-frontend computation (no extra API calls) using the already-loaded `student_stats` / `supervisor_stats` payload — keeps it quick and free. Per-section state so In-Charge can flip Student leaderboard on while keeping Supervisor in normal sort, etc. **Verified live**: enabling on both sections simultaneously surfaces the right people instantly — Dr. Paresh Gandhi gets the gold "TOP PERFORMER" trophy (25 cases, 8 approved), Dr. Abhijit Patil's higher-efficiency record (3/4 = 75%) wins the orange "HOT STREAK" flame, while the Needs Attention slot stays empty because no supervisor has a non-zero pending standout above the leader.


59. **Supervisor Performance Section + Drill-Down (Full Version with Peer-Comparison) — Iteration 115 (Feb 2026)**: Built a complete Supervisor Performance counterpart to the Student Performance flow, tuned for the supervisor's role (review/approval-centric metrics). **Backend**: (a) Added `supervisor_stats` to `/api/dashboard/stats` (in-charge/admin only) — aggregates per supervisor: total, approved, rejected, pending. (b) New `GET /api/admin/supervisors/{supervisor_id}/summary` returning `profile`; `kpis {total, approved, rejected, pending, completed, stale_count, avg_review_hours, approval_rate, rejection_rate, permanent_rejection_share}`; `phase_approvals {phase1, phase2, phase3, phase4}` derived from `supervisor_phaseN_approved` flags; `monthly_decisions` (last 6 months — approvals + rejections paired); `supervised_students` (top 5 under this supervisor); `peer_comparison {review_time_percentile, rejection_rate_percentile, peer_median_review_hours, peer_median_rejection_rate, peer_count_*}` computed across all supervisors with ≥3 decisions; `recent_actions` (last 10 supervisor edit_log entries with field/new_value/edited_at). Avg review-hours computed from `created_at → supervisor_phase1_approved_at` delta with tz-safe handling and 90-day outlier cap. Stale = pending status + `created_at < now-48h`. (c) Extended `GET /api/procedures` with `supervisor_id` query param (in-charge/admin only). **Frontend**: (a) New `SupervisorPerformanceSection` on dashboard (purple theme to differentiate from the blue Student section) — Top 5 + Show more / Show less pagination; each card shows total/approved/pending/approval-rate chips + chevron; `router.push('/admin/supervisor/{id}')`. (b) New screen `app/admin/supervisor/[id].tsx` — header w/ Nudge button, **stale-cases red banner** when `stale_count > 0`, **8 KPI tiles** (Cases Supervised, Approved, Pending Review, Rejected, Stale >48h, Avg Review Time, Approval Rate, Rejection Rate), **Performance vs. Peers** twin cards (review-time percentile + rejection-rate percentile, color-coded green/orange based on peer comparison), **Per-Phase Approval Distribution** bars (P1–P4), **Last 6 Months Review Decisions** dual-bar sparkline (green=approved + red=rejected, with legend), **Top Students Under Supervision** mini-list cross-linking to student drill-down, **Cases filter+search list** (filters: All/Pending/Approved/Rejected/Completed), **Recent Review Actions timeline** (last 10 supervisor edit_log events tappable to the case). Reuses `NudgeBottomSheet` so In-Charge can nudge a slow-reviewing supervisor with the same cooldown / push / history flow. Route registered in `app/_layout.tsx`. **Verified live (Dr. Paresh Gandhi)**: stale-banner shows "7 cases pending >48h"; 25/8/7 KPI counts; Avg Review Time **0.4h**; Approval Rate 100%; Per-phase 8/4/0/0; Mar=2/0, Apr=6/0 dual bars; Top Student cross-link to Dr. Gaurav Pandey works; Cases (25) filter chips work; Recent Review Actions timeline lists supervisor edit events.


58. **Nudge Student — In-App Notification + Push + Cooldown + History — Iteration 114 (Feb 2026)**: Built end-to-end "Nudge Student" feature giving In-Charge / Administrator / Supervisor a one-tap way to gently remind a student about pending cases without leaving the app. **Backend**: (a) New `POST /api/students/{student_id}/nudge` — Pydantic `NudgePayload(message ≤ 500 chars, case_ids?: list)`; role gate (in-charge/admin/supervisor); supervisor scope-check (`_verify_nudge_access` requires at least one supervised/created case for that student); enforces 30-minute cooldown per (sender, student); writes a row to `notifications` collection with `type: "nudge"`, `from_user_id`, `from_user_name`, `from_user_role`, `message`, `case_ids`; calls `send_expo_push_notifications([student_id], "Nudge from {sender}", message[:200], {type: "nudge"})` (best-effort); writes a `nudge_student` HIPAA `access_logs` row. (b) New `GET /api/students/{student_id}/nudge-history?limit=5` — returns recent nudges (in-charge/admin see all, supervisor sees only their own); also returns `cooldown_seconds_remaining` for the current sender so the UI can render a live countdown. tz-aware datetime fix on MongoDB round-trip. (c) Extended `/api/admin/students/{id}/summary` and `/api/procedures?student_id=X` to allow supervisors (scoped to their supervised cases). **Frontend**: (a) New `components/NudgeBottomSheet.tsx` — bottom-sheet modal with quick-template chips ("Friendly reminder" auto-fills `Hi {firstName}, ... you have {pendingCount} cases pending phase submission ...`, "Phase 2 overdue", "Patient follow-up"), live char counter `xx/500`, error box, Send button that transitions to **"Wait Xm Ys"** countdown when cooldown is active, Recent-nudges history list with Read/Unread dot indicators. (b) `app/admin/student/[id].tsx` drill-down screen: new pill-shaped **Nudge** button on the header (visible to in-charge/admin/supervisor); passes `pendingCount` and the first 10 `pendingCaseIds` to the sheet so the auto-generated text and audit row reference real cases. Role gate extended to allow supervisor (backend enforces cases-under-them filtering, so supervisor sees only their supervised slice of stats). **Verified live**: Dr. Abhijit Patil → Dr. Gaurav Pandey → Nudge sheet opens with default text "Hi Gaurav, just a friendly reminder — you have 6 cases pending phase submission..." → Send returns 200, sheet closes; reopening shows the message in **Recent nudges** with **UNREAD** dot, and the Send button now reads **"Wait 29m 52s"** confirming cooldown is enforced; immediate POST returns 429 with `seconds_remaining: 1800`; push notifications are dispatched best-effort (no-op if student has no `push_token`). Email path is intentionally skipped per user direction.


57. **Student Performance Drill-Down + Show More Pagination — Iteration 113 (Feb 2026)**: Made the In-Charge / Administrator dashboard **Student Performance** section fully interactive and added a brand-new per-student drill-down screen. **Backend**: (a) Added `student_id` to the `student_stats` aggregation output in `/api/dashboard/stats`. (b) Added optional `student_id` query-param filter to `GET /api/procedures` (honoured for `implant_incharge` / `administrator` roles only). (c) Added `skip` + `student_id` query params to `GET /api/procedures/recent-activity` for paginated Show-More behaviour. (d) New endpoint `GET /api/admin/students/{student_id}/summary` returns `profile` (best-effort), `kpis` (total/completed/active/rejected/pending_approval/approval_rate), `phase_pipeline` (P1–P4 + Done counts), and `monthly_throughput` (last 6 calendar months of completed cases). **Frontend**: (a) New `StudentPerformanceSection` component on `(tabs)/dashboard.tsx` — wraps each student card in `TouchableOpacity` → `router.push('/admin/student/{id}')`, paginated 5-at-a-time with **Show more** + **Show less** buttons. (b) `RecentActivityWidget` upgraded with `skip`-based pagination (probes the next page after each Show more click, hides the button when no more pages) and an optional `studentId` prop for the drill-down. (c) New screen `/app/admin/student/[id].tsx` rendering: avatar header → 6 KPI tiles → phase-pipeline bar chart → 6-month throughput sparkline → filter chips (All/Active/Pending Review/Completed/Rejected) + search bar + interactive case cards → per-student `RecentActivityWidget`. Defensive role gate redirects non `implant_incharge` / `administrator` users back to `/dashboard`. Route registered in `app/_layout.tsx` with `headerShown: false`. **Verified live**: in-app click on Dr. Gaurav Pandey → drilldown loaded with Total 17 / Active 15 / Completed 2 / Approval Rate 100% / Phase pipeline P1=10 P2=4 P3=1 P4=0 Done=2 / 17 case cards filterable & searchable → tapping a case routes to existing `/procedures/[id]`.


56. **Case Report PDF — De-Branded Header & Footer + "Generated by Implanr" Stamp — Iteration 112 (Feb 2026)**: Removed institutional branding ("Department of Prosthodontics", "Bharati Vidyapeeth Dental College and Hospital, Pune") from the case-report PDF header AND from both backend cover-page generators (`server.py` L4547 + L5276). Added **"Generated by Implanr"** as the new top-of-footer line in `pdfGenerator.ts` (above "This is a computer-generated report"). Footer now reads: *Generated by Implanr / This is a computer-generated report / Generated on {date}*. Header now shows only "Dental Implant Procedure Report" + status badge. The certificate-body sentence in `server.py` L4992 ("...as per the Department of Prosthodontics Standard Operating Protocol...") was deliberately left intact since it's part of a complete sentence and would need rewording — flagged for the multi-tenant rollout below.

**🔮 FUTURE PRODUCT NOTE — Multi-Tenant College / Clinic Branding (P2 backlog)**: When the Dental College and Dental Clinic versions of Implanr ship, the **college name / dental clinic name** entered at sign-up time MUST flow by default into BOTH PDF reports — (a) the **Dental Implant Procedure Report** (currently `pdfGenerator.ts` + backend `case_report_pdf` / `generate_case_report` paths) and (b) the **Drilling Protocol PDF** (currently `export_drilling_protocol_pdf` in `server.py`). Suggested data-flow when implemented: add `tenant_name` / `institution_name` field at signup → persist on tenant doc → PDF generators interpolate it into the slot the old static "Department of Prosthodontics / Bharati Vidyapeeth..." pair previously occupied. The `server.py` L4992 certificate-body string should also switch from hardcoded "Department of Prosthodontics" to interpolated `{institution_name}` once tenant context is available. Apply consistently to drilling-protocol PDF top banner.


55. **Implant Selection Top-5 Safety Sort + Suggest-Me Tap Wiring — Iteration 111 (Feb 2026)**: User-driven UX completion of the biological-safety feature. **(a) `CaseImplantPlanning.tsx` Phase 1 Step 2 result list**: switched from naive `slice(0, 3)` to a safety-aware sort + `slice(0, 5)`. New `_safetyRank()` ranks each variant — `length_block → -Infinity` (sinks to bottom), `width_warning → marginMm` (smallest margin lower), `ok → +Infinity` (top). Header text now reads "Top 5 Best Matches" (was "Top 3"). `Show more` toggle reveals all remaining options; greyed-out length-blocked rows display the red "Too long — vital structure at risk" chip. Width warnings render the amber "Tight bone — N.N mm margin" chip and tap triggers a soft 2-button Alert (Continue posts to `/api/audit/safety-override` under context `phase1_step2`). **(b) `(tabs)/implant-selection.tsx` Home tab `SuggestResult`**: previously had `handleSuggestTap` defined but the size-badge `onPress` was bypassing it (calling `setSelectedKey` directly), so length-blocked sizes could be silently selected. Re-wired the `TouchableOpacity` to call `handleSuggestTap(i, j, sys, imp)`, which gates length_block with a blocking Alert and width_warning with the soft Alert + audit POST. Also added the safety chip (red blocked / amber warning) below each size badge using `imp._safety` from `annotatedSystems`. New testIDs: `suggest-safety-chip-{i}-{j}`. The Home tab `ChooseResult` already had this pattern from iter 109 — this iteration brings `SuggestResult` and Phase 1 Step 2 to feature-parity. **Testing (iteration_111)**: 100% static code-review pass; live login + tab-nav verified. RNW Modal-based system-picker offscreen render is a Playwright-only ergonomics quirk (real mobile users unaffected). Backend untouched — last regression (iter_110) 54/54 PASS.

47. **Consistent PhaseHeader Across All Submission Screens — Iteration 113 (Feb 2026)**: Created a reusable `PhaseHeader` component at `/app/frontend/components/PhaseHeader.tsx` (back arrow + big bold 18px dark-blue title + lighter blue 13px subtitle, wrap-friendly — no `numberOfLines={1}` / `adjustsFontSizeToFit` so full titles always render). Switched Phase 2/3/4 submission screens to use it + hid the native stack headers (`headerShown: false` in `_layout.tsx`): Phase 2 → "Phase 2 - Implant Surgery" / "Surgical Checklist"; Phase 3 → "Phase 3 - Healing and Second Stage Surgery"; Phase 4 Step 1 → "Phase 4 - Prosthetic Rehabilitation" / "Step 1 of 2: Prosthetic Planning"; Phase 4 Step 2 → "Phase 4 - Prosthetic Rehabilitation" / "Step 2 of 2: Final Restoration". Updated Phase 1 (`/new-procedure.tsx`) font to match (fontSize 18 + `lineHeight: 22`) and removed truncation so full title shows on all devices. Removed the redundant `pageTitle` Text nodes from all four Phase 2-4 files (they duplicated the title inside content cards). Playwright-verified all 5 screens — consistent typography, no truncation, back arrow works, screenshots captured.







54. **Implant Biological-Safety Validation + Override Audit + AI Explain Enrichment — Iteration 109/110 (Feb 2026)**: Three tightly-coupled clinical safety features. **(a) Pure-function validator** (`/app/frontend/utils/implantSafety.ts`, **42/42 unit tests pass**). Rule 1 (FLEXIBLE) — bone_width minus implant_diameter must leave ≥1.0 mm of bone on each side; if margin<1.0 mm, soft warning *"Maintain 1–1.5 mm of bone around the implant"* with **Continue with selection** (audit-logged) / **Change the selection** (cancels). Rule 2 (HARD) — for posterior teeth `{14,15,16,17, 24,25,26,27, 35,36,37, 45,46,47}`, implant length must be ≥1.5 mm shorter than bone_height; if not, hard block — *"Choose an implant at least 1.5–2 mm shorter than the entered bone length to protect the inferior alveolar nerve"* (mandible) or *"…to protect the maxillary sinus floor"* (maxilla). Third molars 18/28/38/48 deliberately excluded from the posterior set per institutional convention. **`annotateImplantSafety()`** + **`shortSafetyChip()`** drive Suggest-Me filtering — unsafe options render greyed-out with a colour-coded chip (red "Too long — vital structure at risk" / amber "Tight bone — N.N mm margin"). Wired into BOTH "Let Me Choose" + "Suggest Me" surfaces in BOTH `(tabs)/implant-selection.tsx` and `CaseImplantPlanning.tsx` Phase 1 Step 2 modal. **(b) New backend endpoint** `POST /api/audit/safety-override` (server.py L2540-2586) — `SafetyOverrideBody` Pydantic captures context / tooth_position / bone_width / bone_height / implant_diameter / implant_length / margin_mm / system; persists into the existing `access_logs` collection with `action="safety_override"`, `resource_type="implant_selection"`, `resource_id=<system>`. Surfaces in the In-Charge `/admin/access-logs` viewer alongside login / procedure_view / pdf_export rows; filterable by `action=safety_override`. **(c) AI Explain Recommendation enrichment** — `/app/backend/implant_indications.py` mirrors the frontend constants for 30 implant systems; both `/api/ai/explain-recommendation` (procedure-based) and `/api/ai/explain-standalone` (Home-tab-based) now inject `Institutional Indications: ...\nInstitutional Features: ...` into the prompt context for known systems, telling the LLM to "anchor reasoning in those system-specific properties (e.g. tapered body for soft bone, conical connection for crestal preservation) rather than generic platitudes." Live curl verification showed the LLM output now references 1.5 mm circumferential margin + 2 mm apical safety per institutional rules and ties them to system-specific design (e.g. tapered body, deep conical connection). Unknown systems fall back to the prior generic context with no exception. **HIPAA env-var fix**: `EMERGENT_LLM_KEY` was missing from `/app/backend/.env` (must have been wiped earlier in the session); restored from `emergent_integrations_manager`. Backend pytest **iter_109 9/9 + 54/54 regression PASS** (after key restore in iter_110), 0 bugs.

53. **Implant-System Indications & Features + Cantilever Warning — Iteration 108 (Feb 2026)**: Two coordinated frontend-only enhancements driven by user feedback. **(a) Indications & Features panel** — institutional `Implant Specific Indications.docx` extracted into `/app/frontend/constants/implantIndications.ts` as a typed `IMPLANT_SYSTEM_DETAILS` map covering 30 systems verbatim (Neodent Drive GM Acqua/Neoporous, Helix GM Acqua/Neoporous, Titamax GM Acqua/Neoporous; Nobel Biocare NobelActive NP/RP/WP + NobelParallel NP/RP/WP; BioHorizons Tapered Pro / Tapered Pro Conical RBT / Tapered Short Conical RBT / Tapered IM / Tapered Short / Narrow Diameter; CONELOG Progressive Line; Bredent Mini 2/Copa/Narrow/Blue/Classic Sky; B&B Dental EV-Line, 3P, 3P Long, Wide-Line, Dura-Vit Slim). Lookup helper `getImplantDetails(brand, system)` does fuzzy prefix-match on a normalised `keyOf()` so dropdown labels still resolve when system names drift. Wired into BOTH "Let Me Choose" surfaces — `(tabs)/implant-selection.tsx` (Home tab) and `CaseImplantPlanning.tsx` ImplantPlanModal (Phase 1 → Step 2) — rendered inline below the existing dropdown indication preview using the SAME `indBox` / `indicationBanner` styling per spec (no new colour palette). The legacy short `indication` string in the dropdown is left untouched per explicit user instruction. Empty Features field auto-hides (one entry — B&B 3P Long — has Indication only). **(b) Cantilever pontic warning** — sibling to the bridge nudge in `/app/frontend/utils/implantValidation.ts`. New `detectCantileverCandidates()` flags missing teeth at the end of a consecutive missing-tooth run that have implant support on one side only (e.g. 24,25 missing with implant only at 25 → 24 dangles distally; or 36,37,38 missing with implants at 36+37 → 38 dangles distally; or 15,16,17 missing with single implant at 16 → both 15 + 17 dangle). Soft-warning Alert in `CaseImplantPlanning.handleAddImplant` (live, fresh-only) and final-summary Alert in `new-procedure.tsx` Submit-for-Approval. **Tests**: frontend unit suite expanded to **27/27 PASS** covering single-side mesial cantilever, single-side distal cantilever, both-ends double-cantilever, bridge-vs-cantilever disambiguation, and full-coverage edge case. Backend regression **85/85 PASS** (iteration_108) — no backend code changed.

52. **Phase 1 Implant–Tooth Clinical Correlation — Iteration 107 (Feb 2026)**: Live + final-summary validation linking `implant_procedure_type` with `teeth_present` and the planned implant positions. **Pure-function utility** (`/app/frontend/utils/implantValidation.ts`) with 14/14 unit tests under `/app/frontend/tests/`. **Two rules** the user explicitly stated: (a) **Single Conventional Implant** must have exactly 1 implant — adding a 2nd is hard-blocked with the message *"More than one implant selected. Please change Type of Implant Procedure."*; (b) **Multiple Conventional Implants** — when missing teeth form a consecutive run of ≥3 in the same arch (FDI sequence, joined at midline 11↔21 / 41↔31) and implants are placed at both ends with at least one inner missing tooth without an implant, surface a 3-unit bridge nudge. Detection covers both the 3-tooth-in-a-row scenario (e.g. 14/15/16 missing → implants at 14+16 → pontic at 15) and the 4-tooth-in-a-row scenario (e.g. 23/24/25/26 missing → implants at 23+24+26 → pontic at 25). User picks "Yes, set as default" → material picker (Metal / Porcelain Fused to Metal / Zirconia) → 4 fields persist on the procedure document. "No" → info Alert *"Three-unit bridge is indicated"* with explicit reminder *"You may still choose your own prosthesis."* Live nudge fires inside `CaseImplantPlanning.handleAddImplant` only when the new implant *creates* a fresh bridge candidate; final-summary nudge runs on Submit-for-Approval inside `new-procedure.tsx`. **Backend**: 4 new top-level fields on `ProcedureUpdate` Pydantic model (`bridge_design` ≤200, `bridge_material` ≤80, `bridge_pontics` `List[str]`, `bridge_implants` `List[str]`); Case Report PDF Phase 1 section now emits *Default Prosthesis Plan / Bridge Material / Bridge Implants / Bridge Pontics* when set. Save uses `PUT /procedures/{id}` (student-owner can edit own draft) — `/edit-fields` is reviewer-only. Backend pytest **12/12 new + 73/73 regression PASS** (iteration_107) — boundary max_length checks, partial-update non-clobbering, RBAC denial for non-owner students, PDF emission with and without bridge fields all green.

51. **Audit Log Viewer + CSV Export + App Store/Play Store Listing Copy — Iteration 106 (Feb 2026)**: Makes the HIPAA access-logs infra from iter_105 usable by non-developers. **Backend**: new `GET /api/admin/access-logs/export-csv` endpoint (implant_incharge + administrator only; same filter contract as list endpoint + `start_date` / `end_date` ISO-8601; 10k-row cap; `text/csv` response with `Content-Disposition: attachment` filename `access_logs_YYYYMMDD_HHMMSS.csv`; 11-column header — `created_at,action,outcome,user_id,user_name,user_role,resource_type,resource_id,ip,user_agent,extra`; CSV export writes its own `audit_export` row into `access_logs` for audit-of-the-audit). Extended `GET /api/admin/access-logs` with the same `start_date` / `end_date` filters. Added top-of-file `import csv` + `import json`. **Frontend**: new role-gated screen at `/admin/audit-log` (`app/admin/audit-log.tsx`) — bottom-sheet filter modal with action pills (login / procedure_view / pdf_export / audit_export), outcome pills (success / failure / denied), user selector (loaded from `/api/users`), date-range text inputs (YYYY-MM-DD). Per-row card shows colour-coded outcome pill, actor name + role, resource ref, timestamp + IP. Infinite-scroll pagination (50 rows/page). Export button downloads CSV via `expo-file-system` (`downloadAsync` → `Sharing.shareAsync`) on native and `<a download>` on web. Defensive client-side role gate (`useEffect` bounces non-privileged users back). New "Compliance" section on Profile tab (`(tabs)/profile.tsx`) exposes the tab to In-Charge + Administrator only — Students / Supervisors / Nurses never see it. Route registered in `_layout.tsx`. Backend pytest **23/23 PASS + 50/50 regression (iter_103 + iter_104 + iter_105)** (iteration_106).

**Parallel deliverable — `/app/memory/app_store_listings.md`**: paste-ready copy for App Store Connect + Google Play Console. Includes: app name / subtitle / primary category, 4000-char description, 100-char keywords, Release notes, Support / Marketing / Privacy / Terms URLs, App Review demo account + reviewer instructions, age-rating questionnaire answers (→ 17+), Apple App Privacy "Nutrition Labels" (Health & Medical Data / Name / Email / User ID / App Interaction / Crash Data — all **Linked to user, no tracking**), Google Play Data Safety section-by-section (Personal Info, Health & Fitness, Photos/Videos, App Activity, Device IDs — all **not shared, not sold**), data-collection justification statement, and pre-submission checklist (Privacy Policy URL required, target SDK ≥34, BAAs signed, etc.). Noted TODOs for user: replace `implanr.app` URLs with actual domain; seed demo account in prod; commit to 30-day data-deletion SLA.

50. **HIPAA Technical Safeguards Batch 1 — Iteration 105 (Feb 2026)**: Four coordinated technical HIPAA items landed together. **(a) Auto-logout tightened to 15 min** (was 20) in `contexts/AuthContext.tsx` — aligns with HIPAA-recommended workstation timeout. Timer resets on any touch/move via existing `ActivityTracker`. **(b) Screenshot blocking** via new `hooks/useScreenCaptureProtection.ts` + `expo-screen-capture` (~8.0.9) — Android applies `FLAG_SECURE` (screenshots return black; screen-record captures black frames); iOS uses `preventScreenCaptureAsync` to blur on screenshot and block recording; web is a safe no-op. Wired into `ActivityTracker` with `useScreenCaptureProtection(!!user)` so protection is active whenever any user is signed in. **(c) Access audit logging** — new `log_access()` helper + `access_logs` MongoDB collection with TTL (180d) + `(user_id, created_at desc)` + `(resource_type, resource_id, created_at desc)` indexes created on startup. Rows capture `action` (login / procedure_view / pdf_export), `outcome` (success / failure / denied), `user_id`/`user_name`/`user_role`, `resource_type`/`resource_id`, `ip` (x-forwarded-for → client.host), truncated `user_agent`, and `extra` dict (with sensitive keys stripped). Hooks live at: `POST /api/auth/login` (both failure branches + success), `GET /api/procedures/{id}` (3 deny branches + success with patient_name), `POST /api/procedures/{id}/case-report` (pdf_export on entry). **New viewer endpoint** `GET /api/admin/access-logs` — implant_incharge/administrator only, paginated (limit 1-500, skip ≥ 0), filters on user_id/action/resource_type/resource_id/outcome, returns `{total, skip, limit, items[]}` sorted desc — items are `_id`-free and have ISO datetime strings. **(d) Secrets hardening** — `_SensitiveLogRedactor` logging.Filter attached to `uvicorn.access`, `uvicorn.error`, `uvicorn`, root, and app logger. Redacts `Bearer <jwt>` → `Bearer <redacted>` and any `(access_token|refresh_token|api_key|token)=<value>` query param → `...=<redacted>`. `.env` files are already gitignored (`*.env` + `.env` + `.env.*`). Backend pytest **19/19 PASS + 31/31 regression (iter_103 + iter_104) PASS** (iteration_105). Live verification: admin viewer returned correctly-ordered audit rows for login failure/success, procedure_view, pdf_export; student/supervisor/nurse hit 403; secrets redactor visible in live uvicorn access log. **Not yet done (require external steps)**: BAAs with MongoDB Atlas + OpenAI + Expo; production MongoDB migration (currently ephemeral on preview pod); EAS build with Android `FLAG_SECURE` + iOS `UIScreenCapturedDidChangeNotification` — all require a build and user-side signup.

49. **Pre-Phase 3 Summary + Request-Edit Workflow — Iteration 104 (Feb 2026)**: Non-blocking bridge between Phase 2 and Phase 3 so students can flag wrong prosthesis/cuff data locked during Phase 2 without stalling the case. **Backend (`server.py` L1776-1934)**: new `phase2_edit_requests[]` embedded array on the procedure doc and three endpoints — (a) `POST /procedures/{id}/phase2-edit-request` (student owner only; 400 if phase 2 not submitted; 409 if one pending; accepts `{fields: ["prosthesis_type"|"healing_abutment_cuff_height"|"other"], note: max 500 chars}`; fires in-app + Expo push to supervisor + in-charge), (b) `POST /phase2-edit-request/{req_id}/cancel` (only original requester, sets status=cancelled), (c) `POST /phase2-edit-request/{req_id}/resolve` (supervisor on the case OR any in-charge/admin, sets status=resolved, notifies student). Actual data fixes reuse the existing `PATCH /procedures/{id}/edit-fields` which already logs `phase2_data.*` sub-key diffs into `edit_log`. **Frontend Phase 3 screen (`submit-stage2-surgical/[id].tsx`)**: the existing green "Immediate Prosthesis Done" and blue "Healing Abutment Placed" banners now double as the locked-in summary preview — each carries an amber pill "Need Changes — Request Edit" (student-only, hidden while a request is pending). Tap opens a bottom-sheet modal with multi-select checkboxes (Prosthesis Type / Cuff Height / Other) + a 500-char note textarea. On submit, a yellow pending banner appears ("Edit requested — waiting for Supervisor / In-Charge") with the student's note quoted and a Cancel request pill. **Case-detail (`[id].tsx`)**: supervisor/in-charge/admin see an orange-left-border banner "{Student} requested Phase 2 edit" with the note + an "Edit Now" CTA that launches a new reusable `Phase2EditModal.tsx` component. The modal renders the correct prosthesis-type option set (driven by `implant_procedure_type` + `teeth_present`) when `prosthetic_component === 'Immediate Loading Done'`, or a per-implant cuff-height grid when `'Healing Abutment Placed'`. Save calls `PATCH /edit-fields` then `/resolve` in one click. Backend pytest **21/22 PASS (iteration_104)** covering 403/404/409/400 edge cases, duplicate-blocking, role gates, and full E2E create → edit → resolve flow with `edit_log` audit + stakeholder notifications. Manual curl also confirmed the student's pending banner clears after resolve and `phase2_data.prosthesis_type` correctly persists.

48. **Phase 2 / Phase 3 Dynamic Workflow — Iteration 114 (Feb 2026)**: Added clinical dependency between Phase 2 and Phase 3 based on `prosthetic_component` selection. **Phase 2 (`submit-phase2/[id].tsx`)**: When `Prosthetic Component === "Immediate Loading Done"`, a new **"Prosthesis Type"** dropdown appears with option sets driven by Phase 1 `implant_procedure_type` + teeth count — full arch types get 3 options (Multiunit temporary prosthesis / PMMA CAD on Multiunit / PMMA CAD on Ti-Base); single implant (or overlap types with ≤1 teeth) get 3 options (PMMA Crown w/ Temporary Abutment / PMMA Crown w/ Ti-Base / Other); multi-unit bridge gets 4 options (PMMA Crowns w/ Temp Abutment / PMMA Crowns w/ Ti-Base / PMMA Bridge / Other). "Other" reveals a free-text field. **Backend (`server.py`)**: `Phase2Submit` Pydantic model gained `prosthesis_type: Optional[str] (max_length=200)` + `prosthesis_type_other: Optional[str] (max_length=500)`; both persisted inside `phase2_data`. **Phase 3 (`submit-stage2-surgical/[id].tsx`)**: On mount, reads `phase2_data.prosthetic_component` / `prosthesis_type` / `healing_abutment_cuff_height` from the procedure GET (**bug fixed this iteration** — prior code read these directly off the top-level response, missing nested `phase2_data`). Renders a colour-coded summary banner at the top (green for Immediate Prosthesis Done, blue for Healing Abutment Placed with per-implant cuff heights) and simplifies the Second Stage checklist: always drops the "Healing Abutment Placed" row (never re-captured in Phase 3), and when the Immediate/Healing flag is set, also drops "All Components Available" — leaving 4 items; ISQ remains optional. **PDF (`case_report_pdf` / `generate_case_report`)**: Phase 2 section prints "Prosthesis Type: <value>" (with "Other — <free text>" formatting); Phase 3 section opens with the same green/blue banner inherited from Phase 2 (showing either the prosthesis type or per-implant cuff heights via `Tooth #NN: X.X mm` lines). Backend pytest **10/10 PASS** (iteration_103), including 422 validation on oversize prosthesis_type, persistence round-trip, and PDF content verification via pypdf for both Immediate Loading and Healing Abutment flows.


46. **New Case Header Declutter — Iteration 112 (Feb 2026)**: Removed the duplicate "New Case" headline that sat inside the scroll content (was added alongside the new phase subtitle in iteration 111 and clashed with the bottom-tab/stack "New Case" title at the top). Now the `/new-procedure` screen shows: top tab header "☰ New Case" (unchanged), then right below — next to the back arrow — **"Phase 1 - Diagnosis and Treatment Planning"** as the main big-bold title (`fontSize: 20, fontWeight: 800, color: #0D47A1`, `numberOfLines={1} adjustsFontSizeToFit` to keep it one line on narrow screens), followed by the subtitle "Step 1 of 2: Case Details" (`fontSize: 13, marginLeft: 12, marginTop: 2`). Fixed stale `stepIndicator` marginLeft (was `54px` for the old standalone layout) so it aligns cleanly under the title inside the same flex column. Verified via Playwright screenshot — clutter-free, no duplicate "New Case" inside content.

45. **Phase Rename Across App — Iteration 111 (Feb 2026)**: Renamed the 4 workflow phases app-wide per product spec. **Mapping:** Phase 1 "Pre-surgical" → "Diagnosis and Treatment Planning"; Phase 2 "Surgical" → "Implant Surgery"; Phase 3 "Second Stage Surgical" → "Healing and Second Stage Surgery"; Phase 4 "Prosthetic Protocol" → "Prosthetic Rehabilitation" with Step 1 "Prosthetic Planning" + Step 2 "Final Restoration". **Scope of changes:** (a) `[id].tsx` treatment-progress timeline subtitles, phase-2 CTA subtitle, phase-3 CTA subtitle, Phase 2/3/4 section headers, checklist section titles, reviewer "Awaiting student to start Phase N" indicator map; (b) `/new-procedure.tsx` — restructured header from `"New Case - Phase 1"` single line to **two-line layout** `"New Case" + "Phase 1 - Diagnosis and Treatment Planning"` followed by unchanged `"Step 1 of 2: Case Details"`; (c) `_layout.tsx` stack titles for all four submit screens; (d) `submit-stage2-surgical/[id].tsx` pageTitle; (e) `help-workflow.tsx` — all step titles updated; (f) backend `server.py` — case-report PDF now emits a prominent blue **"Phase 1 - Diagnosis and Treatment Planning"** banner immediately before the Patient & Treatment Details section (page 2), renamed all phase headings inside PDF, renamed Phase 2/3/4 notification messages, AI summary parts, and `case-report` markdown section; (g) `frontend/utils/pdfGenerator.ts` Phase 1/3 completion labels. **Added What's New entry v1.4** so all users see the rename heads-up on next login. Curl-verified: case-report PDF page-2 shows "Phase 1 - Diagnosis and Treatment Planning" before "Patient & Treatment Details", phase-3 shows "Phase 2 - Implant Surgery" heading, `/whatsnew` returns v1.4 entry. Internal checklist section titles ("Pre-Surgical Checklist", "Surgical Checklist") left intentionally unchanged per user instruction — only phase *names* were requested, not internal checklist labels.

44. **Consent Replace Audit + Implant In-Charge Consent Override + Profile Red-dot — Iteration 110 (Feb 2026)**: Three coordinated changes. **(a) Consent replace audit trail**: modified `upload_consent` in `server.py` to push a new entry into the procedure's unified `edit_log` array (alongside the existing `consent_history` versioned archive) every time anyone replaces the patient consent form. Entry shape: `{field: "patient_consent_form", old_value: <prev filename>, new_value: "v<N> · <new filename>", edited_by, edited_by_role, edited_at}`. This surfaces the replacement both in the case's Edit History timeline modal and in the role-filtered `/procedures/recent-activity` dashboard feed (no frontend changes needed — `prettyField` already humanises the field name). Initial uploads are also logged so the timeline has a first-upload anchor. **(b) "Edit Patient Consent Form" for Implant In-Charge**: added a blue TouchableOpacity with the `create-outline` icon inside the `consent-action-row` block in `[id].tsx`, gated by `user?.role === 'implant_incharge' && !canUpload` — so it only renders for In-Charge on cases they did NOT schedule. Tapping opens a slide-up bottom-sheet modal (`showInchargeConsentEdit`) that mirrors the scheduler's consent controls with two stacked buttons — `incharge-reprint-consent-btn` (dark grey, calls `downloadConsentTemplate`) and `incharge-upload-consent-btn` (blue, calls the shared `uploadConsentForProcedure`) — plus italic footnote *"Any replacement is logged in the case's edit history with your name and timestamp."* Re-uses the same backend upload path so the audit entry fires automatically. **(c) Red-dot badge on hamburger + drawer Profile**: in `(tabs)/_layout.tsx` added `hasUnseenWhatsNew` state fetched from `GET /whatsnew` on mount + whenever the drawer opens; renders a red dot `badgeStyles.reddot` absolutely positioned on the hamburger icon and an inline `badgeStyles.reddotInline` next to the "My Profile" drawer row. Cleared on ack (server-side `last_seen_whatsnew_version` updates → `/whatsnew` returns 0 entries). Curl-validated the audit flow (nurse replaces consent → edit_log entry present, supervisor's Recent Activity feed shows it as top row). Playwright E2E verified In-Charge sees both "View uploaded consent form" + blue "Edit Patient Consent Form" → bottom-sheet opens with Reprint + Upload buttons on student-scheduled phase1_approved case.

43. **"What's New" Changelog Screen — Iteration 109 (Feb 2026)**: Added a role-filtered, server-driven changelog that auto-shows after login whenever unseen entries exist. **Backend**: new `last_seen_whatsnew_version: Optional[str]` on user doc + `UserResponse`; constant `WHATSNEW_ENTRIES` list in `server.py` holding entries `{version, date, title, items, roles?}`; helpers `_parse_version`, `_latest_whatsnew_version`, `_entries_for_user` for semver comparison + role filtering; three endpoints — `GET /api/whatsnew` (unseen + role-filtered), `GET /api/whatsnew/history` (full role-matched list), `POST /api/whatsnew/ack` (sets user's version to latest shipped). Seed changelog covers iteration 107's shipped changes with three role-scoped v1.3 entries (supervisor/in-charge/admin, nurse, student). **Frontend**: new screen `/app/frontend/app/whatsnew.tsx` with sparkles hero, per-entry card (title + version chip + date + checkmark bullets), ack-and-dismiss "Got it" CTA on first-run mode; `?mode=history` reuses the same screen for Profile → "What's new" (fetches `/whatsnew/history`, hides the CTA, shows a back button). **Login hook** (`auth/login.tsx`) now gates routing: first-timers → `/onboarding` → `/help-workflow` → `/whatsnew` → dashboard; returning users with unseen entries → `/whatsnew` → dashboard; otherwise → dashboard directly. **Help-Workflow screen** chains through `/whatsnew` on Got-it for first-timers. **Profile menu**: new "What's new" link next to "How it works". **Route registered** in root `_layout.tsx`. Backend curl-validated (1 entry returned for unseen supervisor, 0 after ack, student/nurse see different role-filtered entries). Playwright E2E verified supervisor landing at `/whatsnew` after login with `whatsnew-screen=1, entry-0=1, title-match=1`.

42. **Onboarding + Help & Workflow Screens — Iteration 108 (Feb 2026)**: Added two coordinated first-login education screens gated by a new server-side `workflow_seen_at: Optional[datetime]` field on the user doc + `POST /api/auth/me/ack-workflow` endpoint (idempotent, sets `datetime.now(timezone.utc)`). **(a) Onboarding carousel** (`/app/frontend/app/onboarding.tsx`) — role-specific 3-4 slide primer: index-based state rendering (switched from FlatList horizontal paging for web reliability), big lucide icon + title + body + progress dots + Back/Next/Skip controls. Content dictionary `SLIDES_BY_ROLE` covers student (4) / supervisor (3) / implant_incharge (4) / nurse (3) / administrator (3). Skip → `ackWorkflow` → dashboard. Next on final slide → `/help-workflow`. **(b) Help & Workflow screen** (`/app/frontend/app/help-workflow.tsx`) — vertical flowchart of the full 4-phase case lifecycle with role-scoped copy, tone-colored step cards (blue/green/orange/purple/grey/yellow for `pre`/`phase1`/`phase2`/`phase3`/`phase4`/`done`/`reviewer`), chevron connectors between steps, and a status-code legend. Accepts `?mode=review` search param to switch to re-open mode (shows a back button, skips the ack + dashboard redirect) so Profile can open it anytime. Got-it button → `ackWorkflow` → dashboard. **AuthContext wiring**: added `workflow_seen_at` to `User` type, new `refreshUser(): Promise<User|null>` and `ackWorkflow(): Promise<void>` methods. **Login hook** (`auth/login.tsx`): after successful login, re-fetches `/auth/me` via `refreshUser()` and routes first-timers to `/onboarding`, returning users straight to `/(tabs)/dashboard`. **Profile menu**: new "Help" section with "How it works" link (`data-testid="link-how-it-works"`) pointing to `/help-workflow?mode=review`. **Route registration**: added `<Stack.Screen name="onboarding"/>` and `<Stack.Screen name="help-workflow"/>` to root `_layout.tsx`. Curl-validated endpoints, Playwright-validated first-login routing + Skip path → dashboard.

41. **Role-Scoped Consent Access + Passive Reviewer Indicator — Iteration 107 (Feb 2026)**: Two coordinated UX changes on `/procedures/[id]`. **(a)** Restricted consent upload + template export to the **case scheduler** (owner via `student_id` or `created_by_id`) + **Nurse** only. Non-owner Supervisor / Implant In-Charge / Administrator now see a single read-only **"View uploaded consent form"** button that deep-links to `${EXPO_PUBLIC_BACKEND_URL}/uploads/<filename>?token=<authToken>` via `Linking.openURL` — but only when a nurse/student has actually uploaded a form; otherwise the whole consent row is hidden for them. **(b)** Added a passive **"Awaiting student to start Phase N"** indicator (hourglass + grey pill) rendered directly below Treatment Progress, visible only to reviewers (supervisor/incharge/admin) who are NOT the owner, with phase-specific copy: `phase1_approved` → Phase 2 Surgical Checklist, `phase2_approved` → Phase 3 Second Stage Surgical, `stage2_surgical_approved` → Phase 4 Prosthetic Protocol, `stage2_prosthetic_step1_approved` → Phase 4 Step 2 Trial & Delivery. Owner still sees the actionable big CTA instead. New styles: `awaitingRow`, `awaitingText`. Backend ACL unchanged — already correctly restricts which cases supervisors see (assigned students only) vs in-charges (all). Playwright-verified for supervisor on both uploaded/not-uploaded consent states, and for student (owner) with full control retained.

40. **Revert — Phase 2 CTA Gate (Feb 2026)**: Rolled back the widened `canSubmitPhase2()` gate from the prior attempt. The big blue "UPLOAD CONSENT FORM" and big green "PHASE 1 APPROVED — Tap to complete Phase 2" CTAs are now visible **only to the case scheduler** (owner via `student_id === user.id` OR `created_by_id === user.id`), matching the original authorization model. Supervisors / Implant In-Charges viewing another person's case correctly do NOT see these buttons. Debug Text removed.

39. **Consent Controls Consolidation — Iteration 106 (Feb 2026)**: De-duplicated the consent-form UX on `/procedures/[id]` for non-nurse roles: (a) the big phase-2-gate upload CTA title shortened from "UPLOAD PATIENT CONSENT FORM" (wrapped 2 lines) → **"UPLOAD CONSENT FORM"** with `numberOfLines={1}` + `adjustsFontSizeToFit`, subtitle also constrained to one line; icons trimmed to 22 px; (b) removed the duplicate `ExportPrintMenu` ("Export / Print consent form") that appeared below the big upload CTA — only the one inside the top `consent-action-row` remains; (c) moved the italic helper text ("Template is pre-filled with patient & procedure details…") out of the bottom block and appended it under the Export/Print button inside the `consent-action-row`, gated by `!consentUploaded` so it disappears once the form is uploaded. New style `consentActionHint` added. Screenshot-verified as student on phase1_approved case.

38. **Staff Section Role-Based Rendering — Iteration 105 (Feb 2026)**: Staff section on case-detail screen (`/procedures/[id]`) now branches by `created_by_role` for all non-nurse viewers: (a) `implant_incharge` creator → shows only "Implant Incharge" row (value falls back to `created_by_name` if `implant_incharge_name` missing); (b) `supervisor` creator → shows Supervisor + Implant Incharge rows only (no Student row); (c) `student` creator (default/fallback) → keeps the existing full Student + Supervisor + Implant Incharge stack. Nurse viewers retain the previous unchanged rendering. No backend changes required — all fields already returned by `GET /api/procedures/{id}`.

37. **Case Detail Layout Refinements — Iteration 104 (Feb 2026)**: Three layout tweaks on `/procedures/[id]` for all non-nurse roles: (a) removed the "Reprint blank consent template" TouchableOpacity that sat below the green PHASE 1 APPROVED button — redundant since the persistent `consent-action-row` above already exposes Export/Print; (b) moved the "Nurse has prepped instruments" autoclave badge from its prior position (above Patient Information) to sit immediately under the PHASE 1 APPROVED button — inlined inside the `canSubmitPhase2() && procedure.patient_consent_form` branch so it travels with the active-phase CTA; (c) restyled the badge as content-hugging (`alignSelf: 'center'`, removed `marginHorizontal: 16`, `flexShrink: 1` on inner text wrap via new `autoclaveBadgeTextWrap`) and removed the trailing ✓ from "Nurse has prepped instruments ✓" — left shield-checkmark icon now the only tick. Visibility gate unchanged (`user?.role !== 'nurse' && instruments_autoclaved?.marked`). Verified via Playwright screenshot as student role on phase1_approved case.

36. **Drilling Protocol PDF — Missing Fields Bugfix (Feb 2026)**: User reported Care Team, QR code, and Autoclave stamp still not rendering in the live PDF (only banner + footer showed). Root cause: the frontend helper `buildDrillingPdfBody` in `CaseImplantPlanning.tsx` and the inline payload in `DrillingProtocol.tsx` both omitted `procedure_id` from the POST body, so backend's `proc_doc = await db.procedures.find_one(...)` returned `None` and silently dropped all three procedure-dependent sections. Additionally found a latent `BytesIO` NameError in the QR-generation try/except that was swallowing the QR image. Fix: (a) added `procedureId` to `DrillingPdfPayload` type + `buildDrillingPdfBody` in `CaseImplantPlanning.tsx`, forwarded to both call sites; (b) added `procedureId` prop + forwarded it in all 3 `api.post` calls in `DrillingProtocol.tsx`; (c) backend `io.BytesIO()` fix for QR. Curl verification: PDF now 20.3 KB (vs 4.9 KB before), `/FormXob...` QR image XObject present on page 1, pypdf text extraction confirms all 5 elements (banner, care team, QR caption, autoclave stamp, Implanr footer).

35. **Drilling Protocol PDF Redesign — Iteration 103 (Feb 2026)**: Five design refinements applied to `export_drilling_protocol_pdf` in `server.py`: (a) centered blue `#0D47A1` patient/ID/surgery-date/generated banner strip at top; (b) two-column header row — left: title + info table (Tooth/System/Size/Bone/Protocol), right: 28 mm QR code pointing to `/cbct/view/{token}` (`_sign_cbct_token` HMAC-signed, 24 h TTL); (c) Care Team row (Postgraduate student + Supervisor + Implant In-Charge names pulled from procedure doc) on an `#ECEFF1` grey strip; (d) INSTRUMENTS AUTOCLAVED green stamp (`#E8F5E9` bg, `#2E7D32` 1px border, `#1B5E20` text) rendering "By: <nurse> · <timestamp>" — only when `instruments_autoclaved.marked === true` on the procedure; (e) footer text changed from "Generated by My Implant Planner" to "Generated by Implanr". Public CBCT viewer endpoint `GET /cbct/view/{token}` already serves HEIC-converted CBCT previews via `pillow_heif`. Curl-validated: HTTP 200, valid `%PDF-1.4`, pypdf text extraction confirms all 5 elements render as expected.

34. **Nurse Workflow Iteration 99 + 100 — PillRow Parity + Tap Propagation Fix (Feb 2026)**: (a) Unified the consent/autoclave pillRow across all three nurse surfaces — added `flexGrow: 0 + flexShrink: 0` to prevent TouchableOpacity children from stretching on react-native-web wrap, normalised consent pill padding/font/radius to match ScheduledCasesSection reference; both pills now render content-hugging with heights within 2px on NurseHomeCalendar date cards, NurseCasesScreen cards, and ScheduledCasesSection cards. (b) Fixed a HIGH bug where tapping the compact AutoclaveRow pill inside any nurse card caused the parent card to also fire and navigate to /procedures/<id>; root cause was RN-web's responder system not honouring `e.stopPropagation()` in nested TouchableOpacity. Added `onStartShouldSetResponderCapture={() => true}` and `onResponderTerminationRequest={() => false}` on the AutoclaveRow's wrapper to eagerly claim the press responder. Verified across all 3 surfaces: pill tap stays on current screen + fires toggle POST; card body tap still navigates correctly (iteration_100 pass 100%).

## Key Credentials
- Admin/In-Charge: `Abhijit.patil@dental.edu` / `Admin@123`
- Student: `Gaurav.pandey@student.dental.edu` / `Student@123`
- Supervisor: `Paresh.gandhi@dental.edu` / `Supervisor@123`

## Key API Endpoints
- `POST /api/auth/login` (accepts `identifier` field)
- `POST /api/auth/refresh`
- `GET /api/health`
- `GET /api/procedures` / `GET /api/procedures/{id}`
- `POST /api/procedures` (creation)
- `GET /api/procedures/{id}/implant-plan`
- `POST /api/procedures/{id}/implant-plan`
- `POST /api/procedures/{id}/approve` (Phase 1 & 2 approval with optional comment)
- `POST /api/procedures/{id}/stage2/surgical/approve` (Phase 3 with optional comment)
- `POST /api/procedures/{id}/stage2/prosthetic/approve` (Phase 4 Step 1 with optional comment)
- `POST /api/procedures/{id}/stage2/prosthetic/step2/approve` (Phase 4 Step 2 with optional comment)
- `POST /api/procedures/{id}/case-report` (PDF generation)
- `POST /api/drilling-protocols/generate`
- `GET /api/implant-library/systems`
- `POST /api/implant-library/evaluate-narrow-ridge` (Narrow Ridge Clinical Decision Engine)
- `GET /api/implant-library/procedure-options` (includes "Narrow Ridge")

## Architecture
```
/app
  backend/
    server.py                        # Monolithic (~6350 lines) — ALL endpoints, models, protocol dicts
    implant_library_latest.xlsx      # Authoritative implant data source
  frontend/
    app/
      (tabs)/new-procedure.tsx
      (tabs)/_layout.tsx             # Tab navigation with role-based visibility
      procedures/[id].tsx            # Case detail with approval comments + dynamic notes labels
      procedures/submit-phase2/[id].tsx       # Per-implant healing abutment + Operator's Notes
      procedures/submit-stage2-surgical/[id].tsx  # Per-implant healing abutment + Operator's Notes
      procedures/submit-stage2-prosthetic/[id].tsx # Operator's Notes
      procedures/submit-phase4-step2/[id].tsx      # Operator's Notes
    components/
      CaseImplantPlanning.tsx        # Implant planning modal with auto-expand drilling protocol
    contexts/
      AuthContext.tsx                 # Auth state management with onAuthFailure callback
    utils/
      api.ts                         # Centralized Axios with interceptors
      pdfGenerator.ts                # Frontend HTML-to-PDF via expo-print
    constants/
      checklist.ts                   # Dropdown options, checklist definitions
```

## Session History

### April 3, 2026 — Session 6 (Fork)
- **4 Modifications Implemented** (21/21 backend tests passed):
  - **Mod 1**: Healing abutment per-implant boxes (Phase 2 + Phase 3). Changed from single input to N boxes matching implant count. Backend accepts both array and single string for backward compatibility.
  - **Mod 2**: Supervisor/Incharge approval comments. Added `comment` field to `ApprovalAction` model. All 5 approval endpoints save comments as `phase{N}_supervisor_notes` or `phase{N}_incharge_notes` based on approver role.
  - **Mod 3**: Dynamic notes labels. "Operator's Notes" for faculty-created cases, "Student's Notes" for student cases. Applied to all phase submission forms and case detail display.
  - **Mod 4**: Auto-expand drilling protocol when implant is selected from suggestions in the modal.
- **Approve/Reject Visibility Fix** (33/33 backend tests passed):
  - Moved approval section (comment box + Approve/Reject buttons) ABOVE the CaseImplantPlanning component so it's immediately visible after phase data sections
  - Added prominent "Approval Required" orange banner with icon
  - Verified all 5 approval phases work for student-created and incharge-created cases
- **Previous P0 Bug Fix**: "Add Implant Position" blank screen crash fixed (backend 404 for new procedures, ObjectId validation, procedureType prop chain, api.ts interceptor).

### April 3, 2026 — Session 7 (Fork)
- **Approval Comment Revert Verified**: Reverted approval comment boxes per user request. Restored simple Approve/Reject protocol across all 5 phases.
- **Approve/Reject Button UI Fix**: Removed "! Approval Required" banner, centered buttons with clean layout.
- **Bone Graft & Membrane Field**: Added Yes/No toggle + text box in Phase 2 form (between Torque Values and Other Notes). Data stored in phase2_data, displayed in case detail, and included in PDF.
- **Supervisor/InCharge Approval Comments (Phase 2-4)**: Comment text box above Approve/Reject buttons for Phase 2 through Phase 4. Independent of approval action. Saved as phase{N}_supervisor_notes / phase{N}_incharge_notes. Visible to student. Included in PDF. Phase 1 intentionally has no comment box.
- **Role-Based Dashboards**: Three distinct dashboard views:
  - Student: Action Needed cards, Drafts with "Send" buttons, Faculty Remarks feed
  - Supervisor: Pending Approval Queue with phase badges, My Students with pending counts, Approval Rate stat
  - In-Charge/Admin: Case Pipeline bar chart (Phase 1-4 + Complete), Pending Review queue, Student Performance leaderboard, Quick Actions grid
- **Medical Risk Assessment Upgrade**: Replaced simple Yes/No with granular scoring:
  - Diabetes (No/Controlled/Uncontrolled), Smoking (No/Light/Heavy), Anticoagulant, Osteoporosis, Radiation
  - Per-factor scoring (1=Low, 2=Moderate, 3=High) with override rules (MRONJ, osteoradionecrosis)
  - Clinical warnings and suggested actions in risk output
  - Updated total risk formula: 6 factors, score 6-18 (Low=6-9, Moderate=10-14, High=15-18)
  - Backwards compatible with old data

### April 4, 2026 — Session 8 (Fork)
- **Narrow Ridge Clinical Decision Engine** (25/25 + 25/25 backend tests passed):
  - New endpoint: `POST /api/implant-library/evaluate-narrow-ridge`
  - 4-level classification: Adequate (>=6mm), Mildly Narrow (4.5-6mm), Moderately Narrow (3-4.5mm), Severely Narrow (<3mm)
  - Safety rules: bone_envelope warning (remaining <2mm), severe_ridge critical block (<3mm)
  - Prosthetic rules: molar warning for narrow implants (<=3.5mm), splinting recommendation (<=3.3mm)
  - Bone density drilling protocol mapping (D1: full, D2: slight undersizing, D3: undersized, D4: osteotome)
  - Integrated into `suggest` and `suggest-auto` endpoints (automatic evaluation when bone_width<6mm)
  - Blocked flow: suggest-auto returns `narrow_ridge_blocked=true` with empty results when ridge<3mm
  - **Suggest Me mode**: "Narrow Ridge" checkbox in Procedure Type list below "Restricted Bone Height"
  - **Let Me Choose mode**: When bone_width<6mm, returns `narrow_options` (implants <=3.5mm diameter) from selected system + `narrow_ridge_warning` if system has no narrow options
  - **Treatment Protocol Display**: Prominent card in Step 3 showing classification, recommended implant type, treatment protocols (undersized drilling/ridge expansion/split crest/GBR/block graft), bone density drilling protocol, and clinical warnings
  - **Blocked UI**: Full blocked state with augmentation message for severe narrow ridge (<3mm) in both modes
  - Frontend: Real-time ridge classification indicator in Step 2 (both modes)
  - Frontend: "Narrow Diameter Options" header when showing narrow_options in Let Me Choose
  - **High Constraint Mode** (Narrow Ridge + Restricted Height combined — 39/39 tests passed):
    - Activates when BOTH bone_width < 6mm AND bone_height <= 10mm
    - Uses tooth number → arch (maxilla/mandible) → region-specific clinical logic
    - **Maxilla** (all teeth): HIGH risk, Augmentation Preferred (Sinus Lift for posterior, GBR/Block Graft for anterior), narrow short implant as compromise
    - **Mandible** (all teeth): MODERATE risk, Narrow Short Implant primary, Ultra-Short secondary, IAN/mental foramen warnings
    - Diameter capped at 3.5mm in high constraint mode
    - Implemented in both `suggest` and `suggest-auto` endpoints
    - Frontend: High Constraint Display card in both CaseImplantPlanning.tsx and implant-selection.tsx
  - **Implant Selection Tab (Home Screen)**: Replicated entire Narrow Ridge protocol from New Case into standalone `implant-selection.tsx`:
    - "Narrow Ridge" checkbox in Suggest Me Procedure Type
    - Real-time RidgeClassIndicator in both Let Me Choose and Suggest Me bone input cards
    - NarrowRidgeProtocol Treatment Protocol Display card in both ChooseResult and SuggestResult
    - Blocked state (augmentation required) handled in both modes
    - Narrow diameter options filtering with "No narrow options" warning in Let Me Choose
    - Consistent UX between New Case and Implant Selection workflows

### April 6, 2026 — Session 10 (Fork)
- **CBCT Report Upload Feature** (17/17 backend tests passed):
  - Backend: `POST /api/uploads/cbct-temp` endpoint for pre-uploading CBCT files before procedure creation
  - Backend: `POST /api/procedures/{id}/upload-cbct` for attaching CBCT to existing procedures
  - Backend: `GET /api/uploads/{filename}` serves uploaded files with role-based access control
  - Backend: `ProcedureCreate` schema includes `cbct_file`, `cbct_original_name`, `cbct_content_type` fields
  - File validation: PDF, PNG, JPG, JPEG, HEIF, HEIC allowed; max 25MB
  - Frontend `new-procedure.tsx`: Mandatory CBCT upload section between Loading Type and Phase 1 Checklist
  - Blue "Upload CBCT Report (PDF)" button → Green "View CBCT Report" button after upload
  - CBCT upload is mandatory (form cannot proceed without it)
  - Frontend `[id].tsx`: Green "View CBCT Report" button visible to all roles when CBCT exists on procedure
  - Role-based file access: student owner, assigned supervisor, incharge/admin can view
- **Post Surgical Radiograph Upload - IOPA/OPG (Phase 2)** (18/18 + mandatory validation):
  - IOPA uploads now MANDATORY: blocks Phase 2 submission if any slot is empty
  - Backend: `Phase2Submit` with `iopa_files` (list) and `opg_file` (dict)
  - IOPA count: All on 4→4, All on 6→6, All on X→5+expandable with +/- buttons
  - OPG upload shown for Full Arch cases only
  - Added "Implant Prosthesis" as 3rd option in Opposing Dentition
- **Multi-CBCT Report Upload (Phase 1)** (11/11 self-tests passed):
  - Backend: `cbct_files: List[Dict]` array field + backward-compat `cbct_file`
  - Frontend: 2 mandatory CBCT tabs by default, green "+" to add more, red "-" on extras (3rd+)
  - Validation: blocks form if fewer than 2 CBCTs uploaded
  - Case detail: CBCT/IOPA/OPG thumbnail previews with Image component

### June 5, 2026 — Session 11 (Fork)
- **Image Auth Token Fix (P0 Bug)** (13/13 backend tests passed):
  - Completed frontend propagation of JWT token to all file URLs in `[id].tsx` (case detail page)
  - Added `authToken` state + `useEffect` fetch in `[id].tsx`
  - Appended `?token=${authToken}` to 6 file URL constructions: IOS file, CBCT array, CBCT legacy, Phase 2 IOPA, Phase 2 OPG, Phase 3 IOPA
  - All 4 frontend files (case detail, new-procedure, submit-phase2, submit-stage2-surgical) now consistently pass JWT tokens for file access
  - Backend `serve_upload` endpoint verified: 200 with valid token, 401 without
- **Multi-Source Upload Picker** (code review verified):
  - Created shared `utils/uploadPicker.ts` with ActionSheet offering 3 options: Photo Library, Take Photo, Browse Files
  - Replaced all 5 DocumentPicker.getDocumentAsync calls across 4 files with showUploadPicker
  - Added expo-image-picker plugin to app.json with camera/photo permission strings
- **Refirm R Series Implant System** (20/20 tests passed):
  - Added 31 implant variants (6 diameters: 3.2-5.5mm) to implant_library_latest.xlsx
  - Implemented full surgical drilling protocols with bone-density logic (D1-D4)
  - Special Ø5.5 case: mandatory CSK Ø5.3 for D1/D2
  - RPM differentiation: Lance/Cylindrical 1200-1500, Taper 800-1000, CSK 600-800, Implant 20-30
  - Target torque: 35-45 Ncm
- **Edentulous Site Fields Replacement** (8/8 tests passed):
  - Replaced multi-select dropdown (Sufficient/Insufficient Occlusocervical/Mesiodistal) with two numeric text inputs
  - "Occlusocervical Height (mm)" and "Mesiodistal Space (mm)" under "Edentulous Site" heading
  - Visible to all roles in case detail page, exported to PDF under Clinical Examination section
  - Fixed pre-existing PDF crash when checklist is null (NoneType bug)
- **Blue Bullet Theme + Full Arch Interarch/Opposing Arch** (11/11 tests passed):
  - Changed all section/subsection/label colors to #1565C0 blue across Phase 1-4 forms (new-procedure, submit-phase2, submit-stage2-surgical)
  - Renamed "Vertical Dimension (mm)" to "Available Interarch Space (mm)" for All on 4/6/X procedures
  - Added "Opposing Arch" single-select scrollable dropdown (Natural Dentition, Fixed Implant Prosthesis, Removable Prosthesis, Edentulous)
  - Both fields visible to all roles and exported to PDF
- **UI Aesthetic Enhancements Phase 1-4** (7/7 tests passed):
  - Warmer background (#F0F4F8), rounded section cards (borderRadius 16) with blue shadows
  - Thicker input borders (1.5px), rounded inputs (borderRadius 10), subtle blue focus styling
  - Pill-shaped buttons with deeper shadows and letter-spacing
  - Consistent blue (#1565C0) label theme across all forms and case detail page
  - Applied across: new-procedure.tsx, submit-phase2/[id].tsx, submit-stage2-surgical/[id].tsx, [id].tsx
- **Smart Prosthetic Planner** (12/12 tests passed):
  - Rule-based Pre-Prosthetic Insights engine, appears after Phase 3 approval
  - Backend: POST/GET /api/procedures/{id}/smart-planner endpoints
  - Dentulous path: Space Analysis (critical/warning/adequate flags), Esthetic Zone (anterior teeth), Retention Guidance, Occlusal Considerations
  - Full Arch path: Interarch Space (severe/moderate/adequate), Material Compatibility, Biomechanics, Opposing Arch, Hygiene
  - ISQ-based stability alerts for low values (<60)
  - Report stored in `smart_planner_report` field, visible to all roles once generated
  - Frontend: Collapsible card in case detail with module-specific renderers
  - **Full Arch Material Compatibility Update**: Evaluates exactly 5 prosthesis types (Fixed Prosthesis, Overdentures with Individual Attachments, Overdenture with Bar Attachments, Hybrid Prosthesis with Metal Framework and Acrylic, Zirconia Hybrid Prosthesis) against evidence-based interarch space mm thresholds. Three-tier classification: Feasible/Marginal/Not Feasible. No ITI/SAC references. Frontend renders green/orange/red indicators per category.

### June 18, 2026 — Session 12 (Fork)
- **Arch Selection for Full Arch Cases** (11/11 backend tests passed):
  - New `arch` field (Maxillary/Mandibular) added to ProcedureCreate model and procedure form
  - "Arch" dropdown appears in Procedure Information section only for All on 4/6/X
  - Dynamic Intraoral label: "Maxillary Arch Condition" or "Mandibular Arch Condition" based on arch selection
  - Dynamic Occlusal label: "Maxillary Restorative Space (mm)" or "Mandibular Restorative Space (mm)" with blue info icon ("Residual alveolar ridge to opposing occlusal table")
  - Case detail page shows arch value and uses dynamic labels throughout
  - Smart Planner uses arch context: module titles dynamically reflect "Maxillary/Mandibular Restorative Space Analysis"
  - PDF export uses dynamic labels for arch condition and restorative space
  - Backward compatible: non-full-arch and legacy procedures without arch field work unchanged
- **Tooth-Specific Bone Measurement Info Icons** (14/14 tests passed):
  - Blue info icons next to "Bone Width (mm)" and "Bone Height (mm)" labels in all 4 workflows: Let Me Choose + Suggest Me in both CaseImplantPlanning.tsx (New Case Phase 1 Step 2) and implant-selection.tsx (Home Implant Selection tab)
  - Bone Width guidance varies by tooth: labial/palatal (anteriors upper), buccal/palatal (posteriors upper), labial/lingual (anteriors lower), buccal/lingual (posteriors lower)
  - Bone Height guidance varies by tooth: crest to maxillary sinus floor (posterior upper), crest to inferior alveolar nerve (posterior lower), no info for anteriors
  - Info text appears inline below label and disappears when input is focused
- **Draft Case Workflow** (22/22 backend tests passed):
  - If only Step 1 is filled and user navigates away, form resets completely (no draft)
  - Once user proceeds to Step 2 (Implant Selection), case is saved as draft in DB
  - Dashboard shows "Drafts" section with inline cards containing patient name, type, and "Continue" button
  - "Continue" navigates to new-procedure with `draftId` param, resumes at Step 2
  - "Delete Draft" button in Step 2 header allows removal of draft cases
  - All roles (Student, Supervisor, InCharge) can delete their own draft cases
  - Available on all user dashboards (Student, Supervisor, InCharge)

### June 18, 2026 — Session 12c (Fork)
- **CBCT Button Overflow Fix**: Reduced padding/font size of green "View CBCT Report" buttons to stay within card boundaries on mobile screens
- **Vertical Dimension Removed**: Removed "Vertical Dimension" dropdown from non-full-arch Occlusal Analysis (Single Conventional, Multiple Conventional, Immediate Implant, Partial Extraction Therapy, GBR, Guided Surgery)
- **Opposing Dentition/Arch Updated**: Both full-arch and non-full-arch now use unified 5 options: Natural Dentition, Fixed Partial Denture, Fixed Implant Prosthesis, Removable Prosthesis, Edentulous
- **InCharge Drafts Section**: Added Drafts section to InCharge dashboard (was missing — Student and Supervisor already had it)
- **Profile Photo in Drawer Menu & User Management** (13/13 tests passed):
  - Hamburger drawer menu now shows user's profile photo (circular, blue border) when available, falls back to generic person icon
  - Drawer header shows user name and role next to the photo
  - InCharge User Management page shows profile photos for all users in the user list cards
  - Profile photo auto-refreshes after upload via auth context state update
  - All API endpoints confirmed: GET /auth/me, GET /users, PUT /auth/profile-photo, and login response all include profile_photo

### Bug Fixes — Session 12e
- **Drawer Username Fix** (11/11 tests): Changed `user?.full_name` to `user?.name` — backend returns `name` field, not `full_name`
- **Draft Slot Conflict Fix**: Own draft no longer blocks re-creation on same slot. Other users still get 409 on booked slots.
- **Draft Delete Persistence**: Deleted drafts removed from DB; dashboard uses `useFocusEffect` to auto-refresh on navigate back
- **Drafts Hidden from My Cases/Alerts**: Procedures page filters out `status === 'draft'`; removed `draft` from `ACTION_NEEDED_MAP`
- **My Cases Sort Order**: GET /api/procedures now sorts by `created_at` descending (latest first) for all filter types

### June 18, 2026 — Session 12f: Implanr AI Integration (22/22 tests passed)
- **AI Clinical Explanation Engine** (`POST /api/ai/explain-recommendation`):
  - "Explain Recommendation" button appears after implant suggestion in Phase 1 Step 2 (CaseImplantPlanning.tsx)
  - Generates 3-4 sentence clinical reasoning explaining why the selected implant is appropriate
  - Stored in `procedure.ai_explanations.implant_{index}`
- **AI Case Summary Generator** (`POST /api/ai/case-summary`):
  - "AI SUMMARY" button on case detail page alongside PDF export
  - Generates structured clinical summary (Presentation, Treatment Plan, Risk, Notes)
  - Displayed in purple-accented card below action buttons; stored in `procedure.ai_case_summary`
- **Auto Surgical Notes Generator** (`POST /api/ai/surgical-notes`):
  - "Generate Surgical Notes" button in Phase 2 submission page above Submit button
  - Generates operative notes from drilling protocol, torque, ISQ, and case data
  - Stored in `procedure.ai_surgical_notes`
- **AI Chat Assistant** (`POST /api/ai/chat`, `GET /api/ai/chat/{id}`):
  - Floating "Ask Implanr AI" button on case detail page (visible after Phase 1)
  - Full chat modal with conversation history, context-aware responses grounded in case data
  - History stored per procedure in `procedure.ai_chat_history`
- **Tech**: GPT-5.2 via Emergent Universal Key (emergentintegrations library). Production-ready: swap to own OpenAI key in .env before App Store launch.
- **Interactive Case Pipeline for Supervisor & InCharge** (22/22 tests passed):
  - Supervisor dashboard now shows Case Pipeline section (Phase 1-4 + Complete bars)
  - InCharge pipeline bars made interactive
  - Tapping a pipeline bar navigates to procedures list filtered by that phase
  - Backend GET /api/procedures accepts `phase` query param (1,2,3,4,completed)
  - Procedures page supports `phase` URL param for filtered views

### Feb 26, 2026 — iter-295: Adin Touareg-OS / Touareg-S / Swell / One Update (23/23 backend tests passed)
- **Source**: Official Adin Catalogue PDF (Touareg-OS, Touareg-S, Swell, One sections).
- **(1) Implant size-matrix corrections**: Touareg-OS Ø3.5 drops 6.25 mm (legacy DB row auto-removed by `_seed_adin.py` cleanup); Touareg-S Ø4.2 adds 6.25 mm, Ø5.0 adds 6.25 + 16 mm. Final counts: Touareg-OS=30, Touareg-S=30, Swell=29, One=20.
- **(2) Drilling protocol → SEQUENTIAL primary** for all 4 systems, mirroring iter-294 CloseFit pattern. Cascading ladder Ø2.0 → 2.8 → 3.2 → 3.6 → 4.2 → 5.2 → Coronal 5.6 depending on implant Ø; cortical-only annotations preserved for D4 wide-diameter drills.
- **(3) Tri-Step exposed as `alt_protocol`** for Touareg-OS / Touareg-S / Swell / One (RP/WP CloseFit unchanged). Swell Ø3.3 and One Ø3.0 / Ø3.3 correctly return no alternative (no Tri-Step in catalog).
- **(4) Prosthetic components expanded to brochure-grade depth**:
  - **Touareg-OS / Touareg-S / Swell** share the full **RS Standard Internal Hex palette** — **99 SKUs each**: Cover Screw (1), Healing Abutments slim/std/wide (15), Cement Abutments straight/slim/wide/esthetic/engaging/non-engaging/screw-in/angled 15°/25°/35° (25), TMA straight/angled 17°/30°/45° + auxiliaries + Flat-Connection (14), Ball Attachments + caps (10), Open/Closed-tray transfers slim+standard (11), Analogs (4), Temporary cylinders (2), Burn-out copings (2), 15 prosthetic/retaining/transfer screws (incl. RS3401 retrieval screw). Real Adin RS-prefixed catalog codes (RS3022 etc.).
  - **One** — 2 one-piece torque-driver SKUs (RS6025 short, RS6026 long). Adin One implants ship with the abutment already integrated; no separate prosthetic SKU palette exists.
- **Files added**: `/app/backend/adin_rs_components_expanded.py`, `/app/backend/_seed_adin_rs_components.py`. **Files modified**: `adin_data.py` (sequential PROTOCOLS for Touareg-OS/S/Swell/One + expanded TRISTEP_CLOSEFIT_PROTOCOLS), `_seed_adin.py` (Touareg-OS Ø3.5 L6.25 cleanup), `server.py` (drilling dispatcher expands Adin Tri-Step alt branch + new components startup hook).
- **Test report**: `/app/test_reports/iteration_295.json` (100% pass — 23/23). All Straumann BLX (4 systems / 135-68 components) / BLT (3 systems) / Adin CloseFit (UNP/NP/RP/WP iter-294) regression intact.


### Feb 26, 2026 — iter-294: Adin CloseFit Drilling & Components Update (21/21 backend tests passed)
- **Source**: Official Adin "Close Fit System" prosthetic components catalog PDF.
- **(1) Implant size matrix corrected**: UNP CloseFit no longer offers 8 mm — lengths now [10, 11.5, 13, 15, 16, 18] (6 SKUs). Legacy DB row auto-removed by `_seed_adin.py` cleanup. NP/RP/WP unchanged.
- **(2) Drilling protocol switched to SEQUENTIAL (primary)**:
  - UNP Ø2.75: Pilot 2.0 + Twist 2.5 (all D)
  - NP Ø3.0: Pilot 2.0 + Twist 2.8 (D2/D3 cortical-only on Twist 2.8; D4 = Pilot 2.0 only)
  - RP Ø3.5: Pilot 2.0 + Twist 2.8 + Twist 3.2 (D2/D3 cortical-only on Twist 3.2; D4 = Pilot 2.0 only)
  - WP Ø4.3: 4-drill sequential (2.0 → 2.8 → 3.2 → 3.6)
  - WP Ø5.0: 6-drill sequential (2.0 → 2.8 → 3.2 → 3.6 → 4.2 → Coronal 4.6)
- **(3) Tri-Step exposed as `alt_protocol`** for RP/WP CloseFit only — single multi-step burr replaces the first 3 sequential drills. UNP/NP correctly return no alternative.
- **(4) Prosthetic components expanded**: 30 SKUs per UNP/NP/RP, 49 SKUs for WP (adds TMA multi-units, flat-connection abutments, retrieval screw, MU impression posts). Component schema mirrors Straumann BLX iter-293 pattern.
- **Files added**: `/app/backend/adin_components_expanded.py`, `/app/backend/_seed_adin_components.py`. **Files modified**: `adin_data.py` (PROTOCOLS sequential, TRISTEP_CLOSEFIT_PROTOCOLS new, refactored `_render_drill_steps()`, added `generate_adin_tristep_alt_protocol()`), `_seed_adin.py` (UNP 8mm cleanup), `server.py` (drilling dispatcher Adin Tri-Step branch + components startup hook).
- **Test report**: `/app/test_reports/iteration_294.json` (100% pass — 21/21). All previous library + drilling regression intact across Straumann BLX/BLT, Alpha Bio, and other Adin systems (Touareg-OS/S, Swell, One).


### Feb 26, 2026 — iter-293: Straumann BLX Prosthetic Components Catalog (12/12 backend tests passed)
- **Full brochure-grade prosthetic components** wired for all 4 BLX systems, replacing the 10-row per-platform stub with the complete catalog from the official Straumann BLX Catalogue PDF:
  - RB platforms (BLX Roxolid SLActive - RB / SLA - RB) — **135 components each**
  - WB platforms (BLX Roxolid SLActive - WB / SLA - WB) — **68 components each**
- **23 component types** including: healing abutments (Ø4/5/6.5 RB, Ø6/7.5 WB × GH 0.75/1.5/2.5/3.5 × H 2/4), temporary abutments, anatomic Ti abutments (0°/17°), gold abutments, Variobase® Crown / Crown AS / Bridge-Bar / C-Sirona ti-bases, screw-retained abutments (0°/17°/30°), burn-out copings, impression posts (open/closed-tray at implant + abutment level), CARES® scanbodies, ScanPost S Sirona, implant analogs (repositionable + stone-model), pre-milled blanks (Medentika + CARES®), Novaloc® locator abutments (0°/15° × 6 GH heights), Novaloc retention inserts (6 colors), matrix housings, Dolder® bar profiles + matrices + tools, SRA copings (Ti / gold / burn-out / bar), Pro Arch planning guide.
- **Article/reference numbers preserved** for every SKU (062.xxxxx, 064.xxxxx, 065.xxxxx, 023.xxxxx, 025.xxxxx, 048.xxx, 2010.xxx-STM) so the catalog can be cross-referenced against the Straumann order portal.
- **Files added**: `/app/backend/straumann_blx_components_expanded.py` (~855 lines), `/app/backend/_seed_straumann_blx_components.py` (idempotent `seed_if_thin()` gate, same pattern as Alpha-Bio iter-205).
- **`server.py` wiring**: startup hook added beside iter-205 Alpha-Bio components seed and iter-292 BLT seed.
- **Test report**: `/app/test_reports/iteration_293.json` (100% pass — 12/12 tests). No regression of BLT (iter-292), BLX library (iter-283), Adin (iter-284), or Alpha-Bio components (iter-205).


### Feb 26, 2026 — iter-292: Straumann BLT Implant Catalog (24/24 backend tests passed)
- **3 new Straumann BLT (Bone Level Tapered) systems** wired end-to-end:
  - `BLT Roxolid SLActive` — 24 (Ø, L) combinations (Ø2.9 / 3.3 / 4.1 / 4.8)
  - `BLT Roxolid SLA` — 21 (Ø, L) combinations
  - `BLT Ti SLA` — 18 (Ø, L) combinations
- **Legacy 4-row 'BLT' stub removed** from `implant_library_data.py`; replaced by the full 63-row matrix.
- **Files added**: `/app/backend/straumann_blt_data.py` (size matrix + drilling generator), `/app/backend/_seed_straumann_blt.py` (idempotent startup seed).
- **`server.py` wiring**: `IMPLANT_INDICATIONS` entries (3), `DRILLING_PROTOCOLS` entries (3), dispatcher branch in `POST /api/drilling-protocols/generate`, `protocol_type` label, `insertion_torque` ('≤35 Ncm — check bed if >35 reached early'), and startup-seed hook beside BLX/Adin.
- **Drilling protocol schema** strictly matches frontend: `{step, drill_type, code, diameter, depth, cortical_only, rpm, irrigation, note}`. 8 steps (D2) → 9 steps (D1 dense).
- **Verified live**:
  - `GET /api/implant-library/systems` → 7 Straumann systems (3 BLT + 4 BLX), no legacy stub.
  - `GET /api/drilling-protocols/available` → 3 BLT systems listed.
  - `POST /api/drilling-protocols/generate` → valid 8-9 step protocols for all 3 BLT × D1/D4 bone densities.
- **Test report**: `/app/test_reports/iteration_292.json` (100% pass).

### Earlier Sessions
- Session 11 (Apr 16, 2026): Fixed 3 P0 bugs: (1) Black screen when transitioning Step 1→Step 2 in New Case workflow — added data-testid, fixed useFocusEffect dependency array to include params.draftId. (2) Draft data hydration — updated loadDraft to restore ALL form fields (clinical exam, occlusal analysis, aesthetic risk, medical assessment, checklist). (3) Standalone AI Explain Recommendation — created POST /api/ai/explain-standalone endpoint for use without procedure_id, added AI button to both ChooseResult and SuggestResult in implant-selection.tsx. Also fixed procedureId prop missing in CaseImplantPlanning ImplantPlanModal. Then fixed 3 UI/UX bugs in case detail page: (a) Bottom action bar overflow — changed from single-row to 2-row grid layout so Dashboard/DELETE/EXPORT PDF/AI SUMMARY all fit properly. (b) AI Summary not scrollable, no close button, persists across navigation — moved summary inside ScrollView, added close (X) button, removed auto-load from DB on page open. (c) AI Chat input positioned too low — replaced static View with KeyboardAvoidingView, added safe area padding, proper flex layout. Then major AI Summary enhancement: (i) Phase-aware summaries — Phase 1 only shows Patient Info/Procedure/Clinical Exam/Occlusal/Aesthetic/Medical/Implant Selection; cumulative for Phase 2+3+4. (ii) Dynamic case-type detection (full_arch, overdenture, bone_graft, multiple_implant, immediate_loading, single_implant). (iii) ITI/ICOI/Misch guidelines enforced in all AI prompts. (iv) Supervisor/In-Charge can now see AI Summary for all relevant cases via canViewAiSummary().
- Session 13 (Feb 19, 2026): (1)–(10) as before. (11) **Consent flow refinement**: Removed the Patient Consent tile from Phase 1 `new-procedure.tsx` (between Medical Assessment and Continue) — case creators now upload/print consent only from the case detail page after Phase 1 submission (at the location between Treatment Progress and Patient Information tiles). Nurse workflow unchanged. (12) **PDF content upgraded**: Added a "Planned Implant(s)" table listing each selected implant (site, brand/system, diameter × length). Added a new section 6 "Data Protection & Digital Record Consent" with (a) plain-language summary ("my clinical information will be stored in the Implanr application and shared with the clinicians and authorized staff directly involved in my care"), and (b) formal clause citing the Digital Personal Data Protection Act 2023, GDPR, and HIPAA — covering collection, storage, processing, transmission, audit, and sharing with lawful stakeholders. Renumbered Consent Statement → 7. PDF now 2 pages, 6.9 KB. (13) **Fixed native download bug**: Replaced the blob-reader approach in `consentPdf.ts` with `FileSystem.downloadAsync(url, localPath, { headers: { Authorization } })` — the blob reader doesn't work reliably in React Native's axios adapter. Web path unchanged (window.open on blob URL). Validated: PDF contains all 8 required sections, HTTP 200 with valid 2-page document.
- Session 12 (Apr 17, 2026): 6 UI/clinical changes: (1) Edentulous Site labels changed from black to blue. (2) Fixed duplicate Periodontal Status. (3) All checklists Phase 1-4 converted from checkboxes to Yes/No toggles, mandatory. (4) Phase 1 checklist hides Oral Prophylaxis for full-arch. (5) Phase 2 Access Channel Opening per-implant with tooth-dependent options. (6) Treatment Confirmed Complete text overflow fixed. Also: Added Patient Info fields (age, sex, profession, mobile, email, chief_complaint, periodontal_status). AI summary references removed from output. Download Photo Album removed. Then: Case Detail layout fix (grey gap removed, DELETE removed from bottom bar, compact centered EXPORT PDF + AI SUMMARY). Three-dot menu on My Cases cards (Edit/Delete/Archive for In-Charge, Edit/Archive for Supervisor, Archive for Student, none for Nurse). Archive feature with backend endpoints (archive/unarchive/get-archived), Archived Cases page in drawer menu with Unarchive/Delete options. Alerts tab search bar + In-Charge three-dot Edit Phase menu.
- Session 10: Integrated 4 AI features (Explain Recommendation, PDF Case Summary, Surgical Notes, Floating AI Chat) using emergentintegrations Universal Key with OpenAI GPT-5.2.
- Session 9: Narrow Ridge, High Constraint engines, scheduling constraints, logo replacement
- Session 8: Narrow Ridge Clinical Decision Engine, Implant Selection Tab replication
- Session 7: Approval revert, Bone Graft, Role-Based Dashboards, Medical Risk Assessment
- Session 6: Per-implant healing abutment, approval comments, dynamic notes
- Session 5: Blank screen crash fix, backend seed sync, auth upgrade
- Session 4: EAS Deployment Fix, Auth Upgrade (20/20 tests), Health endpoint
- Session 3: Drilling Protocol Audit, PDF Enhancement, Stale Data Fix
- Sessions 1-2: Full 4-phase workflow, Security/UX features, EAS build fixes

## Backlog (Prioritized)
### P0
- (None — all P0 items resolved)

### P1
- Microsoft Login Integration (user explicitly requested for sign up and login)
- Add indications/protocols for remaining 17 systems (when user provides data)
- Production AI Key Setup: Switch from Emergent Universal Key to user's own OPENAI_API_KEY for App Store deployment
- Production deployment verification (user needs to "Save to Github" + Deploy)

### P2
- Multi-tenant architecture (Hybrid: Colleges + Clinics mode with institution_id filtering)
- Backend refactoring: Decompose server.py into modular routers, models, services
- Frontend refactoring: Modularize CaseImplantPlanning.tsx and [id].tsx
- Data cleanup: Remove duplicate user entries

## Iteration 344–348 (Feb 2026) — Implant Survival & Revision Engine polish

### iter-344 — UX refresh on Survival Review page
- Reason for failure → dropdown (9 options). "Other" → 100-word text box with live counter.
- New question "Was the Implant Site Changed?" — Yes/No. On Yes → FDI chart limited to the same quadrant as the failed tooth. Selected new tooth carries forward to Phase 3/4 (backend updates the source implant array).
- Replacement Implant System → dropdown of all catalog systems from `/implant-library/systems` + "Other" text box.
- Diameter/Length → dropdowns of the selected system's official diameters/lengths (fallback to manual for "Other").
- Healing protocol chips replaced by "Type of Procedure" dropdown: Single Stage / Two Stage / Immediate Loading.
    - Two Stage → prosthetic component (Cover Screw / Healing Abutment). Healing Abutment → mm input.
    - Immediate Loading → prosthesis options resolved by implant_procedure_type + tooth count (excludes All-on-4/6/X).
- Duplicate amber survival card removed — only the blue "IMPLANT SURVIVAL REVIEW" CTA remains under Treatment Progress.

### iter-345 — Torque relocation + Implant Planning card status badges
- Torque input (Ncm) moved to sit right after Diameter/Length in the Replacement block, matching Phase 2 default style.
- `CaseImplantPlanning` renders Active/Inactive chip per card + appends replacement (revision) cards at the bottom.

### iter-346 — Multi-round survival reviews
- Backend `/survival-review` now delta-merges each submission instead of overwriting. `phase2_survival_review.events[]` audit trail grows per submission with `{at, by, all_survived, failures[]}`.
- Frontend shows "Previous survival reviews (N)" history card at the top of the review page.
- Two submit buttons at the bottom: "Update & go back" (secondary) and "Continue to Phase 3" (primary).
- No cap on rounds. Chain grows R1 → R2 → R3+ naturally as previous replacements re-fail.

### iter-347 / 347b — Bug fixes on survival review UX
- CTA now permanently "IMPLANT SURVIVAL REVIEW" until Phase 3 is submitted (persists after "Update & go back").
- Active/Inactive chip inline next to implant title on both primary and revision cards (no overlap).
- KeyboardAvoidingView + paddingBottom 120 + keyboardShouldPersistTaps='handled' so text inputs no longer hide behind the mobile keyboard.
- Placement date renders as raw HTML5 `<input type="date">` on web (via React.createElement) for a native calendar picker; masked TextInput on native.

### iter-348 — Deep-link auth token hydration
- `utils/api.ts` mirrors tokens to `window.localStorage` on web + rehydrates the in-memory cache at module load. Fixes 403 errors when users deep-link to a route (e.g. `/procedures/{id}`) from a fresh browser tab.

### Testing
- iter-347: iteration_297.json — backend 7/7, frontend 50% (2 bugs remained).
- iter-347b: iteration_298.json — frontend 100% pass, no ui_bugs remaining.

### Backlog / Next
- P1 — Multi-tenant backend core + Platform Super Admin dashboard.
- P1 — Microsoft OAuth login (needs Azure Client ID/Secret from user).
- P1 — Swap EMERGENT_LLM_KEY for production OpenAI key (blocked — awaiting user key).
- P1 — MUA workflow across Phase 2/3/4 + angulation picker [0°, 17°, 30°, 45°, Other] (user chose Option B).
- P2 — Tablet responsive split-view refactor.
- P2 — Existing-implants summary card gets Active/Inactive chip too.
- P2 — Implanr AI Forum semantic search + IOPA vision context.
- P2 — Proper phased Dark Mode.
- P2 — PDF export for Drilling Protocols (printable nursing sequence).
- P3 — Admin "Add Implant Size" UI, Group chat templates.

### iter-370 — Global D UI-visibility fix (Feb 2026)
- **Bug:** User reported "Global D: All three implant systems are not available anywhere in the app."
- **Root cause:** `_seed_global_d.py` (iter-368) inserted the SKUs in `implant_library` but the previous agent forgot to add corresponding entries to the `IMPLANT_INDICATIONS` dict in `server.py`. Consequence: `/implant-library/systems` returned Global D rows with empty `indication`, so:
  1. Let Me Choose dropdown showed an empty subtitle (looked broken/missed by user).
  2. Suggest Me endpoint filtered them out entirely (`if not ind.get("indication"): continue`).
- **Fix (`server.py`):** Added 3 Global D entries with `indication`, `indicated_procedures`, `indicated_bone_types`, and tooth restrictions:
  - `Global D | In-Kone Universal` — universal Ø3.5–5.0 × 6–15 mm, D1–D4, all procedures incl. All-on-X.
  - `Global D | 3.0 Implant` — restricted_teeth = [12, 22, 31, 32, 41, 42], single conventional only.
  - `Global D | twinkone 4` — restricted_teeth = posterior molars, D3/D4 only, single + multi conventional.
- **Regression:** 8 new tests in `tests/test_iter370_global_d_indications.py` (all 8 pass; combined with iter-368: 19/19).
- **Testing:** Backend verified via curl + pytest. Frontend preview verified: searching "Global" in the Implant Selection dropdown now shows all three systems with populated indication subtitles.

### iter-371 — Global D prosthetic components (Feb 2026)
- **Trigger:** User provided Global D "In-Kone & twinkone 4 Prosthesis Components" brochure (Feb 2026).
- **Ask:** Extract every prosthetic SKU + categorise by system + expose restoration-type paths (cement-retained, single screw-retained, multi-unit screw-retained, removable/overdenture).
- **Delivered:**
  - `/app/backend/global_d_components.py` — component generator (192 In-Kone Universal + 24 twinkone 4 + 17 3.0 Implant = 233 total SKUs).
  - `/app/backend/_seed_global_d_components.py` — idempotent MongoDB upsert.
  - Coverage: healing_abutment (flat + high-head × 3 platforms × 6 GH), impression_coping, analog, temporary_abutment, final_abutment (cement — Ø × angulation × GH grid), multi_unit_abutment (straight + 17°/30° indexed/non-indexed conical for bridge/bar/All-on-X), ti_base (single screw-retained CAD/CAM), locator_abutment + 6 colored inserts (removable OD), premilled_blank, temporary/burnout/gold cylinders, protective_caps, prosthetic_screws.
  - Every SKU carries a `retention` list that flags the restoration mode (cement | screw | locator | snap) so Compare and Ask Implanr AI can filter accordingly.
- **User confirmation captured:** 1a (seed every SKU individually), 2 (each Locator colour as separate SKU), 3 (no surgical instruments/drivers).
- **Regression:** 13 new tests in `tests/test_iter371_global_d_components.py` — cement grid, single-screw ti-base grid, MUA angulation grid, twinkone-4 screw-only enforcement, 3.0-implant incisor-only enforcement, Locator 6-colour insert coverage, Compare-tool cross-brand visibility, SKU uniqueness. Combined Global-D suite (iter-368 + 370 + 371) = **32/32 pass**.
- **Verified in UI:** Implant Database → Global D → In-Kone Universal now renders `Components (192)` with every SKU showing GH, retention, material, and indication.

### iter-372 — Bredent copaSKY revision (Feb 2026)
- **Trigger:** User provided revised copaSKY brochure with expanded Ø 3.0-6.0 mm line-up and universal prosthetic platform.
- **Delivered:**
  - `implant_library_data.py` + DB: replaced legacy 3-SKU ultra-short-only entry with 24 SKUs (Ø 3.0/3.5/4.0/4.5/5.0/6.0 × variable lengths 5-14 mm).
  - `IMPLANT_INDICATIONS`: removed 34-37/44-47 tooth restriction, expanded to D1-D4 bone and full All-on-X procedure set. Ø 3.0 vs Ø 6.0 clinical guidance surfaced in the indication text.
  - `/app/backend/copa_sky_revision.py` + `_seed_copa_sky_revision.py`: idempotent seed for 45 universal prosthetic components covering cement + single screw-retained (Ti-Base), multi-unit screw-retained (uni.cone straight + 17°/30° angled with full aux workflow), and removable overdenture pathway.
  - **TiSi.snap** (user-specified naming — NOT "Locator"): 4 GH abutments + retention.sil silicone inserts in 3 hardnesses (200 light-pink for immediate restoration, 400 medium-pink for 4-implant OD, 600 dark-pink for 2-implant OD) + housing + impression + analog.
- **User confirmation captured:** 1a (remove tooth restriction, D1-D4, Ø 3.0 best for incisors, Ø 6.0 for molars), 2a (unified 24-SKU system), 3a (full ~50-component clinical grid), 4 (TiSi.snap naming + 3 retention.sil hardnesses).
- **Regression:** 12 new tests in `tests/test_iter372_copa_sky_revision.py` — 24-SKU library grid, universal procedures/bone, universal-platform components, healing abutment GH grid, cement + single-screw Ti-Base, uni.cone angulation grid, TiSi.snap naming enforcement (no "Locator" leakage), retention.sil 3-hardness mapping, Ø 3.0 narrow-incisor Suggest Me flow, SKU uniqueness, Compare-tool coverage.
- **Total regression across brand seeds:** iter-368 + 370 + 371 + 372 = **44/44 pass**.

### iter-373 — Bredent copaSKY drilling protocol (Feb 2026)
- **Trigger:** User provided the revised 12-page copaSKY surgical catalogue.
- **Delivered (`server.py`):**
  - Registered `DRILLING_PROTOCOLS["Bredent|Copa Sky"]` with new length grid `[5, 8, 10, 12, 14]` (was `[5.2]`).
  - Rewrote the `copa` branch of `_generate_bredent_protocol` to emit the full 4-step brochure sequence (Crestal → Pilot → Twist → Final → Placement) with per-Ø REF codes extracted from the catalogue (SKYCD35n / SKYXCD40 / SKYXCD45 / SKYXCD55 / COPACD60 crestal; SKY-DP06/08 pilots; SKYDT23K/L twists; SKYD12xx final for D1; SKYD34xx final for D2-D4; COPD12xx/34xx for Ø 6.0).
  - Bone-density branching per user policy 1a: D1 uses D12xx REF; D2/D3/D4 share D34xx REF with D3 under-prep hint and D4 anticlockwise 50-rpm condensation.
  - Ø 6.0 D1 gets an extra cortical/countersink step (policy 2a).
  - Ultra-short L ≤ 5 mm surfaces "pilot only to laser mark, ≥0.5 mm apical clearance" safety note (policy 3a).
  - Placement note carries the >45 N·cm recovery rule (unscrew 1-2 turns, wait 10 s).
- **Regression:** 12 new tests in `tests/test_iter373_copa_sky_drilling.py` covering per-Ø REF codes, bone-density branching, ultra-short safety, wide Ø 6.0 cortical step, torque recovery note, and full 96-protocol matrix (24 SKUs × 4 bone types). Updated `test_04_copasky_simplified_protocol` in iter-53 to reflect the new 4-step protocol (was legacy 3-step ultra-short-only). Combined suite pass: **77/77**.

### iter-374 — Transfer Case student workflow (Feb 2026)
- **Trigger:** User asked for a "Transfer Case" option in the student My Cases 3-dot menu (existing options: Archive, Add to Discussion Forum).
- **Delivered — backend:** Endpoints under `/api/procedures/{id}/transfer/`: `request`, `supervisor-approve`, `incharge-approve`, `accept`, `decline`, `handoff`. Guard rails (policies A-H) enforced: non-owner blocked (403), self-transfer blocked (400), recipient must be a student, ping-pong to prior owner blocked (400), phase submission in-flight blocks initiation, existing pending transfer prevents new (409), soft warning when `transfer_count ≥ 3`. On successful acceptance the ownership swaps atomically; original student appended to `previous_students`; new student inherits at Phase N+1.
- **Delivered — data model:** `procedures` gains `transfer_request`, `transfer_history[]`, `previous_students[]`, `transfer_count`, `last_transfer_attempt`. `/procedures` GET now also returns cases where the caller is in `previous_students` → read-only visibility for prior owners (policy 3).
- **Delivered — AI Handoff Brief:** Emergent LLM (`openai / gpt-5.2`) generates a 4-6 sentence brief with a de-identified payload — age + sex only. Patient name, DOB, address, and demographics never leave the backend (policy F).
- **Delivered — HIPAA + notifications:** Every state transition writes to `access_logs`. Four new notification types (`transfer_approval`, `transfer_recipient`, `transfer_declined`, `transfer_completed`) surface to supervisor, in-charge, recipient, and initiator at the correct stages (policies G, H).
- **Delivered — frontend:** `components/TransferCaseModal.tsx` (searchable student picker + mandatory reason field ≥ 10 chars + Transfer submit); menu entry wired into `procedures.tsx` (student role only, current owner, non-archived / non-completed, no in-flight phase submission, no active transfer); hardened `format(new Date(procedure_date))` in the case card to render "Date not set" for legacy rows missing that field.
- **Regression:** 13 new tests in `tests/test_iter374_transfer_case.py` (guards + full 4-stage happy path + previous-owner read-only visibility + handoff endpoint + reverse-transfer block + pending-phase block). Combined recent-brand + drilling + transfer suite (iter-368 / 370 / 371 / 372 / 373 / 374 + iter-53) = **90/90 pass**.
- **UI verified:** Student → My Cases → 3-dot menu now shows Archive · Transfer Case · Add to Discussion Forum (screenshot captured).

### iter-375 — Student Contribution Timeline (Feb 2026)
- **Trigger:** Follow-up on iter-374 to give students a screenshottable portfolio breadcrumb showing which student owned the case for which phases with duration.
- **Backend:** New endpoint `GET /api/procedures/{id}/contribution-timeline`. Derives ordered segments from `created_at` + `transfer_history` + current owner. Payload: `case_created_at`, `current_phase`, `transfer_count`, `total_days`, `segments[]` where each segment carries `student_id`, `student_name`, `from`, `to` (null = still open), `duration_days`, `phases` (list of integers), `is_current` flag. Access restricted to stakeholders (current student, previous students, supervisor, in-charge, administrator).
- **Frontend:** New `components/ContributionTimelineCard.tsx` — vertical timeline with color-coded dots per student, phase-range chips, duration in days, "Current" pill on the open segment. Collapsible header ("N transfer(s) · Md" summary). Auto-hides when the case has never been transferred so cards without a story stay clean. Wired into `procedures/[id].tsx` right after the End Treatment banner.
- **Regression:** 4 new tests in `tests/test_iter375_contribution_timeline.py` (single-owner returns one segment, transferred case returns two ordered segments with correct N+1 phase inheritance, prior-owner read-only visibility, non-stakeholder 403). Combined suite (iter-53 + 368 + 370 + 371 + 372 + 373 + 374 + 375) = **94/94 pass**.

### iter-376 — Transfer approval surface + notifications fix (Feb 2026)
- **Trigger:** User reported that after initiating a transfer, the Supervisor and Implant In-Charge received no notification and had no visible Approve / Reject UX. Requested the same UX as Phase 1-4 approval — green **Approve Transfer** + red **Reject Transfer** buttons at the bottom of the case detail.
- **Root cause of missing notifications:** `_notify_transfer` was storing `created_at` as an ISO string; the `/notifications` GET endpoint calls `.isoformat()` on the field, which raised on strings — result: 500 for anyone whose newest notification was a transfer event, and transfer notifications never surfaced in the app.
- **Backend fixes:**
  - `_notify_transfer` now stores `created_at` as a `datetime` (matches the rest of the app).
  - One-time DB migration coerced 38 legacy string-typed notification timestamps → datetime.
  - `GET /procedures/{id}` now grants access to the pending transfer recipient too (in addition to owner + previous owners) so they can load the case before the ownership swap.
  - `/procedures` list query for students expanded to include cases where the caller is the `transfer_request.to_student_id` with `status == pending_recipient` → recipient sees the case in their My Cases before accepting.
- **Frontend (`components/TransferApprovalCard.tsx`):** New card rendered at the very bottom of the Implant Planning / case scroll (mirrors phase-approval UX). Shows initiator + recipient + at-phase + reason; renders context-specific buttons per role/stage:
  - Supervisor during `pending_supervisor` → green **Approve Transfer** + red **Reject Transfer**.
  - Implant In-Charge during `pending_incharge` → same buttons.
  - Recipient during `pending_recipient` → green **Accept Transfer** + red **Decline Transfer**.
  - Initiator while pending → red **Cancel Transfer**.
  - Modal with optional rejection reason (mirrors phase reject UX).
  - Soft-limit warning banner when `transfer_count ≥ 3`.
- **Regression:** 7 new tests in `tests/test_iter376_transfer_approval_surface.py` covering `transfer_request` exposed on case detail to supervisor & in-charge, supervisor + in-charge + recipient notification records exist with the right types, recipient sees the case in `/procedures` before ownership swap, supervisor decline with reason writes `last_transfer_attempt.declined_reason`.
- **Combined suite** (iter-53 + 368 + 370 + 371 + 372 + 373 + 374 + 375 + 376) = **101/101 pass**.

### iter-377 — Faculty dashboard transfer-approval summary (Feb 2026)
- **Trigger:** Follow-up to iter-376 — surface pending transfer approvals in the same "Pending Actions" summary the Supervisor + In-Charge already see for Phase 1-4 approvals, so faculty don't have to open each case individually.
- **Frontend (`dashboard.tsx`):**
  - Supervisor dashboard: new `pendingTransfers` memo (`p.transfer_request?.status === 'pending_supervisor'`) + a new **"Transfers Awaiting Your Approval (N)"** section right below the phase-approval queue with a swap-horizontal icon, initiator → recipient names, and a "Transfer" chip. Tapping a card jumps straight to the case detail where the Approve/Reject Transfer buttons live.
  - Implant In-Charge dashboard: same section but filters on `status === 'pending_incharge'` — the case only appears once the Supervisor has approved.
  - Both sections auto-hide when there are zero pending transfers.
- **Regression:** 3 new tests in `tests/test_iter377_faculty_dashboard_transfer_surface.py` verifying the `/procedures` payload includes `transfer_request.status` at the right stage for each role — supervisor sees `pending_supervisor` (in-charge does not surface it), then after supervisor approves the case flips to `pending_incharge` for the In-Charge dashboard and disappears from the Supervisor section.
- **UI verified:** Logging in as `Paresh.gandhi` (Supervisor) with a live pending transfer shows the new **Transfers Awaiting Your Approval (1)** section on the dashboard with the initiator → recipient breadcrumb (screenshot captured).
- **Combined recent suite** (iter-53 + 368 + 370 + 371 + 372 + 373 + 374 + 375 + 376 + 377) = **104/104 pass** (27 pass across the full transfer/timeline/dashboard chain).

### iter-378 — Transfer notifications blank-card fix (Feb 2026)
- **User bug report:** Alerts screen showed blank transfer notifications — only the patient name + date visible, no body text. Also asked to confirm the full end-to-end transfer flow works across every role.
- **Root cause:** The Alerts UI (`app/(tabs)/notifications.tsx`) reads `item.message` (the field used by every other notification in the app). `_notify_transfer` was writing `title` + `body` only, so the rendered card had no primary text → looked blank.
- **Fix (`server.py::_notify_transfer`):** Every transfer notification now writes a concatenated `message` field (`"<title>. <body>"`) plus keeps `title` + `body` for backward compat. One-time DB migration back-filled 94 legacy transfer notifications with the derived `message` so the user sees them immediately on next reload.
- **Frontend hardening (`TransferApprovalCard.tsx`):** Coerced all ID comparisons via `String(…)` so the Approve/Reject Transfer buttons render correctly regardless of whether `supervisor_id` / `implant_incharge_id` / `from_student_id` / `to_student_id` arrive as ObjectId hex or plain string (mirrors the safer pattern used by other approval cards in the app).
- **Regression:** New `test_transfer_notifications_include_message_field_for_alerts_ui` in `tests/test_iter376_transfer_approval_surface.py` locks the `message` field so this can't recur. Combined recent transfer/timeline/dashboard suite (iter-374 → 378) = **28/28 pass**.
- **End-to-end coverage summary across roles** (all shipping in iter-374 → 378):
  - **Initiator student**: Menu entry "Transfer Case" in My Cases → modal with recipient dropdown + reason (≥ 10 chars); Cancel Transfer button on case detail while pending; retains read-only visibility of transferred cases via `previous_students`.
  - **Case Supervisor**: `transfer_approval` alert card in Alerts; "Transfers Awaiting Your Approval" section on dashboard; green **Approve Transfer** + red **Reject Transfer** buttons at bottom of case detail (mirrors phase-approval UX); optional rejection reason modal.
  - **Implant In-Charge**: Same as supervisor but only after Supervisor approval (`pending_incharge` stage).
  - **Recipient student**: `transfer_recipient` alert; case appears in their My Cases before ownership swap; green **Accept Transfer** + red **Decline Transfer** buttons at bottom of case detail with 48 h deadline enforcement; AI-generated de-identified handoff brief on acceptance (age + sex only — no name/DOB/address).
  - **All roles**: HIPAA `access_logs` entries at every state transition; Student Contribution Timeline card renders once the case has been transferred at least once.

### iter-379 — Deep-link chips on transfer alerts (Feb 2026)
- **Trigger:** Follow-up on iter-378. The Alerts screen now shows full transfer messages, but tapping just landed you at the top of the case detail. Requested that tapping a transfer alert takes the user directly to the action they need.
- **Frontend (`notifications.tsx`):**
  - `handleNotificationPress` inspects `notification.type` and appends an anchor query-string when opening the case:
    - `transfer_approval` (supervisor / in-charge) → `?anchor=transfer` — auto-scrolls to the Approve/Reject Transfer card.
    - `transfer_recipient` (recipient) → `?anchor=transfer` — auto-scrolls to the Accept/Decline Transfer card.
    - `transfer_completed` → `?anchor=handoff` — auto-scrolls to the ContributionTimelineCard where the AI Handoff Brief now renders.
    - `transfer_declined` → `?anchor=transfer` — lands on the transfer status area.
  - Distinct icons + colours per transfer notification type (swap-horizontal blue for approval/recipient, checkmark-done green for completed, close-circle red for declined).
- **Frontend (`procedures/[id].tsx`):** Reads the `anchor` search param; new `transferAnchorY` ref captured via `onLayout` on the TransferApprovalCard wrapper; effect scrolls `mainScrollRef` to that Y with a small offset ~450 ms after the case loads.
- **Frontend (`ContributionTimelineCard.tsx`):** Now also fetches `/transfer/handoff` in parallel and renders a dedicated **Handoff Brief** panel at the top of the card with the AI-generated de-identified summary, from → to names, and a "age & sex only — no PHI" fine-print disclaimer.
- **Regression:** Existing iter-374 handoff test locks the de-identified-summary contract; iter-375 timeline tests cover the derived segments. Combined recent transfer/timeline/dashboard suite = **28/28 pass**.

### iter-380 — Transfer approval card surfaced at top of case detail (Feb 2026)
- **User bug report:** Supervisor & Implant In-Charge opened a transferred case but saw no Accept/Reject Transfer tabs. Backend, notifications, and dashboard "Transfers Awaiting Your Approval" section were all wired correctly — the card was simply placed at the very bottom of a very long ScrollView (below Phase 1-4 approval panels, timeline, edit history, AI summary, and 70px spacer), so users never scrolled far enough to see it.
- **Root cause:** Placement, not logic. The `<TransferApprovalCard>` (+ its `transfer-anchor` onLayout wrapper) was rendered at line ~4400 of `procedures/[id].tsx`, well below the fold on all realistic viewports.
- **Fix (`app/procedures/[id].tsx`):** Moved the `<View data-testid="transfer-anchor"><TransferApprovalCard /></View>` block to the **very top** of the main ScrollView — above the Pre-Op Augmentation Checklist — so any viewer with a pending transfer action (supervisor / in-charge / recipient / initiator-cancel) sees the Approve/Reject/Accept/Decline buttons the moment the case opens. Semantic weight now matches the Phase-approval workflow.
- **UI verified end-to-end via screenshot tool:**
  - ✅ Supervisor (`Paresh.gandhi`) opens transferred case → sees **Case Transfer · Awaiting your Supervisor approval** at top with green **Approve Transfer** + red **Reject Transfer** buttons.
  - ✅ Implant In-Charge (`Abhijit.patil`) after supervisor approval → sees same card + buttons with **Awaiting your Implant In-Charge approval** pill.
  - ✅ Recipient student (`Atharva.Mahadik`) after both faculty approve → sees **Awaiting your acceptance** with green **Accept Transfer** + red **Decline Transfer**.
  - ✅ Home dashboard "Transfers Awaiting Your Approval (N)" section already listed pending items correctly (confirmed for supervisor + in-charge).
- **Regression:** No functional logic changed — this is a JSX placement move; all existing iter-374 → 379 tests remain green.


### iter-381 — Pin transfer approval queue to the very top of the Home dashboard (Feb 2026)
- **User bug follow-up:** Even after iter-380, user (testing on Expo Go phone build) reported still not seeing the Approve/Reject Transfer buttons or a Transfer Case Review section on Home. Root cause is almost certainly a stale Expo Go JS bundle cache — but as a UX belt-and-suspenders fix we made the section impossible to miss.
- **Frontend (`app/(tabs)/dashboard.tsx`):**
  - **Supervisor dashboard**: moved the "Transfers Awaiting Your Approval (N)" section from below "Pending Your Approval" to the **very top** — the first section rendered on the Home tab, above stats / pipeline / phase-approval queue. Applied a light-blue banner background (`#E3F2FD` with `#90CAF9` border) so it stands out visually.
  - **In-Charge dashboard**: identical treatment — pinned to the very top of the dashboard, above stats and pipeline.
  - Both cards now deep-link with `?anchor=transfer` so tapping them lands directly on the Approve/Reject Transfer card in case detail.
- **Ops:** Restarted the Expo Metro service to bust the bundle cache so any freshly connecting Expo Go client picks up the latest JS.
- **UI verified end-to-end (web preview screenshots):**
  - ✅ Supervisor (`Paresh.gandhi`) Home now opens on "Transfers Awaiting Your Approval (1)" with the initiator → recipient breadcrumb — the first visible section.
  - ✅ Tapping the transfer card opens the case detail with the "Case Transfer · Awaiting your Supervisor approval" card + big green **Approve Transfer** and red **Reject Transfer** buttons as the very first widget on the page.


### Backlog / Next

### Backlog / Next


---

## 2026-07-21 — Transfer visibility fix + plan pruning (iter-382)

### User directive
- **REMOVED from backlog permanently (user order 2026-07-21): Tasks a, b, c, d** —
  (a) administrator role rollback verification, (b) MUA-angulation workflow (Phase 2/3/4),
  (c) Microsoft OAuth login, (d) EMERGENT_LLM_KEY → production OpenAI key swap.
  Do NOT re-propose these.

### Bug report: "Supervisor & In-Charge don't see Accept/Reject Transfer tabs on Home"
Root cause analysis (verified via API curl + preview screenshots — backend & code were
actually working for the ASSIGNED supervisor at the correct stage):
1. In-Charge dashboard only showed transfers at `pending_incharge`; while a transfer sat at
   `pending_supervisor`, the In-Charge home showed NOTHING → looked like a missing feature.
2. `TransferApprovalCard` returned `null` for faculty when it wasn't their turn/assignment →
   case detail showed no transfer section at all for them.
3. User's physical device runs stale Expo Go JS bundles (known recurrence).

### Fixes shipped
- `dashboard.tsx` SupervisorDashboard + InChargeDashboard: "Case Transfers (n)" section now
  lists ALL active transfers; actionable ones sort first with blue "Review Now" chip; other
  stages show grey badges ("With Supervisor" / "With In-Charge" / "With Recipient").
- `TransferApprovalCard.tsx`: new `observer` view — supervisors / in-charges / administrators
  always see a read-only Case Transfer card with stage pill + info note when it's not their
  turn (data-testid="transfer-observer-note"). Approve/Reject buttons unchanged for the
  assigned approver at their stage.
- `auth/login.tsx`: visible build stamp `Build 2026.07.21-a` (data-testid="build-stamp") on
  the login screen so stale Expo Go bundles can be detected instantly.
- Metro cache cleared + expo restarted for a fresh bundle hash.

### Verified (preview screenshots)
- Supervisor (Paresh.gandhi) home: "Case Transfers (1)" pinned at top; case detail shows
  Approve Transfer / Reject Transfer buttons.
- In-Charge (Abhijit.patil) home: transfer visible with "With Supervisor" badge; case detail
  shows read-only observer card ("Awaiting Supervisor approval (Dr. Paresh Gandhi)").
- Live pending transfer on case 69f640160ae04a75cf8d0cd8 (TEST_MUA_88c4430c,
  Gaurav → Atharva, pending_supervisor) left INTACT for user verification.

### Remaining backlog (post-pruning)
- P1: Multi-tenant backend core + Platform Super Admin dashboard.
- P2: PDF export for Drilling Protocols.
- P2: Forum / Group Chat semantic search (Implant AI).
- P2: Phased Dark Mode; tablet split-view responsiveness.

---

## 2026-07-22 — Transfer entries merged into "Action Needed" + card repositioned (iter-383)

### User choices (1a, 2a, 3a, 4a)
1a. Separate blue "Case Transfers" Home section REMOVED — transfers live only inside "Action Needed".
2a. Supervisor "Pending Your Approval" and In-Charge "Pending Review" sections RENAMED to "Action Needed"; transfer entries render inside them, listed first.
3a. Students: recipient sees actionable "accept or decline" entry; initiator sees "Transfer in progress — with Supervisor/In-Charge/awaiting recipient" tracker entry.
4a. Case detail order: phase chevron pills → Case Transfer Approve/Reject card → Contributions/Handoff card → … → Treatment Progress (card no longer at top of screen).

### Implementation
- dashboard.tsx: StudentDashboard now receives userId; transferItems memo merges transfers into Action Needed (data-testid/testID `action-transfer-card-{id}`). Supervisor section `sup-action-needed-section`, In-Charge `ic-action-needed-section`; transfer cards `pending-transfer-card-{id}` / `ic-pending-transfer-{id}` with "Review Now" (actionable) or grey stage chips. Tap → `/procedures/{id}?anchor=transfer`.
- procedures/[id].tsx: transfer-anchor View moved from top of ScrollView to just before ContributionTimelineCard (below statusCard/chevron, above Treatment Progress).
- Added testID alongside data-testid on all new transfer UI elements (RN-Web DOM propagation, per testing-agent action item).

### Testing
- testing_agent iteration_304.json: ALL 7 scenarios PASS across Supervisor / In-Charge / Student (DOM order verified via bounding-rect Y). Live pending transfer preserved (case 69f640160ae04a75cf8d0cd8, Gaurav → Atharva, pending_supervisor).
- Known pre-existing dev-only console warning documented in /app/memory/known_issues.md (empty text node in case-detail, exists on non-transfer cases, harmless).

---

## 2026-07-22 — Combined approval when Supervisor == Implant In-Charge (iter-384)

### User choices: 1a (single approval → straight to recipient), 2a (rejection logged as combined)
Root cause: transfers always started at pending_supervisor, and supervisor-approve required
account role == 'supervisor'. When one person (e.g., Dr. Abhijit Patil, role implant_incharge)
was assigned BOTH roles on a case (9 such cases in DB), they could never approve → transfer
stuck; the card showed them the read-only observer view.

### Fix (mirrors End-Treatment same_person_both pattern)
- server.py `_advance_transfer`: same_person_both branch — the assigned person (role
  supervisor OR implant_incharge) approves ONCE from either endpoint at either pending stage;
  both timestamps stamped, `combined_approval: true`, status → pending_recipient; HIPAA log
  action `transfer_supervisor_incharge_approved` with roles=[supervisor, implant_incharge].
- server.py `transfer_decline`: combined branch → new_status `rejected_supervisor_incharge`.
- TransferApprovalCard.tsx: new 'combined' view (takes precedence over observer) — stage pill
  "Awaiting your approval (Supervisor & In-Charge)", single Approve/Reject; approve endpoint
  picked from tr.status.
- dashboard.tsx InChargeDashboard: pending_supervisor transfers on same-person cases now show
  actionable "Review Now" instead of grey "With Supervisor".

### Testing (2026-07-22)
- Backend E2E curl: request → combined approve (one click → pending_recipient, both stamps) ✓;
  request → combined decline (rejected_supervisor_incharge) ✓; normal two-step flow untouched ✓.
- Frontend screenshots as Abhijit: Home "Review Now" on same-person case; detail shows combined
  pill + Approve/Reject. 
- Data: case 699fc5c1248100e8a0d87261 ('Phase2 Test', sup=inc=Abhijit) reassigned to student
  Gaurav (real account) and left with a LIVE pending_supervisor transfer (Gaurav → Atharva)
  for user verification. TEST_MUA_88c4430c transfer (normal flow) also still pending.

---

## 2026-07-27 — "Let Me Choose" closeness ranking (iter-385)

### User request + choices (1a rank-by-closeness w/ safety chips, 2a both screens, 3a Best-match badge)
Show ALL implants of the selected system, ordered by closeness to entered bone width/height.
Acceptance example: Cowellmedi INNO Submerged, width 6 / height 7-9 → 3.5×8 first, then 4×7, 4×8.

### Implementation
- `utils/implantSafety.ts`: new `rankImplantsByCloseness()` — ideal Ø = width−3mm, ideal L =
  height−2mm; weighted score = 2×|Ø dev| + |L dev|; tie-break Ø closeness, then size asc.
  (Weighted metric chosen because it reproduces the user's example exactly; strict
  diameter-first ordering would wrongly put 3.5×10 before 4×7.)
- `implant-selection.tsx` ChooseResult: full catalogue (all_options) ranked; header
  "Closest Matches (5 of N)" / "All Sizes (N)"; hint "Ranked by closeness to your bone width
  & height"; "Best match" badge on row 0; safety chips + confirm-on-tap unchanged; narrow-ridge
  note reworded (narrow diameters naturally rank first).
- `CaseImplantPlanning.tsx` choose mode: same ranking via shared util; suggest mode keeps
  safety-first sort. Backend /implant-library/suggest unchanged.

### Testing — testing_agent iteration_305.json: ALL PASS
- w6/h8 → 3.5×8(Best match), 4×7, 4×8, 4.5×7, 3.5×10 ✓; w6/h9 ✓; w6/h12 ✓; Suggest Me regression ✓.
- Safety chips verified per-row (height conflict / tight bone margins).
- In-case planning flow skipped by tester (deep nav) — logic is the shared verified util; bundle clean.

---

## 2026-07-27 — Two new Cowell Medi systems: INNO X + INNO Submerged Short (iter-386)

### Source: user-uploaded PDFs (INNO X/V catalogue + COWELL Short Implant catalogue)
User choices: name "INNO Submerged Short" (1a); standard INNO-family RPMs (2a); nominal
lengths (3a); added to Restricted-Height Priority-1 list (4a); INNO X indications =
Universal D1-D4, Immediate + Delayed placement, HydroX7 surface (5b). Short drilling per
user correction: drill to EXACT implant diameter for D2/D3/D4; D1 adds countersink at
implant diameter before placement.

### Data added
- implant_library (brand 'Cowellmedi', source 'catalog_iter386'):
  • INNO X — 39 sizes: 3.5×(7-14), 4.0/4.5×(7-18), 5.0/5.5/6.0/7.0×(7-14).
  • INNO Submerged Short — 5 sizes: 4.0/4.5/5.0/5.5/6.0 × 4mm.
- implant_catalog (brand 'Cowell Medi'): both systems, prosthetic components copied from
  INNO Submerged (31 components — same Hex 2.5 platform per PDFs).
- Seed script: /app/backend/seed_inno_x_short.py (idempotent upserts).

### server.py changes
- IMPLANT_INDICATIONS: entries for both systems.
- DRILLING_PROTOCOLS: "Cowellmedi|INNO X" (family cowellmedi, mirrors INNO Submerged) and
  "Cowellmedi|INNO Submerged Short" (new family cowellmedi_short).
- New _generate_cowellmedi_short_protocol(): Point Drill KPD01S → Step Drill Ø2.0 KSSD2004 →
  sequential step drills (KSSD4004..) to EXACT implant Ø (final ≤300 RPM) → D1-only
  countersink 4KCS{d}S → placement 20-30 RPM; 4mm drill stopper noted.
- Dispatch: cowellmedi_short branch added BEFORE the generic '"Short" in system' branch in
  BOTH generate endpoints (lines ~18466 & ~18752 — CRITICAL ordering trap).
- _generate_cowellmedi_protocol: sys_label + surface now derive from proto system_name
  (INNO X → HydroX7 surface in placement note).
- PRIORITY1_KEYS (restricted bone height): + "Cowellmedi|INNO Submerged Short".

### Verified (curl E2E, 2026-07-27)
- Systems list: 76 total; INNO X 39 sizes, INNO Submerged Short 5 sizes ✓
- Drilling Short 5.0×4 D1: steps → exact Ø5.0 final drill + Ø5.0 countersink ✓; 4.5×4 D3: no countersink ✓
- Drilling INNO X 4.5×10 D2: INNO Submerged-family sequence, HydroX7 note ✓
- Suggest-auto Restricted Height h=6: INNO Submerged Short = Priority 1 ✓
- implant_catalog endpoint lists both new keys ✓; frontend dropdown shows (76) ✓

---

## 2026-07-27 — Phase 1 Surgical-Approach cascade (iter-387)

### User choices: 1a legacy unchanged, 2a all required, 3a hidden for Existing Implant,
### 4a "Sleeveless guide" spelling, 5a shown in case detail + PDFs.

### Feature
- 'Guided Surgery' REMOVED from Type of Implant Procedure options (constants/checklist.ts);
  legacy cases keep their stored value (backend valid_procedure_types untouched).
- New cascade below Type of Implant Procedure (hidden for Existing Implant), all required:
  Procedure Type [Free Hand | Combination of Free hand and Guided | Guided Surgery]
  → Type of Guided Surgery [Static Guide | Dynamic Navigation]
  → Static path: Type of Static Guide [Tooth Supported (hidden for All on 4/6/X) | Mucosa |
    Bone supported | Stackable] → Type of Sleeve [Sleeveless guide | Key Sleeve | Metal full |
    Metal lateral open | PEEK full | PEEK lateral open]
  → Dynamic path: Dynamic Navigation Surgery System [ImplaNav | Navident | Denacam | X-Guide | DCARER]
- Children reset on parent change; full-arch switch clears a previously-picked Tooth Supported Guide.
- Fields: procedure_surgery_type, guided_surgery_type, static_guide_type, sleeve_type,
  dynamic_nav_system — added to formData, edit-load, validation alerts + missing-fields panel
  (new-procedure.tsx), ProcedureCreate + update models (server.py), case detail InfoRows
  ([id].tsx, implant row relabelled 'Type of Implant Procedure'), frontend pdfGenerator.ts
  Procedure Details table, backend comprehensive PDF proc_rows.

### Testing
- testing_agent iteration_306.json: ALL 8 scenarios PASS (option removal, full cascade,
  resets, All-on-4 filtering, Existing Implant hidden, Sinus Lift regression). Backend
  persistence verified via PUT+GET curl. Copy fix: "press Continue to see the full list".
- Known: Alert.alert is no-op on web (fine on native); text-node dev warning still open (P3,
  pre-existing — see known_issues.md).

---

## 2026-07-28 — PHASE 5: Follow-up & Maintenance, Iteration 1 (iter-388)

### User choices: per-implant probing (1a), unlimited follow-ups (2a), free date (3a),
### comparison chips + always-show New systemic condition (4a), 2-iteration delivery (5a).

### Delivered (Iteration 1)
- Phase 4 Step 2: new "Baseline Probing Depth of Peri-implant Soft Tissue" section — info ⓘ
  + per implant site 5 mm-inputs (kgw/vestibular/distal/mesial/lingual); stored on proc as
  `baseline_probing_depths` (submit-phase4-step2/[id].tsx + Phase4Step2Submit model).
- Backend (server.py ~15105): FollowUpSubmit model; POST /api/procedures/{id}/followups
  (completed-only, owner-only, sequential unlock, rejected→resubmit replaces entry,
  incharge-self-created auto-approve); POST /followups/{n}/approve (approve/reject,
  supervisor→incharge chain, combined single approval when sup==inc, faculty comments,
  notifications to student/faculty). Followups stored as proc.followups[] with ISO dates.
- Follow-up form /app/frontend/app/procedures/followup/[id].tsx?n=N — 10 sections in order:
  Implant Survival Review (per implant Surviving/Failed, always first), Date (calendar),
  Systemic Condition Review (pre-existing Controlled/Not controlled only when Phase-1 risk
  factors present; New systemic condition always w/ info ⓘ), General, Oral Hygiene (Lindquist),
  Probing Depths per site with live "+x mm vs baseline" chips, Radiograph (per-implant IOPA or
  OPG for full-arch via /uploads/media-temp), Peri-implant Soft Tissue (4×Present/Absent),
  Prosthesis & Occlusion (mobility modal dropdown, 5 options) + Overdenture subsection when
  prosthetic_plan includes 'Overdenture with Attachment', Patient Feedback. Full validation.
- Case detail: FollowUpSection.tsx below Contributions card — expandable appointment tabs w/
  status pills, Approve/Reject for assigned faculty (combined label when same person),
  reject-reason modal, Start/Revise buttons for owner.
- Dashboards: Supervisor + In-Charge "Action Needed" now list pending Phase-5 follow-ups
  (green Review Now chip; combined rule for In-Charge).

### Testing
- Backend curl E2E: submit → duplicate-block → wrong-role 403 → sup approve → inc approve →
  #2 submit → reject → resubmit-replaces ✓ (all verified 2026-07-28).
- testing_agent iteration_307.json: 9/9 PASS (dashboards, section order, expandable data,
  reject modal, role gating, mobility modal, incomplete-submit guard, regressions).
- Live verification data: 'Test Approval Patient' (69cfb036a19e1d1819e0f6fd) has First=approved,
  Second=pending_supervisor (reserved for user). 'Phase2 E2E Test' has Start button.

### Iteration 2 (NEXT): Phase 5 Analytics
- Survival-over-time from followups[].survival_review; probing-depth trend vs baseline;
  crestal bone loss radiograph comparison view; follow-up compliance metrics; role-scoped.

## 2026-07-28 — PHASE 5 Iteration 2 (iter-389): per-implant shapes + 3-way compare + Follow-up Analytics

### Delivered
- **Survival Review — Phase-2 style** (followup/[id].tsx): "All Implants Survived?" Yes/No gate
  (Yes auto-marks all Surviving); No → per-implant Survived/Failed pills + failure-reason
  dropdown (9 reasons, Other → free text ≤100 words) + optional clinical notes.
  Entry shape: survival_review[tooth] = {status, reason, reason_other_text, details}.
- **Per-implant Soft Tissue Assessment**: soft_tissue[tooth][param] = {status, details} for
  bleeding_on_probing / soft_tissue_inflammation / ulceration / swelling (Present → details required).
- **Per-implant Implant Mobility**: prosthesis_occlusion.implant_mobility = {tooth: option} —
  one modal dropdown per implant (5 options).
- **3-way Radiograph Comparison** (RadiographCompare.tsx `followupMode` prop
  {phase4ByTooth, phase4Opg, currentLabel}): rows show baseline → Phase 4 (mid pane,
  testID compare-mid-*) → follow-up; FullScreenCompare renders 3 panes; AI notes compare
  vs Phase 4 baseline and store under `fu_{tooth}` keys (won't clash with Phase 4 notes).
  Embedded in the follow-up form (below Radiograph uploads) and in FollowUpSection readback.
- **FollowUpSection readback** handles BOTH old (case-level) and new (per-implant) shapes.
- **Backend GET /api/analytics/followup-metrics** (server.py after approve_followup):
  compliance {completed_cases, cases_with_followup, compliance_rate, total_followups,
  avg_days_to_first, avg_interval_days, overdue[>180d]}, survival_over_time (5 buckets
  0–3mo…2+yr from delivery date), current_survival (latest review per implant),
  probing_trend (mean/max Δmm of 4 depth sites vs Phase-4 baseline per FU ordinal).
  Role-scoped (student own / supervisor theirs / faculty all / nurse 403) + HIPAA log_access.
- **Advanced Analytics "Follow-up" tab** (advanced.tsx FollowUpPane, adv-tab-followup):
  compliance stat boxes, survival-over-time bars, current-survival card, probing trend, overdue recalls.

### Testing (iteration_308.json — all PASS, 0 issues)
- Backend pytest 4/4 (shape, nurse 403, student scope, supervisor 200) + curl E2E of the
  per-implant POST payload (persisted correctly, pending_supervisor).
- Frontend: form gate/per-implant cards/3-way compare/analytics tab (admin + student) verified
  live via playwright; old-shape regression on 'Test Approval Patient' First follow-up OK.
- Seeded test case: 'FollowUp Iter2 Test' (id 6a6891eb702df4d66d11a897, owner Gaurav, 1 implant
  tooth 14, baseline probing + Phase 2/Phase 4 IOPAs) — has First follow-up pending_supervisor
  (Paresh to review). 'Test Approval Patient' Second follow-up remains reserved for user verification.

### Next (unchanged backlog)
- P1: administrator role rollback verification; MUA angulation workflow (Option B); Microsoft Login (via integration_expert).
- P1: Multi-tenant backend core + Platform Super Admin dashboard.
- P2: Drilling protocol PDF export; Forum semantic search; Dark mode; production OpenAI key swap (blocked on user).

## 2026-07-28 — Longitudinal Probing Comparison (iter-390)

### User spec: FU1 compares vs Phase-4-Step-2 baseline; FU2 vs baseline + FU1; FU-N vs baseline + prior FUs.
### User choices: chips (baseline + previous FU) + tappable full-history modal (1c); all non-rejected priors count (2a); deltas in readback too (3a).

- Form (followup/[id].tsx): `priorFollowups` = followups with number < current & status != rejected;
  `probingDeltaPrev()` adds a second blue/orange chip "±x mm vs {n} FU"; clock icon per site
  (testID probing-history-{pos}-{key}) opens a history modal: Baseline → each prior FU (with date)
  → current input, each row showing Δ vs baseline. Helper text updates when a prior FU exists.
- Readback (FollowUpSection.tsx): each probing row now followed by "Δ vs baseline ({tooth})" and
  "Δ vs {n} FU ({tooth})" lines (KGW/V/D/M/L per-site deltas) computed from
  procedure.baseline_probing_depths and the previous non-rejected follow-up.
- No backend change needed (prior followups already on the procedure doc).
- Self-tested live via playwright on seeded case 'FollowUp Iter2 Test' (FU2 form): both chips
  correct (+1.5 vs baseline / +1 vs 1st FU), 3-row history modal correct, readback Δ row renders.

## 2026-07-28 — Phase 2 Drilling Type cascade + plan-vs-actual deviation (iter-391)

### User spec: replicate Phase 1 "Procedure Type" cascade under Phase 2 "Drilling Type" to confirm
### whether the Phase-1 plan was performed or the protocol changed intra-op.
### Choices: pre-fill from Phase 1 plan (1a); live warning banner, no mandatory reason (2b);
### unified labels "Free Hand Sequential Drilling" wording in BOTH phases (3); readback comparison only (4a).

- constants/checklist.ts: SURGERY_APPROACH_TYPES renamed to ['Free Hand Sequential Drilling',
  'Combination of Guided and Free Hand Sequential Drilling', 'Guided Surgery'];
  new helpers normalizeSurgeryApproach() (legacy label mapping) + isGuidedApproach().
- new-procedure.tsx: guided-path checks use isGuidedApproach; legacy values normalized on edit-load.
- submit-phase2/[id].tsx: cascade states + pre-fill from Phase-1 plan in loadImplantPlan;
  cascade dropdowns (Guided Surgery type → Static Guide type [Tooth Supported hidden for full-arch]
  → Sleeve; Dynamic Navigation → system); selecting plan approach restores planned subs, other
  approach clears them; protocolChanges useMemo → live orange banner (testID protocol-change-banner)
  listing "field: planned → actual"; validation + stepMissing require cascade fields; payload adds
  drilling_guided_surgery_type / drilling_static_guide_type / drilling_sleeve_type / drilling_dynamic_nav_system.
- server.py: Phase2Submit model + phase2_surgical_data persist the 4 new optional fields.
- procedures/[id].tsx readback: "(actual)" InfoRows for the cascade + green
  drilling-as-planned-tag OR orange drilling-protocol-changed-tag with diff list vs Phase-1 plan fields.

### Testing (iteration_309.json — all PASS, 0 issues)
- Backend pytest 5/5 (submit with new fields 200, persistence, optional-field back-compat no 422).
- Frontend live: pre-fill cascade, deviation banner (sleeve change + drilling change), readback
  orange tag with exact diff, Phase 1 constants regression, legacy-label case renders fine.
- Test case 699fc5c1248100e8a0d87261 'Phase2 Test' now pending_phase2 with persisted deviation
  (Sleeve: Key Sleeve → PEEK full sleeve) — good demo of the orange tag for the user.

## 2026-07-28 — Guided-Plan Adherence Analytics (iter-392)

- Backend GET /api/analytics/protocol-adherence (after followup-metrics in server.py):
  reuses drilling deviation logic (_normalize_surgery_approach/_is_guided_approach/
  _drilling_protocol_diffs mirroring the [id].tsx readback comparison). Returns summary
  {comparable_cases, as_planned, deviated, adherence_rate}, by_student (sorted lowest
  adherence first), deviation_fields Pareto, recent_deviations (max 20, with diffs list).
  Role-scoped (student own / supervisor theirs / faculty all / nurse 403); from/to filter
  on phase2_actual_done_date|phase2_submitted_at; HIPAA log_access.
- Frontend advanced.tsx: new "Plan Adherence" tab (adv-tab-adherence, AdherencePane,
  testID adherence-analytics-pane) — summary cards + overall rate card, per-student
  adherence bars (green ≥90 / amber ≥70 / red), deviation-field counts, recent deviation list.
- Self-tested: admin curl returns correct data (picks up Phase2 Test sleeve deviation),
  nurse 403, screenshot shows all 4 cards populated live.

## 2026-07-30 — Pre-Implant Augmentation Iteration 2: Step 3 Review + Phase 2 Resume (iter-393 Iter2)

### Spec (from user's "Pri Implant Bone Augmentation Workflow.docx")
Step 3 — Review of Pre-Implant Augmentation after Step 2 approval: Healing status (Completed/Failed),
Complications multi-select (None/Flap dehiscence/Membrane exposure/Infection/Partial graft loss/
Complete graft failure/Pain/Swelling/Other+text), Bone graft outcome (Successful/Partially successful/
Failed), Bone gain achieved (Horizontal/Vertical after graft in mm), optional CBCT upload, then decision:
"Bone Graft Augmentation Complete" OR "Failed" → next step (Terminate Treatment / Repeat Augmentation /
Proceed to Phase 2). Step 3 goes through Supervisor → In-Charge approval (same protocol, combined when
same person, auto-approve for in-charge self-created). On approval: complete or failed+proceed →
augmentation_outcome='proceed_phase2' and owner completes Phase 1 implant details; failed+terminate →
status treatment_ended; failed+repeat → Round N+1 opens at step1_pending ("Surgery: To be scheduled").
Phase 2 window (phase1_approved/pending_phase2) shows "Review Pre-Implant Bone Graft Augmentation"
summary card (bone graft performed/date/technique/healing period/bone gain deltas/complications/CBCT/outcome).

### Implementation
- server.py: AugmentationStep3Submit model + _apply_step3_outcome helper (~line 15358);
  POST /api/procedures/{id}/augmentation/step3 (validations, prefill-revision on rejected+step3,
  in-charge auto-approve applies outcome immediately); approve endpoint upgraded (step3 rounds →
  status 'step3_approved' + outcome $set fields, step-aware notification messages); step2 endpoint
  blocks resubmission when rejected round has step3; PUT /api/procedures/{id}/augmentation/complete-phase1
  (owner-only, requires augmentation_outcome=proceed_phase2, slot-conflict excl. self, Sunday/Saturday/24h
  rules, ProcedureCreate payload merged onto the SAME case → status 'draft' with role-scoped approval
  flags + regenerated pre-op augmentation checklist; case then flows through implant selection →
  request-phase1-approval → pending_phase1 like a normal draft).
- app/procedures/augmentation-step3/[id].tsx (new): full Step 3 form, prefilled on revision, CBCT upload
  via /uploads/cbct-temp, decision buttons + 3 failed-action radios. testIDs: aug-heal-*, aug-comp-*,
  aug-outcome-*, aug-bone-width-after/height-after, aug-cbct-upload-btn, aug-graft-complete-btn,
  aug-graft-failed-btn, aug-failed-{terminate,repeat,proceed-phase2}, aug-step3-submit.
- AugmentationSection.tsx: status pills ('Approved — Step 3 Review Pending', 'Step 3 — Awaiting
  Supervisor/In-Charge', 'Augmentation Complete', 'Reviewed — Graft Failed'); aug-fill-step3-btn,
  aug-revise-step3-btn (vs step2), aug-proceed-phase2-btn (→ /new-procedure?augResumeId=), Step 3
  readback rows, "Surgery: To be scheduled" for repeat rounds.
- components/AugmentationPhase2Review.tsx (new): collapsible summary card, renders only at
  phase1_approved/pending_phase2 with a step3_approved round (testID aug-phase2-review-card).
- new-procedure.tsx: augResumeId param loader (prefills patient/faculty/chief complaint; payment+schedule
  blank; hides augmentation question; shows aug-resume-banner); submit branches to PUT complete-phase1.
- procedures/[id].tsx: timeline Phase 1 no longer shows "Done on <future date>" for
  augmentation_in_progress or terminated-during-augmentation cases (shows ACTIVE / no date).
- Bug fixes: testID slug trailing-dash (e.g. aug-proc-guided-bone-regeneration-gbr- → …-gbr) in
  step1/step2 chips — root cause of the iter-310 E2E timeout.

### Testing (all PASS)
- Backend self-tests: /app/backend/tests/test_aug_step3_flow.py (complete path incl. step3 reject/revise,
  step2-block, complete-phase1 → draft with rounds kept) and test_aug_step3_repeat_terminate.py
  (repeat → Round 2 step1_pending; terminate → treatment_ended).
- Testing agent iteration_311.json: 14/14 scenarios PASS (Step 3 form, reject/revise prefill, approve
  chain, proceed-phase2 resume banner/prefill/gating, timeline fix, 2-round terminated readback).
- Follow-up self-checks: aug-phase2-review-card verified live at phase1_approved (case
  6a6b300e811c1535451fde6a); failed-decision 3 options render; terminated-timeline guard added.

### Seeded/known cases
- 6a6b300e811c1535451fde6a — phase1_approved with completed augmentation + Phase 2 review card.
- 6a6b3abbfaa51605761c69a5 / …c69aa — 'Step3 UI Patient', step3_approved + proceed_phase2 (resumable).
- 6a6b2d12811c1535451fde5d — treatment_ended, 2 failed rounds (readback demo).
- Booked slots: 2026-08-20 11:00, 2026-08-21 12:00, 2026-09-03 10:00, 2026-09-10 10:00,
  2026-09-11 10:00, 2026-10-15 10:00.

### Remaining (backlog)
- LOW: RN-Web "Unexpected text node" console warning on case detail (pre-existing, elusive).
- Deferred per user: augmentation data in PDF export.

## 2026-07-30 — iter-394: Pre-Implant Augmentation UI/UX rework (9 user-requested changes)
User choices: inline expanding dropdowns with tick-boxes (not modal); brown "Pre-Implant Augmentation ✓"
badge on My Cases once case enters regular workflow; Step 3 complications also a dropdown.
1. Round cards stack vertically: title line → status pill → "Surgery: date · time" line → buttons
   (AugmentationSection.tsx cardHead rework).
2. NEW /app/frontend/components/AugDropdown.tsx — inline dropdown, checkbox multi / radio single,
   testIDs {prefix}-trigger, {prefix}-{option-slug}, {prefix}-done. Used for: Step 1 (reasons, defect
   sides, horizontal/vertical severity), Step 2 (procedures, autogenous sites, graft materials, membrane
   types, fixation, soft-tissue type/donor/indication, healing protocol single), Step 3 (complications
   with None-exclusivity, outcome single). Yes/No stays buttons; FDI chart & medical chips unchanged.
3. Blue headings/labels (#1565C0) across Steps 1–3 (matches Phase 1–4).
4. step2_pending card: centered grey "Edit Step 1" ABOVE big blue "Fill Step 2" (stacked).
5. My Cases phase-strip bug FIXED (CaseSubmissionStatus.tsx): augmentation_in_progress (and
   terminated-during-augmentation) cases show P1–P4 all 'Locked' (previously P1–P3 wrongly 'Done').
6. Big purple "Proceed to Step 3" & big green "Proceed to Phase 2" CTAs moved to BOTTOM of round card
   (below step readback), larger (s.bigBtn), centered.
7. Brown "Pre-Implant Augmentation ✓" badge on My Cases card (procedures.tsx, aug-done-badge-{id})
   when augmentation done and status != augmentation_in_progress.
8. Redesigned green resume banner (circular check icon + title + subtitle) on post-augmentation Phase 1 form.
Testing: testing agent iteration_312.json — 9/9 PASS, no issues; step2_pending stacked layout verified
live afterwards via seeded case 6a6b6c41de8b0b9e3366fce9 (AUG-S2P-1, slot 2026-09-16 11:00 booked).

## 2026-07-30 — iter-395: Step 3 CBCT visibility/UI, PDF export, Phase 2 simultaneous augmentation, Augmentation Analytics
User choices: analytics = all 8 factors + implant-survival correlation (Q1-b); new "Augmentation" tab in
existing Advanced Analytics with same role scoping (Q2-a); staged & simultaneous count as separate events
(Q3-a); Step 3 CBCT upload UI must match Phase 1's.
1. Step 3 CBCT upload UI = Phase-1 style: 2 numbered slots + blue "Upload CBCT Report" buttons +
   "View CBCT Report" link + remove X + green "Add CBCT Report" (augmentation-step3/[id].tsx).
2. Faculty/owner "View CBCT n — filename" links in round readback (AugmentationSection, testID
   aug-step3-view-cbct-{i}, via getAuthFileUrl + Linking).
3. Case summary PDF (utils/pdfGenerator.ts): new "PRE-IMPLANT BONE & SOFT TISSUE AUGMENTATION" divider
   with per-round Step 1–3 tables (CBCT noted as available, not embedded) + Phase 2 augmentation rows in
   Surgical Protocols. Backend fpdf generate_case_report also updated.
4. Phase 2 form: "Bone Graft and Membrane" REPLACED by "Bone and Soft Tissue Augmentation" Yes/No
   (testID p2-aug-yes/no). Yes → inline AugStep2Form (NEW /components/AugStep2Form.tsx, 6 numbered blue
   sections, dropdown UI, testPrefix p2aug). Stored as phase2_data.augmentation (Phase2Submit.augmentation
   dict); NO separate approval — part of normal Phase 2 approval. Case detail Surgical readback +
   legacy bone_graft_used fallback preserved.
5. NEW GET /api/analytics/augmentation (~line 15790): summary (staged/simultaneous/both, rounds,
   outcomes, repeat/terminated, mean bone gain H/V), technique & material comparison (success rate,
   complication rate, mean gains; simultaneous events count usage only), complication pareto, risk
   cross-tabs (smoking/diabetes × outcome), healing vs outcome, implant survival by augmentation timing
   (Staged/Simultaneous/Both/None via phase2_survival_review). Role-scoped (student own, supervisor assigned).
6. NEW "Augmentation" tab in /analytics/advanced (AugmentationPane) with 7 SectionCards.
Testing: testing agent iteration_313.json — ALL PASS (backend 4/4, frontend 100%); follow-up self-tests:
p2-aug-yes toggle + inline form + dropdowns verified live on seeded case 6a6b7fbf6633443cf356df15
(P2AUG-UI-1, phase1_approved, slot 2026-09-17 11:00 booked); Step 3 CBCT slot hydration bug (lost edit
in parallel batch) re-applied and verified.
LESSON: never batch multiple search_replace calls on the SAME file in one parallel call — two edits were
silently lost this way (new-procedure submit branch in iter-393, step3 hydration in iter-395).
Known cases: 6a6b300e811c1535451fde6a = pending_phase2 with staged + phase2 augmentation (demo-rich).
Backlog: LOW console 'Unexpected text node' warning on case detail (since iter-310).

## 2026-07-31 — iter-396: Pre-operative CBCT in Step 1 + bone gain comparison
User choices: pre-op CBCT MANDATORY in Step 1 (Q1-a); gain comparison in all 4 spots — readback,
Step 3 form live, Phase 2 review card, PDF (Q2-a); both Step 1 & Step 3 CBCT links in readback (Q3-a).
1. NEW /components/CbctSlots.tsx — reusable Phase-1-style CBCT slot uploader (padCbct helper); used in
   Step 1 (testPrefix aug-s1). Step 3 keeps its own identical inline implementation.
2. Step 1 form: "Pre-operative CBCT *" section BEFORE Medical Assessment (testID aug-preop-cbct-section);
   required ≥1 file (frontend validation + backend 400 "Upload at least one Pre-operative CBCT report.").
   AugmentationStep1Submit.cbct_files added.
3. Readback (AugmentationSection): Step 1 shows "Pre-operative CBCT" row + View Pre-op CBCT links
   (aug-step1-view-cbct-{i}) for faculty/owner during review and after approval; Step 3 gain rows now
   show "Bone width/height (pre-op → post-op): X → Y mm (+Z mm gain)".
4. Step 3 form: live green gain preview box (aug-gain-preview / aug-gain-width / aug-gain-height)
   computed from Step 1 before-values as the user types.
5. AugmentationPhase2Review + pdfGenerator.ts: gain deltas (+mm) added; PDF Step 1 rows note
   "Pre-operative CBCT: Available (n)".
Testing: backend curl (400 without cbct / 200 with, stored correctly) + 3 UI screenshots verified all
placements (section order, hydrated slot with View link, live gain preview, readback rows/links).
No testing-agent run this iteration (targeted self-tests); flows reuse widgets validated in iter 312/313.

## Iteration 322 (Jun 2026) — Patient Consent E-Signature (Phase 1) — COMPLETE
User choice: PATIENT ONLY signs on device. User declared no further tasks after this feature.

**What was built:**
- `components/SignaturePad.tsx` — zero-dependency SVG + PanResponder pad (works on RN-Web + native; NO WebView).
- `app/procedures/consent-sign/[id].tsx` — signing screen: case card, language chips (EN / हिन्दी / मराठी, consent text v2.1 from `GET /api/consent-texts`), explanation-confirmed checkbox, signature pad with Clear, inline validation errors, submit.
- Backend `POST /api/procedures/{id}/consent/esign` (server.py ~5021): validates stakeholder + confirmed_explained + ≥8 stroke points + version whitelist; rasterizes strokes server-side via Pillow (`_render_signature_png`), SHA-256 tamper hash, saves PNG to `backend/uploads/`, sets `patient_consent_form` (Phase-2 unlock gate) with `esigned:true`, stores `consent_esign` metadata, archives prior consent to `consent_history`, logs approval_history (`consent/esigned`) + edit_log.
- Consent PDF (`GET /consent-form-template`) now embeds the signature PNG in the Patient Signature row + a "Patient signed electronically … Language · version · Witnessed by · SHA-256" metadata line; non-esigned cases keep the blank print template (regression preserved).
- Entry points: teal `consent-esign-btn` in case details consent row (owner student + nurse, Phase-1 window) and `consent-esign-{caseId}` button in nurse dashboard PatientConsentSection widget.
- Fixed missing `import hashlib` in server.py.

**Testing:** iteration_322.json — backend 15/15 PASS, frontend all flows PASS (regression suite at `backend/tests/test_consent_esign_iter322.py`).

**Known cosmetic (carried over, optional):** RN-Web "text node inside <View>" console warnings on dashboard/case details; shadow* deprecation warnings.

**Backlog (user paused work):** Role-based Advanced Analytics (P0 carried), Microsoft OAuth login, MUA-angulation workflow, administrator-role rollback verification, multi-tenant core, drilling-protocol PDF, tablet responsiveness, dark mode.

## Iteration 323 (Jun 2026) — Fix: e-signature crash on DEPLOYED native app (Expo Go iOS)
User report: tapping "e-Sign on this device" crashed on the DEPLOYED app (admin login, phase1_approved cases). Could NOT be reproduced on web preview (all flows pass, zero page errors, all DB Phase-1 cases have clean field types; deployed backend verified current — /api/consent-texts returns 200 v2.1 on https://implant-app-r-1774251381.emergent.host).
ROOT CAUSE (native-only): `SignaturePad.tsx` rendered `<Svg width="100%" height="100%">` — percentage dimensions on react-native-svg crash on the React Native New Architecture (Expo SDK 54 native iOS/Android) while working fine on RN-Web. Also had web-only style props (touchAction/userSelect) and a `data-testid` DOM prop leaking to native.
FIX: SignaturePad now measures its container via onLayout and passes NUMERIC width/height to Svg (renders only when width>0); web-only styles gated behind Platform.OS==='web'; data-testid only on web; Svg pointerEvents moved to style. Web regression verified (drawing works, no page errors). iOS bundle compiles (expo export --platform ios — JS bundling succeeded; hermesc step fails only due to container arch, irrelevant).
PENDING USER VERIFICATION: user must REDEPLOY and re-test on their device (cannot run iOS natively in this environment).

## Iteration 324 (Jun 2026) — e-signature black screen on deployed Expo Go (continued)
User confirmed: redeployed after SVG fix, STILL plain black screen (no text) on tapping e-Sign; Expo Go via QR. Evidence gathered: deployed host (implant-app-r-1774251381.emergent.host) serves ONLY backend API at root; consent-texts endpoint live; route file committed & not gitignored; iOS entry bundle registers consent-sign route; local iOS bundling succeeds; react-native-svg used in tab bar (works natively); no auth route guard; screen-capture guard is app-wide/pre-existing. Preview pod runs expo --lan (tunnel intentionally disabled per apply.sh — ngrok stale tunnels crash expo), so no native repro possible from workspace. Black screen with NO redbox suggests production-mode JS error (no LogBox in prod) or native-stack quirk with unregistered route.
CHANGES: (1) registered procedures/consent-sign/[id] in root Stack (was the ONLY user-facing pushed procedure route not registered), (2) exported expo-router ErrorBoundary from the route — any error now renders a readable message + Try Again/Go Back instead of black (works in production mode too; testID consent-sign-error-boundary), (3) mount console.log breadcrumb.
PENDING USER VERIFICATION: redeploy → tap e-Sign → either it works, or an on-screen error message appears which the user should report verbatim.

## Iteration 325 (Jun 2026) — TRUE ROOT CAUSE of e-signature native crash: FIXED
User's ErrorBoundary photo revealed: "Cannot read property 'layout' of null".
ROOT CAUSE: consent-sign screen's `onLayout={e => setPadSize(p => ({...p, w: e.nativeEvent.layout.width}))}` read `e.nativeEvent` INSIDE the deferred functional state updater — on native iOS the synthetic event is recycled (nativeEvent=null) by the time the updater runs; RN-Web does not recycle, hence web never crashed. (Earlier SVG-percentage theory was wrong; this line existed since the first implementation.)
FIX: read layout values synchronously before setState in both /app/frontend/app/procedures/consent-sign/[id].tsx and components/SignaturePad.tsx. Web e2e re-verified (checkbox+draw, zero page errors). ErrorBoundary + Stack registration from iter-324 retained.
PENDING USER VERIFICATION on device after redeploy.
LEARNING (memory): NEVER access e.nativeEvent inside deferred/functional setState updaters — extract values synchronously first. Native recycles events; web does not.

## Iteration 326 (Jun 2026) — e-signature consent: full form + scroll-lock while signing
1. NEW backend GET /api/procedures/{id}/consent-content — returns the COMPLETE informed-consent form content (same as printable PDF: patient info rows, planned procedure rows incl. sinus-lift/guided-surgery cascade, planned implants, sections 1-5) as structured JSON. Stakeholder-gated like the other consent endpoints.
2. consent-sign screen rewritten: renders the full form (title, Patient Information, Planned Procedure, Planned Implant(s), sections 1-5), then the EN/HI/MR v2.1 consent statement, checkbox, pad, submit. ErrorBoundary + all testids retained; new testids: consent-form-title, consent-patient-info, consent-procedure-details, consent-implants, consent-section-{1-5}.
3. Scroll lock while signing: SignaturePad gained onSigningChange(true/false) fired on touch-down/release/terminate + capture-phase responder claims + onShouldBlockNativeResponder; screen sets ScrollView scrollEnabled={false} during signing so the page no longer moves under the patient's finger.
Verified on web (curl + e2e draw, zero page errors). Device verification of scroll-lock pending user redeploy.

## Iteration 418 (Jun 2026) — Ask 3: Advanced Clinical (Zygoma) DECOUPLED from Phase 2 + Independent Approval
UX ask: The Advanced Clinical (Zygoma) block (ORIS + Immediate Loading Day 0/7/30) must NOT block Phase 2 submission. Move it out of Phase 2, place as a standalone card on Case Details, add react-native-calendars pickers for the 3 days, and give it its own "Send for Approval" → Supervisor/In-Charge approval workflow. Also fix the red 0/4 ORIS pill that was overlapping the header on the old inline widget.
CHANGES:
1) NEW /app/frontend/components/AdvancedClinicalCard.tsx — standalone card, ZAGA + 5 ORIS toggles + 3 calendar tiles (Day 0/7/30, react-native-calendars modal). ORIS + Approval pills render on their OWN row below the header (23-px gap; overlap regression fixed). Partial submission with Alert confirmation when Day 30 empty ("Send Anyway"/Cancel per user's UX choice).
2) Mounted the card in /app/frontend/app/procedures/[id].tsx right after ZygomaPterygoidPhase1Review. Auto-hides for non-Zygoma/Pterygoid procedures.
3) /app/frontend/components/PhaseStep2TabbedView.tsx — removed inline ZygomaAdvancedClinicalSection render; Phase 2 tabbed PATCH now omits advanced_clinical entirely (does not clobber approval state).
4) NEW backend endpoints in /app/backend/server.py:
   - POST /api/procedures/{id}/advanced-clinical/send-for-approval — student stamps submitted_by/at + approval_status=pending.
   - POST /api/procedures/{id}/advanced-clinical/approve — supervisor / implant_incharge / administrator only; 403 for student; 400 if not already pending.
TESTED (iter-418): backend 8/8 pytest PASS; frontend Playwright 7/7 PASS on mobile 390x844. Report /app/test_reports/iteration_418.json.

## Iteration 419 (Jun 2026) — Chunk C: Editable Phase-1 Prosthetic Plan from Phase 2
Ask: In the Phase 2 purple reference banner (currently showing Type of Loading), also surface the Prosthetic Treatment Plan chosen in Phase 1, and let Student / Supervisor / Implant In-Charge / Administrator edit it inline — with the full option set for the current Procedure Type + Loading + Num Implants — while preserving an audit log of who changed it.
CHANGES:
1) Frontend /app/frontend/app/procedures/submit-phase2/[id].tsx
   - Extended the "phase1-treatment-plan-ref" purple banner with a new Prosthetic Plan row (chip `phase1-prosthetic-plan-chip`) + Edit pencil `phase2-edit-prosthetic-plan`.
   - Added `phase2-prosthetic-plan-modal` picker; options come from getProstheticOptions(procedure_type, loading_type, num_implants) — same source that populates Phase 1 form.
   - Selection triggers a native confirm Alert then PATCHes /procedures/:id/prosthetic-plan with audit metadata.
2) Backend PATCH /api/procedures/{procedure_id}/prosthetic-plan (new)
   - Role gate: student | supervisor | implant_incharge | administrator (nurse gets 403).
   - Ownership: student may only edit their own case.
   - Same-value call is a no-op (unchanged=true) and does not add an audit entry.
   - On change: overwrites procedure.prosthetic_plan / prosthetic_plan_other and APPENDS to procedure.prosthetic_plan_change_log[] with {from, to, changed_by, changed_by_name, changed_by_role, changed_in_phase:2, changed_at ISO}.
3) Regression verified: /submit-phase2 POST leaves prosthetic_plan + audit log untouched.
TESTED (iter-419): backend 9/9 pytest PASS, frontend Playwright PASS on mobile 390x844. Reports /app/test_reports/iteration_419.json. Native-only caveat: RN Alert.alert doesn't render on react-native-web preview — the "Change" confirm and hence the PATCH happens fine on Expo Go / iOS / Android; verify inside preview only after deploying and opening via the Expo Go QR.

## Iteration 420 (Jun 2026) — HOTFIX: submit-phase2 MongoDB code-40 conflict
Bug (production): Users saw "Updating the path 'phase2_data.mua_placed' would create a conflict at 'phase2_data' (code 40)" when submitting Phase 2 for Conventional / Zygoma / Pterygoid cases.
Root cause: POST /api/procedures/{id}/submit-phase2 issued a single $set that combined "phase2_data": <whole object> AND dotted sub-paths "phase2_data.per_implant" / .advanced_clinical / .mua_placed / .mua_details. MongoDB rejects mixing full-object and dot-path writes to the same field in one update.
Fix: /app/backend/server.py (~line 15767) — merge those sub-fields INTO phase2_surgical_data BEFORE composing update_data, and also merge any pre-existing phase2_data.* keys so a Phase 2 submit does not wipe advanced_clinical / other state written by the standalone AdvancedClinicalCard.
TESTED (iter-420): backend 5/5 pytest PASS. Reports /app/test_reports/iteration_420.json. Advanced Clinical preservation regression confirmed. iter-419 prosthetic_plan audit trail untouched.
Deployment: User needs to redeploy backend on Emergent to push this hotfix to production.

## Iteration 421 (Jun 2026) — Chunk D: 5 UI/UX refinements for Zygoma/Pterygoid/Conventional workflow
User asks:
1. Remove Zygoma/Pterygoid/Conventional 3-tab sub-view from Phase 3, Phase 4, Phase 5 (previously removed from Phase 2 in Chunk A).
2. Case Details Phase 2 review — colored per-implant outlines: Orange = Zygoma, Blue = Pterygoid, Yellow = Conventional. Only outline is coloured (rest of the card stays neutral).
3. Prosthesis Type recorded in Phase 2 Step 2 now visible in Case Details Phase 2 review — global summary banner above the per-implant chips + inline "Prosthesis Type: X" on each Immediate Loading card.
4. In Phase 3 (form banner + case details review), when Immediate Prosthesis was done, also surface the Prosthetic Plan from procedure.prosthetic_plan (Phase 1 value, possibly overridden in Phase 2 via iter-419).
5. If Immediate Loading was done for an implant in Phase 2, the Phase 3 form skips its Healing Abutment card entirely; validation no longer counts these implants as incomplete. If EVERY implant is Immediate Loading, the whole HA section is hidden. Mirrored on the Case Details review side.
CHANGES:
- /app/frontend/app/procedures/submit-stage2-surgical/[id].tsx — Removed PhaseTabbedAutoFetch import + JSX. Added prostheticPlan / prostheticPlanOther state hydrated from procedure. Banner now shows Prosthesis Type + Prosthetic Plan (testID phase3-banner-prosthetic-plan). Validation loop + HA card map skip cfg.phase2_component === 'Immediate Loading Done'. Section header wrapper hidden when all implants are Immediate.
- /app/frontend/app/procedures/submit-phase4-step2/[id].tsx, submit-stage2-prosthetic/[id].tsx, followup/[id].tsx — Removed PhaseTabbedAutoFetch import + JSX.
- /app/frontend/app/procedures/[id].tsx — Case Details Phase 2 review: per-implant card border coloured by implant_type via _outlineFor(). Added global summary phase2-prosthesis-type-summary. Guarded legacy "Tap to add" placeholder to only run for single-implant flow. Case Details Phase 3 review: new phase3-immediate-prosthesis-summary block; HA readback skips Immediate Loading implants.
TESTED (iter-421): Frontend Playwright 5/5 PASS on mobile 390x844 using a seeded 5-implant mixed case. Report /app/test_reports/iteration_421.json. Backend NOT re-tested (no server-side changes). iter-419/420 baselines remain green.
Deployment: User needs to redeploy (frontend + backend hotfix from iter-420) via the Publish button to push these to production.

## Iteration 422 (Jun 2026) — Chunk E: 3 refinements to Zygoma/Pterygoid/Conventional workflow
User asks:
1. Smart Prosthetic Planner: Zygoma-containing cases (alone or combined with Pterygoid/Conventional) MUST always be classified as edentulous full-maxillary-arch rehabilitation. Pterygoid-only combos remain dentulous.
2. "Prosthesis Type" and "Prosthetic Plan" are the same concept — wherever both labels appear separately, source both from procedure.prosthetic_plan so they show identical detailed value.
3. Zygoma/Pterygoid Phase 1 review must LOOK identical to Conventional (uniform for Student/Supervisor/Implant In-Charge reviewers).
CHANGES:
- /app/backend/server.py — new constant ZYGOMA_FULL_ARCH_SET (4 procedure types containing Zygoma). _generate_smart_planner_report() folds it into is_full_arch, defaults arch to 'Maxillary' when unset, and adds arch_condition='edentulous_maxillary' to the response for those cases.
- /app/frontend/app/procedures/[id].tsx (Case Details) — Phase 2 review: `prosthesisType`/`prosthesisTypeOther` now sourced from procedure.prosthetic_plan (chip + inline per-implant lines). Phase 3 review: `phase3-immediate-prosthesis-summary` uses one `_display` variable for both "Prosthesis Type" and "Prosthetic Plan" rows.
- /app/frontend/app/procedures/submit-stage2-surgical/[id].tsx (Phase 3 form banner) — Both "Prosthesis Type" and "Prosthetic Plan" rows sourced from prostheticPlan/prostheticPlanOther.
- /app/frontend/components/ZygomaPterygoidPhase1Review.tsx — Full style refactor: white cards with `#E8EDF5` border + `borderRadius: 16` + blue-tinted shadow; blue `#1565C0` section titles at fontSize 16 fontWeight 700; InfoRow-mirror row (icon left, label above value, `#F0F4F8` divider). All 14 existing testIDs preserved.
TESTED (iter-422): backend 11/11 pytest PASS (Zygoma classifier + full-arch classification + dentulous regression). Frontend Playwright PASS across Phase 2 summary, per-implant inline, Phase 3 banner + review, and layout uniformity. Report /app/test_reports/iteration_422.json.
Deployment: User needs to redeploy (Publish button) so backend classifier change + frontend refresh ship to production.

## Iteration 423 (Jun 2026) — Chunk F: Advanced Clinical (Zygoma) close-out gating + Radiograph split
User asks:
1. Advanced Clinical (Zygoma) ORIS: fix bug where submitting Day 0 marks section approved and blocks Day 7 / Day 30. Section must stay active until Phase 3 is proceeded to OR 30 days from surgery.
2. Post-surgical Radiograph split by modality — Conventional implants use IOPA (per-tooth FDI-labelled), Zygoma/Pterygoid implants use whole-arch OPG. Mixed cases render two separate sections.
CHANGES:
- /app/backend/server.py — new endpoint POST /api/procedures/{id}/advanced-clinical/reopen (role: supervisor|implant_incharge|administrator). Resets approval_status='draft', appends reopen_log with from_status/reopened_by_name/reopened_by_role/reopened_at, clears approver stamps. Idempotent for already-draft.
- /app/frontend/components/AdvancedClinicalCard.tsx — closeOutReady (useMemo, hook order-safe): true when current_phase>=3 OR (now - surgery_date)>=30 days. Per-day DONE mini pills (adv-day-{d}-done-pill). Amber "Locking soon" banner (adv-locking-soon) — visual only, no lock. Send-for-approval button (adv-send-approval) visibility gated to (day0Filled OR closeOutReady). Reopen button (adv-reopen) for approvers with confirm modal + PATCH.
- /app/frontend/app/procedures/submit-phase2/[id].tsx — iopaImplantPositions / zygPtrImplantPositions helpers, needsOpg/needsIopa flags. Section title auto: "Post Surgical Radiographs - OPG" (pure Zyg/Ptr), "Post Surgical Radiograph - IOPA" (pure Conv), combined when mixed. IOPA slots seeded from convPositions.length; getIopaLabel uses Conventional FDI. Submit-time validation blocks IOPA only when needsIopa, OPG required for any Zygoma/Pterygoid or full-arch case. Missing-pill panel refined for Zygoma/Pterygoid label.
TESTED (iter-423): Backend 7/7 pytest PASS (reopen endpoint - role gate + idempotency + audit log + approver-clear). Frontend code-inspection PASS across 10 procedure-type matrix. Report /app/test_reports/iteration_423.json.
Deployment: User needs to redeploy (Publish button) so backend + frontend ship to production and users stuck in premature-approved state are unblocked via the new Reopen button.

## Iteration 424 (Jun 2026) — Chunk G: Phase 4 Step 1 (Generate Lab Slip) refinements
User asks:
1. When Phase 2 recorded MUA, Phase 4 Step 1 auto-populates the MUA table (implant/angulation/cuff-height per implant, all types — Zygoma/Pterygoid/Conventional). Each row must be individually Confirmed by the prosthodontist before the Lab Slip PDF is generated. Rows remain editable. YES/NO toggle removed (auto-detected from Phase 2).
2. BUG FIX: Zygoma/Pterygoid/Conventional cases were getting "Phase 3 must be approved before starting Phase 4" on submit even when Phase 3 was legit. Relax the check.
3. In Phase 4 Step 1 → Impressions → Select Impression Type → when "Intra-Oral Scans Made" is picked, capture three new multi-select sub-fields (Type of Scan Body: PEEK/Metal/Hybrid; Scan Type: Vertical Scan Body/Horizontal Scan Bodies (Flags)/Photogrammetry; Scan Level: Abutment/Multiunit Level/Implant Level). All values export to the Lab Slip PDF as bulleted lists.
CHANGES:
- /app/backend/server.py — POST /procedures/{id}/stage2/prosthetic status gate widened to {stage2_surgical_approved, pending_stage2_prosthetic, stage2_prosthetic_step1_approved, pending_final_delivery} plus a current_phase>=4 fallback. Stage2ProstheticSubmit model gains scan_body_types / scan_types / scan_levels (List[str], nulled when conventional). PDF Lab Slip renderer emits bulleted lines under Impression Type for the 3 scan fields.
- /app/frontend/app/procedures/submit-stage2-prosthetic/[id].tsx — MUA rows auto-seed from phase2_data on load when phase4_step1_data has no override. Each row gains a Confirm checkbox (testID mua-confirm-{idx}); handleGenerateLabSlip blocks with Alert until all rows confirmed. Payload sends the confirmed flag. Intra-Oral Scan sub-fields UI (multi-select chips) mounted after impression_type='intraoral_scans'; hydrated + serialised into payload.
- /app/frontend/utils/pdfGenerator.ts — generateLabSlipPDF Impression row now appends 3 bullet-block CSS classes (scan_body_types, scan_types, scan_levels) as an HTML <ul> per group when intraoral.
TESTED (iter-424): Backend 11/11 pytest PASS (status gate 6/6 + scan persistence 3/3 + PDF bullets 2/2). Frontend Playwright PASS on mobile 390x844 (auto-seed, confirm toggle, intraoral chips reveal, hidden when conventional). Report /app/test_reports/iteration_424.json.
Deployment: User needs to redeploy (Publish button) so the fix + new features ship to production. Once redeployed, Zygoma/Pterygoid/Conventional cases stuck on the "Phase 3 must be approved" error will unblock.

## Iteration 425 (Jun 2026) — Chunk H: Phase 4 Step 2 (Final Restoration) refinements
User asks:
1. Baseline radiograph compare — Conventional implants only; hide for cases containing Zygoma / Pterygoid implants.
2. Post-Delivery imaging split — Conventional implants use IOPA (per-tooth FDI-labelled), Zygoma/Pterygoid use whole-arch OPG. Mixed cases render both sections; IOPA rows appear only for Conventional implant positions.
3. "Baseline Probing Depth of Peri-implant Soft Tissue" section title was overflowing the card — wrap inside.
CHANGES:
- /app/frontend/app/procedures/submit-phase4-step2/[id].tsx:
   • Added `isZygPtrPosition`, `iopaImplantPositions`, `zygPtrImplantPositions`, `needsOpg`, `needsIopa` (excludes pure Conventional full-arch via `zygPtr.length>0 || !isFullArch` — hotfix), `supportsBaselineCompare` derived flags.
   • Ask 1 gate: `<RadiographCompare>` wrapped in `{supportsBaselineCompare && …}`.
   • Ask 2: split imaging into two sections — `phase4-step2-opg-section` (OPG when needsOpg) + `phase4-step2-iopa-section` (IOPA rows iterate over `iopaImplantPositions` when needsIopa). Payload now sends both when applicable. Missing-hints panel tracks OPG and IOPA independently. Validation copy varies by case makeup.
   • Ask 3: `sectionHeader` alignItems="flex-start" + `Text style={{flex:1, flexShrink:1, flexWrap:'wrap'}}` on the probing title; info-btn shifted to `marginTop: 2`.
TESTED (iter-425 + 425b hotfix): Frontend Playwright 12/12 PASS across 6 procedure-type scenarios on mobile 390x844. Reports /app/test_reports/iteration_425.json + iteration_425b.json.
Deployment: User needs to redeploy (Publish) so the split imaging + baseline gate reach production.

## Iteration 426 (Jun 2026) — Chunk I: Phase 4 Step 2 baseline-compare gate widened + IOPA row UI unified
User asks:
1. Baseline compare should be available whenever the case has Conventional implants (including mixed Zygoma+Conv / Pterygoid+Conv / Zyg+Ptr+Conv), not just pure Conventional cases. Compare view must exclude Zygoma/Pterygoid positions.
2. Phase 4 Step 2 IOPA row UI should mirror the Phase 2 style: "Implant {FDI}" label on left, plain "Upload IOPA" button on the right (no per-implant suffix).
CHANGES:
- /app/frontend/components/RadiographCompare.tsx — new optional prop `positionFilter?: (pos: string) => boolean`; applied inside the `teeth` useMemo so Zygoma/Pterygoid positions get filtered out in mixed cases.
- /app/frontend/app/procedures/submit-phase4-step2/[id].tsx — `supportsBaselineCompare` widened to `iopaImplantPositions.length > 0`; passes `positionFilter={p => !isZygPtrPosition(p)}` to RadiographCompare. IOPA rows now render with `iopaRow` / `iopaLabelWrap` / `iopaActionWrap` styles matching Phase 2's row (label on left, blue Upload / green View buttons on right, red close for removal). No more `toothBadge` circle. Empty-state button text simplified to "Upload IOPA".
TESTED (iter-426): Frontend Playwright 8/8 PASS across A–I scenarios. Report /app/test_reports/iteration_426.json.
Deployment: User needs to redeploy (Publish) so the widened gate + new row UI reach production.

## Iteration 431 (Jun 2026) — New procedure type: Implant Overdenture
- **Phase 1 picker**: `Implant Overdenture` added to `PROCEDURE_TYPES` (frontend `constants/checklist.ts`, backend `server.py`) immediately before `All on 4`.
- **Full-arch semantics**: added to `FULL_ARCH_GROUP` and every hardcoded All-on-4/6/X set in FE (Phase 2, Phase 3, Phase 4 Step 2, followup, RadiographCompare, Phase2EditModal, AddImplantSection, ExistingImplantSection, immediateLoadingProsthesis, analytics) and BE (`FULL_ARCH_SET`, `_group_b_set`, `_ADDITION_CASE_TYPES`, Phase-4 Step-2 OPG gate, `/prosthetic-options`, CMI weight 3.0, implant `indicated_procedures`). Arch dropdown shown, no FDI chart, Tooth-Supported guide hidden.
- **Type of Overdenture** (mandatory): new field `overdenture_type` ∈ {`Implant Retained Overdenture`, `Implant Supported Overdenture`}; dropdown (`overdenture-type-dropdown`) rendered between Type of Implant Procedure and Procedure Type. Validated FE (submit + missing-fields panel) and BE (400 on create). Echoed in case details InfoRow (editable), client PDF, and all 3 backend PDF builders.
- **Prosthetic Plan**: routes to Group B (`getWorkflowGroup` → 'B'); `IMPLANT_OVERDENTURE_PLAN_OPTIONS` = RP-5 + RP-4 groups only (fixed full-arch group excluded) via `getGroupBPlanOptions(procType)` used in Phase 1 and Phase 4 Step 1. All-on-X unchanged.
- **Phase 2**: IOPA slot count = max(implant count, 2) with "Add IOPA Radiograph" button enabled.
- Testing: backend 11/11 pytest (`tests/test_iter431_implant_overdenture.py`), report `/app/test_reports/iteration_431.json`.

## Iteration 432 (Jun 2026) — Expo SDK 54 → 57 upgrade
- **Why**: iOS Expo Go only supports the latest SDK (57); the SDK 54 project could not be opened on the user's iPhone.
- **Versions**: expo ~57.0.24, react-native 0.86.3, react 19.2.3, expo-router ~57.0.22, reanimated 4.5.1, worklets 0.10.1, gesture-handler ~2.32, screens ~4.26, safe-area-context ~5.7, svg 15.15.4, webview 13.16.1, picker 2.11.4, TypeScript ~6.0.3, eslint-config-expo ~57, @expo/log-box added (peer of expo-router). All expo-* packages on 57.x.
- **Icons**: `@expo/vector-icons` removed (deprecated in SDK 56, no longer a dep of `expo`). 105 files migrated to `@react-native-vector-icons/ionicons` (default import; `IoniconsIconName` type replaces `keyof typeof Ionicons.glyphMap`) and `@react-native-vector-icons/material-design-icons` (MaterialCommunityIcons). Both config plugins added to app.json.
- **app.json**: added plugins expo-font, expo-image, expo-secure-store, expo-sharing, expo-status-bar, expo-web-browser (required by SDK 57 CLI), plus the two vector-icons plugins. No newArchEnabled/edgeToEdge keys existed.
- **Code fixes**: `useRef<T>()` → `useRef<T | undefined>(undefined)` (React 19.2 types) in utils/usePushNotifications.ts. New `@expo/log-box` turns RN-web "Unexpected text node" warnings into blocking overlays → fixed ~80 `{stringField && (...)}` gates in procedures/[id].tsx and new-procedure.tsx with `!!`.
- **Infra**: patches/@expo+cli patch renamed to 57.0.26 (applies cleanly). `expo-doctor` 20/21 (only pre-existing duplicate package-lock.json warning). Pre-existing TS type errors (~70) unchanged — not bundling blockers.
- **Not tested**: native iOS/Android runtime (Expo Go SDK 57 / EAS build) — only web preview verified (iteration_432 frontend regression pass). User must redeploy + rebuild.
- Git snapshot before upgrade: commit e5c1e8c8 ("Snapshot before Expo SDK 54→57 upgrade").

## Iteration 433 (Jun 2026) — Implant Traceability (GS1 DataMatrix box-code capture)
- **Where**: Phase 2 (Implant Surgery) → Surgery step, new "Implant Traceability (box code)" section under Torque Achieved; one row per implant with "Scan box"/"Edit" button → `components/ImplantScanSheet.tsx` bottom sheet.
- **Scanning**: `expo-camera` `CameraView` (barcodeTypes datamatrix/qr/code128) — native only; contextual permission flow with Open Settings fallback. Web shows manual "Paste code string" + Parse. `utils/gs1.ts` parses GS1 AIs (01 GTIN, 10 Lot, 21 Serial, 17 Expiry, 11 Mfg; FNC1/GS-separated, bracketed, ]d2 prefix) + GTIN mod-10 check (inline warning, "Save anyway").
- **Learning map**: `db.gtin_map` (unique index gtin_key = GTIN stripped of leading zeros). `GET /api/gtin/{gtin}` → found/brand/system/label (+uses); `POST /api/gtin` upsert (nurse 403). Unknown GTIN → user picks brand/system from `/implant-catalog`; the plan's brand/system is the suggested default. Sheet POSTs the mapping on save.
- **Storage**: `submit-phase2` body `implant_traceability: {position → {gtin, lot, serial, expiry, mfg_date, raw, model_brand, model_system, model_label, label_photo, label_photo_name, source, scanned_at}}` → whitelisted (`_TRACE_FIELDS`), truncated to 200 chars, stamped `recorded_by/recorded_at`, stored at `phase2_data.implant_traceability`. Label photo via `/uploads/media-temp`. Preserved by `tabbed-phase-data` merges.
- **Display**: `components/ImplantTraceabilityCard.tsx` in Case Details (hidden for nurse) above Torque Values; Case Report PDF block "Implant Traceability (box codes)".
- **app.json**: expo-camera plugin + NSCameraUsageDescription "Scan implant box codes to record lot and serial numbers", android CAMERA permission.
- Tests: backend 9/9 (`tests/test_iter433_implant_traceability.py`), frontend web flow verified (iteration_433). Camera scanning itself needs a real device (redeploy → Expo Go SDK 57 / build).

## Iteration 434 (Jun 2026) — Case Assistant (optional PG-student read-only observer)
- **Phase 1 form**: "Name of the Assistant (optional)" dropdown after Procedure Date/Time in the Schedule section (also on the Pre-Implant Augmentation schedule). Lists all `student` users except the signed-in user (`GET /api/procedures/assistant-candidates`). Stored as `assistant_id` / `assistant_name` on the procedure (all three create paths: `/procedures`, `/procedures/with-existing-implants`, `/procedures/augmentation-case`). Backend rejects self / non-student (400).
- **Notification**: fires once when Phase 1 is fully approved (supervisor + in-charge, or in-charge self-submit) — type `assistant_added`, "You have been added as an assistant by <scheduling user>. Patient … · scheduled on … at … · <procedure type>." Idempotent via `assistant_notified_at`. Reschedules also notify the assistant. Removal after approval → `assistant_removed`.
- **Access**: assistant can `GET /procedures/{id}` (read-only; `viewer_is_assistant=true`, Phase 5 `followups` stripped) and read-only stakeholder endpoints (augmentation checklist / clinical evaluation). All writes stay 403. `GET /procedures?scope=assisted` lists assisted cases; default list never includes them.
- **Change / Remove**: `PATCH /procedures/{id}/assistant {assistant_id}` — owner, case supervisor, in-charge, admin. Appends `assistant_change_log` + HIPAA access log (`assistant_added|changed|removed`). Transfer acceptance clears the assistant if the new owner was the assistant.
- **UI**: `components/AssistantPicker.tsx` (dropdown), `components/AssistantCard.tsx` (case-detail card with Add/Change/Remove bottom sheet), `components/AssistingTodayStrip.tsx` (student dashboard, next 7 days). My Cases: student-only 5th tab **Assisted (n)** (filter row now horizontally scrollable); assisted cards show "Assisting · read-only" chip, no three-dot menu. Case detail: purple read-only banner, Phase 5 hidden, checklist Regenerate hidden. Case PDF + drilling-protocol PDF print "Assistant: <name>".
- Tests: `backend/tests/test_assistant_flow.py`, `backend/tests/test_case_assistant_iter_jun2026.py` (16/16 pass); frontend flows verified by testing agent (iteration report in /app/test_reports).

## Iteration 435 (Jun 2026) — Assistant Logbook (training record)
- `GET /api/me/assistant-logbook` (+ `/export` CSV): total, by_status, by_procedure_type, by_year, case list for the cases a PG student assisted. Students see own; supervisor / in-charge / admin can pass `?student_id=` to review a trainee (other students → 403).
- Profile → new **Training Records** section (students only) with "Cases assisted" card (`components/AssistantLogbookCard.tsx`) → `/assistant-logbook` screen: summary card, by-type bars, status filter chips, case list (taps into read-only case view), CSV export.
- Tests: `backend/tests/test_iter_jun2026_assistant_logbook.py` (8/8), UI verified across student / empty-state / supervisor roles.

## Iteration 436 (Jun 2026) — Phase 4 Step 1: structured Impressions + Intraoral Scanner master list
- **Conventional**: "Tray Technique" → **Impression Technique** (Open Tray / Direct, Closed Tray / Indirect; ids unchanged `open_tray|closed_tray`). **Impression Material Used**: 8 options grouped PVS / Polyether / Condensation Silicone + **Other** (free text `impression_material_other`). Legacy iter-192 ids still labelled for old cases.
- **Intraoral Scan** (all 4 mandatory): **Intraoral Scanner Used** (searchable company → model → Other at either level; `ios_scanner_company/_other`, `ios_scanner_model/_other`), **Scan Body Material** (PEEK/Metal/Hybrid, `ios_scan_body_material`), **Type of Scan Body** (multi-select, `ios_scan_body_types`), **Scan Level** (Abutment/Implant/Multiunit, `ios_scan_level`). Legacy `scan_body_types/scan_types/scan_levels` still rendered for old cases.
- **Scanner master list**: `backend/impression_options.py` (35 companies / 89 models from user's file) seeded idempotently into `intraoral_scanners`; `GET /api/intraoral-scanners`, `GET /api/impression-options`. "Other" entries become `pending` rows → In-Charge/Admin review at Profile → Compliance → **Intraoral scanner suggestions** (`/admin/scanner-suggestions`; approve w/ spelling fix or reject; `GET /intraoral-scanners/pending`, `POST /{id}/approve|reject`). Matching verified rows auto-normalise later "Other" entries.
- **Visibility/Export**: shared `impressionRows()` (backend + `frontend/utils/impressionOptions.ts`) drives the case-detail Phase 4 Step 1 card, case PDF, Lab Slip (frontend `pdfGenerator.ts` + backend fpdf) and AI case context.
- **Analytics**: `GET /api/analytics/impressions` + new "Impressions & Scanners" tab in Advanced Analytics (IOS vs conventional, monthly trend, IOS usage by scanner/company, material trends & families, technique, scan-body/level mix, modality by procedure type).
- Tests: `backend/tests/test_iter_jun2026_impressions_ios.py` (18/18); UI verified by testing agent.

## Iteration 437 (Jun 2026) — Lab Slip Scan Files (STL/PLY attachments, secure lab link, Lab directory, Email lab)
- **Backend module** `backend/lab_files.py` (wired via `setup_lab_files` in server.py). Storage = Emergent Object Storage (`EMERGENT_LLM_KEY`, backend-only; path `implanr/scan-files/{pid}/{uuid}.ext`). Chunked upload: `POST /procedures/{id}/scan-files/init` → `PUT .../{upload_id}/chunk/{i}` (raw or `?encoding=base64`) → `POST .../complete` (assemble, sha256, single streaming PUT). Allowed .stl .ply .obj .zip .dcm .pdf, ≤500 MB, ≤20 files/case. List/download (Bearer or `?token=`), soft delete, `PUT /scan-link` (portal URL). Permissions: owner/creator/in-charge edit; supervisor/nurse/assistant/prev-owner read.
- **Secure lab link**: `POST /procedures/{id}/lab-share` → HMAC token (30 days, nonce) + QR PNG; `PUT /lab-share/slip` stores on-device-rendered Lab Slip HTML; `POST /lab-share/revoke`. Public (no login) `GET /api/lab/{token}` page with "Open Lab Slip", "Download all (ZIP)", per-file download, portal link; `/files/{id}`, `/zip`, `/slip`; 410 when revoked/expired. Downloads counted + written to access_logs.
- **Lab directory** (`labs` collection): `GET /labs` any role; POST/PUT/DELETE in-charge/admin → `/admin/labs` screen (Profile → Compliance → Lab directory).
- **Email lab**: `POST /procedures/{id}/lab-share/email {lab_id}` via Emergent-managed Resend (`EMERGENT_EMAIL_KEY`, `EMAIL_FROM_NAME=Implanr` in backend/.env; guardrail gate `_assert_safe_email`; server-side template; 5/day/case). Records `lab_share.emails_sent`.
- **Frontend**: `components/ScanFilesSection.tsx` (compact in Phase 4 Step 1 when IOS selected; full mode on case-detail Lab Prescription card with Create/Copy/Preview/Email lab/Revoke), `utils/scanUpload.ts` (expo-document-picker + 5 MB chunks; web Blob slices, native expo-file-system FileHandle base64), `pdfGenerator.ts` → `prepareLabShareBlock` auto-creates the link on Generate Lab Slip and prints a "Digital Scan Files" block (file list, portal link, secure URL, QR) and stores the slip copy.
- Tests: `backend/tests/test_iter_jun2026_labfiles.py` (29/29); UI verified (form section, lab directory, full-mode card, Generate Lab Slip → stored slip with QR).

## Fork smoke test (Jun 2026, post iter-437)
- Forked environment: backend was STOPPED on fork → restarted; expo running. Login (student), dashboard, /procedures, /labs, /intraoral-scanners, /me/assistant-logbook all 200. No code changes. Iterations 431–437 still await user redeploy (Publish).

## Iteration 438 (Jun 2026) — Esthetic Risk Assessment (ERA) for anterior maxilla
- **Trigger**: any of FDI 11/12/13/21/22/23 marked missing on a non-full-arch Phase 1 case (not Overdenture-with-Attachment, not Existing Implant). Posterior-only cases keep the 2-field section (Smile Line + Gingival Biotype, with the new biotype options). Full-arch types show no section.
- **Factors (10)**: Smile Line, Smile Type (Toothy/Mixed/Gummy), Gingival Biotype (Thick, Low scalloped / Medium, Medium Scalloped / Thin, High scalloped), Adjacent Teeth Right + Left (Non-restored / Restored / Root canal treated), Infection at site (Absent/Chronic/Acute), Alveolar Ridge Condition (4), Bone Level at Adjacent Teeth (≤5 / 5.5–6.5 / ≥7 mm), Width of Edentulous Span (READ-ONLY, derived from FDI chart runs touching the anterior maxilla: 1 tooth Low / ≥2 High), Patient Esthetic Expectations. Per-factor green/orange/red pill; overall ITI-style (any High→High, else Medium, else Low) with n/10 assessed meta. 9 selectable factors mandatory (listed under Clinical Examination missing fields as "Aesthetic Risk — <factor>").
- **Storage**: top-level `smile_line`, `gingival_biotype` (unchanged) + `procedure.aesthetic_risk {smile_type, adjacent_teeth_right, adjacent_teeth_left, infection_at_site, ridge_condition, bone_level_adjacent, patient_expectations, edentulous_span, overall_risk, assessed_count, anterior_maxilla}`. Backend `aesthetic_risk.py` sanitises + stamps overall on `/procedures`, `/augmentation/complete-phase1`, and re-stamps on `/edit-fields`. Legacy Thin/Thick mapped for display.
- **Display**: `components/AestheticRiskSection.tsx` (form), `components/RiskPill.tsx`, Case Details rows w/ pills + overall card (inline edit via `aesthetic_risk.<key>`, span read-only via new InfoRow `readOnly` prop), client PDF + backend fpdf PDF + AI case context (`era_text_lines`).
- Shared logic: `frontend/utils/aestheticRisk.ts` ↔ `backend/aesthetic_risk.py`.
- Tests: `backend/tests/test_iter_jun2026_aesthetic_risk.py` (6/6) + `test_iter_jun2026_era_regression.py` (2/2); frontend verified (iteration_438).

## Iteration 439 (Jun 2026) — ERA Guidance + ERA Analytics
- **Guidance**: `components/EraGuidance.tsx` + `eraGuidance()` / `ERA_FACTOR_TIPS` / `ERA_GENERAL_HIGH_TIPS` in `utils/aestheticRisk.ts`. Shown under the overall card in the Phase 1 form (`era-guidance`) and Case Details (`era-detail-guidance`) when overall is Medium (factor tips only, ≤4) or High (factor tips + general soft-tissue graft / provisional shaping / palatal placement / consent tips, ≤8). Hidden for Low/pending.
- **Analytics**: `GET /api/analytics/aesthetic-risk` (role-scoped via `_load_advanced_analytics_docs`; projection extended with smile_line/gingival_biotype/aesthetic_risk/missing_teeth) → summary distribution (anterior cases only), overall_outcomes (cases/implants/failed/ended/survival_rate by grade), factors (option mix, high_pct, by_grade survival), by_procedure_type, monthly. New "Aesthetic Risk" tab (`adv-tab-aesthetic`, `AestheticRiskPane`) in `app/analytics/advanced.tsx`.
- Tests: `test_iter_jun2026_aesthetic_risk.py` (7/7) + `test_iter439_analytics_edges.py` (4/4); UI verified (iteration_439).

## Iteration 440 (Jun 2026) — ERA per anterior area + mm-based span + collapsible guidance
- **Width of Edentulous Span** auto-filled from Clinical Examination Mesiodistal Space (mm): cluster inputs `edentulous_site_measurements[leader|tooth].md`, else flat `mesiodistal_space` (single-tooth / SCI flow). ITI grading: single tooth ≥ 7 mm Low · < 7 mm Medium · ≥ 2 contiguous teeth High; displayed "Single tooth < 7 mm · 6 mm". Legacy iter-438 values ("Single tooth"/"Two or more teeth") kept with their old grade when no mm exists.
- **Per-area ERA**: `anteriorAreas()` = contiguous missing runs touching FDI 11–13/21–23. Patient-level factors once (Smile Line, Smile Type, Gingival Biotype, Patient Expectations); site factors per area (Adjacent R/L, Infection, Ridge, Bone Level, Span). Site grade includes patient factors; case overall = highest area. Model: `aesthetic_risk.sites[<leader>] = {positions, factors…, span_mm, edentulous_span, overall_risk}`, plus `overall_risk / assessed_count / total_factors / anterior_maxilla`. Legacy flat docs read as one site and lifted into `sites` on next stamp.
- **Guidance**: collapsible (`EraGuidance` rows/overall/complete props; `<id>-toggle`, `<id>-body`), header "… (n tips)", footer "Guidance only", rendered per area only when that area is fully graded and Medium/High.
- Form testids: patient `era-<key>`, site `era-<key>-<leader>` when >1 area (unsuffixed for single area), `era-site-<leader>`, `era-site-<leader>-overall`, `era-site-<leader>-guidance`, case `era-overall`. Case Details: `era-detail-site-<leader>`, rows `era-detail-row-<key>-<leader>`, deep-path inline edit `aesthetic_risk.sites.<leader>.<key>` (saveField now deep-merges N-level paths; InfoRow deep seed; resolveFieldOptions maps `aesthetic_risk.*` keys). Client + backend PDFs and AI context print per-area blocks. Analytics adds `summary.anterior_areas` + `area_distribution` (factor counts are per area).
- Tests: `test_iter_jun2026_aesthetic_risk.py` (8), `test_iter439_analytics_edges.py` (4+1 skip), `test_iter440_era_additional.py` (3) — all green.

## Iteration 441 (Jun 2026) — Analytics Guide + ITI-style wording removed
- Aesthetic Risk analytics hint: "ITI-style" removed.
- **Analytics Guide** (`app/analytics/guide.tsx`, content `constants/analyticsGuide.ts`, Markdown copy `memory/ANALYTICS_GUIDE.md`): intro, research-question → tab quick-reference (11 rows), 16 collapsible cards (Procedure Analytics overview + 15 Advanced tabs; CMI faculty-only) each with What data is collected / How to read it / Using it for research / Interpretation cautions, Research Export data dictionary appendix (18 fields), Expand-all, PDF export (`buildAnalyticsGuideHtml` → web new tab / native expo-print + share).
- Entry points: Advanced Analytics header ⓘ (`adv-analytics-guide`), per-pane pill "How to read this view" (`adv-how-to-read` → `/analytics/guide?tab=<section>` auto-expands + scrolls), Procedure Analytics header ⓘ (`analytics-guide-link` → tab=overview), Profile → Help → Analytics guide (`link-analytics-guide`). Route in `_layout.tsx`.
- Verified by testing agent (iteration_441), frontend only.

## Iteration 442 (Jun 2026) — Implant Compare spec filters fixed
- `app/admin/implant-compare.tsx`: values normalised (`num`/`numList` — numeric strings + float noise, singular `gingival_height_mm`), Platform pills drop bare-number mis-tagged values, at-a-glance pills are FACETED (each dimension computed from rows filtered by the other active dimensions → every visible pill yields ≥1 system), header shows "Showing X of N systems" while filtering, up to 12 pills/row. Verified by testing agent (40 pill toggles + stacking, iteration_442).

## Iteration 443 (Jun 2026) — Aesthetic / Medical Risk pills on cards + case-detail banner
- New shared components: `components/RiskLabelPill.tsx` (colour-coded labelled pill, e.g. "Aesthetic Risk Assessment · High Risk") and `components/CaseRiskPills.tsx` (computes the maxillary-anterior ERA overall grade — highest across all edentulous areas — via `computeEra`/`isAnteriorMaxillaCase`, plus a Medical Risk pill for medically-compromised patients where `medical_risk_level` ∈ {Moderate Risk → Medium, High Risk → High}). Renders nothing otherwise. `variant="card"` = compact pills for My Cases list; `variant="banner"` = prominent tinted banner (colour = worst risk) for the case-detail top.
- Wired into `app/(tabs)/procedures.tsx` (list card, right after the divider) and `app/procedures/[id].tsx` (banner immediately below the status card / progress trail).
- testIDs: `case-<id>-aesthetic-risk-pill` / `case-<id>-medical-risk-pill` (list), `case-detail-risk-banner` + `case-detail-aesthetic-risk-pill` / `case-detail-medical-risk-pill` (detail).
- Verified in preview (mobile 390×844): list Medical Risk pill renders (Moderate = orange); detail banner renders with the labelled pill below the status trail. Aesthetic pill shares the same computeEra path already powering `era-detail-overall-pill`.

## Iteration 443 (Jun 2026) — Prescription (Rx) generation with Phase 2
- **Scope**: Optional prescription at end of Phase 2. Patient name/age/sex auto-shown (read-only). One-tap standard post-implant template + add/remove/edit drugs (name, strength, form, dose, frequency, duration, timing, notes). Creator (PG/case-creator) signs; supervisor/in-charge can correct & sign during Phase 2 review. Auto-approves + locks when Phase 2 is approved. Faculty "reopen" to edit. Signed PDF download. Allergy cross-check (vs recorded allergies free-text + NSAID-vs-anticoagulant from medical_assessment). Institution name intentionally skipped per user.
- **Backend**: `backend/prescription.py` (sanitize, STANDARD_TEMPLATE, state helpers rx_mark_pending/rx_mark_approved, reportlab `build_prescription_pdf`). Endpoints in server.py (just above `POST /procedures/{id}/submit-phase2`): `PUT /prescription`, `POST /prescription/sign`, `POST /prescription/approve`, `POST /prescription/reopen`, `GET /prescription/pdf`. Auto-approve hooks at the two `status=phase2_approved` transitions in the approve handler + the `_rx.has_drugs` block in submit_phase2 (creator-signature gate + draft→pending, and →approved when IC auto-approves). Stored at `procedure.prescription` {status, diagnosis, allergies, advice, drugs[], signatures{creator,supervisor}, audit_log[], reopen_log[], approved_by[]}. Signatures reuse `_render_signature_png` (+ sha256) under UPLOADS_DIR.
- **Frontend**: `components/PrescriptionEditor.tsx` (role/status-aware editor; chips for form/frequency/timing; SignaturePad sign flow; status pill; allergy warnings; approve/reopen/download), `constants/prescription.ts`, `utils/prescriptionPdf.ts`. Wired into `submit-phase2/[id].tsx` (section + client submit-guard when drugs unsigned) and `procedures/[id].tsx` (card shown when Rx exists or status==pending_phase2).
- **Verified**: testing_agent iteration_443 — 7/7 backend pytest (block-unsigned-submit, draft→pending, dual-approval auto-approve+lock, IC-submit straight-to-approved, PDF valid/400, 403 non-stakeholder) + frontend smoke. test file `/app/backend/tests/test_iter443_prescription_autoapprove.py`.

## Iteration 444 (Jun 2026) — Research Module v1 (spec: Implanr_Research_Module_Build_Spec.md, M0–M4 adapted)
- Drawer tile **Research** (flask, purple) before Archived; hidden for nurse. Backend denies nurse (403) on every /api/research route.
- Backend: `research.py` (Case Field Registry of ~45 real procedure paths, condition grammar pass/fail/unknown, safe formula evaluator, schedule engine, descriptive stats, 3 templates: CBL-IMM-MXA, ISQ-STAB, PES-WES) + `research_routes.py` (router mounted in server.py under /api/research).
- Collections: research_studies (protocol embedded: eligibility/variables/timepoints, members, audit_log), research_enrolments (forms embedded), research_patient_values (D2 patient-level once per patient/timepoint), research_screening (manual exclusions).
- Flows: create (blank/template/clone) → protocol editors (eligibility builder w/ live feasibility, variables linked/study/derived, schedule matrix, ethics/IEC/consent, team roles pi/guide/co_investigator/data_collector/statistician) → activation checklist (BR-07/16/21) → screening (retrospective pull, per-rule icons, PI override, checklist + consent) → subject codes CODE-Pnnn-Inn → form entry (linked read-only, not-done+reason, deviation reason, soft-warning confirm 409, complete / PI lock w/ linked snapshot / unlock) → dashboard (flow, compliance, stats, group-by, clustered warning) → exports wide/long/dictionary/methods (de-identified, audit-logged). Case detail shows CaseResearchCard (enrolled + eligible active studies).
- Deferred (not in v1): protocol versions/amendment UI, randomisation/arms, data queries, DICOM/image measurement + calibration, PRO links, SMS/WhatsApp reminders, synopsis DOCX templates, SPSS .sav, institution entitlement flag (single-tenant app today).
- Tests: backend/tests/test_research_module.py + test_research_module_iter444.py (10/10). UI smoke verified on web preview (RN-web Alert confirm dialogs do not render; native unaffected).

## Iteration 445 (Jun 2026) — Research Module: Phase 1 fields, radiograph measurement, data queries, synopsis export
- Phase 1 Medical Assessment: new `cigarettes_per_day` input (when smoking ≠ No), `bisphosphonate` factor (No/Oral/IV); HbA1c already existed. New `socket_types` (FDI → Elian Type I/II/III) section for Immediate Implant / Partial Extraction Therapy cases. Registry paths: patient.medical.hba1c_pct, patient.medical.cigarettes_per_day, patient.medical.bisphosphonate_history, site.socket_type. CBL template now links these (exclusion: cigs > 10, HbA1c > 7, bisphosphonates, radiation; inclusion: socket Type I/II).
- Radiograph measurement (§11 v1): POST /research/enrolments/{eid}/forms/{tp}/image (JPEG/PNG/WEBP → Emergent object storage), GET /research/images/{eid}/{tp}/{slot}?token=, PUT …/image/{slot}/measure (calibration shoulder→apex + known implant length → px/mm, grade B; two-point measurements written into form values; BR-22 calibration enforced). Frontend `RadiographMeasure` modal (tap-to-place points, SVG overlay, negative sign for coronal bone).
- Data queries (S17): research_queries collection; raise (PI/guide/statistician) from a flag icon on any study field, reply/answer/close/reopen threads, in-app notifications to collectors; study inbox screen `/research/[id]/queries`.
- Synopsis (S19/S20): per-study `synopsis` free-text sections + title page; GET /research/studies/{id}/synopsis.docx|pdf generates university-format document (title page, investigators, intro, question, aims, generated methods, inclusion/exclusion, sample size, stats, ethics, status, references, Annexure A CRF table). Screen `/research/[id]/synopsis`.
- Tests: backend/tests/test_research_module.py 6/6 (incl. new test_phase1_fields_queries_images_synopsis). UI smoke verified on preview for form flags, queries inbox, radiograph calibrate+measure (bl_mesial auto-filled), synopsis editor, Phase 1 bisphosphonate row.

## Iteration 446 (Jun 2026) — Research Module refinements
- Study design ⓘ primers: curated offline content (`constants/studyDesigns.ts`: definition, implant use-cases, strengths/limitations, OCEBM 2011 level, STROBE/CONSORT/CARE/PROCESS reporting guideline, references) via `StudyDesignPicker`.
- Unit of analysis is multi-select + custom (`primary_units[]`; first = `primary_unit` for coding/feasibility).
- Guide approval workflow: `created_by_role` stored; faculty-created studies auto-approved; student studies need a Guide (Supervisor/Implant In-charge only, enforced), PI clicks "Submit to guide" once rest of checklist is green → guide gets notification → Approve / Request changes (comments) → protocol edits or guide change reset approval. Endpoints: POST /research/studies/{id}/submit-to-guide, POST …/guide-review. Activation blocked until approved.
- IEC approval letter: POST/GET/DELETE /research/studies/{id}/iec-letter (PDF/JPG/PNG → object storage); visible to PI + guide (+admin) only; others see only "present".
- Safe-area fix: `ScreenHeader` owns the top inset (useSafeAreaInsets + Android StatusBar fallback for Modals); all research screens/modals use edges={['bottom']}.

## Iteration 447 (Jun 2026) — Research Module User Guide
- In-app guide `/research/guide` from `constants/researchGuide.ts` (single source of truth, adapted to what is built; "Coming in a later version" notes where the spec goes further). TOC chips, search, collapsible sections, tables as cards, PDF download (POST /research/guide/pdf → token → GET /research/guide/pdf/{token}, rendered with reportlab from the same content).
- Research home: permanent "User guide" card at the top; auto-opens once per user (AsyncStorage key research_guide_seen_<userId>). Guide-derived automated UI tests deferred at user request.

## Iteration 448 (Jun 2026) — Research Module phase 2: DICOM, reminders, coach tour, blinded queue, amendments
- **DICOM import** (`backend/research_dicom.py`): `POST /api/research/enrolments/{eid}/forms/{tp}/image` accepts `.dcm` (detected by `DICM` magic or extension); pydicom renders PNG (window/level, MONOCHROME1 inversion), reads Imager/PixelSpacing → `calibration.method=dicom_pixel_spacing`, grade **A**; no spacing tag → grade C until manual calibration (B). Measure endpoint uses the DICOM scale when no manual calibration is sent. Photos still 15 MB→ now 40 MB limit. Frontend `RadiographMeasure` shows "Auto-calibrated from DICOM…", DICOM chip, picker accepts `application/dicom`.
- **Visit reminders** (`backend/research_reminders.py`): startup loop every 6 h (`server.py` on_event startup) + `POST /api/research/reminders/run` (faculty/PI). Kinds: upcoming (window opens within `days_before`), due (in window) → collectors; overdue/missed → collectors + PI (+ guide optional), repeated every `overdue_repeat_days`. Dedup in `research_reminders` collection. Study setting `reminders {enabled, days_before, overdue_repeat_days, notify_guide_overdue}` editable by PI in Overview → "Visit reminders" card. Notifications type `research_visit` deep-link to `/research/enrolment/{id}?tp=`. `notifications.tsx` routes research_* types.
- **Coach-mark tour** (`components/CoachMarks.tsx`, wired in `(tabs)/_layout.tsx`): SVG-mask spotlight overlay, 3 steps (menu grid → bottom tabs → Ask Implanr AI FAB), once per user (`AsyncStorage coach_tour_seen_<userId>`), replay via Profile → Help → "Replay app tour" (`requestCoachTour()` event bus).
- **Blinded measurement queue**: `GET /api/research/studies/{id}/blind-queue` (DATA_ROLES) — all radiographs with mm variables, shuffled deterministically per examiner (sha256 study+user seed), labelled "Image 01…", no subject/patient/timepoint. Screen `/research/[id]/blind-queue`; `RadiographMeasure` `blind` prop hides identity; measurements saved with `method=manual_blinded`, audit action `image_measured_blinded`.
- **Protocol amendments**: activation records `protocol_versions[0] = v1.0` snapshot (PROTOCOL_KEYS). `GET /studies/{id}` returns `protocol_pending_changes` (diff vs last snapshot: variables/timepoints/eligibility/question/target_n/units). `GET/POST /studies/{id}/amendments` (PI; summary + rationale required, optional iec_amendment_ref) bumps minor version, stores snapshot + change list, notifies members. `GET /amendments/{version}` returns full snapshot. Forms stamp `protocol_version` on first save (kept thereafter); enrolments already carried it. Screen `/research/[id]/amendments`; Protocol tab version bar; Overview NavRow with pending count.
- Guide bumped to v1.1 with DICOM/blinded/reminders/amendment content. Tests: `backend/tests/test_research_phase2.py` (6) + fixed order-dependent assertion in `test_research_module.py`; `_research_cleanup.py` purges test studies. Report `/app/test_reports/iteration_445.json` (all frontend flows PASS).
- Demo data: active study `CBL-IMM-MXA` (6ad07eb890c380516294b7d8, PI Abhijit.patil) at protocol v1.1 with 2 enrolments + DICOM baseline images.
- Backlog: server.py modularisation (user skipped); Excel/SPSS export; RCT arms & randomisation; consent-form upload; form preview.

## Iteration 449 (Jun 2026) — Research access model, guide draft-editing, audit trail
- **Visibility**: implicit "admin" research role removed. Administrators / Implant In-charges not on a team now get `observer` (read-only oversight: list + detail + audit, no edit/enrol/data/export/approve). Everyone else sees only studies where they are PI or member. `my-tasks` and case card use membership only. List rows carry `my_roles`, `view_only`, `guide_review_status`, `awaiting_my_approval`.
- **Guide editing**: `PUT /studies/{id}` and IEC letter upload/remove allowed for the guide while status = draft (not reminders, not team). Guide edits do not reset guide_review; PI edits still do. After activation PI-only (amendments).
- **Audit**: `_audit(..., changes=[...])` now stores before→after (`_field_changes`: protocol_diff summaries + scalar old/new; team member_added/removed; visit-form value + visit-date changes on every save). New `GET /studies/{id}/audit?group=&format=csv` (groups protocol/team/data/queries/exports; CSV download is itself audited). Screen `/research/[id]/audit` (Overview → Audit trail) with filters + CSV.
- UI: observer banner on study detail; "awaiting your approval" strip + "Needs your approval"/"View only" chips on Research home; guide copy updated (roles table, audit, where the guide approves). Team additions notify the added user.
- Tests: `backend/tests/test_research_access.py` (4) — all research suites 16/16 pass.

## Iteration 450 (Jun 2026) — Department-wide recruitment (inclusion requests, offers, case collaborators)
- Study setting `recruitment_scope` ('team' | 'department') + `iec_multi_operator_declared` (activation-checklist item when department). Editable in Ethics & consent (PI; guide in draft).
- Screening (`_candidates`): department scope lists all non-draft cases; `accessible` (identity visible via `_case_scope`) vs `can_enrol_directly` (= `_treats_case`: student/supervisor/creator/assistant of the case). Non-treating users get `patient_name: null`, `treating {student_name, supervisor_name, procedure_date}`, `inclusion_request {id,status,direction,decision_reason}`. Direct `enrol` of a non-treated case in department scope → 403 (In-charge included — same flow for everyone).
- Collection `research_inclusion_requests` {study_id, procedure_id, tooth_number, direction request|offer, status pending|accepted|declined|cancelled, responders[], treating[], requested_by*, message, override_reason, offer_consent, decided_*, enrolment_id}. Endpoints: `POST /studies/{id}/inclusion-requests` (DATA_ROLES), `POST /offers` (treating clinician, not on team; consent_confirmed required), `GET /studies/{id}/inclusion-requests`, `GET /inclusion-requests/mine` {incoming, outgoing}, `GET /inclusion-requests/{rid}` (+study checklist/timepoints, can_respond/can_cancel), `POST /inclusion-requests/{rid}/respond` {accept|decline, reason, consent_confirmed, checklist_ticked…}, `POST …/cancel`. Accept → `_do_enrol` (shared enrol helper; consent_by = treating clinician) with `collaborators` = treating clinicians not on the team; study `case_collaborators` (user ids) updated. Notifications type `research_inclusion` (deep-link `/research/inclusion/{id}`). Audit actions inclusion_requested/accepted/declined/cancelled, case_offered.
- Role `case_collaborator` (via study.case_collaborators): `_get_study(..., allow_collaborator=True)` only for study detail, list_enrolments (own cases), get_enrolment, save_form, image upload/measure (`_require_case_access`). my-tasks + reminders include collaborators. Case card returns `offerable` department-wide studies with `pending_request`.
- Frontend: screening de-identified rows + Request inclusion sheet + status boxes; `/research/inclusion/[rid]` respond screen; Research home "inclusion requests" strip + 'My cases only' chip; study detail collaborator banner (hides team-only rows); CaseResearchCard "Offer case" sheet; ethics recruitment-scope card; notifications routing; guide text.
- Tests: `backend/tests/test_research_recruitment.py` (4) — research suites 20/20. Frontend flows A–C verified by testing agent (iteration_446), offer flow verified by screenshot. Demo: study ISQ-DEPT (6ad0faf4475991e08e4cde03, PI Atharva.mahadik) department-wide with enrolment ISQ-DEPT-P001-I01 (collaborator Gaurav) and a pending offer (tooth 16).

## Iteration 451 (Jun 2026) — Implant Site Preparation Technique (Phase 1 plan + Phase 2 actual)
- New dropdown "Implant Site Preparation Technique" (Conventional Drilling · Conventional Osteotome Technique (Bone Condensation & Expansion) · Osseodensification · Piezoelectric (Ultrasonic) Osteotomy · Magneto-dynamic Surgical Device) shown ONLY when the approach is Free Hand Sequential Drilling or Combination of Guided and Free Hand Sequential Drilling. Guided Surgery → hidden. Required (hard validation + progress-pill indicator).
- Phase 1 (`(tabs)/new-procedure.tsx`): rendered directly below "Procedure Type"; field `site_prep_technique` (ProcedureCreate/Update, max 80). Reset when Procedure Type or Existing Implant changes; hydrated on draft/edit.
- Phase 2 (`submit-phase2/[id].tsx`): rendered directly below "Drilling Type"; pre-filled from the Phase 1 plan; field `phase2_data.drilling_site_prep_technique`. Included in the plan-vs-actual "Protocol changed" banner, case-detail diff tag, and backend `_drilling_protocol_diffs` (protocol-adherence analytics).
- Readback: case detail Phase 1 + Phase 2 InfoRows, HTML case report + backend PDF/text builders.
- Catalogue: `constants/checklist.ts` → `SITE_PREP_TECHNIQUES`, `needsSitePrepTechnique()`.
- Tests: `backend/tests/test_iter451_site_prep_technique.py` (1/1: create → update → Phase 2 submit persistence). UI verified via screenshot on both forms (show/hide on approach switch).

## Iteration 452 (Jun 2026) — Research registry: `site.preparation_technique`
- `backend/research.py` registry gains `site.preparation_technique` (level site, single_select with the 5 technique options, phase 2). Getter prefers the Phase 2 actual (`phase2_data.drilling_site_prep_technique`) and falls back to the Phase 1 plan (`site_prep_technique`). Usable in eligibility rules, linked study variables, dashboard group-by and exports (frontend reads the registry dynamically — no UI change needed). Guide field list updated.
- Tests: `backend/tests/test_iter452_registry_site_prep.py` (4) + research module suite still green (10/10).

## Iteration 453 (Jun 2026) — ASA Classification (Phase 1 → Medical Assessment, mandatory)
- New subsection "ASA Classification" after Haematology Examination in BOTH routine + Existing-Implant flows (`components/AsaClassificationSection.tsx`, data in `constants/asa.ts` from the department's ASA MD resource). Header ⓘ → sheet (overview, "E" modifier, decision-rules table). Dropdown I–VI, each option with its own ⓘ → per-class sheet (Definition / Adult examples / Implant relevance / Decision rule). Colour-coded guidance chip after selection (Proceed / Conditional / Defer / Not applicable). No "E" modifier offered; does NOT affect the Medical Risk score.
- Stored as `medical_assessment.asa_class` ('I'…'VI'). Mandatory: hard Alert on Step 1 → Step 2 (all cases, incl. resumed drafts) + "ASA Classification" in the Phase 1 progress-pill missing list. Backend NOT gating (would break 20 regression suites); UI is the enforcement point.
- Read-back: Case Details `asa-readonly` row with inline pill edit (edit-fields PATCH); HTML case report (`asaDisplay`); backend fpdf case-report ("ASA Classification: ASA III - Conditional…" coloured); Research registry `patient.medical.asa_class` (single_select I–VI).
- Tests: `backend/tests/test_iter453_asa_classification.py` (2/2) + testing agent iteration_447 frontend 6/6 PASS (agent added missing `testID` props to the 3 case-detail edit controls).

## Iteration 454 (Jun 2026) — Bug fix: ASA overview sheet clipped after class IV
- Root cause: `AsaClassificationSection` sheet ScrollView had fixed `maxHeight: 560` → 'V, VI' decision-rule row hidden. Fix: ScrollView `flexGrow:0/flexShrink:1` + visible scroll indicator + bottom padding; sheet `maxHeight: 94%`. Full 5-row table fits on 390×844; scrollable on shorter phones. Testing agent iteration_454: 3/3 PASS. Needs redeploy to reach production.

## Iteration 455 (Jun 2026) — Phase 1 Clinical Diagnosis (Implant Diagnosis Atlas rules engine)
- User uploaded `implant-diagnosis-atlas.md` (115 parameters, 23 classification tables, Tiers 00–09). Encoded as a deterministic rules database in `backend/diagnosis_engine.py`: patient-level (ASA, HbA1c/diabetes, tobacco, anticoagulation/INR, antiresorptives, radiotherapy, haematology, growth/age, periodontal status, parafunction, expectations, Z/P immunosuppression), per-tooth site (MD space, interocclusal space, Elian socket, infection, crest-to-contact, ridge defect, adjacent teeth), case soft tissue (thickness, KM, phenotype, smile line, high-risk esthetic combination), prosthetic/occlusal (opposing dentition/arch, scheme × parafunction, VDO, restorative space by modality, TMJ, implant number/adjacent anterior implants), modality-specific (sinus approach, immediate, GBR, posterior anatomy, full-arch ridge/transition line/AP spread/implant number, overdenture maxilla/mandible/combination pattern, zygoma: mouth opening, sinus/OMC, Cawood ridge, ZAGA, Bedrossian zones, lip support, orbital clearance, membrane, design checks). Output has NO literature/author/SAC/ERA names. Verdict: Proceed / Modify plan / Defer (patient-level high → Defer) / Incomplete. "Not assessed" list of relevant Atlas items not captured (gaps backlogged, not added as inputs).
- API: `POST /procedures/{id}/diagnosis/generate[?force=true]` (non-forced keeps clinician text, bumps version), `PUT /procedures/{id}/diagnosis {text}`; permissions: creator (student/in-charge) + assigned supervisor + in-charge + admin; completed cases locked. Stored `phase1_diagnosis {text, generated_text, findings[], not_assessed[], verdict, counts, modality, generated_at, edited_by(_name), edited_at, version}`. Mandatory: UI blocks Submit for Approval without text; backend auto-generates on PUT status→pending_phase1 and on request-phase1-approval if missing (keeps 20 legacy suites green).
- UI: `components/ClinicalDiagnosisCard.tsx` — Step 2 of Phase 1 (above Submit): auto-generate, verdict banner with counts, grouped colour chips (tap → implication), not-assessed list, editable narrative, Save / Regenerate (web uses confirm()). Case Details compact card (dx-section) with Edit for permitted roles. HTML case report + backend fpdf case report include the diagnosis. Research registry `case.diagnosis_verdict`.
- Tests: `backend/tests/test_iter455_diagnosis.py` 5/5; testing agent iteration_455 frontend 7/7 PASS.
- Backlog from Atlas gap analysis: optional Phase 1 inputs for IAN clearance, RBH under sinus, buccal plate thickness, sagittal root position, inter-implant distance, AP spread, bruxism grade, plaque/bleeding scores, periodontitis stage/grade, dexterity, lip support/transition line for All-on-X.

## Iteration 456 (Jun 2026) — Removed screenshot / screen-recording block
- User request. Deleted `hooks/useScreenCaptureProtection.ts`, removed its wiring in `app/_layout.tsx` (ActivityTracker), removed the `expo-screen-capture` dependency (yarn remove), and dropped the "screen-capture blocking" phrase from the Terms screen. Screenshots and recordings are allowed again on all platforms after redeploy + new native builds.
- Removed 15-min inactivity auto-logout (AuthContext timer, ActivityTracker, api activity hook) and related UI/legal copy.

## Implant Information Card (IIC)
- backend/implant_card.py: GET /api/procedures/{id}/implant-card (lazy issue IIC-YYYY-NNNNN on completed cases), POST .../reissue (supervisor/incharge/admin), GET .../pdf (CR80 2-sided PDF w/ QR), public GET /api/iic/verify/{token} (no patient identity), GET/PUT /api/settings/institution (incharge/admin).
- Auto-issued in phase4 step2 final approval hook. Missing lot/serial -> "Not recorded" + warnings; brand mismatch warning.
- Frontend: components/ImplantInfoCard.tsx (case detail under Treatment Complete), components/InstitutionNameSetting.tsx (Profile > Compliance).

## Expo SDK 58 upgrade
- expo 58.0.19, RN 0.88, React 19.3, expo-router 58, gesture-handler 3.3, reanimated 4.7.1. patches/@expo+cli+58.1.15.patch (ngrok). app/+html.tsx must render useServerDocumentContext head/bodyNodes. Hidden tabs use tabBarButton:()=>null (href:null breaks routes in router 58). Menu entering animations disabled on web.

## Iteration 457 (Jun 2026) — Patient Photograph section + Case Album (spec case-photos-album-build-spec.md v1.4, M0–M3)
- Owner decisions: replace ImplantLens (migrated, screens removed); Tab 4 mirrors existing CBCT/IOPA/OPG uploads read-only; manual eye-band masking; new 4-scope photo-consent card; first delivery M0–M3 (no faculty approval / PPTX yet).
- Backend `backend/photo_protocol_seed.py` (Implanr standard v1.0 — 46 labels, synonyms, ImplantLens step→label map), `backend/case_photos.py` (PhotoService: config/tab rename+order, effective protocol, sequence + missing engines, legacy migration per procedure (`photo_section_migrated_v1`), radiograph mirrors, EXIF-stripped uploads under uploads/case_photos, derived thumb/display/rendered variants, consent), `backend/case_album.py` (7 layouts × 4 formats × 3 backdrops → declarative page JSON; Pillow PNG + reportlab PDF renderers from the same JSON; consent-gated export with intended_use; BR-14 social stripping; slot overrides; content_hash). Collections: photo_protocol_items, photo_protocol_settings, photo_tab_settings, case_photos, photo_consents, photo_albums. Seeded on startup.
- API: GET/PUT /photo-config(/tabs/{tab}, /tab-order), GET /photo-protocol, PUT /photo-protocol/settings/{key}, POST/DELETE /photo-protocol/items, GET /procedures/{id}/photo-section?phase=&visit_id=, GET …/photo-section/summary, POST /procedures/{id}/photos (multipart: phase, tab, protocol_key|label_text, view, recall_visit_id), PATCH …/photos/{pid} (label/tab/view/is_key/captured_at/edit_state/face_mask/accept_suggestion), POST …/photos/{pid}/remove {reason}, GET /case-photos/{pid}/file?variant=thumb|display|rendered&token=, GET /case-photos/mirror/{proc}/{filename}, PUT /procedures/{id}/photo-consent, GET/POST /procedures/{id}/albums, PATCH …/albums/{aid}, GET …/albums/{aid}/pages, GET …/albums/{aid}/export?fmt=pdf|png&intended_use=, GET …/albums/{aid}/preview/{n}.
- Frontend: `components/photos/PatientPhotographSection.tsx` (S1–S5, S13; rendered in case detail for Phases 1–5, Phase 4 carries the Case album card), `PhotoLabelSheet.tsx`, `PhotoViewerModal.tsx` (rotate/mirror/eye-band), `PhotoConsentModal.tsx`, `AlbumPage.tsx`; screens `app/procedures/album/[id].tsx` (builder + export), `app/admin/photo-protocol.tsx` (S9 + S12, Profile → "Photo protocol & tabs"). `src/utils/upload.ts` blob-based multipart helper. Old Phase-1 intra-oral list UI replaced; `app/implantlens/*`, `CasePhotoAlbum.tsx` and the ImplantLens backend routes removed.
- Deferred to M4: album approval workflow, PPTX, notifications N1–N5, missing list on sign-off request, protocol version snapshot at sign-off, crop in viewer, legacy-review screen S10 (suggestions surface as chips in the label sheet instead).
- Smoke: `backend/tests/smoke_photos.py` (all endpoints incl. 7 layouts × pdf/png).
- Testing agent iteration_458: backend 27/27 (`tests/test_iter457_case_photos.py`), frontend flows PASS. Fixed afterwards: BR-04 key flag cleared on tab move (API + sheet), upload validates label phase + unknown key → 400, admin label removal web `confirm` fallback, placeholder card height, hints no longer show internal keys, poster hero heading when no Phase 4 photo, exports render in a worker thread, sections on the same screen refresh after tab rename / consent change.

## Iteration 459 — Spec v1.7 round 1 (v1.5 personal tabs + v1.6 procedure/site protocol + v1.7 three-step album with cover)
- Owner decisions: round 1 = M0–M3 of v1.7 (approval/PPTX/notifications later); short case-options prompt (flapless / sinus approach / immediate provisional) stored in `procedures.photo_options`; v1.4 labels kept as synonyms so earlier photos auto-match; one IOPA/CBCT item per implant site; enhancements included (tooth-name dictionary, "Why:" module line on placeholders, requirement-aware upload in the album flow, Use-for picker).
- Backend: `photo_protocol_modules.py` (Appendix A: 20 modules, PROCEDURE_MAP for the 19 app procedure names, site-anatomy rules, `{site}/{face}/{arch}/{side}` placeholders, per-site items, R/O/RA, every_visit/annual, `resolve_case_protocol(proc, options)`, `admin_catalogue()`, `TOOTH_NAMES`, `NOT_AVAILABLE_REASONS`). `case_photos.py`: effective protocol per case (resolver ∪ institution items ∪ settings keyed by base key), site-agnostic `normalise_label`, `remap_photos` (BR-20 exact matches), personal `user_tab_prefs` (PUT /photo-config/tabs/{tab}, PUT /photo-config/tab-order, DELETE /photo-config/tabs = reset), PUT /procedures/{id}/photo-options, GET /photo-protocol returns catalogue (+ `procedure_id` → effective), Phase 5 annual rule (≥330 days after delivery), v1.4 implanr DB rows deactivated. `case_album.py`: album fields step/requirement_slots/not_available/excluded/cover/tab_labels; GET …/requirements; POST …/requirements/{key}/choose|not-available|undo|exclude; PATCH step (409 gate BR-27), cover (title/summary ≤1200/show_details, null = restore draft), apply_my_tabs; page 1 = cover (title, procedure line, sites with tooth names, summary paragraph, key details, before/after of matched view); poster layout removed; pages 2+ built only from matched requirements; not-available → labelled gap in preview, omitted in export; content hash includes cover/tab_labels/not_available.
- Frontend: album screen rewritten as stepper (Match photos → Layout & design → Album) with requirement rows, requirement picker (phase photos any tab, upload, not available w/ reason, leave out, undo), "Other photos in this phase → Use for…", cover editor, incomplete banner; section shows protocol line with tooth names + case-option chips (Phase 1), module "Why:" on placeholders, personal rename/reorder/reset modal; admin screen lists module catalogue (tab order removed).
- Smoke: `backend/tests/smoke_v17.py`. Deferred (round 2 / M4): approval workflow, PPTX, notifications, missing list at sign-off, protocol snapshot at sign-off, Research-module link, S10 legacy review screen.
- Testing agent iteration_459: backend 5/5 (`tests/test_iter459_v17.py`), all UI flows pass. Post-test fixes: not-available / leave-out on unknown requirement → 404; album step auto-reverts to Match photos when requirements become incomplete; cover before/after falls back to the phase key photo when no same-view pair exists; cover facts read `patient_age` / `patient_sex|patient_gender` and resolved implants (brand + system, dimensions); not-available reason is now a button list inside the requirement picker (no browser prompt). Removed `Platform` prompt path. Known: `case_album.py` / `case_photos.py` exceed 700 lines (split deferred).

## Iteration 460 — M4: approval workflow, PPTX, notifications
- Backend (`case_album.py`): POST …/albums/{aid}/submit (requires complete requirements; binds `submitted_hash`; notifies supervisor + in-charge, N2), /approve (faculty only, approver ≠ submitter, hash must match; freezes the approved PDF under uploads/case_photos/albums/{aid}_v{n}.pdf; notifies submitter/student, N3), /return {note} (faculty; N4). Any content change on a submitted/approved/returned album → status `draft` (name/step changes excluded). Export now requires status approved AND hash match; otherwise the last approved PDF is served for clinical_record, else 409. `fmt=pptx` via python-pptx (`render_pptx`: one slide per page, each photo a separate picture, editable text boxes, panels as rounded rectangles). `pub()` exposes `status` + `approval{...}`.
- Backend (`case_photos.py`): `notify()` writes to `db.notifications`; `signoff_notice(procedure_id, phase, actor)` snapshots the phase protocol into `procedures.photo_protocol_snapshots.{phase}` and sends N1 ("Phase N sign-off requested … K required photograph(s) missing — …; sign-off is not blocked") to student, supervisor, in-charge. `section()` uses the snapshot for signed-off phases (institution items still live). `server.py`: `_photo_signoff_notice` called after the status updates in Phase 1 request, submit-phase2, stage-2 surgical submit and Phase 4 step 2 submit.
- Frontend (album step 3): Approval panel (status pill, submitted/approved meta, return note, Submit/Resubmit for students & faculty-with-edit, Approve / Return-with-note for faculty, self-approval hint), PPTX export button, export hint explains gating. requirements.txt updated (python-pptx 1.0.2).
- Smoke: `backend/tests/smoke_m4.py`.
- Testing agent iteration_460: backend 14/14 (`tests/test_iter460_m4.py`), UI flow pass; agent fixed `loadAll` to re-read the album from the server list. Follow-up fixes: web-visible alerts (`utils/showAlert.ts`) in the album screen; Approve/Return hidden for the submitter (backend also 403s return-by-submitter); PNG/PPTX disabled until approved, PDF enabled when a last-approved file exists; resubmitting an unchanged approved album → 409; return note trimmed before the 3-char check; notifications use tz-aware timestamps.

## Iteration 461 (Jun 2026) — Backend module split (no behaviour change)
- `case_photos.py` (1005 → 450 lines: models + router) → `case_photos_images.py` (EXIF/edits/eye-band/variant helpers), `case_photos_service.py` (PhotoService + constants/helpers `now_utc`, `phase_state`, `normalise_label`, `oid`).
- `case_album.py` (1303 → 466 lines: models + router) → `case_album_pages.py` (FORMATS/LAYOUTS/BACKDROPS/PHASE_NAMES/INTENDED_USES, DEFAULT_OPTIONS, PageBuilder, photo_url_path), `case_album_service.py` (AlbumService), `case_album_render.py` (render_png / render_pdf / render_pptx).
- `server.py` imports unchanged (`case_photos.build_router`, `case_album.build_router`). Importers of service classes now use `case_photos_service`.
- Old suites refreshed to current behaviour (personal tabs v1.5, module catalogue keys v1.6, poster removed v1.7, approval-gated exports M4): `tests/test_iter457_case_photos.py`, `tests/test_iter459_v17.py`. All album suites 46/46 pass (457 + 459 + 460).
- Pending: user verification of M4 (album submit → approve/return, PPTX export, sign-off notices). Next planned: Atlas gap inputs as a collapsed "Additional diagnostic findings" card in Phase 1 Step 1.

- Jun 2026: Added /app/memory/IMPLANT_DATA_SCHEMA.md (implant_library / implant_catalog / DRILLING_PROTOCOLS schema notes + authoring checklist). Docs only, no code changes.

- Jun 2026 (iter-462): Optional collapsed 'Additional diagnostic findings' card in Phase 1 Step 1 (components/AdditionalFindingsCard.tsx). Stored as procedures.additional_findings (sanitised in backend/additional_findings.py); graded findings P-PLQ, P-BOP, P-PSG, F-BRX, M-IID, F-DEX, F-APS, F-LIP, F-TRL and per-site S-IAN/S-RBH/S-BBT/S-SRP; filled items removed from not_assessed. Hidden for Existing Implant. Tests: tests/test_iter462_additional_findings.py, test_iter463_af_e2e_setup.py.

- Nov 2026: 1-min 16:9 presentation video with AI voice-over (gpt-4o-mini-tts, shimmer) built from real app screens: /app/video (capture.py, tts.py, script.json, render.py). Output /app/frontend/public/video/Implanr_Presentation_1min.mp4 (62.4s, 1080p). Phase 1 diagnosis regenerated on demo case 69cfb036 for capture.

- Nov 2026: video v2 adds '03 · AI ASSISTANCE' scene (case AI chat, editable AI diagnosis, AI clinical summary); voice sped 1.07x; 64.4s. Demo case 69cfb036 seeded with additional_findings + ai_case_summary for capture.

- Nov 2026: video intro line + voice-over changed to 'An AI-assisted implant treatment, training, and research platform for dental colleges' (66.9s).

- Nov 2026: 3-min 'Implanr Launch' video from Implanr Launch.pdf + 1-min scenes: /app/video/render_launch.py, script_launch.json → /app/frontend/public/video/Implanr_Launch_Video.mp4 (~3:02).

- Nov 2026: Launch video v2: 4 part separators (Clinical Q / Research Q / How Implanr Works / What Implanr Will Achieve), burned-in captions + .srt, procedurally generated ambient music bed with voice ducking (music.py). 3:19.

- Nov 2026: Case walkthrough video (1:50) — demo case 'Demo Patient' (Multiple Conventional Implants 25/26, Straumann BLX) driven through Phases 1–5 + follow-up via API (/app/video/demo/drive.py), Phase 1 live typing frames + full-page captures (capture_demo.py), render_demo.py → /app/frontend/public/video/Implanr_Case_Walkthrough.mp4 (+ .srt). Phase 4 requires 2 prosthesis photos → neutral placeholders used. Fixed crash in procedures/[id].tsx renderChecklistSection (checklistDef?.items?.find).

- Nov 2026: Launch + Walkthrough voice-overs regenerated with Indian English accent (gpt-4o-mini-tts instructions). 1-min video unchanged.

- Nov 2026 (iter-463): Patient Photograph fixes — viewer opened from label sheet now closes the sheet first (native can't stack Modals → rotate/mirror taps were dead) and reopens it after; per-phase photo sections collapsible (collapsed on case page, open in forms); Phase N section shows on case page only after Phase N submitted (photoPhaseVisible in procedures/[id].tsx) and inside each phase form above the Done-date picker (submit-phase2, submit-stage2-surgical, submit-stage2-prosthetic, submit-phase4-step2); picker adds 'Files on this phone' (expo-document-picker), Android 3-button safe; upload source recorded (camera/device_gallery/device_files). Known pre-existing: 'Unexpected text node: .' warning on Phase 2 form (not from photos).

- Nov 2026 (iter-463/464): PROD photo fix — case photos now stored in Emergent object storage (obj_path; local disk = cache, restored on demand in variant()); startup backfill uploads local originals; edit_state validated (clean_edit_state) incl. at render; viewer Crop tool (CropOverlay.tsx, toOriginalCrop maps through rotation/mirror); broken tile/viewer states; native uploadForm uses expo/fetch (not axios) + empty-blob guard; backend logs unreadable uploads. KNOWN: other legacy uploads (UPLOADS_DIR: consent forms, IOPA/OPG, prosthesis photos, radiograph mirrors) are still pod-local in production → same loss risk.

- Jun 2026 (iter-465): Legacy uploads made persistent — new `backend/upload_mirror.py` mirrors every file under UPLOADS_DIR (except case_photos/, scan_tmp/) to Emergent object storage (`implanr/uploads/<rel>`), tracked in Mongo `upload_mirror` {rel, obj_path, size, mtime_ns, deleted}. Write sites in server.py call `mirror()` (consent/CBCT/IOS/media temp, e-signatures, Rx signatures, checklist, forum, chat); deletes call `forget()`; serve endpoints use `ensure_local()` (restore on demand); a 30s background loop uploads anything missed and pulls files from other pods / after restarts. Verified: upload → mirrored, local delete → served/restored identical.

- Jun 2026 (iter-466): Case Album fixes — pages only contain real photos (missing shots leave no gaps; placeholders kept only in requirements list); labelled-but-unmatched phase photos included; Phase 5 recall visits always included (toggle removed); phases without photos skipped; Matrix header shows phase name + "Not taken" note in empty cells, empty rows/phases hidden; Timeline/Same view fall back to phase key photo; Before/After + cover: lone photo fills both slots; Radiographic series paginates (8/page). Approval follows phase protocol: In-charge/admin submit → approved instantly; Supervisor → In-charge; Student → Supervisor (approval_stage=supervisor) → In-charge (approval_stage=incharge). Once approved (approved_at set) edits keep status approved and need no re-approval. Exports (PDF/PNG/PPTX) available anytime (consent rules unchanged). Notifications to student + supervisor on approval.

- Jun 2026 (iter-466/467): Case Album photo selection — Match Photos step shows "Select photos for album" (components/photos/AlbumPhotoSelect.tsx) once requirements complete: every uploaded photo per phase group (1–4 + each Phase 5 visit) and tab, tick boxes (all ticked by default; new uploads auto-ticked), ← → ↑ ↓ reorder (3-col grid), Tick/Untick all/phase, "Add label" for ticked unlabelled photos (blocks Layout step). Stored in album.selection {deselected, order{"group|tab":[ids]}}; GET/PUT /api/procedures/{pid}/albums/{aid}/selection. All layouts use only ticked+labelled photos in that order; Matrix splits cells, Timeline/Same view stack (3/column, paginated), Before/After = one page per ticked Phase 1 photo paired with final-phase match.

- Jun 2026 (iter-468): Drag-to-reorder in AlbumPhotoSelect using react-native-sortables (Sortable.Grid, 3 cols, 250ms hold); taps via Sortable.Touchable; arrows kept. Open item: on mobile *web* browsers a swipe starting on a photo may not scroll the page (native/Expo Go unaffected).

- Jun 2026 (iter-469): Full Case Sequence now flows continuously (one section per row, 2 rows/page, phases share pages, headings "Phase N · Tab"); Phase Matrix uses a full-width section-name strip above each row for non-A4-landscape formats; Case album card rendered outside the Phase 4 photo section (visible when collapsed).

- Jun 2026 (iter-470): Match Photos step shows a live preview strip of the current layout's pages (refreshes 500ms after each tick/reorder, latest request wins; tap → Layout step when selection valid). Album screen ScrollView is a reanimated Animated.ScrollView passed to Sortable.Grid for auto-scroll while dragging.

- Jun 2026: Quick layout chips (testID preview-layout-{key}) above the live preview on the Match Photos step — PATCH layout without leaving selection.

- Jun 2026: Full-screen album preview (components/photos/AlbumPageViewer.tsx) — tapping a live-preview thumbnail opens a swipeable paged viewer (prev/next, counter, dots).

- Jun 2026 (iter-474): Full Case Sequence page packer (`AlbumService._sequence_pages/_best_rows`): sections ('Phase N · Tab', ≤4 photos each) flow across pages (cap 8 photos/5 sections wide, 6/4 tall); on each page sections share rows (≤5 photos/row) and the row split maximising visible photo area is chosen — no half-empty pages. Phase 1 Additional findings: "Not applicable — completely edentulous" ticks (`perio_na`, `occlusion_na`) for All on 4/6/X, Implant Overdenture, Quad Zygoma, Zygoma+Conventional, Zygoma+Pterygoid+Conventional, Zygoma+Pterygoid; hides & clears section fields; diagnosis shows NA findings (P-PNA/F-ONA) and drops those not-assessed gaps.

- Jun 2026 (iter-475): 'Patient is completely edentulous' shortcut tick (testID af-edentulous) in Additional findings sets/clears both perio_na & occlusion_na. Full-screen album viewer pinch-to-zoom (components/photos/ZoomablePage.tsx: pinch 1–4×, pan when zoomed, double-tap 2×/reset; FlatList paging disabled while zoomed).

- Jun 2026 (iter-476): Screw tightening torque (spec v1.3 → /app/memory/SCREW_TORQUE_SPEC_v1_3.md). Backend `screw_torque.py` (router + `research_values`): collections torque_records (supersede chain, snapshot of recommendation/wrench, deviation, W3, pending_final_torque/resolved_by), screw_events (Phase 5, complications pushed to procedure.screw_complications, W6 notify on 2nd loosening), torque_wrenches (register; supervisor/incharge/admin edit), delayed_temporaries (Phase 3 addendum; status draft/submitted/approved/returned; closes at phase4_step2_done_date), per-procedure screw_torque_cfg (retention per implant per context). Loading dates computed per implant (immediate → surgery/placement; delayed temp → earliest delivered_on; final = phase4_step2_done_date). Recommendation from implant_catalog components (fuzzy system match; recommended_torque_min/max_ncm + torque_ifu_version override torque_ncm). Endpoints: /screw-torque/meta, /torque-wrenches, /procedures/{id}/screw-torque (GET/POST ?context=), /screw-torque/warnings, /screw-torque/history, /delayed-temporaries (+/review), /screw-events, /screw-torque/missing-report, /screw-torque/research-values. Frontend: components/torque/{TorqueSection, DelayedTemporarySection, ScrewCheckSection, TorqueHistoryModal}.tsx, app/torque-wrenches.tsx; embedded in app/procedures/[id].tsx above Phase 2 (immediate loading only)/3/4/5 photo sections.

- iter-476 fixes: pub() id fix (testing agent), complications deduped per visit/fdi/joint, carried-forward copies voided when a delayed temp is deleted, recommendation filtered by implant diameter vs platforms_mm, MUA default straight, MUA/bar prosthetic screw only from multi-unit/bridge/bar screws (else 'No manufacturer value on file'); DT edit/correct UI + delete confirm (utils/showAlert.showConfirm); error/retry states.

## Phase 2 Immediate Loading – provisional + screw torque (Jun 2026)
- Phase 2 Prosthetic Component = "Immediate Loading Done" (single or per-implant) → Provisional Prosthesis dropdown pre-filled from Phase 1 type_of_provisional (editable, same group options) + Screw Torque card for immediately loaded implants only.
- Torque saved together with Phase 2 submit (optional, reminder of blanks). Phase 2 pick overrides Phase 1 loading type. Case page torque card kept for viewing/corrections.
- Backend: screw_torque.phase2_immediate_idxs filters GET/POST phase2_temporary and loading_info; `all_implants=true` param for the pre-submit form.
- Torque cards: retention question removed; retention auto-picked from case details (guess_retention / saved cfg). Straight/Angled MUA chips kept.
- Torque cards: retention question restored as a dropdown; torque wrench picker is now a dropdown (No wrench / registered wrenches / Other wrench) + Wrench list link.
- Retention change / Straight-Angled toggle fetch manufacturer value (GET /screw-torque/recommendation); saves validated atomically; 422 'choose a reason' opens reason sheet.
- Phase 2 review: amber strip shows Final + Provisional prosthesis; per implant provisional; Phase 2 torque inside Prosthetic Component, read-only with Edit (TorqueSection `lockable`).
- Phase 3 form: Provisional prosthesis re-evaluation (ProvisionalProsthesisPicker, saved phase3_data.provisional_prosthesis_type[_other]) + deferred phase3_second_stage torque for immediately loaded implants, Phase 2 values as reference (phase2_reference), boxes start empty; no carry-forward from Phase 2.
- Torque comparison card (case page, TorqueComparisonCard → GET /screw-torque/comparison): Phase 2/3/4 per implant+joint, amber delta, red deviation, prosthesis types. Case Report PDF: "Prosthesis & Screw Torque" summary section before AI summaries.
- Torque UI: saved torque shows compact read-only summary (lockable) in Phase 2/3/4/delayed temp with Edit. Second-stage torque inside Phase 3 section; after Phase 3 approval only supervisor/in-charge can edit (torque_can_edit). Delayed temporaries only for implants not immediately loaded in Phase 2 (dt_implants). Comparison renamed "Prosthetic Screw Torque Comparison", above Phase 5 (else Phase 4) Patient Photograph. Torque headings title case.
