# Helper: list procedures by status (read-only) for photo-section visibility testing
import os, requests, collections
BASE = os.environ['EXPO_PUBLIC_BACKEND_URL'].rstrip('/')
s = requests.Session()
r = s.post(f"{BASE}/api/auth/login", json={"identifier": "Abhijit.patil@dental.edu", "password": "Admin@123"})
tok = r.json().get('access_token') or r.json().get('token')
s.headers['Authorization'] = f'Bearer {tok}'
r = s.get(f"{BASE}/api/procedures", params={"limit": 500})
data = r.json()
items = data if isinstance(data, list) else data.get('items') or data.get('procedures') or []
by = collections.defaultdict(list)
for p in items:
    by[p.get('status')].append((p.get('id') or p.get('_id'), p.get('patient_name') or (p.get('patient') or {}).get('name')))
for k, v in by.items():
    print(k, len(v), v[:3])
pid = '6ae96f60ca794ea79e16a220'
for ph in range(1, 6):
    d = s.get(f"{BASE}/api/procedures/{pid}/photo-section", params={"phase": ph})
    if d.status_code != 200:
        d = s.get(f"{BASE}/api/procedures/{pid}/photo-section/{ph}")
    print('phase', ph, d.status_code, str(d.text)[:150] if d.status_code != 200 else {k: d.json().get(k) for k in ('section_title', 'missing_count', 'phase_reached', 'can_edit')})
# Verify demo photo edit_state restored
d = s.get(f"{BASE}/api/procedures/{pid}/photo-section", params={"phase": 1}).json()
for t in d['tabs']:
    for e in t['entries']:
        if e.get('photo') and e['photo']['id'] == '6ae96f61ca794ea79e16a22a':
            print('demo photo edit_state:', e['photo'].get('edit_state'))
