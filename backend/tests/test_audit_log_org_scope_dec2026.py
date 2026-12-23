"""
The audit log (screen and CSV) shows only the caller's own organisation.
Needs IMPLANR_LIVE_BASE + IMPLANR_LIVE_PW against a local backend.
"""
import csv
import io
import os
import uuid
from datetime import datetime, timezone

import pytest

BASE, PW = os.environ.get("IMPLANR_LIVE_BASE"), os.environ.get("IMPLANR_LIVE_PW")
pytestmark = pytest.mark.skipif(not (BASE and PW), reason="needs a local backend")


@pytest.fixture(scope="module")
def env():
    import bcrypt
    import requests
    from bson import ObjectId
    from pymongo import MongoClient
    db = MongoClient("mongodb://127.0.0.1:27017")["implanr_local"]
    tag = "AUD" + uuid.uuid4().hex[:8]
    pw = bcrypt.hashpw(PW.encode(), bcrypt.gensalt()).decode()
    template = db.users.find_one({"email": "qa.incharge@local.test"})
    orgs = {k: str(db.organizations.insert_one({"name": f"{tag} {k}", "org_type": "college"}).inserted_id) for k in "AB"}
    depts = {k: str(ObjectId()) for k in ("d1", "d2")}
    users = {}

    def user(key, role, org, dept=None, admin=False):
        doc = {k: v for k, v in template.items() if k not in ("_id", "username", "phone", "mobile_number")}
        doc.update({"name": f"{tag} {key}", "email": f"{tag}.{key}@local.test".lower(), "username": f"{tag}.{key}".lower(),
                    "role": role, "org_id": org, "department_id": dept, "is_admin": admin, "password_hash": pw})
        users[key] = str(db.users.insert_one(doc).inserted_id)

    user("chiefA", "implant_incharge", orgs["A"], admin=True)
    user("dept1", "implant_incharge", orgs["A"], depts["d1"])
    user("stu1", "student", orgs["A"], depts["d1"])
    user("stu2", "student", orgs["A"], depts["d2"])
    user("chiefB", "implant_incharge", orgs["B"], admin=True)
    user("noorg", "administrator", None)
    user("super", "super_admin", None)
    case_a = str(db.procedures.insert_one({"student_id": users["stu1"], "patient_name": tag}).inserted_id)
    case_b = str(db.procedures.insert_one({"student_id": users["chiefB"], "patient_name": tag}).inserted_id)

    def row(name, **kw):
        db.access_logs.insert_one({"action": tag, "outcome": "success", "user_name": name, "resource_id": None,
                                   "created_at": datetime.now(timezone.utc), **kw})
    row("old-stu1", user_id=users["stu1"])                       # written before org_id existed
    row("old-B", user_id=users["chiefB"])
    row("new-stu2", user_id=users["stu2"], org_id=orgs["A"], department_id=depts["d2"])
    row("deleted-A", user_id=str(ObjectId()), org_id=orgs["A"], department_id=depts["d1"])
    row("moved-to-B", user_id=users["chiefB"], org_id=orgs["A"], department_id=None)
    row("lab-A", user_id=None, resource_type="procedure")
    db.access_logs.update_one({"action": tag, "user_name": "lab-A"}, {"$set": {"resource_id": case_a}})
    row("lab-B", user_id=None, resource_type="procedure")
    db.access_logs.update_one({"action": tag, "user_name": "lab-B"}, {"$set": {"resource_id": case_b}})
    row("unknown-login", user_id=None, org_id=None, resource_type=None)

    heads = {}

    def get(key, path="", **params):
        if key not in heads:
            r = requests.post(f"{BASE}/api/auth/login", json={"identifier": f"{tag}.{key}@local.test".lower(), "password": PW}, timeout=30)
            r.raise_for_status()
            heads[key] = {"Authorization": f"Bearer {r.json()['access_token']}"}
        return requests.get(f"{BASE}/api/admin/access-logs{path}", params=params, headers=heads[key], timeout=60)

    yield {"db": db, "tag": tag, "get": get, "users": users, "orgs": orgs, "depts": depts}
    db.access_logs.delete_many({"$or": [{"action": tag}, {"user_id": {"$in": list(users.values())}}]})
    db.procedures.delete_many({"patient_name": tag})
    db.users.delete_many({"_id": {"$in": [ObjectId(i) for i in users.values()]}})
    db.organizations.delete_many({"_id": {"$in": [ObjectId(i) for i in orgs.values()]}})


SEES = {
    "chiefA": {"old-stu1", "new-stu2", "deleted-A", "moved-to-B", "lab-A"},
    "dept1": {"old-stu1", "deleted-A", "lab-A"},
    "chiefB": {"old-B", "lab-B"},
    "super": {"old-stu1", "old-B", "new-stu2", "deleted-A", "moved-to-B", "lab-A", "lab-B", "unknown-login"},
}


@pytest.mark.parametrize("who", list(SEES))
def test_screen_and_csv_show_only_own_rows(env, who):
    r = env["get"](who, action=env["tag"], limit=500)
    assert r.status_code == 200
    assert {i["user_name"] for i in r.json()["items"]} == SEES[who]
    assert r.json()["total"] == len(SEES[who])
    c = env["get"](who, "/export-csv", action=env["tag"])
    assert {d["user_name"] for d in csv.DictReader(io.StringIO(c.text))} == SEES[who]


def test_unfiltered_list_holds_no_other_organisation(env):
    items = env["get"]("chiefA", limit=500).json()["items"]
    assert items and {i.get("org_id") for i in items} <= {env["orgs"]["A"], None}
    assert env["users"]["chiefB"] not in {i["user_id"] for i in items if i.get("org_id") is None}


def test_filters_cannot_reach_another_organisation(env):
    for path in ("", "/export-csv"):
        r = env["get"]("chiefB", path, user_id=env["users"]["stu2"])
        assert r.status_code == 200 and "new-stu2" not in r.text


def test_account_without_organisation_is_refused(env):
    assert env["get"]("noorg").status_code == 403
    assert env["get"]("noorg", "/export-csv").status_code == 403


def test_trainee_is_refused(env):
    assert env["get"]("stu1").status_code == 403


def test_new_rows_store_the_organisation(env):
    env["get"]("dept1", "/export-csv", action=env["tag"])
    for action in ("login", "audit_export"):  # login passes a hand-built user
        d = env["db"].access_logs.find_one({"user_id": env["users"]["dept1"], "action": action})
        assert d["org_id"] == env["orgs"]["A"] and d["department_id"] == env["depts"]["d1"]
    assert "$" not in str(d["extra"])  # the export's own entry lists the user's filters only
