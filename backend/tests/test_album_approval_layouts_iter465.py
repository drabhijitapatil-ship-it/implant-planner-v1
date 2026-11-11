"""Case Album iter465: no placeholder cells across layouts, matrix phase names, exports without approval,
phase-like approval protocol (student→supervisor→in-charge, supervisor→in-charge, in-charge→none), post-approval editing."""
import os
import uuid
import pytest
import requests
from bson import ObjectId
from dotenv import load_dotenv
from pymongo import MongoClient

BASE_URL = [l.split("=", 1)[1].strip() for l in open("/app/frontend/.env") if l.startswith("EXPO_PUBLIC_BACKEND_URL=")][0].rstrip("/")
API = f"{BASE_URL}/api"
PID = "6ae96f60ca794ea79e16a220"          # Demo Patient (student Gaurav, supervisor Paresh)
TARGET_AID = "6af34c59cad4988398a21930"
LAYOUTS = ["sequence", "matrix", "timeline", "same_view", "before_after", "radiographic"]
RUN = uuid.uuid4().hex[:6]

load_dotenv("/app/backend/.env")
DB = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
CREATED = []


def _login(ident, pw):
    r = requests.post(f"{API}/auth/login", json={"identifier": ident, "password": pw})
    if r.status_code != 200:
        pytest.skip(f"login failed {ident}: {r.text}")
    j = r.json()
    return {"Authorization": "Bearer " + j["access_token"]}, j.get("user", {})


@pytest.fixture(scope="module")
def H():
    s, su = _login("Gaurav.pandey", "Student@123")
    v, vu = _login("Paresh.gandhi", "Supervisor@123")
    i, iu = _login("Abhijit.patil", "Admin@123")
    yield {"student": s, "supervisor": v, "incharge": i}
    for aid in CREATED:   # cleanup only albums created here (by id) + their notifications (unique run token)
        DB.photo_albums.delete_one({"_id": ObjectId(aid)})
    DB.notifications.delete_many({"message": {"$regex": f"TEST_{RUN}"}})


def _new_album(h, who):
    r = requests.post(f"{API}/procedures/{PID}/albums", headers=h, json={"name": f"TEST_{RUN}_{who}"})
    assert r.status_code == 200, r.text
    aid = r.json()["album"]["id"]
    CREATED.append(aid)
    return aid


def _complete(h, aid):
    base = f"{API}/procedures/{PID}/albums/{aid}"
    req = requests.get(f"{base}/requirements", headers=h).json()
    reason = req["reasons"][0]
    for x in req["requirements"]:
        if x["required"] and x["status"] == "missing":
            rr = requests.post(f"{base}/requirements/{x['key']}/not-available", headers=h, json={"reason": reason})
            assert rr.status_code == 200, rr.text
    req = requests.get(f"{base}/requirements", headers=h).json()
    assert req["complete"], f"still incomplete {req['ready']}/{req['required_total']}"


def _cells(pages):
    return [c for p in pages for bl in p["blocks"] for c in bl["cells"]]


# --- Layout pages: no placeholder cells; matrix phase names / Not taken ---
class TestLayouts:
    def test_target_album_sequence_has_phase2(self, H):
        r = requests.get(f"{API}/procedures/{PID}/albums/{TARGET_AID}/pages", headers=H["incharge"])
        assert r.status_code == 200, r.text
        pages = r.json()["pages"]
        txt = " ".join(str(t.get("text", "")) for p in pages for t in p.get("texts", [])) + " " + " ".join(str(p.get("header")) for p in pages)
        print("target pages:", len(pages))
        assert "PHASE 1" in txt.upper() and "PHASE 2" in txt.upper(), txt[:600]
        assert not [c for c in _cells(pages) if c.get("type") == "placeholder"]

    @pytest.mark.parametrize("layout", LAYOUTS)
    def test_layout_no_placeholders(self, H, layout):
        if not hasattr(TestLayouts, "aid"):
            TestLayouts.aid = _new_album(H["student"], "layouts")
        aid = TestLayouts.aid
        r = requests.patch(f"{API}/procedures/{PID}/albums/{aid}", headers=H["student"], json={"layout": layout})
        assert r.status_code == 200 and r.json()["album"]["layout"] == layout
        r = requests.get(f"{API}/procedures/{PID}/albums/{aid}/pages", headers=H["student"])
        assert r.status_code == 200, r.text
        pages = r.json()["pages"]
        cells = _cells(pages)
        types = {}
        for c in cells:
            types[c.get("type")] = types.get(c.get("type"), 0) + 1
        print(layout, "pages", len(pages), "cell types", types)
        assert not [c for c in cells if c.get("type") == "placeholder"], f"{layout} has placeholder cells"
        empties = [c for c in cells if c.get("type") == "empty"]
        texts = [t.get("text", "") for p in pages for t in p.get("texts", [])]
        if layout != "matrix":
            assert not empties, f"{layout} has empty cells"
        else:
            if empties:
                assert "Not taken" in texts
            assert any("Diagnosis" in t for t in texts), texts[:30]
            print("matrix texts sample:", [t for t in texts if "Phase" in t or "Diagnosis" in t or "Surgery" in t][:12])


# --- Exports available for a DRAFT album ---
class TestExportDraft:
    @pytest.mark.parametrize("fmt,ctype", [("pdf", "application/pdf"), ("png", "image/png|application/zip"), ("pptx", "presentation")])
    def test_export_draft(self, H, fmt, ctype):
        if not hasattr(TestExportDraft, "aid"):
            TestExportDraft.aid = _new_album(H["student"], "export")
        a = requests.get(f"{API}/procedures/{PID}/albums", headers=H["student"]).json()["albums"]
        assert next(x for x in a if x["id"] == TestExportDraft.aid)["status"] == "draft"
        for role in ("student", "supervisor"):
            r = requests.get(f"{API}/procedures/{PID}/albums/{TestExportDraft.aid}/export", headers=H[role],
                             params={"fmt": fmt, "intended_use": "clinical_record"}, timeout=120)
            assert r.status_code == 200, f"{role} {fmt}: {r.status_code} {r.text[:200]}"
            assert any(c in r.headers["content-type"] for c in ctype.split("|"))
            assert len(r.content) > 1000


# --- Approval protocol ---
class TestApproval:
    def test_student_flow(self, H):
        aid = _new_album(H["student"], "student")
        _complete(H["student"], aid)
        base = f"{API}/procedures/{PID}/albums/{aid}"
        r = requests.post(f"{base}/submit", headers=H["student"])
        assert r.status_code == 200, r.text
        a = r.json()["album"]
        assert a["status"] == "submitted" and a["approval"]["approval_stage"] == "supervisor"
        # student cannot approve own
        assert requests.post(f"{base}/approve", headers=H["student"]).status_code == 403
        r = requests.post(f"{base}/approve", headers=H["supervisor"])
        assert r.status_code == 200, r.text
        a = r.json()["album"]
        assert a["status"] == "submitted" and a["approval"]["approval_stage"] == "incharge"
        assert a["approval"]["supervisor_approved_by_name"]
        # supervisor cannot approve again at in-charge stage
        assert requests.post(f"{base}/approve", headers=H["supervisor"]).status_code == 403
        r = requests.post(f"{base}/approve", headers=H["incharge"])
        assert r.status_code == 200 and r.json()["album"]["status"] == "approved"
        proc = DB.procedures.find_one({"_id": ObjectId(PID)}, {"student_id": 1, "supervisor_id": 1})
        notes = list(DB.notifications.find({"type": "album_approved", "message": {"$regex": f"TEST_{RUN}_student"}}))
        recips = {str(n.get("user_id") or n.get("recipient_id")) for n in notes}
        print("album_approved notifications:", len(notes), recips)
        assert str(proc["student_id"]) in recips and str(proc["supervisor_id"]) in recips
        # post-approval edits keep approved; resubmit -> 409
        r = requests.patch(base, headers=H["student"], json={"layout": "matrix", "options": {"show_dates": False}})
        assert r.status_code == 200 and r.json()["album"]["status"] == "approved"
        req = requests.get(f"{base}/requirements", headers=H["student"]).json()
        k = next(iter(req["album"]["not_available"]))
        assert requests.post(f"{base}/requirements/{k}/undo", headers=H["student"]).json()["album"]["status"] == "approved"
        r = requests.post(f"{base}/submit", headers=H["student"])
        assert r.status_code == 409 and "already approved" in r.text

    def test_supervisor_flow(self, H):
        aid = _new_album(H["supervisor"], "supervisor")
        _complete(H["supervisor"], aid)
        base = f"{API}/procedures/{PID}/albums/{aid}"
        r = requests.post(f"{base}/submit", headers=H["supervisor"])
        assert r.status_code == 200, r.text
        assert r.json()["album"]["approval"]["approval_stage"] == "incharge"
        assert requests.post(f"{base}/approve", headers=H["supervisor"]).status_code == 403
        r = requests.post(f"{base}/approve", headers=H["incharge"])
        assert r.status_code == 200 and r.json()["album"]["status"] == "approved"

    def test_incharge_flow(self, H):
        aid = _new_album(H["incharge"], "incharge")
        _complete(H["incharge"], aid)
        r = requests.post(f"{API}/procedures/{PID}/albums/{aid}/submit", headers=H["incharge"])
        assert r.status_code == 200 and r.json()["album"]["status"] == "approved", r.text

    def test_return_flow(self, H):
        aid = _new_album(H["student"], "return")
        _complete(H["student"], aid)
        base = f"{API}/procedures/{PID}/albums/{aid}"
        assert requests.post(f"{base}/submit", headers=H["student"]).status_code == 200
        r = requests.post(f"{base}/return", headers=H["supervisor"], json={"note": "TEST fix lighting"})
        assert r.status_code == 200 and r.json()["album"]["status"] == "returned"
        assert r.json()["album"]["approval"]["return_note"] == "TEST fix lighting"
        # resubmit → supervisor approves → in-charge returns at in-charge stage
        assert requests.post(f"{base}/submit", headers=H["student"]).status_code == 200
        assert requests.post(f"{base}/approve", headers=H["supervisor"]).json()["album"]["approval"]["approval_stage"] == "incharge"
        r = requests.post(f"{base}/return", headers=H["supervisor"], json={"note": "TEST again"})
        assert r.status_code == 403
        r = requests.post(f"{base}/return", headers=H["incharge"], json={"note": "TEST again"})
        assert r.status_code == 200 and r.json()["album"]["status"] == "returned"
