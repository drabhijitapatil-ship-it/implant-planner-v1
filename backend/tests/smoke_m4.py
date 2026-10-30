"""Smoke: M4 approval workflow, PPTX, notifications."""
import requests
B = "http://localhost:8001/api"
def login(u, p): return {"Authorization": f"Bearer {requests.post(f'{B}/auth/login', json={'identifier': u, 'password': p}).json()['access_token']}"}
H = login("Abhijit.patil", "Admin@123")
HS = login("Paresh.gandhi", "Supervisor@123")
pid = "69cfb036a19e1d1819e0f6fd"
a = requests.get(f"{B}/procedures/{pid}/albums", headers=H).json()["albums"][0]
aid = a["id"]
req = requests.get(f"{B}/procedures/{pid}/albums/{aid}/requirements", headers=H).json()
for x in req["requirements"]:
    if x["status"] == "missing":
        requests.post(f"{B}/procedures/{pid}/albums/{aid}/requirements/{x['key']}/not-available", headers=H, json={"reason": "Not taken at the time"})
requests.patch(f"{B}/procedures/{pid}/albums/{aid}", headers=H, json={"step": "layout"}); requests.patch(f"{B}/procedures/{pid}/albums/{aid}", headers=H, json={"step": "album"})
e = requests.get(f"{B}/procedures/{pid}/albums/{aid}/export", headers=H, params={"fmt": "pdf"})
print("export before approval (409 expected)", e.status_code, e.json().get("detail", "")[:50])
r = requests.post(f"{B}/procedures/{pid}/albums/{aid}/submit", headers=H).json()
print("submit", r["album"]["status"], r["album"]["approval"]["submitted_by_name"])
r = requests.post(f"{B}/procedures/{pid}/albums/{aid}/approve", headers=H)
print("self-approve (403 expected)", r.status_code)
r = requests.post(f"{B}/procedures/{pid}/albums/{aid}/return", headers=HS, json={"note": "Please add the final smile photo."})
print("return", r.status_code, r.json()["album"]["status"])
r = requests.post(f"{B}/procedures/{pid}/albums/{aid}/submit", headers=H).json()
print("resubmit", r["album"]["status"])
r = requests.post(f"{B}/procedures/{pid}/albums/{aid}/approve", headers=HS).json()
print("approve", r["album"]["status"], r["album"]["approval"]["approved_file"])
for fmt in ("pdf", "png", "pptx"):
    e = requests.get(f"{B}/procedures/{pid}/albums/{aid}/export", headers=H, params={"fmt": fmt})
    print("export", fmt, e.status_code, e.headers.get("content-type", "")[:60], len(e.content))
# edit after approval → draft, current export blocked, last approved pdf still served
requests.patch(f"{B}/procedures/{pid}/albums/{aid}", headers=H, json={"backdrop": "slate"})
a2 = requests.get(f"{B}/procedures/{pid}/albums", headers=H).json()["albums"][0]
print("after edit status", a2["status"])
e = requests.get(f"{B}/procedures/{pid}/albums/{aid}/export", headers=H, params={"fmt": "pdf"})
print("approved pdf still served", e.status_code, e.headers.get("content-type"))
e = requests.get(f"{B}/procedures/{pid}/albums/{aid}/export", headers=H, params={"fmt": "pptx"})
print("pptx blocked now (409)", e.status_code)
n = requests.get(f"{B}/notifications", headers=HS).json()
n = n if isinstance(n, list) else n.get("notifications", [])
print("supervisor notifications", [x["type"] for x in n if x.get("type", "").startswith("album")][:3])
# cleanup
requests.patch(f"{B}/procedures/{pid}/albums/{aid}", headers=H, json={"backdrop": "black"})
for x in req["requirements"]:
    if x["status"] == "missing":
        requests.post(f"{B}/procedures/{pid}/albums/{aid}/requirements/{x['key']}/undo", headers=H)
print("done")
