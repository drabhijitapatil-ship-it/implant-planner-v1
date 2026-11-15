# iter486: probe/seed screw torque for a case. usage: python _iter486_seed.py <pid> probe|seed2|seed234|role
import sys, requests
import importlib.util
from dotenv import load_dotenv
load_dotenv('/app/backend/.env')
spec = importlib.util.spec_from_file_location("t", "/app/backend/tests/test_torque_comparison_iter485.py")
t = importlib.util.module_from_spec(spec); spec.loader.exec_module(t)
PID, MODE = sys.argv[1], sys.argv[2]
t.P = PID


def login(ident, pw):
    r = requests.post(t.BASE + '/auth/login', json={"identifier": ident, "password": pw})
    j = r.json(); s = requests.Session(); s.headers["Authorization"] = "Bearer " + (j.get("access_token") or j.get("token"))
    return s


ic = login("Abhijit.patil", "Admin@123")


def probe(s, who):
    for ctx in ("phase2_temporary", "phase3_second_stage", "phase4_final"):
        r = s.get(f"{t.BASE}/procedures/{PID}/screw-torque", params={"context": ctx})
        d = r.json() if r.status_code == 200 else r.text[:150]
        if isinstance(d, dict):
            print(who, ctx, 'can_edit', d.get('can_edit'), 'implants', [(c['fdi'], [j['kind'] for j in c['joints']]) for c in d.get('implants', [])], 'keys', list(d.keys())[:12])
        else:
            print(who, ctx, r.status_code, d)
    r = s.get(f"{t.BASE}/procedures/{PID}/delayed-temporaries")
    d = r.json() if r.status_code == 200 else r.text[:150]
    print(who, 'DT', r.status_code, {k: d[k] for k in ('can_edit', 'open', 'implants', 'items', 'options') if k in d} if isinstance(d, dict) else d)


if MODE == 'probe':
    probe(ic, 'IC')
elif MODE == 'role':
    probe(login(sys.argv[3], sys.argv[4]), sys.argv[3])
elif MODE == 'seed2':
    t.save(ic, "phase2_temporary", lambda f, k: 25 if k == "multi_unit_abutment" else 18, "2026-01-12")
    print('seeded p2', t.cmp_(ic, PID)['rows'])
elif MODE == 'seed3':
    t.save(ic, "phase3_second_stage", lambda f, k: 22, "2026-01-12")
    print('seeded p3', [(r['fdi'], r['kind'], r.get('phase3', {}).get('applied_ncm')) for r in t.cmp_(ic, PID)['rows']])
elif MODE == 'seed234':
    for ctx, v, d in (("phase2_temporary", 15, "2026-01-05"), ("phase3_second_stage", 20, "2026-01-12"), ("phase4_final", 35, "2026-01-20")):
        try:
            t.save(ic, ctx, lambda f, k, v=v: v, d); print('saved', ctx)
        except AssertionError as e:
            print('FAILED', ctx, str(e)[:200])
    print([(r['fdi'], r['kind'], {c: r[c]['applied_ncm'] for c in ('phase2', 'phase3', 'phase4') if r.get(c)}) for r in t.cmp_(ic, PID)['rows']])
