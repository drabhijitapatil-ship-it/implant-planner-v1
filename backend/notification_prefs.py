"""
Notification preferences, push throttling and the daily summary
(UI/UX plan item 11, Dec 2026).

Pure helpers, so the rules can be unit-tested without a database:
- every notification `type` belongs to one category;
- each user chooses which categories reach their phone (in-app
  notifications are always kept);
- with the daily summary on, only approvals are pushed straight away and
  everything else waits for one summary push a day;
- one case does not push the same person more than once per window.
"""
from __future__ import annotations

from typing import Dict, Iterable, Optional

CATEGORIES: Dict[str, str] = {
    "approvals": "Approvals and returned phases",
    "schedule": "Schedule changes and reminders",
    "consent": "Consent forms",
    "case_updates": "Case updates, referrals and assistants",
    "forum": "Forum and chat",
    "nudges": "Nudges and tips",
    "other": "Everything else",
}

DEFAULT_PREFS = {"push": {k: True for k in CATEGORIES}, "daily_summary": False}

THROTTLE_SECONDS = 120


def category_of(notif_type: Optional[str]) -> str:
    t = (notif_type or "").lower()
    if not t:
        return "other"
    if t.startswith(("approv", "reject", "return", "phase", "pending", "sign")) or t in ("approval_request", "rejection", "end_treatment"):
        return "approvals"
    if t.startswith(("procedure_resched", "procedure_cancel", "resched", "cancel", "schedul", "new_case", "preop", "reminder", "followup", "recall")):
        return "schedule"
    if t.startswith("consent"):
        return "consent"
    if t.startswith(("forum", "chat", "message", "mention")):
        return "forum"
    if t.startswith(("nudge", "tip")):
        return "nudges"
    if t.startswith(("case", "assistant", "assign", "referral", "transfer", "addition", "implant", "photo", "tutor", "research")):
        return "case_updates"
    return "other"


def normalise_prefs(raw: Optional[dict]) -> dict:
    """Merge stored prefs over the defaults; ignore unknown keys."""
    out = {"push": dict(DEFAULT_PREFS["push"]), "daily_summary": DEFAULT_PREFS["daily_summary"]}
    if isinstance(raw, dict):
        push = raw.get("push") if isinstance(raw.get("push"), dict) else {}
        for k in CATEGORIES:
            if k in push:
                out["push"][k] = bool(push[k])
        if "daily_summary" in raw:
            out["daily_summary"] = bool(raw["daily_summary"])
    return out


def push_now(prefs: Optional[dict], notif_type: Optional[str]) -> bool:
    """Should this notification be pushed to the phone straight away?"""
    p = normalise_prefs(prefs)
    cat = category_of(notif_type)
    if not p["push"].get(cat, True):
        return False
    if p["daily_summary"] and cat != "approvals":
        return False
    return True


def throttled(last_push_at: Optional[float], now: float, procedure_id: str, window: int = THROTTLE_SECONDS) -> bool:
    """True when this person already had a push about this case within the window."""
    if not procedure_id or last_push_at is None:
        return False
    return now - last_push_at < window


def summary_text(type_counts: Iterable[tuple]) -> Optional[str]:
    """One-line body for the daily summary push, e.g.
    '5 unread: 2 approvals, 3 case updates'. None when nothing is unread."""
    by_cat: Dict[str, int] = {}
    for t, n in type_counts:
        c = category_of(t)
        by_cat[c] = by_cat.get(c, 0) + int(n or 0)
    total = sum(by_cat.values())
    if total <= 0:
        return None
    words = {"approvals": "approval", "schedule": "schedule change", "consent": "consent update",
             "case_updates": "case update", "forum": "forum message", "nudges": "nudge", "other": "other update"}
    parts = []
    for c in CATEGORIES:
        n = by_cat.get(c, 0)
        if n:
            w = words[c]
            parts.append(f"{n} {w}{'' if n == 1 else 's'}")
    return f"{total} unread: " + ", ".join(parts)
