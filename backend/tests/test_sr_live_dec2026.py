"""Dec 2026 — Systematic Review: LIVE literature APIs (opt-in; needs internet).

    cd backend && SR_LIVE=1 MONGO_URL=mongodb://x DB_NAME=t python -m pytest tests/test_sr_live_dec2026.py -q

Runs the real search route against PubMed, Europe PMC, OpenAlex and ClinicalTrials.gov with the
worked example's strategy (platform switching vs matching, marginal bone loss), then de-duplicates
across the sources and checks the known trials are found.
"""
import os

import pytest
from bson import ObjectId
from fastapi import FastAPI, Header
from fastapi.testclient import TestClient
from mongomock_motor import AsyncMongoMockClient

import sr_routes

pytestmark = pytest.mark.skipif(os.environ.get("SR_LIVE") != "1", reason="set SR_LIVE=1 to call the real literature APIs")

UID = str(ObjectId())
BLOCKS = [
    {"name": "Platform switching", "terms": [{"text": "platform switching"}, {"text": "platform-switched"}, {"text": "platform switch"}]},
    {"name": "Bone", "terms": [{"text": "marginal bone"}, {"text": "crestal bone"}, {"text": "Alveolar Bone Loss", "type": "mesh"}]},
    {"name": "Trial", "terms": [{"text": "randomized"}, {"text": "randomised"}, {"text": "controlled trial"}]},
]


def test_live_search_and_dedup():
    db = AsyncMongoMockClient()["t"]

    async def cu(x_user: str = Header("pi")):
        return {"_id": UID, "role": "student", "name": "Live PI", "org_id": "orgLive", "is_super_admin": False}

    app = FastAPI()
    app.include_router(sr_routes.build_router(db, cu, None), prefix="/api")
    c = TestClient(app)
    rv = c.post("/api/research/reviews", json={"title": "Live PS vs PM", "code": "SR-LIVE", "question": "In partially edentulous adults, do platform-switched abutments compared with platform-matched abutments reduce marginal bone loss?", "use_suggestion": True}).json()
    rid = rv["id"]
    assert c.put(f"/api/research/reviews/{rid}/search", json={"blocks": BLOCKS, "design_filter": "none"}).status_code == 200
    found = {}
    for src in ("pubmed", "europepmc", "openalex", "ctgov"):
        r = c.post(f"/api/research/reviews/{rid}/search/run", json={"source": src, "cap": 300})
        assert r.status_code == 200, f"{src}: {r.text}"
        found[src] = r.json()
        assert found[src]["n_imported"] > 0, src
    recs = c.get(f"/api/research/reviews/{rid}/records?limit=200").json()
    titles = " ".join(r["title"].lower() for r in recs["records"])
    total = recs["total"]
    d = c.get(f"/api/research/reviews/{rid}/dedup").json()
    assert d["clusters"], "the same trials should be found in more than one source"
    res = c.post(f"/api/research/reviews/{rid}/dedup/resolve", json={"clusters": [{"ids": cl["ids"], "primary_id": cl["primary_id"], "action": "merge"} for cl in d["clusters"]]}).json()
    after = c.get(f"/api/research/reviews/{rid}/records?limit=1").json()["total"]
    assert after == total - res["removed"]
    pubmed_recs = c.get(f"/api/research/reviews/{rid}/records?source=pubmed&limit=500").json()["records"]
    pmids = {r.get("pmid") for r in pubmed_recs}
    assert "31025365" in pmids  # Messias 2019 (PS vs PM, 5-year RCT)
    print({k: (v["n_found"], v["n_imported"]) for k, v in found.items()}, "duplicates removed:", res["removed"], "unique:", after)
