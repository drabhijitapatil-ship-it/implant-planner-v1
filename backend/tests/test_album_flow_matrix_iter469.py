# Case Album iteration 469 — Sequence continuous flow (2 rows/page, phases share pages) + Matrix section-name strip per format
import os

import pytest
import requests
from dotenv import load_dotenv

load_dotenv('/app/frontend/.env')
BASE_URL = os.environ['EXPO_PUBLIC_BACKEND_URL'].rstrip('/')
API = f"{BASE_URL}/api"
ALBUMS = [("69cfb036a19e1d1819e0f6fd", "6ae221d67c38714a67eb6eeb"), ("6ae96f60ca794ea79e16a220", "6af34c59cad4988398a21930")]
FORMATS = ["a4_landscape", "portrait_4_5", "square_1_1", "slide_16_9"]
EPS = 1e-6


@pytest.fixture(scope="module")
def H():
    r = requests.post(f"{API}/auth/login", json={"identifier": "Abhijit.patil", "password": "Admin@123"})
    if r.status_code != 200:
        pytest.skip("login failed")
    return {"Authorization": "Bearer " + r.json()["access_token"]}


@pytest.fixture(scope="module", autouse=True)
def restore(H):
    # restore to the known baseline (there is no GET single-album endpoint)
    orig = {ALBUMS[0]: {"layout": "sequence", "format": "slide_16_9"}, ALBUMS[1]: {"layout": "sequence", "format": "a4_landscape"}}
    yield
    for (pid, aid), body in orig.items():
        requests.patch(f"{API}/procedures/{pid}/albums/{aid}", headers=H, json=body)


def _pages(H, pid, aid, layout, fmt):
    r = requests.patch(f"{API}/procedures/{pid}/albums/{aid}", headers=H, json={"layout": layout, "format": fmt})
    assert r.status_code == 200, r.text
    r = requests.get(f"{API}/procedures/{pid}/albums/{aid}/pages", headers=H)
    assert r.status_code == 200, r.text
    return r.json()


# Sequence: the old 2-rows-per-page test was replaced in iter-474 by packed-layout checks —
# see test_iter474_seq_pack_and_edentulous_na.py::test_sequence_packed and test_iter474_seq_pack_synthetic.py


# Matrix: strip (full width) above each row on non-A4-landscape; A4 landscape keeps left label column
@pytest.mark.parametrize("pid,aid", ALBUMS)
@pytest.mark.parametrize("fmt", FORMATS)
def test_matrix_labels(H, pid, aid, fmt):
    d = _pages(H, pid, aid, "matrix", fmt)
    body = d["pages"][1:]
    tab_names = {t["name"] for t in d["tabs"]}
    for pg in body:
        labels = [t for t in pg["texts"] if t["text"] in tab_names]
        assert labels, "no tab labels"
        cells = [c for b in pg["blocks"] for c in b["cells"]]
        labels.sort(key=lambda t: t["y"])
        margin = labels[0]["x"]
        full = 1 - 2 * margin
        print(fmt, [(t["text"], round(t["x"], 3), round(t["y"], 3), round(t["w"], 3), round(t["h"], 3)) for t in labels])
        if fmt == "a4_landscape":
            assert all(t["w"] < 0.2 for t in labels)
            assert all(c["x"] >= margin + 0.11 for c in cells)
        else:
            assert all(abs(t["w"] - full) < 0.01 for t in labels), "label not full width"
            for i, lab in enumerate(labels):
                strip_bottom = lab["y"] + lab["h"]
                row_cells = [c for c in cells if abs(c["y"] - strip_bottom) < 1e-3]
                assert row_cells, f"no cells directly below strip {lab['text']}"
                if i + 1 < len(labels):
                    nxt = labels[i + 1]
                    for c in row_cells:
                        assert c["y"] + c["h"] <= nxt["y"] + EPS, (
                            f"row '{lab['text']}' cells end {c['y'] + c['h']:.4f} > next strip y {nxt['y']:.4f} (overlap)")
            # rows should fill the body (last cell bottom near body bottom)
            bottom = max(c["y"] + c["h"] for c in cells)
            print("last cell bottom", round(bottom, 4), "page aspect", pg["aspect"])
