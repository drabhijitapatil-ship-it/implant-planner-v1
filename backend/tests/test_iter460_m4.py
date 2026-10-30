"""Iteration 460 — Case Album M4: approval workflow, PPTX export, notifications (N1–N4)."""
import asyncio
import io
import os
import sys
import zipfile

import pytest
import requests


def _env_url():
    v = os.environ.get("EXPO_PUBLIC_BACKEND_URL")
    if not v:
        for line in open("/app/frontend/.env"):
            if line.startswith("EXPO_PUBLIC_BACKEND_URL="):
                v = line.split("=", 1)[1].strip().strip('"')
    return v.rstrip("/")


B = _env_url() + "/api"
PID = "69cfb036a19e1d1819e0f6fd"
S = {}


def login(u, p):
    r = requests.post(f"{B}/auth/login", json={"identifier": u, "password": p}, timeout=30)
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(scope="module", autouse=True)
def ctx():
    S["H"] = login("Abhijit.patil", "Admin@123")
    S["HS"] = login("Paresh.gandhi", "Supervisor@123")
    S["HST"] = login("Gaurav.pandey", "Student@123")
    # setup: mark every missing requirement not-available and move to step 'album'
    a = requests.get(f"{B}/procedures/{PID}/albums", headers=S["H"], timeout=30).json()["albums"][0]
    base = f"{B}/procedures/{PID}/albums/{a['id']}"
    req = requests.get(f"{base}/requirements", headers=S["H"], timeout=60).json()
    marked = [x["key"] for x in req["requirements"] if x["status"] == "missing"]
    for k in marked:
        requests.post(f"{base}/requirements/{k}/not-available", headers=S["H"], json={"reason": "Not taken at the time"}, timeout=30)
    requests.patch(base, headers=S["H"], json={"step": "layout"}, timeout=30)
    requests.patch(base, headers=S["H"], json={"step": "album"}, timeout=30)
    yield
    # teardown: undo the marks this suite created (step auto-reverts on GET requirements)
    for k in marked:
        requests.post(f"{base}/requirements/{k}/undo", headers=S["H"], timeout=30)
    requests.get(f"{base}/requirements", headers=S["H"], timeout=60)


def url(suffix=""):
    return f"{B}/procedures/{PID}/albums/{S['aid']}{suffix}"


def album():
    return requests.get(f"{B}/procedures/{PID}/albums", headers=S["H"], timeout=30).json()["albums"][0]


# ── album list exposes status + approval ──
def test_list_has_status_and_approval():
    r = requests.get(f"{B}/procedures/{PID}/albums", headers=S["H"], timeout=30)
    assert r.status_code == 200
    a = r.json()["albums"][0]
    S["aid"] = a["id"]
    S["na_keys"] = list((a.get("not_available") or {}).keys())
    assert "status" in a and isinstance(a["approval"], dict)
    assert a["step"] == "album"
    # make sure we start from draft
    if a["status"] != "draft":
        requests.patch(url(), headers=S["H"], json={"backdrop": "slate" if a["backdrop"] == "black" else "black"}, timeout=30)
        assert album()["status"] == "draft"


# ── exports gated on approval ──
def test_export_pptx_draft_409():
    r = requests.get(url("/export"), headers=S["H"], params={"fmt": "pptx"}, timeout=60)
    assert r.status_code == 409, r.status_code


# ── submit / double submit / self-approve / student approve ──
def test_submit_and_guards():
    r = requests.post(url("/submit"), headers=S["H"], timeout=60)
    assert r.status_code == 200, r.text
    a = r.json()["album"]
    assert a["status"] == "submitted"
    assert a["approval"]["submitted_by_name"] == "Dr. Abhijit Patil"
    assert requests.post(url("/submit"), headers=S["H"], timeout=60).status_code == 409
    assert requests.post(url("/approve"), headers=S["H"], timeout=60).status_code == 403
    assert requests.post(url("/approve"), headers=S["HST"], timeout=60).status_code == 403


# ── return validation + return by supervisor ──
def test_return_short_note_rejected():
    r = requests.post(url("/return"), headers=S["HS"], json={"note": "ab"}, timeout=30)
    assert r.status_code in (400, 422), r.status_code


def test_return_by_supervisor():
    r = requests.post(url("/return"), headers=S["HS"], json={"note": "Please add the final smile photo."}, timeout=30)
    assert r.status_code == 200, r.text
    a = r.json()["album"]
    assert a["status"] == "returned"
    assert a["approval"]["return_note"] == "Please add the final smile photo."
    assert album()["status"] == "returned"


# ── resubmit, edit while submitted drops to draft ──
def test_resubmit_then_edit_drops_to_draft():
    r = requests.post(url("/submit"), headers=S["H"], timeout=60)
    assert r.status_code == 200 and r.json()["album"]["status"] == "submitted"
    assert r.json()["album"]["approval"]["return_note"] is None
    r = requests.patch(url(), headers=S["H"], json={"backdrop": "slate"}, timeout=30)
    assert r.status_code == 200 and r.json()["album"]["status"] == "draft"
    assert requests.post(url("/approve"), headers=S["HS"], timeout=60).status_code == 409


# ── approve by supervisor ──
def test_submit_and_approve():
    assert requests.post(url("/submit"), headers=S["H"], timeout=60).json()["album"]["status"] == "submitted"
    r = requests.post(url("/approve"), headers=S["HS"], timeout=120)
    assert r.status_code == 200, r.text
    a = r.json()["album"]
    assert a["status"] == "approved"
    assert a["approval"]["approved_file"].endswith(".pdf")
    assert a["approval"]["approved_version"] == a["version"]
    assert a["approval"]["approved_by_name"] == "Dr. Paresh Gandhi"
    S["approved_file"] = a["approval"]["approved_file"]


# ── exports after approval ──
def test_export_pdf():
    r = requests.get(url("/export"), headers=S["H"], params={"fmt": "pdf"}, timeout=120)
    assert r.status_code == 200 and r.headers["content-type"].startswith("application/pdf")
    assert r.content[:4] == b"%PDF"


def test_export_png():
    r = requests.get(url("/export"), headers=S["H"], params={"fmt": "png"}, timeout=180)
    assert r.status_code == 200
    ct = r.headers["content-type"]
    assert ct.startswith("image/png") or ct.startswith("application/zip")
    if ct.startswith("application/zip"):
        assert len(zipfile.ZipFile(io.BytesIO(r.content)).namelist()) >= 1


def test_export_pptx_slide_count():
    from pptx import Presentation
    r = requests.get(url("/export"), headers=S["H"], params={"fmt": "pptx"}, timeout=180)
    assert r.status_code == 200, r.text[:200]
    assert r.headers["content-type"] == "application/vnd.openxmlformats-officedocument.presentationml.presentation"
    prs = Presentation(io.BytesIO(r.content))
    pc = requests.get(url("/pages"), headers=S["H"], timeout=60).json()["page_count"]
    assert len(prs.slides) == pc, (len(prs.slides), pc)


# ── edit after approval → draft; pptx blocked; last approved pdf served ──
def test_edit_after_approval():
    r = requests.patch(url(), headers=S["H"], json={"backdrop": "black"}, timeout=30)
    assert r.json()["album"]["status"] == "draft"
    assert requests.get(url("/export"), headers=S["H"], params={"fmt": "pptx"}, timeout=60).status_code == 409
    r = requests.get(url("/export"), headers=S["H"], params={"fmt": "pdf", "intended_use": "clinical_record"}, timeout=60)
    assert r.status_code == 200 and r.headers["content-type"].startswith("application/pdf")
    assert S["approved_file"] in r.headers.get("content-disposition", "")


# ── notifications N2/N3/N4 ──
def _types(h):
    n = requests.get(f"{B}/notifications", headers=h, timeout=30).json()
    n = n if isinstance(n, list) else n.get("notifications", [])
    return [x.get("type") for x in n]


def test_notifications_supervisor_submitted():
    assert "album_submitted" in _types(S["HS"])


def test_notifications_admin_approved_returned():
    t = _types(S["H"])
    assert "album_approved" in t and "album_returned" in t


# ── N1: PhotoService.signoff_notice writes snapshot + photo_missing notifications ──
def test_n1_signoff_notice_direct():
    sys.path.insert(0, "/app/backend")
    from dotenv import load_dotenv
    load_dotenv("/app/backend/.env")
    from motor.motor_asyncio import AsyncIOMotorClient
    from bson import ObjectId
    from case_photos_service import PhotoService

    async def run():
        db = AsyncIOMotorClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
        proc = await db.procedures.find_one({"_id": ObjectId(PID)})
        had_snap = "1" in (proc.get("photo_protocol_snapshots") or {})
        old_snap = (proc.get("photo_protocol_snapshots") or {}).get("1")
        from pathlib import Path

        async def _noop_log(**kw):
            return None
        svc = PhotoService(db, Path("/app/backend/uploads"), _noop_log)
        before = await db.notifications.count_documents({"procedure_id": PID, "type": "photo_missing"})
        marker = await db.notifications.find_one(sort=[("_id", -1)])
        await svc.signoff_notice(PID, 1, {"_id": "x", "name": "Test"})
        proc2 = await db.procedures.find_one({"_id": ObjectId(PID)})
        snap = (proc2.get("photo_protocol_snapshots") or {}).get("1")
        q = {"procedure_id": PID, "type": "photo_missing"}
        if marker:
            q["_id"] = {"$gt": marker["_id"]}
        created = await db.notifications.find(q).to_list(50)
        # cleanup
        await db.notifications.delete_many({"_id": {"$in": [c["_id"] for c in created]}})
        if had_snap:
            await db.procedures.update_one({"_id": proc["_id"]}, {"$set": {"photo_protocol_snapshots.1": old_snap}})
        else:
            await db.procedures.update_one({"_id": proc["_id"]}, {"$unset": {"photo_protocol_snapshots.1": ""}})
        return snap, created, before

    snap, created, _ = asyncio.run(run())
    assert isinstance(snap, list) and len(snap) > 0 and "key" in snap[0]
    assert len(created) >= 1, "no photo_missing notifications created"
    assert "required photograph" in created[0]["message"]
