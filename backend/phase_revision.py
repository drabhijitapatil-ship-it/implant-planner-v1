"""Reject-with-Consideration ("reconsider") revision rounds, per phase.

When a reviewer rejects a phase with consideration, the case stays at that
phase (it is never sent back to Draft): the rejected phase re-opens for the
student with the reviewer's comment. On resubmission the student must write
the corrective action taken; the round (comment + response) is archived in
`revision_history` and the active rejection is cleared.

Phase keys match the `rejected_phase` value the approval endpoints store.
"""
from datetime import datetime
from typing import Any, Dict, Optional

from fastapi import HTTPException

# reopen_status: the status the case sits in while the student revises.
PHASES: Dict[str, Dict[str, str]] = {
    "phase1": {
        "label": "Phase 1", "reopen_status": "rejected_phase1",
        "reason": "rejection_reason", "type": "rejection_type",
        "by": "rejected_by", "at": "rejected_at",
    },
    "phase2": {
        "label": "Phase 2", "reopen_status": "phase1_approved",
        "reason": "phase2_rejection_reason", "type": "phase2_rejection_type",
        "by": "phase2_rejected_by", "at": "phase2_rejected_at",
    },
    "phase3": {
        "label": "Phase 3", "reopen_status": "phase2_approved",
        "reason": "stage2_surgical_rejection_reason", "type": "stage2_surgical_rejection_type",
        "by": "stage2_surgical_rejected_by", "at": "stage2_surgical_rejected_at",
    },
    "phase4": {
        "label": "Phase 4 Step 1", "reopen_status": "stage2_surgical_approved",
        "reason": "stage2_prosthetic_rejection_reason", "type": "stage2_prosthetic_rejection_type",
        "by": "stage2_prosthetic_rejected_by", "at": "stage2_prosthetic_rejected_at",
    },
    "phase4_step2": {
        "label": "Phase 4 Step 2", "reopen_status": "stage2_prosthetic_step1_approved",
        "reason": "phase4_step2_rejection_reason", "type": "phase4_step2_rejection_type",
        "by": "phase4_step2_rejected_by", "at": "phase4_step2_rejected_at",
    },
}


def active_revision(proc: Dict[str, Any], phase: str) -> Optional[Dict[str, Any]]:
    """The open reconsider round for `phase`, or None."""
    cfg = PHASES[phase]
    if proc.get("rejected_phase") != phase or proc.get(cfg["type"]) != "reconsider":
        return None
    if proc.get("status") != cfg["reopen_status"]:
        return None
    return {
        "phase": phase,
        "rejection_reason": proc.get(cfg["reason"]) or "",
        "rejected_by": proc.get(cfg["by"]) or "",
        "rejected_at": proc.get(cfg["at"]),
    }


def resubmission_fields(proc: Dict[str, Any], phase: str, response: Optional[str],
                        user: Dict[str, Any]) -> Dict[str, Any]:
    """$set fields closing the open round when `phase` is resubmitted.

    Returns {} when the phase was not sent back with consideration. Raises 400
    when it was and the student gave no corrective-action response."""
    rnd = active_revision(proc, phase)
    if not rnd:
        return {}
    text = (response or "").strip()
    if not text:
        raise HTTPException(
            status_code=400,
            detail="Please describe the corrective action taken for the reviewer's comments before resubmitting.",
        )
    entry = {
        **rnd,
        "response": text[:2000],
        "responded_by": user.get("name", ""),
        "responded_by_id": user.get("_id"),
        "responded_at": datetime.utcnow(),
    }
    return {
        "revision_history": list(proc.get("revision_history") or []) + [entry],
        "rejected_phase": None,
        PHASES[phase]["type"]: None,
    }


async def notify_resubmission(db, proc: Dict[str, Any], procedure_id: str, phase: str,
                              fields: Dict[str, Any], user: Dict[str, Any], push) -> None:
    """Tell both reviewers that the phase came back with a response."""
    if not fields:
        return
    response = fields["revision_history"][-1]["response"]
    label = PHASES[phase]["label"]
    msg = (f"{label} resubmitted by {user.get('name', 'the student')} for "
           f"{proc.get('patient_name', 'the patient')} after revision. Corrective action: {response}")
    reviewer_ids = [i for i in {proc.get("supervisor_id"), proc.get("implant_incharge_id")}
                    if i and i != user.get("_id")]
    for rid in reviewer_ids:
        await db.notifications.insert_one({
            "user_id": rid, "procedure_id": procedure_id, "message": msg,
            "type": "resubmitted", "read": False, "created_at": datetime.utcnow(),
        })
    if reviewer_ids:
        try:
            await push(reviewer_ids, f"{label} resubmitted after revision", msg,
                       {"procedure_id": procedure_id, "type": "resubmitted"},
                       redact=[proc.get("patient_name") or ""])
        except Exception:
            pass
