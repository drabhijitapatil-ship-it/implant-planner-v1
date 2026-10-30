"""Smoke: v1.7 protocol resolver, personal tabs, requirements flow, cover."""
import io, requests
from PIL import Image
B = "http://localhost:8001/api"
tok = requests.post(f"{B}/auth/login", json={"identifier": "Abhijit.patil", "password": "Admin@123"}).json()["access_token"]
H = {"Authorization": f"Bearer {tok}"}
pid = "69cfb036a19e1d1819e0f6fd"

sec = requests.get(f"{B}/procedures/{pid}/photo-section", headers=H, params={"phase": 1}).json()
print("P1", sec["procedure_type"], sec["case_options"], sec["tooth_names"], "missing", sec["missing_count"])
for t in sec["tabs"]:
    print("  ", t["name"], [(e["number"], e["type"][0], e["label"][:38]) for e in t["entries"]][:6])
r = requests.put(f"{B}/photo-config/tabs/occ", headers=H, json={"display_name": "Occlusal"}).json()
print("rename personal", [t["name"] for t in r["tabs"]])
r = requests.put(f"{B}/photo-config/tab-order", headers=H, json={"order": ["rad", "occ", "lat", "eo"]}).json()
print("order personal", [t["key"] for t in r["tabs"]])
tok2 = requests.post(f"{B}/auth/login", json={"identifier": "Gaurav.pandey", "password": "Student@123"}).json()["access_token"]
print("other user sees", [t["name"] for t in requests.get(f"{B}/photo-config", headers={"Authorization": f"Bearer {tok2}"}).json()["tabs"]][:2])
r = requests.delete(f"{B}/photo-config/tabs", headers=H).json()
print("reset", [t["key"] for t in r["tabs"]])
r = requests.put(f"{B}/procedures/{pid}/photo-options", headers=H, json={"flapless": True}).json()
print("options", r)
sec2 = requests.get(f"{B}/procedures/{pid}/photo-section", headers=H, params={"phase": 2}).json()
print("P2 flapless labels", [e["label"] for t in sec2["tabs"] for e in t["entries"]][:6])
requests.put(f"{B}/procedures/{pid}/photo-options", headers=H, json={"flapless": False})

alb = requests.get(f"{B}/procedures/{pid}/albums", headers=H).json()
a = alb["albums"][0] if alb["albums"] else requests.post(f"{B}/procedures/{pid}/albums", headers=H, json={}).json()["album"]
print("album step", a.get("step"), "layouts", [l["key"] for l in alb["layouts"]])
req = requests.get(f"{B}/procedures/{pid}/albums/{a['id']}/requirements", headers=H).json()
print("requirements", req["ready"], "/", req["required_total"], "complete", req["complete"])
print([ (x["phase"], x["tab"], x["label"][:30], x["status"]) for x in req["requirements"] if x["required"]][:12])
missing = [x for x in req["requirements"] if x["status"] == "missing"]
# upload into first missing requirement then choose
m = missing[0]
im = Image.new("RGB", (800, 600), (120, 160, 200)); b = io.BytesIO(); im.save(b, "JPEG")
up = requests.post(f"{B}/procedures/{pid}/photos", headers=H, files={"file": ("r.jpg", b.getvalue(), "image/jpeg")},
                   data={"phase": m["phase"], "tab": m["tab"], "protocol_key": m["key"]}).json()
print("upload into req", up["photo"]["label_text"])
ch = requests.post(f"{B}/procedures/{pid}/albums/{a['id']}/requirements/{m['key']}/choose", headers=H, json={"photo_id": up["photo"]["id"]}).json()
print("choose", ch.get("ready"), ch.get("now_missing"), ch.get("detail"))
step = requests.patch(f"{B}/procedures/{pid}/albums/{a['id']}", headers=H, json={"step": "layout"})
print("step gate (expect 409)", step.status_code, step.json().get("detail", "")[:60])
for x in missing[1:]:
    requests.post(f"{B}/procedures/{pid}/albums/{a['id']}/requirements/{x['key']}/not-available", headers=H, json={"reason": "Not taken at the time"})
req = requests.get(f"{B}/procedures/{pid}/albums/{a['id']}/requirements", headers=H).json()
print("after NA complete", req["complete"])
step = requests.patch(f"{B}/procedures/{pid}/albums/{a['id']}", headers=H, json={"step": "layout"})
print("step layout", step.status_code)
pg = requests.get(f"{B}/procedures/{pid}/albums/{a['id']}/pages", headers=H).json()
print("pages", pg["page_count"], "cover kicker", pg["pages"][0]["header"]["kicker"], "paras", len(pg["pages"][0]["paragraphs"]), pg["cover_defaults"]["summary"][:90])
c = requests.patch(f"{B}/procedures/{pid}/albums/{a['id']}", headers=H, json={"cover": {"title": "Single implant 14", "summary": "Edited summary."}}).json()
print("cover", c["album"]["cover"])
for fmt in ("pdf", "png"):
    e = requests.get(f"{B}/procedures/{pid}/albums/{a['id']}/export", headers=H, params={"fmt": fmt})
    print("export", fmt, e.status_code, len(e.content))
open("/tmp/cover.jpg", "wb").write(requests.get(f"{B}/procedures/{pid}/albums/{a['id']}/preview/1", headers=H).content)
# cleanup: undo NA + remove uploaded photo
for x in missing[1:]:
    requests.post(f"{B}/procedures/{pid}/albums/{a['id']}/requirements/{x['key']}/undo", headers=H)
requests.post(f"{B}/procedures/{pid}/albums/{a['id']}/requirements/{m['key']}/undo", headers=H)
requests.post(f"{B}/procedures/{pid}/photos/{up['photo']['id']}/remove", headers=H, json={"reason": "smoke cleanup"})
requests.patch(f"{B}/procedures/{pid}/albums/{a['id']}", headers=H, json={"cover": {"title": None, "summary": None}})
print("done")
