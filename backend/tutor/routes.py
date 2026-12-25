"""HTTP routes for Implanr Tutor, mounted under /api/tutor (spec v2.1).

build_router(db, get_current_user, svc, org_access, org_scope_match, notify=None)
  org_access(proc, user)        — server._assert_procedure_org_access (cross-tenant guard)
  org_scope_match(user)         — server._org_scope_match (procedures visible to an org-wide role)
"""
from __future__ import annotations

import re
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Dict, List, Optional

import httpx
from bson import ObjectId
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from case_continuity import on_followup_team
from case_number import case_label
from . import adapter, checks, engine, library, pubmed
from .service import (ADMIN_ROLES, FACULTY_ROLES, KB_TYPES, MIN_OVERRIDE, TUTOR_ROLES, TutorService, now, org_of, uid_of)


# ── payloads ────────────────────────────────────────────────────────────────
class PolicyIn(BaseModel):
    enabled: Optional[bool] = None
    student_can_toggle: Optional[bool] = None
    default_hint_level: Optional[int] = Field(None, ge=1, le=3)
    literature_auto: Optional[bool] = None


class SettingIn(BaseModel):
    on: Optional[bool] = None
    locked: Optional[bool] = None
    hide_rules: Optional[bool] = None


class CommitIn(BaseModel):
    decision: Dict[str, Any] = {}
    rationale: str = Field("", max_length=4000)


class RevealIn(BaseModel):
    level: int = Field(..., ge=2, le=3)


class FeedbackIn(BaseModel):
    verdict: str = Field(..., max_length=20)  # student: helpful | disagree; faculty: agree | disagree
    note: str = Field("", max_length=600)


class AdditionalIn(BaseModel):
    label: str = Field(..., min_length=1, max_length=120)
    value: str = Field(..., min_length=1, max_length=300)
    key: Optional[str] = Field(None, max_length=60)
    unit: Optional[str] = Field(None, max_length=20)
    note: Optional[str] = Field(None, max_length=300)
    site: Optional[str] = Field(None, max_length=10)
    measured_or_reported: str = Field("measured", max_length=10)


class ReviewIn(BaseModel):
    action: str = Field("save", pattern="^(save|sign|return)$")
    allowed_hint_level: Optional[int] = Field(None, ge=1, le=3)
    unlock_answers: Optional[bool] = None
    grades: Optional[Dict[str, int]] = None
    comment: Optional[str] = Field(None, max_length=2000)
    verdicts: Optional[Dict[str, Dict[str, str]]] = None  # "runId:findingId" → {v: agree|disagree, note}
    override_reason: Optional[str] = Field(None, max_length=1000)


class RuleEditIn(BaseModel):
    params: Optional[Dict[str, Any]] = None
    enabled: Optional[bool] = None
    note: str = Field(..., min_length=3, max_length=300)


class KnowledgeIn(BaseModel):
    type: str
    phase: int = Field(..., ge=1, le=5)
    statement: str = Field(..., min_length=20, max_length=400)
    evidence: List[str] = []
    rule_ids: List[str] = []
    topics: List[str] = []


class KnowledgeAction(BaseModel):
    action: str = Field(..., pattern="^(approve|reject|retire)$")
    statement: Optional[str] = Field(None, min_length=20, max_length=400)


class LitRunIn(BaseModel):
    since: Optional[str] = Field(None, pattern=r"^\d{4}/\d{2}/\d{2}$")
    topic_ids: Optional[List[str]] = None


class LitAction(BaseModel):
    action: str = Field(..., pattern="^(approve|dismiss)$")
    supersede: List[str] = []
    key_point: Optional[str] = Field(None, max_length=400)


class WatchTopicIn(BaseModel):
    topic: str = Field(..., min_length=3, max_length=120)
    query: str = Field(..., min_length=3, max_length=400)


def _clean(doc: Any) -> Any:
    if isinstance(doc, dict):
        return {k: _clean(v) for k, v in doc.items() if k != "_id"}
    if isinstance(doc, list):
        return [_clean(x) for x in doc]
    if isinstance(doc, datetime):
        return doc.isoformat()
    if isinstance(doc, ObjectId):
        return str(doc)
    return doc


def build_router(db, get_current_user, svc: TutorService, org_access: Callable, org_scope_match: Callable,
                 client_factory: Callable[[], Any] = lambda: httpx.AsyncClient(), pubmed_mod: Any = pubmed) -> APIRouter:
    r = APIRouter(prefix="/tutor", tags=["tutor"])

    # ── access ──────────────────────────────────────────────────────────
    def require_role(user: Dict[str, Any]) -> None:
        if user.get("role") not in TUTOR_ROLES and not user.get("is_super_admin"):
            raise HTTPException(status_code=403, detail="Implanr Tutor is for students and faculty in college accounts.")
        if user.get("org_type") == "clinic":
            raise HTTPException(status_code=403, detail="Implanr Tutor is available in college accounts only.")

    def is_admin(user: Dict[str, Any]) -> bool:
        return user.get("role") in ADMIN_ROLES or bool(user.get("is_super_admin"))

    def is_faculty_for(user: Dict[str, Any], proc: Dict[str, Any]) -> bool:
        if is_admin(user):
            return True
        return user.get("role") == "supervisor" and (uid_of(user) in (proc.get("supervisor_id"), proc.get("original_supervisor_id"))
                                                     or on_followup_team(proc, uid_of(user)))

    def is_owner(user: Dict[str, Any], proc: Dict[str, Any], phase: Optional[int] = None) -> bool:
        """The PG learning on this case. A PG who took over the follow-up
        visits works on Phase 5 only and reads the earlier phases."""
        if user.get("role") != "student":
            return False
        return uid_of(user) in (proc.get("student_id"), proc.get("original_student_id")) or (phase in (None, 5) and on_followup_team(proc, uid_of(user)))

    async def load(case_id: str, user: Dict[str, Any]) -> Dict[str, Any]:
        require_role(user)
        if not ObjectId.is_valid(case_id):
            raise HTTPException(status_code=404, detail="Case not found")
        proc = await db.procedures.find_one({"_id": ObjectId(case_id), "is_deleted": {"$ne": True}})
        if not proc:
            raise HTTPException(status_code=404, detail="Case not found")
        await org_access(proc, user)
        if not (is_owner(user, proc) or is_faculty_for(user, proc)):
            raise HTTPException(status_code=403, detail="Only the student who owns this case and their faculty can open its tutor.")
        pol = await svc.policy(org_of(user))
        if not pol["enabled"]:
            raise HTTPException(status_code=403, detail="Implanr Tutor is switched off for your institution.")
        return proc

    def check_phase(n: int) -> None:
        if n not in (1, 2, 3, 4, 5):
            raise HTTPException(status_code=404, detail="Phase must be 1 to 5.")

    def need_available(proc: Dict[str, Any], n: int) -> None:
        if not adapter.available_phases(proc)[n]:
            raise HTTPException(status_code=400, detail=f"Phase {n} opens when the case record holds that phase's data.")

    def gate_session(s: Optional[Dict[str, Any]], user: Dict[str, Any], proc: Dict[str, Any], setting: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        if not s:
            return None
        fac = is_faculty_for(user, proc)
        hide = setting["hide_rules"] and not setting["on"] and not fac
        out = {k: _clean(s.get(k)) for k in ("phase", "state", "allowed_hint_level", "unlock_answers", "needs_faculty", "learn_note")}
        out["decisions"] = _clean(s.get("decisions") or [])
        out["rule_runs"] = [] if hide else _clean(s.get("rule_runs") or [])
        out["rules_hidden"] = hide
        revealed: Dict[str, set] = {}
        for h in s.get("hints") or []:
            revealed.setdefault(f"{h['run_id']}:{h['finding_id']}", set()).add(h["level"])
        runs = []
        for run in s.get("agent_runs") or []:
            if not run.get("output"):
                runs.append({"id": run["id"], "for_version": run["for_version"], "at": _clean(run["at"]), "error": run.get("error")})
                continue
            o = run["output"]
            g = {"id": run["id"], "for_version": run["for_version"], "at": _clean(run["at"]), "summary": o["summary"],
                 "strengths": o["strengths"], "additional_data_used": o["additional_data_used"], "missing_data": o["missing_data"],
                 "viva": o["viva"], "similar_cases": o["similar_cases"],
                 "citation_check": {"removed": len(run.get("removed_citations") or []), "withheld": len(run.get("withheld_findings") or []),
                                    "system_findings": len(run.get("system_findings") or [])},
                 "findings": [checks.gate_finding(f, int(s.get("allowed_hint_level", 2)), bool(s.get("unlock_answers")),
                                                  revealed.get(f"{run['id']}:{f['id']}", set()), fac) for f in o["findings"]]}
            if fac:
                g.update(faculty_note=o["faculty_note"], number_mismatches=run.get("number_mismatches"), tool_calls=_clean(run.get("tool_calls")),
                         removed_citations=run.get("removed_citations"), withheld_findings=run.get("withheld_findings"),
                         model_id=run.get("model_id"), prompt_version=run.get("prompt_version"), rulebook_version=run.get("rulebook_version"))
            runs.append(g)
        out["agent_runs"] = runs
        out["hints_used"] = len(s.get("hints") or [])
        fb = s.get("feedback") or {}
        out["student_feedback"] = fb.get("student") or {}
        rv = _clean(s.get("review") or {})
        out["review"] = rv if fac else {k: rv.get(k) for k in ("comment", "action", "at", "grades") if k in rv}
        if fac:
            out["faculty_verdicts"] = (s.get("review") or {}).get("verdicts") or {}
        return out

    # ── policy ──────────────────────────────────────────────────────────
    @r.get("/policy")
    async def get_policy(user: dict = Depends(get_current_user)):
        require_role(user)
        return {**await svc.policy(org_of(user)), "can_edit": is_admin(user), "role": user.get("role")}

    @r.put("/policy")
    async def put_policy(body: PolicyIn, user: dict = Depends(get_current_user)):
        require_role(user)
        if not is_admin(user):
            raise HTTPException(status_code=403, detail="Only the Implant In-Charge or an administrator can change institution settings.")
        org = org_of(user)
        old = await svc.policy(org)
        upd = {k: v for k, v in body.model_dump().items() if v is not None}
        await db.tutor_policies.update_one({"org_id": org}, {"$set": {**upd, "org_id": org, "updated_at": now()}}, upsert=True)
        for k, v in upd.items():
            if old.get(k) != v:
                await svc.log_event(org, None, k, old.get(k), v, user)
        return await svc.policy(org)

    # ── inbox ───────────────────────────────────────────────────────────
    @r.get("/inbox")
    async def inbox(user: dict = Depends(get_current_user)):
        require_role(user)
        uid = uid_of(user)
        q: Dict[str, Any] = {"is_deleted": {"$ne": True}, "implant_plans.0": {"$exists": True}}
        if user.get("role") == "student":
            q["$or"] = [{"student_id": uid}, {"maintenance.pg_id": uid}]
        elif user.get("role") == "supervisor":
            q["$or"] = [{"supervisor_id": uid}, {"maintenance.clinician_id": uid}]
        else:
            q.update(await org_scope_match(user))
        procs = await db.procedures.find(q, {"implant_plans": 1, "implant_procedure_type": 1, "status": 1, "student_id": 1, "student_name": 1,
                                             "supervisor_id": 1, "updated_at": 1, "created_at": 1, "phase2_data.implant_plans": 1,
                                             "phase2_data.per_implant": 1, "phase2_actual_done_date": 1, "phase3_data": 1, "phase3_done_date": 1,
                                             "stage2_surgical_data": 1, "phase4_step1_data": 1, "phase4_step2_data": 1,
                                             "stage2_prosthetic_data": 1, "followups": 1, "case_number": 1, "badge_case_id": 1}
                                     ).sort("updated_at", -1).to_list(300)
        ids = [str(p["_id"]) for p in procs]
        sess: Dict[str, Dict[int, str]] = {}
        async for s in db.tutor_sessions.find({"case_id": {"$in": ids}}, {"case_id": 1, "phase": 1, "state": 1}):
            sess.setdefault(s["case_id"], {})[s["phase"]] = s["state"]
        fac = user.get("role") != "student"
        out = []
        for p in procs:
            cid = str(p["_id"])
            st = sess.get(cid, {})
            row = {"case_id": cid, "procedure_type": p.get("implant_procedure_type"), "status": p.get("status"),
                   "sites": [str(x.get("position")) for x in p.get("implant_plans") or []],
                   "phases": {str(k): v for k, v in adapter.available_phases(p).items()}, "sessions": {str(k): v for k, v in st.items()},
                   "awaiting_review": any(v in ("committed", "tutored") for v in st.values()), "updated_at": _clean(p.get("updated_at"))}
            if fac:  # faculty know whose case it is; the patient's identity is never shown here
                row["student_name"] = p.get("student_name")
                row["case_ref"] = case_label(p)
            out.append(row)
        if fac:
            out.sort(key=lambda x: not x["awaiting_review"])
        return {"cases": out, "role": user.get("role")}

    # ── one case ────────────────────────────────────────────────────────
    @r.get("/cases/{case_id}")
    async def case_overview(case_id: str, user: dict = Depends(get_current_user)):
        proc = await load(case_id, user)
        st = await svc.setting(case_id)
        pol = await svc.policy(org_of(user))
        events = [_clean(e) async for e in db.tutor_setting_events.find({"case_id": case_id}).sort("at", -1).limit(20)]
        sessions = {s["phase"]: s["state"] async for s in db.tutor_sessions.find({"case_id": case_id}, {"phase": 1, "state": 1})}
        fac = is_faculty_for(user, proc)
        return {"case_id": case_id, "procedure_type": proc.get("implant_procedure_type"),
                "sites": [str(x.get("position")) for x in proc.get("implant_plans") or []],
                "phases": [{"n": p["n"], "name": p["name"], "short": p["short"], "available": adapter.available_phases(proc)[p["n"]],
                            "state": sessions.get(p["n"])} for p in library.phases()],
                "setting": _clean(st), "history": events if fac else events[:5], "policy": pol,
                "can": {"faculty": fac, "commit": is_owner(user, proc),
                        "toggle": fac or (is_owner(user, proc) and pol["student_can_toggle"] and not st["locked"]),
                        "lock": fac, "admin": is_admin(user)}}

    @r.put("/cases/{case_id}/setting")
    async def put_setting(case_id: str, body: SettingIn, user: dict = Depends(get_current_user)):
        proc = await load(case_id, user)
        fac = is_faculty_for(user, proc)
        st = await svc.setting(case_id)
        pol = await svc.policy(org_of(user))
        if (body.locked is not None or body.hide_rules is not None) and not fac:
            raise HTTPException(status_code=403, detail="Only faculty can lock the setting or hide rule results.")
        if body.on is not None and not fac:
            if not is_owner(user, proc):
                raise HTTPException(status_code=403, detail="Only the student who owns the case can switch its tutor.")
            if not pol["student_can_toggle"]:
                raise HTTPException(status_code=403, detail="Your department lets only faculty switch the tutor.")
            if st["locked"]:
                raise HTTPException(status_code=403, detail="Your supervisor has locked this setting.")
        upd = {k: v for k, v in body.model_dump().items() if v is not None}
        if not upd:
            return _clean(st)
        org = org_of(user)
        for k, v in upd.items():
            if st.get(k) != v:
                await svc.log_event(org, case_id, k, st.get(k), v, user)
        await db.tutor_settings.update_one({"case_id": case_id}, {"$set": {**upd, "case_id": case_id, "org_id": org, "set_by_role": user.get("role"),
                                                                           "set_by_user": uid_of(user), "set_by_name": user.get("name"), "set_at": now()}}, upsert=True)
        return _clean(await svc.setting(case_id))

    # ── one phase ───────────────────────────────────────────────────────
    @r.get("/cases/{case_id}/phases/{n}")
    async def phase_view(case_id: str, n: int, user: dict = Depends(get_current_user)):
        check_phase(n)
        proc = await load(case_id, user)
        need_available(proc, n)
        org = org_of(user)
        ctx = await svc.context(proc, n, org)
        st = await svc.setting(case_id)
        s = await svc.session(case_id, n)
        fac = is_faculty_for(user, proc)
        defaults = adapter.decision_defaults(proc, n, ctx["sites"], {"applied_torque": ctx["applied_torque"]})
        return {"phase": n, "name": library.phases()[n - 1]["name"], "objectives": library.objectives(n),
                "record": ctx["core"], "additional": ctx["additional"], "known_keys": library.KNOWN_KEYS,
                "schema": adapter.decision_schema(n), "defaults": defaults, "sites": [x["fdi"] for x in ctx["sites"]],
                "rulebook_version": ctx["rulebook"]["version"], "setting": _clean(st),
                "session": gate_session(s, user, proc, st), "min_rationale": 120,
                "can": {"commit": is_owner(user, proc, n) and (not s or s.get("state") != "signed"),
                        "ask": is_owner(user, proc, n) and st["on"], "review": fac, "add_data": is_owner(user, proc, n) or fac}}

    @r.post("/cases/{case_id}/phases/{n}/commit")
    async def commit(case_id: str, n: int, body: CommitIn, user: dict = Depends(get_current_user)):
        check_phase(n)
        proc = await load(case_id, user)
        if not is_owner(user, proc, n):
            raise HTTPException(status_code=403, detail="Only the student who owns the case commits decisions.")
        need_available(proc, n)
        try:
            res = await svc.commit(proc, n, org_of(user), body.decision, body.rationale, user)
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e))
        st = await svc.setting(case_id)
        if st["hide_rules"] and not st["on"]:
            return {"version": res["version"], "rules_hidden": True}
        return res

    @r.post("/cases/{case_id}/phases/{n}/ask")
    async def ask(case_id: str, n: int, user: dict = Depends(get_current_user)):
        check_phase(n)
        proc = await load(case_id, user)
        if not is_owner(user, proc, n):
            raise HTTPException(status_code=403, detail="Only the student who owns the case can ask the tutor.")
        st = await svc.setting(case_id)
        if not st["on"]:
            raise HTTPException(status_code=409, detail="Tutor mode is off for this case.")
        try:
            await svc.ask(proc, n, org_of(user), user)
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e))
        except RuntimeError as e:
            raise HTTPException(status_code=502, detail=str(e))
        s = await svc.session(case_id, n)
        return gate_session(s, user, proc, st)

    @r.post("/cases/{case_id}/phases/{n}/findings/{run_id}/{fid}/reveal")
    async def reveal(case_id: str, n: int, run_id: str, fid: str, body: RevealIn, user: dict = Depends(get_current_user)):
        proc = await load(case_id, user)
        s = await svc.session(case_id, n)
        if not s:
            raise HTTPException(status_code=404, detail="No tutor session for this phase.")
        run = next((x for x in s.get("agent_runs") or [] if x["id"] == run_id and x.get("output")), None)
        f = next((x for x in (run or {}).get("output", {}).get("findings", []) if x["id"] == fid), None)
        if not f:
            raise HTTPException(status_code=404, detail="Finding not found.")
        lvl = int(s.get("allowed_hint_level", 2))
        if body.level == 2 and lvl < 2:
            raise HTTPException(status_code=403, detail="Your supervisor has not opened 'where to read' hints yet.")
        if body.level == 3 and not (lvl >= 3 or s.get("unlock_answers")):
            raise HTTPException(status_code=403, detail="Worked answers stay locked until your supervisor opens them.")
        if is_owner(user, proc):
            await db.tutor_sessions.update_one({"_id": s["_id"]}, {"$push": {"hints": {"run_id": run_id, "finding_id": fid, "level": body.level,
                                                                                     "at": now(), "by": uid_of(user)}}})
        s = await svc.session(case_id, n)
        return gate_session(s, user, proc, await svc.setting(case_id))

    @r.post("/cases/{case_id}/phases/{n}/findings/{run_id}/{fid}/feedback")
    async def feedback(case_id: str, n: int, run_id: str, fid: str, body: FeedbackIn, user: dict = Depends(get_current_user)):
        proc = await load(case_id, user)
        s = await svc.session(case_id, n)
        if not s:
            raise HTTPException(status_code=404, detail="No tutor session for this phase.")
        key = f"{run_id}:{fid}"
        if is_faculty_for(user, proc):
            if body.verdict not in ("agree", "disagree", ""):
                raise HTTPException(status_code=400, detail="Use agree or disagree.")
            await db.tutor_sessions.update_one({"_id": s["_id"]}, {"$set": {f"review.verdicts.{key}": {"v": body.verdict, "note": body.note.strip(), "by": uid_of(user)}}})
        elif is_owner(user, proc):
            if body.verdict not in ("helpful", "disagree", ""):
                raise HTTPException(status_code=400, detail="Use helpful or disagree.")
            await db.tutor_sessions.update_one({"_id": s["_id"]}, {"$set": {f"feedback.student.{key}": {"v": body.verdict, "note": body.note.strip(), "at": now()}}})
        else:
            raise HTTPException(status_code=403, detail="Not permitted")
        return gate_session(await svc.session(case_id, n), user, proc, await svc.setting(case_id))

    # ── additional data ─────────────────────────────────────────────────
    @r.post("/cases/{case_id}/phases/{n}/additional")
    async def add_item(case_id: str, n: int, body: AdditionalIn, user: dict = Depends(get_current_user)):
        check_phase(n)
        proc = await load(case_id, user)
        if not (is_faculty_for(user, proc) or is_owner(user, proc, n)):
            raise HTTPException(status_code=403, detail="You follow this patient up in Phase 5; the earlier phases are read-only.")
        if body.key and body.key not in library.KNOWN_KEYS:
            raise HTTPException(status_code=400, detail="Unknown key. Leave it empty or choose one of the known keys.")
        sites = [str(x.get("position")) for x in proc.get("implant_plans") or []]
        if body.site and body.site not in sites:
            raise HTTPException(status_code=400, detail="That site is not in this case.")
        doc = {"case_id": case_id, "phase": n, "label": body.label.strip(), "value": body.value.strip(), "key": body.key or None,
               "unit": body.unit, "note": body.note, "site": body.site or None, "source": "faculty" if is_faculty_for(user, proc) else "student",
               "measured_or_reported": body.measured_or_reported if body.measured_or_reported in ("measured", "reported") else "measured",
               "recorded_by": uid_of(user), "recorded_role": user.get("role"), "recorded_at": now()}
        res = await db.tutor_additional.insert_one(doc)
        return {"id": str(res.inserted_id)}

    @r.delete("/cases/{case_id}/additional/{item_id}")
    async def del_item(case_id: str, item_id: str, user: dict = Depends(get_current_user)):
        proc = await load(case_id, user)
        if not ObjectId.is_valid(item_id):
            raise HTTPException(status_code=404, detail="Item not found")
        it = await db.tutor_additional.find_one({"_id": ObjectId(item_id), "case_id": case_id})
        if not it:
            raise HTTPException(status_code=404, detail="Item not found")
        if it["recorded_by"] != uid_of(user) and not is_faculty_for(user, proc):
            raise HTTPException(status_code=403, detail="Only the author or faculty can remove this item.")
        await db.tutor_additional.update_one({"_id": it["_id"]}, {"$set": {"deleted": True, "deleted_by": uid_of(user), "deleted_at": now()}})
        return {"ok": True}

    # ── faculty review ──────────────────────────────────────────────────
    @r.post("/cases/{case_id}/phases/{n}/review")
    async def review(case_id: str, n: int, body: ReviewIn, bg: BackgroundTasks, user: dict = Depends(get_current_user)):
        proc = await load(case_id, user)
        if not is_faculty_for(user, proc):
            raise HTTPException(status_code=403, detail="Only faculty review tutor sessions.")
        s = await svc.session(case_id, n)
        if not s or not s.get("decisions"):
            raise HTTPException(status_code=400, detail="The student has not committed a decision for this phase yet.")
        upd: Dict[str, Any] = {"updated_at": now()}
        if body.allowed_hint_level is not None:
            upd["allowed_hint_level"] = body.allowed_hint_level
        if body.unlock_answers is not None:
            upd["unlock_answers"] = body.unlock_answers
        if body.grades is not None:
            g = {k: int(v) for k, v in body.grades.items() if k in ("safety", "rationale") and 1 <= int(v) <= 5}
            upd["review.grades"] = g
        if body.comment is not None:
            upd["review.comment"] = body.comment.strip()
        if body.verdicts:
            for k, v in body.verdicts.items():
                if re.fullmatch(r"[\w-]+:[\w-]+", k) and (v.get("v") in ("agree", "disagree", "")):
                    upd[f"review.verdicts.{k}"] = {"v": v.get("v"), "note": (v.get("note") or "").strip()[:600], "by": uid_of(user)}
        latest = s["rule_runs"][-1]["results"]
        crit = sorted({x["rule_id"] for x in latest if x["severity"] == "critical" and x["status"] in ("fail", "missing_data")})
        if body.action == "sign":
            reason = (body.override_reason or "").strip()
            if crit and len(reason) < MIN_OVERRIDE:
                raise HTTPException(status_code=400, detail=f"A critical rule is failing ({', '.join(crit)}). Give an override reason of at least {MIN_OVERRIDE} characters to sign.")
            if crit:
                upd["review.override_reason"] = reason
                upd["review.override_rules"] = crit
                await db.tutor_rule_overrides.insert_one({"org_id": org_of(user), "case_id": case_id, "phase": n, "rules": crit, "reason": reason,
                                                          "by": uid_of(user), "at": now()})
            upd["state"] = "signed"
        elif body.action == "return":
            upd["state"] = "returned"
        if body.action in ("sign", "return"):
            upd["review.action"], upd["review.by"], upd["review.at"] = body.action, uid_of(user), now()
        await db.tutor_sessions.update_one({"_id": s["_id"]}, {"$set": upd, "$push": {"review_history": {"action": body.action, "by": uid_of(user), "at": now()}}})
        if body.action == "sign":
            s2 = await svc.session(case_id, n)
            await svc.add_learned_case(proc, n, org_of(user), s2)
            await db.tutor_sessions.update_one({"_id": s["_id"]}, {"$set": {"learn_note": "The knowledge curator is reading this session…"}})
            bg.add_task(_curate_safely, proc, n, org_of(user))
        return gate_session(await svc.session(case_id, n), user, proc, await svc.setting(case_id))

    async def _curate_safely(proc, n, org):
        try:
            await svc.curate(proc, n, org)
        except Exception as e:  # consent off, model unavailable …
            await db.tutor_sessions.update_one({"case_id": str(proc["_id"]), "phase": n},
                                               {"$set": {"learn_note": f"The knowledge curator could not run: {getattr(e, 'detail', None) or type(e).__name__}."}})

    @r.post("/cases/{case_id}/phases/{n}/curate")
    async def curate_now(case_id: str, n: int, user: dict = Depends(get_current_user)):
        proc = await load(case_id, user)
        if not is_faculty_for(user, proc):
            raise HTTPException(status_code=403, detail="Only faculty can run the knowledge curator.")
        return await svc.curate(proc, n, org_of(user))

    # ── rulebooks and evidence ──────────────────────────────────────────
    @r.get("/rulebook")
    async def get_rulebook(phase: Optional[int] = Query(None, ge=1, le=5), user: dict = Depends(get_current_user)):
        require_role(user)
        org = org_of(user)
        rb = await svc.rulebook(org)
        flags = [_clean(f) async for f in db.tutor_rule_review_flags.find({"org_id": org, "cleared_at": None})]
        rules = [dict(x, text_filled=library.rule_text(x), review_flags=[f for f in flags if f["rule_id"] == x["id"]])
                 for x in rb["rules"] if not phase or x["phase"] == phase]
        hist = [_clean(h) async for h in db.tutor_rulebooks.find({"org_id": org}, {"rules": 0}).sort("seq", -1).limit(20)]
        return {"version": rb["version"], "rules": rules, "history": hist, "can_edit": is_admin(user)}

    @r.put("/rulebook/rules/{rule_id}")
    async def edit_rule(rule_id: str, body: RuleEditIn, user: dict = Depends(get_current_user)):
        require_role(user)
        if not is_admin(user):
            raise HTTPException(status_code=403, detail="Only the Implant In-Charge or an administrator edits rulebooks.")
        try:
            rb = await svc.edit_rule(org_of(user), rule_id, body.params, body.enabled, body.note, user)
        except KeyError:
            raise HTTPException(status_code=404, detail="Unknown rule")
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e))
        return {"version": rb["version"]}

    @r.post("/rulebook/flags/{flag_id}/clear")
    async def clear_flag(flag_id: str, user: dict = Depends(get_current_user)):
        require_role(user)
        if not is_admin(user):
            raise HTTPException(status_code=403, detail="Only the Implant In-Charge or an administrator clears review flags.")
        await db.tutor_rule_review_flags.update_one({"org_id": org_of(user), "flag_id": flag_id}, {"$set": {"cleared_by": uid_of(user), "cleared_at": now()}})
        return {"ok": True}

    @r.get("/evidence")
    async def get_evidence(user: dict = Depends(get_current_user)):
        require_role(user)
        entries, sup_ids, sup = await svc.evidence(org_of(user))
        out = []
        for e in entries:
            e = _clean(e)
            e.pop("org_id", None)
            s_by = next((x["by"] for x in sup if x["id"] == e["id"]), None)
            e["superseded_by"] = s_by
            out.append(e)
        out.sort(key=lambda e: (bool(e["superseded_by"]), -(e.get("year") or 0)))
        reg = library.superseded_register() + [{"old": x["id"], "now": x["by"], "rule": "Faculty to check linked rules", "at": _clean(x.get("at"))} for x in sup]
        return {"entries": out, "superseded": reg, "seed_version": library.EVIDENCE_SEED_VERSION}

    # ── knowledge base (§19) ────────────────────────────────────────────
    @r.get("/knowledge")
    async def get_knowledge(user: dict = Depends(get_current_user)):
        require_role(user)
        org = org_of(user)
        items = [_clean(k) async for k in db.tutor_knowledge.find({"org_id": org, "status": {"$in": ["proposed", "approved"]}}).sort("created_at", -1)]
        if user.get("role") == "student":  # students see approved items and their own proposals
            items = [k for k in items if k["status"] == "approved" or (k.get("source") or {}).get("user") == uid_of(user)]
        learned = [_clean(x) async for x in db.tutor_learned_cases.find({"org_id": org}, {"case_id": 0}).sort("signed_at", -1).limit(50)]
        pats = {str(n): (await svc.patterns(org, n))[:5] for n in range(1, 6)}
        return {"items": items, "types": KB_TYPES, "learned_cases": learned, "patterns": pats,
                "can_review": user.get("role") in FACULTY_ROLES}

    @r.post("/knowledge")
    async def add_knowledge(body: KnowledgeIn, user: dict = Depends(get_current_user)):
        require_role(user)
        if body.type not in KB_TYPES:
            raise HTTPException(status_code=400, detail="Unknown knowledge type.")
        org = org_of(user)
        fac = user.get("role") in FACULTY_ROLES
        entries, sup_ids, _ = await svc.evidence(org)
        rb = await svc.rulebook(org)
        kid = await svc.next_id(org, "knowledge", "K-")
        doc = {"org_id": org, "id": kid, "type": body.type, "phase": body.phase, "topics": [t[:40] for t in body.topics][:6],
               "statement": body.statement.strip(), "why": "",
               "evidence": [x for x in body.evidence if x in {e["id"] for e in entries} and x not in sup_ids],
               "rule_ids": [x for x in body.rule_ids if x in {r_["id"] for r_ in rb["rules"]}],
               "source": {"role": "faculty" if fac else "student", "from": "faculty" if fac else "student", "user": uid_of(user), "name": user.get("name")},
               "status": "approved" if fac else "proposed", "created_at": now(), "uses": 0}
        if fac:
            doc.update(reviewed_by=uid_of(user), reviewed_at=now())
        await db.tutor_knowledge.insert_one(dict(doc))
        return _clean(doc)

    @r.put("/knowledge/{kid}")
    async def act_knowledge(kid: str, body: KnowledgeAction, user: dict = Depends(get_current_user)):
        require_role(user)
        if user.get("role") not in FACULTY_ROLES:
            raise HTTPException(status_code=403, detail="Only faculty approve, reject or retire knowledge items.")
        org = org_of(user)
        k = await db.tutor_knowledge.find_one({"org_id": org, "id": kid})
        if not k:
            raise HTTPException(status_code=404, detail="Item not found")
        if user.get("role") == "supervisor" and (k.get("source") or {}).get("case_id"):
            p = await db.procedures.find_one({"_id": ObjectId(k["source"]["case_id"])}, {"supervisor_id": 1}) if ObjectId.is_valid(k["source"]["case_id"]) else None
            if p and p.get("supervisor_id") != uid_of(user):
                raise HTTPException(status_code=403, detail="Only the case's supervisor or the Implant In-Charge reviews this item.")
        status = {"approve": "approved", "reject": "rejected", "retire": "retired"}[body.action]
        if body.action in ("approve", "reject") and k["status"] != "proposed":
            raise HTTPException(status_code=400, detail="This item has already been reviewed.")
        upd = {"status": status, "reviewed_by": uid_of(user), "reviewed_at": now()}
        if body.statement and body.action == "approve":
            upd["statement"] = body.statement.strip()
        await db.tutor_knowledge.update_one({"_id": k["_id"]}, {"$set": upd})
        return _clean(await db.tutor_knowledge.find_one({"_id": k["_id"]}))

    # ── literature watch (§20) ──────────────────────────────────────────
    @r.get("/literature")
    async def get_literature(user: dict = Depends(get_current_user)):
        require_role(user)
        org = org_of(user)
        props = [_clean(p) async for p in db.tutor_lit_proposals.find({"org_id": org}).sort("at", -1).limit(100)]
        rank = {"conflicts_with_rule": 0, "may_supersede": 1, "new_topic": 2, "supports": 3}
        pending = sorted([p for p in props if p["status"] == "proposed"],
                         key=lambda p: (rank.get(p["triage"]["relation"], 4), p["triage"]["relevance"] != "high", -(p.get("year") or 0)))
        runs = [_clean(x) async for x in db.tutor_lit_runs.find({"org_id": org}).sort("at", -1).limit(10)]
        added = [_clean(e) async for e in db.tutor_evidence.find({"org_id": org}).sort("approved_at", -1)]
        return {"watchlist": await svc.watchlist(org), "pending": pending, "reviewed": [p for p in props if p["status"] != "proposed"][:30],
                "runs": runs, "added": added, "can_run": is_admin(user), "pt_filter": library.pt_filter()}

    @r.post("/literature/run")
    async def lit_run(body: LitRunIn, user: dict = Depends(get_current_user)):
        require_role(user)
        if not is_admin(user):
            raise HTTPException(status_code=403, detail="Only the Implant In-Charge or an administrator runs the literature check.")
        org = org_of(user)
        since = body.since
        if not since:
            last = await db.tutor_lit_runs.find_one({"org_id": org, "error": None}, sort=[("at", -1)])
            since = ((last or {}).get("at") or (now() - timedelta(days=365))).strftime("%Y/%m/%d")
        return _clean(await svc.run_literature(org, since, body.topic_ids, user, client_factory, pubmed_mod))

    @r.post("/literature/proposals/{lid}")
    async def lit_act(lid: str, body: LitAction, user: dict = Depends(get_current_user)):
        require_role(user)
        if not is_admin(user):
            raise HTTPException(status_code=403, detail="Only the Implant In-Charge or an administrator reviews literature.")
        org = org_of(user)
        if body.action == "dismiss":
            res = await db.tutor_lit_proposals.update_one({"org_id": org, "id": lid, "status": "proposed"},
                                                          {"$set": {"status": "dismissed", "reviewed_by": uid_of(user), "reviewed_at": now()}})
            if not res.matched_count:
                raise HTTPException(status_code=404, detail="Proposal not found or already reviewed.")
            return {"ok": True}
        try:
            return _clean(await svc.approve_literature(org, lid, body.supersede, body.key_point, user))
        except KeyError as e:
            raise HTTPException(status_code=404, detail=str(e))
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e))

    @r.post("/literature/watchlist")
    async def add_topic(body: WatchTopicIn, user: dict = Depends(get_current_user)):
        require_role(user)
        if not is_admin(user):
            raise HTTPException(status_code=403, detail="Only the Implant In-Charge or an administrator edits the watchlist.")
        org = org_of(user)
        wl = await svc.watchlist(org)
        wl.append({"id": f"W{len(wl) + 1:02d}", "topic": body.topic.strip(), "query": body.query.strip(), "entries": [], "rules": []})
        await db.tutor_watch_topics.update_one({"org_id": org}, {"$set": {"org_id": org, "topics": wl}}, upsert=True)
        return {"watchlist": wl}

    @r.delete("/literature/watchlist/{tid}")
    async def del_topic(tid: str, user: dict = Depends(get_current_user)):
        require_role(user)
        if not is_admin(user):
            raise HTTPException(status_code=403, detail="Only the Implant In-Charge or an administrator edits the watchlist.")
        org = org_of(user)
        wl = [t for t in await svc.watchlist(org) if t["id"] != tid]
        await db.tutor_watch_topics.update_one({"org_id": org}, {"$set": {"org_id": org, "topics": wl}}, upsert=True)
        return {"watchlist": wl}

    return r


async def ensure_indexes(db) -> None:
    await db.tutor_sessions.create_index([("case_id", 1), ("phase", 1)], unique=True)
    await db.tutor_sessions.create_index([("org_id", 1), ("phase", 1)])
    await db.tutor_settings.create_index("case_id", unique=True)
    await db.tutor_setting_events.create_index([("case_id", 1), ("at", -1)])
    await db.tutor_policies.create_index("org_id", unique=True)
    await db.tutor_rulebooks.create_index([("org_id", 1), ("seq", -1)])
    await db.tutor_additional.create_index([("case_id", 1), ("phase", 1)])
    await db.tutor_knowledge.create_index([("org_id", 1), ("status", 1), ("phase", 1)])
    await db.tutor_knowledge.create_index([("org_id", 1), ("id", 1)], unique=True)
    await db.tutor_learned_cases.create_index([("org_id", 1), ("phase", 1)])
    await db.tutor_evidence.create_index([("org_id", 1), ("id", 1)], unique=True)
    await db.tutor_superseded.create_index([("org_id", 1), ("id", 1)])
    await db.tutor_rule_review_flags.create_index([("org_id", 1), ("cleared_at", 1)])
    await db.tutor_lit_proposals.create_index([("org_id", 1), ("status", 1)])
    await db.tutor_lit_proposals.create_index([("org_id", 1), ("pmid", 1)])
    await db.tutor_lit_seen.create_index([("org_id", 1), ("pmid", 1)], unique=True)
    await db.tutor_lit_runs.create_index([("org_id", 1), ("at", -1)])
    await db.tutor_counters.create_index([("org_id", 1), ("name", 1)], unique=True)
