"""Missed surgery date → case goes back to draft.

Rule (Dec 2026): if the scheduled surgery day has passed, the patient consent
form was never uploaded and Phase 2 was not done, the case reverts to
``draft``. All Phase 1 information is kept and stays editable; both Phase 1
approvals are withdrawn, so after the student picks a new date and resubmits,
the case goes through Phase 1 approval again.

Only cases scheduled on/after ``REVERT_FROM_DATE`` are touched, so turning the
rule on does not mass-revert old cases that were already sitting in the
system with a past date.
"""
from __future__ import annotations

import asyncio
import logging
import os
from datetime import datetime, timedelta, timezone
from typing import Any, Awaitable, Callable, Dict, List, Optional

IST = timezone(timedelta(hours=5, minutes=30))

# Statuses where Phase 2 has not been submitted yet.
ELIGIBLE_STATUSES = ("pending_phase1", "phase1_approved")

# Cases scheduled before this date are never reverted automatically.
REVERT_FROM_DATE = os.environ.get("DRAFT_REVERT_FROM_DATE", "2026-12-24")

REASON = (
    "Surgery date passed without the patient consent form and Phase 2 — "
    "case returned to draft. Pick a new date and resubmit for Phase 1 approval."
)


def today_ist() -> str:
    return datetime.now(IST).strftime("%Y-%m-%d")


def now_ist_naive() -> datetime:
    """Current IST wall-clock time as a naive datetime (slot times are IST)."""
    return datetime.now(IST).replace(tzinfo=None)


def _is_existing_implant_case(proc: Dict[str, Any]) -> bool:
    # Their procedure_date is synthetic (implants placed elsewhere / earlier).
    return proc.get("case_origin") == "existing_implants" or bool(proc.get("existing_implants"))


def should_revert(proc: Dict[str, Any], today: Optional[str] = None) -> bool:
    today = today or today_ist()
    date = str(proc.get("procedure_date") or "")
    if len(date) != 10 or date[4] != "-" or date[7] != "-":
        return False
    return (
        proc.get("status") in ELIGIBLE_STATUSES
        and not proc.get("archived")
        and not _is_existing_implant_case(proc)
        and not proc.get("patient_consent_form")
        and REVERT_FROM_DATE <= date < today
    )


def revert_update(proc: Dict[str, Any], now: datetime) -> Dict[str, Any]:
    entry = {
        "at": now,
        "from_status": proc.get("status"),
        "procedure_date": proc.get("procedure_date"),
        "procedure_time": proc.get("procedure_time"),
        "reason": REASON,
    }
    return {
        "$set": {
            "status": "draft",
            # Both Phase 1 approvals withdrawn — resubmission needs fresh ones.
            "supervisor_phase1_approved": False,
            "implant_incharge_phase1_approved": False,
            "reverted_to_draft_at": now,
            "reverted_to_draft_from": proc.get("status"),
            "needs_reschedule": True,
            # Reminders should fire again for the new date.
            "pre_surgery_reminder_sent": False,
            "preop_reminder_3h_sent": False,
            "preop_reminder_30m_sent": False,
            "updated_at": now,
        },
        "$push": {"draft_reversions": entry},
    }


async def run_once(db, push: Callable[..., Awaitable[Any]]) -> int:
    """Revert every eligible case. Returns how many were reverted."""
    today = today_ist()
    query = {
        "status": {"$in": list(ELIGIBLE_STATUSES)},
        "archived": {"$ne": True},
        "procedure_date": {"$gte": REVERT_FROM_DATE, "$lt": today},
        "$or": [
            {"patient_consent_form": {"$exists": False}},
            {"patient_consent_form": {"$in": [None, "", {}]}},
        ],
    }
    count = 0
    async for proc in db.procedures.find(query):
        if not should_revert(proc, today):
            continue
        now = datetime.now(timezone.utc)
        # Status guard in the filter: never clobber a case that moved on
        # (e.g. consent uploaded / Phase 2 submitted) since we read it.
        res = await db.procedures.update_one(
            {"_id": proc["_id"], "status": proc.get("status")}, revert_update(proc, now)
        )
        if not res.modified_count:
            continue
        count += 1
        await _notify(db, proc, push)
        logging.info("Case %s reverted to draft (missed %s, no consent)", proc["_id"], proc.get("procedure_date"))
    return count


async def _notify(db, proc: Dict[str, Any], push) -> None:
    patient = proc.get("patient_name") or "your patient"
    title = "Case returned to draft"
    body = (
        f"{patient}: the surgery date {proc.get('procedure_date')} passed without the patient "
        "consent form and Phase 2. The case is back in draft — Phase 1 details are kept. "
        "Pick a new date and resubmit for Phase 1 approval."
    )
    ids: List[str] = []
    for k in ("student_id", "created_by_id", "supervisor_id", "implant_incharge_id"):
        v = proc.get(k)
        if v and str(v) not in ids:
            ids.append(str(v))
    now = datetime.now(timezone.utc)
    for uid in ids:
        await db.notifications.insert_one({
            "user_id": uid,
            "procedure_id": str(proc["_id"]),
            "message": body,
            "type": "case_reverted_to_draft",
            "read": False,
            "created_at": now,
        })
    try:
        await push(ids, title, body, {"procedure_id": str(proc["_id"]), "kind": "case_reverted_to_draft"},
                   redact=[patient])
    except Exception as exc:  # push is best-effort
        logging.warning("Revert-to-draft push failed for %s: %s", proc["_id"], exc)


async def loop(db, push, interval_seconds: int = 1800) -> None:
    await asyncio.sleep(60)
    while True:
        try:
            await run_once(db, push)
        except Exception as exc:
            logging.error("Revert-to-draft sweep failed: %s", exc)
        await asyncio.sleep(interval_seconds)


def assert_new_date_ok(proc: Dict[str, Any], date_str: str, time_str: str) -> Optional[str]:
    """For a case that was reverted to draft: the resubmitted date must be a
    future date (IST). Returns an error message, or None when fine."""
    if not proc.get("needs_reschedule"):
        return None
    if not date_str or not time_str:
        return "Pick a new surgery date and time before resubmitting."
    try:
        dt = datetime.strptime(f"{date_str} {time_str}", "%Y-%m-%d %H:%M")
    except ValueError:
        return "Invalid surgery date/time."
    if dt <= now_ist_naive():
        return "The surgery date has passed — pick a new future date before resubmitting."
    return None
