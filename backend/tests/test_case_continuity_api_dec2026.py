"""
A PG passes out, then the supervisor and the In-Charge leave: the case stays
with the department and its follow-up carries on.
Needs IMPLANR_LIVE_BASE + IMPLANR_LIVE_PW and a local MongoDB.
"""
import os
import uuid

import pytest

BASE, PW = os.environ.get("IMPLANR_LIVE_BASE"), os.environ.get("IMPLANR_LIVE_PW")
pytestmark = pytest.mark.skipif(not (BASE and PW), reason="needs a local backend")

VISIT = {"date": "2026-12-01", "survival_review": {"36": {"status": "Surviving"}}, "general": {"pain": "No"}}
FAILED = {**VISIT, "survival_review": {"36": {"status": "Failed", "reason": "Infection"}}}
PEOPLE = [("admin", "implant_incharge", None, True), ("inc", "implant_incharge", "D1", False), ("inc2", "implant_incharge", "D2", False),
          ("sup", "supervisor", "D1", False), ("sup2", "supervisor", "D1", False), ("pg", "student", "D1", False), ("pg2", "student", "D1", False),
          ("pg3", "student", "D1", False)]


class World:
    def __init__(self):
        import bcrypt
        from bson import ObjectId
        from pymongo import MongoClient
        self.db, self.oid = MongoClient("mongodb://127.0.0.1:27017")["implanr_local"], ObjectId
        self.tag, self.heads, self.u = "CC" + uuid.uuid4().hex[:8], {}, {}
        self.D = {"D1": str(ObjectId()), "D2": str(ObjectId())}
        self.org, self.other = (str(self.db.organizations.insert_one({"name": f"{self.tag} {n}", "org_type": "college"}).inserted_id) for n in "AB")
        pw = bcrypt.hashpw(PW.encode(), bcrypt.gensalt(4)).decode()
        for key, role, dept, admin in PEOPLE + [("alien", "implant_incharge", None, True)]:
            self.u[key] = str(self.db.users.insert_one({
                "name": f"{self.tag} {key}", "email": f"{self.tag}.{key}@local.test".lower(), "username": f"{self.tag}.{key}".lower(), "role": role,
                "org_id": self.other if key == "alien" else self.org, "department_id": self.D.get(dept), "is_admin": admin, "password_hash": pw}).inserted_id)

    def case(self, status="completed", **kw):
        u = self.u
        doc = {"patient_name": f"{self.tag} patient", "registration_number": f"R{self.tag}", "status": status, "student_id": u["pg"], "student_name": "pg", "supervisor_id": u["sup"],
               "supervisor_name": "sup", "implant_incharge_id": u["inc"], "implant_incharge_name": "inc", "created_by_id": u["pg"], "created_by_role": "student",
               "org_id": self.org, "department_id": self.D["D1"], "phase4_step2_done_date": "2026-01-01", "procedure_date": "2025-10-01", "age": "47",
               "implant_plans": [{"position": "36", "brand": "B", "system": "S"}], **kw}
        return str(self.db.procedures.insert_one(doc).inserted_id)

    def get(self, cid):
        return self.db.procedures.find_one({"_id": self.oid(cid)})

    def call(self, who, method, path, body=None):
        import requests
        if who not in self.heads:
            r = requests.post(f"{BASE}/api/auth/login", json={"identifier": f"{self.tag}.{who}@local.test".lower(), "password": PW}, timeout=30)
            r.raise_for_status()
            self.heads[who] = {"Authorization": f"Bearer {r.json()['access_token']}"}, r.json().get("refresh_token")
        return requests.request(method, f"{BASE}/api{path}", json=body, headers=self.heads[who][0], timeout=60)

    def leave(self, by, who, **body):
        return self.call(by, "POST", f"/continuity/users/{self.u[who]}/mark-left", body)

    def visit(self, who, cid, body=VISIT):
        return self.call(who, "POST", f"/procedures/{cid}/followups", body)

    def approve(self, who, cid, n, **kw):
        return self.call(who, "POST", f"/procedures/{cid}/followups/{n}/approve", {"action": "approve", **kw})

    def status(self, cid):
        return self.get(cid)["followups"][-1]["status"]

    def close(self):
        ids = list(self.u.values())
        self.db.procedures.delete_many({"patient_name": {"$regex": f"^{self.tag}"}})
        self.db.organizations.delete_many({"name": {"$regex": f"^{self.tag}"}})
        for c, k in (("notifications", "user_id"), ("access_logs", "user_id"), ("refresh_tokens", "user_id"), ("maintenance_digests", "_id")):
            self.db[c].delete_many({k: {"$in": ids}})
        self.db.users.delete_many({"_id": {"$in": [self.oid(i) for i in ids]}})


@pytest.fixture
def w():
    x = World()
    yield x
    x.close()


def test_everyone_leaves_and_follow_up_continues(w):
    done, live = w.case(), w.case("phase2_approved")
    assert w.call("pg", "GET", f"/procedures/{done}").status_code == 200
    preview = w.call("inc", "GET", f"/continuity/users/{w.u['pg']}/leaving").json()
    assert preview["completed"] == 1 and preview["completed_receivers"] == [{"name": f"{w.tag} sup", "count": 1}]
    assert [c["id"] for c in preview["ongoing_student"]] == [live]

    # An ongoing case must get a PG before the account can close.
    r = w.leave("inc", "pg")
    assert r.status_code == 400 and not w.db.users.find_one({"_id": w.oid(w.u["pg"])}).get("disabled")
    assert w.get(done).get("maintenance") is None
    assert w.leave("inc", "pg", ongoing_pg=w.u["pg2"], note="Loading in 3 weeks").status_code == 200

    # The PG is out at once, on both tokens and on login.
    assert w.call("pg", "GET", f"/procedures/{done}").status_code == 401
    import requests
    if w.heads["pg"][1]:
        assert requests.post(f"{BASE}/api/auth/refresh", json={"refresh_token": w.heads["pg"][1]}, timeout=30).status_code == 401
    assert requests.post(f"{BASE}/api/auth/login", json={"identifier": f"{w.tag}.pg@local.test".lower(), "password": PW}, timeout=30).status_code == 403

    d, o = w.get(done), w.get(live)
    assert (d["student_id"], d["supervisor_id"]) == (w.u["pg"], w.u["sup"])            # the treating team is history
    assert d["maintenance"]["clinician_id"] == w.u["sup"] and d["maintenance"]["pg_id"] == ""
    assert o["student_id"] == w.u["pg2"] and o["transfer_history"][-1]["handoff_summary"] == "Loading in 3 weeks"
    assert w.call("pg2", "GET", f"/procedures/{live}").status_code == 200

    # The supervisor sees the patient himself; the In-Charge approves his entry.
    assert w.visit("pg2", done).status_code == 403
    assert w.visit("sup", done).status_code == 200 and w.status(done) == "pending_incharge"
    assert w.approve("sup", done, 1).status_code == 403
    assert w.approve("inc", done, 1).status_code == 200 and w.status(done) == "approved"

    # The supervisor leaves with nobody chosen: the In-Charge stands in and it is flagged.
    assert w.leave("inc", "sup").status_code == 200
    assert w.get(live)["supervisor_id"] == w.u["inc"] and w.get(live)["continuity_flags"]["supervisor"] is True
    m = w.call("inc", "GET", "/continuity/maintenance?status=unassigned").json()
    assert {i["id"] for i in m["items"]} == {done, live}

    # The In-Charge gives both to a new supervisor, and the visits to a PG.
    assert w.call("inc", "POST", f"/continuity/cases/{done}/assign", {"clinician_id": w.u["sup2"], "pg_id": w.u["pg3"]}).status_code == 200
    assert w.call("inc", "POST", f"/continuity/cases/{live}/assign", {"clinician_id": w.u["sup2"]}).status_code == 200
    assert w.call("inc", "GET", "/continuity/maintenance").json()["counts"]["unassigned"] == 0
    assert w.get(live)["supervisor_id"] == w.u["sup2"]
    for who in ("pg3", "sup2"):
        assert w.call(who, "GET", f"/procedures/{done}").status_code == 200
        assert done in {p["id"] for p in w.call(who, "GET", "/procedures").json()}
    assert w.visit("pg3", done).status_code == 200 and w.approve("sup2", done, 2).status_code == 200 and w.status(done) == "approved"

    # Only the College Admin can mark an In-Charge as left.
    assert w.leave("inc", "inc").status_code == 400
    assert w.leave("inc2", "sup2").status_code == 403
    assert w.leave("admin", "inc").status_code == 200
    assert w.visit("pg3", done, FAILED).status_code == 200
    assert w.approve("sup2", done, 3).status_code == 200 and w.status(done) == "pending_incharge"
    assert w.approve("admin", done, 3).status_code == 200 and w.status(done) == "approved"

    # Past the old limit of four.
    for n in (4, 5):
        assert w.visit("pg3", done).status_code == 200 and w.approve("sup2", done, n).status_code == 200
    assert len(w.get(done)["followups"]) == 5
    kinds = [h["kind"] for h in w.get(done)["continuity_history"]]
    assert kinds.count("clinician") == 2 and "incharge" in kinds and "pg" in kinds


def test_case_survives_when_every_account_is_gone(w):
    cid = w.case()
    w.db.users.delete_many({"_id": {"$in": [w.oid(w.u[k]) for k in ("pg", "sup", "inc")]}})
    assert w.call("admin", "GET", f"/procedures/{cid}").status_code == 200
    assert cid in {p["id"] for p in w.call("admin", "GET", "/procedures").json()}
    assert w.call("inc2", "GET", f"/procedures/{cid}").status_code == 403       # another department
    assert w.call("alien", "GET", f"/procedures/{cid}").status_code == 403      # another college
    assert w.call("alien", "GET", f"/continuity/cases/{cid}").status_code == 403
    assert cid not in {i["id"] for i in w.call("alien", "GET", "/continuity/maintenance").json()["items"]}
    team = w.call("admin", "GET", f"/continuity/cases/{cid}").json()
    assert team["team"]["clinician"]["id"] == w.u["admin"] and team["team"]["needs_clinician"]


def test_approval_rules(w):
    cid = w.case()
    assert w.visit("pg", cid).status_code == 200                                 # a PG still here works as before
    assert w.approve("inc", cid, 1).status_code == 403
    assert w.approve("sup", cid, 1).status_code == 200 and w.status(cid) == "approved"
    assert w.visit("pg", cid).status_code == 200
    assert w.approve("sup", cid, 2, escalate=True).status_code == 200 and w.status(cid) == "pending_incharge"
    r = w.call("inc", "POST", f"/procedures/{cid}/followups/2/approve", {"action": "reject", "rejection_reason": "Repeat the IOPA"})
    assert r.status_code == 200 and w.status(cid) == "rejected"
    assert w.visit("pg", cid, FAILED).status_code == 200 and len(w.get(cid)["followups"]) == 2
    assert w.approve("sup", cid, 2).status_code == 200 and w.status(cid) == "pending_incharge"
    assert w.approve("inc", cid, 2).status_code == 200
    assert w.visit("inc", cid, FAILED).status_code == 200 and w.status(cid) == "pending_supervisor"
    assert w.approve("inc", cid, 3).status_code == 403
    assert w.approve("sup", cid, 3).status_code == 200 and w.status(cid) == "approved"   # both have now signed


def test_two_people_cannot_submit_the_same_visit(w):
    from concurrent.futures import ThreadPoolExecutor
    cid = w.case()
    w.call("pg", "GET", "/auth/me"), w.call("sup", "GET", "/auth/me")
    with ThreadPoolExecutor(6) as ex:
        codes = [r.status_code for r in ex.map(lambda who: w.visit(who, cid), ["pg", "sup"] * 3)]
    assert codes.count(200) == 1 and set(codes) <= {200, 400, 409} and len(w.get(cid)["followups"]) == 1


def test_delete_is_refused_and_restore_works(w):
    w.case()
    r = w.call("inc", "DELETE", f"/users/{w.u['pg']}")
    assert r.status_code == 409 and "Mark as left" in r.json()["detail"]
    assert w.call("inc", "DELETE", f"/users/{w.u['pg3']}").status_code == 200
    assert w.leave("inc", "pg").status_code == 200
    assert w.u["pg"] not in {x["id"] for x in w.call("inc", "GET", "/users?role=student").json()}
    assert w.call("inc", "PUT", f"/organizations/users/{w.u['pg']}/enable").status_code == 200
    w.heads.pop("pg", None)
    assert w.call("pg", "GET", "/auth/me").status_code == 200
    assert w.call("inc2", "PUT", f"/organizations/users/{w.u['pg']}/disable").status_code == 403


def test_self_deletion_hands_cases_over(w):
    done, live = w.case(), w.case("phase2_approved")
    assert w.call("pg", "POST", "/auth/delete-account", {"confirm": "DELETE", "password": PW}).status_code == 200
    assert w.get(done)["maintenance"]["clinician_id"] == w.u["sup"] and w.get(live)["continuity_flags"]["student"] is True
    assert live in {i["id"] for i in w.call("inc", "GET", "/continuity/maintenance?status=unassigned").json()["items"]}
    assert w.call("inc", "POST", f"/continuity/cases/{live}/assign", {"pg_id": w.u["pg2"]}).status_code == 200
    assert w.get(live)["student_id"] == w.u["pg2"] and not w.get(live)["continuity_flags"].get("student")


def test_faculty_run_case_keeps_an_owner(w):
    cid = w.case("phase1_approved", student_id="", student_name="", created_by_id=w.u["sup"], created_by_role="supervisor")
    assert w.leave("inc", "sup", supervisor_to=w.u["sup2"]).status_code == 200
    p = w.get(cid)
    assert (p["created_by_id"], p["supervisor_id"], p["original_created_by_id"]) == (w.u["sup2"], w.u["sup2"], w.u["sup"])


def test_choices_are_checked(w):
    cid = w.case()
    assert w.leave("inc", "pg", completed_pg=w.u["alien"]).status_code == 400
    assert w.leave("pg", "pg2").status_code == 403 and w.leave("alien", "pg").status_code == 403
    assert w.leave("inc", "admin").status_code in (400, 403)
    assert w.call("sup", "POST", f"/continuity/cases/{cid}/assign", {"clinician_id": w.u["sup2"]}).status_code == 403
    assert w.call("sup", "POST", f"/continuity/cases/{cid}/assign", {"pg_id": w.u["pg2"], "recall_months": 3}).status_code == 200
    assert w.call("sup2", "GET", f"/continuity/cases/{cid}").status_code == 403
    assert w.call("pg2", "GET", "/continuity/maintenance").json()["items"][0]["recall_status"] == "overdue"
    assert w.visit("pg", cid).status_code == 403                                 # replaced as the visiting PG


def test_logbook(w):
    w.case()
    r = w.call("pg", "GET", "/continuity/logbook/me")
    assert r.status_code == 200 and "2025-10" in r.text and "40-49" in r.text
    assert "patient" not in r.text.split("exact dates.")[1].lower() and f"R{w.tag}" not in r.text
    assert w.call("pg2", "GET", f"/continuity/logbook/{w.u['pg']}").status_code == 403
    assert w.leave("inc", "pg").status_code == 200
    assert w.call("inc", "GET", f"/continuity/logbook/{w.u['pg']}").status_code == 200


def _service(w):
    import sys
    sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    import case_continuity as cc
    from motor.motor_asyncio import AsyncIOMotorClient
    return cc.ContinuityService(AsyncIOMotorClient("mongodb://127.0.0.1:27017")["implanr_local"], None, None, None, None)


def test_older_cases_get_their_college_and_department(w):
    import asyncio
    cid = w.case(org_id=None, department_id=None)
    kept = w.case(department_id=w.D["D2"])

    async def go():
        await _service(w).backfill_ownership()
    asyncio.run(go())
    assert (w.get(cid)["org_id"], w.get(cid)["department_id"]) == (w.org, w.D["D1"])
    assert w.get(kept)["department_id"] == w.D["D2"]


def test_weekly_summary_goes_once_and_names_no_patient(w):
    import asyncio
    w.case(), w.case()

    async def go():
        s = _service(w)
        await asyncio.gather(*(s.run_digest() for _ in range(4)))
    asyncio.run(go())
    for who in ("sup", "pg", "inc"):
        got = list(w.db.notifications.find({"user_id": w.u[who], "type": "recall_digest"}))
        assert len(got) == 1 and "2 overdue" in got[0]["message"] and w.tag not in got[0]["message"]
    assert not w.db.notifications.count_documents({"user_id": w.u["sup2"], "type": "recall_digest"})


def test_referred_case_returns_to_somebody_who_is_still_here(w):
    cid = w.case("phase2_approved", student_id=w.u["pg3"], supervisor_id=w.u["inc2"], original_student_id=w.u["pg"], original_supervisor_id=w.u["sup"])
    assert w.leave("inc", "pg", ongoing_pg=w.u["pg2"]).status_code == 200
    assert w.leave("inc", "sup", supervisor_to=w.u["sup2"]).status_code == 200
    p = w.get(cid)
    assert (p["original_student_id"], p["original_supervisor_id"], p["student_id"]) == (w.u["pg2"], w.u["sup2"], w.u["pg3"])


# ── Found in the full role-by-role run, 25 Dec 2026 ──

def _to_recipient(w, cid, by="pg", to="pg2"):
    assert w.call(by, "POST", f"/procedures/{cid}/transfer/request", {"to_student_id": w.u[to], "reason": "Course ends soon"}).status_code == 200
    if by == "pg":
        assert w.call("sup", "POST", f"/procedures/{cid}/transfer/supervisor-approve").status_code == 200
        assert w.call("inc", "POST", f"/procedures/{cid}/transfer/incharge-approve").status_code == 200


def test_only_the_cases_team_can_change_it(w):
    cid = w.case("phase2_approved")
    _to_recipient(w, cid)
    assert w.call("pg2", "POST", f"/procedures/{cid}/transfer/accept").status_code == 200
    assert w.call("pg", "GET", f"/procedures/{cid}").status_code == 200              # may still read it
    for who in ("pg", "pg3", "sup2"):
        for path, body in (("archive", None), ("unarchive", None), ("survival-review", {"all_survived": True, "failures": []}),
                           ("stage2/surgical", {"isq_value": ["70"]}), ("smart-planner", {})):
            assert w.call(who, "POST", f"/procedures/{cid}/{path}", body).status_code == 403, (who, path)
    p = w.get(cid)
    assert p["status"] == "phase2_approved" and not p.get("archived") and p["created_by_id"] == w.u["pg2"] and p["original_created_by_id"] == w.u["pg"]
    assert w.call("pg2", "POST", f"/procedures/{cid}/survival-review", {"all_survived": True, "failures": []}).status_code == 200
    assert w.call("sup", "POST", f"/procedures/{cid}/archive").status_code == 200


def test_unarchive_from_the_list_and_completed_cases_stay_in_maintenance(w):
    cid = w.case()
    assert w.call("pg", "POST", f"/procedures/{cid}/archive").status_code == 403
    assert w.call("sup", "POST", f"/procedures/{cid}/archive").status_code == 200
    ids = [x["id"] for x in w.call("sup", "GET", "/procedures/archived").json()]
    assert cid in ids and w.call("sup", "POST", f"/procedures/{cid}/unarchive").status_code == 200


def test_ignored_transfer_expires_and_double_accept_counts_once(w):
    from concurrent.futures import ThreadPoolExecutor
    cid = w.case("phase1_approved")
    _to_recipient(w, cid)
    w.db.procedures.update_one({"_id": w.oid(cid)}, {"$set": {"transfer_request.recipient_deadline": "2026-01-01T00:00:00+00:00"}})
    _to_recipient(w, cid, to="pg3")
    assert w.get(cid)["last_transfer_attempt"]["status"] == "timed_out"
    w.call("pg3", "GET", "/auth/me")
    with ThreadPoolExecutor(5) as ex:
        codes = [r.status_code for r in ex.map(lambda _: w.call("pg3", "POST", f"/procedures/{cid}/transfer/accept"), range(5))]
    assert codes.count(200) == 1 and len(w.get(cid)["transfer_history"]) == 1


def test_in_charge_in_the_supervisors_place_can_approve_a_transfer(w):
    cid = w.case("phase1_approved", supervisor_id=w.u["inc"], implant_incharge_id=w.u["admin"])
    assert w.call("pg", "POST", f"/procedures/{cid}/transfer/request", {"to_student_id": w.u["pg2"], "reason": "Course ends soon"}).status_code == 200
    assert w.call("admin", "POST", f"/procedures/{cid}/transfer/supervisor-approve").status_code == 403
    assert w.call("inc", "POST", f"/procedures/{cid}/transfer/supervisor-approve").status_code == 200
    assert w.call("admin", "POST", f"/procedures/{cid}/transfer/incharge-approve").status_code == 200


def test_waiting_visits_go_to_todays_team(w):
    cid = w.case(created_at=__import__("datetime").datetime(2020, 1, 1))
    assert w.call("inc", "POST", f"/continuity/cases/{cid}/assign", {"clinician_id": w.u["sup2"], "pg_id": w.u["pg2"]}).status_code == 200
    assert w.visit("pg2", cid, FAILED).status_code == 200

    def waiting(who):
        return [i["id"] for i in w.call(who, "GET", "/continuity/my-approvals").json()["items"]]
    assert waiting("sup2") == [cid] and waiting("sup") == [] and waiting("inc") == [] and waiting("pg2") == []
    assert w.approve("sup2", cid, 1).status_code == 200
    assert waiting("sup2") == [] and waiting("inc") == [cid]
    for path in ("clinical-evaluation", "augmentation-checklist", "consent-content"):
        for who in ("sup2", "pg2"):
            assert w.call(who, "GET", f"/procedures/{cid}/{path}").status_code == 200, (who, path)
    assert w.call("pg2", "GET", f"/tutor/cases/{cid}").status_code == 200


def test_people_who_left_take_no_seat(w):
    body = {"email": f"{w.tag}.new@example.com".lower(), "name": f"{w.tag} new", "password": PW, "role": "implant_incharge", "department_id": w.D["D1"]}
    w.db.departments.insert_one({"_id": w.oid(w.D["D1"]), "org_id": w.org, "name": w.tag})
    try:
        w.db.users.update_one({"_id": w.oid(w.u["sup2"])}, {"$set": {"role": "implant_incharge"}})   # two In-Charges: the department is full
        assert w.call("admin", "POST", "/users", body).status_code == 400
        assert w.leave("admin", "inc").status_code == 200
        r = w.call("admin", "POST", "/users", body)
        assert r.status_code == 200, r.text
        w.u["new"] = r.json()["id"]
        assert w.call("admin", "PUT", f"/organizations/users/{w.u['inc']}/enable").status_code == 400   # full again
    finally:
        w.db.departments.delete_one({"_id": w.oid(w.D["D1"])})


# ── The case's supervisor may start a transfer; nobody off the case may read it (Dec 2026) ──

def test_supervisor_starts_a_transfer_and_the_in_charge_approves(w):
    cid = w.case("phase1_approved", created_by_role="student")
    ask = lambda who, to="pg2": w.call(who, "POST", f"/procedures/{cid}/transfer/request", {"to_student_id": w.u[to], "reason": "PG is on long leave"})  # noqa: E731
    act = lambda who, what: w.call(who, "POST", f"/procedures/{cid}/transfer/{what}", {}).status_code  # noqa: E731
    assert ask("sup2").status_code == 403 and ask("sup").status_code == 200
    tr = w.get(cid)["transfer_request"]
    assert (tr["status"], tr["initiated_by_role"]) == ("pending_incharge", "supervisor") and tr["supervisor_approved_at"]
    assert act("sup", "incharge-approve") == 403 and act("pg", "decline") == 403 and act("pg2", "accept") == 403
    # Approved after more than 48 hours: the new PG's time starts now.
    w.db.procedures.update_one({"_id": w.oid(cid)}, {"$set": {"transfer_request.recipient_deadline": "2026-01-01T00:00:00+00:00"}})
    assert act("inc", "incharge-approve") == 200 and act("pg2", "accept") == 200
    p = w.get(cid)
    assert p["student_id"] == w.u["pg2"] and p["transfer_history"][-1]["initiated_by_role"] == "supervisor"
    assert ask("sup", "pg3").status_code == 200 and act("sup", "decline") == 200 and not w.get(cid).get("transfer_request")


def test_supervisor_cannot_start_a_transfer_nobody_can_approve(w):
    body = {"to_student_id": w.u["pg2"], "reason": "PG is on long leave"}
    for kw in ({"implant_incharge_id": None}, {"student_id": None}):
        cid = w.case("phase1_approved", **kw)
        assert w.call("sup", "POST", f"/procedures/{cid}/transfer/request", body).status_code == 400


def test_colleagues_not_on_the_case_cannot_read_it(w):
    cid = w.case(assistant_id=w.u["pg2"])
    parts = ("", "/implant-plan", "/active-implants", "/implant-lifecycle", "/patient-history", "/consent-content", "/consent-form-template",
             "/referrals", "/badge", "/zygoma-cosigns", "/add-implant/context", "/referral/eligible-assignees")
    for part in parts:
        for who, want in (("pg3", 403), ("sup2", 403), ("inc2", 403), ("sup", 200), ("inc", 200), ("pg", 200)):
            assert w.call(who, "GET", f"/procedures/{cid}{part}").status_code == want, (who, part)
    assert w.call("pg2", "GET", f"/procedures/{cid}").json()["viewer_is_assistant"] is True
    assert w.call("sup2", "POST", "/ai/case-summary", {"procedure_id": cid}).status_code == 403
    assert w.tag not in w.call("sup2", "GET", "/procedures/nurse/consent-cases").text and w.tag in w.call("sup", "GET", "/procedures/nurse/consent-cases").text


def test_forum_share_shows_the_case_but_not_the_rest(w):
    for anonymous in (False, True):
        cid = w.case(approval_history=[{"by_name": f"{w.tag} sup", "by": w.u["sup"]}], phase1_diagnosis={"text": f"{w.tag} patient, 47 y"}, assistant_name=f"{w.tag} pg2")
        tid = w.db.forum_threads.insert_one({"id": uuid.uuid4().hex, "procedure_id": cid, "status": "open", "anonymous": anonymous}).inserted_id
        try:
            r = w.call("pg3", "GET", f"/procedures/{cid}")
            assert r.status_code == 200 and (w.tag not in r.text) == anonymous
            assert w.call("pg3", "GET", f"/procedures/{cid}/implant-plan").status_code == 200
            for part in ("consent-content", "patient-history", "badge", "referrals"):
                assert w.call("pg3", "GET", f"/procedures/{cid}/{part}").status_code == 403, part
            assert w.call("alien", "GET", f"/procedures/{cid}").status_code == 403
        finally:
            w.db.forum_threads.delete_one({"_id": tid})


def test_files_open_for_the_cases_team_only(w):
    import io
    import requests
    w.call("pg", "GET", "/auth/me")
    up = lambda: requests.post(f"{BASE}/api/uploads/media-temp", files={"file": ("x.png", io.BytesIO(b"x"), "image/png")}, headers=w.heads["pg"][0], timeout=30).json()  # noqa: E731
    names = [up()["filename"] for _ in range(3)]
    opens = lambda who, f: w.call(who, "GET", f"/uploads/{f}").status_code  # noqa: E731
    assert opens("pg", names[0]) == 200 and opens("sup", names[0]) == 403        # not on a case yet
    w.case(phase4_step2_iopa_uploads={"36": {"filename": names[0]}}, followups=[{"iopa_uploads": {"36": {"filename": names[1]}}}], other_place={"deep": [names[2]]},
           assistant_id=w.u["pg2"])
    for f in names:
        assert [opens(x, f) for x in ("pg", "sup", "inc", "admin")] == [200] * 4, f
        assert [opens(x, f) for x in ("pg3", "sup2", "inc2", "alien")] == [403] * 4, f
    assert opens("pg2", names[0]) == 200 and opens("pg2", names[1]) == 403       # assistant: Phases 1-4 only
