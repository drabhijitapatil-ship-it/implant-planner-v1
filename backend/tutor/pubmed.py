"""NCBI E-utilities client for the literature watch (spec v2.1 §20).

Set NCBI_API_KEY (10 requests/s instead of 3) and NCBI_EMAIL in the backend
environment; both are optional. Abstracts are used for triage only and are never
shown or stored beyond the proposal's own triage record.
"""
from __future__ import annotations

import asyncio
import os
import re
import xml.etree.ElementTree as ET
from typing import Any, Dict, List, Optional

import httpx

BASE = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils"
TOOL = "implanr-tutor"


class PubMedError(Exception):
    pass


def _params(extra: Dict[str, Any]) -> Dict[str, Any]:
    p = {"db": "pubmed", "tool": TOOL}
    if os.environ.get("NCBI_EMAIL"):
        p["email"] = os.environ["NCBI_EMAIL"]
    if os.environ.get("NCBI_API_KEY"):
        p["api_key"] = os.environ["NCBI_API_KEY"]
    p.update(extra)
    return p


def _pause() -> float:
    return 0.12 if os.environ.get("NCBI_API_KEY") else 0.4


async def _get(client: httpx.AsyncClient, path: str, params: Dict[str, Any]) -> httpx.Response:
    for attempt in range(3):
        try:
            r = await client.get(f"{BASE}/{path}", params=_params(params), timeout=30)
        except httpx.HTTPError as e:
            if attempt == 2:
                raise PubMedError(f"PubMed did not answer ({type(e).__name__}).")
            await asyncio.sleep(1.5 * (attempt + 1))
            continue
        if r.status_code == 429 or r.status_code >= 500:
            await asyncio.sleep(1.5 * (attempt + 1))
            continue
        if r.status_code != 200:
            raise PubMedError(f"PubMed returned HTTP {r.status_code}.")
        return r
    raise PubMedError("PubMed is busy; try again later.")


async def search(client: httpx.AsyncClient, term: str, since: str, retmax: int = 5) -> Dict[str, Any]:
    """`since` is YYYY/MM/DD (publication date)."""
    r = await _get(client, "esearch.fcgi", {"term": term, "retmode": "json", "retmax": retmax, "sort": "pub_date",
                                             "datetype": "pdat", "mindate": since, "maxdate": "3000"})
    res = (r.json() or {}).get("esearchresult") or {}
    return {"pmids": res.get("idlist") or [], "total_count": int(res.get("count") or 0)}


def _text(el: Optional[ET.Element]) -> str:
    return "".join(el.itertext()).strip() if el is not None else ""


def parse_efetch(xml_text: str) -> List[Dict[str, Any]]:
    out = []
    root = ET.fromstring(xml_text)
    for art in root.findall(".//PubmedArticle"):
        mc = art.find("MedlineCitation")
        a = mc.find("Article") if mc is not None else None
        if a is None:
            continue
        pmid = _text(mc.find("PMID"))
        authors = []
        for au in a.findall("AuthorList/Author"):
            ln, ini = _text(au.find("LastName")), _text(au.find("Initials"))
            if ln:
                authors.append(f"{ln} {ini}".strip())
        ji = a.find("Journal/JournalIssue")
        year = _text(ji.find("PubDate/Year")) if ji is not None else ""
        if not year and ji is not None:
            m = re.search(r"\d{4}", _text(ji.find("PubDate/MedlineDate")))
            year = m.group(0) if m else ""
        doi = ""
        for idel in art.findall("PubmedData/ArticleIdList/ArticleId"):
            if idel.get("IdType") == "doi":
                doi = _text(idel)
        abstract = " ".join(_text(x) for x in a.findall("Abstract/AbstractText"))
        out.append({
            "pmid": pmid, "doi": doi, "title": _text(a.find("ArticleTitle")),
            "journal": _text(a.find("Journal/ISOAbbreviation")) or _text(a.find("Journal/Title")),
            "year": int(year) if year.isdigit() else None,
            "volume": _text(ji.find("Volume")) if ji is not None else "", "issue": _text(ji.find("Issue")) if ji is not None else "",
            "pages": _text(a.find("Pagination/MedlinePgn")),
            "types": [_text(t) for t in a.findall("PublicationTypeList/PublicationType")],
            "authors": authors, "abstract": abstract,
        })
    return out


async def fetch(client: httpx.AsyncClient, pmids: List[str]) -> List[Dict[str, Any]]:
    out: List[Dict[str, Any]] = []
    for i in range(0, len(pmids), 20):
        r = await _get(client, "efetch.fcgi", {"id": ",".join(pmids[i:i + 20]), "retmode": "xml"})
        out += parse_efetch(r.text)
        await asyncio.sleep(_pause())
    return out


def citation(a: Dict[str, Any]) -> str:
    au = a.get("authors") or []
    aus = ", ".join(au[:3]) + (", et al" if len(au) > 3 else "")
    vol = a.get("volume") or ""
    tail = f"{a.get('year') or ''}{';' + vol if vol else ''}{'(' + a['issue'] + ')' if a.get('issue') else ''}{':' + a['pages'] if a.get('pages') else ''}"
    return re.sub(r"\s+", " ", f"{aus}. {a.get('title') or ''} {a.get('journal') or ''}. {tail}.").strip()
