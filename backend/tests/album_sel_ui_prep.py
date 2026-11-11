"""UI prep helper iter466: `python album_sel_ui_prep.py setup|cleanup` — add 4 TEST_ Phase-1 lat photos to case 69cfb036 and
put album 6ae221d6 on the match_photos step; cleanup soft-removes them, restores selection (all ticked) and the original step/layout."""
import io, json, os, sys, requests
from bson import ObjectId
from dotenv import load_dotenv
from PIL import Image
from pymongo import MongoClient

load_dotenv("/app/backend/.env")
db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
B = [l.split("=", 1)[1].strip() for l in open("/app/frontend/.env") if l.startswith("EXPO_PUBLIC_BACKEND_URL=")][0] + "/api"
H = {"Authorization": "Bearer " + requests.post(f"{B}/auth/login", json={"identifier": "Abhijit.patil", "password": "Admin@123"}).json()["access_token"]}
PID, AID = "69cfb036a19e1d1819e0f6fd", "6ae221d67c38714a67eb6eeb"
STATE = "/tmp/album_sel_ui_state.json"
if sys.argv[1] == "setup":
    a = db.photo_albums.find_one({"_id": ObjectId(AID)})
    ids = []
    for i, col in enumerate([(200, 30, 30), (30, 200, 30), (30, 30, 200), (200, 200, 30)]):
        b = io.BytesIO(); Image.new("RGB", (640, 480), col).save(b, "JPEG")
        r = requests.post(f"{B}/procedures/{PID}/photos", headers=H, files={"file": (f"TEST_ui{i}.jpg", b.getvalue(), "image/jpeg")},
                          data={"phase": "1", "tab": "lat", "label_text": f"TEST_ui lat {i}", "view": "LAT_SITE_BUCCAL"})
        ids.append(r.json()["photo"]["id"])
    json.dump({"ids": ids, "step": a.get("step"), "layout": a.get("layout"), "had_sel": "selection" in a}, open(STATE, "w"))
    requests.put(f"{B}/procedures/{PID}/albums/{AID}/selection", headers=H, json={"deselected": [], "order": {}})
    print(requests.patch(f"{B}/procedures/{PID}/albums/{AID}", headers=H, json={"step": "match_photos"}).json()["album"]["step"], ids)
else:
    st = json.load(open(STATE))
    print(requests.put(f"{B}/procedures/{PID}/albums/{AID}/selection", headers=H, json={"deselected": [], "order": {}}).status_code)
    for pid in st["ids"]:
        print(requests.post(f"{B}/procedures/{PID}/photos/{pid}/remove", headers=H, json={"reason": "TEST_ cleanup (iteration 466 UI)"}).status_code)
    db.photo_albums.update_one({"_id": ObjectId(AID)}, {"$set": {"step": st["step"], "layout": st["layout"]}})
    if not st["had_sel"]:
        db.photo_albums.update_one({"_id": ObjectId(AID)}, {"$unset": {"selection": ""}})
    print("restored", db.photo_albums.find_one({"_id": ObjectId(AID)}, {"step": 1, "layout": 1, "selection": 1}))
