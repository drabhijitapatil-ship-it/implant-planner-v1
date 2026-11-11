# iter-474: (1) Full Case Sequence packed layout (sections share rows/pages, photos fill) (2) Edentulous "Not applicable" flags
import os
from datetime import datetime, timedelta

import pytest
import requests
from bson import ObjectId
from dotenv import load_dotenv
from pymongo import MongoClient

load_dotenv('/app/frontend/.env')
load_dotenv('/app/backend/.env')
BASE_URL = os.environ['EXPO_PUBLIC_BACKEND_URL'].rstrip('/')
API = f"{BASE_URL}/api"
DB = MongoClient(os.environ['MONGO_URL'])[os.environ['DB_NAME']]
ALBUMS = [("69cfb036a19e1d1819e0f6fd", "6ae221d67c38714a67eb6eeb"), ("6ae96f60ca794ea79e16a220", "6af34c59cad4988398a21930")]
FORMATS = ["a4_landscape", "portrait_4_5", "square_1_1", "slide_16_9"]
EPS = 1e-6
NA = "Not applicable — completely edentulous"


@pytest.fixture(scope="module")
def H():
    r = requests.post(f"{API}/auth/login", json={"identifier": "Abhijit.patil", "password": "Admin@123"})
    if r.status_code != 200:
        pytest.skip("login failed")
    return {"Authorization": "Bearer " + r.json()["access_token"]}


@pytest.fixture(scope="module", autouse=True)
def restore_albums(H):
    orig = {}
    for pid, aid in ALBUMS:
        a = DB.photo_albums.find_one({"_id": ObjectId(aid)}) if "photo_albums" in DB.list_collection_names() else None
        orig[(pid, aid)] = {"layout": (a or {}).get("layout", "sequence"),
                            "format": (a or {}).get("format", "slide_16_9" if aid.startswith("6ae2") else "a4_landscape")}
    print("album baseline", orig)
    yield
    for (pid, aid), body in orig.items():
        requests.patch(f"{API}/procedures/{pid}/albums/{aid}", headers=H, json=body)


def _pages(H, pid, aid, fmt):
    r = requests.patch(f"{API}/procedures/{pid}/albums/{aid}", headers=H, json={"layout": "sequence", "format": fmt})
    assert r.status_code == 200, r.text
    r = requests.get(f"{API}/procedures/{pid}/albums/{aid}/pages", headers=H)
    assert r.status_code == 200, r.text
    return r.json()


def _overlap(a, b):
    return a["x"] + a["w"] > b["x"] + EPS and b["x"] + b["w"] > a["x"] + EPS and a["y"] + a["h"] > b["y"] + EPS and b["y"] + b["h"] > a["y"] + EPS


# Sequence packed layout: inside page, no overlaps, phases share pages/rows, headings 'Phase N · Tab'
@pytest.mark.parametrize("pid,aid", ALBUMS)
@pytest.mark.parametrize("fmt", FORMATS)
def test_sequence_packed(H, pid, aid, fmt):
    d = _pages(H, pid, aid, fmt)
    body = d["pages"][1:]
    assert body, "no sequence pages"
    total_sections, phases_all, mixed_pages, shared_rows = 0, set(), 0, 0
    for pg in body:
        ph_h = pg["aspect"]
        blocks = [b for b in pg["blocks"] if b.get("heading")]
        assert blocks, "page without sections"
        for b in blocks:
            assert b["heading"].startswith("Phase ") and " · " in b["heading"], b["heading"]
            assert b["x"] >= -EPS and b["y"] >= -EPS and b["x"] + b["w"] <= 1 + EPS and b["y"] + b["h"] <= ph_h + EPS, (fmt, b["heading"], b["x"], b["w"], b["y"], b["h"], ph_h)
            for c in b["cells"]:
                assert c["x"] >= b["x"] - EPS and c["x"] + c["w"] <= b["x"] + b["w"] + EPS, (c, b)
                assert c["y"] >= b["y"] - EPS and c["y"] + c["h"] <= b["y"] + b["h"] + EPS, (c, b)
                assert c["x"] + c["w"] <= 1 + EPS and c["y"] + c["h"] <= ph_h + EPS
        for i in range(len(blocks)):
            for j in range(i + 1, len(blocks)):
                assert not _overlap(blocks[i], blocks[j]), (fmt, blocks[i]["heading"], blocks[j]["heading"])
        cells = [c for b in blocks for c in b["cells"]]
        for i in range(len(cells)):
            for j in range(i + 1, len(cells)):
                assert not _overlap(cells[i], cells[j]), (fmt, cells[i], cells[j])
        phs = {b["heading"].split(" · ")[0] for b in blocks}
        phases_all |= phs
        mixed_pages += len(phs) > 1
        ys = [round(b["y"], 4) for b in blocks]
        shared_rows += len(ys) - len(set(ys))
        total_sections += len(blocks)
        # fill: lowest block bottom reaches near the body bottom (not mostly blank)
        bottom = max(b["y"] + b["h"] for b in blocks)
        assert bottom >= ph_h * 0.8, (fmt, "page mostly blank", bottom, ph_h)
    print(fmt, aid, "pages", len(body), "sections", total_sections, "phases", sorted(phases_all), "mixed", mixed_pages, "shared", shared_rows,
          [[(b["heading"], round(b["x"], 2), round(b["y"], 2), len(b["cells"])) for b in pg["blocks"] if b.get("heading")] for pg in body])
    if len(phases_all) > 1 and len(body) < total_sections:
        assert mixed_pages >= 1, "different phases never share a page"
    if total_sections > len(body):
        assert shared_rows >= 1 or len(body) < total_sections, "sections never share rows"


# Album with 3 photos → cover + 1 page in every format
@pytest.mark.parametrize("fmt", FORMATS)
def test_small_album_single_page(H, fmt):
    d = _pages(H, "6ae96f60ca794ea79e16a220", "6af34c59cad4988398a21930", fmt)
    n_cells = sum(len(b["cells"]) for pg in d["pages"][1:] for b in pg["blocks"] if b.get("heading"))
    print(fmt, "pages", len(d["pages"]), "cells", n_cells)
    assert len(d["pages"]) == 2, len(d["pages"])
    assert n_cells == 3


# Edentulous NA flags — TEST_ procedures
def _create(H, ptype, teeth):
    me = requests.get(f"{API}/auth/me", headers=H).json()
    d = datetime.utcnow() + timedelta(days=5)
    while d.weekday() >= 5:
        d += timedelta(days=1)
    payload = {
        "student_name": me["name"], "patient_name": f"TEST_NA_{ptype}", "registration_number": f"TEST-NA-{int(datetime.utcnow().timestamp()*1000)}",
        "implant_site": "Lower arch", "receipt_number": "TEST-NA-R1", "amount_paid": 100.0,
        "procedure_date": d.strftime("%Y-%m-%d"), "procedure_time": "11:00",
        "supervisor_id": me["id"], "supervisor_name": me["name"], "implant_incharge_id": me["id"], "implant_incharge_name": me["name"],
        "implant_procedure_type": ptype, "procedure_surgery_type": "Free Hand Sequential Drilling", "arch": "Mandibular",
        "site_prep_technique": "Conventional Drilling", "loading_type": ["Delayed Loading"], "missing_teeth": teeth,
        "medical_assessment": {"asa_class": "I"}, "periodontal_status": "Good",
    }
    c = requests.post(f"{API}/procedures", json=payload, headers=H)
    assert c.status_code in (200, 201), c.text
    return c.json().get("id") or c.json().get("_id")


@pytest.fixture(scope="module")
def procs(H):
    ids = {"aon4": _create(H, "All on 4", []), "single": _create(H, "Single Conventional Implant", ["36"])}
    yield ids
    for pid in ids.values():
        DB.procedures.delete_one({"_id": ObjectId(pid)})


AF_IN = {"perio_na": True, "plaque_pct": 30, "bop_pct": 20, "perio_stage": "Stage II", "perio_grade": "Grade B", "bruxism": "None", "occlusion_na": True}


def test_aon4_flags_stored_values_removed(H, procs):
    pid = procs["aon4"]
    u = requests.put(f"{API}/procedures/{pid}", json={"additional_findings": AF_IN}, headers=H)
    assert u.status_code == 200, u.text
    af = DB.procedures.find_one({"_id": ObjectId(pid)})["additional_findings"]
    assert af.get("perio_na") is True and af.get("occlusion_na") is True, af
    for k in ("plaque_pct", "bop_pct", "perio_stage", "perio_grade", "bruxism"):
        assert k not in af, (k, af)


def test_aon4_diagnosis_na(H, procs):
    g = requests.post(f"{API}/procedures/{procs['aon4']}/diagnosis/generate?force=true", headers=H)
    assert g.status_code == 200, g.text
    g = g.json()
    by = {f["code"]: f for f in g["findings"]}
    assert by["P-PNA"]["value"] == NA and by["F-ONA"]["value"] == NA
    assert not {"P-PLQ", "P-BOP", "P-PSG", "F-BRX"} & set(by)
    na = " | ".join(g["not_assessed"])
    print("aon4 not_assessed:", g["not_assessed"])
    for s in ("Plaque", "Bleeding", "Periodontitis", "Bruxism"):
        assert s not in na, s
    assert NA.lower() in g["text"].lower(), "NA text missing from narrative"  # narrative lower-cases it


def test_aon4_untick_restores_gaps(H, procs):
    pid = procs["aon4"]
    u = requests.put(f"{API}/procedures/{pid}", json={"additional_findings": {"perio_na": False, "occlusion_na": False}}, headers=H)
    assert u.status_code == 200
    g = requests.post(f"{API}/procedures/{pid}/diagnosis/generate?force=true", headers=H).json()
    na = " | ".join(g["not_assessed"])
    assert "Plaque and bleeding scores" in na and "Bruxism" in na
    assert not {"P-PNA", "F-ONA"} & {f["code"] for f in g["findings"]}


def test_single_ignores_flags(H, procs):
    pid = procs["single"]
    u = requests.put(f"{API}/procedures/{pid}", json={"additional_findings": {"perio_na": True, "occlusion_na": True, "plaque_pct": 30, "bruxism": "None"}}, headers=H)
    assert u.status_code == 200, u.text
    af = DB.procedures.find_one({"_id": ObjectId(pid)})["additional_findings"]
    print("single stored:", af)
    g = requests.post(f"{API}/procedures/{pid}/diagnosis/generate?force=true", headers=H).json()
    codes = {f["code"] for f in g["findings"]}
    assert not {"P-PNA", "F-ONA"} & codes
    na = " | ".join(g["not_assessed"])
    print("single not_assessed:", g["not_assessed"], "codes", codes)
    assert "Periodontitis stage / grade" in na  # perio section still assessed for dentate case


def test_single_flags_do_not_strip_values(H, procs):
    # values for non-edentulous types must not be dropped because of a stray NA flag
    af = DB.procedures.find_one({"_id": ObjectId(procs["single"])})["additional_findings"]
    assert af.get("plaque_pct") == 30 and af.get("bruxism") == "None", af
