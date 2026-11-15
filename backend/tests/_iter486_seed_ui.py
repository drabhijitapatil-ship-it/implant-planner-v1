# Seed case 69cf9bdf for iter486 UI check (snapshot first: python tests/_iter483_snapshot.py snap 69cf9bdfdafb502718057bcd; restore with ... restore 69cf9bdfdafb502718057bcd)
# usage: python tests/_iter486_seed_ui.py [partial|all|none] [status]
import os, sys, requests
from pymongo import MongoClient
from bson import ObjectId
from dotenv import load_dotenv
load_dotenv('/app/backend/.env')
P = "69cf9bdfdafb502718057bcd"
BASE = [l.split('=', 1)[1].strip().strip('"') for l in open('/app/frontend/.env') if l.startswith('EXPO_BACKEND_URL=') or l.startswith('EXPO_PUBLIC_BACKEND_URL=')][0].rstrip('/') + '/api'
db = MongoClient(os.environ['MONGO_URL'])[os.environ['DB_NAME']]
mode = sys.argv[1] if len(sys.argv) > 1 else 'partial'
status = sys.argv[2] if len(sys.argv) > 2 else None
j = requests.post(BASE + '/auth/login', json={"identifier": "Abhijit.patil", "password": "Admin@123"}).json()
s = requests.Session(); s.headers["Authorization"] = "Bearer " + (j.get("access_token") or j.get("token"))
n = len(s.get(f"{BASE}/procedures/{P}/screw-torque", params={"context": "phase3_second_stage"}).json()["implants"])
pcs = {'partial': ['Immediate Loading Done'] + ['Cover Screw Placed'] * (n - 1), 'all': ['Immediate Loading Done'] * n, 'none': None}[mode]
upd = {"phase2_data.prosthetic_components": pcs, "phase2_data.prosthetic_component": 'Immediate Loading Done' if pcs else None}
if status:
    upd["status"] = status
db.procedures.update_one({"_id": ObjectId(P)}, {"$set": upd})


def save(ctx, val, date):
    d = s.get(f"{BASE}/procedures/{P}/screw-torque", params={"context": ctx}).json()
    imps = [{"fdi": c["fdi"], "retention": c["retention"], "mua_angled": False,
             "joints": [{"kind": jj["kind"], "method": "torque_wrench", "applied_ncm": val, "reason_code": "temporary_reduced", "retorqued_10min": True} for jj in c["joints"]]} for c in d["implants"]]
    r = s.post(f"{BASE}/procedures/{P}/screw-torque", json={"context": ctx, "visit_date": date, "implants": imps})
    print(ctx, r.status_code, [c["fdi"] for c in d["implants"]], r.text[:150] if r.status_code != 200 else '')


save("phase3_second_stage", 18, "2026-01-12")
if pcs:
    save("phase2_temporary", 15, "2026-01-05")
if status in ("completed", "pending_stage2_prosthetic", "pending_final_delivery"):
    save("phase4_final", 35, "2026-01-20")
print(s.get(f"{BASE}/procedures/{P}/delayed-temporaries").json()["implants"])
