"""Editing a submitted phase until BOTH reviewers have approved it.

While a phase is pending approval (Supervisor and/or Implant In-Charge still
to approve):

* the case owner (student / creator) can reopen the phase form, change any
  detail and save it again. Any partial approval already given for that phase
  is withdrawn, because the reviewer approved different content; both
  reviewers are told the phase changed and needs (re-)review.
* each reviewer can edit the remark they left on that phase.

Once both have approved, the status moves past the pending value and the
phase is locked again.

Phase keys match phase_revision.PHASES.
"""
from datetime import datetime
from typing import Any, Dict, Optional

from fastapi import HTTPException

# pending: status while the phase awaits approval
# slot: approval-flag infix (supervisor_<slot>_approved / implant_incharge_<slot>_approved)
# notes: remark-field prefix (<notes>_supervisor_notes / <notes>_incharge_notes)
SLOTS: Dict[str, Dict[str, str]] = {
    "phase1": {"label": "Phase 1", "pending": "pending_phase1", "slot": "phase1", "notes": "phase1"},
    "phase2": {"label": "Phase 2", "pending": "pending_phase2", "slot": "phase2", "notes": "phase2"},
    "phase3": {"label": "Phase 3", "pending": "pending_stage2_surgical", "slot": "stage2_surgical", "notes": "phase3"},
    "phase4": {"label": "Phase 4 Step 1", "pending": "pending_stage2_prosthetic", "slot": "stage2_prosthetic", "notes": "phase4_step1"},
    "phase4_step2": {"label": "Phase 4 Step 2", "pending": "pending_final_delivery", "slot": "final_delivery", "notes": "phase4_step2"},
}

REVIEWER_ROLES = ("supervisor", "implant_incharge")


def is_owner(proc: Dict[str, Any], user: Dict[str, Any]) -> bool:
    uid = user.get("_id")
    return bool(uid) and uid in (proc.get("student_id"), proc.get("created_by_id"))


def is_open(proc: Dict[str, Any], phase: str) -> bool:
    """True while `phase` is submitted but not yet approved by both reviewers."""
    cfg = SLOTS[phase]
    if proc.get("status") != cfg["pending"]:
        return False
    slot = cfg["slot"]
    return not (proc.get(f"supervisor_{slot}_approved") and proc.get(f"implant_incharge_{slot}_approved"))


def assert_owner_edit(proc: Dict[str, Any], phase: str, user: Dict[str, Any]) -> None:
    """Gate for a resubmission that arrives while the phase is still pending."""
    if not is_owner(proc, user):
        raise HTTPException(status_code=403, detail=f"Only the case owner can edit {SLOTS[phase]['label']} while it awaits approval.")
    if not is_open(proc, phase):
        raise HTTPException(status_code=400, detail=f"{SLOTS[phase]['label']} has already been approved and can no longer be edited.")


def student_edit_fields(proc: Dict[str, Any], phase: str, user: Dict[str, Any]) -> Dict[str, Any]:
    """$set fields for an owner edit of a pending phase ({} when the phase is
    not pending, i.e. this is a first submission or a revision round)."""
    cfg = SLOTS[phase]
    if proc.get("status") != cfg["pending"]:
        return {}
    slot = cfg["slot"]
    now = datetime.utcnow()
    withdrawn = [r for r in REVIEWER_ROLES if proc.get(f"{r}_{slot}_approved")]
    entry = {
        "phase": phase,
        "edited_by": user.get("name", ""),
        "edited_by_id": user.get("_id"),
        "edited_at": now,
        "approvals_withdrawn": withdrawn,
    }
    fields: Dict[str, Any] = {
        f"{phase}_last_edited_at": now,
        "phase_edit_history": list(proc.get("phase_edit_history") or []) + [entry],
    }
    for r in REVIEWER_ROLES:
        fields[f"{r}_{slot}_approved"] = False
        fields[f"{r}_{slot}_approved_at"] = None
    return fields


async def notify_edit(db, proc: Dict[str, Any], procedure_id: str, phase: str,
                      fields: Dict[str, Any], user: Dict[str, Any], push) -> None:
    """Tell both reviewers the pending phase was edited and needs review."""
    if not fields:
        return
    label = SLOTS[phase]["label"]
    withdrawn = fields["phase_edit_history"][-1]["approvals_withdrawn"]
    msg = (f"{label} edited by {user.get('name', 'the student')} for "
           f"{proc.get('patient_name', 'the patient')} — please review the updated details.")
    if withdrawn:
        msg += " Earlier approval was withdrawn because the content changed."
    reviewer_ids = [i for i in {proc.get("supervisor_id"), proc.get("implant_incharge_id")}
                    if i and i != user.get("_id")]
    for rid in reviewer_ids:
        await db.notifications.insert_one({
            "user_id": rid, "procedure_id": procedure_id, "message": msg,
            "type": "approval_request", "read": False, "created_at": datetime.utcnow(),
        })
    if reviewer_ids:
        try:
            await push(reviewer_ids, f"{label} edited — review needed", msg,
                       {"procedure_id": procedure_id, "type": "approval_request"},
                       redact=[proc.get("patient_name") or ""])
        except Exception:
            pass


def reviewer_roles_for(proc: Dict[str, Any], user: Dict[str, Any]) -> list:
    """Which reviewer seats on this case the user holds."""
    uid = user.get("_id")
    roles = []
    if user.get("role") == "supervisor" and uid and proc.get("supervisor_id") == uid:
        roles.append("supervisor")
    if user.get("role") == "implant_incharge" and uid and proc.get("implant_incharge_id") == uid:
        roles.append("implant_incharge")
    # One person holding both seats (approve_procedure treats it the same way).
    if uid and proc.get("supervisor_id") == uid and proc.get("implant_incharge_id") == uid:
        roles = list(REVIEWER_ROLES)
    return roles


def remark_fields(proc: Dict[str, Any], phase: str, comment: Optional[str],
                  user: Dict[str, Any]) -> Dict[str, Any]:
    """$set fields for a reviewer editing their own remark on a pending phase."""
    if phase not in SLOTS:
        raise HTTPException(status_code=400, detail="Unknown phase")
    roles = reviewer_roles_for(proc, user)
    if not roles:
        raise HTTPException(status_code=403, detail="Only the assigned Supervisor or Implant In-Charge can edit their remark.")
    if not is_open(proc, phase):
        raise HTTPException(status_code=400, detail=f"{SLOTS[phase]['label']} is not awaiting approval — remarks are locked once both reviewers approve.")
    text = (comment or "").strip()[:2000] or None
    prefix = SLOTS[phase]["notes"]
    now = datetime.utcnow()
    fields: Dict[str, Any] = {}
    for r in roles:
        key = f"{prefix}_{'supervisor' if r == 'supervisor' else 'incharge'}_notes"
        fields[key] = text
        fields[f"{key}_edited_at"] = now
    return fields


async def notify_remark_edit(db, proc: Dict[str, Any], procedure_id: str, phase: str,
                             user: Dict[str, Any], push) -> None:
    label = SLOTS[phase]["label"]
    sid = proc.get("student_id")
    if not sid or sid == user.get("_id"):
        return
    msg = f"{user.get('name', 'Your reviewer')} updated their remark on {label} for {proc.get('patient_name', 'the patient')}."
    await db.notifications.insert_one({
        "user_id": sid, "procedure_id": procedure_id, "message": msg,
        "type": "remark_updated", "read": False, "created_at": datetime.utcnow(),
    })
    try:
        await push([sid], f"{label} remark updated", msg,
                   {"procedure_id": procedure_id, "type": "remark_updated"},
                   redact=[proc.get("patient_name") or ""])
    except Exception:
        pass
