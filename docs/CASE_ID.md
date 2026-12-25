# Implanr Case ID

Every case has one permanent number, `procedure.case_number`. The college's own
number, `procedure.registration_number`, is typed by the user and is separate.

## Rules

| Topic | Rule |
| --- | --- |
| What gets a number | Each case (a patient with three cases has three Case IDs). |
| When | On creation, drafts included. All three creation routes call `_case_numbers.stamp()`. |
| Change or reuse | Never. No API accepts `case_number`. A deleted case leaves a gap. |
| Implanr default | `IMP-2026-000123`: one count for all colleges, from 1 each January (IST). |
| College's own format | `<PREFIX>[-YEAR]-<number>`: own count per prefix, and per year if the year is shown. |
| Who sets it | The college admin (`is_admin`). The In-Charge can see it. Every change is in the audit log. |
| Which cases | Cases created after the change. Existing cases keep their number. |
| Prefix | 2 to 10 letters or digits, first a letter. `IMP`, `IMPLANR` and `IIC` are reserved. Belongs to one organization (`case_id_prefixes`). |
| Next number | Can be moved forward to continue a paper register, never back. |

## Where it lives

- `backend/case_number.py`: rules, counters, older cases, settings API, search, and
  the text filter for AI requests. Unit and API tests: `tests/test_case_number_dec2026.py`.
- `GET / PUT /api/organizations/me/case-id-format`, and `POST …/check`, which saves nothing.
- `counters` (`case_id:<implanr or org id>:<prefix>:<year or all>`), `case_id_prefixes`,
  `organizations.case_id_format`, and the unique index `case_number_unique`.
- App: `app/admin/case-id.tsx` (Profile → Case ID format), `utils/caseId.ts`.

## Going live

At the first start the server creates the unique index and numbers the existing
cases, oldest first, with the Implanr format of the year each was created. One
server process does this. Cases saved by an older server during the update are
numbered when they are opened, or within six hours.

## Where each number may appear

| Place | Registration number | Case ID |
| --- | --- | --- |
| Case screen, My Cases, Archived, search, Maintenance, referrals, staff pages | Yes | Yes |
| Case report, procedure report, termination summary, completion badge | Yes (not on the badge) | Yes |
| Case presentations | Only if the user turns it on | Yes |
| Photo album | No | Yes, but not for social media |
| Logbook of a PG or supervisor, research export | No | Yes |
| Requests to the AI service | No (replaced with the Case ID) | Yes |
| Anonymous forum share | No | No |
| Lab slip and lab email | Yes | No (unchanged) |

`GET /procedures?q=` finds a Case ID from its start ("IMP-2026-0001") or by the
running number alone ("123"). A two-digit number such as 26 is still a tooth
number first: it does not match every case of 2026. The short ID printed on
completed cases before this change (`IMP4F2A`) is still found.
