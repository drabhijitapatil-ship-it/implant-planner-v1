"""UI prep helper iter465: `python album_ui_prep.py <pid> create|state|delete <aid>` — create a TEST_ album, complete requirements, move to album step."""
import os, sys, requests
from bson import ObjectId
from dotenv import load_dotenv
from pymongo import MongoClient

B = [l.split("=", 1)[1].strip() for l in open("/app/frontend/.env") if l.startswith("EXPO_PUBLIC_BACKEND_URL=")][0] + "/api"
H = {"Authorization": "Bearer " + requests.post(f"{B}/auth/login", json={"identifier": "Gaurav.pandey", "password": "Student@123"}).json()["access_token"]}
pid, cmd = sys.argv[1], sys.argv[2]
if cmd == "create":
    m = requests.get(f"{B}/procedures/{pid}/albums", headers=H).json()
    print("unlocked", m.get("unlocked"), "albums", len(m.get("albums", [])), "can_edit", m.get("can_edit"))
    if not m.get("unlocked") or m.get("albums"):
        sys.exit("not suitable")
    aid = requests.post(f"{B}/procedures/{pid}/albums", headers=H, json={"name": "TEST_UI_465"}).json()["album"]["id"]
    base = f"{B}/procedures/{pid}/albums/{aid}"
    req = requests.get(f"{base}/requirements", headers=H).json()
    for x in req["requirements"]:
        if x["required"] and x["status"] == "missing":
            requests.post(f"{base}/requirements/{x['key']}/not-available", headers=H, json={"reason": req["reasons"][0]})
    print(requests.patch(base, headers=H, json={"step": "album"}).json()["album"]["step"], "AID", aid)
elif cmd == "state":
    a = requests.get(f"{B}/procedures/{pid}/albums", headers=H).json()["albums"][0]
    print(a["id"], a["status"], a["approval"])
elif cmd == "delete":
    load_dotenv("/app/backend/.env")
    db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
    print(db.photo_albums.delete_one({"_id": ObjectId(sys.argv[3]), "name": "TEST_UI_465"}).deleted_count)
    print(db.notifications.delete_many({"procedure_id": pid, "message": {"$regex": "TEST_UI_465"}}).deleted_count)
