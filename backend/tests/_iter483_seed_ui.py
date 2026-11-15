# iter483 UI seed: Phase 2 torque records (both joints) on case 6a8337dd for the immediate implants. Restore with _iter483_snapshot.py restore
import os, requests
B = os.environ['EXPO_PUBLIC_BACKEND_URL'].rstrip('/') + '/api'
P = "6a8337dd64ad3269dc584a69"
t = requests.post(B + '/auth/login', json={"identifier": "Abhijit.patil", "password": "Admin@123"}).json()
h = {"Authorization": "Bearer " + (t.get('access_token') or t.get('token'))}
d = requests.get(f"{B}/procedures/{P}/screw-torque", params={"context": "phase2_temporary"}, headers=h).json()
imps = [{"fdi": c["fdi"], "retention": c["retention"], "mua_angled": False,
         "joints": [{"kind": j["kind"], "method": "torque_wrench", "applied_ncm": 25 if j["kind"] == "multi_unit_abutment" else 15,
                     "reason_code": "temporary_reduced"} for j in c["joints"]]} for c in d["implants"]]
r = requests.post(f"{B}/procedures/{P}/screw-torque", json={"context": "phase2_temporary", "visit_date": "2026-01-10", "implants": imps}, headers=h)
print(r.status_code, r.text[:300] if r.status_code != 200 else 'saved')
