"""Dec 2026 — Systematic Review & Meta-analysis: the full workflow through the HTTP API.

Runs in-process against mongomock with mocked literature APIs (no network, no server):
    cd backend && MONGO_URL=mongodb://x DB_NAME=t python -m pytest tests/test_sr_api_dec2026.py -q

Covers every stage end to end — protocol + assistant + lock rules, members and cross-centre
rules, search (live connector, guided, file import, citation chasing), de-duplication,
screening (single, dual, AI second screener, blinding, adjudication, licensed-content AI rule),
full text, studies, dual extraction + consensus, conversions, Implanr data pooling, RoB,
analyses (random / HKSJ / subgroup / meta-regression / sensitivity), GRADE, PRISMA, AMSTAR,
exports, the Word report, and the institutional access policy (vault, isolation, vendor gate,
quotas, revoke, usage log).
"""
import io
import json
import zipfile

import httpx
import pytest
from bson import ObjectId
from fastapi import FastAPI, Header, HTTPException
from fastapi.testclient import TestClient
from mongomock_motor import AsyncMongoMockClient

import sr_routes

ORG_A, ORG_B = "orgA", "orgB"
USERS = {
    "pi": {"role": "student", "name": "Dr PI Student", "org_id": ORG_A},
    "rev2": {"role": "supervisor", "name": "Dr Second Reviewer", "org_id": ORG_A},
    "guide": {"role": "supervisor", "name": "Dr Guide", "org_id": ORG_A},
    "adj": {"role": "supervisor", "name": "Dr Adjudicator", "org_id": ORG_A},
    "admin": {"role": "administrator", "name": "College Admin", "org_id": ORG_A},
    "outsider": {"role": "student", "name": "Other Student", "org_id": ORG_A},
    "remote": {"role": "supervisor", "name": "Dr Other College", "org_id": ORG_B},
    "adminB": {"role": "administrator", "name": "Admin B", "org_id": ORG_B},
    "nurse": {"role": "nurse", "name": "Nurse", "org_id": ORG_A},
    "super": {"role": "administrator", "name": "Implanr Super", "org_id": None, "is_super_admin": True},
}
IDS = {k: str(ObjectId()) for k in USERS}

RIS_SCOPUS = """TY  - JOUR
TI  - Platform switching and marginal bone-level alterations: the results of a randomized-controlled trial
AU  - Canullo, Luigi
PY  - 2010
JO  - Clinical Oral Implants Research
DO  - 10.1111/j.1600-0501.2009.01867.x
AB  - Licensed abstract text from Scopus about platform switching and bone loss.
ER  -

TY  - JOUR
TI  - A 6-Year Randomized Controlled Trial on Different Implant Designs in Maxillary Overdenture Patients
AU  - Matthijs, Stefan
PY  - 2025
JO  - Clin Implant Dent Relat Res
DO  - 10.1111/cid.70069
AB  - Each patient received 4 different implants; the extent of platform switch was identical.
ER  -
"""


def _pubmed_handler(req: httpx.Request):
    if "esearch" in req.url.path:
        return httpx.Response(200, json={"esearchresult": {"count": "4", "idlist": ["20070752", "35637753", "31025365", "36725016"]}})
    if "efetch" in req.url.path:
        arts = []
        data = {
            "20070752": ("Platform switching and marginal bone-level alterations: the results of a randomized-controlled trial", "Canullo", "Luigi", "2010", "10.1111/j.1600-0501.2009.01867.x",
                         "This randomized-controlled trial aimed to evaluate marginal bone level alterations at implants restored according to the platform-switching concept."),
            "35637753": ("Analysis of Biomarkers and Marginal Bone Loss in Platform-Switched and Nonplatform-Switched Implants: A Randomized Clinical Trial", "Kocak-Oztug", "Necla", "2022", "10.1155/2022/2603287",
                         "MBL change was lower in the PS group than in the NPS group at 12 months."),
            "31025365": ("Peri-implant marginal bone loss reduction with platform-switching components: 5-Year post-loading results of an equivalence randomized clinical trial", "Messias", "Ana", "2019", "10.1111/jcpe.13119",
                         "Implants restored with platform-switching (PS) or platform-matching (PM) abutments."),
            "36725016": ("Marginal bone changes around platform-switched conical connection implants placed 1 or 2 mm subcrestally", "Stacchi", "Claudio", "2023", "10.1111/cid.13186",
                         "Each patient received two platform-switched implants with conical connection."),
        }
        for pid in req.url.params["id"].split(","):
            t, ln, fn, yr, doi, ab = data[pid]
            arts.append(f"<PubmedArticle><MedlineCitation><PMID>{pid}</PMID><Article><ArticleTitle>{t}</ArticleTitle><Abstract><AbstractText>{ab}</AbstractText></Abstract>"
                        f"<AuthorList><Author><LastName>{ln}</LastName><ForeName>{fn}</ForeName></Author></AuthorList><Journal><Title>J</Title><JournalIssue><PubDate><Year>{yr}</Year></PubDate></JournalIssue></Journal></Article></MedlineCitation>"
                        f"<PubmedData><ArticleIdList><ArticleId IdType=\"doi\">{doi}</ArticleId></ArticleIdList></PubmedData></PubmedArticle>")
        return httpx.Response(200, text="<PubmedArticleSet>" + "".join(arts) + "</PubmedArticleSet>")
    if "elsevier" in req.url.host:
        if req.headers.get("X-ELS-APIKey") != "SCOPUS-KEY-ORG-A-123456":
            return httpx.Response(401)
        return httpx.Response(200, json={"search-results": {"opensearch:totalResults": "1", "entry": [{"dc:title": "Scopus-only record on platform switching", "prism:doi": "10.9999/scopus.1", "prism:coverDate": "2018-05-01", "author": [{"authname": "Lee K."}], "dc:description": "Licensed abstract."}]}})
    if "openalex" in req.url.host:
        if "doi:" in req.url.params.get("filter", ""):
            return httpx.Response(200, json={"meta": {"count": 1}, "results": [{"id": "https://openalex.org/W1", "referenced_works": ["https://openalex.org/W9"]}]})
        return httpx.Response(200, json={"meta": {"count": 1, "next_cursor": None}, "results": [{"id": "https://openalex.org/W9", "title": "Reference found by citation chasing", "publication_year": 2008, "doi": "https://doi.org/10.5555/ref.9"}]})
    if "unpaywall" in req.url.host:
        return httpx.Response(200, json={"best_oa_location": {"url_for_pdf": "https://oa.example.org/paper.pdf", "version": "acceptedVersion"}})
    return httpx.Response(404)


AI_CALLS = []


async def fake_ai(system: str, prompt: str) -> str:
    AI_CALLS.append(prompt)
    lines = [l for l in prompt.splitlines() if l.startswith("- id=")]
    comp = next(l.split("id=")[1].split(" ")[0] for l in lines if "[include · Comparator]" in l)
    for quote in ("identical", "two platform-switched implants"):
        if quote in prompt:
            # an include criterion fails, with a verbatim quote from the abstract → exclude
            return json.dumps({"criteria": [{"id": comp, "result": "fail", "quote": quote}], "decision": "exclude"})
    # nothing decisive → every criterion unclear → "maybe" (goes on to full text)
    return "```json\n" + json.dumps({"criteria": [], "decision": "maybe"}) + "\n```"


async def fake_dashboard(study_id, group_by, user):
    if user["_id"] != IDS["pi"]:
        raise HTTPException(status_code=403, detail="not a member")
    return {"flow": {"enrolled": 40, "patients": 25}, "clustered_warning": True,
            "results": [{"key": "cbl_mean", "label": "CBL", "timepoints": [{"timepoint_key": "m12", "label": "12 months", "n": 40,
                                                                             "stats": {"n": 40, "mean": 0.5, "sd": 0.3},
                                                                             "by_group": {"1": {"n": 20, "mean": 0.4, "sd": 0.25}, "0": {"n": 20, "mean": 0.62, "sd": 0.3}}}]}]}


@pytest.fixture
def env(tmp_path, monkeypatch):
    monkeypatch.setenv("SR_ACCESS_MASTER_KEY", "test-master-key-for-sr-access-vault-000000")
    db = AsyncMongoMockClient()["t"]
    import asyncio

    async def seed():
        for k, u in USERS.items():
            await db.users.insert_one({"_id": ObjectId(IDS[k]), **{x: y for x, y in u.items() if x != "is_super_admin"}})
    asyncio.run(seed())

    async def current_user(x_user: str = Header(...)):
        u = dict(USERS[x_user])
        u["_id"] = IDS[x_user]
        u.setdefault("is_super_admin", False)
        return u

    async def from_token(token):
        for k in USERS:
            if token == f"tok-{k}":
                return {**USERS[k], "_id": IDS[k], "is_super_admin": USERS[k].get("is_super_admin", False)}
        return None

    app = FastAPI()
    app.include_router(sr_routes.build_router(db, current_user, from_token, ai_fn=fake_ai, uploads_dir=tmp_path, secret="s",
                                              dashboard_fn=fake_dashboard, transport=httpx.MockTransport(_pubmed_handler)), prefix="/api")
    client = TestClient(app)

    def call(method, path, who="pi", **kw):
        r = client.request(method, "/api" + path, headers={"X-User": who}, **kw)
        return r
    return db, call, client


def ok(r, code=200):
    assert r.status_code == code, f"{r.status_code}: {r.text[:500]}"
    return r.json() if r.headers.get("content-type", "").startswith("application/json") else r


QUESTION = "In partially edentulous adults, do platform-switched abutments compared with platform-matched abutments reduce marginal bone loss?"


def _make_review(call, dissertation=False):
    body = {"title": "Platform switching vs matching — MBL", "code": "SR-PS-MBL" if not dissertation else "SR-DISS", "question": QUESTION,
            "review_type": "intervention", "use_suggestion": True, "is_dissertation": dissertation}
    if dissertation:
        body["guide_user_id"] = IDS["guide"]
    return ok(call("POST", "/research/reviews", json=body))


def _complete_protocol(call, rv):
    p = rv["protocol"]
    p["outcomes"][0].update({"timepoint": "12 months after loading", "reference_point": "implant shoulder", "baseline": "loading", "mcid": 0.2})
    p["registration"] = {"registry": "PROSPERO", "id": "CRD42026000001"}
    p["planned_sources"] = ["pubmed", "scopus", "cochrane", "scholar", "ctgov"]
    p["elements"]["S"]["notes"] = "RCTs only: the question is about an intervention effect."
    p["coi_statement"] = "None"
    p["funding_statement"] = "None"
    p["subgroups"] = [{"field": "loading_protocol", "label": "Loading protocol"}]
    return ok(call("PUT", f"/research/reviews/{rv['id']}", json={"protocol": p}))


BLOCKS = [
    {"name": "Platform switching", "element": "I", "terms": [{"text": "platform switching"}, {"text": "platform-switched"}, {"text": "platform switch"}, {"text": "Dental Implant-Abutment Design", "type": "mesh"}]},
    {"name": "Platform matching", "element": "C", "terms": [{"text": "platform-matched"}, {"text": "platform matching"}, {"text": "matched"}]},
    {"name": "Marginal bone", "element": "O", "terms": [{"text": "marginal bone loss"}, {"text": "marginal bone"}, {"text": "Alveolar Bone Loss", "type": "mesh"}]},
]


# ============================================================================ tests
def test_access_control_and_protocol(env):
    db, call, _ = env
    rv = _make_review(call)
    rid = rv["id"]
    assert rv["my_roles"] == ["pi"] and rv["status"] == "protocol"
    assert any(c["id"] == "not_registered" for c in rv["checks"])
    assert any("reference point" in c["message"] for c in rv["checks"])
    ok(call("GET", f"/research/reviews/{rid}", who="outsider"), 403)
    ok(call("GET", f"/research/reviews/{rid}", who="nurse"), 403)
    obs = ok(call("GET", f"/research/reviews/{rid}", who="admin"))
    assert obs["my_roles"] == ["observer"]
    ok(call("PUT", f"/research/reviews/{rid}", who="admin", json={"title": "x"}), 403)  # observers are read-only
    ok(call("GET", f"/research/reviews/{rid}", who="adminB"), 403)  # other institution's admin
    # assistant
    sug = ok(call("POST", f"/research/reviews/{rid}/protocol/suggest", json={"use_ai": False}))
    assert sug["source"] == "rules" and sug["draft"]["elements"]["I"]["include"]
    # lock rules
    r = call("POST", f"/research/reviews/{rid}/protocol/lock")
    assert r.status_code == 400 and "registration" in r.text.lower() or "Fix these" in r.text
    rv = _complete_protocol(call, rv)
    assert not [c for c in rv["checks"] if c["severity"] == "error"]
    locked = ok(call("POST", f"/research/reviews/{rid}/protocol/lock"))
    assert locked["protocol_locked_at"] and locked["status"] == "searching"
    # after lock, changes need a deviation reason
    p = locked["protocol"]
    p["limits"]["year_from"] = 2005
    ok(call("PUT", f"/research/reviews/{rid}", json={"protocol": p}), 400)
    dev = ok(call("PUT", f"/research/reviews/{rid}", json={"protocol": p, "deviation_reason": "Platform switching was introduced in 2006; earlier records are irrelevant."}))
    assert dev["deviations"][0]["changes"] == ["Limits changed"]
    ok(call("DELETE", f"/research/reviews/{rid}"), 400)  # locked reviews cannot be deleted


def test_dissertation_rules_and_members(env):
    db, call, _ = env
    rv = _make_review(call, dissertation=True)
    rid = rv["id"]
    assert rv["screening"]["mode"] == "dual" and rv["extraction_settings"]["dual"]
    assert "guide" in [m["role"] for m in rv["members"]]
    ok(call("PUT", f"/research/reviews/{rid}/screening/config", json={"mode": "single"}), 400)
    ok(call("PUT", f"/research/reviews/{rid}/screening/config", json={"mode": "dual", "ai_second_screener": True}), 400)
    rv = _complete_protocol(call, rv)
    ok(call("POST", f"/research/reviews/{rid}/protocol/lock"), 400)  # guide approval missing
    ok(call("POST", f"/research/reviews/{rid}/protocol/approve", who="rev2", json={"approved": True}), 403)
    ok(call("POST", f"/research/reviews/{rid}/protocol/approve", who="guide", json={"approved": True, "comment": "Good"}))
    ok(call("POST", f"/research/reviews/{rid}/protocol/lock"))
    # members: cross-centre needs an agreement
    ok(call("POST", f"/research/reviews/{rid}/members", json={"user_id": IDS["remote"], "role": "reviewer"}), 403)
    import asyncio
    asyncio.run(db.research_mc_agreements.insert_one({"active": True, "org_ids": [ORG_A, ORG_B]}))
    ok(call("POST", f"/research/reviews/{rid}/members", json={"user_id": IDS["remote"], "role": "reviewer"}))
    ok(call("POST", f"/research/reviews/{rid}/members", json={"user_id": IDS["nurse"], "role": "reviewer"}), 400)
    users = ok(call("GET", f"/research/reviews/{rid}/users"))
    assert any(u["id"] == IDS["remote"] and not u["same_institution"] for u in users)


def test_full_workflow(env):
    db, call, client = env
    rv = _make_review(call)
    rid = rv["id"]
    rv = _complete_protocol(call, rv)
    ok(call("POST", f"/research/reviews/{rid}/protocol/lock"))
    for who, role in (("rev2", "reviewer"), ("adj", "adjudicator")):
        ok(call("POST", f"/research/reviews/{rid}/members", json={"user_id": IDS[who], "role": role}))

    # ---------------- search
    s = ok(call("PUT", f"/research/reviews/{rid}/search", json={"blocks": BLOCKS, "design_filter": "cochrane_hsss"}))
    assert "[tiab]" in s["translations"]["pubmed"]["query"] and "TITLE-ABS-KEY" in s["translations"]["scopus"]["query"]
    assert s["routes"]["pubmed"]["route"] == "api_open" and s["routes"]["scopus"]["route"] == "guided"
    assert all(i["auto_ok"] for i in s["press"]["auto"] if i["key"] in ("translation", "boolean", "subject_headings"))
    ok(call("POST", f"/research/reviews/{rid}/search/press", json={"key": "translation", "ok": True}))
    run = ok(call("POST", f"/research/reviews/{rid}/search/run", json={"source": "pubmed"}))
    assert run["n_imported"] == 4 and run["route"] == "api_open"
    ok(call("POST", f"/research/reviews/{rid}/search/run", json={"source": "scopus"}), 400)  # guided only without an institution key
    g = ok(call("POST", f"/research/reviews/{rid}/search/guided", json={"source": "scholar"}))
    assert g["url"].startswith("https://scholar.google.com/scholar?q=") and any("Scholar" in w for w in g["warnings"])
    imp = ok(call("POST", f"/research/reviews/{rid}/search/import", data={"source": "scopus", "hits_reported": "57"},
                  files={"file": ("scopus.ris", RIS_SCOPUS.encode(), "application/x-research-info-systems")}))
    assert imp["n_imported"] == 2 and imp["n_found"] == 57 and imp["format"] == "ris"
    ok(call("POST", f"/research/reviews/{rid}/search/import", data={"source": "pubmed"}, files={"file": ("x.txt", b"hello", "text/plain")}), 400)

    # ---------------- de-duplication (Canullo is in PubMed and Scopus)
    d = ok(call("GET", f"/research/reviews/{rid}/dedup"))
    assert len(d["clusters"]) == 1 and d["clusters"][0]["exact"] and d["unique_records"] == 6
    cl = d["clusters"][0]
    pubmed_copy = next(x["id"] for x in cl["records"] if x["source"] == "pubmed")
    ok(call("POST", f"/research/reviews/{rid}/dedup/resolve", json={"ids": cl["ids"], "primary_id": pubmed_copy, "action": "merge"}))
    assert ok(call("GET", f"/research/reviews/{rid}/dedup"))["clusters"] == []
    recs = ok(call("GET", f"/research/reviews/{rid}/records?limit=100"))
    assert recs["total"] == 5
    by_title = {r["title"][:20]: r for r in recs["records"]}
    canullo = next(r for r in recs["records"] if r["title"].startswith("Platform switching and marginal"))
    assert sorted(canullo["also_in"]) == ["pubmed", "scopus"]
    matthijs = next(r for r in recs["records"] if "Overdenture" in r["title"])
    assert matthijs["licensed_org_id"] == ORG_A and matthijs["ai_allowed"] is False

    # ---------------- screening config: dual + AI second screener (PI only)
    ok(call("PUT", f"/research/reviews/{rid}/screening/config", who="rev2", json={"mode": "dual"}), 403)
    cfg = ok(call("PUT", f"/research/reviews/{rid}/screening/config", json={"mode": "dual", "ai_second_screener": True, "blind": True,
                                                                           "exclusion_reasons": [{"text": "Not a comparison of PS vs PM"}],
                                                                           "stopping_rule": {"type": "consecutive_irrelevant", "value": 50}}))
    other_reason = cfg["exclusion_reasons"][0]["id"]
    crit = ok(call("GET", f"/research/reviews/{rid}"))["criteria"]
    comp_crit = next(c["id"] for c in crit if c["element"] == "C" and c["kind"] == "include")

    # AI pass: licensed Scopus-only record is skipped; Stacchi excluded by AI with a verified quote
    ai = ok(call("POST", f"/research/reviews/{rid}/screening/ai-run", json={"stage": "ta", "limit": 10}))
    assert ai["engine"] == "ai" and ai["skipped_licensed"] == 1 and ai["assessed"] == 4
    stacchi = next(r for r in ok(call("GET", f"/research/reviews/{rid}/records?limit=100"))["records"] if r["title"].startswith("Marginal bone changes"))
    # blind: the PI reviewer cannot see the AI's call before deciding? PI is exempt — use rev2's view
    rev2_view = ok(call("GET", f"/research/reviews/{rid}/records/{stacchi['id']}", who="rev2"))
    assert rev2_view["ai"]["ta"] == {"hidden": True} and rev2_view["decisions"]["ta"] == []
    assert stacchi["ai"]["ta"]["decision"] == "exclude" and stacchi["ai"]["ta"]["criteria"][0]["verified"]

    queue = ok(call("GET", f"/research/reviews/{rid}/screening/queue?stage=ta", who="rev2"))
    assert queue["remaining"] == 5 and all(r.get("priority_score") is not None for r in queue["records"])

    def decide(rec_id, decision, who="pi", stage="ta", cid=None, code=200):
        return ok(call("POST", f"/research/reviews/{rid}/records/{rec_id}/decision", who=who, json={"stage": stage, "decision": decision, "criterion_id": cid}), code)

    ids = {r["title"][:25]: r["id"] for r in ok(call("GET", f"/research/reviews/{rid}/records?limit=100"))["records"]}
    can_id = next(v for k, v in ids.items() if k.startswith("Platform switching and"))
    koc_id = next(v for k, v in ids.items() if k.startswith("Analysis of Biomarkers"))
    mes_id = next(v for k, v in ids.items() if k.startswith("Peri-implant marginal"))
    sta_id = next(v for k, v in ids.items() if k.startswith("Marginal bone changes"))
    mat_id = next(v for k, v in ids.items() if k.startswith("A 6-Year"))

    # Stacchi: human agrees with AI → excluded (AI counted as second screener)
    st = decide(sta_id, "exclude", cid=comp_crit)["status"]
    assert st["ta"] == "excluded"
    # Canullo/Kocak/Messias: AI said maybe (= in) + human include → included
    for rid_ in (can_id, koc_id, mes_id):
        assert decide(rid_, "include")["status"]["ta"] == "included"
    # Matthijs: AI was not allowed (licensed abstract) → needs a human second reviewer; disagreement → conflict
    assert decide(mat_id, "include")["status"]["ta"] == "awaiting_second"
    assert decide(mat_id, "exclude", who="rev2", cid=comp_crit)["status"]["ta"] == "conflict"
    conf = ok(call("GET", f"/research/reviews/{rid}/screening/conflicts", who="adj"))
    assert [r["id"] for r in conf["records"]] == [mat_id]
    ok(call("POST", f"/research/reviews/{rid}/records/{mat_id}/adjudicate", who="rev2", json={"stage": "ta", "decision": "exclude"}), 403)
    assert ok(call("POST", f"/research/reviews/{rid}/records/{mat_id}/adjudicate", who="adj", json={"stage": "ta", "decision": "include"}))["status"]["ta"] == "included"
    decide(sta_id, "include", code=400)  # changing a resolved decision needs a reason
    decide(sta_id, "maybe", who="outsider", code=403)
    decide(sta_id, "exclude", cid="not-a-reason", code=400)
    assert other_reason

    stats = ok(call("GET", f"/research/reviews/{rid}/screening/stats"))
    assert stats["ta"]["included"] == 4 and stats["ta"]["excluded"] == 1 and stats["ta"]["conflict"] == 0
    assert stats["ta"]["kappa_human_ai"]["n"] == 4 and stats["ta"]["kappa_reviewers"]["n"] == 1
    assert stats["ta"]["stopping"]["type"] == "consecutive_irrelevant" and not stats["ta"]["stopping"]["met"]

    # ---------------- full text
    pdf = b"%PDF-1.4\n%test\n"
    info = ok(call("POST", f"/research/reviews/{rid}/records/{can_id}/fulltext", files={"file": ("c.pdf", pdf, "application/pdf")}))
    assert info["status"] == "retrieved"
    ok(call("POST", f"/research/reviews/{rid}/records/{can_id}/fulltext", files={"file": ("c.pdf", b"not a pdf", "application/pdf")}), 400)
    got = client.get(f"/api/research/reviews/{rid}/records/{can_id}/fulltext?token=tok-pi")
    assert got.status_code == 200 and got.content == pdf
    assert client.get(f"/api/research/reviews/{rid}/records/{can_id}/fulltext?token=tok-outsider").status_code == 403
    oa = ok(call("GET", f"/research/reviews/{rid}/records/{can_id}/oa"))
    assert any("Unpaywall" in l["label"] for l in oa["links"])
    ok(call("PUT", f"/research/reviews/{rid}/records/{mat_id}/retrieval", json={"status": "not_retrieved"}), 400)

    # full-text decisions: exclusion needs a reason; dual again
    decide(sta_id, "include", stage="ft", code=400)  # not included at TA
    decide(mat_id, "exclude", stage="ft", code=400)  # no reason
    for rec in (can_id, koc_id, mes_id):
        decide(rec, "include", stage="ft")
        assert decide(rec, "include", stage="ft", who="rev2")["status"]["ft"] == "included"
    decide(mat_id, "exclude", stage="ft", cid=comp_crit)
    assert decide(mat_id, "exclude", stage="ft", who="rev2", cid=comp_crit)["status"]["ft"] == "excluded"

    # citation chasing (other methods)
    cit = ok(call("POST", f"/research/reviews/{rid}/search/citations", json={"direction": "backward"}))
    assert cit["n_imported"] == 1

    # ---------------- PRISMA
    pr = ok(call("GET", f"/research/reviews/{rid}/prisma"))
    c = pr["counts"]
    assert c["identified"]["databases"] == {"PubMed / MEDLINE": 4, "Scopus": 2}
    assert c["removed_before_screening"]["duplicates"] == 1 and c["screened"] == 5 and c["excluded_ta"] == 1
    assert c["assessed"] == 4 and c["excluded_ft"] == 1 and c["included_reports"] == 3
    assert list(c["excluded_ft_reasons"].values()) == [1]
    assert pr["svg"].startswith("<svg") and len(pr["checklist"]) == 42

    # ---------------- studies + extraction (dual)
    form = ok(call("PUT", f"/research/reviews/{rid}/extraction/form", json={"fields": None, "dual": True}))
    assert any(f["key"] == "unit_of_analysis" for f in form["fields"])
    sync = ok(call("POST", f"/research/reviews/{rid}/studies/sync"))
    assert sync["created"] == 3
    studies = {s["label"]: s for s in sync["studies"]}
    assert set(studies) == {"Canullo 2010", "Kocak-Oztug 2022", "Messias 2019"}
    oid = rv["protocol"]["outcomes"][0]["id"]

    def extract(label, who, values, data, code=200):
        return ok(call("PUT", f"/research/reviews/{rid}/studies/{studies[label]['id']}/extraction", who=who,
                       json={"values": values, "outcome_data": data}), code)

    can_vals = {"design": "Parallel RCT", "n_patients": 31, "n_implants": 69, "unit_of_analysis": "Implant", "follow_up_months": 21, "funding": "None", "loading_protocol": "Conventional"}
    can_data = [{"outcome_id": oid, "timepoint_months": 21, "intervention": {"label": "PS (combined)", "mean": 0.7856, "sd": 0.4004, "n": 52},
                 "comparator": {"label": "PM", "mean": 1.49, "sd": 0.54, "n": 17}, "pin": {"page": "118", "location": "Table 2"}}]
    extract("Canullo 2010", "pi", can_vals, can_data)
    first = ok(call("GET", f"/research/reviews/{rid}/studies/{studies['Canullo 2010']['id']}/extraction", who="rev2"))
    assert first["others"] == {IDS["pi"]: {"hidden": True}}  # dual extraction is blind until you have extracted
    alt = [dict(can_data[0], comparator={"label": "PM", "mean": 1.49, "sd": 0.45, "n": 17})]
    ex = extract("Canullo 2010", "rev2", can_vals, alt)
    assert ex["discrepancies"] and any("comparator.sd" in d["field"] for d in ex["discrepancies"])
    ok(call("POST", f"/research/reviews/{rid}/studies/{studies['Canullo 2010']['id']}/extraction/consensus", json={"values": can_vals, "outcome_data": can_data}))
    for label, vals, data in (
        ("Kocak-Oztug 2022", {"design": "Parallel RCT", "n_patients": 27, "n_implants": 94, "unit_of_analysis": "Implant", "funding": "Academic", "loading_protocol": "Conventional"},
         [{"outcome_id": oid, "timepoint_months": 12, "intervention": {"mean": 0.51, "sd": 0.31, "n": 47}, "comparator": {"mean": 0.75, "sd": 0.29, "n": 47}}]),
        ("Messias 2019", {"design": "Parallel RCT", "n_patients": 60, "n_implants": 128, "unit_of_analysis": "Implant", "funding": "Industry", "loading_protocol": "Conventional"},
         [{"outcome_id": oid, "timepoint_months": 60, "intervention": {"estimate": -0.23, "lower": -0.43, "upper": -0.03, "n": 128}}]),
    ):
        extract(label, "pi", vals, data)
        extract(label, "rev2", vals, data)
        ok(call("POST", f"/research/reviews/{rid}/studies/{studies[label]['id']}/extraction/consensus", json={"values": vals, "outcome_data": data}))

    conv = ok(call("POST", f"/research/reviews/{rid}/convert", json={"kind": "combine_groups", "groups": [{"n": 17, "mean": 0.99, "sd": 0.42}, {"n": 17, "mean": 0.82, "sd": 0.36}, {"n": 18, "mean": 0.56, "sd": 0.31}]}))
    assert conv["n"] == 52 and abs(conv["mean"] - 0.7856) < 1e-3
    ok(call("POST", f"/research/reviews/{rid}/convert", json={"kind": "sd_from_ci", "lower": 2, "upper": 1, "n": 10}), 400)

    # ---------------- Implanr locked study as a data source
    import asyncio
    sid_res = asyncio.run(db.research_studies.insert_one({"code": "CBL-PS", "title": "Implanr CBL study", "status": "data_locked", "pi_user_id": IDS["pi"], "members": [],
                                                          "variables": [{"key": "cbl_mean", "label": "CBL", "data_type": "decimal"}, {"key": "platform_switch", "label": "PS", "data_type": "boolean"}],
                                                          "timepoints": [{"key": "m12", "label": "12 months", "variables": ["cbl_mean"]}]}))
    src = ok(call("GET", f"/research/reviews/{rid}/implanr-sources"))
    assert src[0]["code"] == "CBL-PS" and src[0]["you_are_member"]
    body = {"study_id": str(sid_res.inserted_id), "outcome_id": oid, "variable_key": "cbl_mean", "timepoint_key": "m12", "group_variable": "platform_switch",
            "intervention_code": "1", "comparator_code": "0", "timepoint_months": 12}
    ok(call("POST", f"/research/reviews/{rid}/studies/from-implanr", who="rev2", json=body), 403)
    imp_study = ok(call("POST", f"/research/reviews/{rid}/studies/from-implanr", json=body))
    assert imp_study["source"] == "implanr" and imp_study["unpublished"]
    asyncio.run(db.research_studies.update_one({"_id": sid_res.inserted_id}, {"$set": {"status": "active"}}))
    ok(call("POST", f"/research/reviews/{rid}/studies/from-implanr", json=body), 400)  # unlocked data can't be pooled

    # ---------------- risk of bias
    low = {"D1": {"1.1": "Y", "1.2": "Y", "1.3": "N"}, "D2": {"2.1": "N", "2.2": "N", "2.6": "Y"}, "D3": {"3.1": "Y"},
           "D4": {"4.1": "N", "4.2": "N", "4.3": "N"}, "D5": {"5.1": "Y", "5.2": "N", "5.3": "N"}}
    high = dict(low, D1={"1.1": "Y", "1.2": "N", "1.3": "N"})
    r = ok(call("PUT", f"/research/reviews/{rid}/studies/{studies['Canullo 2010']['id']}/rob", json={"tool": "rob2", "answers": high}))
    assert r["suggested"]["overall_suggested"] == "High"
    ok(call("PUT", f"/research/reviews/{rid}/studies/{studies['Kocak-Oztug 2022']['id']}/rob", json={"tool": "rob2", "answers": low, "overall": "High"}), 400)  # override without reason
    for label, ans in (("Canullo 2010", high), ("Kocak-Oztug 2022", low), ("Messias 2019", low)):
        ok(call("POST", f"/research/reviews/{rid}/studies/{studies[label]['id']}/rob/consensus", json={"tool": "rob2", "answers": ans}))
    nos = ok(call("POST", f"/research/reviews/{rid}/studies/{imp_study['id']}/rob/consensus", json={"tool": "nos", "answers": {
        "S1": "*", "S2": "*", "S3": "*", "S4": "*", "C1": "*", "O1": "*", "O2": "*", "O3": ""}}))
    assert nos["overall"] == "Good"
    ok(call("POST", f"/research/reviews/{rid}/studies/{imp_study['id']}/rob/consensus", json={"tool": "rob2", "answers": {"D1": {"1.2": "Y"}}}), 400)  # incomplete

    # ---------------- analyses
    an = ok(call("POST", f"/research/reviews/{rid}/analyses", json={"title": "MBL: PS vs PM", "config": {"outcome_id": oid, "measure": "MD", "model": "random",
                                                                                                         "tau2_method": "REML", "ci_method": "wald", "include_implanr": False}}))
    res = an["result"]
    assert res["k"] == 3 and abs(res["estimate"] - (-0.371)) < 0.002 and res["ci"][1] < 0
    assert any("HKSJ" in w for w in an["warnings"]) and any("time points" in w for w in an["warnings"]) and any("ICC" in w for w in an["warnings"])
    assert an["forest_svg"].startswith("<svg") and "Canullo 2010" in an["forest_svg"] and an["funnel_svg"].startswith("<svg")
    assert 'method = "REML", test = "z"' in an["r_script"]
    assert any(e["reason"].startswith("Implanr institutional data excluded") for e in an["excluded"])
    aid = an["id"]
    upd = ok(call("PUT", f"/research/reviews/{rid}/analyses/{aid}", json={"config": {**an["config"], "ci_method": "hksj", "include_implanr": True,
                                                                                    "subgroup_field": "_source", "icc": 0.3}}))
    assert upd["result"]["k"] == 4 and upd["result"]["ci_method"] == "HKSJ" and upd["without_implanr"]["k"] == 3
    assert set(upd["subgroup"]["subgroups"]) == {"Implanr data", "Published"} and upd["without_high_rob"]["k"] == 3
    assert any("design effect" in s["notes"] for s in upd["studies"]) and upd["history"]
    assert any(s["label"].endswith("*") for s in upd["studies"])
    sens = ok(call("POST", f"/research/reviews/{rid}/analyses", json={"title": "Sensitivity: low RoB, 12–24 months", "config": {
        "outcome_id": oid, "measure": "MD", "sensitivity_exclude_high_rob": True, "bin_min_months": 9, "bin_max_months": 24, "include_implanr": False}}))
    assert sens["result"]["k"] == 1 and {e["label"] for e in sens["excluded"]} >= {"Canullo 2010", "Messias 2019"}
    mr = ok(call("POST", f"/research/reviews/{rid}/analyses", json={"title": "Meta-regression", "config": {"outcome_id": oid, "measure": "MD", "moderators": ["follow_up_months"], "include_implanr": False}}))
    assert "metareg" in mr  # 2 studies have follow-up → error message rather than a crash
    ok(call("POST", f"/research/reviews/{rid}/analyses", who="rev2", json={"title": "x", "config": {"outcome_id": oid, "measure": "MD"}}), 403)
    ok(call("POST", f"/research/reviews/{rid}/analyses", json={"title": "x", "config": {"outcome_id": "nope", "measure": "MD"}}), 400)
    png = client.get(f"/api/research/reviews/{rid}/analyses/{aid}/forest.png?token=tok-pi")
    assert png.status_code == 200 and png.content[:4] == b"\x89PNG"
    lst = ok(call("GET", f"/research/reviews/{rid}/analyses"))
    assert len(lst) == 3

    # ---------------- GRADE
    gr = ok(call("GET", f"/research/reviews/{rid}/grade"))
    row = gr[0]
    assert row["start"] == "Low"  # the chosen analysis pools the Implanr cohort with the RCTs → GRADE starts at Low
    assert row["certainty"] in ("Low", "Very low")
    assert row["suggested"]["suggested"]["inconsistency"]["down"] == 1
    bad = {k: {"down": 1, "why": ""} for k in ("risk_of_bias",)}
    ok(call("PUT", f"/research/reviews/{rid}/grade/{oid}", json={"analysis_id": aid, "decisions": bad}), 400)
    good = {"risk_of_bias": {"down": 1, "why": "Canullo high risk (allocation not concealed)"}, "inconsistency": {"down": 1, "why": "I² 85%"}, "imprecision": {"down": 0}}
    assert ok(call("PUT", f"/research/reviews/{rid}/grade/{oid}", json={"analysis_id": aid, "decisions": good, "start": "High"}))["certainty"] == "Low"
    assert ok(call("GET", f"/research/reviews/{rid}/grade"))[0]["certainty"] == "Low"

    # ---------------- AMSTAR 2, methods, exports, report
    am = ok(call("GET", f"/research/reviews/{rid}/amstar"))
    items = {i["item"]: i for i in am["items"]}
    assert items[2]["status"] == "yes" and items[5]["status"] == "partial"  # AI second screener is reported, not counted as duplicate human screening
    assert items[7]["status"] == "yes" and items[9]["status"] == "yes" and items[16]["status"] == "yes"
    meth = ok(call("GET", f"/research/reviews/{rid}/methods"))
    joined = " ".join(meth["paragraphs"])
    assert "PROSPERO (CRD42026000001)" in joined and "AI screener" in joined and "REML" in joined
    exp = client.get(f"/api/research/reviews/{rid}/export?what=all&fmt=csv&token=tok-remote")
    assert exp.status_code == 403  # not a member
    ris = client.get(f"/api/research/reviews/{rid}/export?what=included&fmt=ris&token=tok-pi")
    assert ris.status_code == 200 and ris.text.count("TY  - JOUR") == 3
    allcsv = client.get(f"/api/research/reviews/{rid}/export?what=all&fmt=csv&token=tok-pi").text
    assert "Licensed abstract text from Scopus" not in allcsv  # policy §8.5: licensed abstracts are left out of exports
    ext = client.get(f"/api/research/reviews/{rid}/export?what=extraction&fmt=csv&token=tok-pi").text
    assert "Canullo 2010" in ext and "Implanr CBL-PS" in ext
    rep = client.get(f"/api/research/reviews/{rid}/report.docx?token=tok-pi")
    assert rep.status_code == 200
    z = zipfile.ZipFile(io.BytesIO(rep.content))
    body_xml = z.read("word/document.xml").decode()
    assert "Summary of findings (GRADE)" in body_xml and "AMSTAR 2" in body_xml and "Canullo 2010" in body_xml
    assert sum(1 for n in z.namelist() if n.startswith("word/media/")) >= 3  # PRISMA + forest + funnel
    listing = ok(call("GET", "/research/reviews"))
    assert listing[0]["counts"]["included_reports"] == 3 and listing[0]["counts"]["studies"] == 4


def test_single_and_verify_modes(env):
    db, call, _ = env
    rv = _make_review(call)
    rid = rv["id"]
    ok(call("PUT", f"/research/reviews/{rid}/search", json={"blocks": BLOCKS}))
    ok(call("POST", f"/research/reviews/{rid}/search/run", json={"source": "pubmed"}))
    recs = ok(call("GET", f"/research/reviews/{rid}/records"))["records"]
    r0 = recs[0]["id"]
    st = ok(call("POST", f"/research/reviews/{rid}/records/{r0}/decision", json={"stage": "ta", "decision": "exclude"}))["status"]
    assert st["ta"] == "excluded"
    # AI never acts as second screener in single mode, and only the PI can turn it on
    ok(call("PUT", f"/research/reviews/{rid}/screening/config", json={"mode": "single_verify", "verify_pct": 100}))
    rec = ok(call("GET", f"/research/reviews/{rid}/records/{r0}"))
    assert rec["verify_selected"] and rec["status"]["ta"] == "awaiting_second"
    q = ok(call("GET", f"/research/reviews/{rid}/screening/queue?stage=ta"))
    assert r0 not in [r["id"] for r in q["records"]]  # already decided by me


def test_ai_unavailable_falls_back_to_keyword_precheck(env):
    db, call, _ = env
    rv = _make_review(call)
    rid = rv["id"]
    ok(call("PUT", f"/research/reviews/{rid}/search", json={"blocks": BLOCKS}))
    ok(call("POST", f"/research/reviews/{rid}/search/run", json={"source": "pubmed"}))
    ok(call("PUT", f"/research/reviews/{rid}/screening/config", json={"mode": "dual", "ai_second_screener": True}))

    async def broken(system, prompt):
        raise RuntimeError("provider down")
    sr_routes_app = FastAPI()
    # rebuild router with a failing AI function on the same db
    from fastapi import Header as H

    async def cu(x_user: str = H(...)):
        return {**USERS[x_user], "_id": IDS[x_user], "is_super_admin": False}
    sr_routes_app.include_router(sr_routes.build_router(db, cu, None, ai_fn=broken, transport=httpx.MockTransport(_pubmed_handler)), prefix="/api")
    c2 = TestClient(sr_routes_app)
    r = c2.post(f"/api/research/reviews/{rid}/screening/ai-run", headers={"X-User": "pi"}, json={"stage": "ta"})
    assert r.status_code == 200 and r.json()["assessed"] == 4
    rec = ok(call("GET", f"/research/reviews/{rid}/records"))["records"][0]
    assert rec["ai"]["ta"]["source"] == "rules" and rec["decisions"]["ta"] == []  # keyword pre-check never counts as a screener


def test_institutional_access_policy(env):
    db, call, client = env
    base = {"product": "scopus", "route": "api_key", "secrets": {"api_key": "SCOPUS-KEY-ORG-A-123456", "inst_token": "INSTTOKEN-A-99999"},
            "licence_holder": "College A", "licence_end": "2030-03-31", "confirm_licence": True, "confirm_vendor_permits": True,
            "vendor_terms_ref": "Elsevier email 12 Dec 2026", "permitted_uses": {"search": True, "metadata": True, "ai_screening": False}}
    ok(call("POST", "/research/access", who="pi", json=base), 403)  # only admin / library officer
    ok(call("POST", "/research/access", who="admin", json={**base, "password": "hunter2"}), 400)
    ok(call("POST", "/research/access", who="admin", json={**base, "secrets": {"api_key": "SCOPUS-KEY-ORG-A-123456", "username": "lib"}}), 400)
    e = ok(call("POST", "/research/access", who="admin", json=base))
    assert e["effective_status"] == "pending_vendor" and e["secrets"]["api_key"] == "••••••••3456"
    raw = __import__("asyncio").run(db.sr_access.find_one({}))
    assert "SCOPUS-KEY" not in json.dumps(raw, default=str)  # encrypted at rest
    listing = ok(call("GET", "/research/access", who="admin"))
    assert "SCOPUS-KEY" not in json.dumps(listing)
    assert ok(call("GET", "/research/access", who="adminB"))["entries"] == []  # institution isolation

    rv = _make_review(call)
    rid = rv["id"]
    ok(call("PUT", f"/research/reviews/{rid}/search", json={"blocks": BLOCKS}))
    r = call("POST", f"/research/reviews/{rid}/search/run", json={"source": "scopus"})
    assert r.status_code == 400 and "confirmation" in r.text
    ok(call("PUT", "/research/access/vendor-confirmations", who="admin", json={"vendor": "elsevier", "confirmed": True, "reference": "x"}), 403)
    ok(call("PUT", "/research/access/vendor-confirmations", who="super", json={"vendor": "elsevier", "confirmed": True}), 400)
    ok(call("PUT", "/research/access/vendor-confirmations", who="super", json={"vendor": "elsevier", "confirmed": True, "reference": "Elsevier letter ref ELS-2026-12"}))
    srcs = ok(call("GET", "/research/access/sources"))
    assert srcs["scopus"]["route"] == "api_institution" and srcs["pubmed"]["route"] == "api_open"
    run = ok(call("POST", f"/research/reviews/{rid}/search/run", json={"source": "scopus"}))
    assert run["route"] == "api_institution" and run["n_imported"] == 1
    rec = ok(call("GET", f"/research/reviews/{rid}/records?source=scopus"))["records"][0]
    assert rec["ai_allowed"] is False and rec["share_abstracts"] is False
    usage = ok(call("GET", "/research/access/usage", who="admin"))
    assert usage[0]["source"] == "scopus" and "SCOPUS-KEY" not in json.dumps(usage)
    # College B's user in a cross-centre review cannot use College A's key, and does not see A's licensed abstract
    __import__("asyncio").run(db.research_mc_agreements.insert_one({"active": True, "org_ids": [ORG_A, ORG_B]}))
    ok(call("POST", f"/research/reviews/{rid}/members", json={"user_id": IDS["remote"], "role": "information_specialist"}))
    assert ok(call("GET", "/research/access/sources", who="remote"))["scopus"]["route"] == "guided"
    ok(call("POST", f"/research/reviews/{rid}/search/run", who="remote", json={"source": "scopus"}), 400)
    remote_view = ok(call("GET", f"/research/reviews/{rid}/records/{rec['id']}", who="remote"))
    assert remote_view["abstract"] == "" and "own institution" in remote_view["abstract_hidden"]
    # quota protection
    __import__("asyncio").run(db.sr_access.update_one({}, {"$set": {"daily_run_limit": 1}}))
    ok(call("POST", f"/research/reviews/{rid}/search/run", json={"source": "scopus"}), 429)
    # rotate, suspend, revoke
    aid = e["id"]
    rot = ok(call("PUT", f"/research/access/entries/{aid}", who="admin", json={"secrets": {"api_key": "SCOPUS-KEY-ROTATED-777777"}}))
    assert rot["secrets"]["api_key"].endswith("7777") and rot["rotated_at"]
    ok(call("PUT", f"/research/access/entries/{aid}", who="adminB", json={"licence_end": "2031-01-01"}), 404)
    sus = ok(call("POST", f"/research/access/entries/{aid}/suspend", who="admin", json={"reason": "audit"}))
    assert sus["effective_status"] == "suspended"
    rev = ok(call("POST", f"/research/access/entries/{aid}/revoke", who="admin", json={"reason": "left Implanr"}))
    assert rev["effective_status"] == "revoked"
    assert "secrets_enc" not in __import__("asyncio").run(db.sr_access.find_one({}))
    ok(call("POST", f"/research/access/entries/{aid}/reactivate", who="admin"), 400)
    # expired licence → guided
    e2 = ok(call("POST", "/research/access", who="admin", json={**base, "licence_end": "2026-01-01"}))
    assert e2["effective_status"] == "expired"
    csv_ = client.get("/api/research/access/usage?fmt=csv", headers={"X-User": "admin"})
    assert csv_.status_code == 200 and "scopus" in csv_.text
    # SSO route opens guided searches through the institution's proxy
    ok(call("POST", "/research/access", who="admin", json={"product": "other", "route": "sso", "sso": {"type": "ezproxy", "proxy_prefix": "https://ez.collegea.edu/login?url="}}))
    g = ok(call("POST", f"/research/reviews/{rid}/search/guided", json={"source": "embase"}))
    assert g["url"].startswith("https://ez.collegea.edu/login?url=https%3A%2F%2Fwww.embase.com")
