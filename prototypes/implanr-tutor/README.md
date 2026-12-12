# Implanr Tutor — reference prototype (spec v2.1)

This is a stand-alone reference implementation of the Implanr AI Agent's Student & Tutor mode for Phases 1–5. It is **not** production code and is not wired into the app. Read `docs/ai-agent/AI_AGENT_DEVELOPER_HANDOFF.md` first.

All cases and outcomes are synthetic. Rule thresholds are drafts for faculty approval.

## Run

```bash
cd prototypes/implanr-tutor
python3 build.py     # concatenates src/ into index.html
open index.html      # or any static server
```

When the page is opened locally, these work: the case records, per-phase decision forms with commit-first, the five rulebooks (editable, versioned), the evidence library and superseded register, additional data, the tutor switch, and the knowledge base (manual items, patterns, learned cases).

These need the claude.ai live copy (https://claude.ai/artifact/VNpwfpjC1KF6iKvbZKzvUc) because they call Claude and the viewer's PubMed connector: the tutor run, the knowledge curator, and the literature watch.

## Test the rule engine

```bash
node test.js
```

This prints the rule results for the 15 reference decisions in spec Appendix A. The Python port in `backend/tutor/rulebook/` must reproduce them exactly.

## Source map

| File | Contents |
|---|---|
| `src/data.js` | `PHASES`, `CASES` (4 longitudinal cases with sample additional data), `RULEBOOK` (36 rules with params and sources), `EVIDENCE` (32 verified entries), `SUPERSEDED`, `KNOWN_KEYS`, `OBJECTIVES`, `CORPUS`, `WATCHLIST` (W01–W13), `PT_FILTER`, `KB_TYPES` |
| `src/rules.js` | `evaluate(phase, case, decision, rulebook, library, additional)`, `summarise`, fixture lookup, label maps |
| `src/app.js` | Views, tutor tools (`const tools = [`), `SYSTEM_PROMPT` v2.1, citation check, hint ladder, faculty review, tutor switch (`tutorState`, `setTutor`, `renderTutorBar`), knowledge base (`searchKB`, `deptPatterns`, `addLearnedCase`, `learnFromSession`, `CURATOR_PROMPT`), literature watch (`runLitCheck`, `TRIAGE_PROMPT`, `approveLit`) |
| `src/template.html` | Page shell and CSS |
| `src/lib.json` | DIO implant library, 92 fixtures (torque values not loaded) |

## What differs from production

- State lives in the browser's `localStorage` (key `implanr-tutor-proto-v3`), not per institution in MongoDB.
- Hint gating, the citation check and the tutor switch rules are enforced in the browser. In production they are enforced server-side.
- There is no redaction, because the data is synthetic.
- The role switch is a toggle, not real authentication.
- The literature check runs on demand through the PubMed connector. Production uses NCBI E-utilities in a weekly server job.
