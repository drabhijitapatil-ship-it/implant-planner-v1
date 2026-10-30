"""Iteration 459 — spec v1.7: personal tabs, procedure/site protocol resolver, 3-step album flow, cover."""
import io
import os
import pytest
import requests
from PIL import Image


def _base():
    url = os.environ.get("EXPO_PUBLIC_BACKEND_URL")
    if not url:
        for line in open("/app/frontend/.env"):
            if line.startswith("EXPO_PUBLIC_BACKEND_URL="):
                url = line.split("=", 1)[1].strip().strip('"')
    return url.rstrip("/") + "/api"


B = _base()
PID = "69cfb036a19e1d1819e0f6fd"


def _login(ident, pw):
    r = requests.post(f"{B}/auth/login", json={"identifier": ident, "password": pw})
    if r.status_code != 200:
        pytest.skip(f"login failed for {ident}")
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(scope="module")
def admin():
    return _login("Abhijit.patil", "Admin@123")


@pytest.fixture(scope="module")
def student():
    return _login("Gaurav.pandey", "Student@123")


def _jpeg(color=(120, 160, 200)):
    im = Image.new("RGB", (640, 480), color)
    b = io.BytesIO()
    im.save(b, "JPEG")
    return b.getvalue()


def _labels(sec):
    return [e.get("label") for t in sec["tabs"] for e in t["entries"]]


# ── Personal tab names & order (v1.5) ──
class TestPersonalTabs:
    def test_rename_order_personal_and_reset(self, admin, student):
        try:
            r = requests.put(f"{B}/photo-config/tabs/occ", headers=admin, json={"display_name": "Occlusal"})
            assert r.status_code == 200, r.text
            names = {t["key"]: t["name"] for t in requests.get(f"{B}/photo-config", headers=admin).json()["tabs"]}
            assert names["occ"] == "Occlusal"
            sn = {t["key"]: t["name"] for t in requests.get(f"{B}/photo-config", headers=student).json()["tabs"]}
            assert sn["occ"] == "Tab 1 - Occlusal View", sn
            r = requests.put(f"{B}/photo-config/tab-order", headers=admin, json={"order": ["rad", "occ", "lat", "eo"]})
            assert r.status_code == 200
            assert [t["key"] for t in requests.get(f"{B}/photo-config", headers=admin).json()["tabs"]] == ["rad", "occ", "lat", "eo"]
            st_order = [t["key"] for t in requests.get(f"{B}/photo-config", headers=student).json()["tabs"]]
            assert st_order != ["rad", "occ", "lat", "eo"]
            # duplicate own name
            lat_name = names["lat"]
            d = requests.put(f"{B}/photo-config/tabs/occ", headers=admin, json={"display_name": lat_name})
            assert d.status_code == 400
            bad = requests.put(f"{B}/photo-config/tab-order", headers=admin, json={"order": ["rad", "occ"]})
            assert bad.status_code == 400
        finally:
            rs = requests.delete(f"{B}/photo-config/tabs", headers=admin)
        assert rs.status_code == 200
        tabs = rs.json()["tabs"]
        assert tabs[0]["name"] == "Tab 1 - Occlusal View" and tabs[0]["key"] == "occ"


# ── Protocol resolver (v1.6) ──
class TestProtocolResolver:
    def test_phase1_site_specific_placeholders(self, admin):
        s = requests.get(f"{B}/procedures/{PID}/photo-section", headers=admin, params={"phase": 1}).json()
        assert s["tooth_names"] == {"14": "maxillary right first premolar"}
        assert "flapless" in s["case_options"]
        labels = _labels(s)
        for want in ["Pre-op occlusal – maxillary arch", "Pre-op occlusal close-up – 14", "Pre-op IOPA – 14", "CBCT cross-section – 14",
                     "CBCT – sinus floor and residual bone height – 14", "Pre-op lateral – right side"]:
            assert want in labels, f"missing {want}"
        ph = [e for t in s["tabs"] for e in t["entries"] if e["type"] == "placeholder"]
        assert ph and all(e.get("module") for e in ph)

    def test_flapless_removes_flap_placeholders(self, admin):
        try:
            r = requests.put(f"{B}/procedures/{PID}/photo-options", headers=admin, json={"flapless": True})
            assert r.status_code == 200 and r.json()["case_options"]["flapless"] is True
            labels = _labels(requests.get(f"{B}/procedures/{PID}/photo-section", headers=admin, params={"phase": 2}).json())
            assert "Incision & flap reflection – occlusal" not in labels
            assert "Closure – sutures – occlusal" not in labels
        finally:
            requests.put(f"{B}/procedures/{PID}/photo-options", headers=admin, json={"flapless": False})
        labels = _labels(requests.get(f"{B}/procedures/{PID}/photo-section", headers=admin, params={"phase": 2}).json())
        assert "Incision & flap reflection – occlusal" in labels

    def test_catalogue_and_settings(self, admin, student):
        p = requests.get(f"{B}/photo-protocol", headers=admin).json()
        assert p["can_edit"] is True and all("module_title" in x for x in p["all"])
        assert requests.get(f"{B}/photo-protocol", headers=student).json()["can_edit"] is False
        key = "ip_opposing_arch_occlusal"
        assert requests.put(f"{B}/photo-protocol/settings/{key}", headers=student, json={"require": True}).status_code == 403
        try:
            assert requests.put(f"{B}/photo-protocol/settings/{key}", headers=admin, json={"require": True}).status_code == 200
            s = requests.get(f"{B}/procedures/{PID}/photo-section", headers=admin, params={"phase": 1}).json()
            ents = [e for t in s["tabs"] for e in t["entries"] if e.get("label") == "Opposing arch – occlusal"]
            assert ents and ents[0]["type"] == "placeholder"
            # placeholders are emitted only for required items
        finally:
            requests.put(f"{B}/photo-protocol/settings/{key}", headers=admin, json={"require": False})
        s = requests.get(f"{B}/procedures/{PID}/photo-section", headers=admin, params={"phase": 1}).json()
        assert not [e for t in s["tabs"] for e in t["entries"] if e.get("label") == "Opposing arch – occlusal" and e["type"] == "placeholder"]


# ── Album 3-step flow (v1.7) ──
class TestAlbumFlow:
    def test_full_flow(self, admin):
        al = requests.get(f"{B}/procedures/{PID}/albums", headers=admin).json()
        assert "poster" not in [x["key"] for x in al["layouts"]]
        a = al["albums"][0] if al["albums"] else requests.post(f"{B}/procedures/{PID}/albums", headers=admin, json={}).json()["album"]
        aid = a["id"]
        base = f"{B}/procedures/{PID}/albums/{aid}"
        req = requests.get(f"{base}/requirements", headers=admin).json()
        assert req["required_total"] == 27 and req["complete"] is False
        assert "Not taken at the time" in req["reasons"] and isinstance(req["others"], dict)
        missing = [x for x in req["requirements"] if x["status"] == "missing"]
        uploaded, touched = [], []
        try:
            m1 = missing[0]
            m2 = next(x for x in missing[1:] if x["phase"] == m1["phase"])
            up = requests.post(f"{B}/procedures/{PID}/photos", headers=admin, files={"file": ("t.jpg", _jpeg(), "image/jpeg")},
                               data={"phase": m1["phase"], "tab": m1["tab"], "protocol_key": m1["key"]})
            assert up.status_code == 200, up.text
            ph = up.json()["photo"]["id"]; uploaded.append(ph)
            ch = requests.post(f"{base}/requirements/{m1['key']}/choose", headers=admin, json={"photo_id": ph})
            assert ch.status_code == 200, ch.text
            touched.append(m1["key"])
            st = {x["key"]: x["status"] for x in requests.get(f"{base}/requirements", headers=admin).json()["requirements"]}
            assert st[m1["key"]] == "chosen"
            # same photo → another requirement in same phase
            ch2 = requests.post(f"{base}/requirements/{m2['key']}/choose", headers=admin, json={"photo_id": ph}).json()
            touched.append(m2["key"])
            assert m1["label"] in ch2["now_missing"], ch2
            # other phase photo → 400
            other = next(x for x in missing if x["phase"] != m1["phase"])
            assert requests.post(f"{base}/requirements/{other['key']}/choose", headers=admin, json={"photo_id": ph}).status_code == 400
            # gate
            assert requests.patch(base, headers=admin, json={"step": "layout"}).status_code == 409
            assert requests.post(f"{base}/requirements/{m1['key']}/not-available", headers=admin, json={"reason": "bogus"}).status_code == 400
            rest = [x for x in requests.get(f"{base}/requirements", headers=admin).json()["requirements"] if x["status"] == "missing"]
            for x in rest:
                r = requests.post(f"{base}/requirements/{x['key']}/not-available", headers=admin, json={"reason": "Not taken at the time"})
                assert r.status_code == 200
                touched.append(x["key"])
            assert requests.get(f"{base}/requirements", headers=admin).json()["complete"] is True
            assert requests.patch(base, headers=admin, json={"step": "layout"}).status_code == 200
            assert requests.patch(base, headers=admin, json={"step": "album"}).status_code == 200
            # undo returns to missing
            u = requests.post(f"{base}/requirements/{rest[0]['key']}/undo", headers=admin)
            assert u.status_code == 200 and u.json()["complete"] is False
            st = {x["key"]: x["status"] for x in requests.get(f"{base}/requirements", headers=admin).json()["requirements"]}
            assert st[rest[0]["key"]] == "missing"
            requests.post(f"{base}/requirements/{rest[0]['key']}/not-available", headers=admin, json={"reason": "Patient declined"})
            # pages & cover
            pg = requests.get(f"{base}/pages", headers=admin).json()
            p1 = pg["pages"][0]
            assert p1["header"]["kicker"] == "CASE ALBUM" and isinstance(p1["paragraphs"], list) and isinstance(p1["panels"], list)
            assert len(pg["pages"]) >= 2
            defaults = pg["cover_defaults"]
            c = requests.patch(base, headers=admin, json={"cover": {"title": "X", "summary": "Y"}})
            assert c.status_code == 200
            p1 = requests.get(f"{base}/pages", headers=admin).json()["pages"][0]
            assert p1["header"]["title"] == "X" and p1["paragraphs"][0]["text"] == "Y"
            assert requests.patch(base, headers=admin, json={"cover": {"summary": "z" * 1201}}).status_code == 400
            requests.patch(base, headers=admin, json={"cover": {"title": None, "summary": None}})
            p1 = requests.get(f"{base}/pages", headers=admin).json()["pages"][0]
            assert p1["header"]["title"] == defaults["title"]
            assert p1["paragraphs"][0]["text"] == defaults["summary"]
            for fmt, ctype in (("pdf", "pdf"), ("png", "")):
                e = requests.get(f"{base}/export", headers=admin, params={"fmt": fmt})
                # M4: exports need an approved album (PDF may fall back to the last approved file)
                assert e.status_code in (200, 409), (fmt, e.status_code, e.text[:200])
                if e.status_code == 200:
                    assert len(e.content) > 1000
                print(fmt, e.headers.get("content-type"), len(e.content))
        finally:
            for k in touched:
                requests.post(f"{base}/requirements/{k}/undo", headers=admin)
            for ph in uploaded:
                requests.post(f"{B}/procedures/{PID}/photos/{ph}/remove", headers=admin, json={"reason": "TEST cleanup"})
            requests.patch(base, headers=admin, json={"step": "match_photos", "cover": {"title": None, "summary": None}})
        fin = requests.get(f"{base}/requirements", headers=admin).json()
        assert fin["album"]["step"] == "match_photos" and fin["album"]["not_available"] == {}
