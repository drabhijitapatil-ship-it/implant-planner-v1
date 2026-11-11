# Case Album — photo selection (tick/untick, reorder, label gating) and its effect on every layout (iteration 466)
import io
import os
import time

import pytest
import requests
from bson import ObjectId
from dotenv import load_dotenv
from PIL import Image
from pymongo import MongoClient

load_dotenv('/app/frontend/.env')
load_dotenv('/app/backend/.env')
BASE_URL = os.environ['EXPO_PUBLIC_BACKEND_URL'].rstrip('/')
API = f"{BASE_URL}/api"
PID = "69cfb036a19e1d1819e0f6fd"
AID = "6ae221d67c38714a67eb6eeb"
UNLABELLED_EXISTING = "6ae2247829f90606a9036eb9"
SEL = f"{API}/procedures/{PID}/albums/{AID}/selection"
ALB = f"{API}/procedures/{PID}/albums/{AID}"
LAYOUTS = ["sequence", "matrix", "timeline", "same_view", "before_after", "radiographic"]
db = MongoClient(os.environ['MONGO_URL'])[os.environ['DB_NAME']]


def _img(color):
    b = io.BytesIO()
    Image.new("RGB", (640, 480), color).save(b, "JPEG")
    return b.getvalue()


@pytest.fixture(scope="module")
def H():
    r = requests.post(f"{API}/auth/login", json={"identifier": "Abhijit.patil", "password": "Admin@123"})
    if r.status_code != 200:
        pytest.skip("login failed")
    d = r.json()
    return {"Authorization": f"Bearer {d.get('access_token') or d.get('token')}"}


@pytest.fixture(scope="module")
def ctx(H):
    orig = db.photo_albums.find_one({"_id": ObjectId(AID)}, {"selection": 1, "step": 1, "layout": 1, "options": 1, "status": 1})
    ids = []
    try:
        for i, col in enumerate([(200, 30, 30), (30, 200, 30), (30, 30, 200), (200, 200, 30)]):
            r = requests.post(f"{API}/procedures/{PID}/photos", headers=H, files={"file": (f"TEST_l{i}.jpg", _img(col), "image/jpeg")},
                              data={"phase": "1", "tab": "lat", "label_text": f"TEST_lat {i}", "view": "LAT_SITE_BUCCAL"})
            assert r.status_code == 200, r.text
            ids.append(r.json()["photo"]["id"])
        r = requests.post(f"{API}/procedures/{PID}/photos", headers=H, files={"file": ("TEST_after.jpg", _img((90, 90, 90)), "image/jpeg")},
                          data={"phase": "4", "tab": "lat", "label_text": "TEST_after lat", "view": "LAT_SITE_BUCCAL"})
        assert r.status_code == 200, r.text
        after = r.json()["photo"]["id"]
        yield {"p1": ids, "after": after, "orig": orig}
    finally:
        # restore: everything ticked, auto order (as requested), then original step/layout/options
        requests.put(SEL, headers=H, json={"deselected": [], "order": {}})
        for pid in ids + ([after] if 'after' in locals() else []):
            requests.post(f"{API}/procedures/{PID}/photos/{pid}/remove", headers=H, json={"reason": "TEST_ cleanup (iteration 466)"})
        upd = {"$set": {k: orig[k] for k in ("step", "layout", "options", "status") if k in orig}}
        if "selection" in orig:
            upd["$set"]["selection"] = orig["selection"]
        else:
            upd["$unset"] = {"selection": ""}
        db.photo_albums.update_one({"_id": ObjectId(AID)}, upd)


def _sel(H):
    r = requests.get(SEL, headers=H)
    assert r.status_code == 200, r.text
    return r.json()


def _tab(sel, gkey, tk):
    g = next(g for g in sel["groups"] if g["key"] == gkey)
    return next(t for t in g["tabs"] if t["key"] == tk)


def _pages(H, layout, options=None):
    body = {"layout": layout}
    if options:
        body["options"] = options
    r = requests.patch(ALB, headers=H, json=body)
    assert r.status_code == 200, r.text
    r = requests.get(f"{ALB}/pages", headers=H)
    assert r.status_code == 200, r.text
    return r.json()


def _cells(pages, skip_cover=True):
    out = []
    for i, pg in enumerate(pages["pages"]):
        if skip_cover and i == 0:
            continue
        for bl in pg["blocks"]:
            out += bl["cells"]
    return out


class TestSelectionGet:
    def test_structure_and_new_uploads_ticked(self, H, ctx):
        s = _sel(H)
        assert {"groups", "selected", "unlabelled_selected", "total"} <= set(s)
        g1 = next(g for g in s["groups"] if g["key"] == "1")
        assert g1["phase"] == 1 and g1["visit"] is None
        g4 = next(g for g in s["groups"] if g["key"] == "4")
        lat = _tab(s, "1", "lat")
        assert lat["name"]
        ids = [p["id"] for p in lat["photos"]]
        for pid in ctx["p1"]:
            assert pid in ids
        for p in lat["photos"]:
            assert {"id", "selected", "needs_label", "album_label"} <= set(p)
        assert all(p["selected"] for p in lat["photos"] if p["id"] in ctx["p1"])
        assert ctx["after"] in [p["id"] for t in g4["tabs"] for p in t["photos"]]
        flat = [p for g in s["groups"] for t in g["tabs"] for p in t["photos"]]
        assert s["total"] == len(flat) and s["selected"] == sum(p["selected"] for p in flat)

    def test_unlabelled_flag_and_sorted_last(self, H, ctx):
        s = _sel(H)
        lat = _tab(s, "1", "lat")
        p = next(p for p in lat["photos"] if p["id"] == UNLABELLED_EXISTING)
        assert p["needs_label"] is True and p["album_label"] == ""
        assert lat["photos"][-1]["id"] == UNLABELLED_EXISTING
        assert s["unlabelled_selected"] >= 1


class TestStepGate:
    def test_layout_blocked_while_unlabelled_ticked(self, H, ctx):
        requests.put(SEL, headers=H, json={"deselected": [], "order": {}})
        r = requests.patch(ALB, headers=H, json={"step": "layout"})
        assert r.status_code == 409 and "label" in r.json()["detail"]

    def test_layout_allowed_after_untick(self, H, ctx):
        r = requests.put(SEL, headers=H, json={"deselected": [UNLABELLED_EXISTING], "order": {}})
        assert r.status_code == 200 and r.json()["unlabelled_selected"] == 0
        r = requests.patch(ALB, headers=H, json={"step": "layout"})
        assert r.status_code == 200 and r.json()["album"]["step"] == "layout"

    def test_layout_blocked_when_nothing_ticked(self, H, ctx):
        s = _sel(H)
        all_ids = [p["id"] for g in s["groups"] for t in g["tabs"] for p in t["photos"]]
        r = requests.put(SEL, headers=H, json={"deselected": all_ids, "order": {}})
        assert r.status_code == 200 and r.json()["selected"] == 0
        r = requests.patch(ALB, headers=H, json={"step": "layout"})
        assert r.status_code == 409 and "Tick at least one" in r.json()["detail"]
        requests.put(SEL, headers=H, json={"deselected": [UNLABELLED_EXISTING], "order": {}})


class TestOrderAndTicks:
    def test_reorder_persists_and_drives_sequence(self, H, ctx):
        s = _sel(H)
        lat_ids = [p["id"] for p in _tab(s, "1", "lat")["photos"]]
        new = list(reversed(lat_ids))
        r = requests.put(SEL, headers=H, json={"deselected": [UNLABELLED_EXISTING], "order": {"1|lat": new}})
        assert r.status_code == 200
        assert [p["id"] for p in _tab(_sel(H), "1", "lat")["photos"]] == new
        pages = _pages(H, "sequence")
        seq = [c["photo_id"] for c in _cells(pages) if c.get("type") == "photo" and c["photo_id"] in lat_ids]
        assert seq == [i for i in new if i != UNLABELLED_EXISTING], seq

    def test_unticked_absent_from_every_layout(self, H, ctx):
        drop = ctx["p1"][1]
        r = requests.put(SEL, headers=H, json={"deselected": [UNLABELLED_EXISTING, drop], "order": {}})
        assert r.status_code == 200
        for lay in LAYOUTS:
            pages = _pages(H, lay)
            ids = [c.get("photo_id") for c in _cells(pages, skip_cover=False)]
            assert drop not in ids, lay
            assert UNLABELLED_EXISTING not in ids, lay
            assert not [c for c in _cells(pages, skip_cover=False) if c.get("type") == "placeholder"], f"placeholder in {lay}"
        requests.put(SEL, headers=H, json={"deselected": [UNLABELLED_EXISTING], "order": {}})

    def test_ticked_present_in_photo_layouts(self, H, ctx):
        for lay in ("sequence", "matrix"):
            ids = [c.get("photo_id") for c in _cells(_pages(H, lay))]
            for pid in ctx["p1"]:
                assert pid in ids, (lay, pid)


class TestLayoutShapes:
    def test_matrix_cell_split(self, H, ctx):
        pages = _pages(H, "matrix")
        cells = [c for c in _cells(pages) if str(c.get("slot_key", "")).startswith("m:1:lat:")]
        assert len(cells) == 4, [c["slot_key"] for c in cells]  # 4 TEST (existing lat is unlabelled → excluded)
        ws = {round(c["w"], 4) for c in cells}
        assert len(ws) == 1 and len({round(c["x"], 4) for c in cells}) == 4

    def test_timeline_max3_per_column_with_continuation(self, H, ctx):
        pages = _pages(H, "timeline", {"timeline_tab": "lat"})
        cells = [c for c in _cells(pages) if str(c.get("slot_key", "")).startswith("t:1:")]
        assert len(cells) == 4
        heads = [c.get("heading") for c in cells if c.get("heading")]
        assert "Phase 1" in heads and "Phase 1 (cont.)" in heads, heads
        xs = {}
        for c in cells:
            xs.setdefault(round(c["x"], 4), 0)
            xs[round(c["x"], 4)] += 1
        assert max(xs.values()) <= 3

    def test_same_view_stacks(self, H, ctx):
        pages = _pages(H, "same_view", {"matched_view": "LAT_SITE_BUCCAL"})
        cells = [c for c in _cells(pages) if str(c.get("slot_key", "")).startswith("v:1:")]
        assert len(cells) >= 4, len(cells)

    def test_before_after_one_page_per_pair(self, H, ctx):
        pages = _pages(H, "before_after")
        ba = pages["pages"][1:]
        s = _sel(H)
        n1 = sum(1 for t in next(g for g in s["groups"] if g["key"] == "1")["tabs"] for p in t["photos"] if p["selected"] and not p["needs_label"])
        assert len(ba) == n1, (len(ba), n1)
        pair = [pg for pg in ba if any(c.get("photo_id") == ctx["after"] for bl in pg["blocks"] for c in bl["cells"])]
        assert len(pair) == 1
        before = [c for bl in pair[0]["blocks"] for c in bl["cells"] if c.get("heading") == "Before"]
        assert before and db.case_photos.find_one({"_id": ObjectId(before[0]["photo_id"])})["tab"] == "lat"

    def test_ui_prep_restore(self, H, ctx):
        r = requests.put(SEL, headers=H, json={"deselected": [], "order": {}})
        assert r.status_code == 200 and r.json()["selected"] == r.json()["total"]
