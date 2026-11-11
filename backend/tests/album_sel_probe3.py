import os, json, requests
from dotenv import load_dotenv
load_dotenv('/app/frontend/.env')
B = os.environ['EXPO_PUBLIC_BACKEND_URL'].rstrip('/') + '/api'
t = requests.post(f"{B}/auth/login", json={"identifier": "Abhijit.patil", "password": "Admin@123"}).json()
tok = t.get('access_token') or t.get('token')
H = {"Authorization": f"Bearer {tok}"}
for pid, aid in (("6ae96f60ca794ea79e16a220", "6af34c59cad4988398a21930"), ("69cfb036a19e1d1819e0f6fd", "6ae221d67c38714a67eb6eeb")):
    r = requests.get(f"{B}/procedures/{pid}/albums/{aid}/selection", headers=H)
    d = r.json()
    print(pid, r.status_code, {k: d.get(k) for k in ('selected', 'unlabelled_selected', 'total')})
    for g in d.get('groups', []):
        print('  group', g['key'], g['phase'], g['visit'])
        for tb in g['tabs']:
            for p in tb['photos']:
                print('    ', tb['key'], p['id'], p.get('selected'), p.get('needs_label'), repr(p.get('album_label')), p.get('view'), p.get('mirror'))
    rq = requests.get(f"{B}/procedures/{pid}/albums/{aid}/requirements", headers=H).json()
    print('  req complete', rq.get('complete'), rq.get('ready'), rq.get('required_total'), 'step', rq['album']['step'], rq['album']['status'])
    al = requests.get(f"{B}/procedures/{pid}/albums", headers=H).json()
    print('  albums on case', len(al['albums']))
