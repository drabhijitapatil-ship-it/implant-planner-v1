"""Dec 2026 — Systematic Review & Meta-analysis: engines (no server, no database).

    cd backend && python -m pytest tests/test_sr_engine_dec2026.py -q

Statistics are checked against published R metafor results (BCG vaccine data,
dat.bcg, Viechtbauer 2010) and against scipy where scipy is installed.
"""
import asyncio
import json
import math
from datetime import date

import httpx
import pytest

import sr_access as A
import sr_connectors as C
import sr_engine as E
import sr_render as RND
import sr_stats as S

BCG = [(4, 119, 11, 128), (6, 300, 29, 274), (3, 228, 11, 209), (62, 13536, 248, 12619), (33, 5036, 47, 5761), (180, 1361, 372, 1079),
       (8, 2537, 10, 619), (505, 87886, 499, 87892), (29, 7470, 45, 7232), (17, 1699, 65, 1600), (186, 50448, 141, 27197), (5, 2493, 3, 2338),
       (27, 16886, 29, 17825)]
ABLAT = [44, 55, 42, 52, 13, 44, 19, 13, 27, 42, 18, 33, 33]


def _bcg():
    es = [S.effect_size("RR", {"e1": a, "n1": a + b, "e2": c, "n2": c + d}) for a, b, c, d in BCG]
    return [e["yi"] for e in es], [e["vi"] for e in es]


# ======================================================================= statistics
def test_special_functions_match_scipy():
    st = pytest.importorskip("scipy.stats")
    for df in (1, 2, 5, 12, 30, 120):
        assert S.t_ppf(0.975, df) == pytest.approx(st.t.ppf(0.975, df), abs=1e-7)
        assert S.t_cdf(1.7, df) == pytest.approx(st.t.cdf(1.7, df), abs=1e-9)
        assert S.chi2_ppf(0.025, df) == pytest.approx(st.chi2.ppf(0.025, df), rel=1e-6)
        assert S.chi2_sf(df * 1.3, df) == pytest.approx(st.chi2.sf(df * 1.3, df), abs=1e-9)
    for p in (0.001, 0.025, 0.3, 0.975, 0.9999):
        assert S.norm_ppf(p) == pytest.approx(st.norm.ppf(p), abs=1e-9)


def test_bcg_matches_metafor():
    y, v = _bcg()
    r = S.pool(y, v, tau2_method="REML")
    # metafor: rma(yi, vi, data=dat.bcg-escalc) → -0.7145 (SE 0.1798), tau² 0.3132, I² 92.22%, Q(12) 152.2330
    assert r["estimate"] == pytest.approx(-0.7145, abs=5e-4)
    assert r["se"] == pytest.approx(0.1798, abs=5e-4)
    assert r["tau2"] == pytest.approx(0.3132, abs=5e-4)
    assert r["I2"] == pytest.approx(92.22, abs=0.01)
    assert r["Q"] == pytest.approx(152.2330, abs=1e-3)
    assert r["ci"][0] == pytest.approx(-1.0669, abs=5e-4) and r["ci"][1] == pytest.approx(-0.3622, abs=5e-4)
    # confint(res): tau² 95% CI 0.1197 to 1.1115 (Q-profile)
    assert r["tau2_ci"][0] == pytest.approx(0.1197, abs=5e-4) and r["tau2_ci"][1] == pytest.approx(1.1115, abs=5e-4)
    dl = S.pool(y, v, tau2_method="DL")
    assert dl["tau2"] == pytest.approx(0.3088, abs=5e-4) and dl["estimate"] == pytest.approx(-0.7141, abs=5e-4)
    fe = S.pool(y, v, model="common")
    assert fe["estimate"] == pytest.approx(-0.4303, abs=5e-4) and fe["se"] == pytest.approx(0.0405, abs=5e-4)
    assert sum(r["weights"]) == pytest.approx(100.0)


def test_hksj_and_prediction_interval_by_hand():
    y, v = _bcg()
    r = S.pool(y, v, ci_method="hksj")
    w = [1 / (vi + r["tau2"]) for vi in v]
    mu = sum(wi * yi for wi, yi in zip(w, y)) / sum(w)
    q = sum(wi * (yi - mu) ** 2 for wi, yi in zip(w, y)) / (len(y) - 1)
    se = math.sqrt(q / sum(w))
    tc = S.t_ppf(0.975, len(y) - 1)
    assert r["ci"] == pytest.approx([mu - tc * se, mu + tc * se], abs=1e-9)
    assert r["stat_name"] == "t"
    pse = math.sqrt(r["tau2"] + se ** 2)
    tp = S.t_ppf(0.975, len(y) - 2)
    assert r["pi"] == pytest.approx([mu - tp * pse, mu + tp * pse], abs=1e-9)


def test_meta_regression_matches_metafor():
    y, v = _bcg()
    mr = S.meta_regression(y, v, {"ablat": ABLAT}, tau2_method="REML")
    # metafor rma(yi, vi, mods = ~ ablat): intrcpt 0.2515, ablat -0.0291, tau² 0.0764, QM 16.3571
    assert mr["coefficients"][0]["estimate"] == pytest.approx(0.2515, abs=5e-4)
    assert mr["coefficients"][1]["estimate"] == pytest.approx(-0.0291, abs=5e-4)
    assert mr["tau2"] == pytest.approx(0.0764, abs=5e-4)
    assert mr["QM"] == pytest.approx(16.3571, abs=5e-3)
    assert 70 < mr["R2"] < 80


def test_effect_sizes():
    md = S.effect_size("MD", {"m1": 0.51, "sd1": 0.31, "n1": 47, "m2": 0.75, "sd2": 0.29, "n2": 47})
    assert md["yi"] == pytest.approx(-0.24) and md["vi"] == pytest.approx(0.31 ** 2 / 47 + 0.29 ** 2 / 47)
    g = S.effect_size("SMD", {"m1": 10, "sd1": 2, "n1": 20, "m2": 9, "sd2": 2, "n2": 20})
    j = math.exp(math.lgamma(19) - math.log(math.sqrt(19)) - math.lgamma(18.5))
    assert g["yi"] == pytest.approx(j * 0.5)
    rr0 = S.effect_size("RR", {"e1": 0, "n1": 20, "e2": 3, "n2": 20})
    assert "continuity" in rr0["note"]
    with pytest.raises(S.EffectError):
        S.effect_size("RR", {"e1": 0, "n1": 20, "e2": 0, "n2": 20})
    plo = S.effect_size("PLO", {"events": 95, "n": 100})
    assert S.back_transform("PLO", plo["yi"]) == pytest.approx(0.95)
    ft = S.effect_size("PFT", {"events": 95, "n": 100})
    assert S.back_transform("PFT", ft["yi"], 100) == pytest.approx(0.95, abs=0.005)
    ir = S.effect_size("IRLN", {"events": 4, "exposure": 400})
    assert math.exp(ir["yi"]) == pytest.approx(0.01)
    paired = S.effect_size("MD_PAIRED", {"m1": 0.4, "sd1": 0.3, "m2": 0.6, "sd2": 0.3, "n": 20, "r": 0.5})
    assert paired["vi"] == pytest.approx((0.09 + 0.09 - 2 * 0.5 * 0.09) / 20)
    de = S.effect_size("MD", {"m1": 1, "sd1": 1, "n1": 10, "m2": 0, "sd2": 1, "n2": 10}, de=2.0)
    assert de["vi"] == pytest.approx(0.4)
    gen = S.effect_size("GEN", {"estimate": -0.23, "lower": -0.43, "upper": -0.03})
    assert math.sqrt(gen["vi"]) == pytest.approx(0.40 / (2 * 1.959963984540054))


def test_conversions():
    assert S.sd_from_se(0.1, 25) == pytest.approx(0.5)
    assert S.sd_from_ci(0.8, 1.2, 100) == pytest.approx(10 * 0.4 / 3.92, rel=1e-3)
    est = S.mean_sd_from_median(50, 1.0, q1=0.6, q3=1.5)
    assert 1.0 < est["mean"] < 1.1 and est["sd"] > 0
    est2 = S.mean_sd_from_median(30, 1.0, minimum=0.1, maximum=2.5)
    assert est2["scenario"].startswith("S1")
    comb = S.combine_groups([{"n": 17, "mean": 0.99, "sd": 0.42}, {"n": 17, "mean": 0.82, "sd": 0.36}, {"n": 18, "mean": 0.56, "sd": 0.31}])
    assert comb["n"] == 52 and comb["mean"] == pytest.approx(0.7856, abs=1e-4) and comb["sd"] == pytest.approx(0.4004, abs=1e-4)
    assert S.design_effect(2.0, 0.3) == pytest.approx(1.3)
    with pytest.raises(S.ConversionError):
        S.mean_sd_from_median(10, 1.0)


def test_worked_example_from_the_board():
    """The three PS vs PM trials on the whiteboard (abstract data, placeholder arm sizes)."""
    ps = S.combine_groups([{"n": 17, "mean": 0.99, "sd": 0.42}, {"n": 17, "mean": 0.82, "sd": 0.36}, {"n": 18, "mean": 0.56, "sd": 0.31}])
    rows = [S.effect_size("MD", {"m1": ps["mean"], "sd1": ps["sd"], "n1": ps["n"], "m2": 1.49, "sd2": 0.54, "n2": 17}),
            S.effect_size("MD", {"m1": 0.51, "sd1": 0.31, "n1": 47, "m2": 0.75, "sd2": 0.29, "n2": 47}),
            S.effect_size("GEN", {"estimate": -0.23, "lower": -0.43, "upper": -0.03})]
    y, v = [r["yi"] for r in rows], [r["vi"] for r in rows]
    wald = S.pool(y, v)
    hksj = S.pool(y, v, ci_method="hksj")
    assert wald["estimate"] == pytest.approx(-0.37, abs=0.01)
    assert wald["ci"][1] < 0          # Wald: significant
    assert hksj["ci"][0] < 0 < hksj["ci"][1]  # HKSJ: crosses zero
    assert wald["tau2"] == pytest.approx(0.0526, abs=1e-4)
    assert wald["I2"] == pytest.approx(84.7, abs=0.1)          # τ²-based I² (metafor / RevMan 2025)
    assert wald["I2_from_Q"] == pytest.approx(78.9, abs=0.1)   # classic Q-based I²
    assert hksj["ci"] == pytest.approx([-1.019, 0.276], abs=1e-3)


def test_subgroup_loo_cumulative_egger():
    y, v = _bcg()
    groups = ["hi" if a > 33 else "lo" for a in ABLAT]
    sg = S.subgroup_analysis(y, v, groups)
    assert set(sg["subgroups"]) == {"hi", "lo"} and sg["p"] < 0.05
    loo = S.leave_one_out(y, v, [str(i) for i in range(13)])
    assert len(loo) == 13
    cum = S.cumulative(y, v, [str(i) for i in range(13)], list(range(13)))
    assert cum[-1]["estimate"] == pytest.approx(S.pool(y, v)["estimate"])
    eg = S.egger_test(y, v)
    st = pytest.importorskip("scipy.stats")
    se = [math.sqrt(x) for x in v]
    lr = st.linregress([1 / s for s in se], [a / s for a, s in zip(y, se)])
    assert eg["intercept"] == pytest.approx(lr.intercept, abs=1e-9)
    assert eg["se"] == pytest.approx(lr.intercept_stderr, abs=1e-9)
    assert S.egger_test(y[:2], v[:2])["available"] is False


def test_pool_guards():
    with pytest.raises(S.MAError):
        S.pool([], [])
    with pytest.raises(S.MAError):
        S.pool([0.1, 0.2], [0.01, 0.0])
    one = S.pool([0.3], [0.01])
    assert one["k"] == 1 and one["tau2"] == 0 and "pi" not in one


# ======================================================================= protocol assistant
QUESTION = "In partially edentulous adults, do platform-switched abutments compared with platform-matched abutments reduce marginal bone loss?"


def test_suggest_protocol_parses_picos():
    p = E.suggest_protocol(QUESTION, "intervention")
    els = p["elements"]
    assert "partially edentulous adults" in els["P"]["include"][0]["text"]
    assert "platform-switched" in els["I"]["include"][0]["text"]
    assert "platform-matched" in els["C"]["include"][0]["text"]
    assert any("edentulous" in c["text"].lower() for c in els["P"]["exclude"])
    assert p["outcomes"][0]["name"] == "marginal bone loss" and p["outcomes"][0]["unit"] == "mm"
    assert els["S"]["include"] and els["T"]["include"]


def test_protocol_checks_flag_the_mismatches_shown_on_the_board():
    p = E.suggest_protocol(QUESTION, "intervention")
    p["outcomes"][0].update({"timepoint": "12 months", "baseline": "implant placement"})
    p["limits"]["languages"] = ["English"]
    p["planned_sources"] = ["pubmed"]
    rv = {"protocol": p, "search": {"blocks": E.sanitize_blocks([{"name": "PS", "terms": [{"text": "platform switching"}]}]), "design_filter": "pubmed_pt"},
          "is_dissertation": True, "screening": {"mode": "single"}}
    ids = {c["id"].split("_")[0] + "_" + c["id"].split("_")[1] if c["id"].startswith("outcome_") else c["id"] for c in E.protocol_checks(rv)}
    msgs = " ".join(c["message"] for c in E.protocol_checks(rv))
    assert "reference point" in msgs                       # MBL reference point undefined
    assert "placement baseline" in msgs                     # baseline vs loading conflict
    assert "rct_pt_filter" in ids                           # RCT tag misses unindexed trials
    assert "language_limit" in ids
    assert "few_databases" in ids
    assert "dissertation_dual" in ids
    assert any(c["id"].startswith("search_gap_") for c in E.protocol_checks(rv))  # outcome / comparator concept missing from search
    assert "not_registered" in ids


def test_clash_detection():
    p = E.blank_protocol()
    p["elements"]["P"]["include"].append(E._crit("Partially edentulous patients", "include", "P"))
    p["elements"]["P"]["exclude"].append(E._crit("Partially edentulous patients with periodontitis", "exclude", "P"))
    assert any(c["id"].startswith("clash_") for c in E.protocol_checks({"protocol": p}))


# ======================================================================= search
BLOCKS = E.sanitize_blocks([
    {"name": "Platform switching", "terms": [{"text": "platform switching"}, {"text": "platform-switched"}, {"text": "Dental Implant-Abutment Design", "type": "mesh"}]},
    {"name": "Bone loss", "terms": [{"text": "marginal bone loss"}, {"text": "crestal bone"}, {"text": "Alveolar Bone Loss", "type": "mesh"}, {"text": "bone loss", "type": "emtree"}]},
])


def test_translations():
    pm = E.translate(BLOCKS, "pubmed", "cochrane_hsss", {"year_from": 2005})
    assert '"platform switching"[tiab]' in pm["query"] and '"Alveolar Bone Loss"[Mesh]' in pm["query"]
    assert E.COCHRANE_HSSS_PUBMED in pm["query"] and '"2005/01/01"[dp]' in pm["query"]
    assert pm["query"].count("(") == pm["query"].count(")")
    sc = E.translate(BLOCKS, "scopus", "none")
    assert 'TITLE-ABS-KEY("platform switching")' in sc["query"]
    wos = E.translate(BLOCKS, "wos", "none")
    assert 'TS=("platform switching")' in wos["query"]
    emb = E.translate(BLOCKS, "embase", "none")
    assert "'bone loss'/exp" in emb["query"]
    coch = E.translate(BLOCKS, "cochrane", "none")
    assert '[mh "Alveolar Bone Loss"]' in coch["query"]
    gs = E.translate(BLOCKS, "scholar", "none")
    assert "[" not in gs["query"] and any("Google Scholar" in w for w in gs["warnings"])
    pt = E.translate(BLOCKS, "pubmed", "pubmed_pt")
    assert any("misses trials" in w for w in pt["warnings"])
    press = E.press_checks(BLOCKS, {"pubmed": pm, "scopus": sc})
    assert all(i["auto_ok"] for i in press if i["key"] in ("translation", "boolean", "subject_headings"))


# ======================================================================= import
RIS = """TY  - JOUR
TI  - Platform switching and marginal bone-level alterations: the results of a randomized-controlled trial
AU  - Canullo, Luigi
AU  - Fedele, Giampiero Rossi
PY  - 2010
JO  - Clinical oral implants research
VL  - 21
IS  - 1
SP  - 115
EP  - 121
DO  - 10.1111/j.1600-0501.2009.01867.x
AB  - This randomized-controlled trial aimed to evaluate marginal bone level alterations at implants restored according to the platform-switching concept.
ER  -

TY  - JOUR
TI  - Peri-implant marginal bone loss reduction with platform-switching components: 5-Year post-loading results of an equivalence randomized clinical trial
AU  - Messias, Ana
PY  - 2019
JO  - Journal of clinical periodontology
DO  - https://doi.org/10.1111/jcpe.13119
ER  -
"""
NBIB = """PMID- 35637753
TI  - Analysis of Biomarkers and Marginal Bone Loss in Platform-Switched and
      Nonplatform-Switched Implants: A Randomized Clinical Trial.
AB  - OBJECTIVES: To compare the peri-implant crevicular fluid biomarker levels.
FAU - Kocak-Oztug, Necla Asli
AU  - Kocak-Oztug NA
DP  - 2022
JT  - BioMed research international
AID - 10.1155/2022/2603287 [doi]
PT  - Randomized Controlled Trial
LA  - eng

PMID- 20070752
TI  - Platform switching and marginal bone-level alterations: the results of a
      randomized-controlled trial.
FAU - Canullo, Luigi
DP  - 2010 Jan
AID - 10.1111/j.1600-0501.2009.01867.x [doi]
"""
BIB = """@article{canullo2010,
  title = {Platform switching and marginal bone-level alterations: the results of a randomized-controlled trial},
  author = {Canullo, Luigi and Fedele, Giampiero Rossi},
  year = {2010},
  journal = {Clinical Oral Implants Research},
  doi = {10.1111/j.1600-0501.2009.01867.x}
}
@article{stacchi2023,
  title = {Marginal bone changes around platform-switched conical connection implants placed 1 or 2 mm subcrestally},
  author = {Stacchi, Claudio},
  year = {2023},
  journal = {Clin Implant Dent Relat Res}
}
"""
CSV = "Title,Authors,Year,Source title,DOI,Abstract\n\"Effect of supracrestal tissue height on marginal bone level changes\",Terzioglu B; Ayyildiz BG,2024,Journal of Dentistry,10.1016/j.jdent.2024.105219,\"Eighty implants\"\n"


def test_parsers():
    ris = E.parse_ris(RIS)
    assert len(ris) == 2 and ris[0]["pages"] == "115-121" and ris[0]["authors"][0] == "Canullo, Luigi"
    assert ris[1]["doi"] == "10.1111/jcpe.13119"
    nb = E.parse_nbib(NBIB)
    assert len(nb) == 2 and nb[0]["pmid"] == "35637753" and "Nonplatform-Switched" in nb[0]["title"] and nb[0]["year"] == 2022
    assert nb[0]["doi"] == "10.1155/2022/2603287" and nb[0]["pub_types"] == ["Randomized Controlled Trial"]
    bib = E.parse_bibtex(BIB)
    assert len(bib) == 2 and bib[0]["authors"] == ["Canullo, Luigi", "Fedele, Giampiero Rossi"]
    cs = E.parse_csv(CSV)
    assert cs[0]["year"] == 2024 and cs[0]["authors"] == ["Terzioglu B", "Ayyildiz BG"]
    for name, data, fmt in (("x.ris", RIS, "ris"), ("x.nbib", NBIB, "nbib"), ("x.bib", BIB, "bibtex"), ("x.csv", CSV, "csv")):
        assert E.detect_and_parse(name, data.encode())[0] == fmt
    back = E.parse_ris(E.to_ris(ris))
    assert back[0]["title"] == ris[0]["title"] and back[0]["doi"] == ris[0]["doi"]


def test_pubmed_xml_parser():
    xml = """<?xml version="1.0"?><PubmedArticleSet><PubmedArticle><MedlineCitation><PMID>123</PMID><Article><ArticleTitle>A <i>trial</i> title</ArticleTitle>
    <Abstract><AbstractText Label="AIM">Aim text.</AbstractText><AbstractText>More.</AbstractText></Abstract><AuthorList><Author><LastName>Doe</LastName><ForeName>Jane</ForeName></Author></AuthorList>
    <Journal><Title>J Test</Title><JournalIssue><Volume>3</Volume><PubDate><Year>2021</Year></PubDate></JournalIssue></Journal><Language>eng</Language></Article></MedlineCitation>
    <PubmedData><ArticleIdList><ArticleId IdType="doi">10.1234/abc</ArticleId></ArticleIdList></PubmedData></PubmedArticle></PubmedArticleSet>"""
    r = E.parse_pubmed_xml(xml)[0]
    assert r["title"] == "A trial title" and r["abstract"] == "Aim text. More." and r["authors"] == ["Doe, Jane"] and r["doi"] == "10.1234/abc" and r["year"] == 2021


# ======================================================================= dedup
def test_dedup():
    recs = [dict(r, id=f"r{i}") for i, r in enumerate(E.parse_ris(RIS) + E.parse_nbib(NBIB) + E.parse_bibtex(BIB))]
    cl = E.find_duplicates(recs)
    canullo = [c for c in cl if "r0" in c["ids"]][0]
    assert set(canullo["ids"]) == {"r0", "r3", "r4"} and "Same DOI" in canullo["reason"]
    # fuzzy title, same first author, no DOI
    a = {"id": "a", "title": "Platform switching and marginal bone level alterations results of a randomised controlled trial", "authors": ["Canullo L"], "year": 2010}
    b = {"id": "b", "title": "Platform switching and marginal bone-level alterations: the results of a randomized-controlled trial", "authors": ["Canullo, Luigi"], "year": 2010}
    c = {"id": "c", "title": "Platform switching and marginal bone-level alterations: the results of a randomized-controlled trial", "authors": ["Canullo, L"], "year": 2010, "doi": "10.1234/one"}
    d = {"id": "d", "title": "Platform switching and marginal bone-level alterations: the results of a randomized-controlled trial", "authors": ["Canullo, L"], "year": 2010, "doi": "10.1234/erratum"}
    got = E.find_duplicates([a, b, c, d])
    joined = [set(x["ids"]) for x in got]
    assert any({"a", "b"} <= s for s in joined)
    assert not any({"c", "d"} <= s for s in joined)  # different DOIs stay separate
    m = E.merge_records({"title": "t", "abstract": "", "keywords": []}, [{"abstract": "longer abstract", "doi": "10.1234/x", "keywords": ["k"]}])
    assert m["abstract"] == "longer abstract" and m["doi"] == "10.1234/x"


# ======================================================================= screening
def _rec(decs_ta=(), decs_ft=(), adj=None):
    return {"decisions": {"ta": list(decs_ta), "ft": list(decs_ft)}, "adjudication": adj or {}}


def _d(rid, dec, typ="human", cid=None):
    return {"reviewer_id": rid, "decision": dec, "reviewer_type": typ, "criterion_id": cid}


def test_resolve_modes():
    single = {"mode": "single"}
    assert E.resolve(_rec([_d("u1", "maybe")]), "ta", single)["status"] == "included"
    assert E.resolve(_rec([_d("u1", "exclude", cid="c1")]), "ta", single) == {"status": "excluded", "final": "exclude", "reason_id": "c1"}
    dual = {"mode": "dual"}
    assert E.resolve(_rec([_d("u1", "include")]), "ta", dual)["status"] == "awaiting_second"
    assert E.resolve(_rec([_d("u1", "include"), _d("u2", "maybe")]), "ta", dual)["status"] == "included"
    assert E.resolve(_rec([_d("u1", "include"), _d("u2", "exclude")]), "ta", dual)["status"] == "conflict"
    assert E.resolve(_rec([_d("u1", "include"), _d("u2", "exclude")], adj={"ta": {"decision": "exclude", "criterion_id": "c2"}}), "ta", dual)["status"] == "excluded"
    ai = {"mode": "dual", "ai_second_screener": True}
    assert E.resolve(_rec([_d("u1", "exclude"), _d("ai", "exclude", "ai")]), "ta", ai)["status"] == "excluded"
    assert E.resolve(_rec([_d("u1", "exclude"), _d("ai", "include", "ai")]), "ta", ai)["status"] == "conflict"
    # AI never counts in dissertations, and never alone
    assert E.resolve(_rec([_d("u1", "exclude"), _d("ai", "exclude", "ai")]), "ta", {**ai, "dissertation": True})["status"] == "awaiting_second"
    assert E.resolve(_rec([_d("ai", "exclude", "ai")]), "ta", ai)["status"] == "pending"
    # full text: maybe is not final; include vs exclude conflicts
    assert E.resolve(_rec(decs_ft=[_d("u1", "include"), _d("u2", "exclude", cid="c1")]), "ft", dual)["status"] == "conflict"
    sv = {"mode": "single_verify"}
    r = _rec([_d("u1", "exclude")])
    assert E.resolve(r, "ta", sv)["status"] == "excluded"
    r["verify_selected"] = True
    assert E.resolve(r, "ta", sv)["status"] == "awaiting_second"


def test_kappa():
    pairs = [("include", "include")] * 20 + [("exclude", "exclude")] * 70 + [("include", "exclude")] * 5 + [("exclude", "include")] * 5
    k = E.cohen_kappa(pairs)
    po, pe = 0.9, 0.25 * 0.25 + 0.75 * 0.75
    assert k["kappa"] == pytest.approx(round((po - pe) / (1 - pe), 3)) and k["label"] == "Substantial"
    assert E.cohen_kappa([]) is None


def test_prioritisation_and_stopping():
    p = E.suggest_protocol(QUESTION)
    rel = {"title": "Platform-switched versus platform-matched abutments and marginal bone loss: RCT", "abstract": "randomized"}
    irr = {"title": "Orthodontic aligners in adolescents", "abstract": "children"}
    assert E.relevance_score(rel, p) > E.relevance_score(irr, p)
    learned = E.learn_terms([(rel, "include"), (dict(rel, title="Platform switching bone loss"), "include"), (irr, "exclude"), (dict(irr, title="Aligners teeth"), "exclude")])
    assert learned.get("platform", 0) > 0
    st = E.stopping_status({"type": "consecutive_irrelevant", "value": 3}, ["include", "exclude", "exclude", "exclude"], 10)
    assert st["met"] and st["consecutive_excluded"] == 3
    assert not E.stopping_status({"type": "percent_screened", "value": 80}, ["exclude"] * 7, 10)["met"]


def test_ai_parser_rejects_hallucinated_quotes():
    crit = [{"id": "c1", "kind": "include", "element": "C", "text": "Platform-matched comparator"},
            {"id": "c2", "kind": "exclude", "element": "P", "text": "Fully edentulous"}]
    rec = {"title": "Implant designs in maxillary overdenture patients", "abstract": "Each patient received 4 different implants with an identical platform switch."}
    raw = json.dumps({"criteria": [{"id": "c1", "result": "fail", "quote": "identical platform switch"},
                                   {"id": "c2", "result": "pass", "quote": "patients were fully edentulous"},  # not in the text
                                   {"id": "zz", "result": "pass", "quote": "x"}], "decision": "include"})
    out = E.parse_ai("Here you go: " + raw, rec, crit)
    by = {c["id"]: c for c in out["criteria"]}
    assert by["c1"]["result"] == "fail" and by["c1"]["verified"]
    assert by["c2"]["result"] == "unclear" and by["c2"]["quote"] == ""
    assert "zz" not in by
    assert out["decision"] == "exclude" and out["reason_id"] == "c1"  # recomputed, not taken from the model
    assert E.parse_ai("not json", rec, crit)["decision"] == "maybe"
    rb = E.rule_based_assessment(rec, [dict(c, keywords=E._keywords_from(c["text"])) for c in crit])
    assert rb["source"] == "rules"


# ======================================================================= RoB / GRADE / PRISMA / AMSTAR
def test_rob2_algorithm():
    low = {"D1": {"1.1": "Y", "1.2": "Y", "1.3": "N"}, "D2": {"2.1": "N", "2.2": "N", "2.6": "Y"}, "D3": {"3.1": "Y"},
           "D4": {"4.1": "N", "4.2": "N", "4.3": "N"}, "D5": {"5.1": "Y", "5.2": "N", "5.3": "N"}}
    s = E.rob_suggest("rob2", low, {})
    assert set(s["domains"].values()) == {"Low"} and s["overall_suggested"] == "Low"
    assert E.rob2_domain("D1", {"1.2": "N"}) == "High"
    assert E.rob2_domain("D1", {"1.2": "NI", "1.3": "N"}) == "Some concerns"
    assert E.rob2_domain("D4", {"4.1": "N", "4.2": "N", "4.3": "Y", "4.4": "Y", "4.5": "Y"}) == "High"
    some = dict(low, D5={"5.1": "N", "5.2": "N", "5.3": "N"})
    assert E.rob_suggest("rob2", some, {})["overall_suggested"] == "Some concerns"
    assert E.rob_suggest("rob2", {"D1": {"1.2": "Y"}}, {})["overall_suggested"] is None  # incomplete


def test_other_rob_tools():
    ri = E.rob_suggest("robins_i", {}, {f"D{i}": "Low" for i in range(1, 8)} | {"D3": "Serious"})
    assert ri["overall_suggested"] == "Serious"
    nos = E.rob_suggest("nos", {"S1": "*", "S2": "*", "S3": "*", "S4": "*", "C1": "**", "O1": "*", "O2": "*", "O3": "*"}, {})
    assert nos["score"] == 9 and nos["overall_suggested"] == "Good"
    mi = E.rob_suggest("minors", {f"M{i}": 2 for i in range(1, 9)}, {})
    assert mi["overall_suggested"] == "16/16"
    assert E.rob_level_rank("minors", "8/16") == 1 and E.rob_level_rank("rob2", "High") == 2


def test_grade():
    an = {"ratio": False, "kind": "continuous", "result": {"k": 3, "I2": 79, "pi": [-3.8, 3.1], "ci": [-1.02, 0.28], "weights": [29, 37, 34]},
          "studies": [{"label": "A", "ni": 69}, {"label": "B", "ni": 94}, {"label": "C", "ni": 128}], "egger": {"available": True, "p": 0.5}}
    g = E.grade_suggest(an, {"A": 2, "B": 0, "C": 1}, True, {"mcid": 0.2})
    sg = g["suggested"]
    assert g["start"] == "High" and sg["inconsistency"]["down"] == 1 and sg["imprecision"]["down"] >= 1
    assert sg["publication_bias"]["down"] == 0
    assert E.grade_certainty("High", {k: {"down": v["down"]} for k, v in sg.items()}) in ("Very low", "Low")
    assert E.grade_certainty("Low", {"large_effect": {"up": 1}}) == "Moderate"


def test_prisma_and_amstar():
    p = E.suggest_protocol(QUESTION)
    crit = E.all_criteria(p)
    rv = {"protocol": p, "search_runs": [{"source": "pubmed", "status": "imported", "n_imported": 5}, {"source": "ctgov", "status": "imported", "n_imported": 2},
                                         {"source": "citation", "status": "imported", "n_imported": 1}], "screening": {"mode": "dual"}}
    recs = [{"id": "1", "route": "main", "status": {"ta": "excluded"}},
            {"id": "2", "route": "main", "duplicate_of": "1", "status": {"ta": "pending"}},
            {"id": "3", "route": "main", "status": {"ta": "included", "ft": "excluded"}, "final_reason": {"ft": crit[0]["id"]}},
            {"id": "4", "route": "main", "status": {"ta": "included", "ft": "included"}, "study_id": "s1"},
            {"id": "5", "route": "main", "status": {"ta": "included", "ft": None}, "retrieval": {"status": "not_retrieved"}},
            {"id": "6", "route": "main", "status": {"ta": "included", "ft": "included"}, "study_id": "s1"},
            {"id": "7", "route": "other", "status": {"ta": "included", "ft": "included"}, "study_id": "s2"}]
    c = E.prisma_counts(rv, recs)
    assert c["identified"]["databases"] == {"PubMed / MEDLINE": 5} and c["identified"]["registers"] == {"ClinicalTrials.gov": 2}
    assert c["removed_before_screening"]["duplicates"] == 1 and c["screened"] == 5 and c["excluded_ta"] == 1
    assert c["sought"] == 4 and c["not_retrieved"] == 1 and c["assessed"] == 3 and c["excluded_ft"] == 1
    assert c["excluded_ft_reasons"] == {crit[0]["text"]: 1}
    assert c["included_reports"] == 3 and c["included_studies"] == 2
    svg = RND.prisma_flow(c).svg()
    assert svg.startswith("<svg") and "Records screened (n = 5)" in svg
    png = RND.prisma_flow(c).png()
    assert png[:8] == b"\x89PNG\r\n\x1a\n"
    am = E.amstar2(rv, recs, [], [])
    assert len(am["items"]) == 16 and am["overall"] in ("Low", "Critically low")
    assert len(E.prisma_checklist(rv)) == 42


def test_forest_and_r_script():
    c = RND.forest_plot([{"label": "A 2010", "est": -0.7, "lo": -0.98, "hi": -0.43, "weight": 29}, {"label": "B <2022>", "est": -0.24, "lo": -0.36, "hi": -0.12, "weight": 37}],
                        [{"label": "Random effects", "est": -0.37, "lo": -1.02, "hi": 0.28, "pi": [-3.8, 3.1]}], "Mean difference, mm")
    svg = c.svg()
    assert "B &lt;2022&gt;" in svg and svg.count("<polygon") == 1
    assert c.png()[:4] == b"\x89PNG"
    fr = RND.forest_plot([{"label": "A", "est": 0.5, "lo": 0.3, "hi": 0.9, "weight": 100}], [{"label": "RE", "est": 0.5, "lo": 0.3, "hi": 0.9}], "Risk ratio", ratio=True)
    assert "Risk ratio" in fr.svg()
    rs = E.r_script({"config": {"measure": "RR", "model": "random", "tau2_method": "REML", "ci_method": "hksj"}, "studies": [{"label": "A", "yi": 0.1, "vi": 0.01}], "title": "t"})
    assert 'method = "REML", test = "knha"' in rs and "transf = exp" in rs


# ======================================================================= institutional access (policy)
def test_vault_encrypts_per_institution(monkeypatch):
    monkeypatch.setenv("SR_ACCESS_MASTER_KEY", "a-test-master-key-that-is-long-enough-123")
    blob = A.encrypt_secret("orgA", "SCOPUS-KEY-1234567890")
    assert "SCOPUS" not in json.dumps(blob)
    assert A.decrypt_secret("orgA", blob) == "SCOPUS-KEY-1234567890"
    with pytest.raises(Exception):
        A.decrypt_secret("orgB", blob)  # another institution's key can never open it
    assert A.mask("SCOPUS-KEY-1234567890") == "••••••••7890"


def test_policy_validation():
    with pytest.raises(A.PolicyError, match="never stores"):
        A.validate_entry({"product": "scopus", "route": "api_key", "password": "x"})
    with pytest.raises(A.PolicyError, match="never stores"):
        A.validate_entry({"product": "scopus", "route": "api_key", "secrets": {"username": "lib", "api_key": "abcdefghij"}})
    with pytest.raises(A.PolicyError, match="no API"):
        A.validate_entry({"product": "embase", "route": "api_key", "secrets": {"api_key": "abcdefghij"}})
    with pytest.raises(A.PolicyError, match="licence end date"):
        A.validate_entry({"product": "scopus", "route": "api_key", "secrets": {"api_key": "abcdefghij"}, "confirm_licence": True, "confirm_vendor_permits": True})
    with pytest.raises(A.PolicyError, match="vendor permits"):
        A.validate_entry({"product": "scopus", "route": "api_key", "secrets": {"api_key": "abcdefghij"}, "confirm_licence": True, "licence_end": "2027-12-31"})
    ok = A.validate_entry({"product": "scopus", "route": "api_key", "secrets": {"api_key": "abcdefghij", "inst_token": "tokentokentoken"},
                           "confirm_licence": True, "confirm_vendor_permits": True, "licence_end": "2027-12-31", "permitted_uses": {"ai_screening": True}})
    assert ok["vendor"] == "elsevier" and ok["permitted_uses"]["ai_screening"] and ok["permitted_uses"]["search"]
    sso = A.validate_entry({"product": "other", "route": "sso", "sso": {"type": "openathens", "proxy_prefix": "https://login.ezproxy.college.edu/login?url="}})
    assert sso["meta"]["sso"]["proxy_prefix"].startswith("https://")


def test_route_resolution():
    meta = E.SOURCES["scopus"]
    doc = {"_id": "k1", "product": "scopus", "vendor": "elsevier", "route": "api_key", "status": "active", "licence_end": "2030-01-01", "permitted_uses": {"ai_screening": False}}
    pending = A.resolve_route("scopus", meta, [doc], {})
    assert pending["route"] == "guided" and "confirmation" in pending["why"] and pending["ai_screening_allowed"] is False
    active = A.resolve_route("scopus", meta, [doc], {"elsevier": True})
    assert active["route"] == "api_institution" and active["ai_screening_allowed"] is False
    expired = A.resolve_route("scopus", meta, [dict(doc, licence_end="2020-01-01")], {"elsevier": True})
    assert expired["route"] == "guided" and "end date" in expired["why"]
    assert A.resolve_route("pubmed", E.SOURCES["pubmed"], [], {})["route"] == "api_open"
    assert A.resolve_route("embase", E.SOURCES["embase"], [], {})["route"] == "guided"
    sso = {"_id": "s1", "product": "other", "route": "sso", "status": "active", "meta": {"sso": {"proxy_prefix": "https://ez.college.edu/login?url="}}}
    g = A.resolve_route("cochrane", E.SOURCES["cochrane"], [sso], {})
    assert g["proxy_prefix"] == "https://ez.college.edu/login?url="
    assert A.proxied("https://www.scopus.com/x", g["proxy_prefix"]) == "https://ez.college.edu/login?url=https%3A%2F%2Fwww.scopus.com%2Fx"
    link = A.openurl_link({"base_url": "https://resolver.college.edu/openurl"}, {"doi": "10.1234/x", "title": "T", "year": 2020})
    assert link.startswith("https://resolver.college.edu/openurl?url_ver=Z39.88-2004") and "info%3Adoi%2F10.1234%2Fx" in link


# ======================================================================= connectors (mocked HTTP)
def _mock(handler):
    return httpx.MockTransport(handler)


def test_pubmed_connector_mocked():
    def h(req):
        if "esearch" in req.url.path:
            assert req.url.params["term"] == "q"
            return httpx.Response(200, json={"esearchresult": {"count": "2", "idlist": ["1", "2"]}})
        ids = req.url.params["id"].split(",")
        arts = "".join(f"<PubmedArticle><MedlineCitation><PMID>{i}</PMID><Article><ArticleTitle>T{i}</ArticleTitle></Article></MedlineCitation></PubmedArticle>" for i in ids)
        return httpx.Response(200, text=f"<PubmedArticleSet>{arts}</PubmedArticleSet>")
    res = asyncio.run(C.run("pubmed", "q", {"api_key": "k"}, transport=_mock(h)))
    assert res["count"] == 2 and [r["pmid"] for r in res["records"]] == ["1", "2"]


def test_scopus_and_wos_connectors_send_institution_keys():
    seen = {}

    def h(req):
        if "elsevier" in req.url.host:
            seen["scopus"] = (req.headers.get("X-ELS-APIKey"), req.headers.get("X-ELS-Insttoken"))
            return httpx.Response(200, json={"search-results": {"opensearch:totalResults": "1", "entry": [
                {"dc:title": "Scopus record", "prism:doi": "10.1234/s", "prism:coverDate": "2021-01-01", "author": [{"authname": "Doe J."}], "eid": "2-s2.0-1", "dc:description": "abs"}]}})
        seen["wos"] = req.headers.get("X-ApiKey")
        return httpx.Response(200, json={"metadata": {"total": 1}, "hits": [{"uid": "WOS:1", "title": "WoS record", "source": {"sourceTitle": "J", "publishYear": 2020},
                                                                              "identifiers": {"doi": "10.1234/w"}, "names": {"authors": [{"displayName": "Roe, R"}]}}]})
    s = asyncio.run(C.run("scopus", "TITLE-ABS-KEY(x)", {"api_key": "KEY1", "inst_token": "TOK1"}, transport=_mock(h)))
    w = asyncio.run(C.run("wos", "TS=(x)", {"api_key": "KEY2"}, transport=_mock(h)))
    assert seen["scopus"] == ("KEY1", "TOK1") and seen["wos"] == "KEY2"
    assert s["records"][0]["doi"] == "10.1234/s" and s["records"][0]["year"] == 2021
    assert w["records"][0]["authors"] == ["Roe, R"] and "no abstracts" in w["note"]
    with pytest.raises(C.ConnectorError):
        asyncio.run(C.run("scopus", "x", {}, transport=_mock(h)))


def test_open_connectors_mocked():
    def h(req):
        host = req.url.host
        if "ebi.ac.uk" in host:
            return httpx.Response(200, json={"hitCount": 1, "resultList": {"result": [{"id": "9", "source": "MED", "pmid": "9", "title": "E", "pubYear": "2020", "abstractText": "<b>x</b>"}]}})
        if "openalex" in host:
            return httpx.Response(200, json={"meta": {"count": 1, "next_cursor": None}, "results": [{"id": "https://openalex.org/W1", "title": "O", "publication_year": 2019,
                                             "abstract_inverted_index": {"world": [1], "hello": [0]}, "ids": {"pmid": "https://pubmed.ncbi.nlm.nih.gov/77"}, "doi": "https://doi.org/10.1234/o"}]})
        if "clinicaltrials" in host:
            return httpx.Response(200, json={"totalCount": 1, "studies": [{"protocolSection": {"identificationModule": {"nctId": "NCT1", "briefTitle": "Trial"}, "statusModule": {"startDateStruct": {"date": "2018-03"}}}}]})
        if "semanticscholar" in host:
            return httpx.Response(200, json={"total": 1, "data": [{"paperId": "p", "title": "S", "year": 2017, "externalIds": {"DOI": "10.1234/s2"}}]})
        if "unpaywall" in host:
            return httpx.Response(200, json={"best_oa_location": {"url_for_pdf": "https://x/pdf", "version": "publishedVersion"}})
        return httpx.Response(404)
    t = _mock(h)
    assert asyncio.run(C.run("europepmc", "q", {}, transport=t))["records"][0]["abstract"].strip() == "x"
    oa = asyncio.run(C.run("openalex", "q", {}, transport=t))["records"][0]
    assert oa["abstract"] == "hello world" and oa["pmid"] == "77" and oa["doi"] == "10.1234/o"
    assert asyncio.run(C.run("ctgov", "q", {}, transport=t))["records"][0]["year"] == 2018
    assert asyncio.run(C.run("semanticscholar", "q", {}, transport=t))["records"][0]["doi"] == "10.1234/s2"
    assert asyncio.run(C.unpaywall("10.1234/x", transport=t))["pdf_url"] == "https://x/pdf"
    with pytest.raises(C.ConnectorError):
        asyncio.run(C.run("embase", "q", {}, transport=t))


def test_connector_errors_are_clean():
    t = _mock(lambda req: httpx.Response(403))
    with pytest.raises(C.ConnectorError, match="refused access"):
        asyncio.run(C.run("europepmc", "q", {}, transport=t))
