"""Institutional literature access — policy engine and encrypted vault.

Implements claude/institutional-literature-access-policy.md (v0.1):

* Route A — institution-owned API keys / tokens, encrypted per institution (AES-256-GCM,
  key derived with HKDF from SR_ACCESS_MASTER_KEY + org id). Never stored in clear,
  never returned by the API (masked), never logged.
* Route B — the user signs in personally (OpenAthens / Shibboleth / EZproxy): Implanr only
  stores the institution's sign-in metadata and opens a guided search.
* Route C — full text through the institution's link resolver / proxy prefix.
* Usernames / passwords for database websites are refused.
* Route A is enabled per vendor only after Implanr records the vendor's written confirmation.
"""
from __future__ import annotations

import base64
import hashlib
import os
import re
from datetime import date, datetime, timezone
from typing import Any, Optional
from urllib.parse import quote

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

ROUTES = ("api_key", "sso", "link_resolver")
STATUSES = ("pending_vendor", "active", "suspended", "expired", "revoked")
PERMITTED_USES = ("search", "metadata", "ai_screening", "team_share_abstracts")

# Product → vendor, and whether Route A (API key) exists for it at all.
PRODUCTS = {
    "scopus": {"label": "Scopus", "vendor": "elsevier", "api": True, "secret_fields": ["api_key", "inst_token"]},
    "sciencedirect": {"label": "ScienceDirect", "vendor": "elsevier", "api": True, "secret_fields": ["api_key", "inst_token"]},
    "embase": {"label": "Embase", "vendor": "elsevier", "api": False, "secret_fields": []},
    "wos": {"label": "Web of Science", "vendor": "clarivate", "api": True, "secret_fields": ["api_key"]},
    "cochrane": {"label": "Cochrane Library", "vendor": "wiley", "api": False, "secret_fields": []},
    "pubmed": {"label": "PubMed (NCBI API key)", "vendor": "ncbi", "api": True, "secret_fields": ["api_key"]},
    "openalex": {"label": "OpenAlex (API key)", "vendor": "openalex", "api": True, "secret_fields": ["api_key"]},
    "semanticscholar": {"label": "Semantic Scholar (API key)", "vendor": "ai2", "api": True, "secret_fields": ["api_key"]},
    "ebsco": {"label": "EBSCO", "vendor": "ebsco", "api": False, "secret_fields": []},
    "ovid": {"label": "Ovid", "vendor": "wolters_kluwer", "api": False, "secret_fields": []},
    "other": {"label": "Other publisher / database", "vendor": "other", "api": False, "secret_fields": []},
}
# Vendors whose terms already allow institution / personal keys through an app (policy §11).
VENDORS_PRECONFIRMED = {"ncbi", "openalex", "ai2"}
VENDOR_LABEL = {"elsevier": "Elsevier", "clarivate": "Clarivate", "wiley": "Wiley", "ncbi": "NCBI", "openalex": "OpenAlex",
                "ai2": "Allen Institute (Semantic Scholar)", "ebsco": "EBSCO", "wolters_kluwer": "Wolters Kluwer", "other": "Other"}

FORBIDDEN_KEYS = {"password", "passwd", "pwd", "username", "user", "login", "cookie", "session", "sessionid"}


class PolicyError(ValueError):
    pass


def _master_key(fallback_secret: str = "") -> bytes:
    raw = os.environ.get("SR_ACCESS_MASTER_KEY", "")
    if raw:
        try:
            k = base64.b64decode(raw)
            if len(k) >= 32:
                return k[:32]
        except Exception:
            pass
        return hashlib.sha256(raw.encode()).digest()
    if not fallback_secret:
        raise PolicyError("SR_ACCESS_MASTER_KEY is not configured on the server")
    return hashlib.sha256(("implanr-sr-access:" + fallback_secret).encode()).digest()


def _org_key(org_id: str, fallback_secret: str = "", version: int = 1) -> bytes:
    hk = HKDF(algorithm=hashes.SHA256(), length=32, salt=f"implanr-sr-v{version}".encode(), info=f"org:{org_id}".encode())
    return hk.derive(_master_key(fallback_secret))


def encrypt_secret(org_id: str, plaintext: str, fallback_secret: str = "") -> dict:
    if not org_id:
        raise PolicyError("Access can only be stored for an institution")
    nonce = os.urandom(12)
    ct = AESGCM(_org_key(org_id, fallback_secret)).encrypt(nonce, plaintext.encode(), org_id.encode())
    return {"v": 1, "nonce": base64.b64encode(nonce).decode(), "ct": base64.b64encode(ct).decode()}


def decrypt_secret(org_id: str, blob: dict, fallback_secret: str = "") -> str:
    nonce, ct = base64.b64decode(blob["nonce"]), base64.b64decode(blob["ct"])
    return AESGCM(_org_key(org_id, fallback_secret, blob.get("v", 1))).decrypt(nonce, ct, org_id.encode()).decode()


def mask(secret: str) -> str:
    s = secret or ""
    return ("•" * 8 + s[-4:]) if len(s) > 4 else "•" * 8


def validate_entry(body: dict) -> dict:
    """Validate an access entry from the admin. Raises PolicyError on anything the policy forbids."""
    keys = list(body.keys()) + list((body.get("secrets") or {}).keys()) + list((body.get("sso") or {}).keys())
    for k in keys:
        if k in ("login_url",):
            continue
        if k.lower() in FORBIDDEN_KEYS or re.search(r"pass(word)?|login|cookie|username", k, re.I):
            raise PolicyError("Implanr never stores usernames, passwords or cookies for database websites (policy §2.3). "
                              "Use an institution API key, or the institution's sign-in (OpenAthens / Shibboleth / EZproxy).")
    product = body.get("product")
    if product not in PRODUCTS:
        raise PolicyError("Unknown product")
    route = body.get("route")
    if route not in ROUTES:
        raise PolicyError("Route must be api_key, sso or link_resolver")
    p = PRODUCTS[product]
    secrets: dict = {}
    if route == "api_key":
        if not p["api"]:
            raise PolicyError(f"{p['label']} has no API that Implanr can use — choose the institution sign-in route instead.")
        for f in p["secret_fields"]:
            v = (body.get("secrets") or {}).get(f)
            if v:
                v = str(v).strip()
                if len(v) < 8 or len(v) > 512 or re.search(r"\s", v):
                    raise PolicyError(f"{f.replace('_', ' ')} looks invalid")
                secrets[f] = v
        if "api_key" not in secrets:
            raise PolicyError("An API key is required for this route")
        if not body.get("confirm_licence"):
            raise PolicyError("Confirm that the institution holds a current licence and that the key was issued to it (policy §6).")
        if p["vendor"] not in VENDORS_PRECONFIRMED and not body.get("confirm_vendor_permits"):
            raise PolicyError("Confirm the vendor permits use of this key through a third-party platform, and attach its permission (policy §6).")
    meta = {}
    if route == "sso":
        sso = body.get("sso") or {}
        if not (sso.get("entity_id") or sso.get("proxy_prefix") or sso.get("login_url")):
            raise PolicyError("Give the OpenAthens / Shibboleth entity ID, an EZproxy prefix or the sign-in URL")
        meta["sso"] = {k: _url_or_text(sso.get(k)) for k in ("type", "entity_id", "proxy_prefix", "login_url") if sso.get(k)}
    if route == "link_resolver":
        lr = body.get("resolver") or {}
        if not (lr.get("base_url") or lr.get("proxy_prefix")):
            raise PolicyError("Give the OpenURL link-resolver base URL or the proxy prefix")
        meta["resolver"] = {k: _url_or_text(lr.get(k)) for k in ("base_url", "proxy_prefix") if lr.get(k)}
    uses = body.get("permitted_uses") or {}
    lic = {
        "licence_holder": str(body.get("licence_holder") or "")[:200],
        "licence_start": _date_or_none(body.get("licence_start")),
        "licence_end": _date_or_none(body.get("licence_end")),
        "contact": str(body.get("contact") or "")[:200],
        "vendor_terms_ref": str(body.get("vendor_terms_ref") or "")[:300],
    }
    if route == "api_key" and not lic["licence_end"]:
        raise PolicyError("Enter the licence end date so access stops automatically at expiry (policy §10).")
    return {"product": product, "vendor": p["vendor"], "route": route, "secrets": secrets, "meta": meta,
            "permitted_uses": {u: bool(uses.get(u, u in ("search", "metadata"))) for u in PERMITTED_USES}, **lic}


def _url_or_text(v: Any) -> str:
    s = str(v or "").strip()[:500]
    if s.lower().startswith(("http://", "https://")) or not re.search(r"[<>\"']", s):
        return s
    raise PolicyError("Invalid URL")


def _date_or_none(v) -> Optional[str]:
    if not v:
        return None
    try:
        return date.fromisoformat(str(v)[:10]).isoformat()
    except ValueError:
        raise PolicyError("Dates must be YYYY-MM-DD")


def effective_status(doc: dict, vendor_confirmed: dict, today: Optional[date] = None) -> str:
    today = today or datetime.now(timezone.utc).date()
    if doc.get("status") in ("revoked", "suspended"):
        return doc["status"]
    end = doc.get("licence_end")
    if end and date.fromisoformat(end) < today:
        return "expired"
    if doc.get("route") == "api_key" and doc.get("vendor") not in VENDORS_PRECONFIRMED and not vendor_confirmed.get(doc.get("vendor")):
        return "pending_vendor"
    return "active"


def public_view(doc: dict, vendor_confirmed: dict) -> dict:
    """Masked view: secrets are never returned (policy §6)."""
    out = {k: v for k, v in doc.items() if k not in ("secrets_enc", "_id", "secret_masks")}
    out["id"] = str(doc.get("_id", doc.get("id", "")))
    out["secrets"] = dict(doc.get("secret_masks") or {})
    out["effective_status"] = effective_status(doc, vendor_confirmed)
    out["product_label"] = PRODUCTS.get(doc.get("product"), {}).get("label", doc.get("product"))
    out["vendor_label"] = VENDOR_LABEL.get(doc.get("vendor"), doc.get("vendor"))
    return out


SOURCE_PRODUCT = {"scopus": "scopus", "wos": "wos", "embase": "embase", "cochrane": "cochrane", "pubmed": "pubmed",
                  "openalex": "openalex", "semanticscholar": "semanticscholar"}


def resolve_route(source: str, source_meta: dict, access_docs: list[dict], vendor_confirmed: dict, today: Optional[date] = None) -> dict:
    """Pick the route for one source for the requesting user's institution (policy §14):
    active Route A → open API (free sources) → guided (Route B with SSO link if configured)."""
    product = SOURCE_PRODUCT.get(source)
    docs = [d for d in access_docs if d.get("product") == product]
    api = next((d for d in docs if d.get("route") == "api_key" and effective_status(d, vendor_confirmed, today) == "active"), None)
    sso = next((d for d in access_docs if d.get("route") == "sso" and effective_status(d, vendor_confirmed, today) == "active"
                and (d.get("product") == product or d.get("product") == "other")), None)
    resolver = next((d for d in access_docs if d.get("route") == "link_resolver" and effective_status(d, vendor_confirmed, today) == "active"), None)
    licensed = bool(source_meta.get("licensed"))
    if api and source_meta.get("live"):
        uses = api.get("permitted_uses") or {}
        return {"route": "api_institution", "label": "Institution API key", "access_id": str(api.get("_id")),
                "ai_screening_allowed": bool(uses.get("ai_screening")) if licensed else True,
                "share_abstracts": bool(uses.get("team_share_abstracts")) if licensed else True,
                "proxy_prefix": ((sso or {}).get("meta") or {}).get("sso", {}).get("proxy_prefix")}
    if source_meta.get("live") and not licensed:
        return {"route": "api_open", "label": "Open API", "access_id": str(api.get("_id")) if api else None, "ai_screening_allowed": True,
                "share_abstracts": True, "proxy_prefix": None}
    why = ""
    if licensed and product and PRODUCTS.get(product, {}).get("api"):
        pending = next((d for d in docs if d.get("route") == "api_key"), None)
        if pending:
            st = effective_status(pending, vendor_confirmed, today)
            why = {"pending_vendor": f"Institution key held but waiting for {VENDOR_LABEL.get(pending.get('vendor'))}'s written confirmation (policy §11).",
                   "expired": "Institution licence end date has passed.", "suspended": "Institution key suspended.", "revoked": "Institution key revoked."}.get(st, "")
        else:
            why = "No institution API key for this database."
    return {"route": "guided", "label": "Sign in through your institution, then export" if licensed else "Guided search, then import",
            "access_id": str(sso.get("_id")) if sso else None, "ai_screening_allowed": (False if licensed else True),
            "share_abstracts": not licensed, "proxy_prefix": ((sso or {}).get("meta") or {}).get("sso", {}).get("proxy_prefix"),
            "login_url": ((sso or {}).get("meta") or {}).get("sso", {}).get("login_url"), "why": why,
            "resolver": ((resolver or {}).get("meta") or {}).get("resolver")}


def proxied(url: str, proxy_prefix: Optional[str]) -> str:
    if not proxy_prefix:
        return url
    pp = proxy_prefix.strip()
    if "{url}" in pp:
        return pp.replace("{url}", quote(url, safe=""))
    if pp.endswith("url=") or pp.endswith("qurl="):
        return pp + quote(url, safe="")
    return pp.rstrip("/") + "/login?url=" + url


def openurl_link(resolver: Optional[dict], record: dict) -> Optional[str]:
    if not resolver:
        return None
    base = resolver.get("base_url")
    target = None
    if base:
        q = [("url_ver", "Z39.88-2004"), ("rft_val_fmt", "info:ofi/fmt:kev:mtx:journal")]
        if record.get("doi"):
            q.append(("rft_id", f"info:doi/{record['doi']}"))
        if record.get("pmid"):
            q.append(("rft_id", f"info:pmid/{record['pmid']}"))
        q += [("rft.atitle", record.get("title", "")[:200]), ("rft.jtitle", record.get("journal", "")[:200]), ("rft.date", str(record.get("year") or ""))]
        sep = "&" if "?" in base else "?"
        target = base + sep + "&".join(f"{k}={quote(str(v), safe='')}" for k, v in q if v)
    elif record.get("doi"):
        target = f"https://doi.org/{record['doi']}"
    if target and resolver.get("proxy_prefix") and not base:
        return proxied(target, resolver["proxy_prefix"])
    return target
