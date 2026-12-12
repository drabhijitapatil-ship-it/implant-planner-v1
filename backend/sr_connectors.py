"""Live literature connectors (async, httpx). Each returns {'count': int, 'records': [...], 'truncated': bool}.

Open sources: PubMed (E-utilities), Europe PMC, OpenAlex, Semantic Scholar, ClinicalTrials.gov,
citation chasing (OpenAlex), Unpaywall (open-access full text).
Licensed sources (Route A only, with the institution's own key): Scopus Search API, Web of Science Starter API.

Every connector caps the number of records (policy §8.3: only what the review needs, no bulk harvesting)
and never logs keys.
"""
from __future__ import annotations

import asyncio
import re
from typing import Any, Optional

import httpx

import sr_engine as E

DEFAULT_CAP = 3000
UA = "Implanr-SystematicReview/1.0 (mailto:info@implanr.com)"


class ConnectorError(RuntimeError):
    pass


def _client(transport: Optional[httpx.AsyncBaseTransport] = None) -> httpx.AsyncClient:
    return httpx.AsyncClient(timeout=httpx.Timeout(30.0), headers={"User-Agent": UA}, transport=transport, follow_redirects=True)


async def _get(client: httpx.AsyncClient, url: str, params: dict, headers: Optional[dict] = None, expect: str = "json"):
    for attempt in range(3):
        try:
            r = await client.get(url, params=params, headers=headers or {})
        except httpx.HTTPError as e:
            if attempt == 2:
                raise ConnectorError(f"Network error: {type(e).__name__}")
            await asyncio.sleep(0.5 * (attempt + 1))
            continue
        if r.status_code in (429, 500, 502, 503, 504) and attempt < 2:
            await asyncio.sleep(1.5 * (attempt + 1))
            continue
        if r.status_code in (401, 403):
            raise ConnectorError("The source refused access (check the institution's key or subscription).")
        if r.status_code >= 400:
            raise ConnectorError(f"The source returned HTTP {r.status_code}.")
        return r.json() if expect == "json" else r.text
    raise ConnectorError("The source is rate-limiting requests; try again shortly.")


# ---------------------------------------------------------------- PubMed
async def pubmed(query: str, api_key: Optional[str] = None, cap: int = DEFAULT_CAP, transport=None) -> dict:
    base = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/"
    common = {"db": "pubmed", "tool": "implanr", "email": "info@implanr.com"}
    if api_key:
        common["api_key"] = api_key
    async with _client(transport) as c:
        d = await _get(c, base + "esearch.fcgi", {**common, "term": query, "retmode": "json", "retmax": min(cap, 9999), "usehistory": "n"})
        res = d.get("esearchresult") or {}
        if res.get("ERROR"):
            raise ConnectorError(str(res["ERROR"])[:200])
        count = int(res.get("count", 0))
        ids = res.get("idlist") or []
        recs: list[dict] = []
        for i in range(0, len(ids), 200):
            xml = await _get(c, base + "efetch.fcgi", {**common, "id": ",".join(ids[i:i + 200]), "retmode": "xml"}, expect="text")
            recs.extend(E.parse_pubmed_xml(xml))
            if not api_key:
                await asyncio.sleep(0.35)  # NCBI: max 3 requests/second without a key
    for r in recs:
        r["ext_ids"] = {"pmid": r.get("pmid")}
    return {"count": count, "records": recs, "truncated": count > len(recs), "translation": res.get("querytranslation", "")}


# ---------------------------------------------------------------- Europe PMC
def _epmc_record(x: dict) -> dict:
    r = E.empty_record()
    r["title"] = x.get("title", "")
    r["abstract"] = re.sub(r"<[^>]+>", " ", x.get("abstractText") or "")
    r["authors"] = [a.get("fullName") or f"{a.get('lastName', '')} {a.get('initials', '')}".strip() for a in (x.get("authorList") or {}).get("author", [])]
    if not r["authors"] and x.get("authorString"):
        r["authors"] = [a.strip() for a in x["authorString"].rstrip(".").split(",") if a.strip()]
    r["year"] = x.get("pubYear")
    ji = x.get("journalInfo") or {}
    r["journal"] = (ji.get("journal") or {}).get("title") or x.get("journalTitle", "")
    r["volume"], r["issue"], r["pages"] = ji.get("volume", ""), ji.get("issue", ""), x.get("pageInfo", "")
    r["doi"], r["pmid"], r["pmcid"] = x.get("doi", ""), x.get("pmid", ""), x.get("pmcid", "")
    r["language"] = x.get("language", "")
    r["pub_types"] = (x.get("pubTypeList") or {}).get("pubType", []) or []
    r["keywords"] = (x.get("keywordList") or {}).get("keyword", []) or []
    r["ext_ids"] = {"epmc": f"{x.get('source')}:{x.get('id')}"}
    return E.finish_record(r)


async def europepmc(query: str, cap: int = DEFAULT_CAP, transport=None) -> dict:
    url = "https://www.ebi.ac.uk/europepmc/webservices/rest/search"
    recs, cursor, count = [], "*", 0
    async with _client(transport) as c:
        while len(recs) < cap:
            d = await _get(c, url, {"query": query, "format": "json", "resultType": "core", "pageSize": 1000 if cap > 1000 else max(25, cap), "cursorMark": cursor})
            count = int(d.get("hitCount", 0))
            page = (d.get("resultList") or {}).get("result") or []
            recs.extend(_epmc_record(x) for x in page)
            nxt = d.get("nextCursorMark")
            if not page or not nxt or nxt == cursor:
                break
            cursor = nxt
    return {"count": count, "records": recs[:cap], "truncated": count > min(len(recs), cap)}


# ---------------------------------------------------------------- OpenAlex
def _oa_abstract(inv: Optional[dict]) -> str:
    if not inv:
        return ""
    pos = []
    for word, idx in inv.items():
        for i in idx:
            pos.append((i, word))
    return " ".join(w for _, w in sorted(pos))


def _openalex_record(x: dict) -> dict:
    r = E.empty_record()
    r["title"] = x.get("title") or x.get("display_name") or ""
    r["abstract"] = _oa_abstract(x.get("abstract_inverted_index"))
    r["authors"] = [((a.get("author") or {}).get("display_name") or "") for a in x.get("authorships") or []]
    r["year"] = x.get("publication_year")
    src = ((x.get("primary_location") or {}).get("source") or {})
    r["journal"] = src.get("display_name", "")
    b = x.get("biblio") or {}
    r["volume"], r["issue"] = b.get("volume") or "", b.get("issue") or ""
    if b.get("first_page"):
        r["pages"] = "-".join(p for p in (b.get("first_page"), b.get("last_page")) if p)
    ids = x.get("ids") or {}
    r["doi"] = x.get("doi") or ids.get("doi") or ""
    r["pmid"] = (ids.get("pmid") or "").rstrip("/").split("/")[-1]
    r["language"] = x.get("language") or ""
    r["ext_ids"] = {"openalex": (x.get("id") or "").split("/")[-1]}
    oa = x.get("best_oa_location") or {}
    if oa.get("pdf_url"):
        r["oa_pdf_url"] = oa["pdf_url"]
    return E.finish_record(r)


async def openalex(query: str, api_key: Optional[str] = None, cap: int = DEFAULT_CAP, transport=None, filter_extra: str = "") -> dict:
    url = "https://api.openalex.org/works"
    recs, cursor, count = [], "*", 0
    flt = f"title_and_abstract.search:{query}" if query else ""
    if filter_extra:
        flt = f"{flt},{filter_extra}" if flt else filter_extra
    async with _client(transport) as c:
        while len(recs) < cap and cursor:
            params = {"filter": flt, "per_page": 200, "cursor": cursor, "mailto": "info@implanr.com"}
            if api_key:
                params["api_key"] = api_key
            d = await _get(c, url, params)
            count = int((d.get("meta") or {}).get("count") or 0)
            page = d.get("results") or []
            recs.extend(_openalex_record(x) for x in page)
            cursor = (d.get("meta") or {}).get("next_cursor")
            if not page:
                break
    return {"count": count, "records": recs[:cap], "truncated": count > min(len(recs), cap)}


async def citation_chase(dois: list[str], direction: str = "both", api_key: Optional[str] = None, cap: int = 1500, transport=None) -> dict:
    """Backward (references) and forward (citing) records for the included studies via OpenAlex."""
    url = "https://api.openalex.org/works"
    recs: list[dict] = []
    async with _client(transport) as c:
        ids = []
        for i in range(0, len(dois), 50):
            chunk = [d for d in dois[i:i + 50] if d]
            if not chunk:
                continue
            params = {"filter": "doi:" + "|".join(chunk), "per_page": 50, "select": "id,referenced_works"}
            if api_key:
                params["api_key"] = api_key
            d = await _get(c, url, params)
            ids.extend(d.get("results") or [])
        if direction in ("backward", "both"):
            refs = list(dict.fromkeys(w.split("/")[-1] for x in ids for w in x.get("referenced_works") or []))
            for i in range(0, min(len(refs), cap), 50):
                params = {"filter": "openalex:" + "|".join(refs[i:i + 50]), "per_page": 50}
                if api_key:
                    params["api_key"] = api_key
                d = await _get(c, url, params)
                recs.extend(_openalex_record(x) for x in d.get("results") or [])
        if direction in ("forward", "both"):
            for x in ids:
                wid = (x.get("id") or "").split("/")[-1]
                if not wid:
                    continue
                params = {"filter": f"cites:{wid}", "per_page": 200}
                if api_key:
                    params["api_key"] = api_key
                d = await _get(c, url, params)
                recs.extend(_openalex_record(y) for y in d.get("results") or [])
                if len(recs) >= cap:
                    break
    return {"count": len(recs), "records": recs[:cap], "truncated": len(recs) > cap}


# ---------------------------------------------------------------- Semantic Scholar
async def semanticscholar(query: str, api_key: Optional[str] = None, cap: int = 1000, transport=None) -> dict:
    url = "https://api.semanticscholar.org/graph/v1/paper/search"
    recs, offset, total = [], 0, 0
    headers = {"x-api-key": api_key} if api_key else {}
    async with _client(transport) as c:
        while len(recs) < min(cap, 1000):
            d = await _get(c, url, {"query": query, "offset": offset, "limit": 100, "fields": "title,abstract,authors,year,externalIds,venue,journal"}, headers)
            total = int(d.get("total") or 0)
            for x in d.get("data") or []:
                r = E.empty_record()
                r["title"], r["abstract"], r["year"] = x.get("title") or "", x.get("abstract") or "", x.get("year")
                r["authors"] = [a.get("name", "") for a in x.get("authors") or []]
                r["journal"] = (x.get("journal") or {}).get("name") or x.get("venue") or ""
                ext = x.get("externalIds") or {}
                r["doi"], r["pmid"] = ext.get("DOI", ""), ext.get("PubMed", "")
                r["ext_ids"] = {"s2": x.get("paperId")}
                recs.append(E.finish_record(r))
            if d.get("next") is None:
                break
            offset = d["next"]
            if not api_key:
                await asyncio.sleep(1.1)
    return {"count": total, "records": recs[:cap], "truncated": total > len(recs)}


# ---------------------------------------------------------------- ClinicalTrials.gov
async def ctgov(query: str, cap: int = 1000, transport=None) -> dict:
    url = "https://clinicaltrials.gov/api/v2/studies"
    recs, token, total = [], None, 0
    async with _client(transport) as c:
        while len(recs) < cap:
            params = {"query.term": query, "pageSize": 100, "countTotal": "true", "format": "json"}
            if token:
                params["pageToken"] = token
            d = await _get(c, url, params)
            total = int(d.get("totalCount") or total or 0)
            for s in d.get("studies") or []:
                ps = s.get("protocolSection") or {}
                idm, desc, st = ps.get("identificationModule") or {}, ps.get("descriptionModule") or {}, ps.get("statusModule") or {}
                r = E.empty_record()
                r["title"] = idm.get("officialTitle") or idm.get("briefTitle") or ""
                r["abstract"] = desc.get("briefSummary") or ""
                r["year"] = (st.get("startDateStruct") or {}).get("date", "")[:4]
                r["journal"] = "ClinicalTrials.gov"
                r["url"] = f"https://clinicaltrials.gov/study/{idm.get('nctId', '')}"
                r["pub_types"] = ["Trial registration", st.get("overallStatus", "")]
                r["ext_ids"] = {"nct": idm.get("nctId")}
                recs.append(E.finish_record(r))
            token = d.get("nextPageToken")
            if not token:
                break
    return {"count": total, "records": recs[:cap], "truncated": total > len(recs)}


# ---------------------------------------------------------------- Scopus (Route A)
async def scopus(query: str, api_key: str, inst_token: Optional[str] = None, cap: int = 2000, transport=None) -> dict:
    url = "https://api.elsevier.com/content/search/scopus"
    headers = {"X-ELS-APIKey": api_key, "Accept": "application/json"}
    if inst_token:
        headers["X-ELS-Insttoken"] = inst_token
    recs, start, total = [], 0, 0
    async with _client(transport) as c:
        while len(recs) < cap:
            d = await _get(c, url, {"query": query, "start": start, "count": 25, "view": "COMPLETE" if inst_token else "STANDARD"}, headers)
            sr = d.get("search-results") or {}
            total = int(sr.get("opensearch:totalResults") or 0)
            entries = [e for e in sr.get("entry") or [] if not e.get("error")]
            for e in entries:
                r = E.empty_record()
                r["title"] = e.get("dc:title", "")
                r["abstract"] = e.get("dc:description", "")
                auth = e.get("author") or []
                r["authors"] = [a.get("authname", "") for a in auth] if auth else ([e["dc:creator"]] if e.get("dc:creator") else [])
                r["journal"] = e.get("prism:publicationName", "")
                r["year"] = (e.get("prism:coverDate") or "")[:4]
                r["volume"], r["issue"], r["pages"] = e.get("prism:volume", ""), e.get("prism:issueIdentifier", ""), e.get("prism:pageRange", "") or ""
                r["doi"], r["pmid"] = e.get("prism:doi", ""), e.get("pubmed-id", "")
                r["keywords"] = [k.strip() for k in (e.get("authkeywords") or "").split("|") if k.strip()]
                r["ext_ids"] = {"scopus_eid": e.get("eid")}
                recs.append(E.finish_record(r))
            start += 25
            if not entries or start >= total:
                break
    return {"count": total, "records": recs[:cap], "truncated": total > len(recs)}


# ---------------------------------------------------------------- Web of Science Starter (Route A)
async def wos(query: str, api_key: str, cap: int = 2000, transport=None) -> dict:
    url = "https://api.clarivate.com/apis/wos-starter/v1/documents"
    recs, page, total = [], 1, 0
    async with _client(transport) as c:
        while len(recs) < cap:
            d = await _get(c, url, {"q": query, "db": "WOS", "limit": 50, "page": page}, {"X-ApiKey": api_key})
            total = int((d.get("metadata") or {}).get("total") or 0)
            hits = d.get("hits") or []
            for h in hits:
                r = E.empty_record()
                r["title"] = h.get("title", "")
                src = h.get("source") or {}
                r["journal"], r["year"] = src.get("sourceTitle", ""), src.get("publishYear")
                r["volume"], r["issue"] = src.get("volume", "") or "", src.get("issue", "") or ""
                pages = src.get("pages") or {}
                r["pages"] = pages.get("range", "") if isinstance(pages, dict) else ""
                ids = h.get("identifiers") or {}
                r["doi"], r["pmid"] = ids.get("doi", ""), ids.get("pmid", "")
                r["authors"] = [a.get("displayName", "") for a in ((h.get("names") or {}).get("authors") or [])]
                r["keywords"] = ((h.get("keywords") or {}).get("authorKeywords") or [])
                r["ext_ids"] = {"wos_uid": h.get("uid")}
                recs.append(E.finish_record(r))
            page += 1
            if not hits or len(recs) >= total:
                break
    return {"count": total, "records": recs[:cap], "truncated": total > len(recs),
            "note": "Web of Science Starter returns no abstracts; screen these titles, then fetch abstracts via DOI."}


# ---------------------------------------------------------------- Unpaywall
async def unpaywall(doi: str, email: str = "info@implanr.com", transport=None) -> Optional[dict]:
    if not doi:
        return None
    async with _client(transport) as c:
        try:
            d = await _get(c, f"https://api.unpaywall.org/v2/{doi}", {"email": email})
        except ConnectorError:
            return None
    best = d.get("best_oa_location") or {}
    if not best:
        return {"is_oa": False}
    return {"is_oa": True, "pdf_url": best.get("url_for_pdf"), "landing_url": best.get("url"), "license": best.get("license"), "version": best.get("version")}


async def run(source: str, query: str, keys: dict, cap: int = DEFAULT_CAP, transport=None) -> dict:
    if source == "pubmed":
        return await pubmed(query, keys.get("api_key"), cap, transport)
    if source == "europepmc":
        return await europepmc(query, cap, transport)
    if source == "openalex":
        return await openalex(query, keys.get("api_key"), cap, transport)
    if source == "semanticscholar":
        return await semanticscholar(query, keys.get("api_key"), min(cap, 1000), transport)
    if source == "ctgov":
        return await ctgov(query, min(cap, 2000), transport)
    if source == "scopus":
        if not keys.get("api_key"):
            raise ConnectorError("Scopus needs the institution's API key")
        return await scopus(query, keys["api_key"], keys.get("inst_token"), cap, transport)
    if source == "wos":
        if not keys.get("api_key"):
            raise ConnectorError("Web of Science needs the institution's API key")
        return await wos(query, keys["api_key"], cap, transport)
    raise ConnectorError("This source has no live connector; use the guided search and import its export file.")
