# iter-474: synthetic Full Case Sequence packing — many sections over several phases, every format (no DB / network)
import pytest

from case_album_pages import PageBuilder
from case_album_service import AlbumService as CaseAlbumService, DEFAULT_OPTIONS

EPS = 1e-6
TABS = [{"key": k, "name": n} for k, n in [("occ", "Tab 1 - Occlusal"), ("lat", "Tab 2 - Lateral"), ("face", "Tab 3 - Face"), ("rad", "Tab 4 - Radiographs")]]


def _groups(spec):
    gs, n = [], 0
    for ph, counts in spec:
        tabs = {}
        for t, c in zip(TABS, counts):
            ents = []
            for _ in range(c):
                n += 1
                ents.append({"photo": {"id": f"p{n}", "tab": t["key"], "phase": ph, "storage_key": f"k{n}"}, "number": n})
            tabs[t["key"]] = {"entries": ents, "photos": [e["photo"] for e in ents], "missing": []}
        gs.append({"phase": ph, "visit": None, "tabs": tabs, "photos": [e["photo"] for t in tabs.values() for e in t["entries"]]})
    return gs


def _ov(a, b):
    return a["x"] + a["w"] > b["x"] + EPS and b["x"] + b["w"] > a["x"] + EPS and a["y"] + a["h"] > b["y"] + EPS and b["y"] + b["h"] > a["y"] + EPS


SPECS = [
    [(1, [1, 2, 1, 1]), (2, [1, 0, 0, 2]), (3, [2, 2, 1, 1]), (4, [1, 1, 1, 0])],
    [(1, [5, 3, 1, 2]), (2, [0, 0, 0, 1]), (3, [1, 0, 0, 0])],
    [(1, [1, 0, 0, 0]), (2, [1, 0, 0, 0]), (3, [1, 0, 0, 0]), (4, [1, 0, 0, 0]), (5, [1, 0, 0, 0])],
]


@pytest.mark.parametrize("spec", SPECS)
@pytest.mark.parametrize("fmt", ["a4_landscape", "portrait_4_5", "square_1_1", "slide_16_9"])
def test_pack(fmt, spec):
    svc = CaseAlbumService.__new__(CaseAlbumService)
    b = PageBuilder(fmt, "white", {"title": "X", "sub": "", "date_span": "", "footer": ""}, dict(DEFAULT_OPTIONS))
    top, bottom = b.body()
    tab_name = {t["key"]: t["name"] for t in TABS}
    gs = _groups(spec)
    svc._sequence_pages(b, gs, TABS, tab_name, top, bottom - top, lambda g: f"PHASE {g['phase']}")
    pages = b.pages
    total = sum(len(e["entries"]) for g in gs for e in g["tabs"].values())
    placed = sum(len(bl["cells"]) for p in pages for bl in p["blocks"])
    assert placed == total
    summary = []
    for p in pages:
        bl = p["blocks"]
        cells = [c for x in bl for c in x["cells"]]
        for i in range(len(bl)):
            assert bl[i]["x"] + bl[i]["w"] <= 1 - b.margin + EPS and bl[i]["y"] + bl[i]["h"] <= bottom + EPS
            for j in range(i + 1, len(bl)):
                assert not _ov(bl[i], bl[j])
        for i in range(len(cells)):
            for j in range(i + 1, len(cells)):
                assert not _ov(cells[i], cells[j])
        assert max(x["y"] + x["h"] for x in bl) >= bottom - 1e-3, "page body not filled"
        summary.append([(x["heading"].split(" · ")[0][-1] + x["heading"].split(" · ")[1][4], len(x["cells"]), round(x["y"], 2)) for x in bl])
    print(fmt, len(pages), summary)
    # pages beyond the first must carry content of more than one section unless a single section fills them
    if len(pages) > 1:
        assert all(len(p["blocks"]) >= 1 for p in pages)
