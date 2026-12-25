# Case continuity (Dec 2026)

A case belongs to its college and department. People are only assigned to it.

## Rules
- `student_id`, `supervisor_id`, `implant_incharge_id` of a **completed** case never change: they are the treating team.
- `procedure.maintenance` = today's Phase 5 team (`clinician`, `incharge`, `pg`, `recall_months`). Missing or departed people are replaced at read time by `resolve_teams`: clinician → treating supervisor → In-Charge → College Admin.
- `procedure.continuity_flags` marks an ongoing case that still needs a PG, Supervisor or In-Charge. `procedure.continuity_history` logs every handover; a new PG on an ongoing case is also added to `transfer_history`.
- **Mark as left** (User Management): In-Charge for PGs and Supervisors, College Admin only for In-Charges. Every ongoing PG case needs a new PG first. The account is disabled at once, on every token.
- `DELETE /users/{id}` is refused (409) for anyone named on a case. Deleting one's own account still works (app-store rule): cases move to the In-Charge's list.
- **Approval of a follow-up**: supervisor only when routine; In-Charge as well when `complication_flags` finds something, or the supervisor ticks "Also send to the In-Charge". A supervisor's own entry is approved by the In-Charge, and an In-Charge's entry by the supervisor.
- Complications: implant not surviving, any implant mobility, soft tissue inflammation, ulceration, swelling, pain, mobile or fractured prosthesis, mobile abutment, no attachment retention. Bleeding on probing alone is routine.
- Recall: 6 months by default, changeable per patient. "Due" from 30 days before to 30 days after the date, then "overdue".

- **Who may change a case** (`_assert_case_change` in `server.py`): for every `/procedures/{id}/...` call that writes, a PG or supervisor must be on the case's team today. People who handed it over, assistants and colleagues who are not on the case get 403. In-Charges, College Admins and nurses keep their existing rules.
- **Transfer Case**: an offer not answered in 48 hours expires by itself (checked every 30 minutes and on a new request), and whoever started it can cancel it until then. Approval goes by who is named on the case, so an In-Charge can hold the Supervisor's place. When a PG who created the case hands it on, the creator's rights move too (`original_created_by_*` keeps who created it).
- PGs cannot archive a completed case, because archived cases leave the Maintenance list.
- People marked as left take no user, role or In-Charge seat. Restoring access checks the seats again.

## API (`/api/continuity`)
`GET users/{id}/leaving` · `POST users/{id}/mark-left` · `GET cases/{id}` · `POST cases/{id}/assign` · `GET maintenance?status&q&skip&limit` · `GET my-approvals` (follow-ups waiting for the caller) · `GET logbook/{id|me}` (de-identified CSV)

## Deployment
- No new packages or settings. Deploy the backend before the app; a new app on an older server falls back to the old follow-up rules.
- At startup the server fills in a missing `org_id` / `department_id` on older cases (adds only, never overwrites), then sends each person at most one maintenance summary a week (`maintenance_digests`).

## Tests
`tests/test_case_continuity_unit_dec2026.py` (no database) and `tests/test_case_continuity_api_dec2026.py` (`IMPLANR_LIVE_BASE`, `IMPLANR_LIVE_PW`, local MongoDB).
