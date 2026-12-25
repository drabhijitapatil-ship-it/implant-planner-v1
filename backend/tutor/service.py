"""Implanr Tutor services: rulebooks, evidence, sessions, tutor runs, knowledge base,
learned cases, department patterns and the literature watch (spec v2.1 §5–§20).

All state lives in `tutor_*` collections. Nothing here writes to `procedures`.
"""
from __future__ import annotations

import copy
import json
import logging
import re
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Awaitable, Callable, Dict, List, Optional, Set, Tuple

from . import adapter, checks, engine, library, prompt

log = logging.getLogger("implanr.tutor")

FACULTY_ROLES = {"supervisor", "implant_incharge", "administrator", "super_admin"}
ADMIN_ROLES = {"implant_incharge", "administrator", "super_admin"}
TUTOR_ROLES = {"student"} | FACULTY_ROLES
MIN_RATIONALE = 120
MIN_OVERRIDE = 20
KB_TYPES = library.kb_types()
CASE_ID_RE = re.compile(r"\b(?:C\d+|[A-Z][A-Z0-9]{1,9}[-/](?:20\d\d[-/])?\d{3,}|[0-9a-f]{24})\b", re.I)


def now() -> datetime:
    return datetime.now(timezone.utc)


def uid_of(user: Dict[str, Any]) -> str:
    return str(user.get("_id") or user.get("id") or "")


def org_of(user: Dict[str, Any]) -> str:
    return str(user.get("org_id") or "")


class TutorService:
    def __init__(self, db, llm_send: Callable[[str, str, str], Awaitable[str]],
                 redact: Callable[[str, Optional[dict]], str] = lambda t, p: t,
                 track: Callable[[Optional[dict]], None] = lambda p: None):
        self.db = db
        self.llm_send = llm_send
        self.redact = redact
        self.track = track

    # ── counters ─────────────────────────────────────────────────────────
    async def next_id(self, org: str, name: str, prefix: str, width: int = 3) -> str:
        doc = await self.db.tutor_counters.find_one_and_update(
            {"org_id": org, "name": name}, {"$inc": {"seq": 1}}, upsert=True, return_document=True)
        if doc is None or "seq" not in doc:  # mongomock compatibility
            doc = await self.db.tutor_counters.find_one({"org_id": org, "name": name})
        return f"{prefix}{str(doc['seq']).zfill(width)}"

    # ── policy & per-case switch (§18) ───────────────────────────────────
    async def policy(self, org: str) -> Dict[str, Any]:
        d = await self.db.tutor_policies.find_one({"org_id": org}) or {}
        return {"enabled": d.get("enabled", True), "student_can_toggle": d.get("student_can_toggle", True),
                "default_hint_level": int(d.get("default_hint_level", 2)), "literature_auto": d.get("literature_auto", True)}

    async def setting(self, case_id: str) -> Dict[str, Any]:
        d = await self.db.tutor_settings.find_one({"case_id": case_id}) or {}
        return {"on": d.get("on", True), "locked": d.get("locked", False), "hide_rules": d.get("hide_rules", False),
                "set_by_role": d.get("set_by_role"), "set_by_name": d.get("set_by_name"), "set_at": d.get("set_at")}

    async def log_event(self, org: str, case_id: Optional[str], field: str, old: Any, new: Any, user: Dict[str, Any]) -> None:
        await self.db.tutor_setting_events.insert_one({"org_id": org, "case_id": case_id, "field": field, "old": old, "new": new,
                                                       "by": uid_of(user), "by_name": user.get("name"), "role": user.get("role"), "at": now()})

    # ── rulebook (§5) ────────────────────────────────────────────────────
    async def rulebook(self, org: str) -> Dict[str, Any]:
        d = await self.db.tutor_rulebooks.find_one({"org_id": org}, sort=[("seq", -1)])
        if d:
            return {"version": d["version"], "rules": d["rules"]}
        return library.seed_rulebook()

    async def edit_rule(self, org: str, rule_id: str, params: Optional[Dict[str, Any]], enabled: Optional[bool],
                        note: str, user: Dict[str, Any]) -> Dict[str, Any]:
        rb = await self.rulebook(org)
        rules = copy.deepcopy(rb["rules"])
        r = next((x for x in rules if x["id"] == rule_id), None)
        if not r:
            raise KeyError("Unknown rule")
        if enabled is False and r["severity"] == "critical":
            raise ValueError("Critical rules cannot be switched off.")
        if params:
            for k, v in params.items():
                if k not in r["params"]:
                    raise ValueError(f"Unknown parameter {k}.")
                f = engine.num(v)
                if f is None:
                    raise ValueError(f"{k} must be a number.")
                r["params"][k] = int(f) if float(f).is_integer() and isinstance(r["params"][k], int) else f
        if enabled is not None:
            r["enabled"] = bool(enabled)
        last = await self.db.tutor_rulebooks.find_one({"org_id": org}, sort=[("seq", -1)])
        seq = (last or {}).get("seq", 0) + 1
        version = f"{library.RULEBOOK_SEED_VERSION}-org.{seq}"
        await self.db.tutor_rulebooks.insert_one({"org_id": org, "seq": seq, "version": version, "rules": rules,
                                                  "changed_rule": rule_id, "note": note, "created_by": uid_of(user),
                                                  "created_by_name": user.get("name"), "created_at": now()})
        return {"version": version, "rules": rules}

    # ── evidence (§6, §20) ───────────────────────────────────────────────
    async def evidence(self, org: str) -> Tuple[List[Dict[str, Any]], Set[str], List[Dict[str, Any]]]:
        seed = library.seed_evidence()
        added = [e async for e in self.db.tutor_evidence.find({"org_id": org}, {"_id": 0})]
        sup = [s async for s in self.db.tutor_superseded.find({"org_id": org}, {"_id": 0})]
        entries = seed + added
        return entries, {s["id"] for s in sup}, sup

    # ── additional data (§7) ─────────────────────────────────────────────
    async def additional(self, proc: Dict[str, Any], phase: int) -> List[Dict[str, Any]]:
        cid = str(proc["_id"])
        manual = [a async for a in self.db.tutor_additional.find({"case_id": cid, "deleted": {"$ne": True}, "phase": {"$lte": phase}}).sort("recorded_at", 1)]
        items = adapter.app_additional(proc, phase)
        for a in manual:
            items.append({"id": str(a["_id"]), "phase": a["phase"], "label": a["label"], "key": a.get("key"), "value": a["value"],
                          "unit": a.get("unit"), "note": a.get("note"), "site": a.get("site"), "source": a.get("source", "manual"),
                          "measured_or_reported": a.get("measured_or_reported", "measured"),
                          "screen": "Implanr Tutor", "recorded_by_role": a.get("recorded_role"), "manual": True,
                          "recorded_by": a.get("recorded_by")})
        return items

    # ── implant library & torque from the app ───────────────────────────
    async def app_library(self, systems: List[str]) -> Dict[str, Any]:
        fixtures, have = [], {}
        for sysname in {s for s in systems if s}:
            async for x in self.db.implant_library.find({"system": sysname}, {"_id": 0, "brand": 1, "system": 1, "diameter": 1, "length": 1, "note": 1}):
                d, l = engine.num(x.get("diameter")), engine.num(x.get("length"))
                if d is None or l is None:
                    continue
                have[sysname] = True
                fixtures.append({"sys": sysname, "d": d, "l": l, "code": f"{x.get('brand') or ''} {sysname} {engine.js(d)} × {engine.js(l)}".strip(),
                                 "note": x.get("note") or ""})
        return {"mode": "app", "fixtures": fixtures, "fixtures_for_system": have}

    async def torque(self, proc: Dict[str, Any]) -> Tuple[Dict[str, Any], Dict[str, Any]]:
        rec, applied = {}, {}
        async for x in self.db.torque_records.find({"procedure_id": str(proc["_id"]), "context": "phase4_final",
                                                    "superseded_by": None, "voided": {"$ne": True}}).sort("recorded_at", 1):
            fdi = str(x.get("fdi"))
            if x.get("recommended_min_ncm") is not None:
                rec[fdi] = {"min": x.get("recommended_min_ncm"), "max": x.get("recommended_max_ncm"), "text": x.get("recommendation_text")}
            if x.get("applied_ncm") is not None:
                applied[fdi] = x.get("applied_ncm")
        return rec, applied

    async def context(self, proc: Dict[str, Any], phase: int, org: str) -> Dict[str, Any]:
        """Everything a phase view or a run needs, phase-capped."""
        add = await self.additional(proc, phase)
        tq, applied = (await self.torque(proc)) if phase >= 4 else ({}, {})
        sites = adapter.build_sites(proc, phase, add, {"torque": tq})
        rb = await self.rulebook(org)
        systems = [s["planned"]["system"] for s in sites] + [((s.get("p2") or {}).get("placed") or {}).get("system") for s in sites]
        lib = await self.app_library(systems)
        core = self.redact_obj(adapter.build_core(proc, phase, sites), proc)
        for a in add:
            a["value"] = self.redact(str(a["value"]), proc)
            if a.get("note"):
                a["note"] = self.redact(a["note"], proc)
        return {"additional": add, "sites": sites, "rulebook": rb, "library": lib, "applied_torque": applied, "core": core}

    def redact_obj(self, obj: Any, proc: Dict[str, Any]) -> Any:
        """Free text anywhere in the record (a complaint naming the patient) is scrubbed before it is shown or sent."""
        if isinstance(obj, str):
            return self.redact(obj, proc)
        if isinstance(obj, dict):
            return {k: self.redact_obj(v, proc) for k, v in obj.items()}
        if isinstance(obj, list):
            return [self.redact_obj(v, proc) for v in obj]
        return obj

    def run_rules(self, phase: int, ctx: Dict[str, Any], decision: Dict[str, Any], library_override: Optional[Dict[str, Any]] = None) -> List[Dict[str, Any]]:
        lib = library_override or ctx["library"]
        return engine.evaluate_sites(phase, ctx["sites"], decision, ctx["rulebook"], lib, ctx["additional"])

    # ── sessions ─────────────────────────────────────────────────────────
    async def session(self, case_id: str, phase: int) -> Optional[Dict[str, Any]]:
        return await self.db.tutor_sessions.find_one({"case_id": case_id, "phase": phase})

    async def ensure_session(self, proc: Dict[str, Any], phase: int, org: str) -> Dict[str, Any]:
        cid = str(proc["_id"])
        s = await self.session(cid, phase)
        if s:
            return s
        pol = await self.policy(org)
        doc = {"case_id": cid, "phase": phase, "org_id": org,
               "student_id": (phase == 5 and (proc.get("maintenance") or {}).get("pg_id")) or proc.get("student_id"),
               "supervisor_id": proc.get("supervisor_id"), "state": "draft", "allowed_hint_level": pol["default_hint_level"],
               "unlock_answers": False, "needs_faculty": False, "decisions": [], "rule_runs": [], "agent_runs": [],
               "hints": [], "feedback": {}, "review": {}, "created_at": now(), "updated_at": now()}
        try:
            await self.db.tutor_sessions.insert_one(doc)
        except Exception:  # unique-index race
            pass
        return await self.session(cid, phase)

    async def commit(self, proc: Dict[str, Any], phase: int, org: str, raw: Dict[str, Any], rationale: str,
                     user: Dict[str, Any]) -> Dict[str, Any]:
        rationale = (rationale or "").strip()
        if len(rationale) < MIN_RATIONALE:
            raise ValueError(f"Write a rationale of at least {MIN_RATIONALE} characters ({len(rationale)} so far).")
        s = await self.ensure_session(proc, phase, org)
        if s["state"] == "signed":
            raise ValueError("This phase has been signed by faculty; it can no longer be revised.")
        ctx = await self.context(proc, phase, org)
        decision = adapter.clean_decision(phase, raw, [x["fdi"] for x in ctx["sites"]])
        version = len(s["decisions"]) + 1
        results = self.run_rules(phase, ctx, decision)
        await self.db.tutor_sessions.update_one({"_id": s["_id"]}, {
            "$push": {"decisions": {"version": version, "decision": decision, "rationale": rationale[:4000], "committed_at": now(),
                                    "committed_by": uid_of(user)},
                      "rule_runs": {"version": version, "rulebook_version": ctx["rulebook"]["version"], "results": results,
                                    "summary": engine.summarise(results), "at": now()}},
            "$set": {"state": "committed", "updated_at": now()}})
        return {"version": version, "results": results, "summary": engine.summarise(results)}

    # ── knowledge base (§19) ─────────────────────────────────────────────
    async def kb_search(self, org: str, query: str, phase: int, limit: int = 6) -> List[Dict[str, Any]]:
        words = [w for w in re.split(r"[^a-z0-9]+", (query or "").lower()) if len(w) > 2]
        out = []
        async for k in self.db.tutor_knowledge.find({"org_id": org, "status": "approved"}, {"_id": 0}):
            hay = " ".join([k.get("statement", ""), " ".join(k.get("topics") or []), " ".join(k.get("rule_ids") or [])]).lower()
            sc = sum(1 for w in words if w in hay) + (1.5 if k.get("phase") == phase else 0)
            if sc > 1:
                out.append((sc, k))
        out.sort(key=lambda x: -x[0])
        return [{"id": k["id"], "type": KB_TYPES.get(k["type"], k["type"]), "phase": k["phase"], "statement": k["statement"],
                 "evidence": k.get("evidence") or [], "rule_ids": k.get("rule_ids") or [],
                 "learned_from": (k.get("source") or {}).get("role"), "approved_by_faculty": True} for _, k in out[:limit]]

    async def patterns(self, org: str, phase: int) -> List[Dict[str, Any]]:
        tally: Dict[str, Dict[str, Any]] = {}
        async for s in self.db.tutor_sessions.find({"org_id": org, "phase": phase, "rule_runs.0": {"$exists": True}},
                                                   {"rule_runs": 1}):
            runs = s.get("rule_runs") or []
            first, last = runs[0]["results"], runs[-1]["results"]
            seen: Set[str] = set()
            for r in first:
                if r["status"] not in ("fail", "flag", "missing_data") or r["rule_id"] in seen:
                    continue
                seen.add(r["rule_id"])
                t = tally.setdefault(r["rule_id"], {"rule_id": r["rule_id"], "name": r["name"], "first_commit": 0, "fixed_by_final": 0})
                t["first_commit"] += 1
                lr = [x for x in last if x["rule_id"] == r["rule_id"]]
                if lr and all(x["status"] in ("pass", "na") for x in lr):
                    t["fixed_by_final"] += 1
        return sorted(tally.values(), key=lambda x: -x["first_commit"])

    async def similar(self, org: str, case_id: str, phase: int, sites: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
        regions = {s["site"]["region"] for s in sites}
        landmarks = {s["measures"]["landmark"] for s in sites}
        pool = [x async for x in self.db.tutor_learned_cases.find({"org_id": org, "phase": {"$lte": phase}, "case_id": {"$ne": case_id}}, {"_id": 0})]
        if len(pool) < 3:
            return []
        scored = sorted(pool, key=lambda x: -((x.get("region") in regions) * 2 + (x.get("landmark") in landmarks) + (x.get("phase") == phase)))
        return [{"id": x["id"], "phase": x["phase"], "site": x.get("site"), "region": x.get("region_label"), "decision": x.get("decision"),
                 "outcome": x.get("outcome"), "teaching": x.get("teaching")} for x in scored[:5]]

    # ── tutor run (§11) ──────────────────────────────────────────────────
    async def build_pack(self, proc: Dict[str, Any], phase: int, org: str, s: Dict[str, Any]) -> Tuple[Dict[str, Any], List[Dict[str, Any]], Set[str], Dict[str, Any]]:
        ctx = await self.context(proc, phase, org)
        latest = s["decisions"][-1]
        results = s["rule_runs"][-1]["results"]
        entries, sup_ids, _ = await self.evidence(org)
        calls: List[Dict[str, Any]] = []

        def call(name: str, inp: Dict[str, Any], res: Any) -> Any:
            calls.append({"name": name, "input": inp, "result_chars": len(json.dumps(res, default=str)), "at": now().isoformat()})
            return res

        earlier = []
        async for o in self.db.tutor_sessions.find({"case_id": str(proc["_id"]), "phase": {"$lt": phase}}, {"phase": 1, "decisions": 1}):
            if o.get("decisions"):
                earlier.append({"phase": o["phase"], "decision": o["decisions"][-1]["decision"]})
        topics = []
        for r in results:
            if r["status"] not in ("pass", "na") and r["name"] not in topics:
                topics.append(r["name"])
        queries = topics[:6] or [library.phase_guide(phase)[:120]]
        ev: Dict[str, Dict[str, Any]] = {}
        for q in queries:
            for e in library.search_evidence(entries, q, phase, sup_ids, limit=3):
                ev.setdefault(e["id"], e)
        for r in results:  # every source a rule cites, so the tutor can quote it
            for sid in r["sources"]:
                e = library.evidence_by_id(entries, sid)
                if e and sid not in sup_ids and sid not in ev:
                    ev[sid] = library.search_evidence([e], "", phase, sup_ids, limit=1)[0]
        fixtures = []
        for site in ctx["sites"]:
            d = (latest["decision"].get("sites") or {}).get(site["fdi"]) or {}
            sysn = d.get("system") or site["planned"]["system"]
            f = engine.find_fixture(ctx["library"], sysn, d.get("diameter") or site["planned"]["d"], d.get("length") or site["planned"]["l"])
            near = engine.nearest_fixtures(ctx["library"], sysn, d.get("diameter") or site["planned"]["d"] or 0, d.get("length") or site["planned"]["l"] or 0, 5)
            fixtures.append({"site": site["fdi"], "system": sysn, "found": f, "nearest_sizes": [{"d": x["d"], "l": x["l"]} for x in near],
                             "torque_loaded": bool(((site.get("p4") or {}).get("manufacturer_torque")))})
        similar = await self.similar(org, str(proc["_id"]), phase, ctx["sites"])
        kb = await self.kb_search(org, " ".join(topics) + " " + library.phase_guide(phase), phase)
        pats = (await self.patterns(org, phase))[:6]
        rationale = self.redact(latest["rationale"], proc)
        add = [{"cite_as": f"ADD:{a['label']}", "phase": a["phase"], "label": a["label"],
                "value": self.redact(str(a["value"]), proc), "unit": a.get("unit"), "key": a.get("key"),
                "note": self.redact(a.get("note") or "", proc) or None, "site": a.get("site"), "source": a.get("source"),
                "measured_or_reported": a.get("measured_or_reported")} for a in ctx["additional"]]
        pack = {
            "get_case": call("get_case", {"phase": phase}, ctx["core"]),
            "get_additional_data": call("get_additional_data", {"phase": phase}, {"items": add, "known_keys": library.KNOWN_KEYS}),
            "get_student_decision": call("get_student_decision", {}, {
                "phase": phase, "versions": [{"version": d["version"], "decision": d["decision"],
                                              "rationale": self.redact(d["rationale"], proc) if d is latest else self.redact(d["rationale"], proc)[:600]}
                                             for d in s["decisions"]],
                "earlier_phases": earlier,
                "earlier_findings": [{"for_version": r["for_version"], "topics": [f["topic"] for f in (r.get("output") or {}).get("findings", [])]}
                                     for r in s["agent_runs"] if r.get("output")]}),
            "run_rulebook": call("run_rulebook", {"version": latest["version"]}, {"phase": phase, "rulebook_version": s["rule_runs"][-1]["rulebook_version"],
                                                                                    "results": results}),
            "search_evidence": call("search_evidence", {"queries": queries}, {"entries": list(ev.values())}),
            "lookup_fixture": call("lookup_fixture", {}, {"sites": fixtures}),
            "find_similar_cases": call("find_similar_cases", {"phase": phase}, {"learned_from_this_department": similar}),
            "get_learning_objectives": call("get_learning_objectives", {"phase": phase}, {"objectives": library.objectives(phase)}),
            "search_knowledge_base": call("search_knowledge_base", {"phase": phase}, {"items": kb}),
            "get_department_patterns": call("get_department_patterns", {"phase": phase}, {"common_first_attempt_errors": pats}),
        }
        allowed: Set[str] = {r["id"] for r in ctx["rulebook"]["rules"] if r["phase"] == phase} | set(ev.keys()) | {"LIB", "DEPT"}
        allowed |= {a["cite_as"] for a in add} | {x["id"] for x in similar} | {k["id"] for k in kb}
        return pack, calls, allowed, {"results": results, "kb": kb}

    async def ask(self, proc: Dict[str, Any], phase: int, org: str, user: Dict[str, Any]) -> Dict[str, Any]:
        s = await self.session(str(proc["_id"]), phase)
        if not s or not s["decisions"]:
            raise ValueError("Commit a decision for this phase first.")
        latest = s["decisions"][-1]["version"]
        if any(r["for_version"] == latest and not r.get("error") for r in s["agent_runs"]):
            raise ValueError("The tutor has already reviewed this version. Revise and commit a new version to ask again.")
        self.track(proc)
        pack, calls, allowed, extra = await self.build_pack(proc, phase, org, s)
        system = prompt.system_prompt()
        text = prompt.task_text(phase, pack, int(s.get("allowed_hint_level", 2)), revision=bool(s["agent_runs"]))
        run_id = uuid.uuid4().hex[:12]
        sess_key = f"tutor-{proc['_id']}-{phase}-{latest}-{run_id}"
        reply, out, err = "", None, None
        for attempt in range(2):
            reply = await self.llm_send(sess_key, system, text if attempt == 0 else
                                        text + "\n\nYour previous reply could not be read as the required JSON object. Reply with the JSON object only.")
            out = checks.parse_json(reply)
            ok, err = checks.validate_output(out)
            if ok:
                break
        if not out or err:
            run = {"id": run_id, "for_version": latest, "at": now(), "error": "The tutor's reply could not be read. Try again.",
                   "model_id": "claude-sonnet-5", "prompt_version": prompt.PROMPT_VERSION, "tool_calls": calls}
            await self.db.tutor_sessions.update_one({"_id": s["_id"]}, {"$push": {"agent_runs": run}})
            raise RuntimeError(run["error"])
        norm = checks.normalise(out)
        cc = checks.citation_check(norm, allowed)
        sysf = checks.coverage(norm, extra["results"])
        nums = checks.number_check(norm, list(pack.values()))
        for f in norm["findings"]:
            f["text_redacted"] = True
            for k in ("question", "read", "answer"):
                f[k] = self.redact(f[k], proc)
        norm["faculty_note"] = self.redact(norm["faculty_note"], proc)
        norm["summary"] = self.redact(norm["summary"], proc)
        crit = any(r["status"] in ("fail", "missing_data") and r["severity"] == "critical" for r in extra["results"])
        _, _, sup = await self.evidence(org)
        run = {"id": run_id, "for_version": latest, "at": now(), "model_id": "claude-sonnet-5", "prompt_version": prompt.PROMPT_VERSION,
               "evidence_version": f"{library.EVIDENCE_SEED_VERSION}+{len(sup)}s", "rulebook_version": s["rule_runs"][-1]["rulebook_version"],
               "tool_calls": calls, "output": norm, "removed_citations": cc["removed_citations"],
               "withheld_findings": cc["withheld_findings"], "system_findings": sysf, "number_mismatches": nums,
               "additional_items_used": norm["additional_data_used"], "missing_data": norm["missing_data"]}
        await self.db.tutor_sessions.update_one({"_id": s["_id"]}, {"$push": {"agent_runs": run},
                                                                    "$set": {"state": "tutored", "needs_faculty": crit or bool(nums), "updated_at": now()}})
        cited = {c for f in norm["findings"] for c in f["citations"] if c.startswith("K-")}
        for kid in cited:
            await self.db.tutor_knowledge.update_one({"org_id": org, "id": kid}, {"$inc": {"uses": 1}})
        return run

    # ── learned cases and the curator (§19) ──────────────────────────────
    async def add_learned_case(self, proc: Dict[str, Any], phase: int, org: str, s: Dict[str, Any]) -> Dict[str, Any]:
        await self.db.tutor_learned_cases.delete_many({"org_id": org, "case_id": str(proc["_id"]), "phase": phase})
        first, last = s["rule_runs"][0], s["rule_runs"][-1]
        dec = s["decisions"][-1]["decision"]
        schema = {f["key"]: f for f in adapter.decision_schema(phase)}

        def lab(k: str, v: Any) -> str:
            f = schema.get(k) or {}
            for o in f.get("options") or []:
                if o[0] == v:
                    return o[1]
            return engine.js(v) if isinstance(v, (int, float)) else str(v)

        parts = [f"{schema[k]['label']}: {lab(k, v)}" for k, v in dec.items() if k != "sites" and v not in (None, "") and k in schema][:4]
        for fdi, sd in list((dec.get("sites") or {}).items())[:3]:
            vals = [f"{schema[k]['label']} {lab(k, v)}" for k, v in sd.items() if v not in (None, "") and k in schema][:3]
            if vals:
                parts.append(f"{fdi}: " + ", ".join(vals))
        a, b = first["summary"], last["summary"]
        sites = adapter.build_sites(proc, 1, [])
        lid = await self.next_id(org, "learned", "LC-")
        doc = {"org_id": org, "id": lid, "case_id": str(proc["_id"]), "phase": phase, "site": ", ".join(x["fdi"] for x in sites),
               "region": sites[0]["site"]["region"] if sites else None, "region_label": sites[0]["site"]["region_label"] if sites else None,
               "landmark": sites[0]["measures"]["landmark"] if sites else None, "decision": "; ".join(parts),
               "outcome": f"v1 {a['critical']} critical/{a['major']} major → v{len(s['decisions'])} {b['critical']}/{b['major']}; faculty safety {(s.get('review') or {}).get('grades', {}).get('safety') or '—'}/5",
               "teaching": self.redact(((s.get("review") or {}).get("comment") or "")[:240], proc), "signed_at": now()}
        await self.db.tutor_learned_cases.insert_one(dict(doc))
        return doc

    async def curate(self, proc: Dict[str, Any], phase: int, org: str) -> Dict[str, Any]:
        s = await self.session(str(proc["_id"]), phase)
        runs = [r for r in (s or {}).get("agent_runs", []) if r.get("output")]
        if not s or not runs:
            return {"proposed": 0, "note": "Nothing to learn from yet: the tutor has not given feedback in this session."}
        self.track(proc)
        run = runs[-1]
        fb = s.get("feedback") or {}
        rv = s.get("review") or {}
        verdicts = rv.get("verdicts") or {}
        findings = []
        for f in run["output"]["findings"]:
            k = f"{run['id']}:{f['id']}"
            st = (fb.get("student") or {}).get(k) or {}
            fv = verdicts.get(k) or {}
            findings.append({"topic": f["topic"], "severity": f["severity"], "rule_ids": f["rule_ids"], "question": f["question"],
                             "answer": f["answer"], "citations": f["citations"], "faculty_view": fv.get("v", ""),
                             "faculty_note": self.redact(fv.get("note", ""), proc), "student_view": st.get("v", ""),
                             "student_note": self.redact(st.get("note", ""), proc)})
        ctx = await self.context(proc, phase, org)
        entries, sup_ids, _ = await self.evidence(org)
        allowed_ev = [{"id": e["id"], "key_point": e["key"]} for e in entries if phase in (e.get("phases") or []) and e["id"] not in sup_ids]
        rules = [{"id": r["id"], "name": r["name"], "text": library.rule_text(r)} for r in ctx["rulebook"]["rules"] if r["phase"] == phase]
        existing = [{"id": k["id"], "statement": k["statement"]} async for k in self.db.tutor_knowledge.find({"org_id": org, "status": {"$ne": "rejected"}})]
        nonpass = lambda res: [{"rule_id": r["rule_id"], "site": r.get("site"), "name": r["name"], "status": r["status"], "detail": r["detail"]}
                               for r in res if r["status"] not in ("pass", "na")]
        payload = {"phase": phase, "region": [x["site"]["region_label"] for x in ctx["sites"]],
                   "first_decision": s["decisions"][0]["decision"], "final_decision": s["decisions"][-1]["decision"],
                   "rules_first": nonpass(s["rule_runs"][0]["results"]), "rules_final": nonpass(s["rule_runs"][-1]["results"]),
                   "tutor_findings": findings, "faculty_comment": self.redact(rv.get("comment") or "", proc),
                   "faculty_override": self.redact(rv.get("override_reason") or "", proc), "grades": rv.get("grades") or {},
                   "hints_opened": len(s.get("hints") or []), "allowed_evidence": allowed_ev, "rules": rules, "existing_items": existing}
        reply = await self.llm_send(f"tutor-curator-{proc['_id']}-{phase}-{uuid.uuid4().hex[:6]}", prompt.curator_prompt(),
                                    "SESSION\n" + json.dumps(payload, ensure_ascii=False, default=str))
        data = checks.parse_json(reply) or {}
        ev_ids = {e["id"] for e in allowed_ev}
        rule_ids = {r["id"] for r in rules}
        known_nums = checks.numbers_in(payload)
        n = 0
        for it in (data.get("items") or [])[:3]:
            if not isinstance(it, dict) or it.get("type") not in KB_TYPES or not it.get("statement"):
                continue
            st = CASE_ID_RE.sub("", str(it["statement"]))
            st = re.sub(r"\s+([.,;:])", r"\1", re.sub(r"\s{2,}", " ", st)).strip()[:400]
            if any(m not in known_nums for m in re.findall(r"\d+(?:\.\d+)?", st) if float(m) > 5):
                continue  # AC-23: no threshold the session did not supply
            kid = await self.next_id(org, "knowledge", "K-")
            await self.db.tutor_knowledge.insert_one({
                "org_id": org, "id": kid, "type": it["type"], "phase": phase, "topics": [str(t)[:40] for t in (it.get("topics") or [])][:6],
                "statement": st, "why": str(it.get("why") or "")[:300],
                "evidence": [x for x in (it.get("evidence") or []) if x in ev_ids], "rule_ids": [x for x in (it.get("rule_ids") or []) if x in rule_ids],
                "source": {"role": "agent", "from": it.get("derived_from") or "faculty", "case_id": str(proc["_id"]), "phase": phase},
                "status": "proposed", "created_at": now(), "uses": 0})
            n += 1
        note = (f"The knowledge curator proposed {n} item{'s' if n != 1 else ''} from this session for faculty review."
                if n else "The knowledge curator found nothing new worth keeping from this session.")
        await self.db.tutor_sessions.update_one({"_id": s["_id"]}, {"$set": {"learn_note": note}})
        return {"proposed": n, "note": note}

    # ── literature watch (§20) ───────────────────────────────────────────
    async def watchlist(self, org: str) -> List[Dict[str, Any]]:
        d = await self.db.tutor_watch_topics.find_one({"org_id": org})
        return d["topics"] if d and d.get("topics") else library.watchlist_seed()

    async def run_literature(self, org: str, since: str, topic_ids: Optional[List[str]], user: Optional[Dict[str, Any]],
                             client_factory: Callable[[], Any], pubmed_mod: Any) -> Dict[str, Any]:
        topics = [t for t in await self.watchlist(org) if not topic_ids or t["id"] in topic_ids]
        known = {e.get("pmid") for e in (await self.evidence(org))[0] if e.get("pmid")}
        known |= {x["pmid"] async for x in self.db.tutor_lit_seen.find({"org_id": org}, {"pmid": 1})}
        found: Dict[str, str] = {}
        log_lines: List[str] = []
        error = None
        async with client_factory() as client:
            for t in topics:
                try:
                    res = await pubmed_mod.search(client, f"({t['query']}){library.pt_filter()}", since, 5)
                except pubmed_mod.PubMedError as e:
                    error = str(e)
                    log_lines.append(f"{t['topic']}: {e}")
                    break
                ids = [i for i in res["pmids"] if i not in known and i not in found]
                for i in ids:
                    found[i] = t["id"]
                log_lines.append(f"{t['topic']}: {res['total_count']} matches since {since}; {len(ids)} new to the library.")
            arts = []
            if found and not error:
                try:
                    arts = await pubmed_mod.fetch(client, list(found))
                except pubmed_mod.PubMedError as e:
                    error = str(e)
                    log_lines.append(f"Could not fetch details: {e}")
        entries, sup_ids, _ = await self.evidence(org)
        lib = [{"id": e["id"], "year": e.get("year"), "status": "superseded" if e["id"] in sup_ids else e.get("status"),
                "body": e.get("body"), "key_point": e.get("key")} for e in entries]
        rb = await self.rulebook(org)
        rules = [{"id": r["id"], "name": r["name"], "text": library.rule_text(r)} for r in rb["rules"]]
        ev_ids, rule_ids = {x["id"] for x in lib}, {r["id"] for r in rules}
        proposed = dismissed = 0
        tmap = {t["id"]: t for t in topics}
        for i in range(0, len(arts), 6):
            batch = arts[i:i + 6]
            recs = [{"pmid": a["pmid"], "title": a["title"], "journal": a["journal"], "year": a["year"], "types": a["types"],
                     "watched_topic": tmap.get(found.get(a["pmid"]), {}).get("topic"), "abstract": (a.get("abstract") or "")[:1100]} for a in batch]
            try:
                reply = await self.llm_send(f"tutor-lit-{org}-{uuid.uuid4().hex[:6]}", prompt.triage_prompt(),
                                            "LIBRARY\n" + json.dumps(lib, ensure_ascii=False) + "\n\nRULES\n" + json.dumps(rules, ensure_ascii=False)
                                            + "\n\nNEW RECORDS\n" + json.dumps(recs, ensure_ascii=False))
            except Exception as e:  # consent or model error: keep the records unseen so the next run retries them
                log_lines.append(f"Claude could not triage a batch: {getattr(e, 'detail', None) or type(e).__name__}.")
                continue
            data = checks.parse_json(reply) or {}
            for tr in data.get("articles") or []:
                a = next((x for x in batch if x["pmid"] == str(tr.get("pmid"))), None)
                if not a:
                    continue
                await self.db.tutor_lit_seen.update_one({"org_id": org, "pmid": a["pmid"]}, {"$set": {"org_id": org, "pmid": a["pmid"], "at": now()}}, upsert=True)
                if tr.get("relation") == "not_relevant" or tr.get("relevance") == "low":
                    dismissed += 1
                    continue
                lid = await self.next_id(org, "literature", "L-")
                await self.db.tutor_lit_proposals.insert_one({
                    "org_id": org, "id": lid, "pmid": a["pmid"], "doi": a.get("doi") or "", "title": a["title"], "journal": a["journal"],
                    "year": a.get("year"), "types": a.get("types") or [], "cite": pubmed_mod.citation(a), "watch": found.get(a["pmid"]),
                    "triage": {"relevance": tr.get("relevance"), "relation": tr.get("relation"),
                               "affected_entries": [x for x in (tr.get("affected_entries") or []) if x in ev_ids],
                               "affected_rules": [x for x in (tr.get("affected_rules") or []) if x in rule_ids],
                               "key_point": str(tr.get("key_point") or "")[:400], "topics": [str(x)[:40] for x in (tr.get("topics") or [])][:6],
                               "phases": [n for n in (tr.get("phases") or []) if isinstance(n, int) and 1 <= n <= 5],
                               "note": str(tr.get("faculty_note") or "")[:300]},
                    "status": "proposed", "at": now()})
                proposed += 1
        log_lines.append(f"Done: {proposed} for faculty review, {dismissed} dismissed as low relevance.")
        run = {"org_id": org, "at": now(), "since": since, "topics": len(topics), "new_records": len(found), "proposed": proposed,
               "dismissed": dismissed, "error": error, "log": log_lines, "by": uid_of(user) if user else "schedule"}
        await self.db.tutor_lit_runs.insert_one(dict(run))
        run.pop("_id", None)
        return run

    async def approve_literature(self, org: str, lid: str, supersede: List[str], key_point: Optional[str], user: Dict[str, Any]) -> Dict[str, Any]:
        pr = await self.db.tutor_lit_proposals.find_one({"org_id": org, "id": lid})
        if not pr or pr["status"] != "proposed":
            raise KeyError("Proposal not found or already reviewed.")
        if not pr.get("pmid"):
            raise ValueError("A PubMed id is required to add an entry.")
        types = " ".join(pr.get("types") or []).lower()
        kind = ("Guideline" if "guideline" in types else "Consensus" if "consensus" in types else "Meta-analysis" if "meta-analysis" in types
                else "Systematic review" if "systematic review" in types else "RCT" if "randomized" in types else "Article")
        nid = await self.next_id(org, "evidence", "N", 2)
        topic = next((t["topic"] for t in await self.watchlist(org) if t["id"] == pr.get("watch")), None)
        entry = {"org_id": org, "id": nid, "status": "current", "kind": kind, "body": "Literature watch", "year": pr.get("year"),
                 "phases": pr["triage"]["phases"] or [1], "cite": pr["cite"], "doi": pr.get("doi") or "", "pmid": pr["pmid"],
                 "licence": "Abstract open; check full text", "key": (key_point or pr["triage"]["key_point"]).strip()[:400],
                 "topics": pr["triage"]["topics"] + ([topic.lower()] if topic else []), "source": "literature_watch",
                 "from_proposal": lid, "approved_by": uid_of(user), "approved_at": now()}
        await self.db.tutor_evidence.insert_one(dict(entry))
        entries, sup_ids, _ = await self.evidence(org)
        valid = {e["id"] for e in entries}
        for eid in supersede or []:
            if eid in valid and eid not in sup_ids and eid != nid:
                await self.db.tutor_superseded.insert_one({"org_id": org, "id": eid, "by": nid, "at": now(), "by_user": uid_of(user)})
        for rid in pr["triage"]["affected_rules"]:
            await self.db.tutor_rule_review_flags.insert_one({"org_id": org, "flag_id": uuid.uuid4().hex[:10], "rule_id": rid, "evidence_id": nid,
                                                              "pmid": pr["pmid"], "note": pr["triage"]["note"] or entry["key"], "created_at": now(),
                                                              "cleared_by": None, "cleared_at": None})
        await self.db.tutor_lit_proposals.update_one({"_id": pr["_id"]}, {"$set": {"status": "approved", "added_as": nid, "reviewed_by": uid_of(user), "reviewed_at": now()}})
        entry.pop("_id", None)
        return entry


async def literature_loop(svc: TutorService, client_factory, pubmed_mod, interval_seconds: int = 6 * 3600) -> None:
    """Weekly literature watch per institution (spec §20.3). Runs alongside the other start-up loops."""
    import asyncio
    while True:
        try:
            # One worker at a time: a lock document that expires after two hours.
            t = now()
            try:
                await svc.db.tutor_locks.update_one({"_id": "literature", "until": {"$lt": t}}, {"$set": {"until": t + timedelta(hours=2)}}, upsert=True)
            except Exception:
                await asyncio.sleep(interval_seconds)
                continue
            orgs = await svc.db.tutor_policies.distinct("org_id", {"enabled": {"$ne": False}, "literature_auto": {"$ne": False}})
            for org in orgs:
                last = await svc.db.tutor_lit_runs.find_one({"org_id": org, "error": None}, sort=[("at", -1)])
                last_at = (last or {}).get("at")
                if last_at and last_at.tzinfo is None:
                    last_at = last_at.replace(tzinfo=timezone.utc)
                if last_at and now() - last_at < timedelta(days=7):
                    continue
                since = (last_at or now() - timedelta(days=365)).strftime("%Y/%m/%d")
                await svc.run_literature(org, since, None, None, client_factory, pubmed_mod)
        except Exception as e:  # never crash the server loop
            log.warning("Literature watch loop: %s", e)
        await asyncio.sleep(interval_seconds)
