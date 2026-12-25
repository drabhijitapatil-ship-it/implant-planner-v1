"""
Case continuity (Dec 2026): a case belongs to its department, not to a person.

- The treating team (student_id, supervisor_id, implant_incharge_id) of a
  completed case is history and never changes.
- `procedure.maintenance` says who looks after Phase 5 now:
      clinician_id/_name   follow-up clinician (supervisor or In-Charge)
      incharge_id/_name    current In-Charge
      pg_id/_name          PG doing the visits ("" = nobody; absent = treating PG)
      clinician_fallback   True when nobody was chosen and the In-Charge stands in
      recall_months        recall interval for this patient
- `procedure.continuity_flags` {student|supervisor|incharge: True} marks an
  ongoing case that lost that person and still needs a replacement.
- Whoever is named is checked against live accounts on every use
  (`resolve_teams`), so a case is never left with only people who have gone.

"Mark as left" moves every case of a PG, supervisor or In-Charge and then
closes the account. See docs/CASE_CONTINUITY.md.
"""
from __future__ import annotations

import asyncio
import csv
import io
import logging
import re
from datetime import date, datetime, timedelta, timezone
from typing import Any, Awaitable, Callable, Dict, Iterable, List, Optional

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

DEFAULT_RECALL_MONTHS = 6
DUE_SOON_DAYS = 30        # "due" from 30 days before the recall date ...
OVERDUE_AFTER_DAYS = 30   # ... until 30 days after it, then "overdue"
DIGEST_EVERY_DAYS = 7

CLOSED_STATUSES = {"cancelled", "permanently_rejected", "treatment_ended"}
ROLE_ALIASES = {"chief_dentist": "implant_incharge", "dentist": "supervisor", "dental_assistant": "nurse"}
LEAD_ROLES = ("implant_incharge", "administrator")
REASONS = {"course_completed": "Course completed", "left_institution": "Left the institution", "other": "Other"}

# Slots of an ongoing case. (id field, name field, flag)
STUDENT_SLOT = ("student_id", "student_name", "student")
SUPERVISOR_SLOT = ("supervisor_id", "supervisor_name", "supervisor")
INCHARGE_SLOT = ("implant_incharge_id", "implant_incharge_name", "incharge")
PEOPLE_FIELDS = (
    "student_id", "supervisor_id", "implant_incharge_id", "created_by_id", "assistant_id",
    "original_student_id", "original_supervisor_id",
    "maintenance.clinician_id", "maintenance.incharge_id", "maintenance.pg_id",
)


# ── pure rules (unit-tested without a database) ────────────────────────────

def norm_role(role: Optional[str]) -> str:
    return ROLE_ALIASES.get(role or "", role or "")


def _iso_date(v: Any) -> Optional[date]:
    if isinstance(v, datetime):
        return v.date()
    try:
        return datetime.strptime(str(v or "")[:10], "%Y-%m-%d").date()
    except ValueError:
        return None


def add_months(d: date, months: int) -> date:
    y, m = divmod(d.month - 1 + months, 12)
    y, m = d.year + y, m + 1
    last = (date(y + (m == 12), m % 12 + 1, 1) - timedelta(days=1)).day
    return date(y, m, min(d.day, last))


def on_followup_team(proc: dict, uid: Any) -> bool:
    """Named on the case's current Phase 5 team."""
    m = proc.get("maintenance") or {}
    return bool(uid) and str(uid) in {str(m[k]) for k in ("clinician_id", "incharge_id", "pg_id") if m.get(k)}


def may_change_case(proc: dict, uid: Any) -> bool:
    """On the case's team today. PGs who handed it over, assistants (read-only)
    and colleagues who are not on the case may not change it. In-Charges and
    College Admins are checked by department elsewhere."""
    named = ("student_id", "supervisor_id", "implant_incharge_id", "created_by_id", "assigned_incharge_id",
             "original_student_id", "original_supervisor_id")
    return bool(uid) and (str(uid) in {str(proc[k]) for k in named if proc.get(k)} or on_followup_team(proc, uid))


FACULTY_PLACES = ("supervisor_id", "implant_incharge_id", "created_by_id", "assigned_incharge_id", "original_supervisor_id",
                  "maintenance.clinician_id", "maintenance.incharge_id")
PG_PLACES = ("student_id", "original_student_id", "maintenance.pg_id", "previous_students")


def may_read_case(proc: dict, user: dict) -> bool:
    """PGs and supervisors may open a case only when they are on it: today's
    team, a PG who had it earlier, the PG it is being offered to, and the named
    assistant (not drafts). A PG's place does not count for somebody who has
    since come back as a supervisor."""
    uid, student = str(user.get("_id") or ""), norm_role(user.get("role")) == "student"
    if not uid:
        return False
    m, tr = proc.get("maintenance") or {}, proc.get("transfer_request") or {}
    flat = {**proc, **{f"maintenance.{k}": v for k, v in m.items()}}
    held = [flat.get(k) for k in (*FACULTY_PLACES, *(PG_PLACES if student else ()))]
    if uid in {str(i) for v in held for i in (v if isinstance(v, list) else [v]) if i}:
        return True
    return student and ((tr.get("status") == "pending_recipient" and uid == str(tr.get("to_student_id") or ""))
                        or (uid == str(proc.get("assistant_id") or "") and proc.get("status") != "draft"))


def assistant_only(proc: dict, user: dict) -> bool:
    """On the case only as its assistant: Phases 1-4, read-only."""
    uid = str(user.get("_id") or "")
    return bool(uid) and uid == str(proc.get("assistant_id") or "") and not may_read_case({**proc, "assistant_id": None}, user)


def readable_match(user: dict) -> dict:
    """may_read_case as a Mongo filter."""
    uid, student = str(user["_id"]), norm_role(user.get("role")) == "student"
    return {"$or": [*({k: uid} for k in (*FACULTY_PLACES, *(PG_PLACES if student else ()))),
                    *([{"transfer_request.to_student_id": uid, "transfer_request.status": "pending_recipient"},
                       {"assistant_id": uid, "status": {"$ne": "draft"}}] if student else [])]}


def complication_flags(fu: dict) -> List[str]:
    """Findings that need the In-Charge as well as the supervisor. Bleeding on
    probing on its own stays routine; the supervisor can still send it up."""
    out: List[str] = []
    for tooth, v in (fu.get("survival_review") or {}).items():
        status = str((v or {}).get("status") if isinstance(v, dict) else v or "").strip()
        if status and status not in ("Surviving", "Survived", "Active"):
            out.append(f"Implant {tooth}: {status.lower()}")
    po = fu.get("prosthesis_occlusion") or {}
    mob = po.get("implant_mobility")
    for tooth, v in (mob.items() if isinstance(mob, dict) else [("", mob)]):
        if v and str(v) not in ("Absence of mobility", "Absent", "No"):
            out.append(f"Implant {tooth} mobility".replace("  ", " "))
    st = fu.get("soft_tissue") or {}
    labels = {"soft_tissue_inflammation": "soft tissue inflammation", "ulceration": "ulceration", "swelling": "swelling"}
    groups = {"": st} if any(k in st for k in (*labels, "bleeding_on_probing")) else st
    for tooth, params in groups.items():
        for key, label in labels.items():
            e = (params or {}).get(key) if isinstance(params, dict) else None
            if isinstance(e, dict) and e.get("status") == "Present":
                out.append(f"{label.capitalize()}{f' at {tooth}' if tooth else ''}")
    if (fu.get("general") or {}).get("pain") == "Yes":
        out.append("Pain")
    if po.get("prosthesis_stability") == "Mobile":
        out.append("Mobile prosthesis")
    if str(po.get("prosthesis_integrity") or "").startswith("Fractured"):
        out.append("Fractured prosthesis")
    if po.get("component_integrity") == "Mobile abutment":
        out.append("Mobile abutment")
    if (fu.get("overdenture") or {}).get("attachment_integrity") == "No retention":
        out.append("Attachment has no retention")
    return out


def initial_status(submitter_id: str, submitter_role: str, clinician_id: Optional[str], incharge_id: Optional[str]) -> str:
    """Who reviews a newly submitted visit. Nobody approves their own visit,
    unless one person holds both faculty places."""
    if clinician_id and submitter_id == clinician_id:
        return "approved" if (not incharge_id or incharge_id == clinician_id) else "pending_incharge"
    if submitter_id == incharge_id or submitter_role in LEAD_ROLES:
        return "pending_supervisor" if clinician_id else "approved"
    return "pending_supervisor" if clinician_id else "pending_incharge"


def transfer_expired(tr: Optional[dict], now: Optional[datetime] = None) -> bool:
    """The chosen PG did not answer in time."""
    if not tr or tr.get("status") != "pending_recipient":
        return False
    try:
        return (now or datetime.now(timezone.utc)) > datetime.fromisoformat(str(tr.get("recipient_deadline")))
    except (TypeError, ValueError):
        return False


def recall_info(proc: dict, today: Optional[date] = None) -> dict:
    today = today or datetime.now(timezone.utc).date()
    months = (proc.get("maintenance") or {}).get("recall_months") or DEFAULT_RECALL_MONTHS
    visits = [f for f in (proc.get("followups") or []) if f.get("status") != "rejected"]
    last = max(filter(None, (_iso_date(f.get("date")) for f in visits)), default=None)
    base = last or _iso_date(proc.get("phase4_step2_done_date")) or _iso_date(proc.get("treatment_completed_at")) \
        or _iso_date(proc.get("completed_at"))
    out = {"recall_months": months, "visits": len(visits), "last_visit": last.isoformat() if last else None,
           "next_due": None, "days_to_due": None, "recall_status": "no_date"}
    if base:
        due = add_months(base, months)
        days = (due - today).days
        out.update(next_due=due.isoformat(), days_to_due=days,
                   recall_status="overdue" if days < -OVERDUE_AFTER_DAYS else "due" if days <= DUE_SOON_DAYS else "scheduled")
    return out


def age_band(age: Any) -> str:
    try:
        n = int(float(str(age)))
    except (TypeError, ValueError):
        return ""
    return "Under 18" if n < 18 else "18-29" if n < 30 else "80+" if n >= 80 else f"{n // 10 * 10}-{n // 10 * 10 + 9}"


def creator_handover(p: dict, new_id: str, new_name: str) -> dict:
    """The "creator" may submit phases. When a PG who created the case hands it
    on, that right goes with it; who really created it is kept."""
    if not p.get("created_by_id") or p.get("created_by_id") != p.get("student_id"):
        return {}
    return {"created_by_id": new_id, "created_by_name": new_name,
            "original_created_by_id": p.get("original_created_by_id") or p["created_by_id"],
            "original_created_by_name": p.get("original_created_by_name") or p.get("created_by_name")}


def csv_safe(v: Any) -> str:
    s = "" if v is None else str(v)
    return "'" + s if s[:1] in ("=", "+", "-", "@", "\t", "\r") else s


def logbook_rows(cases: Iterable[dict], uid: str) -> List[dict]:
    """De-identified training record: the Case ID, but no name, contact,
    registration number, exact date, exact age, photo or free text."""
    rows = []
    for p in cases:
        if uid == p.get("student_id"):
            role = "Operator"
        elif uid in (p.get("previous_students") or []):
            role = "Operator (handed over)"
        elif uid == p.get("supervisor_id"):
            role = "Supervisor"
        elif uid == p.get("assistant_id"):
            role = "Assistant"
        elif uid == p.get("implant_incharge_id"):
            role = "In-Charge"
        else:
            role = "Operator"
        implants = ["{} {} {} x {} mm".format(i.get("brand") or "", i.get("system") or "", i.get("diameter") or "?", i.get("length") or "?").strip()
                    for i in (p.get("implant_plans") or []) if isinstance(i, dict) and (i.get("brand") or i.get("system"))]
        sites = [str(i.get("position")) for i in (p.get("implant_plans") or []) if isinstance(i, dict) and i.get("position")] \
            or [str(t) for t in (p.get("missing_teeth") or []) if isinstance(t, (str, int))]
        done = [f for f in (p.get("followups") or []) if f.get("status") == "approved"]
        d = _iso_date(p.get("phase2_actual_done_date")) or _iso_date(p.get("procedure_date"))
        rows.append({"case_id": p.get("case_number") or "", "month": d.strftime("%Y-%m") if d else "", "role": role, "age_group": age_band(p.get("age")),
                     "sex": p.get("sex") if p.get("sex") in ("Male", "Female", "Other", "M", "F") else "",
                     "procedure": p.get("implant_procedure_type") or "", "sites": ", ".join(sites), "implants": "; ".join(implants),
                     "status": str(p.get("status") or "").replace("_", " "), "followups": len(done),
                     "failed": sum(1 for f in done for v in (f.get("survival_review") or {}).values()
                                   if isinstance(v, dict) and v.get("status") in ("Failed", "Failure"))})
    rows.sort(key=lambda r: r["month"])
    return [{"no": i + 1, **r} for i, r in enumerate(rows)]


# ── service ────────────────────────────────────────────────────────────────

class ContinuityService:
    def __init__(self, db, log_access: Callable[..., Awaitable[None]], scope_match: Callable[[dict], Awaitable[dict]],
                 assert_can_manage: Callable[[dict, dict], None], assert_case: Callable[[dict, dict], Awaitable[None]]):
        self.db, self.log_access, self.scope_match = db, log_access, scope_match
        self.assert_can_manage, self.assert_case = assert_can_manage, assert_case

    # -- people --
    async def _people(self, query: dict) -> Dict[str, dict]:
        out = {}
        async for u in self.db.users.find(query, {k: 1 for k in ("name", "username", "role", "org_id", "department_id", "department_ids", "is_admin", "disabled")}):
            depts = u.get("department_ids") if isinstance(u.get("department_ids"), list) and u.get("department_ids") else [u.get("department_id")]
            out[str(u["_id"])] = {"id": str(u["_id"]), "name": u.get("name") or u.get("username") or "Unknown", "role": norm_role(u.get("role")),
                                  "org_id": u.get("org_id"), "departments": [d for d in depts if d], "is_admin": bool(u.get("is_admin")),
                                  "active": not u.get("disabled")}
        return out

    @staticmethod
    def _lead_for(leads: Iterable[dict], org_id: Optional[str], dept_id: Optional[str]) -> Optional[dict]:
        """Department In-Charge → college-wide In-Charge → College Admin."""
        pool = sorted((x for x in leads if x["active"] and x["org_id"] == org_id), key=lambda x: (x["name"].lower(), x["id"]))
        tests = (lambda x: x["role"] == "implant_incharge" and bool(dept_id) and dept_id in x["departments"] and not x["is_admin"],
                 lambda x: x["role"] == "implant_incharge" and bool(dept_id) and dept_id in x["departments"],
                 lambda x: x["role"] == "implant_incharge" and not x["departments"],
                 lambda x: x["is_admin"],
                 lambda x: x["role"] == "administrator")
        for t in tests:
            hit = next((x for x in pool if t(x)), None)
            if hit:
                return hit
        return None

    async def resolve_teams(self, procs: List[dict], exclude: Iterable[str] = ()) -> List[dict]:
        """The people looking after each case today, using live accounts only."""
        gone = set(exclude)
        ids = {str(i) for p in procs for i in (
            p.get("student_id"), p.get("supervisor_id"), p.get("implant_incharge_id"), p.get("created_by_id"),
            *((p.get("maintenance") or {}).get(k) for k in ("clinician_id", "incharge_id", "pg_id"))) if i and ObjectId.is_valid(str(i))}
        people = await self._people({"_id": {"$in": [ObjectId(i) for i in ids]}}) if ids else {}

        def org_of(p):
            return p.get("org_id") or next((people[str(p.get(k))]["org_id"] for k in ("student_id", "supervisor_id", "created_by_id")
                                            if str(p.get(k)) in people and people[str(p.get(k))]["org_id"]), None)
        orgs = {org_of(p) for p in procs} - {None}
        leads = (await self._people({"org_id": {"$in": list(orgs)}, "$or": [
            {"role": {"$in": ["implant_incharge", "chief_dentist", "administrator"]}}, {"is_admin": True}]})) if orgs else {}
        lead_list = [x for x in leads.values() if x["id"] not in gone]

        out = []
        for p in procs:
            m, org = p.get("maintenance") or {}, org_of(p)

            def live(i, roles=None):
                u = people.get(str(i)) if i else None
                ok = u and u["active"] and u["id"] not in gone and (not org or u["org_id"] == org) and (not roles or u["role"] in roles)
                return u if ok else None
            faculty = ("supervisor", *LEAD_ROLES)
            clinician = live(m.get("clinician_id"), faculty) or live(p.get("supervisor_id"), faculty) or live(p.get("created_by_id"), faculty)
            incharge = live(m.get("incharge_id"), LEAD_ROLES) or live(p.get("implant_incharge_id"), LEAD_ROLES)
            lead = self._lead_for(lead_list, org, p.get("department_id"))
            fallback = bool(m.get("clinician_fallback")) and bool(clinician) and clinician["id"] == m.get("clinician_id")
            if not clinician:
                clinician, fallback = incharge or lead, True
            incharge_fallback = not incharge
            incharge = incharge or lead
            pg = live(m["pg_id"], ("student",)) if "pg_id" in m else live(p.get("student_id"), ("student",))
            brief = (lambda u: {"id": u["id"], "name": u["name"], "role": u["role"]} if u else None)
            out.append({"clinician": brief(clinician), "incharge": brief(incharge), "pg": brief(pg),
                        "needs_clinician": fallback, "needs_incharge": incharge_fallback, "org_id": org})
        return out

    async def resolve_team(self, proc: dict, exclude: Iterable[str] = ()) -> dict:
        return (await self.resolve_teams([proc], exclude))[0]

    @staticmethod
    def can_submit(proc: dict, team: dict, user: dict) -> bool:
        """Follow-up clinician, the PG assigned to the visits, or an In-Charge /
        College Admin who can open the case (checked before this is called)."""
        uid = str(user["_id"])
        return user.get("role") in LEAD_ROLES or uid in {(team[k] or {}).get("id") for k in ("clinician", "pg", "incharge")}

    # -- somebody leaves --
    async def _cases_of(self, uid: str) -> List[dict]:
        q = {"$or": [{f: uid} for f in PEOPLE_FIELDS] + [{"transfer_request.to_student_id": uid}]}
        return await self.db.procedures.find(q).to_list(None)

    @staticmethod
    def _split(cases: List[dict], uid: str) -> dict:
        """Which of this person's cases need somebody new, and in which place."""
        out = {"completed": [], "ongoing_student": [], "ongoing_supervisor": [], "ongoing_incharge": [], "other": []}
        for p in cases:
            m, used = p.get("maintenance") or {}, False
            if p.get("status") == "completed":
                pg_now = m["pg_id"] if "pg_id" in m else p.get("student_id")
                if uid in (m.get("clinician_id") or p.get("supervisor_id") or p.get("created_by_id"),
                           m.get("incharge_id") or p.get("implant_incharge_id"), pg_now):
                    out["completed"].append(p)
                    used = True
            elif p.get("status") not in CLOSED_STATUSES and not p.get("archived"):
                if p.get("student_id") == uid:
                    out["ongoing_student"].append(p)
                    used = True
                # A faculty member who runs the case without a PG is its supervisor here.
                if p.get("supervisor_id") == uid or (p.get("created_by_id") == uid and not p.get("student_id")):
                    out["ongoing_supervisor"].append(p)
                    used = True
                if p.get("implant_incharge_id") == uid:
                    out["ongoing_incharge"].append(p)
                    used = True
            if not used:
                out["other"].append(p)
        return out

    async def _candidates(self, org_id: Optional[str], departments: List[str], exclude: str) -> dict:
        people = [u for u in (await self._people({"org_id": org_id})).values() if u["active"] and u["id"] != exclude] if org_id else []

        def pick(roles):
            rows = [u for u in people if u["role"] in roles or (u["is_admin"] and "implant_incharge" in roles)]
            near = [u for u in rows if set(u["departments"]) & set(departments) or u["is_admin"] or not u["departments"]] if departments else rows
            return [{"id": u["id"], "name": u["name"], "role": u["role"]} for u in sorted(near, key=lambda u: u["name"].lower())]
        return {"students": pick(("student",)), "supervisors": pick(("supervisor", "implant_incharge")), "incharges": pick(("implant_incharge",))}

    async def _load_leaver(self, user_id: str, actor: dict) -> dict:
        if norm_role(actor.get("role")) not in LEAD_ROLES:
            raise HTTPException(status_code=403, detail="Only an Implant In-Charge or College Admin can do this")
        target = await self.db.users.find_one({"_id": ObjectId(user_id)}) if ObjectId.is_valid(user_id) else None
        if not target:
            raise HTTPException(status_code=404, detail="User not found")
        self.assert_can_manage(target, actor)
        if str(target["_id"]) == str(actor["_id"]):
            raise HTTPException(status_code=400, detail="You can't mark yourself as left. Ask the College Admin.")
        if target.get("is_admin") or target.get("role") == "super_admin":
            raise HTTPException(status_code=400, detail="This is the College Admin's account. Contact Implanr support to change the College Admin first.")
        if norm_role(target.get("role")) in LEAD_ROLES and not (actor.get("is_admin") or actor.get("is_super_admin")):
            raise HTTPException(status_code=403, detail="Only the College Admin can mark an Implant In-Charge as left")
        return target

    async def leave_preview(self, user_id: str, actor: dict) -> dict:
        target = await self._load_leaver(user_id, actor)
        uid, parts = str(target["_id"]), None
        parts = self._split(await self._cases_of(uid), uid)
        teams = await self.resolve_teams(parts["completed"], exclude=[uid])
        depts = target.get("department_ids") or [target.get("department_id")]
        receivers: Dict[str, int] = {}
        for t in teams:
            n = (t["clinician"] or {}).get("name") or "Nobody available"
            receivers[n] = receivers.get(n, 0) + 1

        def row(p):
            return {"id": str(p["_id"]), "patient_name": p.get("patient_name"), "registration_number": p.get("registration_number"), "case_number": p.get("case_number"),
                    "procedure_type": p.get("implant_procedure_type"), "status": p.get("status"), "supervisor_name": p.get("supervisor_name")}
        # Which place on the completed cases needs somebody new.
        as_clinician = sum(((p.get("maintenance") or {}).get("clinician_id") or p.get("supervisor_id") or p.get("created_by_id")) == uid for p in parts["completed"])
        as_incharge = sum(((p.get("maintenance") or {}).get("incharge_id") or p.get("implant_incharge_id")) == uid for p in parts["completed"])
        studies = await self.db.research_studies.count_documents({"status": {"$nin": ["locked", "closed", "archived"]}, "$or": [
            {"pi_user_id": uid}, {"guide_user_id": uid}, {"members.user_id": uid}]})
        return {"user": {"id": uid, "name": target.get("name"), "role": norm_role(target.get("role")), "already_left": bool(target.get("left_at"))},
                "completed": len(parts["completed"]), "completed_as_clinician": as_clinician, "completed_as_incharge": as_incharge, "completed_receivers": [{"name": k, "count": v} for k, v in sorted(receivers.items(), key=lambda x: -x[1])],
                "ongoing_student": [row(p) for p in parts["ongoing_student"]], "ongoing_supervisor": len(parts["ongoing_supervisor"]),
                "ongoing_incharge": len(parts["ongoing_incharge"]), "active_studies": studies,
                "candidates": await self._candidates(target.get("org_id"), [d for d in depts if d], uid), "reasons": REASONS}

    @staticmethod
    def _entry(kind: str, frm: Optional[dict], to: Optional[dict], actor: dict, reason: str, note: str) -> dict:
        return {"kind": kind, "from_id": (frm or {}).get("id"), "from_name": (frm or {}).get("name"), "to_id": (to or {}).get("id"),
                "to_name": (to or {}).get("name"), "by_id": str(actor.get("_id") or ""), "by_name": actor.get("name") or "System",
                "reason": reason, "note": note, "at": datetime.now(timezone.utc).isoformat()}

    def _swap_pg(self, p: dict, new: dict, actor: dict, reason: str, note: str) -> dict:
        """Ongoing case → another PG at once (the outgoing PG is not there to
        run the normal two-approval transfer)."""
        old = {"id": p.get("student_id"), "name": p.get("student_name")}
        now, at = datetime.now(timezone.utc).isoformat(), _phase_index(p)
        prev = list(p.get("previous_students") or [])
        if old["id"] and old["id"] not in prev:
            prev.append(old["id"])
        sets = {"student_id": new["id"], "student_name": new["name"], "previous_students": [i for i in prev if i != new["id"]],
                "transfer_count": int(p.get("transfer_count") or 0) + 1}
        if p.get("assistant_id") == new["id"]:
            sets.update(assistant_id="", assistant_name="", assistant_notified_at=None)
        sets.update(creator_handover(p, new["id"], new["name"]))
        return {"$set": sets, "$push": {
            "transfer_history": {"id": str(ObjectId()), "from_student_id": old["id"], "from_student_name": old["name"], "to_student_id": new["id"],
                                 "to_student_name": new["name"], "reason": reason, "completed_at": now, "at_phase": at, "next_phase": min(at + 1, 4),
                                 "handoff_summary": note or f"Reassigned by {actor.get('name') or 'the In-Charge'}: {reason}."},
            "continuity_history": self._entry("student", old, new, actor, reason, note)}, "$unset": {"continuity_flags.student": ""}}

    async def _hand_over(self, target: dict, actor: dict, reason: str, note: str, supervisor_to: Optional[dict] = None,
                         incharge_to: Optional[dict] = None, completed_pg: Optional[dict] = None, pg_map: Optional[Dict[str, dict]] = None) -> dict:
        """Move everything this person holds. With no choice given the In-Charge
        stands in and the case is flagged. Safe to run again."""
        uid, me = str(target["_id"]), {"id": str(target["_id"]), "name": target.get("name")}
        parts = self._split(await self._cases_of(uid), uid)
        counts, told, now = {"completed": 0, "ongoing": 0}, {}, datetime.now(timezone.utc).isoformat()

        def tell(person: Optional[dict], p: dict):
            if person and person["id"] != str(actor.get("_id")):
                told.setdefault(person["id"], set()).add(str(p["_id"]))

        teams = await self.resolve_teams(parts["completed"], exclude=[uid])
        for p, team in zip(parts["completed"], teams):
            m, sets, log = p.get("maintenance") or {}, {}, []
            was_clinician = (m.get("clinician_id") or p.get("supervisor_id") or p.get("created_by_id")) == uid
            if was_clinician:
                to = supervisor_to or team["clinician"]
                sets.update({"maintenance.clinician_id": (to or {}).get("id"), "maintenance.clinician_name": (to or {}).get("name"),
                             "maintenance.clinician_fallback": not supervisor_to and team["needs_clinician"]})
                log.append(self._entry("clinician", me, to, actor, reason, note))
                tell(to, p)
            if (m.get("incharge_id") or p.get("implant_incharge_id")) == uid:
                to = incharge_to or team["incharge"]
                sets.update({"maintenance.incharge_id": (to or {}).get("id"), "maintenance.incharge_name": (to or {}).get("name")})
                log.append(self._entry("incharge", me, to, actor, reason, note))
                tell(to, p)
            if (m["pg_id"] if "pg_id" in m else p.get("student_id")) == uid:
                sets.update({"maintenance.pg_id": (completed_pg or {}).get("id", ""), "maintenance.pg_name": (completed_pg or {}).get("name", "")})
                clin = team["clinician"]
                if not was_clinician and not m.get("clinician_id"):
                    sets.update({"maintenance.clinician_id": (clin or {}).get("id"), "maintenance.clinician_name": (clin or {}).get("name"),
                                 "maintenance.clinician_fallback": team["needs_clinician"]})
                log.append(self._entry("followup", me, completed_pg or clin, actor, reason, note))
                tell(clin, p)
                tell(completed_pg, p)
            sets["maintenance.updated_at"] = now
            await self.db.procedures.update_one({"_id": p["_id"]}, {"$set": sets, "$push": {"continuity_history": {"$each": log}}})
            counts["completed"] += 1

        ongoing_ids = set()
        for p in parts["ongoing_student"]:
            new = (pg_map or {}).get(str(p["_id"]))
            if new:
                await self.db.procedures.update_one({"_id": p["_id"], "student_id": uid}, self._swap_pg(p, new, actor, reason, note))
                tell(new, p)
            else:
                await self.db.procedures.update_one({"_id": p["_id"]}, {"$set": {"continuity_flags.student": True}})
            ongoing_ids.add(str(p["_id"]))
        for key, slot, chosen in (("ongoing_supervisor", SUPERVISOR_SLOT, supervisor_to), ("ongoing_incharge", INCHARGE_SLOT, incharge_to)):
            fallback_teams = await self.resolve_teams(parts[key], exclude=[uid])
            for p, team in zip(parts[key], fallback_teams):
                to = chosen or team["incharge"]
                id_f, name_f, flag = slot
                sets = {id_f: (to or {}).get("id"), name_f: (to or {}).get("name")}
                if key == "ongoing_supervisor" and p.get("created_by_id") == uid and not p.get("student_id") and to:
                    # Phase forms are submitted by the creator when there is no PG.
                    sets.update({"created_by_id": to["id"], "created_by_name": to["name"], "created_by_role": to["role"],
                                 "original_created_by_id": p.get("original_created_by_id") or uid,
                                 "original_created_by_name": p.get("original_created_by_name") or p.get("created_by_name")})
                    if p.get("supervisor_id") != uid:
                        sets.pop(id_f), sets.pop(name_f)
                upd: Dict[str, Any] = {"$push": {"continuity_history": self._entry(flag, me, to, actor, reason, note)}}
                if chosen:
                    upd["$unset"] = {f"continuity_flags.{flag}": ""}
                else:
                    sets[f"continuity_flags.{flag}"] = True
                upd["$set"] = sets
                await self.db.procedures.update_one({"_id": p["_id"]}, upd)
                tell(to, p)
                ongoing_ids.add(str(p["_id"]))
        counts["ongoing"] = len(ongoing_ids)

        # Loose ends: pending transfers to them, assistant places, and the
        # people a referred case goes back to.
        open_case = {"status": {"$nin": ["completed", *CLOSED_STATUSES]}}
        await self.db.procedures.update_many({"transfer_request.to_student_id": uid}, {"$unset": {"transfer_request": ""}})
        await self.db.procedures.update_many({"transfer_request.from_student_id": uid}, {"$unset": {"transfer_request": ""}})
        async for r in self.db.case_referrals.find({"approver_ids": uid, "status": {"$in": ["pending_supervisor_approval", "pending_incharge_approval"]}}):
            p = await self.db.procedures.find_one({"_id": ObjectId(r["case_id"])}) if ObjectId.is_valid(str(r.get("case_id"))) else None
            to = supervisor_to if r["status"] == "pending_supervisor_approval" else incharge_to
            to = to or (await self.resolve_team(p, exclude=[uid]))["incharge"] if p else None
            left = [i for i in r["approver_ids"] if i != uid]
            await self.db.case_referrals.update_one({"_id": r["_id"]}, {"$set": {"approver_ids": left + ([to["id"]] if to and to["id"] not in left else [])}})
        await self.db.procedures.update_many({**open_case, "assistant_id": uid}, {"$set": {"assistant_id": "", "assistant_name": "", "assistant_notified_at": None}})
        async for p in self.db.procedures.find({**open_case, "$or": [{"original_student_id": uid}, {"original_supervisor_id": uid}]}):
            sets = {}
            if p.get("original_supervisor_id") == uid:
                to = supervisor_to or (await self.resolve_team(p, exclude=[uid]))["incharge"]
                sets.update(original_supervisor_id=(to or {}).get("id"), original_supervisor_name=(to or {}).get("name"))
                if not supervisor_to:
                    sets["continuity_flags.supervisor"] = True
            if p.get("original_student_id") == uid:
                new = (pg_map or {}).get(str(p["_id"]))
                if new:
                    sets.update(original_student_id=new["id"], original_student_name=new["name"])
                else:
                    sets["continuity_flags.student"] = True
            await self.db.procedures.update_one({"_id": p["_id"]}, {"$set": sets})

        for rid, case_ids in told.items():
            n = len(case_ids)
            doc = {"user_id": rid, "type": "assigned_handover", "read": False, "created_at": datetime.utcnow(),
                   "message": f"{n} case{'s' if n != 1 else ''} handed over to you from {target.get('name') or 'a colleague'}. See Maintenance or My Cases."}
            if n == 1:
                doc["procedure_id"] = next(iter(case_ids))
            await self.db.notifications.insert_one(doc)
        return counts

    async def mark_left(self, user_id: str, body: "MarkLeftBody", actor: dict, request: Optional[Request]) -> dict:
        target = await self._load_leaver(user_id, actor)
        uid = str(target["_id"])
        if target.get("left_at") and target.get("disabled"):
            raise HTTPException(status_code=409, detail="This person is already marked as left")
        parts = self._split(await self._cases_of(uid), uid)
        depts = [d for d in (target.get("department_ids") or [target.get("department_id")]) if d]
        cand = await self._candidates(target.get("org_id"), depts, uid)

        def choose(kind: str, pid: Optional[str], label: str) -> Optional[dict]:
            if not pid:
                return None
            hit = next((c for c in cand[kind] if c["id"] == pid), None)
            if not hit:
                raise HTTPException(status_code=400, detail=f"Choose a valid {label} from your college")
            return hit
        sup, inc = choose("supervisors", body.supervisor_to, "Supervisor"), choose("incharges", body.incharge_to, "Implant In-Charge")
        cpg, default_pg = choose("students", body.completed_pg, "PG student"), choose("students", body.ongoing_pg, "PG student")
        pg_map = {str(p["_id"]): choose("students", (body.ongoing or {}).get(str(p["_id"])), "PG student") or default_pg for p in parts["ongoing_student"]}
        missing = [p for p in parts["ongoing_student"] if not pg_map[str(p["_id"])]]
        if missing:
            raise HTTPException(status_code=400, detail=f"Choose a PG student for {len(missing)} ongoing case{'s' if len(missing) != 1 else ''} first")
        for p in await self.db.procedures.find({"original_student_id": uid, "status": {"$nin": ["completed", *CLOSED_STATUSES]}}, {"_id": 1}).to_list(None):
            if default_pg:
                pg_map.setdefault(str(p["_id"]), default_pg)
        # Nobody at all to receive a case → stop before anything moves.
        for key in ("completed", "ongoing_supervisor", "ongoing_incharge"):
            for t in await self.resolve_teams(parts[key], exclude=[uid]):
                if (key == "completed" and not (t["clinician"] or sup)) or (key == "ongoing_supervisor" and not (t["incharge"] or sup)) \
                        or (key == "ongoing_incharge" and not (t["incharge"] or inc)):
                    raise HTTPException(status_code=400, detail="There is no In-Charge or College Admin to receive these cases. Add one first.")

        # One handover at a time for the same person (10 minutes covers a crash).
        started = datetime.utcnow()
        lock = await self.db.users.update_one({"_id": target["_id"], "$or": [{"leaving_since": None}, {"leaving_since": {"$lt": started - timedelta(minutes=10)}}]},
                                              {"$set": {"leaving_since": started}})
        if not lock.modified_count:
            raise HTTPException(status_code=409, detail="This person is already being marked as left. Please wait a moment.")
        reason = REASONS.get(body.reason, REASONS["other"])
        try:
            counts = await self._hand_over(target, actor, reason, (body.note or "").strip(), sup, inc, cpg, pg_map)
        except Exception:
            await self.db.users.update_one({"_id": target["_id"]}, {"$unset": {"leaving_since": ""}})
            raise
        now = datetime.utcnow()
        await self.db.users.update_one({"_id": target["_id"]}, {
            "$set": {"disabled": True, "disabled_at": now, "left_at": now, "left_on": body.left_on or now.strftime("%Y-%m-%d"),
                     "left_reason": body.reason if body.reason in REASONS else "other", "left_by_id": str(actor["_id"]), "left_by_name": actor.get("name")},
            "$unset": {"push_token": "", "push_tokens": "", "leaving_since": ""}})
        await self.db.refresh_tokens.delete_many({"user_id": uid})
        await self.log_access(action="user_marked_left", resource_type="user", resource_id=uid, user=actor, request=request,
                              extra={"reason": reason, **counts})
        return {"ok": True, "message": f"{target.get('name')} is marked as left.", **counts}

    async def handover_on_self_delete(self, target: dict, actor: dict) -> dict:
        """App stores require that people can delete their own account, so this
        never blocks: the In-Charge stands in and the cases are flagged."""
        return await self._hand_over(target, actor, "Account deleted", "")

    async def expire_transfer(self, proc: dict) -> bool:
        tr = {**proc["transfer_request"], "status": "timed_out", "timed_out_at": datetime.now(timezone.utc).isoformat()}
        res = await self.db.procedures.update_one({"_id": proc["_id"], "transfer_request.id": tr.get("id"), "transfer_request.status": "pending_recipient"},
                                                  {"$set": {"last_transfer_attempt": tr}, "$unset": {"transfer_request": ""}})
        if not res.modified_count:
            return False
        for uid in {tr.get("from_student_id"), tr.get("initiated_by_id"), tr.get("to_student_id")} - {None, ""}:
            await self.db.notifications.insert_one({
                "user_id": uid, "procedure_id": str(proc["_id"]), "type": "transfer_declined", "read": False, "created_at": datetime.utcnow(),
                "message": f"The transfer to {tr.get('to_student_name') or 'the chosen PG'} expired without an answer. {tr.get('from_student_name') or 'The current PG'} keeps the case."})
        return True

    async def expire_transfers(self) -> int:
        n = 0
        async for p in self.db.procedures.find({"transfer_request.status": "pending_recipient"}, {"transfer_request": 1}):
            if transfer_expired(p["transfer_request"]):
                n += await self.expire_transfer(p)
        return n

    async def my_approvals(self, user: dict) -> List[dict]:
        """Follow-up visits waiting for this person, by today's team. Not limited
        to recent cases: follow-ups belong to old ones."""
        role, uid = user.get("role"), str(user["_id"])
        if role not in ("supervisor", *LEAD_ROLES):
            return []
        scope = await self.scope_match(user) if role in LEAD_ROLES else {"$or": [{"maintenance.clinician_id": uid}, {"supervisor_id": uid}, {"created_by_id": uid}]}
        procs = await self.db.procedures.find({"$and": [
            {"archived": {"$ne": True}, "status": "completed", "followups.status": {"$in": ["pending_supervisor", "pending_incharge"]}}, *([scope] if scope else [])]},
            self._LIST_FIELDS).to_list(5000)
        out = []
        for p, t in zip(procs, await self.resolve_teams(procs)):
            fu = (p.get("followups") or [{}])[-1]
            place = {"pending_supervisor": "clinician", "pending_incharge": "incharge"}.get(fu.get("status"))
            clin, inc = ((t[k] or {}).get("id") for k in ("clinician", "incharge"))
            if place and uid == (clin if place == "clinician" or clin == inc else inc):
                out.append({"id": str(p["_id"]), "patient_name": p.get("patient_name"), "implant_procedure_type": p.get("implant_procedure_type"),
                            "followups": [{"label": fu.get("label"), "status": fu.get("status"), "date": fu.get("date")}]})
        return sorted(out, key=lambda x: str(x["followups"][0]["date"] or ""))

    async def holds_cases(self, uid: str) -> int:
        return await self.db.procedures.count_documents({"$or": [{f: uid} for f in PEOPLE_FIELDS] + [{"previous_students": uid}]})

    # -- one case --
    async def _case(self, procedure_id: str, user: dict) -> dict:
        p = await self.db.procedures.find_one({"_id": ObjectId(procedure_id)}) if ObjectId.is_valid(procedure_id) else None
        if not p:
            raise HTTPException(status_code=404, detail="Procedure not found")
        await self.assert_case(p, user)
        return p

    async def case_team(self, procedure_id: str, user: dict) -> dict:
        p = await self._case(procedure_id, user)
        team, uid, lead = await self.resolve_team(p), str(user["_id"]), user.get("role") in LEAD_ROLES
        involved = uid in {str(p.get(k)) for k in ("student_id", "supervisor_id", "created_by_id", "implant_incharge_id")} \
            or uid in (p.get("previous_students") or []) or on_followup_team(p, uid)
        if user.get("role") == "nurse" or not (lead or involved):
            raise HTTPException(status_code=403, detail="Access denied")
        completed = p.get("status") == "completed"
        manage = lead or (completed and uid == (team["clinician"] or {}).get("id"))
        out = {"completed": completed, "team": {k: team[k] for k in ("clinician", "incharge", "pg", "needs_clinician", "needs_incharge")},
               "treating": {"student": p.get("student_name"), "supervisor": p.get("supervisor_name"), "incharge": p.get("implant_incharge_name")},
               "flags": p.get("continuity_flags") or {}, "history": list(reversed(p.get("continuity_history") or []))[:50],
               "can_submit": completed and self.can_submit(p, team, user), "can_manage": manage, "can_change_faculty": lead}
        if completed:
            out["recall"] = recall_info(p)
        if manage:
            out["candidates"] = await self._candidates(team["org_id"], [p["department_id"]] if p.get("department_id") else [], "")
        return out

    async def assign(self, procedure_id: str, body: "AssignBody", user: dict, request: Optional[Request]) -> dict:
        p = await self._case(procedure_id, user)
        completed, lead = p.get("status") == "completed", user.get("role") in LEAD_ROLES
        if p.get("status") in CLOSED_STATUSES:
            raise HTTPException(status_code=400, detail="This case is closed")
        team = await self.resolve_team(p)
        if not (lead or (completed and str(user["_id"]) == (team["clinician"] or {}).get("id"))):
            raise HTTPException(status_code=403, detail="Only the follow-up clinician, the Implant In-Charge or the College Admin can change this")
        if not lead and (body.clinician_id or body.incharge_id):
            raise HTTPException(status_code=403, detail="Only the Implant In-Charge or College Admin can change the faculty")
        cand = await self._candidates(team["org_id"], [p["department_id"]] if p.get("department_id") else [], "")

        def choose(kind, pid, label):
            hit = next((c for c in cand[kind] if c["id"] == pid), None)
            if not hit:
                raise HTTPException(status_code=400, detail=f"Choose a valid {label} from your college")
            return hit
        reason, note = (body.reason or "").strip() or "Reassigned", ""
        sets, unset, log, told = {}, {}, [], []
        if completed:
            for value, key, kind, label in ((body.clinician_id, "clinician", "supervisors", "Supervisor"), (body.incharge_id, "incharge", "incharges", "Implant In-Charge")):
                if value and (value != (team[key] or {}).get("id") or team[f"needs_{key}"]):
                    to = choose(kind, value, label)
                    sets.update({f"maintenance.{key}_id": to["id"], f"maintenance.{key}_name": to["name"]})
                    if key == "clinician":
                        sets["maintenance.clinician_fallback"] = False
                    log.append(self._entry(key, team[key], to, user, reason, note))
                    told.append(to["id"])
            if body.pg_id is not None and body.pg_id != ((team["pg"] or {}).get("id") or ""):
                to = choose("students", body.pg_id, "PG student") if body.pg_id else None
                sets.update({"maintenance.pg_id": (to or {}).get("id", ""), "maintenance.pg_name": (to or {}).get("name", "")})
                log.append(self._entry("pg", team["pg"], to, user, reason, note))
                told += [to["id"]] if to else []
            if body.recall_months and body.recall_months != recall_info(p)["recall_months"]:
                sets["maintenance.recall_months"] = body.recall_months
        else:
            flags = p.get("continuity_flags") or {}
            if body.pg_id and body.pg_id != p.get("student_id"):
                if not flags.get("student"):
                    raise HTTPException(status_code=400, detail="Use Transfer Case to move an ongoing case to another PG")
                to = choose("students", body.pg_id, "PG student")
                await self.db.procedures.update_one({"_id": p["_id"]}, self._swap_pg(p, to, user, reason, note))
                told.append(to["id"])
            for value, slot, kind, label in ((body.clinician_id, SUPERVISOR_SLOT, "supervisors", "Supervisor"), (body.incharge_id, INCHARGE_SLOT, "incharges", "Implant In-Charge")):
                if value:
                    to = choose(kind, value, label)
                    if value != p.get(slot[0]):
                        sets.update({slot[0]: to["id"], slot[1]: to["name"]})
                        log.append(self._entry(slot[2], {"id": p.get(slot[0]), "name": p.get(slot[1])}, to, user, reason, note))
                        told.append(to["id"])
                    unset[f"continuity_flags.{slot[2]}"] = ""
        if sets or unset or log:
            upd: Dict[str, Any] = {"$set": {**sets, "updated_at": datetime.utcnow()}}
            if completed:
                upd["$set"]["maintenance.updated_at"] = datetime.now(timezone.utc).isoformat()
            if log:
                upd["$push"] = {"continuity_history": {"$each": log}}
            if unset:
                upd["$unset"] = unset
            await self.db.procedures.update_one({"_id": p["_id"]}, upd)
        for rid in set(told) - {str(user["_id"])}:
            await self.db.notifications.insert_one({"user_id": rid, "procedure_id": procedure_id, "type": "assigned", "read": False,
                                                    "created_at": datetime.utcnow(),
                                                    "message": f"{user.get('name') or 'Your In-Charge'} assigned you to {'the follow-up of' if completed else 'the case of'} {p.get('patient_name') or 'a patient'}."})
        await self.log_access(action="case_team_changed", resource_type="procedure", resource_id=procedure_id, user=user, request=request,
                              extra={"changes": [f"{e['kind']}: {e['from_name'] or '-'} > {e['to_name'] or '-'}" for e in log]})
        return await self.case_team(procedure_id, user)

    # -- department maintenance list --
    _LIST_FIELDS = {k: 1 for k in (
        "patient_name", "registration_number", "case_number", "mobile_number", "implant_procedure_type", "status", "followups.date", "followups.status", "followups.label",
        "org_id", "department_id", "student_id", "student_name", "supervisor_id", "supervisor_name", "implant_incharge_id", "created_by_id", "maintenance",
        "continuity_flags", "phase4_step2_done_date", "treatment_completed_at", "completed_at")}

    async def maintenance_rows(self, user: dict) -> List[dict]:
        role, uid = user.get("role"), str(user["_id"])
        if role == "nurse":
            raise HTTPException(status_code=403, detail="Insufficient role")
        lead = role in LEAD_ROLES
        if lead:
            scope = await self.scope_match(user)
        elif role == "supervisor":
            scope = {"$or": [{"maintenance.clinician_id": uid}, {"supervisor_id": uid}, {"created_by_id": uid}]}
        else:
            scope = {"$or": [{"maintenance.pg_id": uid}, {"student_id": uid}]}
        state = {"$or": [{"status": "completed"}, *([{f"continuity_flags.{f}": True, "status": {"$nin": list(CLOSED_STATUSES)}}
                                                     for f in ("student", "supervisor", "incharge")] if lead else [])]}
        procs = await self.db.procedures.find({"$and": [{"archived": {"$ne": True}}, state, *([scope] if scope else [])]}, self._LIST_FIELDS).to_list(20000)
        rows = []
        for p, t in zip(procs, await self.resolve_teams(procs)):
            if not lead and uid != ((t["clinician"] if role == "supervisor" else t["pg"]) or {}).get("id"):
                continue
            completed, flags = p.get("status") == "completed", p.get("continuity_flags") or {}
            needs = [n for n, on in (("Follow-up clinician", completed and t["needs_clinician"]), ("PG student", not completed and flags.get("student")),
                                     ("Supervisor", not completed and flags.get("supervisor")), ("In-Charge", not completed and flags.get("incharge"))) if on]
            fus = p.get("followups") or []
            rows.append({"id": str(p["_id"]), "patient_name": p.get("patient_name"), "registration_number": p.get("registration_number"), "case_number": p.get("case_number"),
                         "mobile_number": p.get("mobile_number"), "procedure_type": p.get("implant_procedure_type"), "completed": completed,
                         "treated_by": p.get("student_name") or p.get("supervisor_name"), "clinician": (t["clinician"] or {}).get("name"),
                         "pg": (t["pg"] or {}).get("name"), "needs": needs,
                         "awaiting_approval": bool(fus and str(fus[-1].get("status")).startswith("pending")),
                         **(recall_info(p) if completed else {"recall_status": "ongoing", "next_due": None, "days_to_due": None, "visits": 0, "last_visit": None})})
        return rows

    # -- weekly summary: one notification per person, no patient names --
    async def run_digest(self) -> int:
        cases = await self.db.procedures.find({"$and": [{"archived": {"$ne": True}}, {"$or": [
            {"status": "completed"}, *({f"continuity_flags.{f}": True, "status": {"$nin": list(CLOSED_STATUSES)}} for f in ("student", "supervisor", "incharge"))]}]},
            self._LIST_FIELDS).to_list(None)
        tally: Dict[str, Dict[str, int]] = {}

        def add(person, key):
            if person:
                tally.setdefault(person["id"], {"due": 0, "overdue": 0, "unassigned": 0})[key] += 1
        for p, t in zip(cases, await self.resolve_teams(cases)):
            if p.get("status") != "completed":
                add(t["incharge"], "unassigned")
                continue
            if t["needs_clinician"]:
                add(t["incharge"], "unassigned")
            status = recall_info(p)["recall_status"]
            if status in ("due", "overdue"):
                who = {x["id"]: x for x in (t["clinician"], t["pg"], t["incharge"] if status == "overdue" else None) if x}
                for x in who.values():
                    add(x, status)
        sent, now = 0, datetime.utcnow()
        for uid, n in tally.items():
            # Only one server process wins the week for each person.
            await self.db.maintenance_digests.update_one({"_id": uid}, {"$setOnInsert": {"sent_at": datetime(2000, 1, 1)}}, upsert=True)
            won = await self.db.maintenance_digests.update_one({"_id": uid, "sent_at": {"$lt": now - timedelta(days=DIGEST_EVERY_DAYS)}}, {"$set": {"sent_at": now, **n}})
            if not won.modified_count:
                continue
            bits = [f"{n['overdue']} overdue" if n["overdue"] else "", f"{n['due']} due soon" if n["due"] else "",
                    f"{n['unassigned']} waiting to be assigned" if n["unassigned"] else ""]
            await self.db.notifications.insert_one({"user_id": uid, "type": "recall_digest", "read": False, "created_at": now,
                                                    "message": f"Implant maintenance: {', '.join(b for b in bits if b)}. Open Maintenance to see the patients."})
            sent += 1
        return sent

    # -- older cases: store the college and department on the case itself --
    async def backfill_ownership(self) -> int:
        people = await self._people({"org_id": {"$ne": None}})
        done = 0
        async for p in self.db.procedures.find({"$or": [{"org_id": None}, {"department_id": None}]}, {
                k: 1 for k in ("org_id", "department_id", "student_id", "original_student_id", "supervisor_id", "original_supervisor_id", "created_by_id")}):
            # Before any referral reassignment: the original people own the case.
            named = [people.get(str(p.get(k))) for k in ("original_student_id", "student_id", "original_supervisor_id", "supervisor_id", "created_by_id")]
            named = [u for u in named if u]
            org = p.get("org_id") or next((u["org_id"] for u in named), None)
            dept = p.get("department_id") or next((u["departments"][0] for u in named if u["org_id"] == org and u["departments"]), None)
            sets = {k: v for k, v in (("org_id", org), ("department_id", dept)) if v and not p.get(k)}
            if sets:
                await self.db.procedures.update_one({"_id": p["_id"], **{k: None for k in sets}}, {"$set": sets})
                done += 1
        return done

    async def logbook(self, user_id: str, user: dict) -> tuple:
        uid = str(user["_id"]) if user_id == "me" else user_id
        target = await self.db.users.find_one({"_id": ObjectId(uid)}) if ObjectId.is_valid(uid) else None
        if not target:
            raise HTTPException(status_code=404, detail="User not found")
        if uid != str(user["_id"]):
            if user.get("role") not in LEAD_ROLES:
                raise HTTPException(status_code=403, detail="Access denied")
            self.assert_can_manage(target, user)
        cases = await self.db.procedures.find({"status": {"$ne": "draft"}, "$or": [
            {k: uid} for k in ("student_id", "previous_students", "supervisor_id", "assistant_id", "created_by_id", "original_created_by_id")]}).to_list(None)
        return target, logbook_rows(cases, uid)


def _phase_index(p: dict) -> int:
    def both(k):
        return p.get(f"supervisor_{k}_approved") and p.get(f"implant_incharge_{k}_approved")
    for n, k in ((4, "final_delivery"), (4, "stage2_prosthetic"), (3, "stage2_surgical"), (2, "phase2"), (1, "phase1")):
        if both(k):
            return n
    return 0


# ── API ────────────────────────────────────────────────────────────────────

class MarkLeftBody(BaseModel):
    reason: str = Field("course_completed", max_length=40)
    left_on: Optional[str] = Field(None, pattern=r"^\d{4}-\d{2}-\d{2}$")
    note: Optional[str] = Field("", max_length=1000)
    supervisor_to: Optional[str] = Field(None, max_length=64)
    incharge_to: Optional[str] = Field(None, max_length=64)
    completed_pg: Optional[str] = Field(None, max_length=64)
    ongoing_pg: Optional[str] = Field(None, max_length=64)      # for every ongoing case ...
    ongoing: Dict[str, str] = {}                                # ... unless named here: case id → PG id


class AssignBody(BaseModel):
    clinician_id: Optional[str] = Field(None, max_length=64)
    incharge_id: Optional[str] = Field(None, max_length=64)
    pg_id: Optional[str] = Field(None, max_length=64)           # "" = no PG
    recall_months: Optional[int] = Field(None, ge=1, le=36)
    reason: Optional[str] = Field("", max_length=300)


def build_router(svc: ContinuityService, get_current_user) -> APIRouter:
    r = APIRouter(prefix="/continuity", tags=["case-continuity"])

    @r.get("/users/{user_id}/leaving")
    async def leaving(user_id: str, current_user: dict = Depends(get_current_user)):
        return await svc.leave_preview(user_id, current_user)

    @r.post("/users/{user_id}/mark-left")
    async def mark_left(user_id: str, body: MarkLeftBody, request: Request, current_user: dict = Depends(get_current_user)):
        return await svc.mark_left(user_id, body, current_user, request)

    @r.get("/cases/{procedure_id}")
    async def case_team(procedure_id: str, current_user: dict = Depends(get_current_user)):
        return await svc.case_team(procedure_id, current_user)

    @r.post("/cases/{procedure_id}/assign")
    async def assign(procedure_id: str, body: AssignBody, request: Request, current_user: dict = Depends(get_current_user)):
        return await svc.assign(procedure_id, body, current_user, request)

    @r.get("/maintenance")
    async def maintenance(status: str = "all", q: str = "", skip: int = 0, limit: int = 50, current_user: dict = Depends(get_current_user)):
        rows = await svc.maintenance_rows(current_user)
        counts = {"all": sum(x["completed"] for x in rows), "overdue": sum(x["recall_status"] == "overdue" for x in rows),
                  "due": sum(x["recall_status"] == "due" for x in rows), "unassigned": sum(bool(x["needs"]) for x in rows),
                  "approval": sum(x["awaiting_approval"] and x["completed"] for x in rows)}
        rows = [x for x in rows if (x["completed"] if status == "all" else bool(x["needs"]) if status == "unassigned"
                                    else x["awaiting_approval"] and x["completed"] if status == "approval" else x["recall_status"] == status)]
        words = re.sub(r"\s+", " ", q.strip().lower())[:80]
        if words:
            rows = [x for x in rows if words in " ".join(str(x.get(k) or "") for k in ("patient_name", "registration_number", "case_number", "mobile_number", "treated_by")).lower()]
        rows.sort(key=lambda x: (x["days_to_due"] is None, x["days_to_due"] or 0, str(x["patient_name"] or "").lower()))
        skip, limit = max(0, skip), min(100, max(1, limit))
        return {"counts": counts, "total": len(rows), "items": rows[skip:skip + limit]}

    @r.get("/my-approvals")
    async def my_approvals(current_user: dict = Depends(get_current_user)):
        return {"items": await svc.my_approvals(current_user)}

    @r.get("/logbook/{user_id}")
    async def logbook(user_id: str, request: Request, current_user: dict = Depends(get_current_user)):
        target, rows = await svc.logbook(user_id, current_user)
        buf = io.StringIO()
        w = csv.writer(buf)
        w.writerow([csv_safe(f"Implant case logbook: {target.get('name') or ''}")])
        w.writerow(["De-identified: only the college can match a Case ID to a patient. Contains no patient names, contacts, registration numbers or exact dates."])
        w.writerow([])
        w.writerow(["No.", "Case ID", "Month", "Role", "Age group", "Sex", "Procedure", "Sites (FDI)", "Implants", "Case status", "Follow-ups approved", "Implants failed at follow-up"])
        for x in rows:
            w.writerow([csv_safe(x[k]) for k in ("no", "case_id", "month", "role", "age_group", "sex", "procedure", "sites", "implants", "status", "followups", "failed")])
        await svc.log_access(action="logbook_exported", resource_type="user", resource_id=str(target["_id"]), user=current_user, request=request, extra={"cases": len(rows)})
        return StreamingResponse(iter(["\ufeff" + buf.getvalue()]), media_type="text/csv",
                                 headers={"Content-Disposition": 'attachment; filename="implant-logbook.csv"'})
    return r


async def background_loop(svc: ContinuityService, interval_seconds: int = 1800):
    try:
        n = await svc.backfill_ownership()
        if n:
            logging.info("[continuity] college/department stored on %s older cases", n)
    except Exception as exc:
        logging.warning("[continuity] ownership backfill failed: %s", exc)
    turn = 0
    while True:
        try:
            await svc.expire_transfers()
            if turn % 24 == 0:  # twice a day; each person still hears once a week
                await svc.run_digest()
        except Exception as exc:
            logging.warning("[continuity] background work failed: %s", exc)
        turn += 1
        await asyncio.sleep(interval_seconds)
