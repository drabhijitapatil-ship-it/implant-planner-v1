# Seed torque Phase 2/3/4 on case 6a8337dd for iter485 UI check (restore with: python tests/_iter483_snapshot.py restore)
import os, json, requests
import importlib.util
spec = importlib.util.spec_from_file_location("t", "/app/backend/tests/test_torque_comparison_iter485.py")
t = importlib.util.module_from_spec(spec); spec.loader.exec_module(t)
r = requests.post(t.BASE + '/auth/login', json={"identifier": "Abhijit.patil", "password": "Admin@123"})
j = r.json(); s = requests.Session(); s.headers["Authorization"] = "Bearer " + (j.get("access_token") or j.get("token"))
t.save(s, "phase2_temporary", lambda f, k: 25 if k == "multi_unit_abutment" else 15, "2026-01-05")
t.save(s, "phase3_second_stage", lambda f, k: 25 if k == "multi_unit_abutment" else 12, "2026-01-12")
t.save(s, "phase4_final", lambda f, k: 30 if k == "multi_unit_abutment" else 60, "2026-01-20")
d = t.cmp_(s)
for row in d["rows"]:
    print(row["fdi"], row["kind"], {c: (row[c]["applied_ncm"], row[c]["delta"], row[c]["deviation"]) for c in ("phase2", "phase3", "phase4") if row.get(c)})
print(d["prosthesis"])
