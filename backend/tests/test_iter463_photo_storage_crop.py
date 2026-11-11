# Iter 463 — case photo object-storage durability, upload error messages, crop edit_state
import io
import os
import glob
import pytest
import requests
from PIL import Image
from bson import ObjectId
from pymongo import MongoClient
from dotenv import load_dotenv

load_dotenv('/app/frontend/.env')
load_dotenv('/app/backend/.env')
BASE_URL = (os.environ.get('EXPO_BACKEND_URL') or os.environ.get('EXPO_PUBLIC_BACKEND_URL')).rstrip('/')
PID = '6ae96f60ca794ea79e16a220'
DB = MongoClient(os.environ['MONGO_URL'])[os.environ['DB_NAME']]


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
        requests.post(f"{BASE_URL}/api/procedures/{PID}/photos/{i}/remove", headers=hdr, json={"reason": "TEST_cleanup iter463"})


def _upload(hdr, data, name='TEST_p.jpg', phase=1, tab='lat', label='TEST_iter463'):
    return requests.post(f"{BASE_URL}/api/procedures/{PID}/photos", headers=hdr,
                         files={"file": (name, data, "image/jpeg")},
                         data={"phase": str(phase), "tab": tab, "label_text": label}, timeout=60)


# Upload persists obj_path and survives local-disk loss
class TestObjectStorage:
    def test_upload_sets_obj_path_and_restores(self, hdr, token, created):
        r = _upload(hdr, _jpeg(color=(10, 120, 200)))
        assert r.status_code == 200, r.text
        pid = r.json()['photo']['id']
        created.append(pid)
        doc = DB.case_photos.find_one({"_id": ObjectId(pid)})
        assert doc['obj_path'] and doc['obj_path'].startswith('implanr/case_photos/') and doc['obj_path'].endswith('.jpg')
        local = f"/app/backend/{doc['path_rel']}"
        assert os.path.exists(local)
        # wipe local original + derived caches
        os.remove(local)
        for f in glob.glob(f"/app/backend/uploads/case_photos/derived/{pid}_*"):
            os.remove(f)
        g = requests.get(f"{BASE_URL}/api/case-photos/{pid}/file", params={"variant": "thumb", "token": token}, timeout=60)
        assert g.status_code == 200, g.text
        assert g.headers['content-type'].startswith('image/jpeg')
        im = Image.open(io.BytesIO(g.content))
        assert max(im.size) <= 480
        assert os.path.exists(local), "original should be restored to local cache"
        g2 = requests.get(f"{BASE_URL}/api/case-photos/{pid}/file", params={"variant": "display", "token": token}, timeout=60)
        assert g2.status_code == 200 and Image.open(io.BytesIO(g2.content)).size == (800, 600)

    def test_restore_phase2(self, hdr, token, created):
        r = _upload(hdr, _jpeg(640, 480, (30, 200, 30)), phase=2, tab='lat')
        assert r.status_code == 200, r.text
        pid = r.json()['photo']['id']
        created.append(pid)
        doc = DB.case_photos.find_one({"_id": ObjectId(pid)})
        os.remove(f"/app/backend/{doc['path_rel']}")
        g = requests.get(f"{BASE_URL}/api/case-photos/{pid}/file", params={"variant": "display", "token": token}, timeout=60)
        assert g.status_code == 200 and g.headers['content-type'].startswith('image/jpeg')


# Upload validation messages
class TestUploadErrors:
    def test_empty_file(self, hdr):
        r = _upload(hdr, b'')
        assert r.status_code == 400
        assert r.json()['detail'] == 'The photo arrived empty — please pick it again'

    def test_corrupt_file(self, hdr):
        r = _upload(hdr, b'this is not an image at all' * 10)
        assert r.status_code == 400
        assert r.json()['detail'] == 'The file is not a readable image'

    def test_truncated_jpeg(self, hdr):
        r = _upload(hdr, _jpeg()[:40])
        assert r.status_code == 400
        assert r.json()['detail'] == 'The file is not a readable image'


# Crop persists and display variant is cropped
class TestCrop:
    def test_crop_persist_and_render(self, hdr, token, created):
        r = _upload(hdr, _jpeg(1000, 800, (90, 90, 160)))
        assert r.status_code == 200, r.text
        pid = r.json()['photo']['id']
        created.append(pid)
        crop = {"x": 0.1, "y": 0.2, "w": 0.5, "h": 0.4}
        p = requests.patch(f"{BASE_URL}/api/procedures/{PID}/photos/{pid}", headers=hdr, json={"edit_state": {"crop": crop}})
        assert p.status_code == 200, p.text
        assert p.json()['photo']['edit_state']['crop'] == crop
        sec = requests.get(f"{BASE_URL}/api/procedures/{PID}/photo-section", headers=hdr, params={"phase": 1}).json()
        ph = [e['photo'] for t in sec['tabs'] for e in t['entries'] if e.get('type') == 'photo' and e['photo']['id'] == pid]
        assert ph and ph[0]['edit_state']['crop'] == crop
        g = requests.get(f"{BASE_URL}/api/case-photos/{pid}/file", params={"variant": "display", "token": token}, timeout=60)
        assert g.status_code == 200
        w, h = Image.open(io.BytesIO(g.content)).size
        assert (w, h) != (1000, 800) and abs(w - 500) <= 2 and abs(h - 320) <= 2, (w, h)
        # crop + rotate composition
        p2 = requests.patch(f"{BASE_URL}/api/procedures/{PID}/photos/{pid}", headers=hdr, json={"edit_state": {"crop": crop, "rotation": 90}})
        assert p2.status_code == 200
        g2 = requests.get(f"{BASE_URL}/api/case-photos/{pid}/file", params={"variant": "display", "token": token}, timeout=60)
        w2, h2 = Image.open(io.BytesIO(g2.content)).size
        assert abs(w2 - 320) <= 2 and abs(h2 - 500) <= 2, (w2, h2)
        # undo crop
        p3 = requests.patch(f"{BASE_URL}/api/procedures/{PID}/photos/{pid}", headers=hdr, json={"edit_state": {}})
        assert p3.status_code == 200 and p3.json()['photo']['edit_state'] == {}
        g3 = requests.get(f"{BASE_URL}/api/case-photos/{pid}/file", params={"variant": "display", "token": token}, timeout=60)
        assert Image.open(io.BytesIO(g3.content)).size == (1000, 800)

    def test_remove_then_file_404_in_section(self, hdr, created):
        r = _upload(hdr, _jpeg(300, 300, (1, 2, 3)))
        pid = r.json()['photo']['id']
        rm = requests.post(f"{BASE_URL}/api/procedures/{PID}/photos/{pid}/remove", headers=hdr, json={"reason": "TEST_cleanup iter463"})
        assert rm.status_code == 200 and rm.json()['ok'] is True
        sec = requests.get(f"{BASE_URL}/api/procedures/{PID}/photo-section", headers=hdr, params={"phase": 1}).json()
        assert not any(e.get('photo', {}).get('id') == pid for t in sec['tabs'] for e in t['entries'])
