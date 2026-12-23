"""
Every case function stays inside the user's organisation. The first test walks
the live route list, so an endpoint added later is covered automatically.
Needs IMPLANR_LIVE_BASE + IMPLANR_LIVE_PW against a local backend.
"""
import os
import re
import uuid
from datetime import datetime

import pytest

BASE, PW = os.environ.get("IMPLANR_LIVE_BASE"), os.environ.get("IMPLANR_LIVE_PW")
pytestmark = pytest.mark.skipif(not (BASE and PW), reason="needs a local backend")

# These read the user from ?token= and answer 404 for an unknown presentation
# kind before the case is loaded; test_links_with_a_token covers them.
TOKEN_ROUTES = {"/case-presentations/{kind}/{version}/file", "/case-presentations/{kind}/{version}/slides/{page}"}


# A parameter that is a case id: by its name, or because it follows /procedures/ or /cases/.
CASE_IN_PATH = re.compile(r"\{(?:procedure_id|case_id)\}|(?<=/procedures/)\{\w+\}|(?<=/cases/)\{\w+\}")


@pytest.fixture(scope="module")
def env():
    import bcrypt
    import requests
    from bson import ObjectId
    from pymongo import MongoClient
    db = MongoClient("mongodb://127.0.0.1:27017")["implanr_local"]
    tag = "OB" + uuid.uuid4().hex[:8]
    pw = bcrypt.hashpw(PW.encode(), bcrypt.gensalt()).decode()
    template = db.users.find_one({"email": "qa.incharge@local.test"})
    A, B, D1, D2 = (str(ObjectId()) for _ in range(4))
    users, heads = {}, {}
    for key, role, org, dept, admin in (
        ("stu", "student", A, D1, False), ("sup", "supervisor", A, D1, False), ("chief", "implant_incharge", A, None, True),
        ("dept1", "implant_incharge", A, D1, False), ("dept2", "implant_incharge", A, D2, False), ("stu2", "student", A, D2, False),
        ("nurse", "nurse", A, None, False), ("super", "super_admin", None, None, False),
        ("assistant", "student", B, None, False), ("previous", "student", B, None, False),
        ("chiefB", "implant_incharge", B, None, True), ("supB", "supervisor", B, None, False),
        ("stuB", "student", B, None, False), ("nurseB", "nurse", B, None, False), ("clinicB", "chief_dentist", B, None, True),
        ("noorg", "administrator", None, None, False),
    ):
        doc = {k: v for k, v in template.items() if k not in ("_id", "username", "phone", "mobile_number")}
        doc.update({"name": f"{tag} {key}", "email": f"{tag}.{key}@local.test".lower(), "username": f"{tag}.{key}".lower(), "ai_consent": True,
                    "role": role, "org_id": org, "department_id": dept, "is_admin": admin, "password_hash": pw})
        users[key] = str(db.users.insert_one(doc).inserted_id)

    def case(name, **kw):
        return str(db.procedures.insert_one({
            "student_id": users["stu"], "student_name": f"{tag} stu", "supervisor_id": users["sup"], "created_by_id": users["stu"],
            "org_id": A, "department_id": D1, "patient_name": f"{tag} {name}", "registration_number": tag, "mobile_number": "9876500000",
            "medical_assessment": {"diabetes": "Yes"}, "status": "completed", "procedure_date": "2026-01-05", "created_at": datetime(2026, 1, 5),
            "phase4_step2_done_date": "2024-01-05", "missing_teeth": ["36"], "implant_plans": [{"position": "36", "brand": "X", "system": "Y"}], **kw}).inserted_id)
    own_b = {"student_id": users["stuB"], "student_name": f"{tag} stu", "supervisor_id": users["supB"], "created_by_id": users["stuB"], "org_id": B, "department_id": None}
    cases = {"A": case("Alpha", assistant_id=users["assistant"], previous_students=[users["previous"]], cbct_file=f"{tag}.pdf"),
             "legacy": case("Legacy", org_id=None), "referred": case("Referred"), "B": case("Beta", **own_b)}
    db.case_referrals.insert_one({"case_id": cases["referred"], "to_department_id": D2, "status": "active", "tag": tag})
    upload = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "uploads", f"{tag}.pdf")
    with open(upload, "wb") as f:
        f.write(b"%PDF-1.4 test")

    def token(who):
        if who not in heads:
            r = requests.post(f"{BASE}/api/auth/login", json={"identifier": f"{tag}.{who}@local.test".lower(), "password": PW}, timeout=30)
            r.raise_for_status()
            heads[who] = r.json()["access_token"]
        return heads[who]

    def call(who, method, path, body=None, auth=True, **params):
        return requests.request(method, f"{BASE}/api{path}", json=body, params=params, timeout=60,
                                headers={"Authorization": f"Bearer {token(who)}"} if auth else {})

    yield type("Env", (), dict(db=db, tag=tag, call=staticmethod(call), token=staticmethod(token), cases=cases, users=users, A=A, B=B))
    ids = list(cases.values())
    os.unlink(upload)
    db.procedures.delete_many({"registration_number": tag})
    db.case_referrals.delete_many({"tag": tag})
    db.research_studies.delete_many({"title": {"$regex": tag}})
    db.access_logs.delete_many({"$or": [{"user_id": {"$in": list(users.values())}}, {"resource_id": {"$in": ids + [tag]}}]})
    db.users.delete_many({"_id": {"$in": [ObjectId(i) for i in users.values()]}})


def _case_routes():
    import requests
    paths = requests.get(f"{BASE}/openapi.json", timeout=60).json()["paths"]
    return sorted((m, p) for p, ms in paths.items() for m in ms if CASE_IN_PATH.search(p))


@pytest.mark.parametrize("who", ["chiefB", "supB", "stuB", "nurseB", "clinicB", "noorg"])
def test_every_case_route_refuses_another_organisation(env, who):
    routes = _case_routes()
    assert len(routes) > 170
    before = env.db.procedures.find_one({"patient_name": f"{env.tag} Alpha"})
    let_in = []
    for method, path in routes:
        if any(path.endswith(t) for t in TOKEN_ROUTES):
            continue
        url = re.sub(r"\{[^}]+\}", "1", CASE_IN_PATH.sub(env.cases["A"], path))
        r = env.call(who, method, url[len("/api"):], {})
        if r.status_code != 403:
            let_in.append((method, path, r.status_code))
    assert let_in == []
    assert env.db.procedures.find_one({"patient_name": f"{env.tag} Alpha"}) == before


@pytest.mark.parametrize("who,case,code", [
    ("stu", "A", 200), ("sup", "A", 200), ("chief", "A", 200), ("nurse", "A", 200), ("dept1", "A", 200), ("super", "A", 200),
    ("assistant", "A", 200), ("previous", "A", 200),     # named on the case, whatever their organisation
    ("dept2", "A", 403), ("dept2", "referred", 200),     # another department, until the case is referred
    ("chief", "legacy", 200), ("chiefB", "legacy", 403),  # saved before org_id existed
])
def test_the_right_people_still_get_in(env, who, case, code):
    assert env.call(who, "GET", f"/procedures/{env.cases[case]}/patient-history").status_code == code


def test_unknown_case_is_still_not_found(env):
    assert env.call("chief", "GET", "/procedures/0123456789abcdef01234567").status_code == 404


@pytest.mark.parametrize("who,names", [("stu2", {"Alpha", "Legacy", "Referred"}), ("chief", {"Alpha", "Legacy", "Referred"}),
                                       ("chiefB", {"Beta"}), ("supB", {"Beta"}), ("super", {"Alpha", "Legacy", "Referred", "Beta"})])
def test_patient_lookup_finds_only_own_patients(env, who, names):
    ids = {env.cases[k] for k, v in (("A", "Alpha"), ("legacy", "Legacy"), ("referred", "Referred"), ("B", "Beta")) if v in names}
    r = env.call(who, "GET", "/procedures/patient-lookup", registration_number=env.tag).json()
    assert {c["id"] for c in r["cases"]} == ids
    found = env.call(who, "GET", "/procedures/patient-name-lookup", patient_name=f"{env.tag} Alpha").json()["found"]
    assert found == ("Alpha" in names)


def test_history_leaves_out_another_organisations_patient_with_the_same_number(env):
    for who, case, n in (("chief", "A", 3), ("chiefB", "B", 1), ("super", "B", 1)):
        assert len(env.call(who, "GET", f"/procedures/{env.cases[case]}/patient-history").json()["cases"]) == n


@pytest.mark.parametrize("path", ["/ai/explain-recommendation", "/ai/case-summary", "/ai/surgical-notes", "/ai/chat", "/ai/ask-implanr",
                                  "/drilling-protocols/export-pdf", "/forum/threads"])
def test_case_id_sent_in_the_request_body(env, path):
    body = {"procedure_id": env.cases["A"], "question": "which abutment?", "message": "hi", "consent_acknowledged": True}
    assert env.call("chiefB", "POST", path, body).status_code == 403
    assert env.db.forum_threads.count_documents({"procedure_id": env.cases["A"]}) == 0


def test_uploaded_files_and_links_with_a_token(env):
    for who, code in (("chiefB", 403), ("clinicB", 403), ("chief", 200), ("stu", 200), ("super", 200)):
        assert env.call(who, "GET", f"/uploads/{env.tag}.pdf").status_code == code, who
        assert env.call(who, "GET", f"/uploads/{env.tag}.pdf", auth=False, token=env.token(who)).status_code == code, who
    pid = env.cases["A"]
    for path in (f"/procedures/{pid}/scan-files/1/download", f"/case-photos/mirror/{pid}/x.jpg",
                 f"/procedures/{pid}/case-presentations/treatment_plan/1/file", f"/procedures/{pid}/case-presentations/treatment_plan/1/slides/1"):
        if "case-presentations" in path:
            from case_presentation import KINDS
            path = path.replace("treatment_plan", list(KINDS)[0])
        assert env.call("chiefB", "GET", path, auth=False, token=env.token("chiefB")).status_code == 403, path
        assert env.call("chief", "GET", path, auth=False, token=env.token("chief")).status_code == 404, path


def test_no_analytics_screen_or_export_shows_another_organisation(env):
    """Walks every analytics GET, so one added later is covered too."""
    import requests
    paths = requests.get(f"{BASE}/openapi.json", timeout=60).json()["paths"]
    urls = [p[len("/api"):] for p, ms in paths.items() if p.startswith("/api/analytics/") and "get" in ms and "{" not in p]
    assert len(urls) >= 15
    marks = [env.cases["A"], f"{env.tag} Alpha", env.users["stu"], env.users["sup"]]
    for who in ("chiefB", "clinicB", "supB", "stuB"):
        for url in urls:
            for params in ({}, {"student_id": env.users["stu"], "supervisor_id": env.users["sup"], "from_date": "2020-01-01", "to_date": "2030-01-01"}):
                text = env.call(who, "GET", url, **params).text
                shown = [m for m in marks if m in text]
                assert not shown or shown == [env.users["stu"]] and "Alpha" not in text and params, (who, url, shown)
    csv = env.call("chief", "GET", "/analytics/survival/export.csv").text
    assert f"{env.tag} Alpha" in csv and f"{env.tag} Beta" not in csv


def test_slot_picker_for_another_organisations_case(env):
    for who, code in (("chiefB", 403), ("supB", 403), ("stuB", 403), ("sup", 200), ("chief", 200)):
        assert env.call(who, "GET", "/procedures/slots/2026-01-05", procedure_id=env.cases["A"]).status_code == code, who


def test_existing_implant_save_cannot_overwrite_another_organisations_case(env):
    body = {"patient_name": f"{env.tag} Overwrite", "registration_number": env.tag, "supervisor_id": env.users["supB"], "supervisor_name": "s",
            "implant_incharge_id": env.users["chiefB"], "implant_incharge_name": "c", "receipt_number": "1", "amount_paid": 1,
            "procedure_date": "2029-03-14", "procedure_time": "10:00", "existing_implants": [{"tooth": "36", "system_unknown": True}],
            "procedure_id": env.cases["A"]}
    for who in ("chiefB", "supB", "stuB"):
        assert env.call(who, "POST", "/procedures/with-existing-implants", body).status_code == 403, who
    assert env.db.procedures.count_documents({"patient_name": f"{env.tag} Overwrite"}) == 0


def test_analytics_and_logbooks(env):
    for path in ("/analytics/followup-metrics", "/analytics/protocol-adherence", "/analytics/augmentation", "/analytics/impressions"):
        for who in ("chiefB", "supB", "stuB", "chief", "sup", "stu"):
            r = env.call(who, "GET", path)
            assert r.status_code == 200, (path, who)
            if who.endswith("B"):
                assert f"{env.tag} Alpha" not in r.text, (path, who)
    assert f"{env.tag} Alpha" in env.call("chief", "GET", "/analytics/followup-metrics").text
    assert f"{env.tag} Beta" in env.call("stuB", "GET", "/analytics/followup-metrics").text
    # same student name in both colleges must not mix their cases
    assert f"{env.tag} Beta" not in env.call("stu", "GET", "/analytics/followup-metrics").text
    assert env.call("chief", "GET", "/me/assistant-logbook", student_id=env.users["assistant"]).text.count(f"{env.tag} Alpha") == 1
    assert f"{env.tag} Alpha" in env.call("assistant", "GET", "/me/assistant-logbook").text
    assert f"{env.tag} Alpha" not in env.call("chiefB", "GET", "/me/assistant-logbook", student_id=env.users["assistant"]).text
    assert env.call("chiefB", "GET", "/analytics/learning-curve", student_id=env.users["stu"]).json()["series"] == []
    assert len(env.call("chief", "GET", "/analytics/learning-curve", student_id=env.users["stu"]).json()["series"]) == 3


@pytest.mark.parametrize("scope", ["own_cases", "department"])
def test_research_screening_and_enrolment(env, scope):
    sid = str(env.db.research_studies.insert_one({
        "title": f"{env.tag} study", "code": env.tag, "status": "active", "recruitment_scope": scope, "pi_user_id": env.users["chiefB"],
        "pi_name": "B", "members": [], "eligibility": [], "variables": [], "timepoints": [], "design": "cohort"}).inserted_id)
    r = env.call("chiefB", "GET", f"/research/studies/{sid}/candidates")
    assert r.status_code == 200, r.text
    assert {x["procedure_id"] for x in r.json()["rows"]} == {env.cases["B"]}
    body = {"procedure_id": env.cases["A"], "tooth_number": "36", "consent_confirmed": True, "study_id": sid}
    for path in (f"/research/studies/{sid}/enrol", f"/research/studies/{sid}/inclusion-requests", "/research/offers"):
        assert env.call("chiefB", "POST", path, body).status_code in (403, 404), path
    assert env.db.research_enrolments.count_documents({"study_id": sid}) == 0
