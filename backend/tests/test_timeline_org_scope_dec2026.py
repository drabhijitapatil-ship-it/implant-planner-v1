"""
Missing treatment dates: the list and the date editor reach only cases of the
caller's own organisation. Needs IMPLANR_LIVE_BASE + IMPLANR_LIVE_PW.
"""
import os
import uuid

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
    tag = "TL" + uuid.uuid4().hex[:8]
    pw = bcrypt.hashpw(PW.encode(), bcrypt.gensalt()).decode()
    template = db.users.find_one({"email": "qa.incharge@local.test"})
    A, B, D1, D2 = (str(ObjectId()) for _ in range(4))
    users, cases, heads = {}, {}, {}
    for key, role, org, dept, admin in (
        ("chiefA", "implant_incharge", A, None, True), ("dept2", "implant_incharge", A, D2, False),
        ("stu", "student", A, D1, False), ("chiefB", "implant_incharge", B, None, True),
        ("noorg", "administrator", None, None, False), ("super", "super_admin", None, None, False),
    ):
        doc = {k: v for k, v in template.items() if k not in ("_id", "username", "phone", "mobile_number")}
        doc.update({"name": f"{tag} {key}", "email": f"{tag}.{key}@local.test".lower(), "username": f"{tag}.{key}".lower(),
                    "role": role, "org_id": org, "department_id": dept, "is_admin": admin, "password_hash": pw})
        users[key] = str(db.users.insert_one(doc).inserted_id)
    for name, owner in (("A", "stu"), ("B", "chiefB"), ("referred", "stu")):
        cases[name] = str(db.procedures.insert_one({"student_id": users[owner], "patient_name": f"{tag} {name}", "status": "completed",
                                                    "procedure_date": "2099-01-05"}).inserted_id)
    db.case_referrals.insert_one({"case_id": cases["referred"], "to_department_id": D2, "status": "active", "tag": tag})

    def call(method, path, who, body=None):
        if who not in heads:
            r = requests.post(f"{BASE}/api/auth/login", json={"identifier": f"{tag}.{who}@local.test".lower(), "password": PW}, timeout=30)
            r.raise_for_status()
            heads[who] = {"Authorization": f"Bearer {r.json()['access_token']}"}
        return requests.request(method, f"{BASE}/api{path}", json=body, headers=heads[who], timeout=60)

    def listed(who):
        r = call("GET", "/admin/cases-missing-timeline", who)
        assert r.status_code == 200
        return {i["patient_name"].split()[1] for i in r.json()["items"] if i["patient_name"].startswith(tag)}, r.json()["items"]

    def edit(who, case, day):
        code = call("PATCH", f"/admin/procedures/{cases[case]}/timeline", who, {"phase3_done_date": day}).status_code
        return code, db.procedures.find_one({"_id": ObjectId(cases[case])}).get("phase3_done_date")

    yield listed, edit, tag
    db.procedures.delete_many({"patient_name": {"$regex": f"^{tag}"}})
    db.case_referrals.delete_many({"tag": tag})
    db.access_logs.delete_many({"user_id": {"$in": list(users.values())}})
    db.users.delete_many({"_id": {"$in": [ObjectId(i) for i in users.values()]}})


@pytest.mark.parametrize("who,sees", [("chiefA", {"A", "referred"}), ("dept2", {"referred"}), ("chiefB", {"B"}),
                                      ("noorg", set()), ("super", {"A", "B", "referred"})])
def test_list_shows_only_own_cases(env, who, sees):
    listed, _, tag = env
    names, items = listed(who)
    assert names == sees
    if who != "super":
        assert all(i["patient_name"].startswith(tag) for i in items)


@pytest.mark.parametrize("who,case", [("chiefB", "A"), ("chiefA", "B"), ("dept2", "A"), ("noorg", "A")])
def test_dates_of_another_organisation_or_department_cannot_be_changed(env, who, case):
    code, stored = env[1](who, case, "2026-03-03")
    assert code == 403 and stored is None


@pytest.mark.parametrize("who,case,day", [("dept2", "referred", "2026-03-05"), ("super", "B", "2026-03-06"), ("chiefA", "A", "2026-03-04")])
def test_dates_of_own_referred_or_any_case_for_super_admin_can_be_changed(env, who, case, day):
    assert env[1](who, case, day) == (200, day)
