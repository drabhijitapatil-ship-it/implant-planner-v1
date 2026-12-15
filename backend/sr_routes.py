"""Systematic Review & Meta-analysis — FastAPI routes (Research Module).

Mounted from server.py:
    api_router.include_router(sr_routes.build_router(db, get_current_user, user_from_token, ai_fn, uploads_dir, secret, dashboard_fn))

Prefixes: /research/reviews (the review workflow) and /research/access (institutional access, policy v0.1).

Collections: sr_reviews, sr_records, sr_studies, sr_analyses, sr_access, sr_access_usage,
research_mc_agreements (v3 multi-centre agreements; read only here), app_settings{_id: sr_vendor_confirmations}.
"""
from __future__ import annotations

import csv
import hashlib
import io
import json
import math
import random
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Awaitable, Callable, Optional
from urllib.parse import quote

from bson import ObjectId
from fastapi import APIRouter, Body, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse, Response

import sr_access as A
import sr_connectors as C
import sr_engine as E
import sr_render as RND
import sr_stats as S

REVIEW_ROLES = ("pi", "guide", "reviewer", "adjudicator", "extractor", "statistician", "information_specialist")
ROLE_LABEL = {"pi": "Principal investigator", "guide": "Guide", "reviewer": "Screening reviewer", "adjudicator": "Adjudicator",
              "extractor": "Data extractor / RoB assessor", "statistician": "Statistician", "information_specialist": "Information specialist"}
FACULTY_ADMIN = ("administrator", "implant_incharge")
CAN = {
    "manage": {"pi"},
    "search": {"pi", "information_specialist"},
    "screen": {"pi", "reviewer"},
    "adjudicate": {"pi", "adjudicator", "guide"},
    "extract": {"pi", "extractor", "reviewer"},
    "analyse": {"pi", "statistician"},
    "approve": {"guide"},
}
MAX_UPLOAD = 25 * 1024 * 1024
MAX_IMPORT_RECORDS = 20000


def _oid(s: str) -> ObjectId:
    try:
        return ObjectId(s)
    except Exception:
        raise HTTPException(status_code=404, detail="Not found")


def _pub(doc: Optional[dict]) -> Optional[dict]:
    if doc is None:
        return None
    doc = dict(doc)
    doc["id"] = str(doc.pop("_id"))
    return doc


def build_router(db, get_current_user, user_from_token=None, ai_fn: Optional[Callable[[str, str], Awaitable[str]]] = None,
                 uploads_dir: Optional[Path] = None, secret: str = "", dashboard_fn=None, transport=None):
    router = APIRouter(prefix="/research", tags=["research-sr"])
    up_dir = Path(uploads_dir or "uploads") / "sr_fulltext"

    # ================================================================ helpers
    def _deny_nurse(user):
        if user.get("role") == "nurse":
            raise HTTPException(status_code=403, detail="Research module is not available for the nurse role.")

    def _roles(rv: dict, user: dict) -> set[str]:
        roles = {m["role"] for m in rv.get("members", []) if m.get("user_id") == user["_id"]}
        if rv.get("pi_user_id") == user["_id"]:
            roles.add("pi")
        if rv.get("guide_user_id") == user["_id"]:
            roles.add("guide")
        if not roles and user.get("role") in FACULTY_ADMIN and (user.get("is_super_admin") or user.get("org_id") == rv.get("org_id")):
            roles.add("observer")
        return roles

    def _need(rv, user, action: str):
        roles = _roles(rv, user)
        if roles & CAN[action]:
            return roles
        raise HTTPException(status_code=403, detail=f"Your role in this review does not allow this ({action}).")

    async def _review(rid: str, user: dict) -> dict:
        _deny_nurse(user)
        rv = await db.sr_reviews.find_one({"_id": _oid(rid)})
        if not rv:
            raise HTTPException(status_code=404, detail="Review not found")
        if not _roles(rv, user):
            raise HTTPException(status_code=403, detail="You are not a member of this review.")
        return rv

    def _audit(update: dict, user: dict, action: str, detail: str = ""):
        entry = {"action": action, "detail": str(detail)[:500], "by_id": user["_id"], "by_name": user.get("name", ""), "at": E.now_iso()}
        update.setdefault("$push", {})["audit_log"] = {"$each": [entry], "$slice": -3000}
        update.setdefault("$set", {})["updated_at"] = E.now_iso()

    async def _save(rv: dict, update: dict):
        await db.sr_reviews.update_one({"_id": rv["_id"]}, update)

    def _locked(rv):
        return bool(rv.get("protocol_locked_at"))

    async def _vendor_conf() -> dict:
        doc = await db.app_settings.find_one({"_id": "sr_vendor_confirmations"}) or {}
        return {k: bool(v) for k, v in (doc.get("vendors") or {}).items()}

    async def _org_access(org_id: Optional[str]) -> list[dict]:
        if not org_id:
            return []
        return [d async for d in db.sr_access.find({"org_id": org_id})]

    async def _orgs_allowed(org_a: Optional[str], org_b: Optional[str]) -> bool:
        if not org_a or not org_b or org_a == org_b:
            return True
        ag = await db.research_mc_agreements.find_one({"active": True, "org_ids": {"$all": [org_a, org_b]}})
        return bool(ag)

    def _record_view(r: dict, user: dict, rv: dict, roles: set) -> dict:
        out = _pub(r)
        # Licensed abstracts: only for the licensing institution's members unless the licence allows team sharing (policy §8.2)
        if out.get("licensed_org_id") and not out.get("share_abstracts") and user.get("org_id") != out["licensed_org_id"]:
            out["abstract"] = ""
            out["abstract_hidden"] = "Abstract from a licensed database: view it through your own institution's access."
        blind = (rv.get("screening") or {}).get("blind", True)
        if blind and "pi" not in roles and "adjudicator" not in roles and "guide" not in roles:
            for st in E.STAGES:
                mine = [d for d in (r.get("decisions") or {}).get(st, []) if d.get("reviewer_id") == user["_id"]]
                if not mine:
                    out.setdefault("decisions", {})[st] = []
                    if (out.get("ai") or {}).get(st):
                        out["ai"][st] = {"hidden": True}
                else:
                    out.setdefault("decisions", {})[st] = mine + [d for d in (r.get("decisions") or {}).get(st, []) if d.get("reviewer_id") != user["_id"] and (out.get("status") or {}).get(st) in ("conflict", "included", "excluded")]
        out.pop("search_text", None)
        return out

    def _member_entry(u: dict, role: str) -> dict:
        return {"user_id": u["_id"], "name": u.get("name", ""), "role": role, "org_id": u.get("org_id"), "added_at": E.now_iso()}

    def _summary(rv: dict, user: dict, counts: dict) -> dict:
        return {"id": str(rv["_id"]), "code": rv.get("code"), "title": rv.get("title"), "status": rv.get("status"),
                "review_type": (rv.get("protocol") or {}).get("review_type"), "pi_name": rv.get("pi_name"),
                "is_dissertation": rv.get("is_dissertation", False), "protocol_locked": _locked(rv),
                "my_roles": sorted(_roles(rv, user)), "counts": counts, "updated_at": rv.get("updated_at")}

    async def _counts(rid) -> dict:
        rid = str(rid)
        total = await db.sr_records.count_documents({"review_id": rid})
        dups = await db.sr_records.count_documents({"review_id": rid, "duplicate_of": {"$ne": None}})
        inc = await db.sr_records.count_documents({"review_id": rid, "status.ft": "included"})
        conflicts = await db.sr_records.count_documents({"review_id": rid, "$or": [{"status.ta": "conflict"}, {"status.ft": "conflict"}]})
        studies = await db.sr_studies.count_documents({"review_id": rid})
        return {"records": total, "duplicates": dups, "included_reports": inc, "conflicts": conflicts, "studies": studies}

    # ================================================================ catalogue
    @router.get("/reviews/meta/catalogue")
    async def catalogue(user: dict = Depends(get_current_user)):
        _deny_nurse(user)
        return {"review_types": E.REVIEW_TYPES, "frameworks": E.FRAMEWORKS, "element_labels": E.ELEMENT_LABELS, "sources": E.SOURCES,
                "measures": S.MEASURES, "tau2_methods": S.TAU2_METHODS, "rob_tools": {k: {"label": v["label"], "levels": v["levels"],
                "domains": v.get("domains"), "items": v.get("items")} for k, v in E.ROB_TOOLS.items()},
                "roles": ROLE_LABEL, "default_fields": E.DEFAULT_FIELDS, "arm_fields": E.ARM_FIELDS, "grade_levels": E.GRADE_LEVELS,
                "outcome_hints": [{"match": h["match"], "advice": h["advice"]} for h in E.OUTCOME_HINTS]}

    # ================================================================ reviews
    @router.get("/reviews")
    async def list_reviews(user: dict = Depends(get_current_user)):
        _deny_nurse(user)
        q: dict = {"$or": [{"pi_user_id": user["_id"]}, {"members.user_id": user["_id"]}, {"guide_user_id": user["_id"]}]}
        if user.get("role") in FACULTY_ADMIN:
            q = {"$or": q["$or"] + ([{}] if user.get("is_super_admin") else [{"org_id": user.get("org_id")}])}
        out = []
        async for rv in db.sr_reviews.find(q).sort("updated_at", -1):
            out.append(_summary(rv, user, await _counts(rv["_id"])))
        return out

    @router.post("/reviews")
    async def create_review(body: dict, user: dict = Depends(get_current_user)):
        _deny_nurse(user)
        title = E._clean(body.get("title"), 200)
        if not title:
            raise HTTPException(status_code=400, detail="Title is required")
        code = (body.get("code") or "").strip().upper()
        if code and not re.fullmatch(r"[A-Z0-9-]{3,20}", code):
            raise HTTPException(status_code=400, detail="Code: 3–20 capital letters, digits or hyphens")
        if not code:
            code = "SR-" + hashlib.sha1(f"{title}{E.now_iso()}".encode()).hexdigest()[:6].upper()
        if await db.sr_reviews.find_one({"code": code}):
            raise HTTPException(status_code=400, detail=f"Review code {code} already exists")
        rtype = body.get("review_type") if body.get("review_type") in E.REVIEW_TYPES else "intervention"
        proto = E.suggest_protocol(body["question"], rtype) if body.get("question") and body.get("use_suggestion") else E.blank_protocol(rtype)
        if body.get("question"):
            proto["question"] = E._clean(body["question"], 600)
        is_diss = bool(body.get("is_dissertation"))
        guide_id = body.get("guide_user_id")
        guide = None
        if guide_id:
            guide = await db.users.find_one({"_id": _oid(guide_id)}, {"name": 1, "org_id": 1, "role": 1})
            if not guide:
                raise HTTPException(status_code=400, detail="Guide not found")
            if not await _orgs_allowed(user.get("org_id"), guide.get("org_id")):
                raise HTTPException(status_code=403, detail="The guide must be at your institution (or covered by a multi-centre agreement).")
        if is_diss and not guide:
            raise HTTPException(status_code=400, detail="A dissertation review needs a guide")
        now = E.now_iso()
        doc = {"code": code, "title": title, "org_id": user.get("org_id"), "status": "protocol", "is_dissertation": is_diss,
               "pi_user_id": user["_id"], "pi_name": user.get("name", ""), "guide_user_id": str(guide["_id"]) if guide else None,
               "guide_name": guide.get("name") if guide else None,
               "members": [_member_entry(user, "pi")] + ([{"user_id": str(guide["_id"]), "name": guide.get("name", ""), "role": "guide", "org_id": guide.get("org_id"), "added_at": now}] if guide else []),
               "protocol": proto, "protocol_versions": [], "deviations": [],
               "search": {"blocks": [], "design_filter": "cochrane_hsss" if rtype == "intervention" else "none", "press": {}},
               "search_runs": [], "screening": {"mode": "dual" if is_diss else "single", "verify_pct": 20, "ai_second_screener": False,
                                               "blind": True, "prioritise": True, "stopping_rule": {"type": "none", "value": None},
                                               "dissertation": is_diss, "exclusion_reasons": []},
               "extraction_form": E.sanitize_form({}), "extraction_settings": {"dual": is_diss}, "grade": {}, "rob_tools_used": [],
               "dedup_distinct": [], "created_at": now, "updated_at": now, "created_by_id": user["_id"],
               "audit_log": [{"action": "created", "detail": rtype, "by_id": user["_id"], "by_name": user.get("name", ""), "at": now}]}
        res = await db.sr_reviews.insert_one(doc)
        doc["_id"] = res.inserted_id
        return await get_review(str(res.inserted_id), user)

    @router.get("/reviews/{rid}")
    async def get_review(rid: str, user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        out = _pub(rv)
        out["my_roles"] = sorted(_roles(rv, user))
        out["checks"] = E.protocol_checks(rv)
        out["counts"] = await _counts(rv["_id"])
        out["criteria"] = E.all_criteria(rv.get("protocol") or {})
        out["audit_log"] = (rv.get("audit_log") or [])[-50:]
        return out

    @router.put("/reviews/{rid}")
    async def update_review(rid: str, body: dict, user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        _need(rv, user, "manage")
        upd: dict = {"$set": {}}
        if "title" in body:
            upd["$set"]["title"] = E._clean(body["title"], 200) or rv["title"]
        if "protocol" in body:
            p = _sanitize_protocol(body["protocol"], rv.get("protocol") or {})
            if _locked(rv):
                reason = E._clean(body.get("deviation_reason"), 500)
                if not reason:
                    raise HTTPException(status_code=400, detail="The protocol is locked: give a reason — the change is recorded as a deviation from the protocol.")
                upd.setdefault("$push", {})["deviations"] = {"at": E.now_iso(), "by": user.get("name", ""), "reason": reason,
                                                             "changes": _proto_diff(rv.get("protocol") or {}, p)}
            upd["$set"]["protocol"] = p
        _audit(upd, user, "protocol_updated" if "protocol" in body else "review_updated")
        await _save(rv, upd)
        return await get_review(rid, user)

    def _sanitize_protocol(p: dict, old: dict) -> dict:
        rtype = p.get("review_type") if p.get("review_type") in E.REVIEW_TYPES else old.get("review_type", "intervention")
        fw = p.get("framework") if p.get("framework") in E.FRAMEWORKS else E.FRAMEWORK_FOR_TYPE.get(rtype, "PICOS")
        els = {}
        for el in E.FRAMEWORKS[fw]:
            src = (p.get("elements") or {}).get(el) or {}
            els[el] = {"include": [E.sanitize_criterion({**c, "kind": "include", "element": el}) for c in (src.get("include") or [])[:30]],
                       "exclude": [E.sanitize_criterion({**c, "kind": "exclude", "element": el}) for c in (src.get("exclude") or [])[:30]],
                       "notes": E._clean(src.get("notes"), 1000)}
        lim = p.get("limits") or {}
        reg = p.get("registration") or {}
        planned = [s for s in (p.get("planned_sources") or []) if s in E.SOURCES]
        return {"review_type": rtype, "framework": fw, "question": E._clean(p.get("question"), 600), "elements": els,
                "outcomes": [E.sanitize_outcome(o) for o in (p.get("outcomes") or [])[:20]],
                "subgroups": [{"field": re.sub(r"[^a-z0-9_]", "_", str(s.get("field", "")).lower())[:40], "label": E._clean(s.get("label"), 80)}
                              for s in (p.get("subgroups") or [])[:10] if isinstance(s, dict) and s.get("field")],
                "registration": {"registry": E._clean(reg.get("registry"), 40), "id": E._clean(reg.get("id"), 60),
                                 "not_registered_reason": E._clean(reg.get("not_registered_reason"), 300)},
                "planned_sources": planned,
                "limits": {"languages": [E._clean(x, 30) for x in lim.get("languages") or [] if E._clean(x)][:10],
                           "year_from": _int_or_none(lim.get("year_from")), "year_to": _int_or_none(lim.get("year_to")),
                           "justification": E._clean(lim.get("justification"), 500)},
                "min_follow_up_months": _num(p.get("min_follow_up_months")), "unit_of_analysis": E._clean(p.get("unit_of_analysis"), 30),
                "coi_statement": E._clean(p.get("coi_statement"), 1000), "funding_statement": E._clean(p.get("funding_statement"), 1000)}

    def _proto_diff(old: dict, new: dict) -> list[str]:
        out = []
        oc = {c["id"]: c for c in E.all_criteria(old)}
        nc = {c["id"]: c for c in E.all_criteria(new)}
        for k in nc.keys() - oc.keys():
            out.append(f"Added {nc[k]['kind']} criterion: {nc[k]['text']}")
        for k in oc.keys() - nc.keys():
            out.append(f"Removed {oc[k]['kind']} criterion: {oc[k]['text']}")
        for k in nc.keys() & oc.keys():
            if nc[k]["text"] != oc[k]["text"]:
                out.append(f"Changed criterion: “{oc[k]['text']}” → “{nc[k]['text']}”")
        if [o.get("name") for o in old.get("outcomes", [])] != [o.get("name") for o in new.get("outcomes", [])]:
            out.append("Outcomes changed")
        if old.get("limits") != new.get("limits"):
            out.append("Limits changed")
        return out or ["Minor wording changes"]

    @router.delete("/reviews/{rid}")
    async def delete_review(rid: str, user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        _need(rv, user, "manage")
        if _locked(rv):
            raise HTTPException(status_code=400, detail="A review with a locked protocol cannot be deleted; archive it instead.")
        for col in (db.sr_records, db.sr_studies, db.sr_analyses):
            await col.delete_many({"review_id": rid})
        await db.sr_reviews.delete_one({"_id": rv["_id"]})
        return {"ok": True}

    @router.post("/reviews/{rid}/status")
    async def set_status(rid: str, body: dict, user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        _need(rv, user, "manage")
        st = body.get("status")
        if st not in ("protocol", "searching", "screening", "extraction", "analysis", "complete", "archived"):
            raise HTTPException(status_code=400, detail="Unknown status")
        upd = {"$set": {"status": st}}
        _audit(upd, user, "status", st)
        await _save(rv, upd)
        return {"ok": True, "status": st}

    # ---------------------------------------------------------------- members
    @router.get("/reviews/{rid}/users")
    async def candidate_users(rid: str, q: str = "", user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        _need(rv, user, "manage")
        flt: dict = {"role": {"$nin": ["nurse"]}}
        if rv.get("org_id"):
            orgs = [rv["org_id"]]
            async for ag in db.research_mc_agreements.find({"active": True, "org_ids": rv["org_id"]}):
                orgs += [o for o in ag.get("org_ids", []) if o not in orgs]
            flt["org_id"] = {"$in": orgs}
        if q:
            flt["name"] = {"$regex": re.escape(q[:40]), "$options": "i"}
        out = []
        async for u in db.users.find(flt, {"name": 1, "role": 1, "org_id": 1}).limit(30):
            out.append({"id": str(u["_id"]), "name": u.get("name", ""), "role": u.get("role", ""), "same_institution": u.get("org_id") == rv.get("org_id")})
        return out

    @router.post("/reviews/{rid}/members")
    async def add_member(rid: str, body: dict, user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        _need(rv, user, "manage")
        role = body.get("role")
        if role not in REVIEW_ROLES or role == "pi":
            raise HTTPException(status_code=400, detail="Unknown role")
        u = await db.users.find_one({"_id": _oid(body.get("user_id", ""))}, {"name": 1, "org_id": 1, "role": 1})
        if not u:
            raise HTTPException(status_code=404, detail="User not found")
        if u.get("role") == "nurse":
            raise HTTPException(status_code=400, detail="The nurse role cannot join research reviews")
        if not await _orgs_allowed(rv.get("org_id"), u.get("org_id")):
            raise HTTPException(status_code=403, detail="This user is at another institution. Cross-centre reviews need an active multi-centre agreement (v3).")
        u["_id"] = str(u["_id"])
        if any(m["user_id"] == u["_id"] and m["role"] == role for m in rv.get("members", [])):
            raise HTTPException(status_code=400, detail="Already a member with this role")
        upd = {"$push": {"members": _member_entry(u, role)}}
        if role == "guide":
            upd["$set"] = {"guide_user_id": u["_id"], "guide_name": u.get("name")}
        _audit(upd, user, "member_added", f"{u.get('name')} as {role}")
        await _save(rv, upd)
        return await get_review(rid, user)

    @router.delete("/reviews/{rid}/members/{uid}/{role}")
    async def remove_member(rid: str, uid: str, role: str, user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        _need(rv, user, "manage")
        if role == "pi" and uid == rv.get("pi_user_id"):
            raise HTTPException(status_code=400, detail="The PI cannot be removed")
        upd = {"$pull": {"members": {"user_id": uid, "role": role}}}
        _audit(upd, user, "member_removed", f"{uid} {role}")
        await _save(rv, upd)
        return await get_review(rid, user)

    # ---------------------------------------------------------------- protocol assistant
    @router.post("/reviews/{rid}/protocol/suggest")
    async def suggest(rid: str, body: dict, user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        _need(rv, user, "manage")
        question = E._clean(body.get("question") or (rv.get("protocol") or {}).get("question"), 600)
        if not question:
            raise HTTPException(status_code=400, detail="Write the review question first")
        rtype = (rv.get("protocol") or {}).get("review_type", "intervention")
        draft = E.suggest_protocol(question, rtype)
        source = "rules"
        if body.get("use_ai") and ai_fn:
            try:
                raw = await ai_fn(
                    "You help design systematic reviews in implant dentistry (PRISMA-P, Cochrane). Reply with JSON only.",
                    f"Question: {question}\nReview type: {rtype}\nReturn {{\"elements\":{{\"P\":{{\"include\":[\"...\"],\"exclude\":[\"...\"]}},\"I\":...,\"C\":...,\"O\":...,\"S\":...,\"T\":...}},"
                    "\"outcomes\":[{\"name\":\"\",\"type\":\"continuous|binary|proportion|rate\",\"unit\":\"\",\"timepoint\":\"\",\"reference_point\":\"\",\"baseline\":\"\"}]}. "
                    "Keep each criterion under 20 words; include implant-specific definitions (reference point, baseline, unit of analysis).")
                m = re.search(r"\{.*\}", raw or "", re.S)
                data = json.loads(m.group(0)) if m else {}
                for el, val in (data.get("elements") or {}).items():
                    if el in draft["elements"] and isinstance(val, dict):
                        for kind in ("include", "exclude"):
                            for txt in (val.get(kind) or [])[:8]:
                                if isinstance(txt, str) and txt.strip():
                                    draft["elements"][el][kind].append(E._crit(txt, kind, el, "ai"))
                if data.get("outcomes"):
                    draft["outcomes"] = [E.sanitize_outcome(o) for o in data["outcomes"][:6] if isinstance(o, dict)]
                    if draft["outcomes"]:
                        draft["outcomes"][0]["primary"] = True
                source = "ai"
            except HTTPException:
                raise
            except Exception:
                source = "rules (AI unavailable)"
        return {"draft": draft, "source": source, "checks": E.protocol_checks({**rv, "protocol": draft})}

    @router.get("/reviews/{rid}/checks")
    async def checks(rid: str, user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        return {"checks": E.protocol_checks(rv)}

    @router.post("/reviews/{rid}/protocol/approve")
    async def guide_approve(rid: str, body: dict, user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        _need(rv, user, "approve")
        upd = {"$set": {"guide_approval": {"approved": bool(body.get("approved", True)), "comment": E._clean(body.get("comment"), 600),
                                           "by": user.get("name", ""), "at": E.now_iso()}}}
        _audit(upd, user, "guide_review", "approved" if body.get("approved", True) else "changes requested")
        await _save(rv, upd)
        return await get_review(rid, user)

    @router.post("/reviews/{rid}/protocol/lock")
    async def lock_protocol(rid: str, user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        _need(rv, user, "manage")
        if _locked(rv):
            raise HTTPException(status_code=400, detail="Already locked")
        errs = [c for c in E.protocol_checks(rv) if c["severity"] == "error" and not c["id"].startswith("no_search")]
        if errs:
            raise HTTPException(status_code=400, detail="Fix these before locking: " + " | ".join(c["message"] for c in errs))
        reg = (rv.get("protocol") or {}).get("registration") or {}
        if not reg.get("id") and not reg.get("not_registered_reason"):
            raise HTTPException(status_code=400, detail="Enter the PROSPERO / OSF registration number, or the reason it is not registered.")
        if rv.get("is_dissertation") and not (rv.get("guide_approval") or {}).get("approved"):
            raise HTTPException(status_code=400, detail="A dissertation protocol needs the guide's approval before it is locked.")
        now = E.now_iso()
        upd = {"$set": {"protocol_locked_at": now, "status": "searching"},
               "$push": {"protocol_versions": {"version": "1.0", "locked_at": now, "snapshot": rv.get("protocol")}}}
        _audit(upd, user, "protocol_locked")
        await _save(rv, upd)
        return await get_review(rid, user)

    # ================================================================ search
    @router.put("/reviews/{rid}/search")
    async def save_search(rid: str, body: dict, user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        _need(rv, user, "search")
        blocks = E.sanitize_blocks(body.get("blocks"))
        filt = body.get("design_filter") if body.get("design_filter") in ("none", "cochrane_hsss", "pubmed_pt") else (rv.get("search") or {}).get("design_filter", "none")
        upd = {"$set": {"search.blocks": blocks, "search.design_filter": filt, "search.press": {}}}
        _audit(upd, user, "search_saved", f"{len(blocks)} blocks")
        await _save(rv, upd)
        return await search_strings(rid, user)

    @router.get("/reviews/{rid}/search/strings")
    async def search_strings(rid: str, user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        srch = rv.get("search") or {}
        blocks = srch.get("blocks") or []
        lim = (rv.get("protocol") or {}).get("limits") or {}
        planned = (rv.get("protocol") or {}).get("planned_sources") or list(E.SOURCES.keys())
        tr = {s: E.translate(blocks, s, srch.get("design_filter", "none"), lim) for s in E.SOURCES if s not in ("citation", "other")}
        access = await _org_access(user.get("org_id"))
        vc = await _vendor_conf()
        routes = {s: A.resolve_route(s, E.SOURCES[s], access, vc) for s in E.SOURCES}
        return {"blocks": blocks, "design_filter": srch.get("design_filter", "none"), "translations": tr,
                "press": {"auto": E.press_checks(blocks, tr), "signoff": srch.get("press") or {}}, "planned": planned,
                "routes": routes, "runs": rv.get("search_runs") or [], "sources": E.SOURCES}

    @router.post("/reviews/{rid}/search/press")
    async def press_signoff(rid: str, body: dict, user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        _need(rv, user, "search")
        key = body.get("key")
        if key not in ("translation", "boolean", "subject_headings", "text_words", "spelling", "limits"):
            raise HTTPException(status_code=400, detail="Unknown PRESS element")
        upd = {"$set": {f"search.press.{key}": {"ok": bool(body.get("ok")), "comment": E._clean(body.get("comment"), 400), "by": user.get("name", ""), "at": E.now_iso()}}}
        _audit(upd, user, "press_signoff", key)
        await _save(rv, upd)
        return {"ok": True}

    async def _usage(org_id, access_id, user, rid, source, route, query, n):
        await db.sr_access_usage.insert_one({"org_id": org_id, "access_id": access_id, "user_id": user["_id"], "user_name": user.get("name", ""),
                                             "review_id": rid, "source": source, "route": route, "query": query[:2000], "n_records": n, "at": E.now_iso()})

    async def _insert_records(rv: dict, recs: list[dict], source: str, run_id: str, route_info: dict, user: dict, route_group: str = "main") -> int:
        if not recs:
            return 0
        licensed = bool(E.SOURCES.get(source, {}).get("licensed"))
        ai_allowed = True
        if licensed:
            ai_allowed = await _licensed_ai_allowed(user.get("org_id"), source)
        docs = []
        for r in recs[:MAX_IMPORT_RECORDS]:
            d = E.finish_record(dict(r))
            if not d.get("title"):
                continue
            docs.append({**d, "review_id": str(rv["_id"]), "source": source, "run_id": run_id, "route": route_group,
                         "imported_at": E.now_iso(), "duplicate_of": None, "decisions": {"ta": [], "ft": []}, "adjudication": {},
                         "status": {"ta": "pending", "ft": None}, "final_reason": {}, "ai": {},
                         "licensed_org_id": user.get("org_id") if licensed else None,
                         "share_abstracts": bool(route_info.get("share_abstracts", True)) if licensed else True,
                         "ai_allowed": ai_allowed, "verify_selected": False})
        if docs:
            await db.sr_records.insert_many(docs)
        return len(docs)

    async def _licensed_ai_allowed(org_id, source) -> bool:
        product = A.SOURCE_PRODUCT.get(source)
        if not org_id or not product:
            return False
        vc = await _vendor_conf()
        async for d in db.sr_access.find({"org_id": org_id, "product": product}):
            if A.effective_status(d, vc) in ("active", "pending_vendor") and (d.get("permitted_uses") or {}).get("ai_screening"):
                return True
        return False

    @router.post("/reviews/{rid}/search/run")
    async def run_search(rid: str, body: dict, user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        _need(rv, user, "search")
        source = body.get("source")
        if source not in E.SOURCES:
            raise HTTPException(status_code=400, detail="Unknown source")
        srch = rv.get("search") or {}
        blocks = srch.get("blocks") or []
        if not blocks:
            raise HTTPException(status_code=400, detail="Build the search strategy first")
        access = await _org_access(user.get("org_id"))
        vc = await _vendor_conf()
        route = A.resolve_route(source, E.SOURCES[source], access, vc)
        if route["route"] == "guided":
            raise HTTPException(status_code=400, detail=f"{E.SOURCES[source]['label']} runs as a guided search: open it, export the results and import the file. {route.get('why', '')}".strip())
        query = body.get("query_override") or E.translate(blocks, source, srch.get("design_filter", "none"), (rv.get("protocol") or {}).get("limits"))["query"]
        keys: dict = {}
        access_doc = None
        if route.get("access_id"):
            access_doc = next((d for d in access if str(d["_id"]) == route["access_id"]), None)
            if access_doc and access_doc.get("secrets_enc"):
                limit = int(access_doc.get("daily_run_limit") or 50)
                start = datetime.now(timezone.utc).date().isoformat()
                used = await db.sr_access_usage.count_documents({"access_id": route["access_id"], "at": {"$gte": start}})
                if used >= limit:
                    raise HTTPException(status_code=429, detail=f"Daily limit of {limit} searches on this institution key reached (vendor quota protection).")
                keys = {k: A.decrypt_secret(user.get("org_id"), v, secret) for k, v in access_doc["secrets_enc"].items()}
        cap = max(50, min(int(body.get("cap") or C.DEFAULT_CAP), 10000))
        try:
            res = await C.run(source, query, keys, cap=cap, transport=transport)
        except C.ConnectorError as e:
            raise HTTPException(status_code=502, detail=f"{E.SOURCES[source]['label']}: {e}")
        run_id = E.new_id()
        n = await _insert_records(rv, res["records"], source, run_id, route, user)
        run = {"id": run_id, "source": source, "route": route["route"], "route_label": route["label"], "query": query, "run_at": E.now_iso(),
               "n_found": res["count"], "n_imported": n, "truncated": res.get("truncated", False), "note": res.get("note", ""),
               "by": user.get("name", ""), "status": "imported"}
        upd = {"$push": {"search_runs": run}, "$set": {"status": rv.get("status") if rv.get("status") not in ("protocol",) else "searching"}}
        _audit(upd, user, "search_run", f"{source}: {n} records")
        await _save(rv, upd)
        if route["route"] == "api_institution" or (access_doc and keys):
            await _usage(user.get("org_id"), route.get("access_id"), user, rid, source, route["route"], query, n)
        return run

    @router.post("/reviews/{rid}/search/guided")
    async def guided(rid: str, body: dict, user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        _need(rv, user, "search")
        source = body.get("source")
        if source not in E.SOURCES:
            raise HTTPException(status_code=400, detail="Unknown source")
        srch = rv.get("search") or {}
        tr = E.translate(srch.get("blocks") or [], source, srch.get("design_filter", "none"), (rv.get("protocol") or {}).get("limits"))
        access = await _org_access(user.get("org_id"))
        route = A.resolve_route(source, E.SOURCES[source], access, await _vendor_conf())
        url = E.GUIDED_URLS.get(source, "").replace("{q}", quote(tr["query"][:1800]))
        url = A.proxied(url, route.get("proxy_prefix")) if url and E.SOURCES[source].get("licensed") else url
        steps = ["Open the database (sign in through your institution if asked).", "Paste the search string into the advanced search box and run it.",
                 "Export all results as RIS, PubMed/MEDLINE, BibTeX or CSV.", "Come back and import the file here; note the number of hits shown by the database."]
        if source == "scholar":
            steps = ["Open Google Scholar and run the string (split it if it is too long).", "Decide how many results you will screen (e.g. the first 200, sorted by relevance) and note it.",
                     "Save them to My Library and export as BibTeX / RIS, or use Publish or Perish to export.", "Import the file here and enter the number of results you screened."]
        return {"source": source, "label": E.SOURCES[source]["label"], "query": tr["query"], "warnings": tr["warnings"], "url": url,
                "login_url": route.get("login_url"), "route": route, "steps": steps}

    @router.post("/reviews/{rid}/search/import")
    async def import_file(rid: str, source: str = Form(...), file: UploadFile = File(...), hits_reported: Optional[int] = Form(None),
                          note: str = Form(""), query: str = Form(""), user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        _need(rv, user, "search")
        if source not in E.SOURCES:
            raise HTTPException(status_code=400, detail="Unknown source")
        data = await file.read()
        if len(data) > MAX_UPLOAD:
            raise HTTPException(status_code=413, detail="File too large (25 MB max)")
        try:
            fmt, recs = E.detect_and_parse(file.filename or "", data)
        except (ValueError, ET_Error) as e:
            raise HTTPException(status_code=400, detail=str(e) or "Could not read the file")
        if not recs:
            raise HTTPException(status_code=400, detail="No records found in the file")
        access = await _org_access(user.get("org_id"))
        route = A.resolve_route(source, E.SOURCES[source], access, await _vendor_conf())
        run_id = E.new_id()
        group = "other" if source in ("citation", "other", "web") else "main"
        n = await _insert_records(rv, recs, source, run_id, route, user, group)
        srch = rv.get("search") or {}
        run = {"id": run_id, "source": source, "route": "guided_import", "route_label": "File import (" + fmt + ")", "file_name": (file.filename or "")[:120],
               "query": query or E.translate(srch.get("blocks") or [], source, srch.get("design_filter", "none"), (rv.get("protocol") or {}).get("limits"))["query"],
               "run_at": E.now_iso(), "n_found": hits_reported if hits_reported is not None else n, "n_imported": n, "note": E._clean(note, 300),
               "by": user.get("name", ""), "status": "imported", "format": fmt}
        upd = {"$push": {"search_runs": run}}
        _audit(upd, user, "import", f"{source}: {n} records ({fmt})")
        await _save(rv, upd)
        return run

    @router.post("/reviews/{rid}/search/citations")
    async def citations(rid: str, body: dict, user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        _need(rv, user, "search")
        inc = [r async for r in db.sr_records.find({"review_id": rid, "status.ft": "included", "doi": {"$ne": ""}}, {"doi": 1})]
        if not inc:
            raise HTTPException(status_code=400, detail="Citation chasing needs included studies with DOIs")
        try:
            res = await C.citation_chase([r["doi"] for r in inc], body.get("direction", "both"), cap=1500, transport=transport)
        except C.ConnectorError as e:
            raise HTTPException(status_code=502, detail=str(e))
        run_id = E.new_id()
        n = await _insert_records(rv, res["records"], "citation", run_id, {"share_abstracts": True}, user, "other")
        run = {"id": run_id, "source": "citation", "route": "api_open", "route_label": f"OpenAlex {body.get('direction', 'both')} citation chasing",
               "query": f"{len(inc)} included studies", "run_at": E.now_iso(), "n_found": res["count"], "n_imported": n, "by": user.get("name", ""), "status": "imported"}
        upd = {"$push": {"search_runs": run}}
        _audit(upd, user, "citation_chasing", f"{n} records")
        await _save(rv, upd)
        return run

    @router.delete("/reviews/{rid}/search/runs/{run_id}")
    async def delete_run(rid: str, run_id: str, user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        _need(rv, user, "search")
        decided = await db.sr_records.count_documents({"review_id": rid, "run_id": run_id, "$or": [{"decisions.ta.0": {"$exists": True}}, {"duplicate_of": {"$ne": None}}]})
        if decided:
            raise HTTPException(status_code=400, detail="Records from this run have already been screened or de-duplicated; it cannot be removed.")
        await db.sr_records.delete_many({"review_id": rid, "run_id": run_id})
        upd = {"$pull": {"search_runs": {"id": run_id}}}
        _audit(upd, user, "run_removed", run_id)
        await _save(rv, upd)
        return {"ok": True}

    # ================================================================ records + dedup
    @router.get("/reviews/{rid}/records")
    async def list_records(rid: str, stage: Optional[str] = None, status: Optional[str] = None, source: Optional[str] = None, q: str = "",
                           skip: int = 0, limit: int = 50, user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        roles = _roles(rv, user)
        flt: dict = {"review_id": rid}
        if stage in E.STAGES and status:
            flt[f"status.{stage}"] = status
        if source:
            flt["source"] = source
        if status == "duplicate":
            flt = {"review_id": rid, "duplicate_of": {"$ne": None}}
        elif not status:
            flt["duplicate_of"] = None
        if q:
            flt["title"] = {"$regex": re.escape(q[:80]), "$options": "i"}
        total = await db.sr_records.count_documents(flt)
        recs = [_record_view(r, user, rv, roles) async for r in db.sr_records.find(flt).sort("_id", 1).skip(max(0, skip)).limit(max(1, min(limit, 200)))]
        return {"total": total, "records": recs}

    @router.get("/reviews/{rid}/records/{rec_id}")
    async def get_record(rid: str, rec_id: str, user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        r = await db.sr_records.find_one({"_id": _oid(rec_id), "review_id": rid})
        if not r:
            raise HTTPException(status_code=404, detail="Record not found")
        return _record_view(r, user, rv, _roles(rv, user))

    @router.get("/reviews/{rid}/dedup")
    async def dedup_suggestions(rid: str, user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        recs = []
        async for r in db.sr_records.find({"review_id": rid, "duplicate_of": None}, {"title": 1, "doi": 1, "pmid": 1, "year": 1, "authors": 1, "journal": 1, "source": 1, "abstract": 1, "volume": 1, "pages": 1}):
            r["id"] = str(r.pop("_id"))
            recs.append(r)
        distinct = {tuple(sorted(p)) for p in rv.get("dedup_distinct") or []}
        clusters = [c for c in E.find_duplicates(recs) if tuple(sorted(c["ids"])) not in distinct]
        by = {r["id"]: r for r in recs}
        for c in clusters:
            c["records"] = [{"id": i, "title": by[i]["title"], "year": by[i].get("year"), "journal": by[i].get("journal"), "doi": by[i].get("doi"),
                             "pmid": by[i].get("pmid"), "source": by[i].get("source"), "first_author": (by[i].get("authors") or [""])[0]} for i in c["ids"]]
            c["exact"] = c["reason"] in ("Same DOI", "Same PMID", "Same DOI; Same PMID")
        return {"clusters": clusters, "unique_records": len(recs)}

    @router.post("/reviews/{rid}/dedup/resolve")
    async def dedup_resolve(rid: str, body: dict, user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        _need(rv, user, "search")
        items = body.get("clusters") or [body]
        merged = 0
        for it in items[:500]:
            ids = [i for i in it.get("ids") or [] if ObjectId.is_valid(i)]
            if len(ids) < 2:
                continue
            if it.get("action") == "distinct":
                await db.sr_reviews.update_one({"_id": rv["_id"]}, {"$push": {"dedup_distinct": sorted(ids)}})
                continue
            primary_id = it.get("primary_id") if it.get("primary_id") in ids else ids[0]
            docs = [d async for d in db.sr_records.find({"_id": {"$in": [ObjectId(i) for i in ids]}, "review_id": rid, "duplicate_of": None})]
            prim = next((d for d in docs if str(d["_id"]) == primary_id), None)
            if not prim or len(docs) < 2:
                continue
            others = [d for d in docs if d["_id"] != prim["_id"]]
            if any((o.get("decisions") or {}).get("ta") for o in others):
                raise HTTPException(status_code=400, detail="One of these records has already been screened; resolve it manually.")
            m = E.merge_records(prim, others)
            sources = sorted({prim.get("source")} | {o.get("source") for o in others})
            await db.sr_records.update_one({"_id": prim["_id"]}, {"$set": {k: m.get(k) for k in ("abstract", "doi", "pmid", "pmcid", "journal", "volume", "issue", "pages", "url", "keywords")} | {"also_in": sources}})
            await db.sr_records.update_many({"_id": {"$in": [o["_id"] for o in others]}}, {"$set": {"duplicate_of": str(prim["_id"]), "dup_by": user.get("name", ""), "dup_at": E.now_iso()}})
            merged += len(others)
        upd: dict = {}
        _audit(upd, user, "dedup", f"{merged} duplicates removed")
        await _save(rv, upd)
        return {"ok": True, "removed": merged}

    @router.post("/reviews/{rid}/records/{rec_id}/restore")
    async def restore_dup(rid: str, rec_id: str, user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        _need(rv, user, "search")
        await db.sr_records.update_one({"_id": _oid(rec_id), "review_id": rid}, {"$set": {"duplicate_of": None}})
        upd: dict = {}
        _audit(upd, user, "dedup_restored", rec_id)
        await _save(rv, upd)
        return {"ok": True}

    # ================================================================ screening
    @router.put("/reviews/{rid}/screening/config")
    async def screening_config(rid: str, body: dict, user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        _need(rv, user, "manage")
        old = rv.get("screening") or {}
        mode = body.get("mode") if body.get("mode") in E.SCREENING_MODES else old.get("mode", "single")
        if rv.get("is_dissertation") and mode != "dual":
            raise HTTPException(status_code=400, detail="Dissertation reviews must use dual screening by two human reviewers.")
        ai2 = bool(body.get("ai_second_screener", old.get("ai_second_screener")))
        if ai2 and "pi" not in _roles(rv, user):
            raise HTTPException(status_code=403, detail="Only the PI can allow the AI to act as second screener.")
        if ai2 and rv.get("is_dissertation"):
            raise HTTPException(status_code=400, detail="In dissertation reviews both screeners must be human; the AI can only give advisory suggestions.")
        rule = body.get("stopping_rule") or old.get("stopping_rule") or {"type": "none"}
        if rule.get("type") not in ("none", "consecutive_irrelevant", "percent_screened"):
            raise HTTPException(status_code=400, detail="Unknown stopping rule")
        reasons = [{"id": x.get("id") or E.new_id(), "text": E._clean(x.get("text"), 200)} for x in (body.get("exclusion_reasons") or old.get("exclusion_reasons") or []) if E._clean(x.get("text"))][:30]
        cfg = {"mode": mode, "verify_pct": max(5, min(100, int(body.get("verify_pct") or old.get("verify_pct") or 20))),
               "ai_second_screener": ai2, "blind": bool(body.get("blind", old.get("blind", True))), "prioritise": bool(body.get("prioritise", old.get("prioritise", True))),
               "stopping_rule": {"type": rule.get("type"), "value": rule.get("value")}, "dissertation": rv.get("is_dissertation", False),
               "exclusion_reasons": reasons}
        upd = {"$set": {"screening": cfg}}
        _audit(upd, user, "screening_config", json.dumps({k: cfg[k] for k in ("mode", "ai_second_screener", "blind")}))
        await _save(rv, upd)
        if mode == "single_verify":
            async for r in db.sr_records.find({"review_id": rid}, {"_id": 1}):
                sel = int(hashlib.sha1(str(r["_id"]).encode()).hexdigest(), 16) % 100 < cfg["verify_pct"]
                await db.sr_records.update_one({"_id": r["_id"]}, {"$set": {"verify_selected": sel}})
        await _recompute_all(rid, {**rv, "screening": cfg})
        return cfg

    async def _recompute(rec: dict, cfg: dict):
        st = dict(rec.get("status") or {})
        reasons = dict(rec.get("final_reason") or {})
        ta = E.resolve(rec, "ta", cfg)
        st["ta"] = ta["status"]
        reasons["ta"] = ta.get("reason_id")
        if ta["status"] == "included":
            ft = E.resolve(rec, "ft", cfg)
            st["ft"] = ft["status"]
            reasons["ft"] = ft.get("reason_id")
        else:
            st["ft"] = None
            reasons["ft"] = None
        await db.sr_records.update_one({"_id": rec["_id"]}, {"$set": {"status": st, "final_reason": reasons}})
        return st

    async def _recompute_all(rid: str, rv: dict):
        cfg = rv.get("screening") or {}
        async for r in db.sr_records.find({"review_id": rid, "duplicate_of": None}):
            await _recompute(r, cfg)

    def _valid_reason(rv, cid) -> bool:
        ids = {c["id"] for c in E.all_criteria(rv.get("protocol") or {})} | {x["id"] for x in (rv.get("screening") or {}).get("exclusion_reasons") or []}
        return cid in ids

    @router.get("/reviews/{rid}/screening/queue")
    async def queue(rid: str, stage: str = "ta", limit: int = 20, user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        roles = _need(rv, user, "screen")
        if stage not in E.STAGES:
            raise HTTPException(status_code=400, detail="stage must be ta or ft")
        cfg = rv.get("screening") or {}
        flt: dict = {"review_id": rid, "duplicate_of": None, f"decisions.{stage}.reviewer_id": {"$ne": user["_id"]}}
        if stage == "ta":
            flt["status.ta"] = {"$in": ["pending", "awaiting_second"]}
        else:
            flt["status.ta"] = "included"
            flt["status.ft"] = {"$in": ["pending", "awaiting_second", None]}
            flt["retrieval.status"] = {"$ne": "not_retrieved"}
        recs = [r async for r in db.sr_records.find(flt).limit(3000)]
        # single mode: once one human decided it's final, so only records without any human decision
        if cfg.get("mode") == "single":
            recs = [r for r in recs if not [d for d in (r.get("decisions") or {}).get(stage, []) if d.get("reviewer_type", "human") == "human"]]
        else:
            recs = [r for r in recs if len([d for d in (r.get("decisions") or {}).get(stage, []) if d.get("reviewer_type", "human") == "human"]) < 2]
        total_left = len(recs)
        if cfg.get("prioritise", True) and recs:
            learned = await _learned_terms(rid, stage)
            for r in recs:
                r["_score"] = E.relevance_score(r, rv.get("protocol") or {}, learned)
            recs.sort(key=lambda r: -r["_score"])
        out = []
        for r in recs[:max(1, min(limit, 100))]:
            v = _record_view(r, user, rv, roles)
            v["priority_score"] = r.get("_score")
            out.append(v)
        return {"stage": stage, "remaining": total_left, "records": out, "criteria": E.all_criteria(rv.get("protocol") or {}),
                "exclusion_reasons": cfg.get("exclusion_reasons") or [], "config": cfg}

    async def _learned_terms(rid, stage) -> dict:
        decided = []
        async for r in db.sr_records.find({"review_id": rid, f"status.{stage}": {"$in": ["included", "excluded"]}}, {"title": 1, "abstract": 1, "status": 1}).limit(2000):
            decided.append((r, "include" if r["status"][stage] == "included" else "exclude"))
        return E.learn_terms(decided)

    @router.post("/reviews/{rid}/records/{rec_id}/decision")
    async def decide(rid: str, rec_id: str, body: dict, user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        _need(rv, user, "screen")
        stage, decision = body.get("stage"), body.get("decision")
        if stage not in E.STAGES or decision not in E.DECISIONS:
            raise HTTPException(status_code=400, detail="Give stage (ta/ft) and decision (include/exclude/maybe)")
        if stage == "ft" and decision == "maybe":
            raise HTTPException(status_code=400, detail="At full text the decision must be include or exclude")
        cid = body.get("criterion_id")
        if stage == "ft" and decision == "exclude" and not cid:
            raise HTTPException(status_code=400, detail="Full-text exclusions need a reason (PRISMA 2020 item 16b)")
        if cid and not _valid_reason(rv, cid):
            raise HTTPException(status_code=400, detail="Unknown exclusion reason")
        rec = await db.sr_records.find_one({"_id": _oid(rec_id), "review_id": rid})
        if not rec:
            raise HTTPException(status_code=404, detail="Record not found")
        if rec.get("duplicate_of"):
            raise HTTPException(status_code=400, detail="This record is a duplicate")
        if stage == "ft" and (rec.get("status") or {}).get("ta") != "included":
            raise HTTPException(status_code=400, detail="Only records included at title/abstract go to full text")
        decs = [d for d in (rec.get("decisions") or {}).get(stage, []) if d.get("reviewer_id") != user["_id"]]
        if (rec.get("status") or {}).get(stage) in ("included", "excluded") and not body.get("change_reason") and any(d.get("reviewer_id") == user["_id"] for d in (rec.get("decisions") or {}).get(stage, [])):
            raise HTTPException(status_code=400, detail="This record is already resolved; give a reason to change your decision.")
        decs.append({"reviewer_id": user["_id"], "reviewer_name": user.get("name", ""), "reviewer_type": "human", "decision": decision,
                     "criterion_id": cid, "note": E._clean(body.get("note"), 400), "at": E.now_iso()})
        await db.sr_records.update_one({"_id": rec["_id"]}, {"$set": {f"decisions.{stage}": decs}})
        rec["decisions"] = {**(rec.get("decisions") or {}), stage: decs}
        st = await _recompute(rec, rv.get("screening") or {})
        return {"ok": True, "status": st}

    @router.post("/reviews/{rid}/records/{rec_id}/adjudicate")
    async def adjudicate(rid: str, rec_id: str, body: dict, user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        _need(rv, user, "adjudicate")
        stage, decision = body.get("stage"), body.get("decision")
        if stage not in E.STAGES or decision not in ("include", "exclude"):
            raise HTTPException(status_code=400, detail="Give stage and decision (include/exclude)")
        cid = body.get("criterion_id")
        if decision == "exclude" and stage == "ft" and not cid:
            raise HTTPException(status_code=400, detail="Full-text exclusions need a reason")
        if cid and not _valid_reason(rv, cid):
            raise HTTPException(status_code=400, detail="Unknown exclusion reason")
        rec = await db.sr_records.find_one({"_id": _oid(rec_id), "review_id": rid})
        if not rec:
            raise HTTPException(status_code=404, detail="Record not found")
        adj = {"decision": decision, "criterion_id": cid, "by_id": user["_id"], "by_name": user.get("name", ""), "note": E._clean(body.get("note"), 400), "at": E.now_iso()}
        await db.sr_records.update_one({"_id": rec["_id"]}, {"$set": {f"adjudication.{stage}": adj}})
        rec.setdefault("adjudication", {})[stage] = adj
        st = await _recompute(rec, rv.get("screening") or {})
        upd: dict = {}
        _audit(upd, user, "adjudicated", f"{rec_id} {stage} {decision}")
        await _save(rv, upd)
        return {"ok": True, "status": st}

    @router.get("/reviews/{rid}/screening/conflicts")
    async def conflicts(rid: str, user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        _need(rv, user, "adjudicate")
        out = []
        async for r in db.sr_records.find({"review_id": rid, "$or": [{"status.ta": "conflict"}, {"status.ft": "conflict"}]}).limit(500):
            v = _pub(r)
            v["conflict_stage"] = "ft" if (r.get("status") or {}).get("ft") == "conflict" else "ta"
            out.append(v)
        return {"records": out, "criteria": E.all_criteria(rv.get("protocol") or {}), "exclusion_reasons": (rv.get("screening") or {}).get("exclusion_reasons") or []}

    @router.get("/reviews/{rid}/screening/stats")
    async def screening_stats(rid: str, user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        out: dict = {}
        cfg = rv.get("screening") or {}
        for stage in E.STAGES:
            base = {"review_id": rid, "duplicate_of": None}
            if stage == "ft":
                base["status.ta"] = "included"
            total = await db.sr_records.count_documents(base)
            counts = {}
            for s in ("pending", "awaiting_second", "conflict", "included", "excluded"):
                counts[s] = await db.sr_records.count_documents({**base, f"status.{stage}": s})
            pairs_hh, pairs_ha, timeline = [], [], []
            by_reviewer: dict = {}
            async for r in db.sr_records.find({**base, f"decisions.{stage}.0": {"$exists": True}}, {f"decisions.{stage}": 1}):
                ds = r["decisions"][stage]
                hum = [d for d in ds if d.get("reviewer_type", "human") == "human"]
                ai = [d for d in ds if d.get("reviewer_type") == "ai"]
                for d in hum:
                    by_reviewer[d.get("reviewer_name") or d["reviewer_id"]] = by_reviewer.get(d.get("reviewer_name") or d["reviewer_id"], 0) + 1
                if len(hum) >= 2:
                    pairs_hh.append((hum[0]["decision"], hum[1]["decision"]))
                if hum and ai:
                    pairs_ha.append((hum[0]["decision"], ai[-1]["decision"]))
                if hum:
                    timeline.append((hum[0]["at"], "include" if hum[0]["decision"] in ("include", "maybe") else "exclude"))
            timeline.sort()
            out[stage] = {"total": total, **counts, "kappa_reviewers": E.cohen_kappa(pairs_hh), "kappa_human_ai": E.cohen_kappa(pairs_ha),
                          "by_reviewer": by_reviewer, "stopping": E.stopping_status(cfg.get("stopping_rule") or {}, [d for _, d in timeline], total)}
        return out

    # ---------------------------------------------------------------- AI screening
    @router.post("/reviews/{rid}/screening/ai-run")
    async def ai_run(rid: str, body: dict, user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        _need(rv, user, "screen")
        stage = body.get("stage", "ta")
        if stage not in E.STAGES:
            raise HTTPException(status_code=400, detail="stage must be ta or ft")
        cfg = rv.get("screening") or {}
        crit = E.all_criteria(rv.get("protocol") or {})
        if not crit:
            raise HTTPException(status_code=400, detail="Define the eligibility criteria first")
        limit = max(1, min(int(body.get("limit") or 25), 100))
        flt: dict = {"review_id": rid, "duplicate_of": None, f"ai.{stage}": {"$exists": False}}
        flt["status.ta"] = "included" if stage == "ft" else {"$in": ["pending", "awaiting_second"]}
        done = skipped = 0
        engine = "ai" if ai_fn else "rules"
        async for r in db.sr_records.find(flt).limit(limit):
            if not r.get("ai_allowed", True):
                await db.sr_records.update_one({"_id": r["_id"]}, {"$set": {f"ai.{stage}": {"skipped": True, "reason": "Licensed-database abstract: the institution's licence does not allow AI screening (policy §8.4)."}}})
                skipped += 1
                continue
            assessment = None
            if ai_fn:
                try:
                    raw = await ai_fn(E.AI_SYSTEM, E.ai_prompt(r, crit, stage))
                    assessment = E.parse_ai(raw, r, crit)
                except HTTPException:
                    raise
                except Exception:
                    assessment = None
            if assessment is None:
                assessment = E.rule_based_assessment(r, crit)
            assessment["at"] = E.now_iso()
            setter = {f"ai.{stage}": assessment}
            # The AI counts as second screener only with the PI's permission, outside dissertations, and only real AI (never the keyword pre-check)
            if cfg.get("ai_second_screener") and not rv.get("is_dissertation") and assessment["source"] == "ai" and cfg.get("mode") in ("dual", "single_verify"):
                decs = [d for d in (r.get("decisions") or {}).get(stage, []) if d.get("reviewer_type") != "ai"]
                dec = assessment["decision"]
                if stage == "ft" and dec == "maybe":
                    dec = None
                if dec:
                    decs.append({"reviewer_id": "implanr-ai", "reviewer_name": "Implanr AI", "reviewer_type": "ai", "decision": dec,
                                 "criterion_id": assessment.get("reason_id"), "at": E.now_iso()})
                    setter[f"decisions.{stage}"] = decs
            await db.sr_records.update_one({"_id": r["_id"]}, {"$set": setter})
            r2 = await db.sr_records.find_one({"_id": r["_id"]})
            await _recompute(r2, cfg)
            done += 1
        upd: dict = {}
        _audit(upd, user, "ai_screening", f"{stage}: {done} assessed ({engine}), {skipped} skipped")
        await _save(rv, upd)
        return {"assessed": done, "skipped_licensed": skipped, "engine": engine}

    # ================================================================ full text
    @router.post("/reviews/{rid}/records/{rec_id}/fulltext")
    async def upload_fulltext(rid: str, rec_id: str, file: UploadFile = File(...), user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        roles = _roles(rv, user)
        if not roles & (CAN["screen"] | CAN["extract"] | CAN["search"]):
            raise HTTPException(status_code=403, detail="Not allowed")
        data = await file.read()
        if len(data) > MAX_UPLOAD:
            raise HTTPException(status_code=413, detail="PDF too large (25 MB max)")
        if not data.startswith(b"%PDF"):
            raise HTTPException(status_code=400, detail="Upload a PDF file")
        rec = await db.sr_records.find_one({"_id": _oid(rec_id), "review_id": rid})
        if not rec:
            raise HTTPException(status_code=404, detail="Record not found")
        folder = up_dir / rid
        folder.mkdir(parents=True, exist_ok=True)
        path = folder / f"{rec_id}.pdf"
        path.write_bytes(data)
        info = {"status": "retrieved", "file": path.name, "size": len(data), "sha256": hashlib.sha256(data).hexdigest(), "by": user.get("name", ""), "at": E.now_iso()}
        await db.sr_records.update_one({"_id": rec["_id"]}, {"$set": {"retrieval": info}})
        return info

    @router.get("/reviews/{rid}/records/{rec_id}/fulltext")
    async def get_fulltext(rid: str, rec_id: str, token: Optional[str] = None):
        user = await user_from_token(token) if (token and user_from_token) else None
        if not user:
            raise HTTPException(status_code=401, detail="Sign in to open the PDF")
        await _review(rid, user)
        path = up_dir / rid / f"{rec_id}.pdf"
        if not path.exists():
            raise HTTPException(status_code=404, detail="No PDF uploaded")
        return FileResponse(path, media_type="application/pdf", headers={"Cache-Control": "private, no-store"})

    @router.put("/reviews/{rid}/records/{rec_id}/retrieval")
    async def set_retrieval(rid: str, rec_id: str, body: dict, user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        _need(rv, user, "screen")
        st = body.get("status")
        if st not in ("retrieved", "not_retrieved", "requested"):
            raise HTTPException(status_code=400, detail="status: retrieved, requested or not_retrieved")
        upd = {"retrieval.status": st, "retrieval.reason": E._clean(body.get("reason"), 300), "retrieval.at": E.now_iso()}
        if st == "not_retrieved" and not upd["retrieval.reason"]:
            raise HTTPException(status_code=400, detail="Give the reason the report could not be retrieved")
        await db.sr_records.update_one({"_id": _oid(rec_id), "review_id": rid}, {"$set": upd})
        return {"ok": True}

    @router.post("/reviews/{rid}/records/{rec_id}/contact")
    async def author_contact(rid: str, rec_id: str, body: dict, user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        _need(rv, user, "extract")
        entry = {"at": E.now_iso(), "by": user.get("name", ""), "author": E._clean(body.get("author"), 120), "about": E._clean(body.get("about"), 400),
                 "reply": E._clean(body.get("reply"), 600), "status": body.get("status") if body.get("status") in ("sent", "replied", "no_reply") else "sent"}
        await db.sr_records.update_one({"_id": _oid(rec_id), "review_id": rid}, {"$push": {"author_contacts": entry}})
        return entry

    @router.get("/reviews/{rid}/records/{rec_id}/oa")
    async def oa_lookup(rid: str, rec_id: str, user: dict = Depends(get_current_user)):
        await _review(rid, user)
        rec = await db.sr_records.find_one({"_id": _oid(rec_id), "review_id": rid})
        if not rec:
            raise HTTPException(status_code=404, detail="Record not found")
        oa = await C.unpaywall(rec.get("doi"), transport=transport) if rec.get("doi") else None
        access = await _org_access(user.get("org_id"))
        vc = await _vendor_conf()
        resolver = next((d for d in access if d.get("route") == "link_resolver" and A.effective_status(d, vc) == "active"), None)
        links = []
        if rec.get("oa_pdf_url"):
            links.append({"label": "Open-access PDF (OpenAlex)", "url": rec["oa_pdf_url"]})
        if oa and oa.get("pdf_url"):
            links.append({"label": f"Open-access PDF (Unpaywall, {oa.get('version') or 'version unknown'})", "url": oa["pdf_url"]})
        if rec.get("pmcid"):
            links.append({"label": "PubMed Central", "url": f"https://www.ncbi.nlm.nih.gov/pmc/articles/{rec['pmcid']}/"})
        inst = A.openurl_link((resolver or {}).get("meta", {}).get("resolver"), rec)
        if inst:
            links.append({"label": "Through your institution", "url": inst})
        if rec.get("doi"):
            links.append({"label": "Publisher (DOI)", "url": f"https://doi.org/{rec['doi']}"})
        return {"links": links, "unpaywall": oa}

    # ================================================================ studies + extraction
    @router.post("/reviews/{rid}/studies/sync")
    async def sync_studies(rid: str, user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        _need(rv, user, "extract")
        created = 0
        async for r in db.sr_records.find({"review_id": rid, "status.ft": "included", "study_id": None}):
            fa = (r.get("authors") or ["Anon"])[0]
            fa = fa.split(",")[0].split(" ")[-1] if "," not in fa else fa.split(",")[0]
            label = f"{fa} {r.get('year') or ''}".strip()
            res = await db.sr_studies.insert_one({"review_id": rid, "label": label, "report_ids": [str(r["_id"])], "source": "literature",
                                                   "extraction": {"by_extractor": {}, "consensus": None}, "rob": {}, "created_at": E.now_iso()})
            await db.sr_records.update_one({"_id": r["_id"]}, {"$set": {"study_id": str(res.inserted_id)}})
            created += 1
        await db.sr_records.update_many({"review_id": rid, "status.ft": {"$ne": "included"}, "study_id": {"$ne": None}}, {"$set": {"study_id": None}})
        return {"created": created, "studies": await _studies(rid)}

    async def _studies(rid) -> list[dict]:
        out = []
        async for s in db.sr_studies.find({"review_id": rid}).sort("label", 1):
            out.append(_pub(s))
        return out

    @router.get("/reviews/{rid}/studies")
    async def list_studies(rid: str, user: dict = Depends(get_current_user)):
        await _review(rid, user)
        return await _studies(rid)

    @router.post("/reviews/{rid}/studies/{sid}/merge")
    async def merge_studies(rid: str, sid: str, body: dict, user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        _need(rv, user, "extract")
        a = await db.sr_studies.find_one({"_id": _oid(sid), "review_id": rid})
        b = await db.sr_studies.find_one({"_id": _oid(body.get("other_study_id", "")), "review_id": rid})
        if not a or not b or a["_id"] == b["_id"]:
            raise HTTPException(status_code=404, detail="Study not found")
        await db.sr_studies.update_one({"_id": a["_id"]}, {"$set": {"report_ids": a["report_ids"] + b["report_ids"]}})
        await db.sr_records.update_many({"_id": {"$in": [ObjectId(x) for x in b["report_ids"]]}}, {"$set": {"study_id": str(a["_id"])}})
        await db.sr_studies.delete_one({"_id": b["_id"]})
        upd: dict = {}
        _audit(upd, user, "studies_merged", f"{b['label']} → {a['label']} (multiple reports of one study)")
        await _save(rv, upd)
        return _pub(await db.sr_studies.find_one({"_id": a["_id"]}))

    @router.put("/reviews/{rid}/studies/{sid}")
    async def rename_study(rid: str, sid: str, body: dict, user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        _need(rv, user, "extract")
        lbl = E._clean(body.get("label"), 80)
        if not lbl:
            raise HTTPException(status_code=400, detail="Label required")
        await db.sr_studies.update_one({"_id": _oid(sid), "review_id": rid}, {"$set": {"label": lbl}})
        return {"ok": True}

    @router.put("/reviews/{rid}/extraction/form")
    async def save_form(rid: str, body: dict, user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        _need(rv, user, "manage")
        form = E.sanitize_form(body)
        upd = {"$set": {"extraction_form": form, "extraction_settings.dual": bool(body.get("dual", (rv.get("extraction_settings") or {}).get("dual")))}}
        if rv.get("is_dissertation"):
            upd["$set"]["extraction_settings.dual"] = True
        _audit(upd, user, "extraction_form", f"{len(form['fields'])} fields")
        await _save(rv, upd)
        return form

    def _sanitize_extraction(rv: dict, body: dict) -> dict:
        form_keys = {f["key"]: f for f in (rv.get("extraction_form") or {}).get("fields", [])}
        vals = {}
        for k, v in (body.get("values") or {}).items():
            if k in form_keys:
                vals[k] = _num(v) if form_keys[k]["type"] == "number" else (bool(v) if form_keys[k]["type"] == "boolean" else E._clean(v, 300))
        outcomes = {o["id"] for o in (rv.get("protocol") or {}).get("outcomes", [])}
        data = []
        for od in (body.get("outcome_data") or [])[:60]:
            if od.get("outcome_id") not in outcomes:
                continue
            entry = {"outcome_id": od["outcome_id"], "timepoint_months": _num(od.get("timepoint_months")), "timepoint_label": E._clean(od.get("timepoint_label"), 60),
                     "comparison": E._clean(od.get("comparison"), 120), "subgroup": E._clean(od.get("subgroup"), 80),
                     "pin": {"page": E._clean((od.get("pin") or {}).get("page"), 20), "location": E._clean((od.get("pin") or {}).get("location"), 120),
                             "quote": E._clean((od.get("pin") or {}).get("quote"), 300)}}
            for arm in ("intervention", "comparator", "single"):
                if isinstance(od.get(arm), dict):
                    entry[arm] = {k: (_num(v) if k not in ("label",) else E._clean(v, 80)) for k, v in od[arm].items()
                                  if k in ("label", "mean", "sd", "n", "se", "ci_lower", "ci_upper", "median", "q1", "q3", "min", "max", "events", "exposure", "estimate", "lower", "upper", "r", "sd_diff")}
            data.append(entry)
        return {"values": vals, "outcome_data": data, "at": E.now_iso()}

    @router.get("/reviews/{rid}/studies/{sid}/extraction")
    async def get_extraction(rid: str, sid: str, user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        s = await db.sr_studies.find_one({"_id": _oid(sid), "review_id": rid})
        if not s:
            raise HTTPException(status_code=404, detail="Study not found")
        ex = s.get("extraction") or {}
        by = ex.get("by_extractor") or {}
        mine = by.get(user["_id"])
        dual = (rv.get("extraction_settings") or {}).get("dual")
        others = {k: v for k, v in by.items() if k != user["_id"]}
        show_others = not dual or "pi" in _roles(rv, user) or mine is not None
        disc = []
        if len(by) >= 2:
            a, b = list(by.values())[:2]
            disc = E.discrepancies({**a.get("values", {}), "outcome_data": {str(i): x for i, x in enumerate(a.get("outcome_data", []))}},
                                   {**b.get("values", {}), "outcome_data": {str(i): x for i, x in enumerate(b.get("outcome_data", []))}})
        reports = [_pub(r) async for r in db.sr_records.find({"_id": {"$in": [ObjectId(x) for x in s.get("report_ids") or [] if ObjectId.is_valid(x)]}},
                                                             {"title": 1, "authors": 1, "year": 1, "journal": 1, "doi": 1, "retrieval": 1})]
        return {"study": _pub(s) | {"extraction": None}, "form": rv.get("extraction_form"), "outcomes": (rv.get("protocol") or {}).get("outcomes", []),
                "mine": mine, "others": others if show_others else {k: {"hidden": True} for k in others}, "consensus": ex.get("consensus"),
                "discrepancies": disc, "dual": dual, "reports": reports}

    @router.put("/reviews/{rid}/studies/{sid}/extraction")
    async def save_extraction(rid: str, sid: str, body: dict, user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        _need(rv, user, "extract")
        s = await db.sr_studies.find_one({"_id": _oid(sid), "review_id": rid})
        if not s:
            raise HTTPException(status_code=404, detail="Study not found")
        clean = _sanitize_extraction(rv, body)
        clean["by_name"] = user.get("name", "")
        upd = {f"extraction.by_extractor.{user['_id']}": clean}
        if not (rv.get("extraction_settings") or {}).get("dual"):
            upd["extraction.consensus"] = {**clean, "method": "single extractor"}
        await db.sr_studies.update_one({"_id": s["_id"]}, {"$set": upd})
        return await get_extraction(rid, sid, user)

    @router.post("/reviews/{rid}/studies/{sid}/extraction/consensus")
    async def consensus(rid: str, sid: str, body: dict, user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        roles = _need(rv, user, "extract")
        s = await db.sr_studies.find_one({"_id": _oid(sid), "review_id": rid})
        if not s:
            raise HTTPException(status_code=404, detail="Study not found")
        by = (s.get("extraction") or {}).get("by_extractor") or {}
        if (rv.get("extraction_settings") or {}).get("dual") and len(by) < 2 and "pi" not in roles:
            raise HTTPException(status_code=400, detail="Dual extraction: two extractors must finish before consensus.")
        clean = _sanitize_extraction(rv, body)
        clean.update({"method": "consensus", "by_name": user.get("name", "")})
        await db.sr_studies.update_one({"_id": s["_id"]}, {"$set": {"extraction.consensus": clean}})
        upd: dict = {}
        _audit(upd, user, "extraction_consensus", s["label"])
        await _save(rv, upd)
        return await get_extraction(rid, sid, user)

    @router.post("/reviews/{rid}/convert")
    async def convert(rid: str, body: dict, user: dict = Depends(get_current_user)):
        await _review(rid, user)
        kind = body.get("kind")
        try:
            if kind == "sd_from_se":
                return {"sd": S.sd_from_se(body["se"], body["n"])}
            if kind == "sd_from_ci":
                return {"sd": S.sd_from_ci(body["lower"], body["upper"], body["n"])}
            if kind == "mean_sd_from_median":
                return S.mean_sd_from_median(body["n"], body["median"], body.get("q1"), body.get("q3"), body.get("min"), body.get("max"))
            if kind == "combine_groups":
                return S.combine_groups(body["groups"])
            if kind == "design_effect":
                return {"design_effect": S.design_effect(body["cluster_size"], body["icc"])}
            if kind == "se_from_ci":
                return {"se": S.se_from_ci(body["lower"], body["upper"], bool(body.get("ratio")))}
        except (S.ConversionError, KeyError, TypeError) as e:
            raise HTTPException(status_code=400, detail=str(e) or "Missing input")
        raise HTTPException(status_code=400, detail="Unknown conversion")

    # ---------------------------------------------------------------- Implanr studies as a data source
    @router.get("/reviews/{rid}/implanr-sources")
    async def implanr_sources(rid: str, user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        _need(rv, user, "extract")
        out = []
        async for st in db.research_studies.find({"status": {"$in": ["data_locked", "archived"]}}, {"code": 1, "title": 1, "pi_user_id": 1, "variables": 1, "timepoints": 1, "members": 1, "status": 1}):
            pi = await db.users.find_one({"_id": _oid(st["pi_user_id"])}, {"org_id": 1}) if st.get("pi_user_id") and ObjectId.is_valid(st["pi_user_id"]) else None
            if not await _orgs_allowed(rv.get("org_id"), (pi or {}).get("org_id")):
                continue
            member = st.get("pi_user_id") == user["_id"] or any(m.get("user_id") == user["_id"] for m in st.get("members") or [])
            out.append({"id": str(st["_id"]), "code": st.get("code"), "title": st.get("title"), "status": st.get("status"), "you_are_member": member,
                        "same_institution": (pi or {}).get("org_id") == rv.get("org_id"),
                        "variables": [{"key": v["key"], "label": v["label"], "data_type": v["data_type"], "options": v.get("options") or []} for v in st.get("variables") or []],
                        "timepoints": [{"key": t["key"], "label": t["label"], "variables": t.get("variables") or []} for t in st.get("timepoints") or []]})
        return out

    @router.post("/reviews/{rid}/studies/from-implanr")
    async def from_implanr(rid: str, body: dict, user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        _need(rv, user, "extract")
        if not dashboard_fn:
            raise HTTPException(status_code=503, detail="Implanr study data is not available on this server")
        st = await db.research_studies.find_one({"_id": _oid(body.get("study_id", ""))})
        if not st or st.get("status") not in ("data_locked", "archived"):
            raise HTTPException(status_code=400, detail="Only a locked Implanr study can be pooled (its dataset can no longer change).")
        pi = await db.users.find_one({"_id": _oid(st["pi_user_id"])}, {"org_id": 1}) if ObjectId.is_valid(st.get("pi_user_id", "")) else None
        if not await _orgs_allowed(rv.get("org_id"), (pi or {}).get("org_id")):
            raise HTTPException(status_code=403, detail="That study belongs to another institution without a multi-centre agreement.")
        outcome_id = body.get("outcome_id")
        if outcome_id not in {o["id"] for o in (rv.get("protocol") or {}).get("outcomes", [])}:
            raise HTTPException(status_code=400, detail="Choose one of the review's outcomes")
        var, tp, grp = body.get("variable_key"), body.get("timepoint_key"), body.get("group_variable")
        try:
            dash = await dashboard_fn(str(st["_id"]), grp, user)
        except HTTPException as e:
            if e.status_code == 403:
                raise HTTPException(status_code=403, detail="You are not on that study's team; ask its PI to add you (statistician role) to pool its data.")
            raise
        row = next((r for r in dash.get("results") or [] if r["key"] == var), None)
        cell = next((c for c in (row or {}).get("timepoints", []) if c["timepoint_key"] == tp), None)
        if not cell:
            raise HTTPException(status_code=400, detail="That variable has no data at that timepoint")
        entry: dict = {"outcome_id": outcome_id, "timepoint_months": _num(body.get("timepoint_months")), "timepoint_label": E._clean(body.get("timepoint_label") or cell["label"], 60),
                       "comparison": E._clean(body.get("comparison"), 120), "pin": {"page": "", "location": f"Implanr study {st.get('code')} · {var} @ {tp}", "quote": ""}}
        if grp:
            bg = cell.get("by_group") or {}
            ic, cc = str(body.get("intervention_code")), str(body.get("comparator_code"))
            if ic not in bg or cc not in bg:
                raise HTTPException(status_code=400, detail=f"Groups found: {', '.join(bg.keys()) or 'none'}")
            entry["intervention"] = {"label": ic, **{k: bg[ic].get(k) for k in ("mean", "sd", "n")}}
            entry["comparator"] = {"label": cc, **{k: bg[cc].get(k) for k in ("mean", "sd", "n")}}
        else:
            entry["single"] = {k: (cell.get("stats") or {}).get(k) for k in ("mean", "sd", "n")}
        values = {"design": "Prospective cohort", "unit_of_analysis": "Implant", "n_implants": dash.get("flow", {}).get("enrolled"),
                  "n_patients": dash.get("flow", {}).get("patients"), "setting": "Implanr institutional data"}
        doc = {"review_id": rid, "label": f"Implanr {st.get('code')}", "report_ids": [], "source": "implanr", "unpublished": True,
               "implanr_source": {"study_id": str(st["_id"]), "code": st.get("code"), "variable": var, "timepoint": tp, "group_variable": grp,
                                  "pooled_by": user.get("name", ""), "at": E.now_iso(), "clustered_warning": dash.get("clustered_warning")},
               "extraction": {"by_extractor": {}, "consensus": {"values": values, "outcome_data": [entry], "method": "Implanr locked dataset", "at": E.now_iso()}}, "rob": {}}
        res = await db.sr_studies.insert_one(doc)
        upd: dict = {}
        _audit(upd, user, "implanr_data_pooled", st.get("code", ""))
        await _save(rv, upd)
        return _pub(await db.sr_studies.find_one({"_id": res.inserted_id}))

    # ================================================================ risk of bias
    @router.put("/reviews/{rid}/studies/{sid}/rob")
    async def save_rob(rid: str, sid: str, body: dict, user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        _need(rv, user, "extract")
        tool = body.get("tool")
        if tool not in E.ROB_TOOLS:
            raise HTTPException(status_code=400, detail="Unknown tool")
        s = await db.sr_studies.find_one({"_id": _oid(sid), "review_id": rid})
        if not s:
            raise HTTPException(status_code=404, detail="Study not found")
        answers = body.get("answers") or {}
        judgements = {k: v for k, v in (body.get("judgements") or {}).items() if isinstance(v, str)}
        sug = E.rob_suggest(tool, answers, judgements)
        overall = body.get("overall") or sug.get("overall_suggested")
        entry = {"tool": tool, "answers": answers, "judgements": judgements, "suggested": sug, "overall": overall,
                 "override_reason": E._clean(body.get("override_reason"), 400), "by_name": user.get("name", ""), "at": E.now_iso()}
        if body.get("overall") and sug.get("overall_suggested") and body["overall"] != sug["overall_suggested"] and not entry["override_reason"]:
            raise HTTPException(status_code=400, detail=f"Suggested overall judgement is “{sug['overall_suggested']}”. Give a reason to override it.")
        upd = {f"rob.by_assessor.{user['_id']}": entry, "rob.tool": tool}
        assessors = {**((s.get("rob") or {}).get("by_assessor") or {}), user["_id"]: entry}
        if len(assessors) == 1 and not (rv.get("extraction_settings") or {}).get("dual"):
            upd["rob.overall"] = overall
            upd["rob.consensus"] = entry
        await db.sr_studies.update_one({"_id": s["_id"]}, {"$set": upd})
        await db.sr_reviews.update_one({"_id": rv["_id"]}, {"$addToSet": {"rob_tools_used": tool}})
        return {"suggested": sug, "saved": entry}

    @router.post("/reviews/{rid}/studies/{sid}/rob/consensus")
    async def rob_consensus(rid: str, sid: str, body: dict, user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        _need(rv, user, "extract")
        s = await db.sr_studies.find_one({"_id": _oid(sid), "review_id": rid})
        if not s:
            raise HTTPException(status_code=404, detail="Study not found")
        tool = body.get("tool") or (s.get("rob") or {}).get("tool")
        if tool not in E.ROB_TOOLS:
            raise HTTPException(status_code=400, detail="Unknown tool")
        sug = E.rob_suggest(tool, body.get("answers") or {}, body.get("judgements") or {})
        overall = body.get("overall") or sug.get("overall_suggested")
        if not overall:
            raise HTTPException(status_code=400, detail="Complete every domain before the consensus judgement")
        entry = {"tool": tool, "answers": body.get("answers") or {}, "judgements": body.get("judgements") or {}, "overall": overall,
                 "suggested": sug, "by_name": user.get("name", ""), "at": E.now_iso(), "notes": E._clean(body.get("notes"), 600)}
        await db.sr_studies.update_one({"_id": s["_id"]}, {"$set": {"rob.consensus": entry, "rob.overall": overall, "rob.tool": tool}})
        return entry

    # ================================================================ analyses
    def _sanitize_config(rv: dict, c: dict) -> dict:
        outcomes = {o["id"]: o for o in (rv.get("protocol") or {}).get("outcomes", [])}
        if c.get("outcome_id") not in outcomes:
            raise HTTPException(status_code=400, detail="Choose an outcome")
        if c.get("measure") not in S.MEASURES:
            raise HTTPException(status_code=400, detail="Choose an effect measure")
        model = c.get("model") if c.get("model") in ("random", "common") else "random"
        meth = (c.get("tau2_method") or "REML").upper()
        if meth not in S.TAU2_METHODS:
            raise HTTPException(status_code=400, detail="Unknown τ² estimator")
        return {"outcome_id": c["outcome_id"], "measure": c["measure"], "model": model, "tau2_method": meth,
                "ci_method": c.get("ci_method") if c.get("ci_method") in S.CI_METHODS else "wald",
                "pi_method": c.get("pi_method") if c.get("pi_method") in ("t", "normal") else "t", "level": 0.95,
                "hksj_truncate": bool(c.get("hksj_truncate")), "cc": _num(c.get("cc")) if _num(c.get("cc")) is not None else 0.5,
                "bin_min_months": _num(c.get("bin_min_months")), "bin_max_months": _num(c.get("bin_max_months")),
                "icc": _num(c.get("icc")), "subgroup_field": c.get("subgroup_field") or None, "moderators": [m for m in c.get("moderators") or [] if isinstance(m, str)][:3],
                "sensitivity_exclude_high_rob": bool(c.get("sensitivity_exclude_high_rob")), "exclude_study_ids": [x for x in c.get("exclude_study_ids") or [] if isinstance(x, str)],
                "include_implanr": c.get("include_implanr", True) is not False, "comparison": E._clean(c.get("comparison"), 120)}

    async def _run_analysis(rv: dict, cfg: dict, title: str) -> dict:
        rid = str(rv["_id"])
        studies = [s async for s in db.sr_studies.find({"review_id": rid})]
        outcome = next(o for o in rv["protocol"]["outcomes"] if o["id"] == cfg["outcome_id"])
        rows, excluded = [], []
        form_fields = {f["key"] for f in rv.get("extraction_form", {}).get("fields", [])}
        for s in studies:
            if str(s["_id"]) in cfg["exclude_study_ids"]:
                excluded.append({"label": s["label"], "reason": "Excluded by the analyst"})
                continue
            if s.get("source") == "implanr" and not cfg["include_implanr"]:
                excluded.append({"label": s["label"], "reason": "Implanr institutional data excluded (sensitivity)"})
                continue
            cons = (s.get("extraction") or {}).get("consensus")
            if not cons:
                excluded.append({"label": s["label"], "reason": "No consensus extraction yet"})
                continue
            ents = [d for d in cons.get("outcome_data", []) if d["outcome_id"] == cfg["outcome_id"]]
            if cfg["comparison"]:
                ents = [d for d in ents if (d.get("comparison") or "") == cfg["comparison"]]
            if cfg["bin_min_months"] is not None or cfg["bin_max_months"] is not None:
                lo = cfg["bin_min_months"] if cfg["bin_min_months"] is not None else -1e9
                hi = cfg["bin_max_months"] if cfg["bin_max_months"] is not None else 1e9
                ents = [d for d in ents if d.get("timepoint_months") is not None and lo <= d["timepoint_months"] <= hi]
            if not ents:
                excluded.append({"label": s["label"], "reason": "No data for this outcome in the time bin"})
                continue
            if len(ents) > 1:
                ents.sort(key=lambda d: d.get("timepoint_months") or 0)
                note_multi = f"{len(ents)} time points in the bin; the latest is used"
                ents = ents[-1:]
            else:
                note_multi = ""
            d = ents[0]
            vals = cons.get("values") or {}
            rob_rank = E.rob_level_rank((s.get("rob") or {}).get("tool"), (s.get("rob") or {}).get("overall"))
            if cfg["sensitivity_exclude_high_rob"] and rob_rank == 2:
                excluded.append({"label": s["label"], "reason": "High risk of bias (sensitivity analysis)"})
                continue
            de = 1.0
            de_note = ""
            if cfg["icc"] is not None and str(vals.get("unit_of_analysis", "")).lower() in ("implant", "site"):
                ni, np_ = vals.get("n_implants"), vals.get("n_patients")
                if ni and np_ and np_ > 0:
                    m = max(1.0, float(ni) / float(np_))
                    de = S.design_effect(m, cfg["icc"])
                    de_note = f"design effect {de:.2f} (m={m:.2f}, ICC={cfg['icc']})"
            a = d.get("intervention") or d.get("single") or {}
            b = d.get("comparator")
            measure = cfg["measure"]
            # a study that reports only the between-group effect and its CI (no arm data) enters as a generic effect
            if a.get("estimate") is not None and a.get("mean") is None and a.get("events") is None:
                if measure in ("MD", "MD_PAIRED"):
                    measure = "GEN"
                elif measure in ("RR", "OR", "IRLN"):
                    measure = "GEN_RATIO"
            mapped = E.arm_to_effect_input(measure, a, b)
            if measure != cfg["measure"]:
                mapped["notes"].append("effect estimate reported directly (no arm data)")
            try:
                es = S.effect_size(measure, mapped["data"], cc=cfg["cc"], de=de)
            except (S.EffectError, S.ConversionError) as e:
                excluded.append({"label": s["label"], "reason": str(e)})
                continue
            sub = vals.get(cfg["subgroup_field"]) if cfg["subgroup_field"] else None
            if cfg["subgroup_field"] == "_source":
                sub = "Implanr data" if s.get("source") == "implanr" else "Published"
            mods = {m: vals.get(m) for m in cfg["moderators"]}
            rows.append({"study_id": str(s["_id"]), "label": s["label"] + (" *" if s.get("unpublished") else ""), "yi": es["yi"], "vi": es["vi"], "ni": es.get("ni"),
                         "timepoint": d.get("timepoint_label") or (f"{d.get('timepoint_months')} mo" if d.get("timepoint_months") is not None else ""),
                         "notes": "; ".join(x for x in [es.get("note")] + mapped["notes"] + [de_note, note_multi] if x), "rob": (s.get("rob") or {}).get("overall"),
                         "rob_rank": rob_rank, "subgroup": sub, "moderators": mods, "unpublished": bool(s.get("unpublished")),
                         "unit": str(vals.get("unit_of_analysis") or "").lower(),
                         "year": _year_of(s, vals)})
        result = None
        err = None
        extras: dict = {}
        if rows:
            y = [r["yi"] for r in rows]
            v = [r["vi"] for r in rows]
            kw = dict(model=cfg["model"], tau2_method=cfg["tau2_method"], ci_method=cfg["ci_method"], pi_method=cfg["pi_method"], hksj_truncate=cfg["hksj_truncate"])
            try:
                result = S.pool(y, v, **kw)
                for r, w in zip(rows, result["weights"]):
                    r["weight"] = w
                extras["egger"] = S.egger_test(y, v)
                if len(rows) >= 3:
                    extras["leave_one_out"] = S.leave_one_out(y, v, [r["label"] for r in rows], **kw)
                    extras["cumulative"] = S.cumulative(y, v, [r["label"] for r in rows], [r["year"] for r in rows], **kw)
                if cfg["subgroup_field"]:
                    extras["subgroup"] = S.subgroup_analysis(y, v, [str(r["subgroup"]) if r["subgroup"] not in (None, "") else "Not reported" for r in rows], **kw)
                    for g in extras["subgroup"]["subgroups"].values():
                        g.pop("indices", None)
                if cfg["moderators"]:
                    mods = {}
                    usable = [i for i, r in enumerate(rows) if all(r["moderators"].get(m) not in (None, "") for m in cfg["moderators"])]
                    for m in cfg["moderators"]:
                        mods[m] = [rows[i]["moderators"][m] for i in usable]
                    try:
                        extras["metareg"] = S.meta_regression([y[i] for i in usable], [v[i] for i in usable], mods, cfg["tau2_method"] if cfg["model"] == "random" else "DL", cfg["ci_method"])
                        extras["metareg"]["studies_used"] = len(usable)
                    except (S.MAError, ValueError) as e:
                        extras["metareg"] = {"error": str(e)}
                if any(r["unpublished"] for r in rows) and len([r for r in rows if not r["unpublished"]]) >= 1:
                    pub = [i for i, r in enumerate(rows) if not r["unpublished"]]
                    extras["without_implanr"] = S.pool([y[i] for i in pub], [v[i] for i in pub], **kw)
                if any(r["rob_rank"] == 2 for r in rows) and len([r for r in rows if r["rob_rank"] < 2]) >= 1:
                    lo_rob = [i for i, r in enumerate(rows) if r["rob_rank"] < 2]
                    extras["without_high_rob"] = S.pool([y[i] for i in lo_rob], [v[i] for i in lo_rob], **kw)
            except S.MAError as e:
                err = str(e)
        ratio = bool(S.MEASURES[cfg["measure"]]["ratio"])
        hm = S.harmonic_mean([r["ni"] for r in rows if r.get("ni")]) if cfg["measure"] == "PFT" else None
        warnings = []
        if result and result["k"] < 3 and cfg["model"] == "random":
            warnings.append("Fewer than 3 studies: τ² is very imprecise; consider a narrative synthesis (SWiM) or the common-effect model as sensitivity.")
        if result and result["k"] < 10:
            warnings.append("Fewer than 10 studies: funnel-plot asymmetry tests are not informative.")
        if cfg["ci_method"] == "wald" and result and result["k"] >= 2 and result.get("tau2", 0) > 0:
            warnings.append("Cochrane recommends the HKSJ confidence interval when τ² > 0 and there are more than 2 studies — compare both.")
        tps = {r["timepoint"] for r in rows if r["timepoint"]}
        if len(tps) > 1 and cfg["bin_min_months"] is None and cfg["bin_max_months"] is None:
            warnings.append(f"Studies report different time points ({', '.join(sorted(tps))}); set a time bin before interpreting the pooled result.")
        if any(r["unit"] in ("implant", "site") for r in rows) and cfg["icc"] is None:
            warnings.append("Some studies analysed implants as independent units; set an ICC to adjust for clustering within patients (sensitivity).")
        if cfg["measure"] == "PFT":
            warnings.append("Freeman–Tukey back-transformation can mislead (Schwarzer 2019); compare with the logit (PLO) analysis or a GLMM in R.")
        return _finite({"title": title, "config": cfg, "studies": rows, "excluded": excluded, "result": result, "error": err, "ratio": ratio,
                        "kind": S.MEASURES[cfg["measure"]]["kind"], "outcome": outcome, "harmonic_n": hm, "warnings": warnings, "run_at": E.now_iso(), **extras})

    def _year_of(s, vals):
        lbl = s.get("label", "")
        m = re.search(r"(19|20)\d\d", lbl)
        return int(m.group(0)) if m else None

    def _display(an: dict, y: float) -> float:
        return S.back_transform(an["config"]["measure"], y, an.get("harmonic_n"))

    @router.post("/reviews/{rid}/analyses")
    async def create_analysis(rid: str, body: dict, user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        _need(rv, user, "analyse")
        cfg = _sanitize_config(rv, body.get("config") or {})
        an = await _run_analysis(rv, cfg, E._clean(body.get("title"), 120) or "Analysis")
        an["review_id"] = rid
        an["created_by"] = user.get("name", "")
        res = await db.sr_analyses.insert_one(an)
        upd = {"$set": {"status": "analysis"} if rv.get("status") in ("extraction", "screening") else {}}
        _audit(upd, user, "analysis_created", an["title"])
        await _save(rv, upd)
        return await get_analysis(rid, str(res.inserted_id), user)

    @router.put("/reviews/{rid}/analyses/{aid}")
    async def update_analysis(rid: str, aid: str, body: dict, user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        _need(rv, user, "analyse")
        old = await db.sr_analyses.find_one({"_id": _oid(aid), "review_id": rid})
        if not old:
            raise HTTPException(status_code=404, detail="Analysis not found")
        cfg = _sanitize_config(rv, body.get("config") or old["config"])
        an = await _run_analysis(rv, cfg, E._clean(body.get("title"), 120) or old["title"])
        history = (old.get("history") or [])[-19:] + [{"config": old["config"], "estimate": (old.get("result") or {}).get("estimate"), "run_at": old.get("run_at")}]
        await db.sr_analyses.update_one({"_id": old["_id"]}, {"$set": {**an, "history": history}})
        return await get_analysis(rid, aid, user)

    @router.get("/reviews/{rid}/analyses")
    async def list_analyses(rid: str, user: dict = Depends(get_current_user)):
        await _review(rid, user)
        out = []
        async for a in db.sr_analyses.find({"review_id": rid}).sort("_id", 1):
            r = a.get("result") or {}
            out.append({"id": str(a["_id"]), "title": a["title"], "measure": a["config"]["measure"], "k": r.get("k", 0),
                        "estimate": _display(a, r["estimate"]) if r else None, "ci": [_display(a, x) for x in r["ci"]] if r else None,
                        "I2": r.get("I2"), "outcome": (a.get("outcome") or {}).get("name"), "run_at": a.get("run_at")})
        return out

    @router.get("/reviews/{rid}/analyses/{aid}")
    async def get_analysis(rid: str, aid: str, user: dict = Depends(get_current_user)):
        await _review(rid, user)
        a = await db.sr_analyses.find_one({"_id": _oid(aid), "review_id": rid})
        if not a:
            raise HTTPException(status_code=404, detail="Analysis not found")
        out = _pub(a)
        r = a.get("result")
        if r:
            disp = {"estimate": _display(a, r["estimate"]), "ci": [_display(a, x) for x in r["ci"]], "pi": [_display(a, x) for x in r["pi"]] if r.get("pi") else None}
            out["display"] = disp
            for s in out["studies"]:
                lo, hi = s["yi"] - 1.959963984540054 * math.sqrt(s["vi"]), s["yi"] + 1.959963984540054 * math.sqrt(s["vi"])
                s["display"] = {"est": _display(a, s["yi"]), "lo": _display(a, lo), "hi": _display(a, hi)}
            out["forest_svg"] = _forest(a).svg()
            if len(a["studies"]) >= 3:
                out["funnel_svg"] = _funnel(a).svg()
        out["r_script"] = E.r_script({**a, "review_title": ""})
        return out

    @router.delete("/reviews/{rid}/analyses/{aid}")
    async def delete_analysis(rid: str, aid: str, user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        _need(rv, user, "analyse")
        await db.sr_analyses.delete_one({"_id": _oid(aid), "review_id": rid})
        return {"ok": True}

    def _forest(a: dict):
        r = a["result"]
        rows = []
        for s in a["studies"]:
            lo, hi = s["yi"] - 1.959963984540054 * math.sqrt(s["vi"]), s["yi"] + 1.959963984540054 * math.sqrt(s["vi"])
            rows.append({"label": s["label"], "est": _display(a, s["yi"]), "lo": _display(a, lo), "hi": _display(a, hi), "weight": s.get("weight")})
        model = "Common effect" if a["config"]["model"] == "common" else f"Random effects ({a['config']['tau2_method']}, {r.get('ci_method')})"
        pooled = [{"label": model, "est": _display(a, r["estimate"]), "lo": _display(a, r["ci"][0]), "hi": _display(a, r["ci"][1]),
                   "pi": [_display(a, x) for x in r["pi"]] if r.get("pi") else None,
                   "note": f"τ² = {r.get('tau2', 0):.3f}; I² = {r.get('I2', 0):.0f}%; Q = {r['Q']:.2f} (df {r['Q_df']}, p = {r['Q_p']:.3f})" if r["k"] > 1 else ""}]
        o = a.get("outcome") or {}
        unit = f", {o.get('unit')}" if o.get("unit") and not a["ratio"] else ""
        label = S.MEASURES[a["config"]["measure"]]["label"].split(" (")[0] + unit
        return RND.forest_plot(rows, pooled, label, ratio=a["ratio"], title=a.get("title", ""),
                               null_value=(1.0 if a["ratio"] else (None if a["kind"] in ("proportion", "mean", "rate") else 0.0)),
                               favours=("Favours intervention", "Favours comparator") if (o.get("direction") != "higher_better") else ("Favours comparator", "Favours intervention"))

    def _funnel(a: dict):
        y = [s["yi"] for s in a["studies"]]
        se = [math.sqrt(s["vi"]) for s in a["studies"]]
        return RND.funnel_plot(y, se, a["result"]["estimate"], S.MEASURES[a["config"]["measure"]]["label"], ratio=a["ratio"])

    @router.get("/reviews/{rid}/analyses/{aid}/forest.{fmt}")
    async def forest_file(rid: str, aid: str, fmt: str, token: Optional[str] = None):
        user = await user_from_token(token) if (token and user_from_token) else None
        if not user:
            raise HTTPException(status_code=401, detail="Sign in")
        await _review(rid, user)
        a = await db.sr_analyses.find_one({"_id": _oid(aid), "review_id": rid})
        if not a or not a.get("result"):
            raise HTTPException(status_code=404, detail="No result")
        c = _forest(a)
        if fmt == "svg":
            return Response(c.svg(), media_type="image/svg+xml")
        if fmt == "png":
            return Response(c.png(), media_type="image/png")
        raise HTTPException(status_code=400, detail="svg or png")

    # ================================================================ GRADE
    @router.get("/reviews/{rid}/grade")
    async def grade(rid: str, user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        studies = {str(s["_id"]): s async for s in db.sr_studies.find({"review_id": rid})}
        out = []
        for o in (rv.get("protocol") or {}).get("outcomes", []):
            ans = [a async for a in db.sr_analyses.find({"review_id": rid, "config.outcome_id": o["id"], "result": {"$ne": None}})]
            saved = (rv.get("grade") or {}).get(o["id"]) or {}
            chosen = next((a for a in ans if str(a["_id"]) == saved.get("analysis_id")), ans[0] if ans else None)
            if not chosen:
                out.append({"outcome": o, "analysis": None, "saved": saved})
                continue
            rob_by = {s["label"]: s.get("rob_rank", 1) for s in chosen["studies"]}
            designs = [str(((studies.get(s["study_id"]) or {}).get("extraction") or {}).get("consensus", {}).get("values", {}).get("design", "")).lower() for s in chosen["studies"]]
            all_rct = bool(designs) and all("rct" in d or "random" in d for d in designs)
            sug = E.grade_suggest(chosen, rob_by, all_rct, o)
            decisions = saved.get("decisions") or {k: {"down": v["down"], "why": v["why"]} for k, v in sug["suggested"].items()}
            start = saved.get("start") or sug["start"]
            certainty = E.grade_certainty(start, decisions)
            r = chosen["result"]
            disp_est = _display(chosen, r["estimate"])
            disp_ci = [_display(chosen, x) for x in r["ci"]]
            out.append({"outcome": o, "analysis": {"id": str(chosen["_id"]), "title": chosen["title"], "k": r["k"], "estimate": disp_est, "ci": disp_ci,
                                                   "participants": sum(float(s.get("ni") or 0) for s in chosen["studies"]), "measure": chosen["config"]["measure"]},
                        "suggested": sug, "decisions": decisions, "start": start, "certainty": certainty, "saved": bool(saved),
                        "analyses": [{"id": str(a["_id"]), "title": a["title"]} for a in ans]})
        return out

    @router.put("/reviews/{rid}/grade/{outcome_id}")
    async def save_grade(rid: str, outcome_id: str, body: dict, user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        _need(rv, user, "analyse")
        if outcome_id not in {o["id"] for o in (rv.get("protocol") or {}).get("outcomes", [])}:
            raise HTTPException(status_code=404, detail="Outcome not found")
        dec = {}
        for k in ("risk_of_bias", "inconsistency", "indirectness", "imprecision", "publication_bias", "large_effect", "dose_response", "plausible_confounding"):
            d = (body.get("decisions") or {}).get(k) or {}
            n = int(d.get("down", 0) or 0) if k not in ("large_effect", "dose_response", "plausible_confounding") else 0
            u = int(d.get("up", 0) or 0) if k in ("large_effect", "dose_response", "plausible_confounding") else 0
            if n and not E._clean(d.get("why")):
                raise HTTPException(status_code=400, detail=f"Give a reason for downgrading on {k.replace('_', ' ')} (footnote in the SoF table).")
            dec[k] = {"down": max(0, min(2, n)), "up": max(0, min(2, u)), "why": E._clean(d.get("why"), 400)}
        start = body.get("start") if body.get("start") in E.GRADE_LEVELS else "High"
        upd = {"$set": {f"grade.{outcome_id}": {"analysis_id": body.get("analysis_id"), "decisions": dec, "start": start,
                                                "certainty": E.grade_certainty(start, dec), "by": user.get("name", ""), "at": E.now_iso()}}}
        _audit(upd, user, "grade", outcome_id)
        await _save(rv, upd)
        return {"certainty": E.grade_certainty(start, dec)}

    # ================================================================ outputs
    async def _all_records(rid):
        return [dict(r, id=str(r["_id"])) async for r in db.sr_records.find({"review_id": rid})]

    @router.get("/reviews/{rid}/prisma")
    async def prisma(rid: str, user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        recs = await _all_records(rid)
        counts = E.prisma_counts(rv, recs)
        return {"counts": counts, "svg": RND.prisma_flow(counts).svg(), "checklist": E.prisma_checklist(rv)}

    @router.get("/reviews/{rid}/amstar")
    async def amstar(rid: str, user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        recs = await _all_records(rid)
        studies = [s async for s in db.sr_studies.find({"review_id": rid})]
        analyses = [a async for a in db.sr_analyses.find({"review_id": rid})]
        return E.amstar2(rv, recs, studies, analyses)

    @router.get("/reviews/{rid}/methods")
    async def methods(rid: str, user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        analyses = [a async for a in db.sr_analyses.find({"review_id": rid})]
        return {"paragraphs": E.methods_text(rv, analyses), "deviations": rv.get("deviations") or []}

    @router.get("/reviews/{rid}/export")
    async def export(rid: str, what: str = "included", fmt: str = "csv", token: Optional[str] = None):
        user = await user_from_token(token) if (token and user_from_token) else None
        if not user:
            raise HTTPException(status_code=401, detail="Sign in")
        return await _export(rid, what, fmt, user)

    async def _export(rid: str, what: str, fmt: str, user: dict):
        rv = await _review(rid, user)
        roles = _roles(rv, user)
        if what in ("all", "included", "excluded"):
            flt: dict = {"review_id": rid, "duplicate_of": None}
            if what == "included":
                flt["status.ft"] = "included"
            elif what == "excluded":
                flt["status.ft"] = "excluded"
            recs = [_record_view(r, user, rv, roles) async for r in db.sr_records.find(flt)]
            for r in recs:
                if r.get("licensed_org_id") and not r.get("share_abstracts"):
                    r["abstract"] = ""  # policy §8.5: exports omit licensed abstracts by default
            crit = {c["id"]: c["text"] for c in E.all_criteria(rv.get("protocol") or {})} | {x["id"]: x["text"] for x in (rv.get("screening") or {}).get("exclusion_reasons") or []}
            if fmt == "ris":
                return Response(E.to_ris(recs), media_type="application/x-research-info-systems",
                                headers={"Content-Disposition": f'attachment; filename="{rv["code"]}_{what}.ris"'})
            buf = io.StringIO()
            w = csv.writer(buf)
            w.writerow(["title", "authors", "year", "journal", "doi", "pmid", "source", "ta_status", "ft_status", "ft_exclusion_reason", "abstract"])
            for r in recs:
                w.writerow([r.get("title"), "; ".join(r.get("authors") or []), r.get("year"), r.get("journal"), r.get("doi"), r.get("pmid"), r.get("source"),
                            (r.get("status") or {}).get("ta"), (r.get("status") or {}).get("ft"), crit.get((r.get("final_reason") or {}).get("ft"), ""), r.get("abstract", "")])
            return Response(buf.getvalue(), media_type="text/csv", headers={"Content-Disposition": f'attachment; filename="{rv["code"]}_{what}.csv"'})
        if what == "extraction":
            buf = io.StringIO()
            w = csv.writer(buf)
            fields = [f["key"] for f in (rv.get("extraction_form") or {}).get("fields", [])]
            arm_keys = ["mean", "sd", "n", "events", "exposure", "estimate", "lower", "upper"]
            w.writerow(["study", "source"] + fields + ["outcome", "timepoint_months", "comparison"] + [f"int_{k}" for k in arm_keys] + [f"comp_{k}" for k in arm_keys] + ["pin"])
            outs = {o["id"]: o["name"] for o in (rv.get("protocol") or {}).get("outcomes", [])}
            async for s in db.sr_studies.find({"review_id": rid}):
                cons = (s.get("extraction") or {}).get("consensus") or {}
                base = [s["label"], s.get("source")] + [cons.get("values", {}).get(f, "") for f in fields]
                for d in cons.get("outcome_data") or [{}]:
                    ia = d.get("intervention") or d.get("single") or {}
                    ca = d.get("comparator") or {}
                    pin = d.get("pin") or {}
                    w.writerow(base + [outs.get(d.get("outcome_id"), ""), d.get("timepoint_months", ""), d.get("comparison", "")] + [ia.get(k, "") for k in arm_keys] + [ca.get(k, "") for k in arm_keys]
                               + [f"p.{pin.get('page', '')} {pin.get('location', '')}".strip()])
            return Response(buf.getvalue(), media_type="text/csv", headers={"Content-Disposition": f'attachment; filename="{rv["code"]}_extraction.csv"'})
        raise HTTPException(status_code=400, detail="what: all, included, excluded or extraction")

    @router.get("/reviews/{rid}/export-auth")
    async def export_auth(rid: str, what: str = "included", fmt: str = "csv", user: dict = Depends(get_current_user)):
        return await _export(rid, what, fmt, user)

    @router.get("/reviews/{rid}/report.docx")
    async def report(rid: str, token: Optional[str] = None):
        user = await user_from_token(token) if (token and user_from_token) else None
        if not user:
            raise HTTPException(status_code=401, detail="Sign in")
        return await _report(rid, user)

    @router.get("/reviews/{rid}/report-auth.docx")
    async def report_auth(rid: str, user: dict = Depends(get_current_user)):
        return await _report(rid, user)

    async def _report(rid: str, user: dict):
        from docx import Document
        from docx.shared import Inches, Pt
        rv = await _review(rid, user)
        recs = await _all_records(rid)
        studies = [s async for s in db.sr_studies.find({"review_id": rid}).sort("label", 1)]
        analyses = [a async for a in db.sr_analyses.find({"review_id": rid}).sort("_id", 1)]
        counts = E.prisma_counts(rv, recs)
        doc = Document()
        st = doc.styles["Normal"]
        st.font.name = "Calibri"
        st.font.size = Pt(11)
        doc.add_heading(rv["title"], 0)
        doc.add_paragraph(f"Systematic review {rv['code']} · Implanr Research Module · generated {E.now_iso()[:10]}")
        doc.add_heading("Methods", 1)
        for p in E.methods_text(rv, analyses):
            doc.add_paragraph(p)
        if rv.get("deviations"):
            doc.add_heading("Deviations from the protocol", 2)
            for d in rv["deviations"]:
                doc.add_paragraph(f"{d['at'][:10]} — {d['reason']} ({'; '.join(d.get('changes') or [])})", style="List Bullet")
        doc.add_heading("Study selection (PRISMA 2020)", 1)
        doc.add_picture(io.BytesIO(RND.prisma_flow(counts).png(1.6)), width=Inches(6.2))
        doc.add_heading("Characteristics of included studies", 1)
        fields = (rv.get("extraction_form") or {}).get("fields", [])[:7]
        t = doc.add_table(rows=1, cols=1 + len(fields))
        t.style = "Light Grid Accent 1"
        t.rows[0].cells[0].text = "Study"
        for i, f in enumerate(fields):
            t.rows[0].cells[i + 1].text = f["label"]
        for s in studies:
            cells = t.add_row().cells
            cells[0].text = s["label"] + (" (Implanr data)" if s.get("source") == "implanr" else "")
            vals = ((s.get("extraction") or {}).get("consensus") or {}).get("values") or {}
            for i, f in enumerate(fields):
                cells[i + 1].text = str(vals.get(f["key"], "") if vals.get(f["key"]) is not None else "")
        doc.add_heading("Risk of bias", 1)
        t = doc.add_table(rows=1, cols=3)
        t.style = "Light Grid Accent 1"
        for i, h in enumerate(("Study", "Tool", "Overall")):
            t.rows[0].cells[i].text = h
        for s in studies:
            c = t.add_row().cells
            c[0].text, c[1].text, c[2].text = s["label"], E.ROB_TOOLS.get((s.get("rob") or {}).get("tool"), {}).get("label", "—"), str((s.get("rob") or {}).get("overall") or "Not assessed")
        for a in analyses:
            if not a.get("result"):
                continue
            r = a["result"]
            doc.add_heading(a["title"], 1)
            doc.add_picture(io.BytesIO(_forest(a).png(1.6)), width=Inches(6.4))
            est, ci = _display(a, r["estimate"]), [_display(a, x) for x in r["ci"]]
            pi = [_display(a, x) for x in r["pi"]] if r.get("pi") else None
            doc.add_paragraph(f"{S.MEASURES[a['config']['measure']]['label']}: {est:.2f} (95% CI {ci[0]:.2f} to {ci[1]:.2f}; {r['stat_name']} = {r['stat']:.2f}, p = {r['p']:.3g}); "
                              f"k = {r['k']}; τ² = {r.get('tau2', 0):.3f}; I² = {r.get('I2', 0):.0f}%" + (f"; 95% prediction interval {pi[0]:.2f} to {pi[1]:.2f}." if pi else "."))
            for wmsg in a.get("warnings") or []:
                doc.add_paragraph(wmsg, style="List Bullet")
            if a.get("without_implanr"):
                w = a["without_implanr"]
                doc.add_paragraph(f"Sensitivity without Implanr institutional data: {_display(a, w['estimate']):.2f} (95% CI {_display(a, w['ci'][0]):.2f} to {_display(a, w['ci'][1]):.2f}).")
            if a.get("without_high_rob"):
                w = a["without_high_rob"]
                doc.add_paragraph(f"Sensitivity without high risk-of-bias studies: {_display(a, w['estimate']):.2f} (95% CI {_display(a, w['ci'][0]):.2f} to {_display(a, w['ci'][1]):.2f}).")
            if len(a["studies"]) >= 3:
                doc.add_picture(io.BytesIO(_funnel(a).png(1.4)), width=Inches(4.2))
        doc.add_heading("Summary of findings (GRADE)", 1)
        g = await grade(rid, user)
        t = doc.add_table(rows=1, cols=5)
        t.style = "Light Grid Accent 1"
        for i, h in enumerate(("Outcome", "Studies (participants)", "Effect (95% CI)", "Certainty", "Reasons")):
            t.rows[0].cells[i].text = h
        for row in g:
            c = t.add_row().cells
            c[0].text = row["outcome"]["name"]
            if row.get("analysis"):
                an = row["analysis"]
                c[1].text = f"{an['k']} ({an['participants']:.0f})"
                c[2].text = f"{an['estimate']:.2f} ({an['ci'][0]:.2f} to {an['ci'][1]:.2f})"
                c[3].text = row["certainty"]
                c[4].text = "; ".join(f"{k.replace('_', ' ')}: {v['why']}" for k, v in row["decisions"].items() if v.get("down"))
            else:
                c[1].text = "No meta-analysis"
        doc.add_heading("AMSTAR 2 self-check", 1)
        am = E.amstar2(rv, recs, studies, analyses)
        doc.add_paragraph(f"Overall confidence (self-assessed): {am['overall']}.")
        for it in am["items"]:
            doc.add_paragraph(f"Item {it['item']}{' (critical)' if it['critical'] else ''}: {it['label']} — {it['status']}. {it['detail']}", style="List Bullet")
        doc.add_heading("Appendix: search strategies (PRISMA-S)", 1)
        for run in rv.get("search_runs") or []:
            doc.add_paragraph(f"{E.SOURCES.get(run['source'], {}).get('label', run['source'])} — {run['run_at'][:10]} — {run.get('route_label', '')} — "
                              f"{run.get('n_found')} found, {run.get('n_imported')} imported", style="List Bullet")
            doc.add_paragraph(run.get("query") or "")
        excl = [r for r in recs if (r.get("status") or {}).get("ft") == "excluded"]
        if excl:
            doc.add_heading("Appendix: studies excluded at full text", 1)
            crit = {c["id"]: c["text"] for c in E.all_criteria(rv.get("protocol") or {})} | {x["id"]: x["text"] for x in (rv.get("screening") or {}).get("exclusion_reasons") or []}
            for r in excl:
                doc.add_paragraph(f"{(r.get('authors') or ['—'])[0]} {r.get('year') or ''}. {r['title']} — {crit.get((r.get('final_reason') or {}).get('ft'), 'reason not recorded')}", style="List Bullet")
        buf = io.BytesIO()
        doc.save(buf)
        return Response(buf.getvalue(), media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                        headers={"Content-Disposition": f'attachment; filename="{rv["code"]}_report.docx"'})

    @router.get("/reviews/{rid}/analyses/{aid}/r-script")
    async def rscript(rid: str, aid: str, user: dict = Depends(get_current_user)):
        rv = await _review(rid, user)
        a = await db.sr_analyses.find_one({"_id": _oid(aid), "review_id": rid})
        if not a:
            raise HTTPException(status_code=404, detail="Analysis not found")
        return Response(E.r_script({**a, "review_title": rv["title"]}), media_type="text/plain")

    # ================================================================ institutional access (policy v0.1)
    def _is_access_admin(user) -> bool:
        return user.get("role") == "administrator" or bool(user.get("library_officer"))

    def _need_access_admin(user):
        if not _is_access_admin(user):
            raise HTTPException(status_code=403, detail="Only the institution admin or library officer manages literature access (policy §6).")
        if not user.get("org_id") and not user.get("is_super_admin"):
            raise HTTPException(status_code=400, detail="Your account is not linked to an institution")

    @router.get("/access")
    async def list_access(user: dict = Depends(get_current_user)):
        _need_access_admin(user)
        vc = await _vendor_conf()
        return {"entries": [A.public_view(d, vc) async for d in db.sr_access.find({"org_id": user.get("org_id")})],
                "products": A.PRODUCTS, "vendor_confirmations": vc, "preconfirmed_vendors": sorted(A.VENDORS_PRECONFIRMED)}

    @router.post("/access")
    async def add_access(body: dict, user: dict = Depends(get_current_user)):
        _need_access_admin(user)
        try:
            clean = A.validate_entry(body)
        except A.PolicyError as e:
            raise HTTPException(status_code=400, detail=str(e))
        doc = {k: v for k, v in clean.items() if k != "secrets"}
        doc["secrets_enc"] = {k: A.encrypt_secret(user["org_id"], v, secret) for k, v in clean["secrets"].items()}
        doc["secret_masks"] = {k: A.mask(v) for k, v in clean["secrets"].items()}
        doc.update({"org_id": user["org_id"], "status": "active", "daily_run_limit": max(1, min(int(body.get("daily_run_limit") or 50), 500)),
                    "created_by": user.get("name", ""), "created_at": E.now_iso(),
                    "history": [{"action": "added", "by": user.get("name", ""), "at": E.now_iso()}]})
        res = await db.sr_access.insert_one(doc)
        doc["_id"] = res.inserted_id
        return A.public_view(doc, await _vendor_conf())

    @router.put("/access/entries/{aid}")
    async def update_access(aid: str, body: dict, user: dict = Depends(get_current_user)):
        _need_access_admin(user)
        doc = await db.sr_access.find_one({"_id": _oid(aid), "org_id": user.get("org_id")})
        if not doc:
            raise HTTPException(status_code=404, detail="Not found")
        merged = {"product": doc["product"], "route": doc["route"], "permitted_uses": doc.get("permitted_uses"), **{k: doc.get(k) for k in ("licence_holder", "licence_start", "licence_end", "contact", "vendor_terms_ref")},
                  "sso": (doc.get("meta") or {}).get("sso"), "resolver": (doc.get("meta") or {}).get("resolver"), **{k: v for k, v in body.items() if k not in ("product", "route")}}
        rotating = bool((body.get("secrets") or {}).get("api_key"))
        if doc["route"] == "api_key":
            merged.setdefault("confirm_licence", True)
            merged.setdefault("confirm_vendor_permits", True)
            if not rotating:
                merged["secrets"] = {"api_key": "placeholder-unchanged"}
        try:
            clean = A.validate_entry(merged)
        except A.PolicyError as e:
            raise HTTPException(status_code=400, detail=str(e))
        upd = {k: v for k, v in clean.items() if k not in ("secrets", "product", "vendor", "route")}
        action = "updated"
        if rotating:
            upd["secrets_enc"] = {k: A.encrypt_secret(user["org_id"], v, secret) for k, v in clean["secrets"].items()}
            upd["secret_masks"] = {k: A.mask(v) for k, v in clean["secrets"].items()}
            upd["rotated_at"] = E.now_iso()
            action = "rotated"
        if body.get("daily_run_limit"):
            upd["daily_run_limit"] = max(1, min(int(body["daily_run_limit"]), 500))
        await db.sr_access.update_one({"_id": doc["_id"]}, {"$set": upd, "$push": {"history": {"action": action, "by": user.get("name", ""), "at": E.now_iso()}}})
        return A.public_view(await db.sr_access.find_one({"_id": doc["_id"]}), await _vendor_conf())

    @router.post("/access/entries/{aid}/{action}")
    async def access_action(aid: str, action: str, body: Optional[dict] = Body(None), user: dict = Depends(get_current_user)):
        _need_access_admin(user)
        if action not in ("suspend", "reactivate", "revoke"):
            raise HTTPException(status_code=400, detail="suspend, reactivate or revoke")
        doc = await db.sr_access.find_one({"_id": _oid(aid), "org_id": user.get("org_id")})
        if not doc:
            raise HTTPException(status_code=404, detail="Not found")
        if doc.get("status") == "revoked" and action == "reactivate":
            raise HTTPException(status_code=400, detail="A revoked key cannot be reactivated; add a new key.")
        st = {"suspend": "suspended", "reactivate": "active", "revoke": "revoked"}[action]
        upd: dict = {"$set": {"status": st}, "$push": {"history": {"action": action, "by": user.get("name", ""), "at": E.now_iso(), "reason": E._clean((body or {}).get("reason"), 300)}}}
        if action == "revoke":
            upd["$unset"] = {"secrets_enc": ""}
        await db.sr_access.update_one({"_id": doc["_id"]}, upd)
        return A.public_view(await db.sr_access.find_one({"_id": doc["_id"]}), await _vendor_conf())

    @router.get("/access/usage")
    async def access_usage(fmt: str = "json", user: dict = Depends(get_current_user)):
        _need_access_admin(user)
        rows = [_pub(d) async for d in db.sr_access_usage.find({"org_id": user.get("org_id")}).sort("at", -1).limit(5000)]
        if fmt == "csv":
            buf = io.StringIO()
            w = csv.writer(buf)
            w.writerow(["at", "user", "review_id", "source", "route", "records", "query"])
            for r in rows:
                w.writerow([r["at"], r.get("user_name"), r.get("review_id"), r.get("source"), r.get("route"), r.get("n_records"), r.get("query")])
            return Response(buf.getvalue(), media_type="text/csv", headers={"Content-Disposition": 'attachment; filename="literature_access_usage.csv"'})
        return rows

    @router.get("/access/sources")
    async def my_sources(user: dict = Depends(get_current_user)):
        _deny_nurse(user)
        access = await _org_access(user.get("org_id"))
        vc = await _vendor_conf()
        return {s: {**meta, **A.resolve_route(s, meta, access, vc)} for s, meta in E.SOURCES.items()}

    @router.get("/access/vendor-confirmations")
    async def get_vendor_conf(user: dict = Depends(get_current_user)):
        _deny_nurse(user)
        doc = await db.app_settings.find_one({"_id": "sr_vendor_confirmations"}) or {}
        return {"vendors": await _vendor_conf(), "refs": doc.get("refs") or {}, "preconfirmed": sorted(A.VENDORS_PRECONFIRMED)}

    @router.put("/access/vendor-confirmations")
    async def set_vendor_conf(body: dict, user: dict = Depends(get_current_user)):
        if not user.get("is_super_admin"):
            raise HTTPException(status_code=403, detail="Only the Implanr super admin records vendor confirmations (policy §11).")
        vendor = body.get("vendor")
        if vendor not in A.VENDOR_LABEL:
            raise HTTPException(status_code=400, detail="Unknown vendor")
        confirmed = bool(body.get("confirmed"))
        ref = E._clean(body.get("reference"), 300)
        if confirmed and not ref:
            raise HTTPException(status_code=400, detail="Record the reference of the vendor's written confirmation")
        await db.app_settings.update_one({"_id": "sr_vendor_confirmations"}, {"$set": {f"vendors.{vendor}": confirmed, f"refs.{vendor}": {"reference": ref, "by": user.get("name", ""), "at": E.now_iso()}}}, upsert=True)
        return await get_vendor_conf(user)

    return router


class ET_Error(Exception):
    pass


try:  # parse errors from ElementTree count as bad files
    from xml.etree.ElementTree import ParseError as _PE
    ET_Error = _PE  # type: ignore[misc]
except Exception:  # pragma: no cover
    pass


def _num(v):
    if v in (None, ""):
        return None
    try:
        f = float(v)
        return f if math.isfinite(f) else None
    except (TypeError, ValueError):
        return None


def _finite(o):
    """Replace NaN / ±inf (not valid JSON, not storable meaningfully) with None, recursively."""
    if isinstance(o, float):
        return o if math.isfinite(o) else None
    if isinstance(o, dict):
        return {k: _finite(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [_finite(v) for v in o]
    return o


def _int_or_none(v):
    n = _num(v)
    return int(n) if n is not None else None
