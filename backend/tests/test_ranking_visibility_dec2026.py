"""
UI/UX plan item 17 - what supervisors see of student performance.
Live part: IMPLANR_LIVE_BASE + IMPLANR_LIVE_PW against a local backend.
"""
import copy
import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_db")
import server  # noqa: E402

ROWS = {
    "student_stats": [
        {"student_id": "a", "student_name": "Asha", "total": 9, "completed": 5, "rejected": 0, "active": 4, "under_me": 0, "department_name": "Prostho"},
        {"student_id": "b", "student_name": "Bala", "total": 4, "completed": 2, "rejected": 1, "active": 1, "under_me": 3},
        {"student_id": "c", "student_name": "Chitra", "total": 1, "completed": 0, "rejected": 0, "active": 1, "under_me": 0},
    ],
    "supervisor_stats": [{"supervisor_id": "me", "supervisor_name": "Me"}, {"supervisor_id": "x", "supervisor_name": "Peer"}],
}


def _apply(mode):
    d = copy.deepcopy(ROWS)
    server._apply_ranking_visibility(d, mode, "me")
    return d


def test_all_changes_nothing():
    d = _apply("all")
    assert d["student_stats"] == ROWS["student_stats"] and len(d["supervisor_stats"]) == 2


def test_hide_names_keeps_figures_but_not_identity():
    d = _apply("hide_names")
    assert [r["student_name"] for r in d["student_stats"]] == ["Student 1", "Bala", "Student 3"]
    assert d["student_stats"][0]["completed"] == 5
    blob = repr(d)
    for secret in ("Asha", "Chitra", "'a'", "'c'", "Prostho", "Peer"):
        assert secret not in blob


def test_own_lists_only_supervised_students():
    assert [r["student_name"] for r in _apply("own")["student_stats"]] == ["Bala"]


BASE, PW = os.environ.get("IMPLANR_LIVE_BASE"), os.environ.get("IMPLANR_LIVE_PW")


@pytest.mark.skipif(not (BASE and PW), reason="needs a local backend")
def test_live_setting_roles_and_effect():
    import requests

    def login(u):
        r = requests.post(f"{BASE}/api/auth/login", json={"identifier": f"{u}@local.test", "password": PW}, timeout=30)
        r.raise_for_status()
        return {"Authorization": f"Bearer {r.json()['access_token']}"}

    stu, sup, inc = login("qa.student"), login("qa.supervisor"), login("qa.incharge")
    url = f"{BASE}/api/organizations/me/ranking-visibility"
    stats = lambda h: requests.get(f"{BASE}/api/dashboard/stats", headers=h, timeout=30).json()
    names = lambda h: {r["student_name"] for r in stats(h).get("student_stats", [])}
    for h in (stu, sup):
        assert requests.put(url, json={"visibility": "own"}, headers=h, timeout=30).status_code == 403
    assert requests.put(url, json={"visibility": "public"}, headers=inc, timeout=30).status_code == 422
    try:
        full = names(sup)
        assert {"QA Student", "QA Student Two"} <= full
        assert "student_stats" not in stats(stu)
        assert requests.put(url, json={"visibility": "hide_names"}, headers=inc, timeout=30).ok
        hidden = names(sup)
        assert "QA Student" in hidden and "QA Student Two" not in hidden and len(hidden) == len(full)
        assert names(inc) >= {"QA Student", "QA Student Two"}
        assert requests.put(url, json={"visibility": "own"}, headers=inc, timeout=30).ok
        assert names(sup) == {"QA Student"}
    finally:
        requests.put(url, json={"visibility": "all"}, headers=inc, timeout=30)
