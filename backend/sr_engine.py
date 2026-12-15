"""Systematic Review & Meta-analysis — review engines (no I/O).

* Protocol / PICOS eligibility assistant and mismatch checks
* Master search → per-source syntax translation, PRESS checks
* Record import (RIS, NBIB/MEDLINE, BibTeX, CSV, PubMed XML) and normalisation
* De-duplication suggestions (DOI / PMID / fuzzy title)
* Screening resolution (single, dual, AI second screener), Cohen's kappa, prioritisation
* AI criterion assessment prompt + strict parser (quotes must exist in the record)
* Risk-of-bias tools (RoB 2, ROBINS-I, NOS, QUADAS-2, MINORS) with suggested judgements
* GRADE, PRISMA 2020 counts, AMSTAR 2 self-check, methods text, R (metafor) script

Guidelines: PRISMA 2020, PRISMA-S, PRISMA-P, PRESS 2015, Cochrane Handbook,
RoB 2, ROBINS-I, GRADE, SWiM, AMSTAR 2.
"""
from __future__ import annotations

import csv
import difflib
import io
import json
import math
import re
import unicodedata
import uuid
from datetime import datetime, timezone
from typing import Any, Iterable, Optional
from xml.etree import ElementTree as ET

# --------------------------------------------------------------------------
# Constants
# --------------------------------------------------------------------------

REVIEW_TYPES = {
    "intervention": "Intervention (effect of a treatment)",
    "prognosis": "Prognostic / risk factor",
    "prevalence": "Prevalence / incidence (single-arm outcomes)",
    "diagnostic": "Diagnostic test accuracy",
    "observational": "Observational comparison (exposure)",
}
FRAMEWORKS = {
    "PICOS": ["P", "I", "C", "O", "S", "T", "L"],
    "PECOS": ["P", "E", "C", "O", "S", "T", "L"],
    "PIRD": ["P", "I", "R", "D", "S", "L"],
    "CoCoPop": ["Co", "Cx", "Pop", "O", "S", "L"],
}
ELEMENT_LABELS = {
    "P": "Population", "I": "Intervention", "E": "Exposure", "C": "Comparator", "O": "Outcome", "S": "Study design",
    "T": "Timing / follow-up", "L": "Limits (language, years)", "R": "Reference standard", "D": "Diagnosis of interest",
    "Co": "Condition", "Cx": "Context", "Pop": "Population",
}
REQUIRED_ELEMENTS = {
    "intervention": ["P", "I", "C", "O", "S"],
    "observational": ["P", "E", "C", "O", "S"],
    "prognosis": ["P", "O", "S"],
    "prevalence": ["P", "O", "S"],
    "diagnostic": ["P", "I", "R", "D", "S"],
}
FRAMEWORK_FOR_TYPE = {"intervention": "PICOS", "observational": "PECOS", "prognosis": "PICOS", "prevalence": "CoCoPop", "diagnostic": "PIRD"}

STAGES = ("ta", "ft")  # title/abstract, full text
DECISIONS = ("include", "exclude", "maybe")
SCREENING_MODES = ("single", "single_verify", "dual")

LICENSED_SOURCES = {"scopus", "wos", "embase", "cochrane"}

SOURCES = {
    "pubmed": {"label": "PubMed / MEDLINE", "type": "database", "live": True, "licensed": False},
    "europepmc": {"label": "Europe PMC", "type": "database", "live": True, "licensed": False},
    "scopus": {"label": "Scopus", "type": "database", "live": True, "licensed": True, "vendor": "elsevier"},
    "wos": {"label": "Web of Science Core Collection", "type": "database", "live": True, "licensed": True, "vendor": "clarivate"},
    "embase": {"label": "Embase", "type": "database", "live": False, "licensed": True, "vendor": "elsevier"},
    "cochrane": {"label": "Cochrane Library (CENTRAL)", "type": "trials_database", "live": False, "licensed": True, "vendor": "wiley"},
    "openalex": {"label": "OpenAlex", "type": "open_index", "live": True, "licensed": False},
    "semanticscholar": {"label": "Semantic Scholar", "type": "open_index", "live": True, "licensed": False},
    "core": {"label": "CORE (open-access repositories)", "type": "repository", "live": False, "licensed": False},
    "doaj": {"label": "DOAJ", "type": "repository", "live": False, "licensed": False},
    "base": {"label": "BASE", "type": "repository", "live": False, "licensed": False},
    "scholar": {"label": "Google Scholar", "type": "search_engine", "live": False, "licensed": False},
    "lens": {"label": "Lens.org", "type": "search_engine", "live": False, "licensed": False},
    "dimensions": {"label": "Dimensions", "type": "search_engine", "live": False, "licensed": False},
    "web": {"label": "General web search", "type": "search_engine", "live": False, "licensed": False},
    "ctgov": {"label": "ClinicalTrials.gov", "type": "register", "live": True, "licensed": False},
    "ictrp": {"label": "WHO ICTRP", "type": "register", "live": False, "licensed": False},
    "ctri": {"label": "CTRI (India)", "type": "register", "live": False, "licensed": False},
    "citation": {"label": "Citation chasing (OpenAlex / Crossref)", "type": "other", "live": True, "licensed": False},
    "other": {"label": "Other (hand search, experts)", "type": "other", "live": False, "licensed": False},
}
GUIDED_URLS = {
    "pubmed": "https://pubmed.ncbi.nlm.nih.gov/?term={q}",
    "europepmc": "https://europepmc.org/search?query={q}",
    "scopus": "https://www.scopus.com/search/form.uri?display=advanced",
    "wos": "https://www.webofscience.com/wos/woscc/advanced-search",
    "embase": "https://www.embase.com/search/advanced",
    "cochrane": "https://www.cochranelibrary.com/advanced-search",
    "openalex": "https://openalex.org/works?search={q}",
    "semanticscholar": "https://www.semanticscholar.org/search?q={q}",
    "core": "https://core.ac.uk/search?q={q}",
    "doaj": "https://doaj.org/search/articles",
    "base": "https://www.base-search.net/Search/Results?lookfor={q}",
    "scholar": "https://scholar.google.com/scholar?q={q}",
    "lens": "https://www.lens.org/lens/search/scholar/list?q={q}",
    "dimensions": "https://app.dimensions.ai/discover/publication?search_text={q}",
    "web": "https://www.bing.com/search?q={q}",
    "ctgov": "https://clinicaltrials.gov/search?term={q}",
    "ictrp": "https://trialsearch.who.int/",
    "ctri": "https://ctri.nic.in/Clinicaltrials/advancesearchmain.php",
}

# Cochrane Highly Sensitive Search Strategy (sensitivity-maximising version, PubMed)
COCHRANE_HSSS_PUBMED = ("(randomized controlled trial[pt] OR controlled clinical trial[pt] OR randomized[tiab] OR placebo[tiab] "
                        "OR drug therapy[sh] OR randomly[tiab] OR trial[tiab] OR groups[tiab]) NOT (animals[mh] NOT humans[mh])")


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def new_id() -> str:
    return uuid.uuid4().hex[:12]


def _clean(s: Any, n: int = 500) -> str:
    return re.sub(r"\s+", " ", str(s or "")).strip()[:n]


def norm_text(s: str) -> str:
    s = unicodedata.normalize("NFKD", s or "")
    s = "".join(ch for ch in s if not unicodedata.combining(ch))
    s = s.lower()
    s = re.sub(r"<[^>]+>", " ", s)
    s = re.sub(r"[^a-z0-9 ]+", " ", s)
    return re.sub(r"\s+", " ", s).strip()


# --------------------------------------------------------------------------
# Protocol + eligibility criteria
# --------------------------------------------------------------------------

def blank_protocol(review_type: str = "intervention") -> dict:
    fw = FRAMEWORK_FOR_TYPE.get(review_type, "PICOS")
    return {
        "review_type": review_type, "framework": fw, "question": "",
        "elements": {e: {"include": [], "exclude": [], "notes": ""} for e in FRAMEWORKS[fw]},
        "outcomes": [], "subgroups": [], "registration": {"registry": "", "id": "", "not_registered_reason": ""},
        "planned_sources": ["pubmed", "europepmc", "cochrane", "scopus", "wos", "scholar", "ctgov"],
        "limits": {"languages": [], "year_from": None, "year_to": None, "justification": ""},
        "min_follow_up_months": None, "unit_of_analysis": "",
        "coi_statement": "", "funding_statement": "",
    }


def _crit(text: str, kind: str, element: str, origin: str = "user", keywords: Optional[list] = None) -> dict:
    text = _clean(text, 300)
    kws = keywords if keywords is not None else _keywords_from(text)
    return {"id": new_id(), "text": text, "kind": kind, "element": element, "origin": origin, "keywords": kws}


_STOP = set("a an and or the of in on for with without to from by at as vs versus compared than any all at least more less patients "
            "study studies adults adult months month years year mm based".split())


def _keywords_from(text: str) -> list[str]:
    toks = [t for t in norm_text(text).split() if t not in _STOP and len(t) > 2 and not t.isdigit()]
    out: list[str] = []
    for t in toks:
        if t not in out:
            out.append(t)
    return out[:8]


def sanitize_criterion(c: dict) -> dict:
    kind = c.get("kind") if c.get("kind") in ("include", "exclude") else "include"
    el = c.get("element") or "P"
    kws = c.get("keywords")
    kws = [norm_text(k) for k in kws if norm_text(k)][:12] if isinstance(kws, list) else _keywords_from(c.get("text", ""))
    return {"id": c.get("id") or new_id(), "text": _clean(c.get("text"), 300), "kind": kind, "element": el,
            "origin": c.get("origin") or "user", "keywords": kws}


def sanitize_outcome(o: dict) -> dict:
    otype = o.get("type") if o.get("type") in ("continuous", "binary", "proportion", "rate", "time_to_event", "diagnostic") else "continuous"
    return {"id": o.get("id") or new_id(), "name": _clean(o.get("name"), 120), "type": otype, "primary": bool(o.get("primary")),
            "unit": _clean(o.get("unit"), 20), "timepoint": _clean(o.get("timepoint"), 60),
            "reference_point": _clean(o.get("reference_point"), 120), "baseline": _clean(o.get("baseline"), 60),
            "definition": _clean(o.get("definition"), 300), "mcid": _num_or_none(o.get("mcid")),
            "direction": o.get("direction") if o.get("direction") in ("lower_better", "higher_better") else "lower_better"}


def _num_or_none(v):
    try:
        f = float(v)
        return f if math.isfinite(f) else None
    except (TypeError, ValueError):
        return None


# Implant-dentistry outcome knowledge used by the assistant (definitional gaps to flag)
OUTCOME_HINTS = [
    {"match": ["marginal bone", "crestal bone", "mbl", "cbl", "bone loss", "bone level"],
     "needs": ["reference_point", "baseline", "unit"],
     "advice": "Define the reference point (implant shoulder, platform or first thread), the baseline radiograph (placement or loading) and mm.",
     "suggest_unit": "mm"},
    {"match": ["survival", "failure", "implant loss"],
     "needs": ["definition", "timepoint"],
     "advice": "Define survival (implant in situ) vs success criteria, the unit (implant or patient) and the time point.",
     "suggest_type": "proportion"},
    {"match": ["success"],
     "needs": ["definition"],
     "advice": "Name the success criteria used (e.g. Albrektsson 1986, Buser 1990, ICOI Pisa 2008); they differ between studies."},
    {"match": ["isq", "stability", "rfa"],
     "needs": ["timepoint", "definition"],
     "advice": "ISQ: record the device (Osstell / Penguin) and time point; values are not interchangeable across devices."},
    {"match": ["pink esthetic", "pes", "wes", "aesthetic", "esthetic"],
     "needs": ["definition", "timepoint"],
     "advice": "Name the index (PES Fürhauser 2005, PES/WES Belser 2009) — scales differ."},
    {"match": ["peri implantitis", "peri-implantitis", "mucositis"],
     "needs": ["definition"],
     "advice": "Use a case definition (e.g. 2017 World Workshop: BOP/suppuration + bone loss ≥3 mm / PD ≥6 mm)."},
    {"match": ["probing", "pocket depth", "bop", "bleeding"],
     "needs": ["unit", "definition"],
     "advice": "State sites per implant (4 or 6) and how values were summarised (mean, deepest site)."},
]


def suggest_protocol(question: str, review_type: str = "intervention") -> dict:
    """Rule-based first draft of PICOS + criteria from a question. The AI assistant can refine it."""
    q = _clean(question, 600)
    p = blank_protocol(review_type)
    p["question"] = q
    low = q.lower()
    parts: dict[str, str] = {}
    m = re.search(r"\bin (.+?),?\s+(?:does|do|is|are|can|will|what|how)\b", low)
    if m:
        parts["P"] = m.group(1)
    m = re.search(r"\b(?:does|do|is|are|can|will)\s+(.+?)\s+(?:compared with|compared to|versus|vs\.?|than)\s+(.+?)\s+"
                  r"(?:reduce|increase|improve|affect|change|lower|raise|result|lead|influence|alter|decrease)\s+(.+?)(?:\?|$)", low)
    if m:
        parts["I"], parts["C"], parts["O"] = m.group(1), m.group(2), m.group(3)
    else:
        m = re.search(r"\b(?:does|do|is|are|can|will)\s+(.+?)\s+(?:reduce|increase|improve|affect|change|lower|raise|influence|alter|decrease)\s+(.+?)"
                      r"(?:\s+(?:compared with|compared to|versus|vs\.?)\s+(.+?))?(?:\?|$)", low)
        if m:
            parts["I"], parts["O"] = m.group(1), m.group(2)
            if m.group(3):
                parts["C"] = m.group(3)
    def strip(s):
        return re.sub(r"\s+(?:abutments?|implants?)$", lambda mm: mm.group(0), s.strip(" ,.?"))
    ielem = "E" if review_type == "observational" else "I"
    for k, v in parts.items():
        key = ielem if k == "I" else k
        if key in p["elements"] and v:
            p["elements"][key]["include"].append(_crit(strip(v), "include", key, "assistant"))
    if "O" in parts:
        name = strip(parts["O"])
        p["outcomes"].append(sanitize_outcome({"name": name, "primary": True, "type": "continuous"}))
        for h in OUTCOME_HINTS:
            if any(t in name.lower() for t in h["match"]):
                if h.get("suggest_unit"):
                    p["outcomes"][0]["unit"] = h["suggest_unit"]
                if h.get("suggest_type"):
                    p["outcomes"][0]["type"] = h["suggest_type"]
    if "P" in p["elements"]:
        if "adult" in low:
            p["elements"]["P"]["exclude"].append(_crit("Under 18 years", "exclude", "P", "assistant", ["children", "adolescents", "paediatric"]))
        if "partially edentulous" in low:
            p["elements"]["P"]["exclude"].append(_crit("Fully edentulous (complete-arch / overdenture) patients", "exclude", "P", "assistant",
                                                       ["edentulous", "overdenture", "complete arch", "full arch"]))
    if "S" in p["elements"]:
        if review_type == "intervention":
            p["elements"]["S"]["include"].append(_crit("Randomised controlled trials (parallel or split-mouth)", "include", "S", "assistant",
                                                       ["randomized", "randomised", "rct", "split mouth"]))
            p["elements"]["S"]["exclude"].append(_crit("Non-randomised studies, animal and in-vitro studies", "exclude", "S", "assistant",
                                                       ["animal", "in vitro", "dogs", "finite element", "retrospective"]))
        else:
            p["elements"]["S"]["include"].append(_crit("Cohort, case-control and cross-sectional studies", "include", "S", "assistant"))
            p["elements"]["S"]["exclude"].append(_crit("Case reports, animal and in-vitro studies", "exclude", "S", "assistant",
                                                       ["case report", "animal", "in vitro"]))
    if "T" in p["elements"]:
        p["elements"]["T"]["include"].append(_crit("Follow-up of at least 12 months after loading", "include", "T", "assistant", ["12 months", "1 year"]))
        p["min_follow_up_months"] = 12
    if "C" in p["elements"] and "C" in parts and "I" in parts:
        p["elements"]["C"]["exclude"].append(_crit(f"All arms receive {strip(parts['I'])} (no {strip(parts['C'])} comparator)", "exclude", "C", "assistant"))
    return p


def protocol_checks(review: dict) -> list[dict]:
    """Mismatch / gap checks. Each: {id, severity: error|warning|info, element, message, fix}."""
    p = review.get("protocol") or {}
    out: list[dict] = []
    rtype = p.get("review_type", "intervention")
    els = p.get("elements") or {}

    def add(cid, sev, el, msg, fix=""):
        out.append({"id": cid, "severity": sev, "element": el, "message": msg, "fix": fix})

    if not _clean(p.get("question")):
        add("question_missing", "error", "", "The review question is empty.", "Write the question in PICOS form.")
    for el in REQUIRED_ELEMENTS.get(rtype, []):
        e = els.get(el) or {}
        if not e.get("include"):
            add(f"missing_{el}", "error", el, f"{ELEMENT_LABELS.get(el, el)}: no inclusion criterion.", f"Add at least one inclusion criterion for {ELEMENT_LABELS.get(el, el)}.")
    # contradictions: same keywords in include and exclude of one element
    for el, e in els.items():
        inc = {k for c in e.get("include", []) for k in c.get("keywords", [])}
        for c in e.get("exclude", []):
            clash = set(c.get("keywords", [])) & inc
            if clash and len(clash) >= max(1, len(set(c.get("keywords", []))) // 2 + (1 if len(c.get("keywords", [])) > 3 else 0)):
                add(f"clash_{c['id']}", "warning", el, f"{ELEMENT_LABELS.get(el, el)}: exclusion “{c['text']}” overlaps an inclusion criterion ({', '.join(sorted(clash))}).",
                    "Reword one of them so a record cannot meet both.")
    # outcomes
    outcomes = p.get("outcomes") or []
    if not outcomes:
        add("no_outcome", "error", "O", "No outcomes are defined.", "Add the primary outcome with its measure and time point.")
    elif not any(o.get("primary") for o in outcomes):
        add("no_primary", "warning", "O", "No outcome is marked primary.", "Mark one outcome as primary (PRISMA-P item 13).")
    for o in outcomes:
        name = (o.get("name") or "").lower()
        for h in OUTCOME_HINTS:
            if any(t in name for t in h["match"]):
                missing = [f for f in h["needs"] if not o.get(f)]
                if missing:
                    add(f"outcome_{o['id']}_{'_'.join(missing)}", "warning", "O",
                        f"Outcome “{o.get('name')}”: {', '.join(m.replace('_', ' ') for m in missing)} not defined.", h["advice"])
                break
        if not o.get("timepoint"):
            add(f"outcome_{o['id']}_timepoint", "warning", "O", f"Outcome “{o.get('name')}”: no time point.", "State when it is measured (e.g. 12 months after loading).")
    # timing
    if "T" in els and not els["T"].get("include") and not p.get("min_follow_up_months"):
        add("timing_missing", "warning", "T", "Minimum follow-up is not defined.", "Set a minimum follow-up so short studies are handled consistently.")
    for o in outcomes:
        if o.get("baseline") and "placement" in o["baseline"].lower() and any("loading" in (c.get("text") or "").lower() for c in (els.get("T") or {}).get("include", [])):
            add(f"baseline_conflict_{o['id']}", "warning", "T",
                f"Outcome “{o.get('name')}” uses a placement baseline but the follow-up criterion counts from loading.",
                "Use one reference event, or record the baseline as a moderator.")
    # design + search filter
    s_inc = " ".join(c.get("text", "").lower() for c in (els.get("S") or {}).get("include", []))
    strings = (review.get("search") or {}).get("blocks") or []
    filt = (review.get("search") or {}).get("design_filter")
    if ("randomi" in s_inc or "rct" in s_inc) and filt == "pubmed_pt":
        add("rct_pt_filter", "warning", "S", "The PubMed RCT publication-type tag misses trials that are not yet indexed.",
            "Use the Cochrane highly sensitive RCT filter instead.")
    # limits
    lim = p.get("limits") or {}
    langs = [x for x in lim.get("languages") or [] if x]
    if langs and not lim.get("justification"):
        add("language_limit", "warning", "L", f"Language limit ({', '.join(langs)}) without a reason risks language bias.",
            "Remove the limit, or justify it (AMSTAR 2 item 4).")
    if (lim.get("year_from") or lim.get("year_to")) and not lim.get("justification"):
        add("year_limit", "info", "L", "Date limits are set without a justification.", "State why (e.g. the technique was introduced in that year).")
    # sources
    planned = p.get("planned_sources") or []
    dbs = [s for s in planned if SOURCES.get(s, {}).get("type") in ("database", "trials_database")]
    if len(dbs) < 2:
        add("few_databases", "error", "", "Fewer than two bibliographic databases are planned.", "Search at least two databases (AMSTAR 2 item 4).")
    if not any(SOURCES.get(s, {}).get("type") == "register" for s in planned):
        add("no_registers", "info", "", "No trial register is planned.", "Add ClinicalTrials.gov / WHO ICTRP / CTRI to find unpublished trials.")
    # search coverage of concepts
    if strings:
        covered = " ".join(norm_text(t.get("text", "")) for b in strings for t in b.get("terms", []))
        for el in ("I", "E", "O", "P"):
            for c in (els.get(el) or {}).get("include", []):
                kws = c.get("keywords") or []
                if kws and not any(k in covered for k in kws):
                    add(f"search_gap_{c['id']}", "warning", el, f"Search strategy has no term for “{c['text']}”.",
                        "Add synonyms or subject headings for this concept, or confirm it is screened, not searched.")
    elif review.get("stage_reached", 0) >= 2:
        add("no_search", "error", "", "No search strategy has been written.", "Build the concept blocks in Search.")
    # registration
    reg = p.get("registration") or {}
    if not reg.get("id") and not reg.get("not_registered_reason"):
        add("not_registered", "warning", "", "The protocol has no registration (PROSPERO / OSF).", "Register it, or give the reason (AMSTAR 2 item 2).")
    # dissertation screening rule
    scr = review.get("screening") or {}
    if review.get("is_dissertation") and scr.get("mode") != "dual":
        add("dissertation_dual", "error", "", "Dissertation reviews need two independent human reviewers.", "Set screening to dual review.")
    # subgroups planned but not in extraction form
    form_keys = {f.get("key") for f in (review.get("extraction_form") or {}).get("fields", [])}
    for sg in p.get("subgroups") or []:
        key = sg.get("field") if isinstance(sg, dict) else None
        if key and form_keys and key not in form_keys:
            add(f"subgroup_{key}", "warning", "", f"Planned subgroup “{sg.get('label', key)}” has no extraction field.", "Add the field to the extraction form.")
    return out


def all_criteria(protocol: dict) -> list[dict]:
    out = []
    for el, e in (protocol.get("elements") or {}).items():
        for c in e.get("include", []):
            out.append({**c, "element": el, "kind": "include"})
        for c in e.get("exclude", []):
            out.append({**c, "element": el, "kind": "exclude"})
    return out


# --------------------------------------------------------------------------
# Search strategy: concept blocks → per-source syntax
# --------------------------------------------------------------------------

def sanitize_blocks(blocks: Any) -> list[dict]:
    out = []
    for b in (blocks or [])[:12]:
        terms = []
        for t in (b.get("terms") or [])[:60]:
            txt = _clean(t.get("text"), 120)
            if not txt:
                continue
            ttype = t.get("type") if t.get("type") in ("free", "mesh", "emtree") else "free"
            terms.append({"text": txt, "type": ttype, "explode": t.get("explode", True) is not False})
        out.append({"id": b.get("id") or new_id(), "name": _clean(b.get("name"), 60) or "Concept", "element": b.get("element") or "",
                    "terms": terms, "not": bool(b.get("not"))})
    return out


def _q(term: str) -> str:
    return f'"{term}"' if (" " in term or "-" in term) and not term.startswith('"') else term


def _fmt_term(src: str, t: dict) -> Optional[str]:
    txt, typ = t["text"], t["type"]
    if src == "pubmed":
        if typ == "mesh":
            return f'"{txt}"[Mesh]' if t.get("explode", True) else f'"{txt}"[Mesh:NoExp]'
        if typ == "emtree":
            return None
        return f"{_q(txt)}[tiab]"
    if src == "europepmc":
        if typ == "mesh":
            return f'MESH:"{txt}"'
        if typ == "emtree":
            return None
        return f"(TITLE:{_q(txt)} OR ABSTRACT:{_q(txt)})"
    if src == "scopus":
        if typ != "free":
            return f'TITLE-ABS-KEY("{txt}")'
        return f"TITLE-ABS-KEY({_q(txt)})"
    if src == "wos":
        return f"TS=({_q(txt)})"
    if src == "embase":
        if typ == "emtree":
            return f"'{txt}'/exp" if t.get("explode", True) else f"'{txt}'/de"
        if typ == "mesh":
            return f"'{txt}':ti,ab,kw"
        return f"'{txt}':ti,ab,kw" if " " in txt else f"{txt}:ti,ab,kw"
    if src == "cochrane":
        if typ == "mesh":
            return f'[mh "{txt}"]' if t.get("explode", True) else f'[mh ^"{txt}"]'
        if typ == "emtree":
            return None
        return f"{_q(txt)}:ti,ab,kw"
    if src in ("scholar", "openalex", "core", "base", "lens", "dimensions", "web", "ctgov", "ictrp", "ctri", "doaj", "semanticscholar"):
        if typ == "emtree":
            return None
        return _q(txt.replace("*", "")) if src in ("scholar", "semanticscholar", "web") else _q(txt)
    return _q(txt)


def translate(blocks: list[dict], src: str, design_filter: str = "none", limits: Optional[dict] = None) -> dict:
    """Return {'query', 'warnings'} for one source."""
    warnings: list[str] = []
    parts, nots = [], []
    for b in blocks:
        terms = [x for x in (_fmt_term(src, t) for t in b["terms"]) if x]
        if not terms:
            if b["terms"]:
                warnings.append(f"Block “{b['name']}” has no terms usable in {SOURCES.get(src, {}).get('label', src)}.")
            continue
        if src == "semanticscholar":
            terms = terms[:2]
        grp = "(" + " OR ".join(terms) + ")" if len(terms) > 1 else terms[0]
        (nots if b.get("not") else parts).append(grp)
    if src == "semanticscholar":
        query = " ".join(p.strip("()").split(" OR ")[0] for p in parts)
        warnings.append("Semantic Scholar does not support Boolean logic; a keyword query is used — screen as a supplementary source.")
    else:
        query = " AND ".join(parts)
        if nots:
            query = f"({query}) NOT " + " NOT ".join(nots) if query else ""
    if src == "pubmed":
        if design_filter == "cochrane_hsss":
            query = f"({query}) AND {COCHRANE_HSSS_PUBMED}" if query else ""
        elif design_filter == "pubmed_pt":
            query = f"({query}) AND randomized controlled trial[pt]" if query else ""
            warnings.append("Publication-type filter misses trials not yet indexed; prefer the Cochrane highly sensitive filter.")
    elif design_filter in ("cochrane_hsss", "pubmed_pt") and src in ("scopus", "wos", "embase", "europepmc"):
        rct = {"scopus": 'TITLE-ABS-KEY(random* OR "clinical trial" OR placebo)',
               "wos": 'TS=(random* OR "clinical trial" OR placebo)',
               "embase": "(random*:ti,ab,kw OR 'randomized controlled trial'/exp OR placebo:ti,ab,kw)",
               "europepmc": '(TITLE:random* OR ABSTRACT:random* OR PUB_TYPE:"Randomized Controlled Trial")'}[src]
        query = f"({query}) AND {rct}" if query else ""
    lim = limits or {}
    yf, yt = lim.get("year_from"), lim.get("year_to")
    if (yf or yt) and query:
        if src == "pubmed":
            query += f' AND ("{yf or 1800}/01/01"[dp] : "{yt or 3000}/12/31"[dp])'
        elif src == "scopus":
            if yf:
                query += f" AND PUBYEAR > {int(yf) - 1}"
            if yt:
                query += f" AND PUBYEAR < {int(yt) + 1}"
        elif src == "wos":
            query += f" AND PY=({yf or 1900}-{yt or 2100})"
        elif src == "europepmc":
            query += f" AND (PUB_YEAR:[{yf or 1800} TO {yt or 3000}])"
    if src == "scholar":
        if len(query) > 256:
            warnings.append(f"Google Scholar accepts about 256 characters; this string has {len(query)}. Split it into several searches.")
        if "*" in "".join(t["text"] for b in blocks for t in b["terms"]):
            warnings.append("Google Scholar has no truncation: '*' was removed; add word variants instead.")
        warnings.append("Google Scholar sorts by relevance and has no bulk export: set how many results you will screen (reported in PRISMA-S).")
    if src in ("embase",) and not any(t["type"] == "emtree" for b in blocks for t in b["terms"]):
        warnings.append("No Emtree headings: add Emtree terms for Embase (MeSH terms are searched as text).")
    if src == "pubmed" and not any(t["type"] == "mesh" for b in blocks for t in b["terms"]):
        warnings.append("No MeSH headings: add MeSH terms for PubMed (PRESS item: subject headings).")
    return {"query": query, "warnings": warnings}


def press_checks(blocks: list[dict], translations: dict) -> list[dict]:
    """Automatic PRESS 2015 checks; reviewer still signs off each element."""
    items = []
    all_terms = [t for b in blocks for t in b["terms"]]

    def item(key, label, ok, detail):
        items.append({"key": key, "label": label, "auto_ok": ok, "detail": detail})

    item("translation", "Translation of the research question", bool(blocks) and all(b["terms"] for b in blocks),
         "Every concept block has terms." if blocks else "No concept blocks.")
    bad_case = [q for q in (v.get("query", "") for v in translations.values()) if re.search(r"\b(and|or|not)\b(?=\s*\()", q)]
    balanced = all(q.count("(") == q.count(")") for q in (v.get("query", "") for v in translations.values()))
    item("boolean", "Boolean and proximity operators", balanced and not bad_case,
         "Parentheses balanced; operators upper case." if balanced and not bad_case else "Check parentheses / operator case.")
    item("subject_headings", "Subject headings", any(t["type"] in ("mesh", "emtree") for t in all_terms),
         "MeSH / Emtree present." if any(t["type"] in ("mesh", "emtree") for t in all_terms) else "No subject headings.")
    free = [t for t in all_terms if t["type"] == "free"]
    item("text_words", "Text word searching (free text)", len(free) >= len(blocks),
         f"{len(free)} free-text terms across {len(blocks)} blocks.")
    dupes = len(all_terms) - len({(t['text'].lower(), t['type']) for t in all_terms})
    item("spelling", "Spelling, syntax and line numbers", dupes == 0, "No duplicate terms." if dupes == 0 else f"{dupes} duplicate term(s).")
    item("limits", "Limits and filters", True, "Review the design filter and date / language limits.")
    return items


# --------------------------------------------------------------------------
# Record import / normalisation
# --------------------------------------------------------------------------

def empty_record() -> dict:
    return {"title": "", "abstract": "", "authors": [], "year": None, "journal": "", "volume": "", "issue": "", "pages": "",
            "doi": "", "pmid": "", "pmcid": "", "url": "", "keywords": [], "language": "", "pub_types": [], "ext_ids": {}}


def norm_doi(d: str) -> str:
    d = (d or "").strip().lower()
    d = re.sub(r"^(https?://(dx\.)?doi\.org/|doi:\s*)", "", d)
    m = re.search(r"10\.\d{4,9}/\S+", d)
    return m.group(0).rstrip(".,;)") if m else ""


def _year(v) -> Optional[int]:
    m = re.search(r"(1[89]\d\d|20\d\d)", str(v or ""))
    return int(m.group(1)) if m else None


def finish_record(r: dict) -> dict:
    r["title"] = _clean(r.get("title"), 600).rstrip(".")
    r["abstract"] = _clean(r.get("abstract"), 8000)
    r["authors"] = [_clean(a, 120) for a in r.get("authors") or [] if _clean(a)][:60]
    r["doi"] = norm_doi(r.get("doi", ""))
    r["pmid"] = re.sub(r"\D", "", str(r.get("pmid") or ""))[:12]
    r["journal"] = _clean(r.get("journal"), 300)
    r["keywords"] = [_clean(k, 80) for k in r.get("keywords") or [] if _clean(k)][:40]
    r["pub_types"] = [_clean(k, 80) for k in r.get("pub_types") or [] if _clean(k)][:20]
    if not isinstance(r.get("year"), int):
        r["year"] = _year(r.get("year"))
    return r


RIS_MAP = {"TI": "title", "T1": "title", "CT": "title", "AB": "abstract", "N2": "abstract", "AU": "authors", "A1": "authors", "A2": None,
           "PY": "year", "Y1": "year", "DA": "year_da", "JO": "journal", "JF": "journal", "T2": "journal_t2", "JA": "journal_ja", "VL": "volume",
           "IS": "issue", "SP": "sp", "EP": "ep", "DO": "doi", "UR": "url", "KW": "keywords", "LA": "language", "AN": "an", "M3": "pubtype", "TY": "ty"}


def parse_ris(text: str) -> list[dict]:
    recs, cur = [], None
    for raw in text.splitlines():
        line = raw.rstrip("\r")
        m = re.match(r"^([A-Z][A-Z0-9])  -\s?(.*)$", line)
        if not m:
            if cur is not None and line.strip() and cur.get("_last"):
                k = cur["_last"]
                if k in ("abstract", "title"):
                    cur[k] = (cur.get(k, "") + " " + line.strip()).strip()
            continue
        tag, val = m.group(1), m.group(2).strip()
        if tag == "TY":
            cur = empty_record()
            cur["_ty"] = val
            continue
        if cur is None:
            continue
        if tag == "ER":
            r = cur
            r["pages"] = "-".join(x for x in (r.pop("sp", ""), r.pop("ep", "")) if x)
            if not r.get("journal"):
                r["journal"] = r.pop("journal_t2", "") or r.pop("journal_ja", "")
            if not r.get("year"):
                r["year"] = r.get("year_da")
            an = r.pop("an", "")
            if an and re.fullmatch(r"\d{5,9}", an.strip()):
                r["pmid"] = an.strip()
            for k in ("journal_t2", "journal_ja", "year_da", "_last", "_ty", "pubtype"):
                r.pop(k, None)
            recs.append(finish_record(r))
            cur = None
            continue
        key = RIS_MAP.get(tag)
        if not key:
            if tag == "ID" and re.fullmatch(r"\d{5,9}", val):
                cur["pmid"] = val
            continue
        if key == "authors":
            cur["authors"].append(val)
        elif key == "keywords":
            cur["keywords"].append(val)
        elif key in ("title",) and cur.get("title"):
            pass
        elif key == "abstract" and cur.get("abstract"):
            cur["abstract"] += " " + val
        elif key == "doi":
            cur["doi"] = val
        elif key == "pubtype":
            cur["pub_types"].append(val)
        else:
            cur[key] = val
        cur["_last"] = key
    return recs


def parse_nbib(text: str) -> list[dict]:
    """PubMed / MEDLINE format (.nbib, .txt)."""
    recs, cur, last = [], None, None
    for raw in text.splitlines() + [""]:
        line = raw.rstrip("\r")
        if not line.strip():
            if cur and (cur.get("title") or cur.get("pmid")):
                recs.append(finish_record(cur))
            cur, last = None, None
            continue
        m = re.match(r"^([A-Z]{2,4})\s*- (.*)$", line)
        if m:
            tag, val = m.group(1), m.group(2).strip()
            if cur is None:
                cur = empty_record()
            last = tag
            if tag == "PMID":
                cur["pmid"] = val
            elif tag == "TI":
                cur["title"] = val
            elif tag == "AB":
                cur["abstract"] = val
            elif tag == "FAU":
                cur["authors"].append(val)
            elif tag == "AU":
                cur.setdefault("_au", []).append(val)
            elif tag == "DP":
                cur["year"] = val
            elif tag in ("JT",):
                cur["journal"] = val
            elif tag == "TA" and not cur.get("journal"):
                cur["journal"] = val
            elif tag == "VI":
                cur["volume"] = val
            elif tag == "IP":
                cur["issue"] = val
            elif tag == "PG":
                cur["pages"] = val
            elif tag in ("AID", "LID") and "[doi]" in val:
                cur["doi"] = val.replace("[doi]", "").strip()
            elif tag == "PMC":
                cur["pmcid"] = val
            elif tag == "LA":
                cur["language"] = val
            elif tag == "PT":
                cur["pub_types"].append(val)
            elif tag in ("MH", "OT"):
                cur["keywords"].append(val.replace("*", ""))
        elif cur is not None and last and line.startswith("      "):
            cont = line.strip()
            if last == "TI":
                cur["title"] += " " + cont
            elif last == "AB":
                cur["abstract"] += " " + cont
    for r in recs:
        au = r.pop("_au", [])
        if not r["authors"] and au:
            r["authors"] = au
    return recs


def parse_bibtex(text: str) -> list[dict]:
    recs = []
    for m in re.finditer(r"@(\w+)\s*\{\s*([^,]*),(.*?)\n\}\s*(?=@|\Z)", text, re.S):
        body = m.group(3)
        fields = {}
        for fm in re.finditer(r"(\w+)\s*=\s*(\{((?:[^{}]|\{[^{}]*\})*)\}|\"([^\"]*)\"|(\d+))\s*,?", body, re.S):
            val = fm.group(3) if fm.group(3) is not None else (fm.group(4) if fm.group(4) is not None else fm.group(5))
            fields[fm.group(1).lower()] = re.sub(r"[{}]", "", val or "")
        r = empty_record()
        r["title"] = fields.get("title", "")
        r["abstract"] = fields.get("abstract", "")
        r["authors"] = [a.strip() for a in fields.get("author", "").split(" and ") if a.strip()]
        r["year"] = fields.get("year")
        r["journal"] = fields.get("journal") or fields.get("booktitle", "")
        r["volume"], r["issue"], r["pages"] = fields.get("volume", ""), fields.get("number", ""), fields.get("pages", "").replace("--", "-")
        r["doi"], r["url"] = fields.get("doi", ""), fields.get("url", "")
        r["pmid"] = fields.get("pmid", "")
        r["keywords"] = [k.strip() for k in re.split(r"[;,]", fields.get("keywords", "")) if k.strip()]
        recs.append(finish_record(r))
    return recs


CSV_ALIASES = {
    "title": ["title", "article title", "document title", "ti"],
    "abstract": ["abstract", "ab", "summary"],
    "authors": ["authors", "author", "author full names", "au", "author(s)"],
    "year": ["year", "publication year", "py", "pubyear", "date"],
    "journal": ["journal", "source title", "source", "publication title", "so", "journal/book"],
    "doi": ["doi", "di"],
    "pmid": ["pmid", "pubmed id", "pubmedid"],
    "volume": ["volume", "vl"], "issue": ["issue", "is"], "pages": ["pages", "page"],
    "keywords": ["keywords", "author keywords", "de", "index keywords"],
    "url": ["url", "link"],
    "language": ["language", "language of original document", "la"],
}


def parse_csv(text: str) -> list[dict]:
    sample = text[:4096]
    try:
        dialect = csv.Sniffer().sniff(sample, delimiters=",;\t")
    except csv.Error:
        dialect = csv.excel
    reader = csv.DictReader(io.StringIO(text), dialect=dialect)
    cols = {c.lower().strip().lstrip("﻿"): c for c in (reader.fieldnames or [])}
    mapping = {}
    for key, al in CSV_ALIASES.items():
        for a in al:
            if a in cols:
                mapping[key] = cols[a]
                break
    if "title" not in mapping:
        raise ValueError("CSV needs a Title column")
    recs = []
    for row in reader:
        r = empty_record()
        for key, col in mapping.items():
            val = row.get(col) or ""
            if key == "authors":
                r["authors"] = [a.strip() for a in re.split(r";|\s+and\s+", val) if a.strip()]
            elif key == "keywords":
                r["keywords"] = [k.strip() for k in re.split(r"[;,]", val) if k.strip()]
            else:
                r[key] = val
        if _clean(r["title"]):
            recs.append(finish_record(r))
    return recs


def parse_pubmed_xml(text: str) -> list[dict]:
    recs = []
    root = ET.fromstring(text)
    for art in root.iter("PubmedArticle"):
        r = empty_record()
        r["pmid"] = (art.findtext(".//MedlineCitation/PMID") or "").strip()
        a = art.find(".//Article")
        if a is None:
            continue
        r["title"] = "".join(a.find("ArticleTitle").itertext()) if a.find("ArticleTitle") is not None else ""
        r["abstract"] = " ".join("".join(x.itertext()) for x in a.findall(".//Abstract/AbstractText"))
        for au in a.findall(".//AuthorList/Author"):
            ln, fn = au.findtext("LastName") or "", au.findtext("ForeName") or au.findtext("Initials") or ""
            name = f"{ln}, {fn}".strip(", ") or (au.findtext("CollectiveName") or "")
            if name:
                r["authors"].append(name)
        r["journal"] = a.findtext(".//Journal/Title") or ""
        r["volume"] = a.findtext(".//JournalIssue/Volume") or ""
        r["issue"] = a.findtext(".//JournalIssue/Issue") or ""
        r["pages"] = a.findtext(".//Pagination/MedlinePgn") or ""
        r["year"] = a.findtext(".//JournalIssue/PubDate/Year") or a.findtext(".//JournalIssue/PubDate/MedlineDate") or a.findtext(".//ArticleDate/Year")
        r["language"] = a.findtext("Language") or ""
        r["pub_types"] = [pt.text or "" for pt in a.findall(".//PublicationTypeList/PublicationType")]
        for aid in art.findall(".//PubmedData/ArticleIdList/ArticleId"):
            if aid.get("IdType") == "doi":
                r["doi"] = aid.text or ""
            elif aid.get("IdType") == "pmc":
                r["pmcid"] = aid.text or ""
        if not r["doi"]:
            for eid in a.findall("ELocationID"):
                if eid.get("EIdType") == "doi":
                    r["doi"] = eid.text or ""
        r["keywords"] = [m.findtext("DescriptorName") or "" for m in art.findall(".//MeshHeadingList/MeshHeading")]
        recs.append(finish_record(r))
    return recs


def detect_and_parse(filename: str, data: bytes) -> tuple[str, list[dict]]:
    text = data.decode("utf-8-sig", errors="replace")
    name = (filename or "").lower()
    head = text.lstrip()[:2000]
    if name.endswith(".xml") or head.startswith("<?xml") or "<PubmedArticleSet" in head:
        return "pubmed_xml", parse_pubmed_xml(text)
    if name.endswith(".bib") or re.match(r"\s*@\w+\s*\{", head):
        return "bibtex", parse_bibtex(text)
    if re.search(r"^TY  - ", head, re.M):
        return "ris", parse_ris(text)
    if re.search(r"^PMID- ", head, re.M):
        return "nbib", parse_nbib(text)
    if name.endswith((".csv", ".tsv", ".txt")) or "," in head.splitlines()[0] if head else False:
        return "csv", parse_csv(text)
    raise ValueError("Unrecognised file. Use RIS, PubMed (.nbib), BibTeX, CSV or PubMed XML.")


def to_ris(recs: Iterable[dict]) -> str:
    out = []
    for r in recs:
        out.append("TY  - JOUR")
        out.append(f"TI  - {r.get('title', '')}")
        for a in r.get("authors") or []:
            out.append(f"AU  - {a}")
        if r.get("year"):
            out.append(f"PY  - {r['year']}")
        if r.get("journal"):
            out.append(f"JO  - {r['journal']}")
        for k, tag in (("volume", "VL"), ("issue", "IS"), ("doi", "DO"), ("url", "UR")):
            if r.get(k):
                out.append(f"{tag}  - {r[k]}")
        if r.get("pages"):
            sp, _, ep = r["pages"].partition("-")
            out.append(f"SP  - {sp}")
            if ep:
                out.append(f"EP  - {ep}")
        if r.get("pmid"):
            out.append(f"AN  - {r['pmid']}")
        if r.get("abstract"):
            out.append(f"AB  - {r['abstract']}")
        out.append("ER  - ")
        out.append("")
    return "\n".join(out)


# --------------------------------------------------------------------------
# De-duplication
# --------------------------------------------------------------------------

def _first_author(r: dict) -> str:
    """Surname of the first author for 'Surname, Given', 'Surname AB' and 'Given Surname' forms."""
    a = ((r.get("authors") or [""])[0] or "").strip()
    if "," in a:
        sur = a.split(",")[0]
    else:
        parts = a.split()
        if len(parts) >= 2 and re.fullmatch(r"[A-Z]{1,3}\.?", parts[-1].replace(".", "")):
            sur = " ".join(parts[:-1])
        else:
            sur = parts[-1] if parts else ""
    sur = norm_text(sur)
    return sur.split(" ")[-1] if sur else ""


def title_similarity(a: str, b: str) -> float:
    na, nb = norm_text(a), norm_text(b)
    if not na or not nb:
        return 0.0
    if na == nb:
        return 1.0
    return difflib.SequenceMatcher(None, na, nb).ratio()


def find_duplicates(records: list[dict], threshold: float = 0.92) -> list[dict]:
    """Suggest clusters. records need 'id'. Returns [{'cluster_id','ids','reason','score','primary_id'}]."""
    parent = {r["id"]: r["id"] for r in records}
    reason: dict[tuple, tuple] = {}

    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    dois = {r["id"]: ({r["doi"]} if r.get("doi") else set()) for r in records}

    def union(a, b, why, score):
        ra, rb = find(a), find(b)
        if ra == rb:
            return
        # never join two clusters that carry different DOIs (errata, companion reports, re-publications)
        if dois[ra] and dois[rb] and dois[ra] != dois[rb]:
            return
        parent[rb] = ra
        dois[ra] = dois[ra] | dois[rb]
        reason[(a, b)] = (why, score)

    by_doi, by_pmid = {}, {}
    for r in records:
        if r.get("doi"):
            if r["doi"] in by_doi:
                union(by_doi[r["doi"]], r["id"], "Same DOI", 1.0)
            else:
                by_doi[r["doi"]] = r["id"]
        if r.get("pmid"):
            if r["pmid"] in by_pmid:
                union(by_pmid[r["pmid"]], r["id"], "Same PMID", 1.0)
            else:
                by_pmid[r["pmid"]] = r["id"]
    # fuzzy: block by first 3 normalised title words to keep it fast
    blocks: dict[str, list[dict]] = {}
    for r in records:
        words = norm_text(r.get("title", "")).split()
        if len(words) < 3:
            continue
        blocks.setdefault(" ".join(sorted(words[:6])[:3]), []).append(r)
        blocks.setdefault(" ".join(words[:3]), []).append(r)
    seen_pairs = set()
    for grp in blocks.values():
        for i in range(len(grp)):
            for j in range(i + 1, len(grp)):
                a, b = grp[i], grp[j]
                key = tuple(sorted((a["id"], b["id"])))
                if key in seen_pairs or find(a["id"]) == find(b["id"]):
                    continue
                seen_pairs.add(key)
                if a.get("doi") and b.get("doi") and a["doi"] != b["doi"]:
                    continue  # different DOIs → different reports (errata / companion papers stay separate)
                s = title_similarity(a["title"], b["title"])
                ya, yb = a.get("year"), b.get("year")
                year_ok = ya is None or yb is None or abs(ya - yb) <= 1
                au_ok = not _first_author(a) or not _first_author(b) or _first_author(a) == _first_author(b)
                if s >= 0.98 and year_ok:
                    union(a["id"], b["id"], "Same title", s)
                elif s >= threshold and year_ok and au_ok:
                    union(a["id"], b["id"], "Similar title, same first author and year", s)
    clusters: dict[str, list[str]] = {}
    for r in records:
        clusters.setdefault(find(r["id"]), []).append(r["id"])
    rec_by = {r["id"]: r for r in records}
    out = []
    for root, ids in clusters.items():
        if len(ids) < 2:
            continue
        reasons = [v for (a, b), v in reason.items() if a in ids and b in ids]
        why = sorted({x[0] for x in reasons}) or ["Similar title"]
        score = min((x[1] for x in reasons), default=1.0)
        primary = max(ids, key=lambda i: _completeness(rec_by[i]))
        out.append({"cluster_id": "dup_" + "_".join(sorted(ids))[:60], "ids": sorted(ids), "reason": "; ".join(why), "score": round(score, 3), "primary_id": primary})
    return out


def _completeness(r: dict) -> int:
    return sum(1 for k in ("title", "abstract", "doi", "pmid", "journal", "year", "volume", "pages") if r.get(k)) + min(len(r.get("authors") or []), 3)


def merge_records(primary: dict, others: list[dict]) -> dict:
    merged = dict(primary)
    for o in others:
        for k in ("abstract", "doi", "pmid", "pmcid", "journal", "volume", "issue", "pages", "url", "language"):
            if not merged.get(k) and o.get(k):
                merged[k] = o[k]
        if len(o.get("abstract") or "") > len(merged.get("abstract") or ""):
            merged["abstract"] = o["abstract"]
        merged["keywords"] = list(dict.fromkeys((merged.get("keywords") or []) + (o.get("keywords") or [])))[:40]
    return merged


# --------------------------------------------------------------------------
# Screening
# --------------------------------------------------------------------------

def _ta_bucket(d: Optional[str]) -> Optional[str]:
    if d in ("include", "maybe"):
        return "in"
    if d == "exclude":
        return "out"
    return None


def resolve(record: dict, stage: str, config: dict) -> dict:
    """Return {'status': pending|conflict|included|excluded|awaiting_second, 'final': decision|None, 'reason_id'}.
    record['decisions'][stage] = [{reviewer_id, reviewer_type: human|ai, decision, criterion_id}],
    record['adjudication'][stage] = {decision, criterion_id, by_id}."""
    decs = [d for d in (record.get("decisions") or {}).get(stage, []) if d.get("decision") in DECISIONS]
    adj = (record.get("adjudication") or {}).get(stage)
    if adj and adj.get("decision") in ("include", "exclude"):
        return {"status": "included" if adj["decision"] == "include" else "excluded", "final": adj["decision"],
                "reason_id": adj.get("criterion_id"), "by": "adjudicator"}
    mode = config.get("mode", "single")
    ai_second = bool(config.get("ai_second_screener")) and not config.get("dissertation")
    humans = [d for d in decs if d.get("reviewer_type", "human") == "human"]
    ais = [d for d in decs if d.get("reviewer_type") == "ai"]

    def final_from(d):
        if stage == "ta":
            fin = "include" if d["decision"] in ("include", "maybe") else "exclude"
        else:
            fin = d["decision"]
            if fin == "maybe":
                return {"status": "pending", "final": None, "reason_id": None, "note": "Full-text decisions must be include or exclude"}
        return {"status": "included" if fin == "include" else "excluded", "final": fin, "reason_id": d.get("criterion_id")}

    if mode == "single" or (mode == "single_verify" and not record.get("verify_selected")):
        if humans:
            return final_from(humans[-1])
        return {"status": "pending", "final": None, "reason_id": None}
    # dual (or single_verify selected record): two independent judgements
    pair = humans[:2]
    if len(pair) < 2 and ai_second and ais and humans:
        pair = [humans[0], ais[-1]]
    if len(pair) < 2:
        if humans and mode == "dual":
            return {"status": "awaiting_second", "final": None, "reason_id": None}
        if humans and mode == "single_verify":
            return {"status": "awaiting_second", "final": None, "reason_id": None}
        return {"status": "pending", "final": None, "reason_id": None}
    a, b = pair
    if stage == "ta":
        ba, bb = _ta_bucket(a["decision"]), _ta_bucket(b["decision"])
        if ba == bb:
            res = final_from(a)
            if res["final"] == "exclude":
                res["reason_id"] = a.get("criterion_id") or b.get("criterion_id")
            return res
    else:
        if a["decision"] == b["decision"] and a["decision"] in ("include", "exclude"):
            return final_from(a)
    return {"status": "conflict", "final": None, "reason_id": None}


def cohen_kappa(pairs: list[tuple[str, str]]) -> Optional[dict]:
    """pairs of decisions (include/maybe → in, exclude → out)."""
    pp = [(_ta_bucket(a), _ta_bucket(b)) for a, b in pairs]
    pp = [(a, b) for a, b in pp if a and b]
    n = len(pp)
    if n == 0:
        return None
    po = sum(1 for a, b in pp if a == b) / n
    pa_in = sum(1 for a, _ in pp if a == "in") / n
    pb_in = sum(1 for _, b in pp if b == "in") / n
    pe = pa_in * pb_in + (1 - pa_in) * (1 - pb_in)
    kappa = 1.0 if pe == 1 else (po - pe) / (1 - pe)
    label = ("Poor" if kappa < 0 else "Slight" if kappa <= 0.2 else "Fair" if kappa <= 0.4 else "Moderate" if kappa <= 0.6
             else "Substantial" if kappa <= 0.8 else "Almost perfect")
    return {"n": n, "kappa": round(kappa, 3), "agreement": round(po * 100, 1), "label": label}


def relevance_score(record: dict, protocol: dict, learned: Optional[dict] = None) -> float:
    """Prioritisation score: include-concept hits minus exclude hits, plus a simple learned term model."""
    text = norm_text(f"{record.get('title', '')} {record.get('abstract', '')} {' '.join(record.get('keywords') or [])}")
    score = 0.0
    for c in all_criteria(protocol):
        hits = sum(1 for k in c.get("keywords", []) if k and k in text)
        if not hits:
            continue
        if c["kind"] == "include":
            score += min(hits, 3) * (1.5 if c["element"] in ("I", "E", "O") else 1.0)
        else:
            score -= min(hits, 3) * 1.2
    if learned:
        toks = set(text.split())
        score += sum(learned.get(t, 0.0) for t in toks)
    return round(score, 3)


def learn_terms(decided: list[tuple[dict, str]], max_terms: int = 300) -> dict:
    """Log-odds term weights from screened records (include vs exclude), Laplace smoothed."""
    inc, exc = {}, {}
    ni = ne = 0
    for r, d in decided:
        toks = set(norm_text(f"{r.get('title', '')} {r.get('abstract', '')}").split()) - _STOP
        if d == "include":
            ni += 1
            for t in toks:
                inc[t] = inc.get(t, 0) + 1
        else:
            ne += 1
            for t in toks:
                exc[t] = exc.get(t, 0) + 1
    if ni < 2 or ne < 2:
        return {}
    w = {}
    for t in set(inc) | set(exc):
        if inc.get(t, 0) + exc.get(t, 0) < 2:
            continue
        w[t] = math.log((inc.get(t, 0) + 1) / (ni + 2)) - math.log((exc.get(t, 0) + 1) / (ne + 2))
    top = sorted(w.items(), key=lambda kv: -abs(kv[1]))[:max_terms]
    return {k: round(v * 0.5, 4) for k, v in top}


def stopping_status(rule: dict, ordered_decisions: list[str], total: int) -> dict:
    """rule: {'type': none|consecutive_irrelevant|percent_screened, 'value': n}. ordered_decisions in screening order."""
    t = (rule or {}).get("type", "none")
    val = (rule or {}).get("value")
    screened = len(ordered_decisions)
    run = 0
    for d in reversed(ordered_decisions):
        if d == "exclude":
            run += 1
        else:
            break
    met = False
    if t == "consecutive_irrelevant" and val:
        met = run >= int(val)
    elif t == "percent_screened" and val and total:
        met = screened / total * 100 >= float(val)
    return {"type": t, "value": val, "screened": screened, "total": total, "consecutive_excluded": run, "met": met}


# --------------------------------------------------------------------------
# AI criterion assessment (assistive; never auto-excludes on its own)
# --------------------------------------------------------------------------

AI_SYSTEM = ("You screen records for a systematic review in implant dentistry. Judge ONLY from the title and abstract given. "
             "For each criterion answer pass, fail or unclear, and quote the exact sentence fragment you relied on (copy it "
             "verbatim, at most 25 words). If the abstract does not say, answer unclear. Reply with JSON only.")


def ai_prompt(record: dict, criteria: list[dict], stage: str = "ta") -> str:
    lines = [f"Title: {record.get('title', '')}", f"Abstract: {record.get('abstract', '') or '(no abstract)'}", "", "Criteria:"]
    for c in criteria:
        lines.append(f"- id={c['id']} [{c['kind']} · {ELEMENT_LABELS.get(c['element'], c['element'])}] {c['text']}")
    lines += ["", 'Return {"criteria":[{"id":"...","result":"pass|fail|unclear","quote":"..."}],"decision":"include|exclude|maybe","reason_id":"<id of the criterion that excludes, if any>"}',
              "An include criterion that fails, or an exclude criterion that passes (applies), means exclude. Any unclear means maybe."]
    return "\n".join(lines)


def parse_ai(raw: str, record: dict, criteria: list[dict]) -> dict:
    """Strict parser: unknown ids dropped, quotes not found in the record become unclear, decision recomputed."""
    m = re.search(r"\{.*\}", raw or "", re.S)
    data: dict = {}
    if m:
        try:
            data = json.loads(m.group(0))
        except json.JSONDecodeError:
            data = {}
    src_text = norm_text(f"{record.get('title', '')} {record.get('abstract', '')}")
    by_id = {c["id"]: c for c in criteria}
    results = []
    for it in data.get("criteria") or []:
        cid = str(it.get("id", ""))
        if cid not in by_id:
            continue
        res = it.get("result") if it.get("result") in ("pass", "fail", "unclear") else "unclear"
        quote = _clean(it.get("quote"), 300)
        verified = bool(quote) and norm_text(quote) in src_text
        if res != "unclear" and not verified:
            res, quote = "unclear", ""
        results.append({"id": cid, "result": res, "quote": quote if verified else "", "verified": verified})
    seen = {r["id"] for r in results}
    for c in criteria:
        if c["id"] not in seen:
            results.append({"id": c["id"], "result": "unclear", "quote": "", "verified": False})
    return decide_from_results(results, by_id, source="ai")


def decide_from_results(results: list[dict], by_id: dict, source: str) -> dict:
    reason = None
    decision = "include"
    for r in results:
        c = by_id[r["id"]]
        excludes = (c["kind"] == "include" and r["result"] == "fail") or (c["kind"] == "exclude" and r["result"] == "pass")
        if excludes:
            decision, reason = "exclude", r["id"]
            break
    if decision != "exclude" and any(r["result"] == "unclear" for r in results if by_id[r["id"]]["kind"] == "include"):
        decision = "maybe"
    return {"criteria": results, "decision": decision, "reason_id": reason, "source": source}


def rule_based_assessment(record: dict, criteria: list[dict]) -> dict:
    """Deterministic fallback (no AI): keyword evidence per criterion, quoting the sentence it found."""
    title, abstract = record.get("title", ""), record.get("abstract", "")
    sentences = [s for s in re.split(r"(?<=[.!?])\s+", f"{title}. {abstract}") if s.strip()]
    results = []
    for c in criteria:
        kws = c.get("keywords") or []
        hit = None
        for s in sentences:
            ns = norm_text(s)
            if kws and sum(1 for k in kws if k in ns) >= max(1, min(2, len(kws))):
                hit = s
                break
        if c["kind"] == "exclude":
            res = "pass" if hit else "unclear"
        else:
            res = "pass" if hit else "unclear"
        results.append({"id": c["id"], "result": res, "quote": _clean(hit, 300) if hit else "", "verified": bool(hit)})
    out = decide_from_results(results, {c["id"]: c for c in criteria}, source="rules")
    return out


# --------------------------------------------------------------------------
# Extraction form
# --------------------------------------------------------------------------

DEFAULT_FIELDS = [
    {"key": "design", "label": "Study design", "type": "select", "options": ["Parallel RCT", "Split-mouth RCT", "Prospective cohort", "Retrospective cohort", "Case-control", "Cross-sectional", "Case series"]},
    {"key": "country", "label": "Country", "type": "text"},
    {"key": "setting", "label": "Setting (university / private / multicentre)", "type": "text"},
    {"key": "n_patients", "label": "Patients analysed", "type": "number"},
    {"key": "n_implants", "label": "Implants analysed", "type": "number"},
    {"key": "unit_of_analysis", "label": "Unit of analysis", "type": "select", "options": ["Patient", "Implant", "Site"]},
    {"key": "follow_up_months", "label": "Follow-up (months)", "type": "number"},
    {"key": "implant_system", "label": "Implant system(s)", "type": "text"},
    {"key": "loading_protocol", "label": "Loading protocol", "type": "select", "options": ["Immediate", "Early", "Conventional", "Mixed"]},
    {"key": "measurement_method", "label": "Outcome measurement method", "type": "text"},
    {"key": "funding", "label": "Funding source", "type": "text"},
    {"key": "coi", "label": "Conflicts of interest declared", "type": "select", "options": ["Yes – none", "Yes – industry", "Not reported"]},
]

ARM_FIELDS = {
    "continuous": ["mean", "sd", "n", "se", "ci_lower", "ci_upper", "median", "q1", "q3", "min", "max"],
    "binary": ["events", "n"],
    "proportion": ["events", "n"],
    "rate": ["events", "exposure"],
    "time_to_event": ["estimate", "lower", "upper"],
}


def sanitize_form(form: dict) -> dict:
    fields = []
    seen = set()
    for f in (form or {}).get("fields") or DEFAULT_FIELDS:
        key = re.sub(r"[^a-z0-9_]", "_", (f.get("key") or "").lower())[:40]
        if not key or key in seen:
            continue
        seen.add(key)
        ftype = f.get("type") if f.get("type") in ("text", "number", "select", "boolean") else "text"
        fields.append({"key": key, "label": _clean(f.get("label"), 120) or key, "type": ftype,
                       "options": [_clean(o, 80) for o in f.get("options") or []][:20] if ftype == "select" else []})
    return {"fields": fields[:60]}


def arm_to_effect_input(measure: str, a: dict, b: Optional[dict]) -> dict:
    """Map extracted arm data to the effect_size dict; fills mean/SD from conversions when needed."""
    import sr_stats as S

    def cont(arm):
        arm = dict(arm or {})
        if arm.get("mean") not in (None, "") and arm.get("sd") not in (None, ""):
            return arm, None
        n = arm.get("n")
        note = None
        if arm.get("mean") not in (None, "") and arm.get("se") not in (None, "") and n:
            arm["sd"] = S.sd_from_se(arm["se"], n)
            note = "SD from SE"
        elif arm.get("mean") not in (None, "") and arm.get("ci_lower") not in (None, "") and arm.get("ci_upper") not in (None, "") and n:
            arm["sd"] = S.sd_from_ci(arm["ci_lower"], arm["ci_upper"], n)
            note = "SD from 95% CI"
        elif arm.get("median") not in (None, "") and n:
            est = S.mean_sd_from_median(n, arm["median"], arm.get("q1") or None, arm.get("q3") or None, arm.get("min") or None, arm.get("max") or None)
            arm["mean"], arm["sd"] = est["mean"], est["sd"]
            note = f"Mean/SD from median ({est['scenario']})"
        return arm, note

    notes = []
    if measure in ("MD", "SMD", "MD_PAIRED"):
        a2, na = cont(a)
        b2, nb = cont(b or {})
        notes = [x for x in (na, nb) if x]
        d = {"m1": a2.get("mean"), "sd1": a2.get("sd"), "n1": a2.get("n"), "m2": b2.get("mean"), "sd2": b2.get("sd"), "n2": b2.get("n")}
        if measure == "MD_PAIRED":
            d["n"] = a2.get("n")
            d["r"] = (a or {}).get("r")
            d["sd_diff"] = (a or {}).get("sd_diff")
        return {"data": d, "notes": notes}
    if measure in ("RR", "OR", "RD"):
        return {"data": {"e1": a.get("events"), "n1": a.get("n"), "e2": (b or {}).get("events"), "n2": (b or {}).get("n")}, "notes": notes}
    if measure in ("PLO", "PFT", "PR"):
        return {"data": {"events": a.get("events"), "n": a.get("n")}, "notes": notes}
    if measure == "IRLN":
        return {"data": {"events": a.get("events"), "exposure": a.get("exposure")}, "notes": notes}
    if measure == "MN":
        a2, na = cont(a)
        return {"data": {"mean": a2.get("mean"), "sd": a2.get("sd"), "n": a2.get("n")}, "notes": [na] if na else []}
    if measure in ("GEN", "GEN_RATIO"):
        return {"data": {"estimate": a.get("estimate"), "se": a.get("se"), "lower": a.get("lower"), "upper": a.get("upper"), "n": a.get("n")}, "notes": notes}
    return {"data": {}, "notes": ["Unknown measure"]}


def discrepancies(v1: dict, v2: dict, tol: float = 1e-9) -> list[dict]:
    out = []
    for k in sorted(set(v1) | set(v2)):
        a, b = v1.get(k), v2.get(k)
        if isinstance(a, (int, float)) and isinstance(b, (int, float)):
            if abs(a - b) > tol:
                out.append({"field": k, "extractor_1": a, "extractor_2": b})
        elif (a or "") != (b or "") and not (a in (None, "") and b in (None, "")):
            if isinstance(a, dict) or isinstance(b, dict):
                for sub in discrepancies(a or {}, b or {}, tol):
                    out.append({**sub, "field": f"{k}.{sub['field']}"})
            else:
                out.append({"field": k, "extractor_1": a, "extractor_2": b})
    return out


# --------------------------------------------------------------------------
# Risk-of-bias tools
# --------------------------------------------------------------------------

YN = ("Y", "PY", "PN", "N", "NI", "NA")

ROB2 = {
    "id": "rob2", "label": "RoB 2 (randomised trials)", "levels": ["Low", "Some concerns", "High"],
    "domains": [
        {"key": "D1", "label": "Randomisation process", "questions": [
            ("1.1", "Was the allocation sequence random?"), ("1.2", "Was the allocation sequence concealed until participants were enrolled and assigned?"),
            ("1.3", "Did baseline differences between groups suggest a problem with randomisation?")]},
        {"key": "D2", "label": "Deviations from intended interventions (assignment)", "questions": [
            ("2.1", "Were participants aware of their assigned intervention?"), ("2.2", "Were carers / operators aware of the assigned intervention?"),
            ("2.3", "Were there deviations from the intended intervention that arose because of the trial context?"),
            ("2.6", "Was an appropriate analysis used to estimate the effect of assignment?"),
            ("2.7", "Was there potential for a substantial impact of failing to analyse participants in the group to which they were randomised?")]},
        {"key": "D3", "label": "Missing outcome data", "questions": [
            ("3.1", "Were data for this outcome available for all, or nearly all, participants randomised?"),
            ("3.2", "Is there evidence that the result was not biased by missing outcome data?"),
            ("3.3", "Could missingness in the outcome depend on its true value?"), ("3.4", "Is it likely that missingness depended on its true value?")]},
        {"key": "D4", "label": "Measurement of the outcome", "questions": [
            ("4.1", "Was the method of measuring the outcome inappropriate?"), ("4.2", "Could measurement have differed between groups?"),
            ("4.3", "Were outcome assessors aware of the intervention received?"), ("4.4", "Could assessment have been influenced by knowledge of the intervention?"),
            ("4.5", "Is it likely that assessment was influenced by knowledge of the intervention?")]},
        {"key": "D5", "label": "Selection of the reported result", "questions": [
            ("5.1", "Were the data analysed in accordance with a pre-specified analysis plan finalised before unblinded data were available?"),
            ("5.2", "Selected from multiple eligible outcome measurements?"), ("5.3", "Selected from multiple eligible analyses?")]},
    ],
}

ROBINS_I = {
    "id": "robins_i", "label": "ROBINS-I (non-randomised studies of interventions)", "levels": ["Low", "Moderate", "Serious", "Critical", "No information"],
    "domains": [{"key": k, "label": l, "questions": []} for k, l in [
        ("D1", "Confounding"), ("D2", "Selection of participants"), ("D3", "Classification of interventions"),
        ("D4", "Deviations from intended interventions"), ("D5", "Missing data"), ("D6", "Measurement of outcomes"), ("D7", "Selection of the reported result")]],
}

QUADAS2 = {
    "id": "quadas2", "label": "QUADAS-2 (diagnostic accuracy)", "levels": ["Low", "Unclear", "High"],
    "domains": [{"key": k, "label": l, "questions": []} for k, l in [
        ("D1", "Patient selection"), ("D2", "Index test"), ("D3", "Reference standard"), ("D4", "Flow and timing")]],
}

NOS = {
    "id": "nos", "label": "Newcastle–Ottawa Scale (cohort)", "levels": ["Good", "Fair", "Poor"],
    "items": [
        ("S1", "selection", "Representativeness of the exposed cohort"), ("S2", "selection", "Selection of the non-exposed cohort"),
        ("S3", "selection", "Ascertainment of exposure"), ("S4", "selection", "Outcome not present at start of study"),
        ("C1", "comparability", "Controls for the most important factor"), ("C2", "comparability", "Controls for an additional factor"),
        ("O1", "outcome", "Assessment of outcome"), ("O2", "outcome", "Follow-up long enough for outcomes to occur"),
        ("O3", "outcome", "Adequacy of follow-up of cohorts")],
}

MINORS = {
    "id": "minors", "label": "MINORS (non-randomised surgical studies)", "levels": ["Score"],
    "items": [(f"M{i}", "core" if i <= 8 else "comparative", t) for i, t in enumerate([
        "A clearly stated aim", "Inclusion of consecutive patients", "Prospective collection of data", "Endpoints appropriate to the aim",
        "Unbiased assessment of the study endpoint", "Follow-up period appropriate to the aim", "Loss to follow-up less than 5%",
        "Prospective calculation of the study size", "An adequate control group", "Contemporary groups", "Baseline equivalence of groups",
        "Adequate statistical analyses"], start=1)],
}

ROB_TOOLS = {t["id"]: t for t in (ROB2, ROBINS_I, QUADAS2, NOS, MINORS)}


def _yes(a):
    return a in ("Y", "PY")


def _no(a):
    return a in ("N", "PN")


def rob2_domain(key: str, a: dict) -> Optional[str]:
    """Suggested RoB 2 domain judgement from signalling answers (Sterne 2019 algorithms, simplified where noted)."""
    g = a.get
    if key == "D1":
        if not g("1.2"):
            return None
        if _no(g("1.2")):
            return "High"
        if g("1.2") == "NI":
            return "High" if _yes(g("1.3")) else "Some concerns"
        if _no(g("1.1")) or _yes(g("1.3")):
            return "Some concerns"
        return "Low"
    if key == "D2":
        aware = _yes(g("2.1")) or _yes(g("2.2")) or g("2.1") == "NI" or g("2.2") == "NI"
        if not g("2.6"):
            return None
        part1 = "Low"
        if aware:
            if _yes(g("2.3")):
                part1 = "High"
            elif g("2.3") == "NI":
                part1 = "Some concerns"
        part2 = "Low" if _yes(g("2.6")) else ("High" if _yes(g("2.7")) else "Some concerns")
        order = ["Low", "Some concerns", "High"]
        return max(part1, part2, key=order.index)
    if key == "D3":
        if not g("3.1"):
            return None
        if _yes(g("3.1")) or _yes(g("3.2")):
            return "Low"
        if _no(g("3.3")):
            return "Low"
        if _yes(g("3.4")):
            return "High"
        return "Some concerns"
    if key == "D4":
        if not g("4.1"):
            return None
        if _yes(g("4.1")) or _yes(g("4.2")):
            return "High"
        if _no(g("4.3")):
            return "Low"
        if _no(g("4.4")):
            return "Low"
        if _yes(g("4.5")):
            return "High"
        return "Some concerns"
    if key == "D5":
        if not g("5.1"):
            return None
        if _yes(g("5.2")) or _yes(g("5.3")):
            return "High"
        if g("5.2") == "NI" or g("5.3") == "NI" or not _yes(g("5.1")):
            return "Some concerns"
        return "Low"
    return None


def rob_suggest(tool: str, answers: dict, judgements: dict) -> dict:
    """Return {'domains': {key: suggested}, 'overall_suggested', 'score' (NOS/MINORS)}."""
    t = ROB_TOOLS.get(tool)
    if not t:
        raise ValueError("Unknown risk-of-bias tool")
    if tool == "rob2":
        doms = {d["key"]: rob2_domain(d["key"], answers.get(d["key"]) or {}) for d in t["domains"]}
        final = {k: (judgements.get(k) or v) for k, v in doms.items()}
        vals = [v for v in final.values() if v]
        overall = None
        if len(vals) == len(t["domains"]):
            if "High" in vals or vals.count("Some concerns") >= 3:
                overall = "High"
            elif "Some concerns" in vals:
                overall = "Some concerns"
            else:
                overall = "Low"
        return {"domains": doms, "overall_suggested": overall}
    if tool in ("robins_i", "quadas2"):
        order = t["levels"]
        vals = [judgements.get(d["key"]) for d in t["domains"]]
        overall = None
        if all(vals):
            known = [v for v in vals if v != "No information"]
            overall = max(known, key=order.index) if known else "No information"
            if tool == "robins_i" and overall == "Low" and "No information" in vals:
                overall = "No information"
        return {"domains": {d["key"]: None for d in t["domains"]}, "overall_suggested": overall}
    if tool == "nos":
        stars = {i[0]: (2 if i[0] == "C1" and answers.get(i[0]) == "**" else (1 if answers.get(i[0]) in ("*", "**", "Y") else 0)) for i in t["items"]}
        sel = sum(v for k, v in stars.items() if k.startswith("S"))
        comp = min(2, stars.get("C1", 0) + stars.get("C2", 0))
        outc = sum(v for k, v in stars.items() if k.startswith("O"))
        # AHRQ conversion
        if sel >= 3 and comp >= 1 and outc >= 2:
            rating = "Good"
        elif sel == 2 and comp >= 1 and outc >= 2:
            rating = "Fair"
        else:
            rating = "Poor"
        return {"domains": {}, "overall_suggested": rating, "score": sel + comp + outc, "max": 9, "parts": {"selection": sel, "comparability": comp, "outcome": outc}}
    if tool == "minors":
        comparative = bool(answers.get("comparative"))
        items = [i for i in t["items"] if comparative or i[1] == "core"]
        score = sum(int(answers.get(i[0]) or 0) for i in items if str(answers.get(i[0] or "")).isdigit() or isinstance(answers.get(i[0]), int))
        mx = 2 * len(items)
        return {"domains": {}, "overall_suggested": f"{score}/{mx}", "score": score, "max": mx}
    return {"domains": {}, "overall_suggested": None}


def rob_level_rank(tool: str, level: Optional[str]) -> int:
    """0 = low risk … 2 = high. For GRADE weighting."""
    if not level:
        return 1
    if tool == "rob2":
        return {"Low": 0, "Some concerns": 1, "High": 2}.get(level, 1)
    if tool == "robins_i":
        return {"Low": 0, "Moderate": 1, "Serious": 2, "Critical": 2}.get(level, 1)
    if tool == "quadas2":
        return {"Low": 0, "Unclear": 1, "High": 2}.get(level, 1)
    if tool == "nos":
        return {"Good": 0, "Fair": 1, "Poor": 2}.get(level, 1)
    if tool == "minors":
        try:
            s, m = level.split("/")
            frac = int(s) / int(m)
            return 0 if frac >= 0.75 else (1 if frac >= 0.5 else 2)
        except Exception:
            return 1
    return 1


# --------------------------------------------------------------------------
# GRADE
# --------------------------------------------------------------------------

GRADE_LEVELS = ["Very low", "Low", "Moderate", "High"]


def grade_suggest(analysis: dict, rob_by_study: dict[str, int], all_rct: bool, outcome: Optional[dict] = None) -> dict:
    """Suggested downgrades from the analysis. rob_by_study: study label → rank (0..2). Reviewer decides."""
    res = analysis.get("result") or {}
    studies = analysis.get("studies") or []
    weights = res.get("weights") or []
    sugg = {}
    # risk of bias: weight-share of high-risk studies
    hi_w = sum(w for s, w in zip(studies, weights) if rob_by_study.get(s.get("label"), 1) == 2)
    some_w = sum(w for s, w in zip(studies, weights) if rob_by_study.get(s.get("label"), 1) >= 1)
    if hi_w >= 50:
        sugg["risk_of_bias"] = {"down": 2 if hi_w >= 75 else 1, "why": f"{hi_w:.0f}% of the weight comes from high-risk studies."}
    elif some_w >= 50:
        sugg["risk_of_bias"] = {"down": 1, "why": f"{some_w:.0f}% of the weight comes from studies with some concerns or higher risk."}
    else:
        sugg["risk_of_bias"] = {"down": 0, "why": "Most weight from low-risk studies."}
    # inconsistency
    i2 = res.get("I2") or 0
    pi = res.get("pi")
    null = 1.0 if analysis.get("ratio") else 0.0
    pi_y = pi
    if analysis.get("ratio") and pi:
        pi_y = [math.exp(pi[0]), math.exp(pi[1])]
    crosses = bool(pi_y) and pi_y[0] < null < pi_y[1]
    if i2 >= 75 or (i2 >= 50 and crosses):
        sugg["inconsistency"] = {"down": 1, "why": f"I² = {i2:.0f}%" + ("; prediction interval crosses no effect." if crosses else ".")}
    else:
        sugg["inconsistency"] = {"down": 0, "why": f"I² = {i2:.0f}%."}
    # imprecision
    ci = res.get("ci") or [0, 0]
    ci_y = [math.exp(ci[0]), math.exp(ci[1])] if analysis.get("ratio") else ci
    total_n = sum(float(s.get("ni") or 0) for s in studies)
    mcid = (outcome or {}).get("mcid")
    reasons = []
    down = 0
    if ci_y[0] < null < ci_y[1]:
        reasons.append("95% CI includes no effect")
        down = 1
    if mcid and not analysis.get("ratio") and (abs(ci_y[0]) < mcid < abs(ci_y[1]) or abs(ci_y[1]) < mcid < abs(ci_y[0])):
        reasons.append(f"95% CI crosses the MCID ({mcid})")
        down = max(down, 1)
    if total_n and total_n < 400 and analysis.get("kind") == "continuous":
        reasons.append(f"total n = {total_n:.0f} (< 400, optimal information size rule of thumb)")
        down = 2 if down else 1
    sugg["imprecision"] = {"down": min(down, 2), "why": "; ".join(reasons) or "CI excludes no effect and sample is adequate."}
    # publication bias
    eg = analysis.get("egger") or {}
    if eg.get("available") and analysis.get("result", {}).get("k", 0) >= 10 and eg.get("p", 1) < 0.10:
        sugg["publication_bias"] = {"down": 1, "why": f"Egger's test p = {eg['p']:.3f} with {res.get('k')} studies."}
    else:
        sugg["publication_bias"] = {"down": 0, "why": "Not detected" + (" (fewer than 10 studies — cannot be assessed reliably)." if res.get("k", 0) < 10 else ".")}
    sugg["indirectness"] = {"down": 0, "why": "Reviewer judgement (population, intervention, outcome or comparison differ from the question?)."}
    return {"start": "High" if all_rct else "Low", "suggested": sugg}


def grade_certainty(start: str, decisions: dict) -> str:
    idx = GRADE_LEVELS.index(start) if start in GRADE_LEVELS else 3
    down = sum(int((decisions.get(k) or {}).get("down", 0) or 0) for k in ("risk_of_bias", "inconsistency", "indirectness", "imprecision", "publication_bias"))
    up = sum(int((decisions.get(k) or {}).get("up", 0) or 0) for k in ("large_effect", "dose_response", "plausible_confounding"))
    return GRADE_LEVELS[max(0, min(3, idx - down + up))]


# --------------------------------------------------------------------------
# PRISMA 2020 + AMSTAR 2
# --------------------------------------------------------------------------

def prisma_counts(review: dict, records: list[dict]) -> dict:
    runs = review.get("search_runs") or []
    ident_db: dict[str, int] = {}
    ident_reg: dict[str, int] = {}
    ident_other: dict[str, int] = {}
    for r in runs:
        if r.get("status") != "imported":
            continue
        t = SOURCES.get(r.get("source"), {}).get("type")
        target = ident_reg if t == "register" else ident_other if t in ("search_engine", "other", "open_index", "repository") and r.get("source") in ("citation", "other", "web", "scholar", "lens", "dimensions") else ident_db
        label = SOURCES.get(r.get("source"), {}).get("label", r.get("source"))
        target[label] = target.get(label, 0) + int(r.get("n_imported", 0))
    via_other = [x for x in records if x.get("route") == "other"]
    main = [x for x in records if x.get("route") != "other"]
    dup = sum(1 for x in main if x.get("duplicate_of"))
    auto_removed = sum(1 for x in main if x.get("removed_auto"))
    screened = [x for x in main if not x.get("duplicate_of") and not x.get("removed_auto")]
    ta_ex = [x for x in screened if (x.get("status") or {}).get("ta") == "excluded"]
    to_ft = [x for x in screened if (x.get("status") or {}).get("ta") == "included"]
    not_retrieved = [x for x in to_ft if (x.get("retrieval") or {}).get("status") == "not_retrieved"]
    assessed = [x for x in to_ft if x not in not_retrieved]
    ft_ex = [x for x in assessed if (x.get("status") or {}).get("ft") == "excluded"]
    included = [x for x in assessed if (x.get("status") or {}).get("ft") == "included"]
    crit_text = {c["id"]: c["text"] for c in all_criteria(review.get("protocol") or {})}
    reasons: dict[str, int] = {}
    for x in ft_ex:
        rid = (x.get("final_reason") or {}).get("ft")
        lbl = crit_text.get(rid, "Reason not recorded")
        reasons[lbl] = reasons.get(lbl, 0) + 1
    other_screened = [x for x in via_other if not x.get("duplicate_of")]
    other_inc = [x for x in other_screened if (x.get("status") or {}).get("ft") == "included"]
    studies = {x.get("study_id") or x["id"] for x in included + other_inc}
    pending_ta = sum(1 for x in screened if (x.get("status") or {}).get("ta") in (None, "pending", "awaiting_second", "conflict"))
    pending_ft = sum(1 for x in assessed if (x.get("status") or {}).get("ft") in (None, "pending", "awaiting_second", "conflict"))
    return {
        "identified": {"databases": ident_db, "registers": ident_reg, "other_methods": ident_other,
                       "total_databases_registers": sum(ident_db.values()) + sum(ident_reg.values())},
        "removed_before_screening": {"duplicates": dup, "automation": auto_removed, "other": 0},
        "screened": len(screened), "excluded_ta": len(ta_ex), "pending_ta": pending_ta,
        "sought": len(to_ft), "not_retrieved": len(not_retrieved), "assessed": len(assessed),
        "excluded_ft": len(ft_ex), "excluded_ft_reasons": reasons, "pending_ft": pending_ft,
        "other_methods_screened": len(other_screened), "other_methods_included": len(other_inc),
        "included_reports": len(included) + len(other_inc), "included_studies": len(studies),
    }


AMSTAR2 = [
    (1, "PICO components in the research question and inclusion criteria", False),
    (2, "Protocol established before the review, with deviations justified", True),
    (3, "Explanation of the study designs selected", False),
    (4, "Comprehensive literature search strategy", True),
    (5, "Study selection performed in duplicate", False),
    (6, "Data extraction performed in duplicate", False),
    (7, "List of excluded studies with justification", True),
    (8, "Included studies described in adequate detail", False),
    (9, "Satisfactory technique for assessing risk of bias", True),
    (10, "Sources of funding of included studies reported", False),
    (11, "Appropriate methods for statistical combination", True),
    (12, "Impact of risk of bias on the meta-analysis assessed", False),
    (13, "Risk of bias accounted for when interpreting results", True),
    (14, "Heterogeneity explained and discussed", False),
    (15, "Publication bias investigated and its impact discussed", True),
    (16, "Conflicts of interest of the review authors reported", False),
]


def amstar2(review: dict, records: list[dict], studies: list[dict], analyses: list[dict]) -> dict:
    p = review.get("protocol") or {}
    checks = protocol_checks(review)
    errs = {c["id"] for c in checks if c["severity"] == "error"}
    scr = review.get("screening") or {}
    items = []

    def item(n, status, detail):
        lab, critical = AMSTAR2[n - 1][1], AMSTAR2[n - 1][2]
        items.append({"item": n, "label": lab, "critical": critical, "status": status, "detail": detail})

    pico_ok = not any(e.startswith("missing_") for e in errs)
    item(1, "yes" if pico_ok else "no", "All required PICOS elements have criteria." if pico_ok else "Some PICOS elements are missing.")
    reg = p.get("registration") or {}
    locked = bool(review.get("protocol_locked_at"))
    item(2, "yes" if reg.get("id") and locked else ("partial" if locked else "no"),
         f"Registered ({reg.get('registry')} {reg.get('id')}) and locked." if reg.get("id") and locked else "Protocol locked but not registered." if locked else "Protocol not locked.")
    s_notes = (p.get("elements", {}).get("S") or {}).get("notes") or ""
    item(3, "yes" if s_notes else "manual", "Design rationale written." if s_notes else "Explain why these study designs were chosen (Study design → notes).")
    runs = [r for r in review.get("search_runs") or [] if r.get("status") == "imported"]
    dbs = {r["source"] for r in runs if SOURCES.get(r["source"], {}).get("type") in ("database", "trials_database")}
    regs = {r["source"] for r in runs if SOURCES.get(r["source"], {}).get("type") == "register"}
    has_strings = bool((review.get("search") or {}).get("blocks"))
    langs = (p.get("limits") or {}).get("languages") or []
    s4 = "yes" if len(dbs) >= 2 and has_strings and regs and not langs else ("partial" if len(dbs) >= 2 and has_strings else "no")
    item(4, s4, f"{len(dbs)} databases, {len(regs)} registers searched; strategy recorded" + ("; language limit applied." if langs else "."))
    mode = scr.get("mode", "single")
    ai2 = scr.get("ai_second_screener") and not review.get("is_dissertation")
    item(5, "yes" if mode == "dual" and not ai2 else ("partial" if mode in ("dual", "single_verify") else "no"),
         "Two independent human reviewers." if mode == "dual" and not ai2 else ("AI used as the second screener (report this)." if ai2 else f"Screening mode: {mode}."))
    dual_ext = studies and all(len((s.get("extraction") or {}).get("by_extractor") or {}) >= 2 for s in studies)
    item(6, "yes" if dual_ext else ("partial" if studies else "manual"), "Every study extracted twice." if dual_ext else "Not every study was extracted in duplicate.")
    ft_ex = [x for x in records if (x.get("status") or {}).get("ft") == "excluded"]
    with_reason = [x for x in ft_ex if (x.get("final_reason") or {}).get("ft")]
    item(7, "yes" if ft_ex and len(with_reason) == len(ft_ex) else ("no" if ft_ex else "manual"),
         f"{len(with_reason)}/{len(ft_ex)} full-text exclusions have a reason." if ft_ex else "No full-text exclusions yet.")
    filled = [s for s in studies if (s.get("extraction") or {}).get("consensus")]
    item(8, "yes" if studies and len(filled) == len(studies) else ("partial" if filled else "no"), f"{len(filled)}/{len(studies)} studies have characteristics recorded.")
    rob_done = [s for s in studies if (s.get("rob") or {}).get("overall")]
    item(9, "yes" if studies and len(rob_done) == len(studies) else ("partial" if rob_done else "no"), f"{len(rob_done)}/{len(studies)} studies assessed with a validated tool.")
    fund = [s for s in studies if ((s.get("extraction") or {}).get("consensus") or {}).get("funding")]
    item(10, "yes" if studies and len(fund) == len(studies) else ("partial" if fund else "no"), f"Funding recorded for {len(fund)}/{len(studies)} studies.")
    ma = [a for a in analyses if a.get("result")]
    item(11, "yes" if ma and all(a["config"].get("model") == "random" or a["result"]["k"] < 2 for a in ma) else ("manual" if not ma else "partial"),
         "Random-effects models with stated estimators." if ma else "No meta-analysis run (state why if narrative — SWiM).")
    sens = [a for a in ma if a["config"].get("sensitivity_exclude_high_rob")]
    item(12, "yes" if sens else ("manual" if not ma else "partial"), "Sensitivity analysis excluding high-risk studies run." if sens else "Run a sensitivity analysis without high-risk studies.")
    item(13, "yes" if review.get("grade") else "manual", "GRADE risk-of-bias judgements recorded." if review.get("grade") else "Record GRADE judgements per outcome.")
    item(14, "yes" if any(a.get("subgroup") or a.get("metareg") for a in ma) or (ma and all(a["result"].get("I2", 0) < 25 for a in ma)) else ("manual" if not ma else "partial"),
         "Heterogeneity explored (subgroup / meta-regression) or low." if ma else "Discuss heterogeneity.")
    pb = [a for a in ma if (a.get("egger") or {}).get("available")]
    item(15, "yes" if pb else ("manual" if not ma else "partial"), "Funnel plot and Egger's test produced." if pb else "Investigate small-study effects.")
    item(16, "yes" if p.get("coi_statement") and p.get("funding_statement") else "no", "Review authors' conflicts and funding stated." if p.get("coi_statement") else "Add the authors' conflict-of-interest and funding statements.")
    crit_flaws = sum(1 for i in items if i["critical"] and i["status"] == "no")
    noncrit = sum(1 for i in items if not i["critical"] and i["status"] in ("no", "partial"))
    if crit_flaws > 1:
        overall = "Critically low"
    elif crit_flaws == 1:
        overall = "Low"
    elif noncrit > 1:
        overall = "Moderate"
    else:
        overall = "High"
    return {"items": items, "overall": overall, "critical_flaws": crit_flaws, "non_critical_weaknesses": noncrit,
            "note": "Self-check of the review's confidence rating (Shea et al., BMJ 2017). Items marked 'manual' need your judgement."}


PRISMA_ITEMS = [
    ("1", "Title"), ("2", "Abstract"), ("3", "Rationale"), ("4", "Objectives"), ("5", "Eligibility criteria"), ("6", "Information sources"),
    ("7", "Search strategy"), ("8", "Selection process"), ("9", "Data collection process"), ("10a", "Data items — outcomes"), ("10b", "Data items — other variables"),
    ("11", "Study risk of bias assessment"), ("12", "Effect measures"), ("13a", "Synthesis methods — eligibility for synthesis"), ("13b", "Data preparation"),
    ("13c", "Tabulation and display"), ("13d", "Synthesis methods"), ("13e", "Heterogeneity"), ("13f", "Sensitivity analyses"), ("14", "Reporting bias assessment"),
    ("15", "Certainty assessment"), ("16a", "Study selection — flow"), ("16b", "Excluded studies"), ("17", "Study characteristics"), ("18", "Risk of bias in studies"),
    ("19", "Results of individual studies"), ("20a", "Synthesis — characteristics"), ("20b", "Synthesis — results"), ("20c", "Heterogeneity results"), ("20d", "Sensitivity results"),
    ("21", "Reporting biases"), ("22", "Certainty of evidence"), ("23a", "Discussion — interpretation"), ("23b", "Limitations of evidence"), ("23c", "Limitations of review"),
    ("23d", "Implications"), ("24a", "Registration"), ("24b", "Protocol access"), ("24c", "Amendments"), ("25", "Support"), ("26", "Competing interests"),
    ("27", "Availability of data, code and materials"),
]
PRISMA_AUTO = {"5": "methods", "6": "methods", "7": "appendix_search", "8": "methods", "9": "methods", "10a": "methods", "11": "methods", "12": "methods",
               "13d": "methods", "13e": "methods", "13f": "methods", "14": "methods", "15": "methods", "16a": "flow", "16b": "excluded_table",
               "17": "characteristics_table", "18": "rob_table", "19": "forest", "20b": "forest", "20c": "forest", "21": "funnel", "22": "sof",
               "24a": "methods", "24c": "deviations", "27": "r_script"}


def prisma_checklist(review: dict) -> list[dict]:
    return [{"item": k, "label": l, "generated_by_implanr": PRISMA_AUTO.get(k), "status": "auto" if k in PRISMA_AUTO else "write"} for k, l in PRISMA_ITEMS]


# --------------------------------------------------------------------------
# Methods text + R script
# --------------------------------------------------------------------------

def methods_text(review: dict, analyses: list[dict]) -> list[str]:
    p = review.get("protocol") or {}
    reg = p.get("registration") or {}
    paras = []
    reg_txt = f"The protocol was registered in {reg.get('registry') or 'a registry'} ({reg.get('id')})." if reg.get("id") else \
        (f"The protocol was not registered ({reg.get('not_registered_reason')})." if reg.get("not_registered_reason") else "")
    paras.append(f"This review follows PRISMA 2020 and the Cochrane Handbook. {reg_txt}".strip())
    crit = all_criteria(p)
    inc = "; ".join(f"{ELEMENT_LABELS.get(c['element'], c['element'])}: {c['text']}" for c in crit if c["kind"] == "include")
    exc = "; ".join(c["text"] for c in crit if c["kind"] == "exclude")
    paras.append(f"Eligibility criteria (inclusion): {inc or 'not stated'}. Exclusion: {exc or 'none'}.")
    runs = [r for r in review.get("search_runs") or [] if r.get("status") == "imported"]
    if runs:
        src = "; ".join(f"{SOURCES.get(r['source'], {}).get('label', r['source'])} ({r.get('run_at', '')[:10]}, {r.get('route_label', r.get('route', ''))}, {r.get('n_imported', 0)} records)" for r in runs)
        paras.append(f"Information sources: {src}. Full strategies are given in the appendix (PRISMA-S).")
    scr = review.get("screening") or {}
    mode = {"single": "one reviewer", "single_verify": f"one reviewer with {scr.get('verify_pct', 20)}% verified by a second", "dual": "two reviewers independently"}.get(scr.get("mode", "single"))
    ai = " An AI screener (Implanr, assistive) acted as the second reviewer with the PI's approval; disagreements were resolved by an adjudicator." if scr.get("ai_second_screener") and not review.get("is_dissertation") else ""
    stop = scr.get("stopping_rule") or {}
    stop_txt = f" Prioritised screening was used with a stopping rule of {stop.get('value')} ({stop.get('type', '').replace('_', ' ')})." if stop.get("type") not in (None, "none") else ""
    paras.append(f"Titles/abstracts and then full texts were screened by {mode}; disagreements were resolved by discussion or adjudication.{ai}{stop_txt}")
    paras.append("Data were extracted with a piloted form" + (" in duplicate." if (review.get("extraction_settings") or {}).get("dual") else "."))
    tools = sorted({ROB_TOOLS[t]["label"] for t in (review.get("rob_tools_used") or []) if t in ROB_TOOLS})
    if tools:
        paras.append(f"Risk of bias was assessed with {', '.join(tools)} by two reviewers.")
    for a in analyses:
        c = a.get("config") or {}
        if not a.get("result"):
            continue
        meas = {"MD": "mean differences", "SMD": "standardised mean differences (Hedges' g)", "RR": "risk ratios", "OR": "odds ratios", "RD": "risk differences",
                "PLO": "logit-transformed proportions", "PFT": "Freeman–Tukey transformed proportions", "IRLN": "log incidence rates", "MN": "means",
                "MD_PAIRED": "paired mean differences", "GEN": "the reported effect estimates", "GEN_RATIO": "log ratios"}.get(c.get("measure"), c.get("measure"))
        if c.get("model") == "common":
            mod = "a common-effect (inverse-variance) model"
        else:
            mod = f"a random-effects model with {c.get('tau2_method', 'REML')} estimation of τ² and {'Hartung–Knapp–Sidik–Jonkman' if c.get('ci_method') == 'hksj' else 'Wald-type'} confidence intervals"
        paras.append(f"{a.get('title', 'Outcome')}: {meas} were pooled with {mod}; heterogeneity was quantified with τ², I² and a {a['result'].get('pi_method', 't')} prediction interval."
                     + (" Implant-level data were adjusted for clustering with a design effect." if c.get("icc") else ""))
    paras.append("Certainty of evidence was rated with GRADE. Analyses were run in Implanr; an R (metafor) script reproducing them is provided.")
    return [x for x in paras if x]


def r_script(analysis: dict) -> str:
    c = analysis.get("config") or {}
    rows = analysis.get("studies") or []
    measure = c.get("measure", "MD")
    meth = c.get("tau2_method", "REML") if c.get("model") != "common" else "EE"
    test = "knha" if c.get("ci_method") == "hksj" else "z"
    lines = ["# Implanr — reproducible meta-analysis", f"# Review: {analysis.get('review_title', '')}", f"# Analysis: {analysis.get('title', '')}",
             "# install.packages('metafor')", "library(metafor)", "", "dat <- data.frame("]
    lines.append("  study = c(" + ", ".join(json.dumps(r.get("label", "")) for r in rows) + "),")
    lines.append("  yi = c(" + ", ".join(f"{r['yi']:.10g}" for r in rows) + "),")
    lines.append("  vi = c(" + ", ".join(f"{r['vi']:.10g}" for r in rows) + ")")
    lines.append(")")
    lines.append(f"res <- rma(yi, vi, data = dat, method = \"{meth}\", test = \"{test}\", slab = study)")
    lines.append("summary(res)")
    lines.append("confint(res)   # Q-profile CI for tau^2")
    tr = ", transf = exp" if MEASURE_RATIO.get(measure) else (", transf = transf.ilogit" if measure == "PLO" else "")
    lines.append(f"predict(res{tr})")
    lines.append(f"forest(res{tr})")
    lines.append("funnel(res); regtest(res, model = \"lm\")   # Egger")
    if c.get("ci_method") == "hksj":
        lines.append("# HKSJ as in RevMan: test = 'knha' (no truncation)")
    return "\n".join(lines) + "\n"


MEASURE_RATIO = {"RR": True, "OR": True, "IRLN": True, "GEN_RATIO": True}
