"""Smoke test for Patient Photograph section + album APIs (local)."""
import io, json, sys, requests
from PIL import Image

B = "http://localhost:8001/api"
tok = requests.post(f"{B}/auth/login", json={"identifier": "Abhijit.patil", "password": "Admin@123"}).json()["access_token"]
H = {"Authorization": f"Bearer {tok}"}

procs = requests.get(f"{B}/procedures", headers=H).json()
procs = procs if isinstance(procs, list) else procs.get("procedures", procs)
completed = [p for p in procs if p.get("status") == "completed"]
p = (completed or procs)[0]
pid = p["id"] if "id" in p else p["_id"]
print("procedure", pid, p.get("status"), p.get("patient_name"))

cfg = requests.get(f"{B}/photo-config", headers=H).json()
print("tabs", [t["name"] for t in cfg["tabs"]])
sec = requests.get(f"{B}/procedures/{pid}/photo-section", headers=H, params={"phase": 1}).json()
print("phase1 missing", sec["missing_count"], [(t["key"], t["photo_count"], t["missing_count"]) for t in sec["tabs"]])

def img_bytes(color):
    im = Image.new("RGB", (900, 600), color)
    b = io.BytesIO(); im.save(b, "JPEG"); return b.getvalue()

r = requests.post(f"{B}/procedures/{pid}/photos", headers=H,
                  files={"file": ("a.jpg", img_bytes((200, 80, 80)), "image/jpeg")},
                  data={"phase": 1, "tab": "occ", "protocol_key": "p1_occ_site"})
print("upload", r.status_code, r.json().get("photo", {}).get("label_text"))
photo_id = r.json()["photo"]["id"]
r = requests.post(f"{B}/procedures/{pid}/photos", headers=H,
                  files={"file": ("b.jpg", img_bytes((80, 200, 80)), "image/jpeg")},
                  data={"phase": 1, "tab": "occ", "protocol_key": "p1_occ_full_arch"})
print("upload2", r.status_code)
r = requests.post(f"{B}/procedures/{pid}/photos", headers=H,
                  files={"file": ("c.jpg", img_bytes((80, 80, 200)), "image/jpeg")},
                  data={"phase": 1, "tab": "eo", "protocol_key": "p1_eo_smile"})
eo_id = r.json()["photo"]["id"]
r = requests.patch(f"{B}/procedures/{pid}/photos/{eo_id}", headers=H, json={"face_mask": {"rects": [{"x": 0.2, "y": 0.3, "w": 0.6, "h": 0.15}]}, "is_key": True})
print("mask", r.status_code, r.json()["photo"]["face_mask"]["rects"])
sec = requests.get(f"{B}/procedures/{pid}/photo-section", headers=H, params={"phase": 1}).json()
occ = next(t for t in sec["tabs"] if t["key"] == "occ")
print("occ order", [(e["number"], e["type"], e["label"]) for e in occ["entries"]])
r = requests.get(f"{B}/case-photos/{photo_id}/file", headers=H, params={"variant": "thumb"})
print("thumb", r.status_code, r.headers.get("content-type"), len(r.content))
r = requests.patch(f"{B}/procedures/{pid}/photos/{photo_id}", headers=H, json={"tab": "lat"})
print("tab move", r.status_code, r.json()["photo"]["label_source"], r.json()["photo"]["tab"])
r = requests.patch(f"{B}/procedures/{pid}/photos/{photo_id}", headers=H, json={"label_text": "Soft-tissue gauge", "view": "LAT_SIDE"})
print("own label", r.json()["photo"]["label_text"], r.json()["photo"]["view"])
r = requests.put(f"{B}/photo-config/tabs/occ", headers=H, json={"display_name": "Occlusal"})
print("rename", r.status_code, [t["name"] for t in r.json()["tabs"]][:1])
requests.put(f"{B}/photo-config/tabs/occ", headers=H, json={"display_name": None})
r = requests.put(f"{B}/procedures/{pid}/photo-consent", headers=H, json={"scope_teaching": True})
print("consent", r.status_code, r.json()["consent"]["scope_teaching"])
summ = requests.get(f"{B}/procedures/{pid}/photo-section/summary", headers=H).json()
print("summary", summ["phases"], summ["phase4_signed_off"])
r = requests.get(f"{B}/procedures/{pid}/albums", headers=H).json()
print("albums unlocked", r["unlocked"], len(r["albums"]))
if r["unlocked"]:
    a = requests.post(f"{B}/procedures/{pid}/albums", headers=H, json={}).json()["album"]
    for layout in ["sequence", "matrix", "timeline", "before_after", "same_view", "poster", "radiographic"]:
        requests.patch(f"{B}/procedures/{pid}/albums/{a['id']}", headers=H, json={"layout": layout})
        pg = requests.get(f"{B}/procedures/{pid}/albums/{a['id']}/pages", headers=H).json()
        print(layout, "pages", pg.get("page_count"), "missing", len(pg.get("missing", [])), pg.get("detail"))
        for fmt in ["pdf", "png"]:
            e = requests.get(f"{B}/procedures/{pid}/albums/{a['id']}/export", headers=H, params={"fmt": fmt})
            print("  export", fmt, e.status_code, e.headers.get("content-type"), len(e.content))
    e = requests.get(f"{B}/procedures/{pid}/albums/{a['id']}/export", headers=H, params={"fmt": "pdf", "intended_use": "social_media"})
    print("social (expect 403)", e.status_code)
    pv = requests.get(f"{B}/procedures/{pid}/albums/{a['id']}/preview/1", headers=H)
    print("preview", pv.status_code, len(pv.content))
r = requests.post(f"{B}/procedures/{pid}/photos/{photo_id}/remove", headers=H, json={"reason": "test cleanup"})
print("remove", r.status_code)
