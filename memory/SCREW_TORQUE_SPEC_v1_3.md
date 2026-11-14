# Implanr — Prosthetic Screw Tightening Torque: Recording, Manufacturer Recommendation, Soft Warnings and Phase 5 Screw Log — Build Specification for an AI Coding Agent

| | |
|---|---|
| Spec version | 1.3 (replaces 1.2) |
| Date | 2026-11-14 |
| Product owner | Dr. Abhijit Patil (founder, Implanr) |
| Source of truth | Owner decisions of 14 Nov 2026, four rounds (§3). No prototype exists yet; screens are described in §9 |
| Scope | Record the tightening torque (Ncm) applied to every abutment and prosthetic screw, per implant by FDI number, each time a prosthesis or abutment is seated: Phase 2 (temporary prosthesis, immediate loading), Phase 3 (second stage), Phase 4 Step 2 (final prosthesis) and Phase 5 (recall). Show the manufacturer's recommended torque beside each field, warn softly on deviation, and keep a screw log through maintenance. Add a delayed temporary prosthesis to Phase 3 with its own torque section, and record loading with a temporary prosthesis separately from final loading |
| Build target | **Milestones M0–M4 (v1)**, unless the owner instructs otherwise |

Screen IDs in this spec (T1–T8) are new and have no prototype artboards.

**Changes in 1.3 (owner, 14 Nov 2026):** a **delayed temporary prosthesis sets the loading date**, and the record states specifically that the implant was **loaded with a temporary prosthesis**. The **Phase 4 Step 2 delivery is the final loading** (D14, §5.2 loading fields, §6.11, BR-31–BR-35, AC-41–AC-45). §17 now holds defaults to build to, not blockers.

**Changes in 1.2 (owner, 14 Nov 2026):** Phase 3 today holds only the healing abutment and the temporary prosthesis placed immediately in Phase 2; it has no place for a temporary delivered later. Phase 3 now carries a **"Delayed temporary prosthesis" option that stays active even after Phase 3 is submitted and approved**. Choosing it lists **all temporary prostheses for that implant procedure**, and the chosen temporary gets its own **Screw Torque section** (D13, §5.2 DelayedTemporary, §6.10, BR-26–BR-30, T8, AC-35–AC-40).

**Changes in 1.1 (owner, 14 Nov 2026):** four delivery details are now in v1 — a **"Re-tightened after 10 minutes" tick**, **"New screw used"**, the **torque wrench and its calibration date**, and the **cement** used for cement-retained prostheses (D12, §5.2, §6.9, BR-20–BR-24, T7, AC-26–AC-31). The Phase 3 torque section sits **in place of the Healing Abutment section when a healing abutment is not placed** (D9, BR-19, AC-17, AC-32). **No tolerance** is applied to the manufacturer's value (D10, BR-08). **DIO torque values will be added to the library later by the owner** (D11, §6.2, BR-25, AC-34).

---

## 0. Instructions to the agent (read first)

1. **Inspect the existing Implanr codebase before writing anything.** Find: how implants are stored per case (FDI site, system, platform, `phase2.implant.insertion_torque_ncm`); where the planned final prosthesis is stored in Phase 1 and how Phase 4 Step 1 changes or keeps it; how immediate loading and the temporary prosthesis are recorded in Phase 2 (`phase2.provisional.type`); where abutments, multi-unit abutments (angulation, cuff height) and attachments are selected per implant; **where the implant database holds, or should hold, the manufacturer's recommended tightening torque and at what level** (system, platform, component) — some systems, DIO among them, have no torque values loaded yet (D11); the Phase 3 and Phase 4 step structure; **the Phase 3 Healing Abutment section and how "healing abutment not placed" is recorded**; **the list of temporary prostheses per implant procedure that Phase 2 offers for immediate loading, and how Phase 3 displays that temporary**; how a submitted and approved phase is locked, and whether any add-after-approval pattern already exists; any existing field for the cement used at delivery; **how the loading date is stored and set today (per implant or per case), and how the Research Module's `loading_date` anchor reads it**; Phase 5 recall visits and the complications log; the supervisor release gate; the audit trail; the Research Module's linked-variable registry. Record findings in `docs/torque/00-codebase-map.md`.
2. **Extend, don't fork.** Reuse the implant and component library, case and implant entities, phase steps, supervisor release, complications log and audit trail. Do not add a new framework, database or state library.
3. **Adapt, don't impose.** Entity and field names below are logical. Map them to existing conventions.
4. **One source for recommended torque.** Every recommended value comes from the implant database by component ID. Never hard-code a torque value, never copy one into free text, and never substitute a value from another system or a generic range (BR-06).
5. **The app records; it does not measure.** The value is what the clinician reads off the torque wrench. No wording in the UI may suggest the app measured or verified it.
6. **Work milestone by milestone** (§12). At the end of each milestone run its acceptance tests (§13) and stop for owner review.
7. **When this spec conflicts with the codebase or is ambiguous, stop and ask** — list the question in `docs/torque/questions.md`. The items in §17 are not blockers: each states a default; build to the default and raise the item at the milestone review.
8. Keywords **MUST / SHOULD / MAY** follow RFC 2119.

---

## 1. Product context

Implanr runs each implant case through five phases: 1 Diagnosis and Treatment Planning, 2 Implant Surgery, 3 Healing and Second Stage, 4 Prosthetic Rehabilitation, 5 Maintenance. Insertion torque and ISQ are already recorded per implant in Phase 2.

Whatever the prosthesis — single crown, bridge, overdenture, All on 4, All on 6, quad zygoma — it is held by one or more screws tightened to a torque the manufacturer prescribes. Under-tightening gives low preload and screw loosening; over-tightening risks screw deformation or fracture, and in an immediately loaded implant it can rotate the fixture. Today the applied torque is not recorded anywhere in the case, so loosening at recall cannot be traced back to what was done at delivery.

Existing platform properties this feature MUST respect: role-based access; supervisor release of each phase; immutable, attributed audit trail; structured (coded) fields that the Research Module can read.

## 2. Feature summary

1. **Record** the tightening torque in Ncm for each implant (FDI) whenever an abutment or prosthesis is seated: temporary prosthesis in Phase 2, second-stage components in Phase 3, a delayed temporary prosthesis added in Phase 3 at any time (§6.10), final prosthesis in Phase 4 Step 2.
2. **One or two fields per implant**, decided by how the prosthesis is retained (§6.1). Two fields appear only when a multi-unit abutment is used and the prosthesis is screwed onto it.
3. **Manufacturer's recommended torque** shown beside every field, read from the Implanr implant database for the exact component (§6.2).
4. **Soft warnings with a reason** when the applied torque differs from the recommendation, exceeds the implant's insertion torque, or is left blank (§6.3). Nothing blocks the clinician.
5. **Carry-forward**: a screw deliberately under-tightened at surgery is flagged for final torque at a later phase (§6.4).
6. **Phase 5 screw log**: at each recall, per implant — checked, loose and retightened, replaced, fractured — with the retightening torque (§6.5).
7. **Torque history** per implant in the case record, and linked variables for the Research Module (§6.6, §6.7).
8. **Delivery details** recorded with the torque: re-tightened after 10 minutes, new screw used, the torque wrench and its last calibration date, and the cement for cement-retained prostheses (§6.9).
9. **Loading dates**: a delayed temporary sets the loading date, marked as loaded with a temporary prosthesis; the Phase 4 Step 2 delivery is the final loading (§6.11).

**Core principle:** the recommendation follows the component; the prosthesis type only decides which screw joints exist.

## 3. Locked decisions (owner, 14 Nov 2026)

| # | Decision | Implementation consequence |
|---|---|---|
| D1 | Record the torque in Ncm with which each prosthesis is tightened, **per implant with its FDI number**, and show a suggested value | `TorqueRecord` per screw joint (§5.2); one card per implant on T1–T4 and T8 |
| D2 | Two capture points named by the owner: **Phase 2** for the temporary prosthesis when immediate loading is done, and **Phase 4 Step 2** where the final prosthesis is placed | T1 and T3 |
| D3 | The **final prosthesis is recorded in Phase 1**; it **can be changed in Phase 4 Step 1 or kept** as selected in Phase 1 | T3 reads the *effective* final prosthesis: the Phase 4 Step 1 value if changed, otherwise the Phase 1 value (BR-02) |
| D4 | **Two fields per implant** are acceptable **when a multi-unit abutment is used and the prosthesis is screwed onto the multi-unit abutment**; otherwise one field | Joint matrix (§6.1) |
| D5 | The recommendation is **manufacturer-specific**; the **Implanr database holds this data for every implant system** in it | Lookup by component ID (§6.2); no generic fallback (BR-06) |
| D6 | Deviation gives a **soft warning with a reason** | Warning engine (§6.3); nothing in this feature blocks saving or phase completion (BR-09) |
| D7 | Torque is **also recorded in Phase 3** (delayed temporary prosthesis; multi-unit abutments or abutments placed at second stage) | T2, placed as in D9; delayed temporaries through T8 (D13) |
| D8 | A **Phase 5 retightening log** is in scope | `ScrewEvent`, T4 (§6.5) |
| D9 | In Phase 3 the torque section appears **in place of the Healing Abutment section, when a healing abutment is not placed** | T2 replaces that section per implant (BR-19) |
| D10 | **No tolerance**: any value other than the manufacturer's value, or outside its range, is a deviation | BR-08 |
| D11 | **DIO torque values will be added later** by the owner | The library needs a recommended-torque field and import columns (§6.2); until a value is loaded the screen shows "No manufacturer value on file" (BR-25) |
| D12 | Include in this version: **10-minute retorque tick, new screw, wrench calibration, cement** | New fields and the wrench register (§5.2, §6.9, T7) |
| D13 | Phase 3 keeps a **"Delayed temporary prosthesis" option active even when Phase 3 is submitted and approved**. When it is selected, the app gives a **list of all temporary prostheses for that implant procedure**, then a **Screw Torque section for that temporary prosthesis** | `DelayedTemporary` saved as an addendum to Phase 3 (§6.10, BR-26–BR-30); T8 |
| D14 | A **delayed temporary prosthesis sets the case's loading date**, and the record **states specifically that it was loaded with a temporary prosthesis**. The **Phase 4 Step 2 data is taken as the final loading** | Loading date with a `loaded_with` label, and a separate final loading date (§6.11, BR-31–BR-35) |

## 4. Glossary

| Term | Meaning |
|---|---|
| Tightening torque | The torque, in Ncm, set on the torque wrench when a screw is tightened. The UI label is "Tightening torque (Ncm)" — Ncm is a unit of torque, not force |
| Screw joint | One screwed connection for one implant. An implant has one or two |
| Implant-level joint | The screw that engages the implant: abutment screw, Ti-base or UCLA screw, multi-unit abutment, attachment abutment, or a bar screw seated directly on the implant |
| Abutment-level joint | The prosthetic screw that fixes a prosthesis, temporary cylinder or bar onto a multi-unit abutment |
| Recommended torque | The manufacturer's value (or range) for that component, from the Implanr implant database |
| Deviation | Applied torque outside the recommended value or range |
| Pending final torque | Marker on a joint tightened below the recommendation on purpose, to be brought to the recommended torque later |
| Context | Where the record was made: Phase 2 temporary, Phase 3 second stage, Phase 3 delayed temporary, Phase 4 final delivery, Phase 5 recall |
| Screw event | One Phase 5 finding for one screw joint at one recall visit |
| Re-tightened after 10 minutes | The screw was brought back to the same torque about 10 minutes after first tightening, to recover preload lost to settling |
| Torque wrench register | The account's list of torque wrenches, each with its type and last calibration date |
| Calibration interval | The period after which a wrench's calibration is shown as overdue (default 12 months) |
| Delayed temporary prosthesis | A temporary prosthesis delivered after surgery, not at implant placement — typically at or after second stage, in place of the healing abutment |
| Loading date | The date an implant first carried a prosthesis. Always shown with what it was loaded with |
| Loaded with temporary prosthesis | The label on a loading date set by a temporary prosthesis, immediate (Phase 2) or delayed (Phase 3) |
| Final loading date | The date the final prosthesis was delivered, taken from Phase 4 Step 2 |
| Addendum | An entry added to a phase after it was submitted and approved. It has its own author, date and approval, and leaves the approved record unchanged |

## 5. Data model

Types are logical. Use the codebase's ID type, timestamps and soft-delete convention.

### 5.1 Entity relationships

```
Case 1─* Implant (FDI) 1─* TorqueRecord
TorqueRecord *─1 Component (existing library; abutment, multi-unit abutment, attachment, prosthetic screw)
TorqueRecord 0─1 TorqueRecord (supersedes — re-tightening of the same joint)
RecallVisit 1─* ScrewEvent *─1 Implant        ScrewEvent 0─1 TorqueRecord        ScrewEvent 0─1 Complication (existing)
Account (institution or clinic) 1─* TorqueWrench       TorqueRecord *─0..1 TorqueWrench
Implant 1─* CementRecord
Case 1─* DelayedTemporary *─* Implant        DelayedTemporary 1─* TorqueRecord        DelayedTemporary *─1 TemporaryProsthesisType (existing list)
```

### 5.2 Entities and fields

**TorqueRecord** (one per screw joint per seating event):

- case_id; implant_id (carries the FDI number).
- `context` ∈ {phase2_temporary, phase3_second_stage, phase3_delayed_temporary, phase4_final, phase5_recall}.
- delayed_temporary_id (set when context = phase3_delayed_temporary).
- `prosthesis_stage` ∈ {temporary, final} — which prosthesis was on the implant.
- `joint_level` ∈ {implant_level, abutment_level}.
- `joint_kind` ∈ {abutment_screw, prosthetic_screw_direct, multi_unit_abutment, attachment_abutment, bar_screw, prosthetic_screw_on_mua}. Drives the field label (§6.1).
- component_id (existing library) or component_other_name (≤80) for a component not in the library.
- recommended_min_ncm; recommended_max_ncm (equal when the manufacturer gives one value; both null when none on file); `recommendation_source` ∈ {library, user_entered, none}; library_record_id; library_version. Snapshot at save (BR-07).
- `method` ∈ {torque_wrench, hand_tightened, not_recorded}.
- applied_ncm (integer; required when method = torque_wrench).
- `deviation` ∈ {none, below, above, not_assessed} (derived).
- exceeds_insertion_torque bool (derived; BR-11); insertion_torque_ncm_at_save (snapshot).
- reason_code (§11.2); reason_note (≤300; required when reason = other).
- pending_final_torque bool; resolved_by_record_id (the later record that brought the joint to recommended torque).
- carried_forward bool — true when the joint was not re-tightened at this delivery and the row only displays an earlier record (§6.4).
- supersedes_record_id.
- retorqued_10min bool, nullable (null = not answered).
- new_screw bool, nullable (offered only on the joints in BR-21).
- wrench_id (nullable); wrench_type_at_save; wrench_calibrated_on_at_save (snapshot, BR-22).
- recorded_by; recorded_at; visit date.

**ScrewEvent** (Phase 5): recall_visit_id; implant_id; joint_level; joint_kind; `finding` ∈ {checked_tight, loose_retightened, loose_screw_replaced, screw_fractured, abutment_loose_retightened, prosthesis_removed_and_reseated}; torque_record_id (required for every finding in which a screw was tightened); new_screw bool; complication_id (existing Phase 5 complications log; created for loose, fractured and abutment-loose findings); note (≤300).

**TorqueWrench** (register, one list per institution or clinic): account_id; label (≤60, for example the clinic and a number); manufacturer (≤60, optional); `type` ∈ {toggle, beam, electronic, other}; serial_number (optional); last_calibrated_on (date, nullable); active bool.

**CementRecord** (one per cement-retained implant per seating): case_id; implant_id; `context`; `prosthesis_stage`; `cement_type` (§11.4); cement_other_name (≤80, when Other); product_name (≤80, optional); recorded_by; recorded_at. If the app already stores the cement used at final delivery, reuse that field instead of adding this entity for `phase4_final`.

**DelayedTemporary** (addendum to Phase 3; a case MAY have more than one): case_id; temporary_prosthesis_type_id (the existing per-procedure list, by ID); implant_ids (the implants it sits on); delivered_on (date); retention and component per implant, using the same fields as the Phase 2 temporary; `status` ∈ {draft, submitted, approved, returned}; added_after_phase3_approval bool; note (≤300); recorded_by; recorded_at; approved_by; approved_at.

**Loading fields** (per implant; extend the existing loading-date field or entity, do not add a second one): loading_date; `loaded_with` ∈ {temporary_immediate, temporary_delayed, final}; loading_source (the Phase 2 temporary, the `DelayedTemporary`, or the Phase 4 Step 2 delivery that set it); final_loading_date (date, null until Phase 4 Step 2 delivery is recorded). If the app also keeps a case-level loading date, it is the earliest implant loading date, with that implant's `loaded_with`.

**AuditLog**: use the existing immutable trail (BR-16).

## 6. Engines and flows

### 6.1 Joint matrix — which fields appear for each implant

The fields come from the retention type and the component on that implant, not from the procedure name. The agent MUST map these rows to the app's existing prosthesis and abutment fields.

| Situation on that implant | Fields | Label of field 1 | Label of field 2 |
|---|---|---|---|
| Screw-retained crown, bridge or prosthesis seated directly on the implant (Ti-base, UCLA, screw-retained custom abutment) | 1 | Prosthetic screw | — |
| Cement-retained crown or bridge on a stock or custom abutment | 1 | Abutment screw | — (note under the field: "Crown cemented — no screw torque") |
| Screw-retained on a multi-unit abutment: single, bridge, All on 4, All on 6, All on X, zygomatic, pterygoid | 2 | Multi-unit abutment | Prosthetic screw |
| Overdenture on stud attachments (Locator, ball) | 1 | Attachment abutment | — |
| Overdenture bar on multi-unit abutments | 2 | Multi-unit abutment | Bar screw |
| Overdenture bar seated directly on the implant | 1 | Bar screw | — |
| No screw joint (one-piece implant, friction-fit or conometric retention) | 0 | Row shows "No screw joint" | — |

The same matrix applies to temporary prostheses (temporary abutment or temporary cylinder in place of the definitive part). A case may mix situations; each implant is evaluated on its own.

Not recorded in v1: healing abutments and cover screws, impression copings, scan bodies, verification jigs and try-in screws (hand-tight laboratory steps).

### 6.2 Recommendation engine

1. For each joint, identify the component on that implant from the case record (abutment, multi-unit abutment with its angulation, attachment; for the abutment-level joint, the prosthetic screw that belongs to that multi-unit abutment platform).
2. Read the manufacturer's recommended torque for that component from the Implanr implant database. Where the database holds different values for a temporary and a definitive component, use the one matching `prosthesis_stage`.
3. Show it beside the field as **"Recommended ‹n› Ncm"** (or "‹min›–‹max› Ncm"), with a source line naming manufacturer, system and component.
4. **No value on file** → show "No manufacturer value on file". The field still accepts an entry; `deviation = not_assessed`; the component is added to the missing-torque report for Implanr admins (§6.8).
5. **Component not in the library** (`component_other_name`) → the user MAY type the manufacturer's recommended value; it is shown as "Recommended ‹n› Ncm (entered by user)" and stored with `recommendation_source = user_entered`.
6. The recommended value and its library record and version are stored with the record at save.
7. **Library field and import.** Each component record needs `recommended_torque_min_ncm`, `recommended_torque_max_ncm` and `torque_ifu_version`. Add them if the database lacks them, and add the same three columns to the library import format (for example the DIO import sheet), so the owner can load values later without a code change (D11).

### 6.3 Soft warnings

All warnings are non-blocking. There is no tolerance band: a value is either the manufacturer's value (or inside its range) or a deviation (D10). W1–W4 ask for a reason on a bottom sheet (T5) before the value is saved; choosing a reason always lets the user proceed.

| # | Condition | Message | Reason needed |
|---|---|---|---|
| W1 | applied < recommended_min | "Below the manufacturer's recommended ‹n› Ncm" | Yes |
| W2 | applied > recommended_max | "Above the manufacturer's recommended ‹n› Ncm" | Yes |
| W3 | Context phase2_temporary, implant placed in the same visit, insertion torque recorded, and applied > insertion torque | "Exceeds this implant's insertion torque (‹n› Ncm). The implant may rotate — use counter-torque or reduce the torque" | Yes |
| W4 | Step or phase is being completed and a joint has no record, or method = hand_tightened / not_recorded | "Torque not recorded for FDI ‹n› – ‹joint›" | Yes |
| W5 | T2, T3 or T8 opens and the implant has an unresolved `pending_final_torque` | "FDI ‹n› was tightened to ‹a› Ncm on ‹date›. Recommended ‹n› Ncm" | No (prompt only) |
| W6 | Second `loose_*` or `abutment_loose_retightened` event on the same implant | "Repeated screw loosening at FDI ‹n› — review fit, occlusion and screw" | No (flag only) |
| W7 | The selected torque wrench is past its calibration interval, or has no calibration date | "Calibration overdue — last calibrated ‹date›" or "Calibration date not recorded" | No (hint only) |

W1 and W3 can fire together (for example, torque reduced to stay within the insertion torque); one reason covers both.

### 6.4 Carry-forward of multi-unit abutments and under-tightened joints

- **Multi-unit abutment already in place.** When an implant already has a `multi_unit_abutment` record from an earlier phase and the abutment has not been changed, T2 and T3 show field 1 read-only: "‹a› Ncm · ‹date› · Phase ‹p›", with a switch **"Re-tightened today"**. Switching it on opens the field for a new value and saves a new record that supersedes the old one. Left off, a `carried_forward` row is saved so the delivery record is complete.
- **Changed abutment** (different angulation, cuff height or part) → the field is empty and a new record is required.
- **Pending final torque.** A joint saved with reason `low_primary_stability` (or any W1 reason the user marks "bring to full torque later") gets `pending_final_torque = true`. At the next T2 or T3 the row is highlighted with W5. A later record at or above recommended_min resolves it.

### 6.5 Phase 5 screw log (T4)

At each recall visit, each implant card has a **Screw check** block per joint with one finding:

- **Checked – tight** (no torque record).
- **Loose – retightened** → tightening torque field with the recommendation and the same warnings; "New screw used" switch.
- **Loose – screw replaced** → as above, new_screw = true.
- **Screw fractured** → note; optional torque for the replacement screw.
- **Abutment loose – retightened** (implant-level joint under a cemented or multi-unit restoration).
- **Prosthesis removed and re-seated** (planned maintenance) → torque for each joint re-tightened.

Loose, fractured and abutment-loose findings create or link an entry in the existing Phase 5 complications log; do not build a second complications list. The block is optional at a visit: leaving it untouched records nothing and raises no warning.

### 6.6 Torque history (T6)

In the case record, each implant has a "Screw torque" timeline: date, phase, prosthesis stage, joint, recommended, applied, deviation and reason, recorded by, and Phase 5 events. Read-only; opens from the implant card in any phase.

### 6.7 Research Module variables

Register these as linked variables (implant level), following the existing path convention:

| Path | Type |
|---|---|
| `phase2.provisional.implant_level_torque_ncm`, `phase2.provisional.abutment_level_torque_ncm` | integer, Ncm |
| `phase3.second_stage.implant_level_torque_ncm`, `phase3.second_stage.abutment_level_torque_ncm` | integer, Ncm |
| `phase3.delayed_temporary.type`, `phase3.delayed_temporary.delivered_on` | single select (existing list); date |
| `phase3.delayed_temporary.implant_level_torque_ncm`, `phase3.delayed_temporary.abutment_level_torque_ncm` | integer, Ncm |
| `loading.loaded_with` | single select: temporary prosthesis (immediate), temporary prosthesis (delayed), final prosthesis |
| `loading.final_loading_date` | date; also offered as an anchor event beside the existing `loading_date` |
| `phase4.delivery.implant_level_torque_ncm`, `phase4.delivery.abutment_level_torque_ncm` | integer, Ncm |
| `phase4.delivery.torque_deviation` | single select: none, below, above, not assessed |
| `phase4.delivery.retorqued_10min`, `phase4.delivery.new_screw_used` | yes / no |
| `phase4.delivery.cement_type` | single select (§11.4) |
| `phase4.delivery.wrench_type` | single select: toggle, beam, electronic, other |
| `phase5.recall.screw_finding` | single select (per visit) |
| `phase5.screw_loosening_count`, `phase5.days_to_first_screw_loosening` | derived |

Locked study forms keep their snapshot when a torque record is later corrected, as for other linked variables.

### 6.8 Supervisor view and admin report

- **Supervisor release.** The existing release screen for Phases 2, 3 and 4 lists every torque warning in that phase with its reason. Release is not blocked.
- **Missing-torque report** (Implanr admin console): components used in cases for which the database has no recommended torque, with a count of cases, so the library can be completed.

### 6.9 Delivery details (D12)

All four are optional and none raises a reason-requiring warning.

- **Re-tightened after 10 minutes.** A tick on each joint saved with method = torque wrench, on T1–T4 and T8. "Tick for all screws" at the top of the section sets every editable joint. The re-tightening is to the same torque; no second value is stored.
- **New screw used.** Yes / No on abutment screw, prosthetic screw and bar screw joints, on T3 and T4. Not shown for multi-unit abutment or attachment abutment joints, where the component itself is the threaded part.
- **Torque wrench and calibration.** A "Torque wrench" block at the top of each torque section: pick a wrench from the account's register (T7), or "Other wrench" with type and last calibration date typed for this visit. The block shows the type and the last calibration date; W7 appears when the date is missing or older than the calibration interval. The choice applies to every record saved in that section in that visit and is remembered as that user's default for the next section.
- **Cement.** On cement-retained implants only (final or temporary), a "Cement" block under the abutment screw field: cement type from §11.4 and an optional product name.

### 6.10 Delayed temporary prosthesis in Phase 3 (D13, T8)

Today Phase 3 shows the healing abutment and, where one was placed in Phase 2, the immediate temporary prosthesis. A temporary delivered later has nowhere to go. This flow adds it.

1. **The option.** Phase 3 shows a row **"Delayed temporary prosthesis"** with the action "Add". It is present from the start of Phase 3 and stays usable after Phase 3 is submitted and approved, until the final prosthesis delivery is recorded in Phase 4 Step 2.
2. **Choose the temporary.** Selecting it opens the list of **all temporary prostheses for the case's implant procedure** — the same list Phase 2 offers for immediate loading, referenced by ID. The user picks one.
3. **Implants and date.** The user confirms which implants carry it (all implants of the procedure are preselected; an implant can be deselected) and the delivery date (default today).
4. **Components.** For each implant, the retention and the component under the temporary (temporary abutment, or multi-unit abutment with temporary cylinder), using the Phase 2 temporary's fields. A multi-unit abutment placed now is recorded here.
5. **Screw Torque section.** Implant cards exactly as on T1–T3: fields by the joint matrix (§6.1), manufacturer's recommendation (§6.2), warnings W1, W2, W4, W5 and W7 (§6.3), and the delivery details of §6.9 — wrench, 10-minute tick, and cement for a cemented temporary. W3 does not apply: the implants were not placed in this visit.
6. **Save and approval.** Before Phase 3 is submitted, the delayed temporary is part of Phase 3 and is released with it. After Phase 3 is approved, it is saved as an **addendum**: the approved Phase 3 record is not reopened or changed; the addendum shows under it with its own author and date, and in a Dental College account goes to the supervising faculty for approval. Phase 4 is never held up by a pending addendum.
7. **Loading date.** Saving the delayed temporary sets the loading date of each implant it sits on, marked "Loaded with temporary prosthesis" (§6.11).
8. **Afterwards.** The delayed temporary appears in Phase 3, in the torque history (T6) and in the supervisor's view. A multi-unit abutment recorded here carries forward to T3 (§6.4). "Add another" allows a second delayed temporary, for example a remake.

### 6.11 Loading dates (D14)

Two dates are kept for each implant, and the first always says what the implant was loaded with.

| Event | Loading date | Label shown | Final loading date |
|---|---|---|---|
| Immediate temporary at surgery (Phase 2) | Surgery date, as the app sets it today | "Loaded with temporary prosthesis (immediate)" | — |
| Delayed temporary saved (Phase 3, T8), implant not yet loaded | `delivered_on` of the delayed temporary | "Loaded with temporary prosthesis (delayed)" | — |
| Delayed temporary saved, implant already loaded | Unchanged — the earliest loading stands | Unchanged | — |
| Final prosthesis delivery recorded (Phase 4 Step 2), implant already loaded with a temporary | Unchanged | Unchanged | Phase 4 Step 2 delivery date |
| Final prosthesis delivery recorded, implant never carried a temporary | Phase 4 Step 2 delivery date | "Loaded with final prosthesis" | Phase 4 Step 2 delivery date |

- **Where it shows.** Wherever the app shows a loading date — case summary, Phase 3 entry on T8, Phase 4 Step 2, Phase 5 header, Research Module forms — the date is followed by its label, and the final loading date appears on its own line once recorded: "Loaded with temporary prosthesis (delayed) · 15 Sep 2026" and "Final loading · 10 Dec 2026".
- **Set at save.** The loading date is set when the delayed temporary is saved, whatever its approval status. It follows a later correction of `delivered_on`, and is cleared (or falls back to the next source) only if the delayed temporary is deleted or voided.
- **Research Module.** `loading_date` remains the first-loading anchor and now carries `loading.loaded_with`. `final_loading_date` is added as a second anchor event, so a study can schedule follow-up from first loading or from final loading. When a delayed temporary sets or changes a loading date, schedules anchored on it are recalculated by the Research Module's existing rule for anchor changes; locked forms keep their snapshot.
- **Phase 5.** Recall scheduling is not changed by this spec and keeps the date it runs from today. If that is a loading date, use the final loading date, so that a temporary prosthesis does not start the maintenance schedule (default; §17 item 14).

## 7. Business rules

| ID | Rule |
|---|---|
| BR-01 | Torque is recorded per screw joint per implant. The number and labels of fields follow §6.1. |
| BR-02 | D3: T3 uses the effective final prosthesis — the Phase 4 Step 1 selection if it was changed, otherwise the Phase 1 selection. Changing the prosthesis in Step 1 after torque has been recorded marks existing `phase4_final` records "prosthesis changed" and asks for re-entry; old records stay in the history. |
| BR-03 | D2: T1 appears in Phase 2 only when immediate loading is recorded for at least one implant, and lists only the immediately loaded implants. |
| BR-04 | D4: field 2 (abutment-level) appears only when the implant carries a multi-unit abutment and the prosthesis or bar is screwed onto it. |
| BR-05 | applied_ncm is a whole number from 1 to 80. Anything else is refused as a typing error. This is input validation, not a clinical limit. |
| BR-06 | D5: the recommended value comes only from the implant database record for that component, or from the user for a component outside the library. No generic range, no value from another system, no value computed by the app. |
| BR-07 | The recommended value, source, library record and version are stored with the record at save. A later change to the library never alters a saved record or its deviation status. |
| BR-08 | D10: deviation is assessed only against a recommended value, with no tolerance: below min → `below`; above max → `above`; equal to the value or within the range → `none`; no value → `not_assessed`. |
| BR-09 | D6: no torque warning blocks saving, step completion or phase release. W1–W4 require a reason code; "Other" requires a note. |
| BR-10 | method = hand_tightened or not_recorded stores no applied_ncm and always raises W4 at step completion. |
| BR-11 | W3 applies only in context phase2_temporary, to implants placed in that visit that have an insertion torque on record. It compares with the insertion torque at the time of saving and stores that value. |
| BR-12 | A deliberately low torque may be marked pending final torque; it stays flagged on later delivery screens until a record at or above recommended_min resolves it. It never blocks. |
| BR-13 | Re-tightening a joint creates a new record that supersedes the earlier one; nothing is overwritten. A carried-forward row is not a new tightening and is excluded from Research Module torque variables for that phase. |
| BR-14 | D8: a Phase 5 finding in which a screw was tightened MUST have a torque record; loose, fractured and abutment-loose findings MUST link to the existing complications log. |
| BR-15 | "Copy to implants with the same component" copies the applied value only to joints with the same component_id and the same recommended value; each copied row is still assessed for W1–W3 on its own. |
| BR-16 | Audit: create, correct (with reason, per the existing correction convention), supersede, reason entered, pending flag set and resolved, screw event added or changed. |
| BR-17 | The feature is available to Dental College and Dental Clinic accounts. Where an account has no supervisor step, warnings are shown to the operator only. |
| BR-18 | UI wording: "Manufacturer's recommended torque". The app MUST NOT state or imply that it measured the torque or that the recommendation is Implanr's clinical advice. |
| BR-19 | D9: in Phase 3, T2 takes the place of the Healing Abutment section for each implant on which a healing abutment is recorded as not placed. For an implant with a healing abutment placed, Phase 3 shows the Healing Abutment section and no torque fields. |
| BR-20 | "Re-tightened after 10 minutes" is offered only on joints saved with method = torque_wrench; not on hand-tightened, not-recorded or carried-forward rows. Unticked or unanswered raises no warning. |
| BR-21 | "New screw used" is offered on T3 and T4 for `abutment_screw`, `prosthetic_screw_direct`, `prosthetic_screw_on_mua` and `bar_screw` joints only. Unanswered raises no warning. |
| BR-22 | One wrench selection applies to every torque record saved in a section in one visit. Each record stores the wrench ID with a snapshot of its type and last calibration date; later edits to the register never alter saved records. Selecting a wrench is optional. |
| BR-23 | W7 is a hint only: it asks for no reason and never blocks. The calibration interval is set per account, default 12 months. |
| BR-24 | The Cement block appears only on cement-retained implants, on T1, T2, T3 and T8. It is optional; leaving it blank raises no warning. |
| BR-25 | D11: recommended torque is stored per component with minimum, maximum and the version of the instructions for use. A component with no value behaves as in §6.2 step 4. Loading values later affects new records only (BR-07). |
| BR-26 | D13: the "Delayed temporary prosthesis" option is shown in Phase 3 for every case and stays usable after Phase 3 is submitted and approved. It closes when the final prosthesis delivery is recorded in Phase 4 Step 2. |
| BR-27 | D13: the list offered is every temporary prosthesis defined for the case's implant procedure, taken from the existing list by ID. No second list is created and no name is typed. |
| BR-28 | D13: a delayed temporary always has a Screw Torque section. Its records use context `phase3_delayed_temporary`, `prosthesis_stage = temporary`, and follow §6.1–§6.3 and §6.9. W3 is not evaluated. |
| BR-29 | A delayed temporary added after Phase 3 approval is an addendum. It MUST NOT reopen, edit or invalidate the approved Phase 3 record or its approval. It carries its own author, date, status and audit entries, and in a Dental College account its own supervisor approval. |
| BR-30 | A pending or returned addendum never blocks Phase 4 or Phase 5. A returned addendum can be corrected and resubmitted; an approved one is corrected only by the existing correction-with-reason rule. |
| BR-31 | D14: saving a delayed temporary sets `loading_date` = `delivered_on` and `loaded_with` = temporary_delayed on each implant it sits on that has no loading date. An implant already loaded keeps its earlier date and label. |
| BR-32 | D14: a loading date is never shown or exported without its label. A loading set by a temporary reads "Loaded with temporary prosthesis", with "(immediate)" or "(delayed)". |
| BR-33 | D14: the final loading date is the final prosthesis delivery date recorded in Phase 4 Step 2 and comes from no other source. For an implant with no earlier loading, the same date is also its loading date, labelled "Loaded with final prosthesis". |
| BR-34 | A temporary never sets the final loading date, and the final delivery never overwrites a loading date set by a temporary. |
| BR-35 | Setting, correcting or clearing a loading date or final loading date is audit-logged with its source. Research Module schedules follow the module's existing anchor-change rule; locked forms are not altered. |

## 8. Roles and permissions

| Action | Operator (PG student / clinician) | Supervising faculty | Institution admin | Implanr admin |
|---|---|---|---|---|
| Record torque, choose reasons, add screw events | ✓ (own cases, per existing case access) | ✓ | – | – |
| See torque history | ✓ | ✓ | read-only, per existing access | – |
| See warnings at phase release | – | ✓ | – | – |
| Add a delayed temporary prosthesis in Phase 3, before or after approval | ✓ | ✓ | – | – |
| Approve or return a delayed-temporary addendum | – | ✓ | – | – |
| Correct a saved record after release | per the existing correction-with-reason rule | ✓ | – | – |
| Select a torque wrench; enter "Other wrench" for a visit | ✓ | ✓ | – | – |
| Add or edit wrenches in the register; set the calibration interval | – | ✓ | ✓ (clinic owner in a Dental Clinic account) | – |
| Missing-torque report; edit or import recommended torque in the library | – | – | – | ✓ |

## 9. Screens and flows

### 9.1 Screen list

| ID | Screen | Notes |
|---|---|---|
| T1 | Phase 2 — "Temporary prosthesis – tightening torque" | Section shown when immediate loading = yes (BR-03). One card per immediately loaded implant |
| T2 | Phase 3 — "Second stage – tightening torque" | Sits in the place of the Healing Abutment section, for each implant where a healing abutment is not placed (BR-19): abutment or multi-unit abutment seated at second stage, or the Phase 2 immediate temporary removed and re-seated at review |
| T3 | Phase 4 Step 2 — "Final prosthesis – tightening torque" | One card per implant under the final prosthesis. On saving the delivery, the step shows "Final loading · ‹date›" and, where a temporary was used, the earlier "Loaded with temporary prosthesis" line above it |
| T4 | Phase 5 recall visit — "Screw check" | Per implant, per joint (§6.5) |
| T5 | Reason sheet | Bottom sheet for W1–W4: message, reason list, note, "Bring to full torque later" switch (W1 only) |
| T6 | Torque history | Per implant timeline (§6.6) |
| T7 | Torque wrench register | Account settings: list of wrenches with label, type, serial number, last calibration date, active switch; calibration interval |
| T8 | Phase 3 — "Delayed temporary prosthesis" | Row with "Add", always shown in Phase 3, usable after approval (BR-26). Steps: temporary prosthesis list for the procedure → implants and date → components → Screw Torque section → save. Saved entries list under the row with date, type, implants, status (Draft · Awaiting approval · Approved · Returned) and the line "Loaded with temporary prosthesis (delayed) · ‹date›" |

### 9.2 Implant card (T1–T3 and T8)

- **Section top (once per section):** "Torque wrench" block — selected wrench, type, last calibration date, W7 hint when due; "Tick for all screws: re-tightened after 10 minutes".
- **Header:** FDI number · system, diameter × length · insertion torque (read-only, when recorded) · component on the implant (for example the multi-unit abutment with its angulation and cuff height).
- **Field 1** (and **Field 2** when BR-04 applies): joint label; "Recommended ‹n› Ncm" with the source line; numeric input with the unit "Ncm"; method selector (Torque wrench · Hand-tightened · Not recorded), default Torque wrench.
- **Under each field:** "Re-tightened after 10 minutes" tick (torque wrench entries only); "New screw used" Yes / No (T3 and T4, joints in BR-21).
- **Cement block** (cement-retained implants only): cement type, product name.
- **States:** empty; within recommendation (neutral tick); deviation (amber, reason shown under the field); carried forward (read-only with "Re-tightened today"); pending final torque (highlight with W5); no manufacturer value.
- **Full-arch helper:** "Copy to implants with the same component" (BR-15).
- Implants are ordered by FDI quadrant sequence, as elsewhere in the app.

### 9.3 Main flows

- **F1 Immediate loading.** Phase 2 → implants placed, insertion torque recorded → T1 → supervisor release shows warnings.
- **F2 Second stage.** Phase 3 → T2 (new components, or carried-forward multi-unit abutments).
- **F3 Final delivery.** Phase 4 Step 1 (prosthesis kept or changed) → Step 2 → T3 → release.
- **F4 Recall.** Phase 5 visit → T4 → complication linked → T6 updated.
- **F5 Delayed temporary.** Phase 3 (open, or already approved) → "Delayed temporary prosthesis" → pick from the procedure's list → implants, date, components → Screw Torque section → save → addendum approval when Phase 3 was already approved.

## 10. Notifications

| # | Trigger | To | Content |
|---|---|---|---|
| N1 | Phase submitted for release with torque warnings | Supervising faculty | Count of warnings, in the existing release notification |
| N2 | W6 repeated loosening | Supervising faculty; operator | FDI, dates of the events |
| N3 | Delayed-temporary addendum submitted after Phase 3 approval | Supervising faculty | Case, temporary type, implants, count of torque warnings |
| N4 | Addendum approved or returned | Operator | Status; reason if returned |

In-app, using the existing service. No new patient-facing notification.

## 11. Seed data

### 11.1 Recommended torque

None is seeded by this spec. All values come from the implant database (D5). The owner will load DIO torque values later through the library import (D11); until then DIO components show "No manufacturer value on file". Test fixtures use a **test library** with invented values so that no real manufacturer value is asserted in code or tests.

### 11.2 Reason codes

| Code | Label | Offered for |
|---|---|---|
| low_primary_stability | Insertion torque or primary stability too low for full torque | W1, W3 |
| temporary_reduced | Temporary prosthesis – torque reduced on purpose | W1 |
| hand_tightened | Hand-tightened – no torque wrench used | W4 |
| wrench_unavailable | Torque wrench or matching driver not available | W1, W4 |
| access_limited | Limited access or angulated screw channel | W1, W4 |
| screw_or_driver_damaged | Screw or driver damaged | W1, W2, W4 |
| patient_discomfort | Patient discomfort | W1 |
| supervisor_instruction | As instructed by the supervising faculty | W1, W2, W3 |
| not_applicable | No torque applicable to this joint | W4 |
| other | Other (note required) | all |

### 11.3 Test fixtures

Test library (invented): TestSys abutment/Ti-base screw 30 Ncm; TestSys straight multi-unit abutment 30 Ncm; TestSys angled multi-unit abutment 20 Ncm; TestSys prosthetic screw on multi-unit abutment 15 Ncm; TestSys stud attachment 25 Ncm; one component with no value.

- **Fixture A — IMP-2026-0142** (existing): single implant FDI 36, two-stage, delayed loading, screw-retained monolithic zirconia on Ti-base. Expected: no T1; T3 has one card with one field "Prosthetic screw", recommended 30.
- **Fixture B — All on 4, mandible, immediate loading:** FDI 32 and 42 with straight multi-unit abutments, FDI 35 and 45 with angled multi-unit abutments; insertion torque 45, 25, 40, 35 Ncm for 32, 42, 35, 45. Expected: T1 has four cards with two fields each; at FDI 42, entering 30 for the multi-unit abutment raises W3; entering 25 raises W1, and with reason `low_primary_stability` sets pending final torque; T3 later shows W5 at FDI 42 and the other three multi-unit abutments carried forward.
- **Fixture C — Overdenture, FDI 33 and 43, stud attachments, two-stage:** T3 has two cards with one field "Attachment abutment", recommended 25.
- **Fixture D — Cement-retained crown, FDI 11**, abutment from the component with no value: one field "Abutment screw", "No manufacturer value on file", entry accepted, component in the missing-torque report; Cement block shown.
- **Fixture E — Wrench register:** "W-01", toggle, last calibrated 2026-08-01; "W-02", beam, last calibrated 2025-06-10 (overdue at the default interval); "W-03", electronic, no calibration date.
- **Fixture F — Phase 3:** a two-stage case with FDI 36 (healing abutment placed) and FDI 46 (healing abutment not placed; definitive abutment for a cement-retained crown seated at second stage). Expected: FDI 36 shows the Healing Abutment section; FDI 46 shows T2 in its place. Phase 3 is then submitted and approved. Later a delayed screw-retained temporary crown on a temporary abutment (TestSys abutment/Ti-base screw, 30 Ncm) is added at FDI 36 through T8. Dates: surgery 2026-06-01; delayed temporary delivered 2026-09-15; final prostheses for FDI 36 and 46 delivered in Phase 4 Step 2 on 2026-12-10.

### 11.4 Enumerations

Cement type: Temporary cement – zinc oxide, non-eugenol · Temporary cement – zinc oxide eugenol · Temporary cement – resin-based · Zinc phosphate · Zinc polycarboxylate · Glass ionomer · Resin-modified glass ionomer · Self-adhesive resin cement · Adhesive resin cement · Other (typed name).

Torque wrench type: Toggle (break-away or friction) · Beam (spring or deflection) · Electronic or motor-driven · Other.

## 12. Milestones

| Milestone | Scope | Exit criterion |
|---|---|---|
| **M0 Foundation** | Codebase map; `TorqueRecord`; joint matrix; recommendation lookup; library torque fields and import columns; test library and fixtures; audit | Fixtures load; AC-1 to AC-5 and AC-34 pass |
| **M1 Final delivery** | T3, T5, T7; warnings W1, W2, W4, W7; snapshot; supervisor list; retorque tick, new screw, wrench register, cement | AC-6 to AC-12 and AC-26 to AC-31 pass |
| **M2 Phase 2 and Phase 3** | T1, T2 in place of the Healing Abutment section; W3; carry-forward; pending final torque (W5); T8 delayed temporary with addendum approval; loading dates (§6.11); N3, N4 | AC-13 to AC-18, AC-32 and AC-35 to AC-44 pass |
| **M3 Phase 5** | T4; `ScrewEvent`; complications link; W6; N2 | AC-19 to AC-22 pass |
| **M4 History, research, admin** | T6; Research Module variables and the final-loading anchor; missing-torque report | AC-23 to AC-25, AC-33 and AC-45 pass |
| v2 (later) | A 10-minute timer that reminds the operator to re-tighten; calibration-due reminders to the register's keeper; department reports (deviation by operator, loosening by system and prosthesis type); torque values on the printed case summary; connected electronic torque drivers | — |

## 13. Acceptance criteria (Given / When / Then)

**AC-1 One field, direct screw-retained** — Given Fixture A, when T3 opens, then FDI 36 has one field labelled "Prosthetic screw" with "Recommended 30 Ncm" and a source line.

**AC-2 Two fields on multi-unit abutments** — Given Fixture B, then each implant card has "Multi-unit abutment" and "Prosthetic screw" fields; straight abutments show 30, angled show 20, prosthetic screws show 15.

**AC-3 Cement-retained** — Given Fixture D, then FDI 11 has one field "Abutment screw" and the note "Crown cemented — no screw torque".

**AC-4 Overdenture** — Given Fixture C, then each card has one field "Attachment abutment" with 25.

**AC-5 No generic fallback** — Given a component with no value, then the card shows "No manufacturer value on file", no number is suggested, an entry is accepted with deviation `not_assessed`, and the component appears in the missing-torque report.

**AC-6 Effective prosthesis** — Given Phase 1 plans a cement-retained crown and Phase 4 Step 1 changes it to screw-retained on a Ti-base, then T3 shows "Prosthetic screw"; given Step 1 keeps the Phase 1 selection, then T3 follows Phase 1.

**AC-7 Prosthesis changed after entry** — Given torque is saved on T3, when the prosthesis is changed in Step 1, then the saved records are marked "prosthesis changed", T3 asks for re-entry and the old records remain in T6.

**AC-8 Within recommendation** — Given recommended 30, when 30 is entered, then it saves with no warning and deviation `none`.

**AC-9 Below and above** — Given recommended 30, when 25 is entered, then W1 shows and the reason sheet opens; after a reason is chosen the value saves with deviation `below`; entering 35 gives W2 and `above`.

**AC-10 Never blocked** — Given any combination of warnings, then the step can be completed and the phase submitted once reasons are chosen; no warning disables a save or submit control.

**AC-11 Blank at completion** — Given a joint with no entry, when the step is completed, then W4 names the FDI and joint and asks for a reason; "Hand-tightened" stores no value.

**AC-12 Snapshot** — Given a saved record with recommended 30, when the library value changes to 35, then the saved record still shows 30 and deviation `none`; a new record made afterwards uses 35.

**AC-13 Phase 2 visibility** — Given a case without immediate loading, then Phase 2 has no torque section; given immediate loading on some implants only, then T1 lists only those implants.

**AC-14 Insertion torque warning** — Given Fixture B, when 30 is entered for the multi-unit abutment at FDI 42 (insertion torque 25), then W3 shows the insertion torque; when 25 is entered, W3 clears and W1 shows.

**AC-15 Pending final torque** — Given AC-14 saved at 25 with reason `low_primary_stability`, then the joint is marked pending; when T3 opens, FDI 42 is highlighted with W5; saving 30 there resolves the flag and links the two records.

**AC-16 Carry-forward** — Given Fixture B at T3, then the multi-unit abutment fields at FDI 32, 35 and 45 are read-only with value, date and phase, and FDI 42 is shown the same way with W5; switching "Re-tightened today" on accepts a new value and supersedes the earlier record; the prosthetic screw fields are empty.

**AC-17 Phase 3** — Given a two-stage full-arch case where multi-unit abutments are placed at second stage and no healing abutments are placed, then T2 appears in place of the Healing Abutment section, records their torque, and T3 carries them forward.

**AC-18 Copy** — Given Fixture B, when "Copy to implants with the same component" is used on a prosthetic screw value of 15, then all four prosthetic screw fields show 15; the multi-unit abutment value at FDI 32 is not copied to the angled abutments.

**AC-19 Recall – tight** — Given a recall visit, when "Checked – tight" is chosen, then a screw event is saved with no torque record and no complication.

**AC-20 Recall – loose** — When "Loose – retightened" is chosen, then a torque value is required, the recommendation and warnings apply, and an entry appears in the complications log linked to the event.

**AC-21 Repeated loosening** — Given a loosening event at FDI 36 at the 6-month recall, when another is recorded at 12 months, then W6 shows and N2 is sent.

**AC-22 Optional block** — Given a recall visit where the Screw check block is untouched, then nothing is recorded and no warning is raised.

**AC-23 History** — T6 for FDI 42 in Fixture B lists the Phase 2 record (25, below, reason), the Phase 4 record (30, none) and any Phase 5 events in date order.

**AC-24 Research variables** — Given a study with `phase4.delivery.implant_level_torque_ncm` as a linked variable, then the form shows the saved value read-only; a carried-forward row gives no value for that phase.

**AC-25 Audit** — Every create, correction, supersede, reason and screw event has an attributed, time-stamped audit entry.

**AC-26 Retorque tick** — Given a torque-wrench entry on T3, then "Re-tightened after 10 minutes" is offered on that joint and "Tick for all screws" ticks every editable joint; it is not offered on hand-tightened or carried-forward rows; leaving it unticked raises no warning.

**AC-27 New screw** — Given Fixture A at T3, then the "Prosthetic screw" field offers "New screw used" Yes / No; given Fixtures B and C, then it is offered on the prosthetic screw fields and not on the multi-unit abutment or attachment abutment fields; unanswered raises no warning.

**AC-28 Wrench selection** — Given Fixture E, when the operator selects W-01 at the top of T3 and saves two joints, then both records store W-01, toggle and 2026-08-01; the next torque section that user opens has W-01 preselected.

**AC-29 Calibration hint** — Given Fixture E, when W-02 is selected, then "Calibration overdue — last calibrated 10 Jun 2025" shows; when W-03 is selected, "Calibration date not recorded" shows; in both cases values save and no reason is asked.

**AC-30 Wrench snapshot** — Given records saved with W-01, when its calibration date is changed in T7, then the saved records still show 2026-08-01.

**AC-31 Cement** — Given Fixture D, then the card shows a Cement block; choosing a type and typing a product name saves with the delivery and shows in T6; Fixtures A, B and C show no Cement block; leaving it blank raises no warning.

**AC-32 Phase 3 placement** — Given Fixture F, then Phase 3 shows the Healing Abutment section for FDI 36 with no torque fields, and T2 in that section's place for FDI 46 with one field "Abutment screw".

**AC-33 Research variables, delivery details** — Given a study with `phase4.delivery.retorqued_10min`, `new_screw_used`, `cement_type` and `wrench_type` as linked variables, then the form shows the saved values read-only.

**AC-34 Library values loaded later** — Given a component with no torque value and a record saved against it (`not_assessed`), when a value and version are imported for that component, then the saved record is unchanged and the next record for that component shows the recommendation and is assessed against it.

**AC-35 Option always present** — Given a case in Phase 3 that is not yet submitted, then the row "Delayed temporary prosthesis" with "Add" is shown; given Fixture F after Phase 3 is submitted and approved, then the row is still shown and "Add" still works while every other Phase 3 field is read-only.

**AC-36 List by procedure** — Given a case of procedure 2 (Single Conventional Implant – posterior), when "Add" is chosen, then the list shows exactly the temporary prostheses Phase 2 offers for that procedure; given an All on 4 case, the list is that procedure's.

**AC-37 Screw Torque section** — Given Fixture F, when the delayed temporary crown at FDI 36 is chosen with a temporary abutment, then a Screw Torque section shows one card for FDI 36 with one field "Prosthetic screw", "Recommended 30 Ncm", the wrench block and the 10-minute tick; entering 20 raises W1 and asks for a reason; W3 never shows.

**AC-38 Approved record untouched** — Given AC-37 saved after Phase 3 approval, then the approved Phase 3 record, its approval date and approver are unchanged; the delayed temporary shows beneath it as an addendum with its own author and date and the status "Awaiting approval"; the supervising faculty receives N3 and can approve or return it.

**AC-39 Does not block** — Given an addendum awaiting approval or returned, then Phase 4 can be opened, worked on and submitted.

**AC-40 History and closing** — Given an approved delayed temporary, then T6 for FDI 36 lists its torque record under Phase 3 with "Delayed temporary"; given the final prosthesis delivery is recorded in Phase 4 Step 2, then the "Add" action is no longer offered and existing entries stay visible.

**AC-41 Delayed temporary sets the loading date** — Given Fixture F with no loading date on FDI 36, when the delayed temporary delivered on 2026-09-15 is saved, then FDI 36 shows "Loaded with temporary prosthesis (delayed) · 15 Sep 2026" on the T8 entry and in the case summary, its final loading date is empty, and FDI 46 has no loading date.

**AC-42 Final loading from Phase 4 Step 2** — Given AC-41, when the final delivery is recorded in Phase 4 Step 2 on 2026-12-10, then FDI 36 keeps its loading date of 2026-09-15 with the temporary label and gains "Final loading · 10 Dec 2026"; FDI 46 has loading date and final loading date both 2026-12-10, labelled "Loaded with final prosthesis".

**AC-43 Earliest loading stands** — Given Fixture B (immediate temporary at surgery), then each implant reads "Loaded with temporary prosthesis (immediate)" with the surgery date; when a delayed temporary is added later as a remake, the loading dates and labels do not change. A second delayed temporary on an implant never changes its loading date.

**AC-44 Correction and removal** — Given AC-41, when `delivered_on` is corrected to 2026-09-18, then the loading date becomes 2026-09-18 and the change is audit-logged with its reason; when the delayed temporary is deleted before the final delivery, the loading date of FDI 36 is cleared. The loading date does not depend on the addendum being approved.

**AC-45 Research anchors** — Given FDI 36 of Fixture F enrolled in a study anchored on `loading_date`, then its schedule runs from 2026-09-15 and the linked variable `loading.loaded_with` shows "Temporary prosthesis (delayed)"; given a study anchored on `final_loading_date`, then its schedule runs from 2026-12-10; forms locked before either date was set are unchanged.

## 14. Test plan

- Unit: joint matrix for every row of §6.1; recommendation lookup (value, range, none, user-entered, temporary vs definitive); deviation maths at the boundaries; W3 comparison; pending and resolve logic; copy rule.
- Integration: F1–F5 end to end with Fixtures A–F; supervisor release list; complications link; Research Module read and lock snapshot.
- Edge cases: mixed retention in one case; prosthesis changed in Phase 4 Step 1 after entry; multi-unit abutment replaced between phases; implant failed and removed before delivery (no card); insertion torque not recorded (W3 skipped); implant added in a later surgery; library value edited between two visits; component outside the library; offline entry and sync, if the app supports offline.
- Delivery details: retorque tick visibility by method; new-screw visibility by joint kind; wrench default per user, "Other wrench", snapshot after register edit; calibration interval boundary (the day before, on and after the due date); cement block visibility by retention.
- Phase 3: mixed case with some healing abutments placed and some not (BR-19); delayed temporary added before submission, after submission but before approval, and after approval; two delayed temporaries in one case; addendum returned and resubmitted; delayed temporary on some implants only; access tests proving the addendum path cannot edit any other approved Phase 3 field.
- Loading dates: every row of the §6.11 table; delayed temporary on some implants only; two delayed temporaries; `delivered_on` corrected; delayed temporary deleted; final delivery with and without an earlier temporary; no screen or export shows a loading date without its label (BR-32); Research Module schedules on both anchors.
- Wording: no screen says the app measured torque; every recommendation carries its source (BR-18).

## 15. Clinical and compliance notes

- The recommendation is the manufacturer's instruction for use, shown for reference. The clinician decides; the reason list records why a different value was used.
- Manufacturers revise instructions for use. The library MUST keep a version on each torque value so a saved record can show which version it was compared against (BR-07).
- A torque record is part of the clinical record and follows the existing rules for attribution, correction and retention.

## 16. Non-goals (v1)

Measuring torque (the value is read off the wrench and typed in); connected or Bluetooth torque drivers; healing abutments, cover screws, impression copings, scan bodies, verification jigs and try-in screws; removal-torque testing; generic or app-derived torque advice; cement selection guidance; patient-facing display of torque values.

## 17. Defaults to confirm with the owner (build to the default; none blocks the build)

1. **Final delivery step.** T3 sits in Phase 4 Step 2 (final prosthesis placed), reading the prosthesis from Phase 1 or Phase 4 Step 1. Confirm.
2. **Multi-unit abutment at final delivery.** As specified: the earlier value is shown read-only with "Re-tightened today". Alternative: always ask for a fresh value at delivery.
3. **Blank torque at completion.** As specified: soft warning with a reason (W4). Alternative: make the field compulsory.
4. **Delayed temporary — points this spec assumed** (D13 settles where it is recorded):
   - the option closes once the final prosthesis delivery is recorded in Phase 4 Step 2;
   - an addendum made after approval goes to the supervising faculty for its own approval, without reopening Phase 3;
   - more than one delayed temporary can be added to a case.
5. **Calibration interval.** Default 12 months, changeable per account. Confirm the default.
6. **Wrench register.** Kept by supervising faculty and the institution admin (clinic owner in a Dental Clinic account), as specified. Confirm.
7. **Reason list** (§11.2) and **cement list** (§11.4). Confirm, add or remove.
8. **Repeated loosening.** Flag at the second event on the same implant (W6). Confirm the threshold.
9. **W3 scope.** Applied to both joints on an immediately loaded implant. Confirm, or limit it to the implant-level joint.
10. **Not included, for decision:** screw-access closure material; a tick for excess-cement check after cementation.
11. **Printed outputs.** Should torque values appear on the case summary PDF or the case album?
12. **Dental Clinic accounts.** Same feature, without the supervisor list (BR-17). Confirm.
13. **Prototype.** Should screens T1–T8 be prototyped for owner review before M1?
14. **Loading dates — points this spec assumed** (D14 settles the rule):
   - the loading date is kept per implant, and a case-level date is the earliest of them;
   - an immediate temporary from Phase 2 carries the same label, "Loaded with temporary prosthesis (immediate)";
   - existing studies anchored on `loading_date` keep that anchor (first loading); `final_loading_date` is offered as a new anchor for new studies;
   - Phase 5 recalls run from the final loading date, not from loading with a temporary.
