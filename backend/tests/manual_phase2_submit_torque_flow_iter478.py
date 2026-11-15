# Manual (non-pytest) iter478: simulate the Phase 2 form flow — submit-phase2 then POST phase2_temporary torque; restores the case fully
import os, sys, datetime as dt, requests
from pymongo import MongoClient
from bson import ObjectId

B = [l.split('=', 1)[1].strip() for l in open('/app/frontend/.env') if l.startswith('EXPO_PUBLIC_BACKEND_URL')][0] + '/api'
db = MongoClient(os.environ['MONGO_URL'])[os.environ['DB_NAME']]
P = "69f640160ae04a75cf8d0cd8"
START = dt.datetime.now(dt.timezone.utc)
orig = db.procedures.find_one({"_id": ObjectId(P)})
coll_counts = {c: db[c].count_documents({}) for c in db.list_collection_names()}
t = requests.post(B + '/auth/login', json={"identifier": "Abhijit.patil", "password": "Admin@123"}).json()
s = requests.Session(); s.headers["Authorization"] = "Bearer " + (t.get("access_token") or t.get("token"))
try:
    pcs = ["Cover Screw Placed", "Immediate Loading Done", "Healing Abutment Placed", "Immediate Loading Done"]
    r = s.post(f"{B}/procedures/{P}/submit-phase2", json={"anesthesia_adequate": "Yes", "flap_design": "Crestal", "drilling_type": "Standard",
               "torque_values": [35, 32, 35, 35], "prosthetic_components": pcs, "prosthesis_type": "Splinted screw-retained provisional FPD"})
    print("submit-phase2", r.status_code, r.text[:200])
    if r.status_code != 200:
        sys.exit(1)
    g = s.get(f"{B}/procedures/{P}/screw-torque", params={"context": "phase2_temporary"}).json()
    print("GET after submit fdis:", [c["fdi"] for c in g["implants"]], {k: v["loaded_with"] for k, v in g["loading"].items()})
    ga = s.get(f"{B}/procedures/{P}/screw-torque", params={"context": "phase2_temporary", "all_implants": "true"}).json()
    print("GET all_implants fdis:", [c["fdi"] for c in ga["implants"]])
    body = {"context": "phase2_temporary", "wrench": None, "implants": [
        {"fdi": "32", "retention": "screw_direct", "joints": [{"kind": "prosthetic_screw_direct", "method": "torque_wrench", "applied_ncm": 15}]},
        {"fdi": "42", "retention": "screw_direct", "joints": [{"kind": "prosthetic_screw_direct", "method": "torque_wrench", "applied_ncm": None}]}]}
    p = s.post(f"{B}/procedures/{P}/screw-torque", json=body)
    print("torque POST", p.status_code, p.text[:150] if p.status_code != 200 else "ok")
    w = s.get(f"{B}/procedures/{P}/screw-torque/warnings", params={"context": "phase2_temporary"}).json()
    print("warnings not_recorded:", [x.get("message") for x in w.get("not_recorded", [])])
    print("records:", [(x["fdi"], x["applied_ncm"], x["context"]) for x in db.torque_records.find({"procedure_id": P, "recorded_at": {"$gte": START}})])
    # out-of-range w/o reason -> server 422 (frontend reason sheet should prevent this)
    bad = s.post(f"{B}/procedures/{P}/screw-torque", json={"context": "phase2_temporary", "implants": [{"fdi": "32", "retention": "screw_direct", "joints": [{"kind": "prosthetic_screw_direct", "applied_ncm": 25}]}]})
    print("out-of-range no reason:", bad.status_code, bad.text[:120])
finally:
    db.procedures.replace_one({"_id": ObjectId(P)}, orig)
    db.torque_records.delete_many({"procedure_id": P, "recorded_at": {"$gte": START}})
    after = {c: db[c].count_documents({}) for c in db.list_collection_names()}
    print("collections grown:", {c: after[c] - coll_counts.get(c, 0) for c in after if after[c] != coll_counts.get(c, 0)})
    print("restored status:", db.procedures.find_one({"_id": ObjectId(P)})["status"])
