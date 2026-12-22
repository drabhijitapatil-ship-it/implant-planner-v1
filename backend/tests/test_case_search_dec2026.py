"""
UI/UX plan item 6 — global case search (`GET /api/procedures?q=`).

Unit tests for the search condition, plus live checks against a running
backend when IMPLANR_LIVE_BASE is set (local dev only):

    IMPLANR_LIVE_BASE=http://127.0.0.1:8001 IMPLANR_LIVE_PW=... \
        python -m pytest tests/test_case_search_dec2026.py -q
"""
import os
import re
import sys
import uuid

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_db")

import server  # noqa: E402

cond = server._procedure_search_condition


def _fields(c):
    return [list(x.keys())[0] for x in c["$or"]]


def test_empty_and_short_queries_do_not_filter():
    assert cond(None) is None
    assert cond("") is None
    assert cond("  a ") is None


def test_name_and_registration_are_case_insensitive_substrings():
    c = cond("joshi")
    assert _fields(c)[:4] == ["patient_name", "registration_number", "patient_id", "patient_phone"]
    rx = c["$or"][0]["patient_name"]
    assert rx["$options"] == "i" and re.search(rx["$regex"], "Meera JOSHI", re.I)


def test_regex_metacharacters_are_escaped():
    c = cond("a.*(b")
    assert c["$or"][0]["patient_name"]["$regex"] == re.escape("a.*(b")


def test_tooth_number_matches_planned_sites():
    c = cond("36")
    assert {"missing_teeth": "36"} in c["$or"] and {"edentulous_sites": "36"} in c["$or"]
    assert {"missing_teeth": "59"} not in cond("59")["$or"]


def test_case_id_matches_object_id():
    oid = "65a1b2c3d4e5f60718293a4b"
    c = cond(oid)
    assert any("_id" in x for x in c["$or"])


def test_long_query_is_truncated():
    c = cond("x" * 500)
    assert len(c["$or"][0]["patient_name"]["$regex"]) == 80


BASE = os.environ.get("IMPLANR_LIVE_BASE")
PW = os.environ.get("IMPLANR_LIVE_PW")
live = pytest.mark.skipif(not (BASE and PW), reason="needs a local backend")


def _login(u):
    import requests
    r = requests.post(f"{BASE}/api/auth/login", json={"identifier": f"{u}@local.test", "password": PW}, timeout=30)
    r.raise_for_status()
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@live
def test_live_search_is_scoped_to_the_callers_cases():
    import requests
    s1, s2, sup = _login("qa.student"), _login("qa.student2"), _login("qa.supervisor")
    mine = requests.get(f"{BASE}/api/procedures", headers=s1, timeout=30).json()
    assert mine, "seed cases first"
    target = mine[0]
    name = target["patient_name"].split()[-1].lower()
    got = requests.get(f"{BASE}/api/procedures", params={"q": name}, headers=s1, timeout=30).json()
    assert any(p["id"] == target["id"] for p in got)
    # by registration number and by case id
    got = requests.get(f"{BASE}/api/procedures", params={"q": target["registration_number"]}, headers=s1, timeout=30).json()
    assert [p["id"] for p in got] == [target["id"]]
    got = requests.get(f"{BASE}/api/procedures", params={"q": target["id"]}, headers=s1, timeout=30).json()
    assert [p["id"] for p in got] == [target["id"]]
    # by tooth
    tooth = (target.get("missing_teeth") or target.get("edentulous_sites") or [None])[0]
    if tooth:
        got = requests.get(f"{BASE}/api/procedures", params={"q": tooth}, headers=s1, timeout=30).json()
        assert any(p["id"] == target["id"] for p in got)
    # another student never finds it, by any of those terms
    for term in (name, target["registration_number"], target["id"]):
        got = requests.get(f"{BASE}/api/procedures", params={"q": term}, headers=s2, timeout=30).json()
        assert all(p["id"] != target["id"] for p in got), term
    # the supervisor named on the case does
    got = requests.get(f"{BASE}/api/procedures", params={"q": target["registration_number"]}, headers=sup, timeout=30).json()
    assert [p["id"] for p in got] == [target["id"]]
    # nothing matches a random term
    assert requests.get(f"{BASE}/api/procedures", params={"q": uuid.uuid4().hex[:10]}, headers=s1, timeout=30).json() == []
