"""Implanr Case ID: one permanent number per case (backend/case_number.py).
The API part needs IMPLANR_LIVE_BASE + IMPLANR_LIVE_PW and a local MongoDB."""
import os
import re
import sys
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import case_number as cn  # noqa: E402

OWN = {"style": "own", "prefix": "BVDC", "include_year": True, "digits": 4, "separator": "-"}


# ── rules ──────────────────────────────────────────────────────────────────

def test_formats():
    assert cn.render(cn.DEFAULT_FORMAT, 2026, 123) == "IMP-2026-000123"
    assert cn.render(OWN, 2026, 7) == "BVDC-2026-0007"
    assert cn.render({**OWN, "separator": "/", "include_year": False, "digits": 3}, 2026, 7) == "BVDC/007"
    assert cn.render(OWN, 2026, 12345) == "BVDC-2026-12345"  # never cut short


def test_year_is_indian_time():
    assert cn.year_of(datetime(2026, 12, 31, 18, 29)) == 2026
    assert cn.year_of(datetime(2026, 12, 31, 18, 30)) == 2027  # 1 January, 00:00 IST


@pytest.mark.parametrize("prefix,ok", [("BVDC", True), ("A1", True), ("B", False), ("1AB", False), ("IMP", False), ("IIC", False), ("BV-DC", False), ("ABCDEFGHIJK", False)])
def test_prefix(prefix, ok):
    assert (cn.prefix_error(cn.clean_prefix(prefix)) is None) == ok


def test_suggested_prefix():
    assert cn.suggest_prefix("Bharati Vidyapeeth Dental College and Hospital, Pune") == "BVDCHP"
    assert cn.suggest_prefix("Smile") == ""


@pytest.mark.parametrize("typed,number,found", [
    ("123", "IMP-2026-000123", True), ("000123", "IMP-2026-000123", True), ("2026-000123", "IMP-2026-000123", True), ("2026-123", "IMP-2026-000123", True),
    ("IMP-2026-000123", "IMP-2026-000123", True), ("imp2026000123", "IMP-2026-000123", True), ("# IMP 2026", "IMP-2026-000123", True), ("bvdc/2026", "BVDC-2026-0007", True),
    ("26", "IMP-2026-000123", False), ("26", "IMP-2026-000026", True), ("2026", "IMP-2026-000123", False), ("23", "IMP-2026-000123", False), ("0", "IMP-2026-000123", False),
    ("mp", "IMP-2026-000123", False), ("000", "IMP-2026-000123", False), ("Patil (", "IMP-2026-000123", False)])
def test_search(typed, number, found):
    p = cn.search_pattern(typed)
    assert bool(p and re.search(p, number, re.I)) == found


def test_old_short_id_is_still_found():
    assert {"badge_case_id": "IMP4F2A"} in cn.search_conditions("imp4f2a")
    assert cn.case_label({"_id": "x" * 20 + "4f2a", "case_number": "IMP-2026-000001", "badge_case_id": "IMP4F2A"}) == "IMP-2026-000001"


CASES = [{"_id": "a" * 24, "patient_name": "Meera Anil Kulkarni", "registration_number": "BV/45120", "case_number": "IMP-2026-000001"},
         {"_id": "b" * 24, "patient_name": "Ravi Patil", "registration_number": "7731", "receipt_number": "R1", "case_number": "BVDC-2026-0002"},
         {"_id": "c" * 24, "patient_name": "Sunita Patil", "registration_number": "36", "case_number": "BVDC-2026-0003"}]


def test_ai_text_has_no_names_or_college_numbers():
    w = cn.CaseWords(CASES)
    out = w.hide("Is Meera  anil Kulkarni (BV/45120) ready? Compare Kulkarni with Ravi, reg 7731, reg. no. 99812/A and tooth 36 at 35 Ncm.")
    for secret in ("Meera", "Kulkarni", "Ravi", "45120", "7731", "99812"):
        assert secret.lower() not in out.lower(), out
    assert "Patient_01" in out and "IMP-2026-000001" in out and "Patient_02" in out and "BVDC-2026-0002" in out
    assert "tooth 36 at 35 Ncm" in out
    assert "patil" not in w.hide("How is Patil doing?").lower() and "Patient_" not in w.hide("How is Patil doing?")  # two patients share the name
    assert w.hide("reg no. IMP-2026-000001") == "reg no. IMP-2026-000001"
    assert w.show("Patient_01 is due.") == "Meera Anil Kulkarni is due."


def test_record_numbers_in_any_ai_prompt():
    p = {"_id": "a" * 24, "registration_number": "1042", "receipt_number": "RC-55190", "case_number": "IMP-2026-000009"}
    out = cn.hide_record_numbers("Registration No: 1042, receipt RC-55190. Torque 1042 is a typing error.", p)
    assert out == "Registration No: IMP-2026-000009, receipt IMP-2026-000009. Torque 1042 is a typing error."


# ── API ────────────────────────────────────────────────────────────────────

BASE, PW = os.environ.get("IMPLANR_LIVE_BASE"), os.environ.get("IMPLANR_LIVE_PW")
live = pytest.mark.skipif(not (BASE and PW), reason="needs a local backend")


class World:
    def __init__(self):
        import bcrypt
        from bson import ObjectId
        from pymongo import MongoClient
        self.db, self.oid = MongoClient("mongodb://127.0.0.1:27017")["implanr_local"], ObjectId
        self.tag, self.heads, self.u = "CN" + uuid.uuid4().hex[:8], {}, {}
        self.prefix = "Z" + uuid.uuid4().hex[:6].upper()
        pw = bcrypt.hashpw(PW.encode(), bcrypt.gensalt(4)).decode()
        self.org = {}
        for org in "AB":
            self.org[org] = str(self.db.organizations.insert_one({"name": f"{self.tag} {org}", "org_type": "college"}).inserted_id)
        for key, role, org, admin in (("admin", "implant_incharge", "A", True), ("inc", "implant_incharge", "A", False), ("sup", "supervisor", "A", False),
                                      ("pg", "student", "A", False), ("nurse", "nurse", "A", False), ("other", "implant_incharge", "B", True)):
            self.u[key] = str(self.db.users.insert_one({"name": f"{self.tag} {key}", "email": f"{self.tag}.{key}@local.test".lower(), "username": f"{self.tag}.{key}".lower(),
                                                        "role": role, "org_id": self.org[org], "is_admin": admin, "password_hash": pw}).inserted_id)

    def call(self, who, method, path, body=None):
        import requests
        if who not in self.heads:
            r = requests.post(f"{BASE}/api/auth/login", json={"identifier": f"{self.tag}.{who}@local.test".lower(), "password": PW}, timeout=30)
            r.raise_for_status()
            self.heads[who] = {"Authorization": f"Bearer {r.json()['access_token']}"}
        return requests.request(method, f"{BASE}/api{path}", json=body, headers=self.heads[who], timeout=60)

    def new(self, who="inc", **kw):
        r = self.call(who, "POST", "/procedures", {
            "patient_name": f"{self.tag} patient", "age": "40", "sex": "Female", "mobile_number": "9000000000", "registration_number": f"R{self.tag}", "chief_complaint": "x",
            "missing_teeth": ["36"], "supervisor_id": self.u["sup"], "supervisor_name": "sup", "implant_incharge_id": self.u["inc"], "implant_incharge_name": "inc",
            "receipt_number": "1", "amount_paid": 1, "procedure_date": self.day(), "procedure_time": "10:00", "implant_procedure_type": "Single Conventional Implant", "num_implants": "", **kw})
        assert r.status_code == 200, r.text
        return r.json()

    _n = 60

    def day(self):
        while True:
            World._n += 1
            d = datetime.now() + timedelta(days=World._n)
            if d.weekday() < 5:
                return d.strftime("%Y-%m-%d")

    def fmt(self, who="admin", method="PUT", path="", **kw):
        return self.call(who, method, f"/organizations/me/case-id-format{path}", {"style": "own", "prefix": self.prefix, "include_year": True, "digits": 4, "separator": "-", **kw})

    def get(self, cid):
        return self.db.procedures.find_one({"_id": self.oid(cid)})


@pytest.fixture(scope="module")
def w():
    x = World()
    yield x
    x.db.procedures.delete_many({"org_id": {"$in": list(x.org.values())}})
    x.db.organizations.delete_many({"_id": {"$in": [x.oid(o) for o in x.org.values()]}})
    x.db.case_id_prefixes.delete_many({"org_id": {"$in": list(x.org.values())}})
    for c in ("notifications", "access_logs"):
        x.db[c].delete_many({"user_id": {"$in": list(x.u.values())}})
    x.db.users.delete_many({"org_id": {"$in": list(x.org.values())}})


YEAR = cn.year_of()


@live
def test_new_case_gets_the_next_number_and_keeps_it(w):
    a, b = w.new("pg"), w.new("sup")
    assert re.fullmatch(rf"IMP-{YEAR}-\d{{6,}}", a["case_number"])
    assert int(b["case_number"][-6:]) > int(a["case_number"][-6:])
    w.call("pg", "PUT", f"/procedures/{a['id']}", {"case_number": "HACKED", "chief_complaint": "new"})
    d = w.get(a["id"])
    assert d["case_number"] == a["case_number"] and d["chief_complaint"] == "new"


@live
def test_same_moment_never_gives_the_same_number(w):
    w.call("inc", "GET", "/auth/me")
    with ThreadPoolExecutor(12) as ex:
        numbers = [x["case_number"] for x in ex.map(lambda _: w.new("inc", procedure_date=w.day()), range(24))]
    assert len(set(numbers)) == 24


@live
def test_who_may_set_the_format(w):
    assert w.call("inc", "GET", "/organizations/me/case-id-format").json()["can_edit"] is False
    assert w.call("admin", "GET", "/organizations/me/case-id-format").json()["can_edit"] is True
    assert w.fmt("inc").status_code == 403
    for who in ("sup", "pg", "nurse"):
        assert w.call(who, "GET", "/organizations/me/case-id-format").status_code == 403 and w.fmt(who).status_code == 403
    assert w.fmt(prefix="IMP").status_code == 400 and w.fmt(prefix="9X").status_code == 400 and w.fmt(digits=2).status_code == 422


@live
def test_college_format_from_setting_to_case(w):
    before = w.new()
    r = w.fmt(start_from=51, method="POST", path="/check")
    assert r.json()["example"] == f"{w.prefix}-{YEAR}-0051"
    assert w.call("admin", "GET", "/organizations/me/case-id-format").json()["format"]["style"] == "implanr"  # a check saves nothing
    r = w.fmt(start_from=51)
    assert r.status_code == 200 and r.json()["example"] == f"{w.prefix}-{YEAR}-0051", r.text
    assert w.new("pg")["case_number"] == f"{w.prefix}-{YEAR}-0051" and w.new()["case_number"] == f"{w.prefix}-{YEAR}-0052"
    assert w.get(before["id"])["case_number"] == before["case_number"]
    # numbers already given cannot be given again
    r = w.fmt(start_from=52)
    assert r.status_code == 400 and "53" in r.json()["detail"]
    # another college cannot take the prefix and still has the default
    r = w.fmt("other")
    assert r.status_code == 400 and w.tag not in r.text
    assert w.call("other", "GET", "/organizations/me/case-id-format").json()["format"]["prefix"] == "IMP"
    # other layouts carry on the same count or start their own, without repeating
    assert w.fmt(digits=3, separator="/").json()["example"] == f"{w.prefix}/{YEAR}/053"
    assert w.new()["case_number"] == f"{w.prefix}/{YEAR}/053"
    assert w.fmt(include_year=False).json()["example"] == f"{w.prefix}-0001"
    # back to the default, and back again
    assert w.call("admin", "PUT", "/organizations/me/case-id-format", {"style": "implanr"}).json()["example"].startswith(f"IMP-{YEAR}-")
    assert w.new()["case_number"].startswith(f"IMP-{YEAR}-")
    assert w.fmt().json()["example"] == f"{w.prefix}-{YEAR}-0054"
    assert w.db.access_logs.count_documents({"action": "case_id_format_changed", "user_id": w.u["admin"]}) == 5
    w.call("admin", "PUT", "/organizations/me/case-id-format", {"style": "implanr"})


@live
def test_unused_prefix_is_released(w):
    spare = w.prefix[:-1] + "Q"
    assert w.fmt("other", prefix=spare).status_code == 200
    assert w.fmt("admin", prefix=spare).status_code == 400
    assert w.call("other", "PUT", "/organizations/me/case-id-format", {"style": "implanr"}).status_code == 200
    assert w.fmt("admin", method="POST", path="/check", prefix=spare).status_code == 200


@live
def test_search_by_case_id(w):
    a = w.new()
    for typed in (a["case_number"], a["case_number"].lower().replace("-", ""), a["case_number"].split("-")[-1]):
        assert a["id"] in [p["id"] for p in w.call("inc", "GET", f"/procedures?q={typed}").json()], typed
    assert w.call("other", "GET", f"/procedures?q={a['case_number']}").json() == []


@live
def test_older_cases_are_numbered_in_order(w):
    import asyncio
    from motor.motor_asyncio import AsyncIOMotorClient
    base = datetime(2019, 3, 1)
    rows = [{"org_id": w.org["A"], "status": "completed", "patient_name": w.tag, "created_at": base + timedelta(days=i * 100)} for i in (3, 0, 5, 1)]  # 5: 2020
    ids = w.db.procedures.insert_many(rows).inserted_ids

    async def go():
        svc = cn.CaseNumbers(AsyncIOMotorClient("mongodb://127.0.0.1:27017")["implanr_local"], None)
        return await asyncio.gather(svc.backfill(), svc.backfill())
    done = asyncio.run(go())
    assert sorted(done)[0] == 0 and sorted(done)[1] >= 4  # only one of two servers does it
    n = [w.db.procedures.find_one({"_id": i})["case_number"] for i in ids]
    assert n[1] < n[3] < n[0] and n[0].startswith("IMP-2019-") and n[2].startswith("IMP-2020-")


@live
def test_case_without_a_number_gets_one_when_opened(w):
    cid = str(w.db.procedures.insert_one({"org_id": w.org["A"], "status": "completed", "patient_name": w.tag, "created_at": datetime.utcnow(), "implant_incharge_id": w.u["inc"]}).inserted_id)
    n = w.call("inc", "GET", f"/procedures/{cid}").json()["case_number"]
    assert n.startswith(f"IMP-{YEAR}-") and w.get(cid)["case_number"] == n
