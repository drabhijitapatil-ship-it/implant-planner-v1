# Case Album selection retest (iteration 467): step fallback, no-op PUT, audit entry, excluded-requirement photos tickable
import os
import time
from datetime import datetime, timedelta

import pytest
import requests
from bson import ObjectId
from dotenv import load_dotenv
from pymongo import MongoClient

load_dotenv('/app/frontend/.env')
load_dotenv('/app/backend/.env')
BASE_URL = os.environ['EXPO_PUBLIC_BACKEND_URL'].rstrip('/')
API = f"{BASE_URL}/api"
PID = "69cfb036a19e1d1819e0f6fd"
AID = "6ae221d67c38714a67eb6eeb"
UNLABELLED = "6ae2247829f90606a9036eb9"
SEL = f"{API}/procedures/{PID}/albums/{AID}/selection"
ALB = f"{API}/procedures/{PID}/albums/{AID}"
REQ = f"{ALB}/requirements"
db = MongoClient(os.environ['MONGO_URL'])[os.environ['DB_NAME']]


@pytest.fixture(scope="module")
def H():
    r = requests.post(f"{API}/auth/login", json={"identifier": "Abhijit.patil", "password": "Admin@123"})
    if r.status_code != 200:
        pytest.skip("login failed")
    d = r.json()
    return {"Authorization": f"Bearer {d.get('access_token') or d.get('token')}"}


@pytest.fixture(scope="module", autouse=True)
def restore():
    orig = db.photo_albums.find_one({"_id": ObjectId(AID)}, {"selection": 1, "step": 1, "layout": 1, "excluded": 1, "status": 1})
    yield orig
    upd = {"$set": {k: orig[k] for k in ("step", "layout", "excluded", "status") if k in orig}}
    if "selection" in orig:
        upd["$set"]["selection"] = orig["selection"]
    else:
        upd["$unset"] = {"selection": ""}
    db.photo_albums.update_one({"_id": ObjectId(AID)}, upd)


def _album():
    return db.photo_albums.find_one({"_id": ObjectId(AID)})


def _set_step(step):
    db.photo_albums.update_one({"_id": ObjectId(AID)}, {"$set": {"step": step}})


def _sel(H):
    r = requests.get(SEL, headers=H)
    assert r.status_code == 200, r.text
    return r.json()


def _flat(sel):
    return [p for g in sel["groups"] for t in g["tabs"] for p in t["photos"]]


class TestStepFallback:
    def test_unlabelled_ticked_sends_back(self, H):
        r = requests.put(SEL, headers=H, json={"deselected": [], "order": {}})
        assert r.status_code == 200 and r.json()["unlabelled_selected"] >= 1
        _set_step("layout")
        r = requests.get(REQ, headers=H)
        assert r.status_code == 200, r.text
        assert r.json()["album"]["step"] == "match_photos"
        assert _album()["step"] == "match_photos"

    def test_nothing_ticked_sends_back(self, H):
        ids = [p["id"] for p in _flat(_sel(H))]
        r = requests.put(SEL, headers=H, json={"deselected": ids, "order": {}})
        assert r.status_code == 200 and r.json()["selected"] == 0
        _set_step("album")
        r = requests.get(REQ, headers=H)
        assert r.json()["album"]["step"] == "match_photos"

    def test_valid_selection_keeps_step(self, H):
        r = requests.put(SEL, headers=H, json={"deselected": [UNLABELLED], "order": {}})
        assert r.status_code == 200 and r.json()["unlabelled_selected"] == 0 and r.json()["selected"] > 0
        r = requests.patch(ALB, headers=H, json={"step": "layout"})
        assert r.status_code == 200, r.text
        r = requests.get(REQ, headers=H)
        assert r.json()["album"]["step"] == "layout"


class TestNoOpAndAudit:
    def test_noop_put_no_version_bump(self, H):
        body = {"deselected": [UNLABELLED], "order": {}}
        requests.put(SEL, headers=H, json=body)
        v0 = _album()["version"]
        n0 = db.access_logs.count_documents({"action": "album.selection_updated", "resource_id": AID})
        r = requests.put(SEL, headers=H, json=body)
        assert r.status_code == 200
        assert r.json()["album"]["version"] == v0
        assert _album()["version"] == v0
        assert db.access_logs.count_documents({"action": "album.selection_updated", "resource_id": AID}) == n0

    def test_change_bumps_version_and_logs(self, H):
        v0 = _album()["version"]
        n0 = db.access_logs.count_documents({"action": "album.selection_updated", "resource_id": AID})
        r = requests.put(SEL, headers=H, json={"deselected": [], "order": {}})
        assert r.status_code == 200
        assert _album()["version"] == v0 + 1
        time.sleep(0.5)
        assert db.access_logs.count_documents({"action": "album.selection_updated", "resource_id": AID}) == n0 + 1
        log = db.access_logs.find_one({"action": "album.selection_updated", "resource_id": AID}, sort=[("_id", -1)])
        assert log["user_name"] == "Dr. Abhijit Patil" and log["extra"]["deselected"] == 0


class TestExcludedRequirementTickable:
    def test_excluded_requirement_photo_can_be_ticked(self, H):
        reqs = requests.get(REQ, headers=H).json()["requirements"]
        target = next((x for x in reqs if x["photo"]), None)
        if not target:
            pytest.skip("no matched requirement on this case")
        pid = target["photo"]["id"]
        db.photo_albums.update_one({"_id": ObjectId(AID)}, {"$set": {"excluded": [target["key"]]}})
        r = requests.put(SEL, headers=H, json={"deselected": [pid], "order": {}})
        assert next(p for p in _flat(r.json()) if p["id"] == pid)["selected"] is False
        r = requests.put(SEL, headers=H, json={"deselected": [], "order": {}})
        assert r.status_code == 200
        assert next(p for p in _flat(r.json()) if p["id"] == pid)["selected"] is True
        assert next(p for p in _flat(_sel(H)) if p["id"] == pid)["selected"] is True
