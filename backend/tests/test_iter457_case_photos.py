"""Iteration 457 – Patient Photograph section, photo protocol, consent and Case album APIs."""
import io
import os
import uuid
import pytest
import requests
from PIL import Image


def _base():
    url = os.environ.get("EXPO_PUBLIC_BACKEND_URL") or os.environ.get("EXPO_BACKEND_URL")
    if not url:
        with open("/app/frontend/.env") as f:
            for line in f:
                if line.startswith("EXPO_PUBLIC_BACKEND_URL="):
                    url = line.split("=", 1)[1].strip().strip('"')
    return url.rstrip("/") + "/api"


B = _base()
PID = "69cfb036a19e1d1819e0f6fd"  # completed case
CREATED = []  # (pid, photo_id)


def _login(i, p):
    r = requests.post(f"{B}/auth/login", json={"identifier": i, "password": p})
    if r.status_code != 200:
        pytest.skip(f"login failed for {i}")
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(scope="module")
def admin():
    return _login("Abhijit.patil", "Admin@123")


@pytest.fixture(scope="module")
def student():
    return _login("Gaurav.pandey", "Student@123")


@pytest.fixture(scope="module", autouse=True)
def cleanup(admin):
    yield
    for pid, ph in CREATED:
        requests.post(f"{B}/procedures/{pid}/photos/{ph}/remove", headers=admin, json={"reason": "TEST_cleanup"})
    requests.put(f"{B}/photo-config/tabs/occ", headers=admin, json={"display_name": None})
    requests.put(f"{B}/photo-config/tab-order", headers=admin, json={"order": ["occ", "lat", "eo", "rad"]})
    requests.put(f"{B}/photo-protocol/settings/p1_occ_opposing", headers=admin, json={"require": False})


def jpeg(color=None):
    color = color or tuple(uuid.uuid4().bytes[:3])
    im = Image.new("RGB", (640, 480), color)
    b = io.BytesIO()
    im.save(b, "JPEG")
    return b.getvalue()


def upload(h, pid=PID, data=None, img=None, track=True):
    r = requests.post(f"{B}/procedures/{pid}/photos", headers=h,
                      files={"file": ("TEST_a.jpg", img or jpeg(), "image/jpeg")}, data=data)
    if r.status_code == 200 and track:
        CREATED.append((pid, r.json()["photo"]["id"]))
    return r


def section(h, phase, pid=PID, **params):
    r = requests.get(f"{B}/procedures/{pid}/photo-section", headers=h, params={"phase": phase, **params})
    assert r.status_code == 200, r.text
    return r.json()


def _student_case(student):
    sp = requests.get(f"{B}/procedures", headers=student).json()
    sp = sp if isinstance(sp, list) else sp.get("procedures", sp)
    return sp[0].get("id") or sp[0].get("_id")


# ── Tab config ──
class TestTabConfig:
    def test_config_order_and_names(self, admin):
        cfg = requests.get(f"{B}/photo-config", headers=admin).json()
        assert [t["key"] for t in cfg["tabs"]] == ["occ", "lat", "eo", "rad"]
        assert cfg["tabs"][0]["default_name"] == "Tab 1 - Occlusal View"

    def test_rename_and_reset_by_student(self, student, admin):
        r = requests.put(f"{B}/photo-config/tabs/occ", headers=student, json={"display_name": "Occlusal"})
        assert r.status_code == 200, r.text
        assert r.json()["tabs"][0]["name"] == "Occlusal"
        # v1.5: names are personal — the student resets their own
        r = requests.put(f"{B}/photo-config/tabs/occ", headers=student, json={"display_name": None})
        assert r.json()["tabs"][0]["name"] == "Tab 1 - Occlusal View"

    def test_duplicate_name_400(self, admin):
        r = requests.put(f"{B}/photo-config/tabs/occ", headers=admin, json={"display_name": "tab 2 - lateral/frontal view"})
        assert r.status_code == 400

    def test_tab_order_admin_vs_student(self, admin, student):
        r = requests.put(f"{B}/photo-config/tab-order", headers=admin, json={"order": ["lat", "occ", "eo", "rad"]})
        assert r.status_code == 200 and [t["key"] for t in r.json()["tabs"]][:2] == ["lat", "occ"]
        r = requests.put(f"{B}/photo-config/tab-order", headers=admin, json={"order": ["occ", "lat", "eo", "rad"]})
        assert [t["key"] for t in r.json()["tabs"]] == ["occ", "lat", "eo", "rad"]
        # v1.5: tab order is personal — students may reorder their own tabs
        assert requests.put(f"{B}/photo-config/tab-order", headers=student, json={"order": ["occ", "lat", "eo", "rad"]}).status_code == 200


# ── Protocol ──
class TestProtocol:
    def test_get_protocol(self, admin):
        d = requests.get(f"{B}/photo-protocol", headers=admin, params={"procedure_id": PID}).json()
        assert d["effective"] and d["all"] and d["can_edit"] is True

    def test_require_optional_shows_institution(self, admin):
        key = "ip_opposing_arch_occlusal"  # optional in the single-implant module
        r = requests.put(f"{B}/photo-protocol/settings/{key}", headers=admin, json={"require": True})
        assert r.status_code == 200, r.text
        occ = next(t for t in section(admin, 1)["tabs"] if t["key"] == "occ")
        m = [x for x in occ["missing"] if x["protocol_key"] == key]
        assert m and m[0]["source"] == "Institution protocol", occ["missing"]
        requests.put(f"{B}/photo-protocol/settings/{key}", headers=admin, json={"require": False})

    def test_unrequire_and_hide_implanr_400(self, admin):
        # v1.6: Implanr items come from the module resolver; retired v1.4 keys are unknown
        assert requests.put(f"{B}/photo-protocol/settings/p4_lat_final", headers=admin, json={"require": False}).status_code == 404
        assert requests.put(f"{B}/photo-protocol/settings/ip_pre_op_occlusal_arch_arch", headers=admin, json={"require": False}).status_code == 400

    def test_institution_item_add_delete(self, admin, student):
        assert requests.post(f"{B}/photo-protocol/items", headers=student,
                             json={"phase": 1, "tab": "occ", "label": "TEST_x", "view": "OCC_SITE"}).status_code == 403
        r = requests.post(f"{B}/photo-protocol/items", headers=admin,
                          json={"phase": 1, "tab": "occ", "label": "TEST_Inst label", "view": "OCC_SITE", "required": False})
        assert r.status_code == 200, r.text
        key = r.json()["key"]
        allp = requests.get(f"{B}/photo-protocol", headers=admin, params={"phase": 1}).json()["all"]
        assert any(i["key"] == key and i["scope"] == "institution" for i in allp)
        assert requests.delete(f"{B}/photo-protocol/items/{key}", headers=admin).status_code == 200
        allp = requests.get(f"{B}/photo-protocol", headers=admin, params={"phase": 1}).json()["all"]
        assert not any(i["key"] == key for i in allp)
        assert requests.delete(f"{B}/photo-protocol/items/p1_occ_site", headers=admin).status_code == 400
        assert requests.put(f"{B}/photo-protocol/settings/p1_occ_opposing", headers=student, json={"require": True}).status_code == 403


# ── Section structure ──
class TestSection:
    def test_phase1_structure(self, admin):
        s = section(admin, 1)
        for k in ("tabs", "missing_count", "consent", "can_edit", "phase_reached"):
            assert k in s
        for t in s["tabs"]:
            assert [e["number"] for e in t["entries"]] == list(range(1, len(t["entries"]) + 1))
            assert "optional" in t and "labels" in t
        assert s["missing_count"] == sum(t["missing_count"] for t in s["tabs"])

    def test_phases_2_to_5(self, admin):
        for ph in (2, 3, 4, 5):
            s = section(admin, ph)
            assert s["phase"] == ph and len(s["tabs"]) == 4
        s5 = section(admin, 5)
        assert s5["recall_visits"] and s5["visit_id"]
        s5b = section(admin, 5, visit_id=s5["recall_visits"][0]["id"])
        assert s5b["visit_id"] == s5["recall_visits"][0]["id"]


# ── Upload ──
class TestUpload:
    def test_upload_protocol_own_none(self, admin):
        key = next(i["key"] for i in requests.get(f"{B}/photo-protocol", headers=admin, params={"phase": 2}).json()["all"] if i["tab"] == "occ")
        r = upload(admin, data={"phase": 2, "tab": "occ", "protocol_key": key})
        assert r.status_code == 200, r.text
        assert r.json()["photo"]["label_source"] == "protocol"
        r = upload(admin, data={"phase": 2, "tab": "lat", "label_text": "TEST_own", "view": "LAT_SIDE"})
        p = r.json()["photo"]
        assert p["label_source"] == "own" and p["label_text"] == "TEST_own" and p["view"] == "LAT_SIDE"
        r = upload(admin, data={"phase": 2, "tab": "lat"})
        assert r.json()["photo"]["label_source"] == "none"

    def test_wrong_tab_key_400(self, admin):
        assert upload(admin, data={"phase": 1, "tab": "lat", "protocol_key": "p1_occ_site"}).status_code == 400

    def test_wrong_phase_key_400(self, admin):
        # protocol key of phase 1 used for a phase 3 upload must be rejected
        assert upload(admin, data={"phase": 3, "tab": "occ", "protocol_key": "p1_occ_site"}).status_code == 400

    def test_duplicate(self, admin):
        img = jpeg((1, 2, 3))
        upload(admin, data={"phase": 2, "tab": "lat"}, img=img)
        r = upload(admin, data={"phase": 2, "tab": "lat"}, img=img)
        assert r.json()["duplicate_of"]

    def test_phase5_requires_visit(self, admin):
        assert upload(admin, data={"phase": 5, "tab": "occ"}).status_code == 400
        vid = section(admin, 5)["recall_visits"][0]["id"]
        r = upload(admin, data={"phase": 5, "tab": "occ", "recall_visit_id": vid})
        assert r.status_code == 200 and r.json()["photo"].get("recall_visit_id") == vid

    def test_sequence_order(self, admin):
        # clean phase-1 occ slate is not guaranteed; use phase 3 occ ordering
        items = [i for i in requests.get(f"{B}/photo-protocol", headers=admin, params={"phase": 1}).json()["all"] if i["tab"] == "occ"]
        assert upload(admin, data={"phase": 1, "tab": "occ", "protocol_key": "ip_pre_op_occlusal_close_up_site"}).status_code == 200
        assert upload(admin, data={"phase": 1, "tab": "occ", "protocol_key": "ip_pre_op_occlusal_arch_arch"}).status_code == 200
        occ = next(t for t in section(admin, 1)["tabs"] if t["key"] == "occ")
        labels = [e["label"] for e in occ["entries"] if e["type"] == "photo" and e["label"]]
        arch = next(l for l in labels if l.startswith("Pre-op occlusal – "))
        site = next(l for l in labels if l.startswith("Pre-op occlusal close-up"))
        assert labels.index(arch) < labels.index(site)
        assert items


# ── Patch / file ──
class TestPatchAndFile:
    @pytest.fixture(scope="class")
    def two(self, admin):
        a = upload(admin, data={"phase": 3, "tab": "occ"}).json()["photo"]["id"]
        b = upload(admin, data={"phase": 3, "tab": "occ"}).json()["photo"]["id"]
        return a, b

    def test_key_unique(self, admin, two):
        a, b = two
        requests.patch(f"{B}/procedures/{PID}/photos/{a}", headers=admin, json={"is_key": True})
        requests.patch(f"{B}/procedures/{PID}/photos/{b}", headers=admin, json={"is_key": True})
        occ = next(t for t in section(admin, 3)["tabs"] if t["key"] == "occ")
        keys = [e["photo"]["id"] for e in occ["entries"] if e["type"] == "photo" and e["photo"].get("is_key")]
        assert keys == [b]

    def test_tab_move_clears(self, admin, two):
        a, b = two
        p = requests.patch(f"{B}/procedures/{PID}/photos/{b}", headers=admin, json={"tab": "lat"}).json()["photo"]
        assert p["tab"] == "lat" and not p["is_key"] and not p.get("protocol_key") and p["label_text"] == ""

    def test_own_label_dates_edit_mask(self, admin, two):
        a, _ = two
        p = requests.patch(f"{B}/procedures/{PID}/photos/{a}", headers=admin, json={"label_text": "TEST_gauge", "view": "OCC_ARCH"}).json()["photo"]
        assert p["label_source"] == "own" and p["view"] == "OCC_ARCH"
        r = requests.patch(f"{B}/procedures/{PID}/photos/{a}", headers=admin, json={"captured_at": "2025-05-01T10:00:00Z"})
        assert r.status_code == 200 and "2025-05-01" in str(r.json()["photo"]["captured_at"])
        p = requests.patch(f"{B}/procedures/{PID}/photos/{a}", headers=admin, json={"edit_state": {"rotation": 90, "mirror": True}}).json()["photo"]
        assert p["edit_state"]["rotation"] == 90 and p["edit_state"]["mirror"] is True
        p = requests.patch(f"{B}/procedures/{PID}/photos/{a}", headers=admin, json={"face_mask": {"rects": [{"x": 0.1, "y": 0.2, "w": 0.5, "h": 0.1}]}}).json()["photo"]
        assert len(p["face_mask"]["rects"]) == 1

    def test_file_variants_and_token(self, admin, two):
        a, _ = two
        for v in ("thumb", "display", "rendered"):
            r = requests.get(f"{B}/case-photos/{a}/file", headers=admin, params={"variant": v})
            assert r.status_code == 200 and r.headers["content-type"] == "image/jpeg"
        # rendered is rotated 90 deg -> portrait
        im = Image.open(io.BytesIO(requests.get(f"{B}/case-photos/{a}/file", headers=admin, params={"variant": "rendered"}).content))
        assert im.size[1] > im.size[0]
        tok = admin["Authorization"][7:]
        assert requests.get(f"{B}/case-photos/{a}/file", params={"variant": "thumb", "token": tok}).status_code == 200
        assert requests.get(f"{B}/case-photos/{a}/file", params={"variant": "thumb"}).status_code == 401


# ── Remove / consent ──
class TestRemoveConsent:
    def test_remove_requires_reason(self, admin):
        ph = upload(admin, data={"phase": 2, "tab": "eo"}, track=False).json()["photo"]["id"]
        assert requests.post(f"{B}/procedures/{PID}/photos/{ph}/remove", headers=admin, json={}).status_code == 422
        assert requests.post(f"{B}/procedures/{PID}/photos/{ph}/remove", headers=admin, json={"reason": "TEST"}).status_code == 200
        eo = next(t for t in section(admin, 2)["tabs"] if t["key"] == "eo")
        assert not any(e["type"] == "photo" and e["photo"]["id"] == ph for e in eo["entries"])

    def test_student_cannot_remove_others(self, admin, student):
        spid = _student_case(student)
        ph = upload(admin, pid=spid, data={"phase": 1, "tab": "lat"})
        assert ph.status_code == 200, ph.text
        r = requests.post(f"{B}/procedures/{spid}/photos/{ph.json()['photo']['id']}/remove", headers=student, json={"reason": "TEST_not_mine"})
        assert r.status_code == 403
        own = upload(student, pid=spid, data={"phase": 1, "tab": "lat"}, track=False).json()["photo"]["id"]
        assert requests.post(f"{B}/procedures/{spid}/photos/{own}/remove", headers=student, json={"reason": "TEST"}).status_code == 200

    def test_consent_set_and_withdraw(self, admin, student):
        spid = _student_case(student)
        r = requests.put(f"{B}/procedures/{spid}/photo-consent", headers=student, json={"scope_teaching": True, "method": "paper_scan"})
        assert r.status_code == 200 and r.json()["consent"]["scope_teaching"] is True
        assert section(student, 1, pid=spid)["consent"]["scope_teaching"] is True
        r = requests.put(f"{B}/procedures/{spid}/photo-consent", headers=student, json={"withdraw": True})
        assert r.json()["consent"] is None and section(student, 1, pid=spid)["consent"] is None


# ── Albums ──
class TestAlbums:
    @pytest.fixture(scope="class")
    def album(self, admin):
        lst = requests.get(f"{B}/procedures/{PID}/albums", headers=admin).json()
        assert lst["unlocked"] is True
        r = requests.post(f"{B}/procedures/{PID}/albums", headers=admin, json={"name": "TEST_album"})
        assert r.status_code == 200
        return r.json()["album"]["id"]

    def test_layouts_pages_and_exports(self, admin, album):
        fails = []
        for lay in ["sequence", "matrix", "timeline", "before_after", "same_view", "radiographic"]:
            assert requests.patch(f"{B}/procedures/{PID}/albums/{album}", headers=admin, json={"layout": lay}).status_code == 200
            pg = requests.get(f"{B}/procedures/{PID}/albums/{album}/pages", headers=admin).json()
            for k in ("pages", "missing", "content_hash", "allowed_uses"):
                assert k in pg, (lay, k)
            if pg["pages"]:
                assert "blocks" in pg["pages"][0] and "header" in pg["pages"][0]
            # M4: exports are gated on faculty approval (covered by test_iter460_m4); renderers are exercised via preview
            e = requests.get(f"{B}/procedures/{PID}/albums/{album}/export", headers=admin, params={"fmt": "png"})
            if e.status_code not in (200, 409):
                fails.append((lay, "png-export", e.status_code))
            if pg["pages"]:
                e = requests.get(f"{B}/procedures/{PID}/albums/{album}/preview/1", headers=admin)
                if not (e.headers.get("content-type") or "").startswith("image/"):
                    fails.append((lay, "preview", e.status_code))
        assert not fails, fails

    def test_format_backdrop_options_overrides(self, admin, album):
        for f in ("slide_16_9", "a4_landscape", "square_1_1", "portrait_4_5"):
            assert requests.patch(f"{B}/procedures/{PID}/albums/{album}", headers=admin, json={"format": f}).json()["album"]["format"] == f
        for bd in requests.get(f"{B}/procedures/{PID}/albums", headers=admin).json()["backdrops"]:
            assert requests.patch(f"{B}/procedures/{PID}/albums/{album}", headers=admin, json={"backdrop": bd}).status_code == 200
        a = requests.patch(f"{B}/procedures/{PID}/albums/{album}", headers=admin, json={"options": {"mask_faces": False}, "slot_overrides": {"TEST_slot": "x"}}).json()["album"]
        assert a["options"]["mask_faces"] is False and a["slot_overrides"].get("TEST_slot") == "x"
        assert requests.patch(f"{B}/procedures/{PID}/albums/{album}", headers=admin, json={"layout": "bogus"}).status_code == 400

    def test_social_consent_gate(self, admin, album):
        orig = section(admin, 1)["consent"] or {}
        requests.put(f"{B}/procedures/{PID}/photo-consent", headers=admin, json={"scope_teaching": True, "scope_social_media": False})
        assert requests.get(f"{B}/procedures/{PID}/albums/{album}/export", headers=admin, params={"fmt": "pdf", "intended_use": "social_media"}).status_code == 403
        requests.put(f"{B}/procedures/{PID}/photo-consent", headers=admin, json={"scope_teaching": True, "scope_social_media": True})
        r = requests.get(f"{B}/procedures/{PID}/albums/{album}/export", headers=admin, params={"fmt": "pdf", "intended_use": "social_media"})
        assert r.status_code in (200, 409)  # consent passes; 409 only when the album is not yet approved (M4)
        requests.put(f"{B}/procedures/{PID}/photo-consent", headers=admin, json={k: orig.get(k, False) for k in ("scope_teaching", "scope_publication", "scope_social_media", "identifiable_face_allowed")})

    def test_non_completed_locked(self, admin, student):
        spid = _student_case(student)
        assert requests.get(f"{B}/procedures/{spid}/albums", headers=admin).json()["unlocked"] is False
        assert requests.post(f"{B}/procedures/{spid}/albums", headers=admin, json={}).status_code == 409
