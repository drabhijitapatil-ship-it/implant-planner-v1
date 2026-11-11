import requests
B = [l.split("=", 1)[1].strip() for l in open("/app/frontend/.env") if l.startswith("EXPO_PUBLIC_BACKEND_URL=")][0] + "/api"
def tok(i, p):
    return {"Authorization": "Bearer " + requests.post(f"{B}/auth/login", json={"identifier": i, "password": p}).json()["access_token"]}
H = tok("Abhijit.patil", "Admin@123")
N = tok("Nurse.1", "Nurse@123")
PID, AID = "69cfb036a19e1d1819e0f6fd", "6ae221d67c38714a67eb6eeb"
S = f"{B}/procedures/{PID}/albums/{AID}/selection"
r = requests.put(S, headers=N, json={"deselected": [], "order": {}}); print("nurse PUT", r.status_code, r.text[:100])
r = requests.get(S, headers=N); print("nurse GET", r.status_code)
r = requests.put(S, headers=H, json={"deselected": ["bogus", "000000000000000000000000"], "order": {"9|zzz": ["x"]}}); print("bogus ids PUT", r.status_code)
r = requests.put(S, headers=H, json={"deselected": [], "order": {}}); d = r.json(); print("tick all", d["selected"], d["total"], d["unlabelled_selected"])
rq = requests.get(f"{B}/procedures/{PID}/albums/{AID}/requirements", headers=H).json()
print("step after ticking unlabelled photo while on layout step:", rq["album"]["step"])
r = requests.put(S, headers=H, json={"deselected": "notalist"}); print("invalid body", r.status_code)
