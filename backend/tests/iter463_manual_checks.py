import os, io, requests, glob
from bson import ObjectId
from PIL import Image
from tests.test_iter463_photo_storage_crop import BASE_URL, PID, DB, _jpeg
tok = requests.post(f"{BASE_URL}/api/auth/login", json={"identifier": "Abhijit.patil@dental.edu", "password": "Admin@123"}).json()
tok = tok.get('access_token') or tok.get('token')
H = {"Authorization": f"Bearer {tok}"}
# restore demo photo
r = requests.patch(f"{BASE_URL}/api/procedures/{PID}/photos/6ae96f61ca794ea79e16a22a", headers=H, json={"edit_state": {"rotation": 0, "mirror": False}})
print("restore", r.status_code, r.json()['photo']['edit_state'])
print("db", DB.case_photos.find_one({"_id": ObjectId("6ae96f61ca794ea79e16a22a")})['edit_state'])
# invalid edit_state robustness
up = requests.post(f"{BASE_URL}/api/procedures/{PID}/photos", headers=H, files={"file": ("TEST_bad.jpg", _jpeg(400, 300), "image/jpeg")},
                   data={"phase": "1", "tab": "lat", "label_text": "TEST_iter463_bad"}).json()['photo']['id']
for es in [{"crop": {"x": "a", "y": 0, "w": 0.5, "h": 0.5}}, {"rotation": "abc"}, {"crop": {"x": -0.5, "y": 0, "w": 3, "h": 0.5}}, {"crop": {"x": 0.1, "y": 0.1, "w": 0.03, "h": 0.03}}]:
    p = requests.patch(f"{BASE_URL}/api/procedures/{PID}/photos/{up}", headers=H, json={"edit_state": es})
    g = requests.get(f"{BASE_URL}/api/case-photos/{up}/file", params={"variant": "display", "token": tok})
    sz = Image.open(io.BytesIO(g.content)).size if g.status_code == 200 else None
    print(es, "PATCH", p.status_code, "GET", g.status_code, sz)
requests.patch(f"{BASE_URL}/api/procedures/{PID}/photos/{up}", headers=H, json={"edit_state": {}})
# Legacy simulation: unset obj_path & delete local file so viewer should show load error
doc = DB.case_photos.find_one({"_id": ObjectId(up)})
DB.case_photos.update_one({"_id": doc["_id"]}, {"$set": {"obj_path": None}})
os.remove(f"/app/backend/{doc['path_rel']}")
for f in glob.glob(f"/app/backend/uploads/case_photos/derived/{up}_*"):
    os.remove(f)
g = requests.get(f"{BASE_URL}/api/case-photos/{up}/file", params={"variant": "thumb", "token": tok})
print("legacy missing GET", g.status_code, g.text[:80])
print("LEGACY_TEST_ID", up)
