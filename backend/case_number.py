"""
Implanr Case ID (Dec 2026): one permanent number for every case.

- `procedure.case_number` is given once, when the case is created, and is never
  changed or reused. It is made from a running count, so it says nothing about
  the patient. The college's own `registration_number` is a separate field.
- Implanr default: IMP-2026-000123. One count for all colleges, from 1 each year.
- A college admin can set the college's own format instead, e.g. BVDU-2026-0001.
  It has its own count and is used for cases created from then on. A prefix
  belongs to one college only, so two colleges can never give the same number.
- `case_label(proc)` is what every screen, PDF and export prints.

See docs/CASE_ID.md.
"""
from __future__ import annotations

import asyncio
import logging
import re
from datetime import datetime, timedelta, timezone
from typing import Any, Awaitable, Callable, Dict, List, Optional

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from pymongo import ReturnDocument, UpdateOne
from pymongo.errors import DuplicateKeyError

IST = timezone(timedelta(hours=5, minutes=30))
DEFAULT_PREFIX = "IMP"
RESERVED = {"IMP", "IMPLANR", "IIC"}  # IIC: implant card numbers
DEFAULT_FORMAT = {"style": "implanr", "prefix": DEFAULT_PREFIX, "include_year": True, "digits": 6, "separator": "-"}
MAX_START = 999_999
_PREFIX = re.compile(r"^[A-Z][A-Z0-9]{1,9}$")
# A Case ID inside a text. "2026-000123" would otherwise pass for a phone number.
SHAPE = r"\b[A-Z][A-Z0-9]{1,9}[-/]20\d\d[-/]\d{3,7}\b"
_SMALL_WORDS = {"and", "of", "the", "for", "at", "in", "a"}


# ── pure rules (unit-tested without a database) ────────────────────────────

def clean_prefix(value: Any) -> str:
    return re.sub(r"\s+", "", str(value or "")).upper()


def prefix_error(prefix: str) -> Optional[str]:
    if not _PREFIX.match(prefix):
        return "Use 2 to 10 letters or numbers, starting with a letter."
    if prefix in RESERVED:
        return f"{prefix} is reserved for Implanr. Choose another prefix."
    return None


def suggest_prefix(name: Any) -> str:
    """Initials of the college's name: "Bharati Vidyapeeth Dental College" → BVDC."""
    words = [w for w in re.findall(r"[A-Za-z]+", str(name or "")) if w.lower() not in _SMALL_WORDS]
    out = "".join(w[0] for w in words).upper()[:6]
    return out if prefix_error(out) is None else ""


def render(fmt: Dict[str, Any], year: int, seq: int) -> str:
    sep = fmt.get("separator") or "-"
    parts = [fmt["prefix"], *([str(year)] if fmt.get("include_year", True) else []), str(seq).zfill(int(fmt.get("digits") or 6))]
    return sep.join(parts)


def created_at_of(doc: Dict[str, Any]) -> datetime:
    """When the case was created (UTC, naive). Old records may hold text or nothing."""
    v = doc.get("created_at")
    if isinstance(v, str):
        try:
            v = datetime.fromisoformat(v.replace("Z", "+00:00"))
        except ValueError:
            v = None
    if not isinstance(v, datetime):
        oid = doc.get("_id")
        v = oid.generation_time if isinstance(oid, ObjectId) else datetime.now(timezone.utc)
    return v.astimezone(timezone.utc).replace(tzinfo=None) if v.tzinfo else v


def year_of(when: Optional[datetime] = None) -> int:
    when = when or datetime.now(timezone.utc)
    return (when if when.tzinfo else when.replace(tzinfo=timezone.utc)).astimezone(IST).year


def case_label(proc: Dict[str, Any]) -> str:
    """The Case ID to print. The old "IMP" + 4 characters is only a stand-in for
    a case that has not been numbered yet."""
    return proc.get("case_number") or proc.get("badge_case_id") or f"IMP{str(proc.get('_id') or proc.get('id') or '')[-4:].upper()}"


def file_safe(label: str) -> str:
    return re.sub(r"[^A-Za-z0-9]+", "-", label or "").strip("-") or "case"


def search_pattern(term: Any) -> Optional[str]:
    """Regex for `case_number` from what somebody typed.

    With letters it matches from the start ("imp 2026 00012"). Digits alone match
    the running number at the end ("123" → IMP-2026-000123), so searching for
    tooth 26 does not return every case of 2026."""
    raw = re.sub(r"[\s#]+", "", str(term or ""))[:40]
    chars = re.sub(r"[-/]", "", raw)
    if len(chars) < 2 or not chars.isalnum() or not chars.isascii():
        return None
    if chars.isdigit():
        groups = [g for g in re.split(r"[-/]", raw) if g]
        last = groups[-1].lstrip("0")
        if not last:
            return None
        return "".join(f"[-/]{g}" for g in groups[:-1]) + f"[-/]0*{last}$"
    if not chars[0].isalpha():
        return None
    return "^" + "[-/]?".join(chars)


def search_conditions(term: Any) -> List[dict]:
    out: List[dict] = []
    pattern = search_pattern(term)
    if pattern:
        out.append({"case_number": {"$regex": pattern, "$options": "i"}})
    # The ID printed on completed cases before December 2026.
    old = re.sub(r"[\s#]+", "", str(term or "")).upper()
    if re.fullmatch(r"IMP[0-9A-F]{4}", old):
        out.append({"badge_case_id": old})
    return out


class CaseWords:
    """Takes patients' names and college numbers out of text going to an AI
    service, and puts the names back into the reply.

    `cases` are the cases the user may ask about. Each one goes out as a token
    (Patient_01) and its Case ID."""

    _TITLES = {"mr", "mrs", "ms", "miss", "dr", "prof", "shri", "smt", "kum", "patient", "the"}
    _LABELLED = re.compile(r"\b(reg(?:istration)?\.?|opd|uhid|mrd)(\s*(?:no|num|number|id)?\s*[.:#-]*\s*)(?=[\w/-]*\d)(\w[\w/-]*)", re.IGNORECASE)

    def __init__(self, cases: List[dict]):
        self.tokens: Dict[str, str] = {}
        self._subs: List[tuple] = []
        self._labels = {case_label(p).upper() for p in cases}
        parts: Dict[str, set] = {}
        for i, p in enumerate(cases):
            token = f"Patient_{i + 1:02d}"
            name = re.sub(r"\s+", " ", str(p.get("patient_name") or "")).strip()
            self.tokens[token] = name or "Unknown"
            if name:
                self._subs.append((re.compile(r"(?<!\w)" + r"\s+".join(map(re.escape, name.split(" "))) + r"(?!\w)", re.IGNORECASE), token))
                for w in re.findall(r"[^\W\d_]{4,}", name):
                    if w.lower() not in self._TITLES:
                        parts.setdefault(w.lower(), set()).add(token)
            for field in ("registration_number", "receipt_number", "patient_id"):
                v = str(p.get(field) or "").strip()
                if len(v) >= 4 and any(c.isdigit() for c in v):
                    self._subs.append((re.compile(rf"(?<![\w/-]){re.escape(v)}(?![\w/-])", re.IGNORECASE), case_label(p)))
        self._subs.sort(key=lambda x: -len(x[0].pattern))
        # Part of a name ("Patil's case") stands for a case only when one patient has it.
        for w, owners in parts.items():
            self._subs.append((re.compile(rf"(?<!\w){re.escape(w)}(?!\w)", re.IGNORECASE), next(iter(owners)) if len(owners) == 1 else "the patient"))

    def hide(self, text: Any) -> str:
        out = str(text or "")
        for rx, to in self._subs:
            out = rx.sub(lambda _m, t=to: t, out)
        # "Reg. no. 5521" of a case that is not on the list.
        return self._LABELLED.sub(lambda m: m.group(0) if m.group(3).upper() in self._labels else f"{m.group(1)}{m.group(2)}[hidden]", out)

    def show(self, text: str) -> str:
        for token, name in self.tokens.items():
            text = text.replace(token, name)
        return text


def hide_record_numbers(text: str, proc: Dict[str, Any]) -> str:
    """Replace this case's registration, receipt and patient numbers with its Case ID.
    A short number ("1042") is replaced only next to a word like "Reg. No.", because
    it could just as well be a measurement."""
    for field in ("registration_number", "receipt_number", "patient_id"):
        v = str(proc.get(field) or "").strip()
        if not v or not any(c.isdigit() for c in v):
            continue
        num = rf"(?<![\w/-]){re.escape(v)}(?![\w/-])"
        if len(v) >= 6 or (len(v) >= 4 and not v.isdigit()):
            text = re.sub(num, lambda _m: case_label(proc), text, flags=re.IGNORECASE)
        else:
            text = re.sub(rf"((?:\breg(?:istration)?|\bopd|\breceipt|\bpatient id|\bhospital)[\s\w.:#-]{{0,14}}?){num}",
                          lambda m: m.group(1) + case_label(proc), text, flags=re.IGNORECASE)
    return text


# ── service ────────────────────────────────────────────────────────────────

class FormatBody(BaseModel):
    style: str = Field(..., pattern="^(implanr|own)$")
    prefix: str = Field("", max_length=20)
    include_year: bool = True
    digits: int = Field(4, ge=3, le=6)
    separator: str = Field("-", pattern="^[-/]$")
    start_from: Optional[int] = Field(None, ge=1, le=MAX_START)


class CaseNumbers:
    def __init__(self, db, log_access: Callable[..., Awaitable[None]]):
        self.db, self.log_access = db, log_access

    async def ensure_indexes(self) -> None:
        await self.db.procedures.create_index("case_number", unique=True, name="case_number_unique",
                                              partialFilterExpression={"case_number": {"$type": "string"}})

    async def _org(self, org_id: Any) -> Optional[dict]:
        if not org_id or not ObjectId.is_valid(str(org_id)):
            return None
        return await self.db.organizations.find_one({"_id": ObjectId(str(org_id))}, {"name": 1, "case_id_format": 1})

    @staticmethod
    def format_of(org: Optional[dict]) -> Dict[str, Any]:
        f = (org or {}).get("case_id_format") or {}
        return {**DEFAULT_FORMAT, **f} if f.get("style") == "own" and f.get("prefix") else dict(DEFAULT_FORMAT)

    @staticmethod
    def _counter(fmt: Dict[str, Any], org_id: Any, year: int) -> str:
        whose = "implanr" if fmt["style"] == "implanr" else str(org_id)
        return f"case_id:{whose}:{fmt['prefix']}:{year if fmt.get('include_year', True) else 'all'}"

    async def _take(self, counter: str, count: int = 1) -> int:
        """Reserve `count` numbers and return the first one."""
        doc = await self.db.counters.find_one_and_update(
            {"_id": counter}, {"$inc": {"seq": count}}, upsert=True, return_document=ReturnDocument.AFTER)
        return int(doc["seq"]) - count + 1

    async def next_number(self, org_id: Any, when: Optional[datetime] = None) -> str:
        fmt, year = self.format_of(await self._org(org_id)), year_of(when)
        counter = self._counter(fmt, org_id, year)
        for _ in range(50):
            number = render(fmt, year, await self._take(counter))
            if not await self.db.procedures.find_one({"case_number": number}, {"_id": 1}):
                return number
        raise HTTPException(status_code=503, detail="A Case ID could not be given. Please try again.")

    async def stamp(self, doc: Dict[str, Any]) -> Dict[str, Any]:
        """Give a new case its number, just before it is saved for the first time."""
        doc["case_number"] = await self.next_number(doc.get("org_id"), created_at_of(doc))
        return doc

    async def ensure(self, proc: Dict[str, Any]) -> Dict[str, Any]:
        """Number a case that has none, e.g. one saved by an older server during an update."""
        if not proc.get("case_number"):
            number = await self.next_number(proc.get("org_id"), created_at_of(proc))
            oid = proc["_id"] if isinstance(proc["_id"], ObjectId) else ObjectId(str(proc["_id"]))
            r = await self.db.procedures.update_one({"_id": oid, "case_number": {"$exists": False}}, {"$set": {"case_number": number}})
            if not r.modified_count:
                number = ((await self.db.procedures.find_one({"_id": oid}, {"case_number": 1})) or {}).get("case_number") or number
            proc["case_number"] = number
        return proc

    async def backfill(self) -> int:
        """Number the cases made before Case IDs, oldest first. Safe to run again."""
        now = datetime.utcnow()
        try:  # one server process at a time, so the order holds
            await self.db.counters.update_one({"_id": "case_id_backfill", "until": {"$lt": now}},
                                              {"$set": {"until": now + timedelta(minutes=10)}}, upsert=True)
        except DuplicateKeyError:
            return 0
        try:
            todo = await self.db.procedures.find({"case_number": {"$exists": False}}, {"created_at": 1, "org_id": 1}).to_list(None)
            if not todo:
                return 0
            own: Dict[str, Any] = {}
            async for o in self.db.organizations.find({"case_id_format.style": "own"}, {"case_id_format": 1}):
                own[str(o["_id"])] = o["case_id_format"].get("since") or now
            by_year: Dict[int, List[dict]] = {}
            n = 0
            for p in sorted(todo, key=lambda p: (created_at_of(p), str(p["_id"]))):
                if own.get(str(p.get("org_id")), now) <= created_at_of(p):
                    await self.ensure(p)
                    n += 1
                else:
                    by_year.setdefault(year_of(created_at_of(p)), []).append(p)
            for year, cases in sorted(by_year.items()):
                first = await self._take(self._counter(DEFAULT_FORMAT, None, year), len(cases))
                for i in range(0, len(cases), 1000):
                    r = await self.db.procedures.bulk_write([
                        UpdateOne({"_id": p["_id"], "case_number": {"$exists": False}},
                                  {"$set": {"case_number": render(DEFAULT_FORMAT, year, first + i + k)}})
                        for k, p in enumerate(cases[i:i + 1000])], ordered=False)
                    n += r.modified_count
            logging.info("Case IDs: numbered %s existing case(s)", n)
            return n
        finally:
            await self.db.counters.update_one({"_id": "case_id_backfill"}, {"$set": {"until": now - timedelta(days=1)}})

    # -- the college's own format --
    async def _next_seq(self, fmt: Dict[str, Any], org_id: str) -> int:
        doc = await self.db.counters.find_one({"_id": self._counter(fmt, org_id, year_of())})
        return int((doc or {}).get("seq") or 0) + 1

    @staticmethod
    def may_edit(user: dict) -> bool:
        return bool(user.get("is_admin")) or user.get("role") == "administrator"

    async def _my_org(self, user: dict) -> dict:
        if user.get("role") not in ("implant_incharge", "administrator") and not user.get("is_admin"):
            raise HTTPException(status_code=403, detail="Only the In-Charge and your organization's admin can see this setting")
        org = await self._org(user.get("org_id"))
        if not org:
            raise HTTPException(status_code=400, detail="Your account is not linked to an organization")
        return org

    async def view(self, user: dict) -> dict:
        org = await self._my_org(user)
        fmt, oid = self.format_of(org), str(org["_id"])
        seq = await self._next_seq(fmt, oid)
        suggestion = suggest_prefix(org.get("name"))
        if suggestion and await self._taken(suggestion, oid):
            suggestion = ""
        meta = org.get("case_id_format") or {}
        return {"format": {k: fmt[k] for k in DEFAULT_FORMAT}, "next_number": seq, "example": render(fmt, year_of(), seq),
                "default_example": render(DEFAULT_FORMAT, year_of(), await self._next_seq(DEFAULT_FORMAT, oid)),
                "suggested_prefix": suggestion, "can_edit": self.may_edit(user),
                "updated_by": meta.get("updated_by"), "updated_at": meta["updated_at"].isoformat() + "Z" if meta.get("updated_at") else None}

    async def _taken(self, prefix: str, org_id: str) -> bool:
        owner = await self.db.case_id_prefixes.find_one({"_id": prefix})
        return bool(owner and owner.get("org_id") != org_id)

    async def _checked(self, body: FormatBody, org_id: str) -> tuple:
        """(format, next number) or an error the admin can act on."""
        if body.style == "implanr":
            return dict(DEFAULT_FORMAT), await self._next_seq(DEFAULT_FORMAT, org_id)
        prefix = clean_prefix(body.prefix)
        err = prefix_error(prefix)
        if not err and await self._taken(prefix, org_id):
            err = f"{prefix} is already used by another organization on Implanr. Choose another prefix."
        if err:
            raise HTTPException(status_code=400, detail=err)
        fmt = {"style": "own", "prefix": prefix, "include_year": body.include_year, "digits": body.digits, "separator": body.separator}
        nxt = await self._next_seq(fmt, org_id)
        if body.start_from is not None:
            if body.start_from < nxt:
                raise HTTPException(status_code=400, detail=f"Numbers up to {nxt - 1} have already been given. Start from {nxt} or higher.")
            nxt = body.start_from
        return fmt, nxt

    async def check(self, body: FormatBody, user: dict) -> dict:
        org = await self._my_org(user)
        fmt, nxt = await self._checked(body, str(org["_id"]))
        return {"example": render(fmt, year_of(), nxt), "next_number": nxt}

    async def save(self, body: FormatBody, user: dict, request: Optional[Request]) -> dict:
        org = await self._my_org(user)
        if not self.may_edit(user):
            raise HTTPException(status_code=403, detail="Only your organization's admin can change the Case ID format")
        oid, now = str(org["_id"]), datetime.utcnow()
        before = self.format_of(org)
        fmt, nxt = await self._checked(body, oid)
        if fmt["style"] == "own":
            try:
                await self.db.case_id_prefixes.insert_one({"_id": fmt["prefix"], "org_id": oid, "at": now, "by": user.get("name")})
            except DuplicateKeyError:
                if await self._taken(fmt["prefix"], oid):  # another college took it a moment ago
                    raise HTTPException(status_code=400, detail=f"{fmt['prefix']} is already used by another organization on Implanr. Choose another prefix.")
            if nxt > 1:
                await self.db.counters.update_one({"_id": self._counter(fmt, oid, year_of())}, {"$max": {"seq": nxt - 1}}, upsert=True)
        changed = {k: fmt[k] for k in DEFAULT_FORMAT} != {k: before[k] for k in DEFAULT_FORMAT}
        since = now if changed else ((org.get("case_id_format") or {}).get("since") or now)
        await self.db.organizations.update_one({"_id": org["_id"]}, {"$set": {"case_id_format": {
            **fmt, "since": since, "updated_at": now, "updated_by": user.get("name")}}})
        # A prefix this college tried but never used is free for others again.
        async for p in self.db.case_id_prefixes.find({"org_id": oid, "_id": {"$ne": fmt["prefix"]}}):
            if not await self.db.procedures.find_one({"case_number": {"$regex": f"^{p['_id']}[-/]"}}, {"_id": 1}):
                await self.db.case_id_prefixes.delete_one({"_id": p["_id"], "org_id": oid})
        await self.log_access(action="case_id_format_changed", resource_type="organization", resource_id=oid, user=user, request=request,
                              extra={"from": render(before, year_of(), 1), "to": render(fmt, year_of(), nxt)})
        return await self.view(user)


def build_router(svc: CaseNumbers, get_current_user) -> APIRouter:
    r = APIRouter(prefix="/organizations/me/case-id-format", tags=["case-id"])

    @r.get("")
    async def view(current_user: dict = Depends(get_current_user)):
        """How this college numbers its cases, with the next number."""
        return await svc.view(current_user)

    @r.post("/check")
    async def check(body: FormatBody, current_user: dict = Depends(get_current_user)):
        """What the next Case ID would look like, or why the format cannot be used. Saves nothing."""
        return await svc.check(body, current_user)

    @r.put("")
    async def save(body: FormatBody, request: Request, current_user: dict = Depends(get_current_user)):
        return await svc.save(body, current_user, request)

    return r


async def start(svc: CaseNumbers) -> None:
    """At start-up, before the first request: the unique index, then the older cases."""
    for step in (svc.ensure_indexes, svc.backfill):
        try:
            await step()
        except Exception as e:
            logging.warning("Case IDs: %s failed: %s", step.__name__, e)


async def background_loop(svc: CaseNumbers, interval_seconds: int = 6 * 3600) -> None:
    """Cases saved by an older server while a new version was going live."""
    while True:
        await asyncio.sleep(900)
        try:
            await svc.backfill()
        except Exception as e:
            logging.warning("Case IDs: %s", e)
        await asyncio.sleep(interval_seconds)
