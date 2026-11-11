"""iter469 prep: `python album_flow_prep_iter469.py setup|cleanup` — add a TEST_ Phase-1 'eo' photo to case 6ae96f60 so Phase 1 has
3 sequence rows and Phase 2 must continue on the same page; cleanup removes it and restores layout=sequence format=a4_landscape."""
import io, json, sys, requests
from PIL import Image

B = [l.split("=", 1)[1].strip() for l in open("/app/frontend/.env") if l.startswith("EXPO_PUBLIC_BACKEND_URL=")][0] + "/api"
H = {"Authorization": "Bearer " + requests.post(f"{B}/auth/login", json={"identifier": "Abhijit.patil", "password": "Admin@123"}).json()["access_token"]}
PID, AID = "6ae96f60ca794ea79e16a220", "6af34c59cad4988398a21930"
STATE = "/tmp/album_flow_iter469.json"
if sys.argv[1] == "setup":
    b = io.BytesIO(); Image.new("RGB", (640, 480), (180, 120, 60)).save(b, "JPEG")
    r = requests.post(f"{B}/procedures/{PID}/photos", headers=H, files={"file": ("TEST_flow_eo.jpg", b.getvalue(), "image/jpeg")},
                      data={"phase": "1", "tab": "eo", "label_text": "TEST_flow eo"})
    print(r.status_code, r.text[:200])
    pid = r.json()["photo"]["id"]
    json.dump({"ids": [pid]}, open(STATE, "w"))
    print(requests.patch(f"{B}/procedures/{PID}/albums/{AID}", headers=H, json={"layout": "sequence", "format": "a4_landscape"}).status_code)
else:
    st = json.load(open(STATE))
    for pid in st["ids"]:
        print(requests.post(f"{B}/procedures/{PID}/photos/{pid}/remove", headers=H, json={"reason": "TEST_ cleanup (iteration 469)"}).status_code)
    print(requests.patch(f"{B}/procedures/{PID}/albums/{AID}", headers=H, json={"layout": "sequence", "format": "a4_landscape"}).status_code)
