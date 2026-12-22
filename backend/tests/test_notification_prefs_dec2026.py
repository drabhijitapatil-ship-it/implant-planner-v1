"""
UI/UX plan item 11 — push preferences, throttle and daily summary.

Unit tests for notification_prefs run anywhere. The live tests use a local
MongoDB (IMPLANR_LIVE_MONGO=mongodb://127.0.0.1:27017, DB implanr_local)
and capture the Expo request instead of sending it.
"""
import asyncio
import os
import sys
import time
from datetime import datetime, timedelta, timezone

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import notification_prefs as np  # noqa: E402


def test_categories():
    assert np.category_of("approval_request") == "approvals"
    assert np.category_of("approved") == "approvals"
    assert np.category_of("rejected") == "approvals"
    assert np.category_of("procedure_rescheduled") == "schedule"
    assert np.category_of("preop_reminder") == "schedule"
    assert np.category_of("consent_pending") == "consent"
    assert np.category_of("forum") == "forum"
    assert np.category_of("nudge") == "nudges"
    assert np.category_of("assistant_added") == "case_updates"
    assert np.category_of("referral_received") == "case_updates"
    assert np.category_of("") == "other"
    assert np.category_of("issue_report") == "other"


def test_defaults_push_everything():
    p = np.normalise_prefs(None)
    assert all(p["push"].values()) and p["daily_summary"] is False
    assert np.push_now(None, "forum") is True


def test_switching_a_category_off():
    prefs = {"push": {"forum": False}}
    assert np.push_now(prefs, "forum") is False
    assert np.push_now(prefs, "approval_request") is True


def test_daily_summary_holds_everything_but_approvals():
    prefs = {"daily_summary": True}
    assert np.push_now(prefs, "approved") is True
    assert np.push_now(prefs, "consent_pending") is False
    assert np.push_now(prefs, "forum") is False


def test_unknown_keys_ignored():
    p = np.normalise_prefs({"push": {"bogus": False, "forum": 0}, "x": 1})
    assert "bogus" not in p["push"] and p["push"]["forum"] is False


def test_throttle():
    now = time.time()
    assert np.throttled(None, now, "case1") is False
    assert np.throttled(now - 30, now, "case1") is True
    assert np.throttled(now - 200, now, "case1") is False
    assert np.throttled(now - 30, now, "") is False  # non-case pushes are not throttled


def test_summary_text():
    assert np.summary_text([]) is None
    assert np.summary_text([("approval_request", 2), ("assistant_added", 1), ("forum", 1)]) == "4 unread: 2 approvals, 1 case update, 1 forum message"


LIVE = os.environ.get("IMPLANR_LIVE_MONGO")
live = pytest.mark.skipif(not LIVE, reason="needs local MongoDB")


@pytest.fixture
def srv(monkeypatch):
    os.environ["MONGO_URL"] = LIVE or "mongodb://localhost:27017"
    os.environ["DB_NAME"] = "implanr_local"
    import server
    sent = []

    class FakeResp:
        status_code = 200
        def json(self):
            return {"data": [{"status": "ok"}]}

    class FakeClient:
        async def __aenter__(self): return self
        async def __aexit__(self, *a): return False
        async def post(self, url, json=None, headers=None, timeout=None):
            sent.extend(json or [])
            return FakeResp()

    monkeypatch.setattr(server.httpx, "AsyncClient", lambda *a, **k: FakeClient())
    server._last_case_push.clear()
    return server, sent


_LOOP = asyncio.new_event_loop()


def _run(coro):
    # One loop for the whole module: motor binds to the first loop it sees.
    return _LOOP.run_until_complete(coro)


@live
def test_live_push_respects_prefs_and_throttle(srv):
    server, sent = srv
    from pymongo import MongoClient
    mdb = MongoClient(LIVE)["implanr_local"]
    u = mdb.users.find_one({"username": "qa.supervisor"})
    uid = str(u["_id"])
    mdb.users.update_one({"_id": u["_id"]}, {"$set": {"push_tokens": ["ExponentPushToken[qa-local]"],
                                                      "notification_prefs": {"push": {"forum": False}, "daily_summary": False}}})
    try:
        async def go():
            await server.send_expo_push_notifications([uid], "Forum", "new post", {"type": "forum"})
            n_forum = len(sent)
            await server.send_expo_push_notifications([uid], "Approval needed", "Phase 2", {"type": "approval_request", "procedure_id": "case-A"})
            n_first = len(sent)
            await server.send_expo_push_notifications([uid], "Case updated", "photo", {"type": "case_edited", "procedure_id": "case-A"})
            n_burst = len(sent)
            await server.send_expo_push_notifications([uid], "Approval needed", "other case", {"type": "approval_request", "procedure_id": "case-B"})
            return n_forum, n_first, n_burst, len(sent)
        n_forum, n_first, n_burst, n_other = _run(go())
        assert n_forum == 0, "forum switched off"
        assert n_first == 1, "approval pushed"
        assert n_burst == 1, "second push about the same case within 2 min is held"
        assert n_other == 2, "a different case still pushes"
        # daily summary on: a consent update is held, an approval is not
        mdb.users.update_one({"_id": u["_id"]}, {"$set": {"notification_prefs": {"daily_summary": True}}})
        server._last_case_push.clear()
        sent.clear()
        async def go2():
            await server.send_expo_push_notifications([uid], "Consent", "uploaded", {"type": "consent_uploaded", "procedure_id": "case-C"})
            a = len(sent)
            await server.send_expo_push_notifications([uid], "Approved", "Phase 1", {"type": "approved", "procedure_id": "case-D"})
            return a, len(sent)
        a, b = _run(go2())
        assert a == 0 and b == 1
    finally:
        mdb.users.update_one({"_id": u["_id"]}, {"$unset": {"push_tokens": "", "notification_prefs": "", "last_daily_summary_on": ""}})


@live
def test_live_daily_summary_once_a_day_after_8_ist(srv):
    server, sent = srv
    from pymongo import MongoClient
    mdb = MongoClient(LIVE)["implanr_local"]
    u = mdb.users.find_one({"username": "qa.incharge"})
    uid = str(u["_id"])
    mdb.users.update_one({"_id": u["_id"]}, {"$set": {"push_tokens": ["ExponentPushToken[qa-local-2]"], "notification_prefs": {"daily_summary": True}},
                                             "$unset": {"last_daily_summary_on": ""}})
    mdb.notifications.insert_many([
        {"user_id": uid, "type": "approval_request", "message": "x", "read": False, "created_at": datetime.utcnow(), "no_push": True, "qa_marker": True},
        {"user_id": uid, "type": "consent_uploaded", "message": "y", "read": False, "created_at": datetime.utcnow(), "no_push": True, "qa_marker": True},
    ])
    try:
        before8 = datetime(2026, 12, 22, 1, 0, tzinfo=timezone.utc)   # 06:30 IST
        after8 = datetime(2026, 12, 22, 3, 0, tzinfo=timezone.utc)    # 08:30 IST
        assert _run(server._send_daily_summaries(before8)) == 0
        n1 = _run(server._send_daily_summaries(after8))
        mine = [m for m in sent if m["to"] == "ExponentPushToken[qa-local-2]"]
        assert n1 >= 1 and mine and " unread: " in mine[-1]["body"] and "approval" in mine[-1]["body"] and "consent update" in mine[-1]["body"]
        assert mdb.users.find_one({"_id": u["_id"]})["last_daily_summary_on"] == "2026-12-22"
        count = len(sent)
        _run(server._send_daily_summaries(after8 + timedelta(hours=2)))
        assert len([m for m in sent[count:] if m["to"] == "ExponentPushToken[qa-local-2]"]) == 0, "only once a day"
    finally:
        mdb.notifications.delete_many({"qa_marker": True})
        mdb.users.update_one({"_id": u["_id"]}, {"$unset": {"push_tokens": "", "notification_prefs": "", "last_daily_summary_on": ""}})
