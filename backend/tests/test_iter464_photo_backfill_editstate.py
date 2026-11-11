# Iter 464 — backfill restore, clean_edit_state validation, 503 on storage failure
import io
import os
import sys
import glob
import shutil
import asyncio
import pytest
import requests
from pathlib import Path
from PIL import Image
from bson import ObjectId
from pymongo import MongoClient
from dotenv import load_dotenv

load_dotenv('/app/frontend/.env')
load_dotenv('/app/backend/.env')
BASE_URL = (os.environ.get('EXPO_BACKEND_URL') or os.environ.get('EXPO_PUBLIC_BACKEND_URL')).rstrip('/')
PID = '6ae96f60ca794ea79e16a220'
DEMO_PHOTO = '6ae96f61ca794ea79e16a22a'  # created before obj_path existed -> backfilled
DB = MongoClient(os.environ['MONGO_URL'])[os.environ['DB_NAME']]
DERIVED = '/app/backend/uploads/case_photos/derived'
sys.path.insert(0, '/app/backend')


def _jpeg(w=800, h=600, color=(200, 80, 60)):
    b = io.BytesIO()
    Image.new('RGB', (w, h), color).save(b, 'JPEG')
    return b.getvalue()


@pytest.fixture(scope='module')
def token():
    r = requests.post(f"{BASE_URL}/api/auth/login", json={"identifier": "Abhijit.patil@dental.edu", "password": "Admin@123"})
    if r.status_code != 200:
        pytest.skip(f"login failed {r.status_code}")
    d = r.json()
    return d.get('access_token') or d.get('token')


@pytest.fixture(scope='module')
def hdr(token):
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture(scope='module')
def created(hdr):
    ids = []
    yield ids
    for i in ids:
        requests.post(f"{BASE_URL}/api/procedures/{PID}/photos/{i}/remove", headers=hdr, json={"reason": "TEST_cleanup iter464"})


def _upload(hdr, data, label='TEST_iter464'):
    return requests.post(f"{BASE_URL}/api/procedures/{PID}/photos", headers=hdr,
                         files={"file": ("TEST_p.jpg", data, "image/jpeg")},
                         data={"phase": "1", "tab": "lat", "label_text": label}, timeout=60)


def _get(token, pid, variant='display'):
    return requests.get(f"{BASE_URL}/api/case-photos/{pid}/file", params={"variant": variant, "token": token}, timeout=60)


def _wipe(doc):
    local = f"/app/backend/{doc['path_rel']}"
    if os.path.exists(local):
        os.remove(local)
    for f in glob.glob(f"{DERIVED}/{doc['_id']}_*"):
        os.remove(f)
    return local


# Issue 1 — backfilled demo photo restores from object storage
class TestBackfill:
    def test_backfilled_demo_photo_restores(self, token):
        doc = DB.case_photos.find_one({"_id": ObjectId(DEMO_PHOTO)})
        assert doc and doc.get('obj_path'), "demo photo should have been backfilled"
        local = f"/app/backend/{doc['path_rel']}"
        bak = '/tmp/iter464_demo_backup.jpg'
        shutil.copy(local, bak)
        try:
            _wipe(doc)
            g = _get(token, DEMO_PHOTO, 'thumb')
            assert g.status_code == 200, g.text
            assert max(Image.open(io.BytesIO(g.content)).size) <= 480
            assert os.path.exists(local)
            assert open(local, 'rb').read() == open(bak, 'rb').read(), "restored bytes differ from original"
            g2 = _get(token, DEMO_PHOTO, 'display')
            assert g2.status_code == 200 and Image.open(io.BytesIO(g2.content)).size == (895, 609)
        finally:
            if not os.path.exists(local):
                shutil.copy(bak, local)

    def test_backfill_method_sets_obj_path_and_restore(self, hdr, token, created):
        r = _upload(hdr, _jpeg(700, 500, (5, 99, 50)))
        assert r.status_code == 200, r.text
        pid = r.json()['photo']['id']
        created.append(pid)
        DB.case_photos.update_one({"_id": ObjectId(pid)}, {"$set": {"obj_path": None}})
        from motor.motor_asyncio import AsyncIOMotorClient
        from case_photos_service import PhotoService as CasePhotoService

        async def run():
            c = AsyncIOMotorClient(os.environ['MONGO_URL'])
            svc = CasePhotoService(c[os.environ['DB_NAME']], Path('/app/backend/uploads'), lambda *a, **k: None)
            return await svc.backfill_object_storage()
        n = asyncio.run(run())
        assert n >= 1
        doc = DB.case_photos.find_one({"_id": ObjectId(pid)})
        assert doc['obj_path'] == f"implanr/case_photos/{Path(doc['path_rel']).name}"
        _wipe(doc)
        g = _get(token, pid, 'display')
        assert g.status_code == 200 and Image.open(io.BytesIO(g.content)).size == (700, 500)


# Issue 3 — clean_edit_state validation via PATCH
class TestEditState:
    @pytest.fixture(scope='class')
    def photo(self, hdr, created):
        r = _upload(hdr, _jpeg(1000, 800, (40, 40, 200)))
        assert r.status_code == 200, r.text
        pid = r.json()['photo']['id']
        created.append(pid)
        return pid

    def _patch(self, hdr, pid, es):
        return requests.patch(f"{BASE_URL}/api/procedures/{PID}/photos/{pid}", headers=hdr, json={"edit_state": es})

    @pytest.mark.parametrize("es,expected", [
        ({"rotation": "abc"}, {}),
        ({"rotation": 45}, {}),
        ({"rotation": -90}, {"rotation": 270}),
        ({"rotation": 450}, {"rotation": 90}),
        ({"rotation": None, "mirror": "yes"}, {}),
        ({"mirror": True}, {"mirror": True}),
        ({"crop": {"x": "a", "y": 0, "w": 1, "h": 1}}, {}),
        ({"crop": {"x": 0.1}}, {}),
        ({"crop": "bad"}, {}),
        ({"crop": {"x": -0.5, "y": 0.2, "w": 0.5, "h": 2}}, {"crop": {"x": 0.0, "y": 0.2, "w": 0.5, "h": 0.8}}),
        ({"crop": {"x": 0.98, "y": 0.1, "w": 0.5, "h": 0.5}}, {}),
        ({"crop": {"x": 0.1, "y": 0.1, "w": 0.04, "h": 0.5}}, {}),
        ({"crop": {"x": 0, "y": 0, "w": 1, "h": 1}}, {}),
    ])
    def test_malformed_values_dropped_no_500(self, hdr, token, photo, es, expected):
        p = self._patch(hdr, photo, es)
        assert p.status_code == 200, p.text
        assert p.json()['photo']['edit_state'] == expected
        g = _get(token, photo, 'display')
        assert g.status_code == 200, g.text
        Image.open(io.BytesIO(g.content)).verify()
        t = _get(token, photo, 'thumb')
        assert t.status_code == 200

    def test_legacy_bad_state_in_db_not_500(self, hdr, token, photo):
        # Bypass validation: write junk directly as an old record might hold
        DB.case_photos.update_one({"_id": ObjectId(photo)}, {"$set": {"edit_state": {"rotation": "x", "crop": {"x": "bad"}}}})
        g = _get(token, photo, 'display')
        print("legacy junk edit_state ->", g.status_code)
        DB.case_photos.update_one({"_id": ObjectId(photo)}, {"$set": {"edit_state": {}}})
        assert g.status_code == 200, f"junk edit_state already in DB gives {g.status_code}"


# Issue 5/6 — storage failure gives 503 and removes local file
class TestStorageFailure:
    def test_save_upload_503_and_cleanup(self, monkeypatch, tmp_path):
        import lab_files
        from case_photos_service import PhotoService as CasePhotoService
        from fastapi import HTTPException

        def boom(*a, **k):
            raise ConnectionError("storage down")
        monkeypatch.setattr(lab_files, 'put_object_file', boom)
        svc = CasePhotoService(None, tmp_path, lambda *a, **k: None)
        with pytest.raises(HTTPException) as ei:
            asyncio.run(svc.save_upload(_jpeg(), 'x.jpg'))
        assert ei.value.status_code == 503
        assert 'Photo storage is temporarily unavailable' in ei.value.detail
        assert list((tmp_path / 'case_photos').glob('*.jpg')) == [], "local file should be removed"
        assert list((tmp_path / 'case_photos').glob('tmp_*')) == []


# Restore when object is missing in storage -> clean 404, no orphan .part
class TestRestoreMissingObject:
    def test_missing_object_404(self, hdr, token, created):
        r = _upload(hdr, _jpeg(300, 200, (1, 1, 1)))
        assert r.status_code == 200, r.text
        pid = r.json()['photo']['id']
        created.append(pid)
        DB.case_photos.update_one({"_id": ObjectId(pid)}, {"$set": {"obj_path": "implanr/case_photos/TEST_does_not_exist.jpg"}})
        doc = DB.case_photos.find_one({"_id": ObjectId(pid)})
        local = _wipe(doc)
        g = _get(token, pid, 'thumb')
        assert g.status_code == 404, (g.status_code, g.text)
        assert not glob.glob(local.replace('.jpg', '.*.part'))
