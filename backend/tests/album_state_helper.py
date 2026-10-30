"""Helper for UI tests: `python album_state_helper.py mark|undo` — mark all missing requirements of the first album not-available, or undo all NA marks + reset step."""
import sys
import requests

B = [l.split("=", 1)[1].strip() for l in open("/app/frontend/.env") if l.startswith("EXPO_PUBLIC_BACKEND_URL=")][0] + "/api"
PID = "69cfb036a19e1d1819e0f6fd"
H = {"Authorization": "Bearer " + requests.post(f"{B}/auth/login", json={"identifier": "Abhijit.patil", "password": "Admin@123"}).json()["access_token"]}
albums = requests.get(f"{B}/procedures/{PID}/albums", headers=H).json()["albums"]
for a in albums:
    base = f"{B}/procedures/{PID}/albums/{a['id']}"
    req = requests.get(f"{base}/requirements", headers=H).json()
    if sys.argv[1] == "mark" and a is albums[0]:
        for x in req["requirements"]:
            if x["status"] == "missing":
                requests.post(f"{base}/requirements/{x['key']}/not-available", headers=H, json={"reason": "Not taken at the time"})
    elif sys.argv[1] == "undo":
        for k in list((req["album"]["not_available"] or {}).keys()) + list(req["album"]["excluded"] or []):
            requests.post(f"{base}/requirements/{k}/undo", headers=H)
        for x in req["requirements"]:
            if x["status"] == "chosen":
                requests.post(f"{base}/requirements/{x['key']}/undo", headers=H)
        requests.patch(base, headers=H, json={"step": "match_photos", "cover": {"title": None, "summary": None}})
    r = requests.get(f"{base}/requirements", headers=H).json()
    print(a["id"], r["album"]["step"], r["ready"], "/", r["required_total"], "complete", r["complete"], "NA", len(r["album"]["not_available"]))
