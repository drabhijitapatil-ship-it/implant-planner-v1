"""Case album — layouts, page resolution, preview JSON and PNG/PDF export (spec §6.4–6.5, §11, §12).

One declarative page model drives the in-app preview (React Native) and the
exports (Pillow → PNG, reportlab → PDF). Geometry is normalised: x ∈ [0,1],
y ∈ [0, aspect] where aspect = page height / page width.
"""
import asyncio
import hashlib
import io
import zipfile
from typing import Any, Callable, Dict, List, Optional

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from PIL import Image
from pydantic import BaseModel, Field, field_validator

from case_number import file_safe
from case_photos_service import PhotoService, oid, phase_state, now_utc
from photo_protocol_modules import NOT_AVAILABLE_REASONS
from photo_protocol_seed import VIEW_LABELS
from case_album_pages import BACKDROPS, DEFAULT_OPTIONS, FORMATS, INTENDED_USES, LAYOUTS, LAYOUT_LABELS
from case_album_service import AlbumService
from case_album_render import render_pdf, render_png, render_pptx


class AlbumCreate(BaseModel):
    name: Optional[str] = Field(None, max_length=80)


class ReturnBody(BaseModel):
    note: str = Field(..., max_length=600)

    @field_validator("note")
    @classmethod
    def _trim(cls, v: str) -> str:
        v = (v or "").strip()
        if len(v) < 3:
            raise ValueError("Say what should change (at least 3 characters)")
        return v


class AlbumPatch(BaseModel):
    name: Optional[str] = Field(None, max_length=80)
    step: Optional[str] = None
    cover: Optional[Dict[str, Any]] = None
    apply_my_tabs: Optional[bool] = None
    layout: Optional[str] = None
    format: Optional[str] = None
    backdrop: Optional[str] = None
    options: Optional[Dict[str, Any]] = None
    slot_overrides: Optional[Dict[str, Optional[str]]] = None


def build_router(db, get_current_user, photos: PhotoService, institution_name: Callable, log_access: Callable, resolve_implants: Optional[Callable] = None):
    svc = AlbumService(db, photos, institution_name, resolve_implants)
    r = APIRouter(tags=["case-album"])

    def pub(a: Dict[str, Any]) -> Dict[str, Any]:
        return {"id": str(a["_id"]), "procedure_id": a["procedure_id"], "name": a["name"], "layout": a["layout"],
                "format": a["format"], "backdrop": a["backdrop"], "options": {**DEFAULT_OPTIONS, **(a.get("options") or {})},
                "slot_overrides": a.get("slot_overrides") or {}, "version": a.get("version", 1), "status": a.get("status", "draft"),
                "step": a.get("step", "match_photos"), "cover": a.get("cover") or {}, "tab_labels": a.get("tab_labels") or {},
                "not_available": a.get("not_available") or {}, "excluded": a.get("excluded") or [],
                "approval": {k: a.get(k) for k in ("submitted_at", "submitted_by", "submitted_by_name", "submitted_hash", "approved_at",
                                                    "approved_by", "approved_by_name", "approved_hash", "approved_version", "returned_at",
                                                    "returned_by_name", "return_note", "approval_stage", "supervisor_approved_by_name",
                                                    "supervisor_approved_at")},
                "created_by_name": a.get("created_by_name"), "created_at": a.get("created_at"), "updated_at": a.get("updated_at")}

    async def my_tab_labels(user: dict) -> Dict[str, Any]:
        tabs = await photos.tab_config(user)
        return {"order": [t["key"] for t in tabs], "names": {t["key"]: t["name"] for t in tabs}}

    async def load_album(procedure_id: str, album_id: str, user: dict):
        proc = await photos.load_proc(procedure_id, user)
        a = await db.photo_albums.find_one({"_id": oid(album_id), "procedure_id": procedure_id})
        if not a:
            raise HTTPException(status_code=404, detail="Album not found")
        return proc, a

    @r.get("/procedures/{procedure_id}/albums")
    async def list_albums(procedure_id: str, current_user: dict = Depends(get_current_user)):
        proc = await photos.load_proc(procedure_id, current_user)
        st = phase_state(proc)
        albums = [pub(a) async for a in db.photo_albums.find({"procedure_id": procedure_id}).sort("created_at", 1)]
        return {"albums": albums, "unlocked": st["phase4_signed_off"], "can_edit": photos.can_edit(proc, current_user),
                "layouts": [{"key": k, "label": LAYOUT_LABELS[k]} for k in LAYOUTS],
                "formats": [{"key": k, "label": lbl} for k, lbl in (("slide_16_9", "Slide 16:9"), ("a4_landscape", "A4 landscape"), ("square_1_1", "Square 1:1"), ("portrait_4_5", "Portrait 4:5"))],
                "backdrops": list(BACKDROPS.keys()), "views": VIEW_LABELS}

    @r.post("/procedures/{procedure_id}/albums")
    async def create_album(procedure_id: str, body: AlbumCreate, current_user: dict = Depends(get_current_user)):
        proc = await photos.load_proc(procedure_id, current_user)
        if not photos.can_edit(proc, current_user):
            raise HTTPException(status_code=403, detail="Read-only access")
        if not phase_state(proc)["phase4_signed_off"]:
            raise HTTPException(status_code=409, detail="The case album unlocks once Phase 4 is signed off")
        count = await db.photo_albums.count_documents({"procedure_id": procedure_id})
        doc = {"procedure_id": procedure_id, "name": (body.name or "").strip() or ("Case album" if count == 0 else f"Case album {count + 1}"),
               "layout": "sequence", "format": "slide_16_9", "backdrop": "black", "options": dict(DEFAULT_OPTIONS),
               "slot_overrides": {}, "version": 1, "status": "draft", "created_by": current_user["_id"], "step": "match_photos",
               "tab_labels": await my_tab_labels(current_user), "requirement_slots": {}, "not_available": {}, "excluded": [], "cover": {},
               "created_by_name": current_user.get("name"), "created_at": now_utc(), "updated_at": now_utc()}
        res = await db.photo_albums.insert_one(doc)
        doc["_id"] = res.inserted_id
        await log_access(action="album.created", resource_type="photo_album", resource_id=str(res.inserted_id), user=current_user,
                         extra={"procedure_id": procedure_id})
        return {"album": pub(doc)}

    @r.patch("/procedures/{procedure_id}/albums/{album_id}")
    async def patch_album(procedure_id: str, album_id: str, body: AlbumPatch, current_user: dict = Depends(get_current_user)):
        proc, a = await load_album(procedure_id, album_id, current_user)
        if not photos.can_edit(proc, current_user):
            raise HTTPException(status_code=403, detail="Read-only access")
        upd: Dict[str, Any] = {}
        if body.name is not None:
            upd["name"] = body.name.strip()[:80] or a["name"]
        if body.layout is not None:
            if body.layout not in LAYOUTS:
                raise HTTPException(status_code=400, detail="Unknown layout")
            upd["layout"] = body.layout
        if body.format is not None:
            if body.format not in FORMATS:
                raise HTTPException(status_code=400, detail="Unknown format")
            upd["format"] = body.format
        if body.backdrop is not None:
            if body.backdrop not in BACKDROPS:
                raise HTTPException(status_code=400, detail="Unknown backdrop")
            upd["backdrop"] = body.backdrop
        if body.options is not None:
            upd["options"] = {**DEFAULT_OPTIONS, **(a.get("options") or {}), **{k: v for k, v in body.options.items() if k in DEFAULT_OPTIONS}}
        if body.step is not None:
            if body.step not in ("match_photos", "layout", "album"):
                raise HTTPException(status_code=400, detail="Unknown step")
            if body.step != "match_photos":
                req = await svc.requirements(proc, a)
                if not req["complete"]:
                    raise HTTPException(status_code=409, detail=f"{req['required_total'] - req['ready']} required photo(s) still missing — match them or mark them not available first")
                sel = await svc.selection(proc, a, req=req)
                if sel["unlabelled_selected"]:
                    raise HTTPException(status_code=409, detail=f"{sel['unlabelled_selected']} ticked photo(s) need a label — label or untick them first")
                if not sel["selected"]:
                    raise HTTPException(status_code=409, detail="Tick at least one photo for the album")
            upd["step"] = body.step
        if body.cover is not None:
            cur_cover = dict(a.get("cover") or {})
            for k in ("title", "summary", "show_details"):
                if k in body.cover:
                    v = body.cover[k]
                    if k == "summary" and v is not None and len(str(v)) > 1200:
                        raise HTTPException(status_code=400, detail="Summary is limited to 1,200 characters")
                    if v is None:
                        cur_cover.pop(k, None)   # restore the draft
                    else:
                        cur_cover[k] = v
            upd["cover"] = cur_cover
        if body.apply_my_tabs:
            upd["tab_labels"] = await my_tab_labels(current_user)
        if body.slot_overrides is not None:
            cur = dict(a.get("slot_overrides") or {})
            for k, v in body.slot_overrides.items():
                if v:
                    cur[k] = v
                else:
                    cur.pop(k, None)
            upd["slot_overrides"] = cur
        if upd:
            upd["updated_at"] = now_utc()
            upd["version"] = int(a.get("version", 1)) + 1
            if not a.get("approved_at") and a.get("status") in ("submitted", "returned") and any(k not in ("name", "step", "updated_at", "version") for k in upd):
                upd["status"] = "draft"
            await db.photo_albums.update_one({"_id": a["_id"]}, {"$set": upd})
            a.update(upd)
            await log_access(action="album.updated", resource_type="photo_album", resource_id=album_id, user=current_user,
                             extra={k: v for k, v in upd.items() if k in ("layout", "format", "backdrop", "name")})
        return {"album": pub(a)}

    class ChooseBody(BaseModel):
        photo_id: str

    class ReasonBody(BaseModel):
        reason: str

    def pub_req(req: Dict[str, Any]) -> Dict[str, Any]:
        return {**req, "photo": req["photo"]}

    @r.get("/procedures/{procedure_id}/albums/{album_id}/requirements")
    async def album_requirements(procedure_id: str, album_id: str, current_user: dict = Depends(get_current_user)):
        proc, a = await load_album(procedure_id, album_id, current_user)
        await photos.ensure_migrated(proc)
        req = await svc.requirements(proc, a)
        bad = not req["complete"]
        if not bad and a.get("step", "match_photos") != "match_photos":
            sel = await svc.selection(proc, a, req=req)
            bad = bool(sel["unlabelled_selected"]) or not sel["selected"]
        if bad and a.get("step", "match_photos") != "match_photos":
            await db.photo_albums.update_one({"_id": a["_id"]}, {"$set": {"step": "match_photos", "updated_at": now_utc()}})
            a["step"] = "match_photos"
        tabs = await photos.tab_config(current_user)
        return {"album": pub(a), "requirements": [pub_req(x) for x in req["requirements"]], "others": req["others"],
                "required_total": req["required_total"], "ready": req["ready"], "complete": req["complete"],
                "tabs": tabs, "reasons": NOT_AVAILABLE_REASONS}

    class SelectionBody(BaseModel):
        deselected: List[str] = []
        order: Dict[str, List[str]] = {}

    @r.get("/procedures/{procedure_id}/albums/{album_id}/selection")
    async def get_selection(procedure_id: str, album_id: str, current_user: dict = Depends(get_current_user)):
        proc, a = await load_album(procedure_id, album_id, current_user)
        return await svc.selection(proc, a)

    @r.put("/procedures/{procedure_id}/albums/{album_id}/selection")
    async def put_selection(procedure_id: str, album_id: str, body: SelectionBody, current_user: dict = Depends(get_current_user)):
        """Tick state + manual order of the photos used for the album (re-editable any time)."""
        proc, a = await load_album(procedure_id, album_id, current_user)
        if not photos.can_edit(proc, current_user):
            raise HTTPException(status_code=403, detail="Read-only access")
        new_sel = {"deselected": sorted(set(body.deselected))[:2000], "order": {k[:80]: v[:500] for k, v in list(body.order.items())[:200]}}
        if new_sel == (a.get("selection") or {"deselected": [], "order": {}}):
            return {"album": pub(a), **(await svc.selection(proc, a))}
        upd = {"selection": new_sel, "updated_at": now_utc(), "version": int(a.get("version", 1)) + 1}
        if not a.get("approved_at") and a.get("status") in ("submitted", "returned"):
            upd["status"] = "draft"
        await db.photo_albums.update_one({"_id": a["_id"]}, {"$set": upd})
        a.update(upd)
        await log_access(action="album.selection_updated", resource_type="photo_album", resource_id=album_id, user=current_user,
                         extra={"deselected": len(new_sel["deselected"])})
        return {"album": pub(a), **(await svc.selection(proc, a))}

    async def _require_key(proc, a, key):
        req = await svc.requirements(proc, a)
        if not any(x["key"] == key for x in req["requirements"]):
            raise HTTPException(status_code=404, detail="Requirement not found")

    async def _bump(a, upd, current_user, action, extra):
        upd["updated_at"] = now_utc()
        upd["version"] = int(a.get("version", 1)) + 1
        if not a.get("approved_at") and a.get("status") in ("submitted", "returned"):
            upd["status"] = "draft"
        await db.photo_albums.update_one({"_id": a["_id"]}, {"$set": upd})
        a.update(upd)
        await log_access(action=action, resource_type="photo_album", resource_id=str(a["_id"]), user=current_user, extra=extra)

    @r.post("/procedures/{procedure_id}/albums/{album_id}/requirements/{key}/choose")
    async def choose_requirement_photo(procedure_id: str, album_id: str, key: str, body: ChooseBody, current_user: dict = Depends(get_current_user)):
        """§6.8.3 / BR-29 — relabel (and move) the chosen photo to this requirement; it leaves any other requirement."""
        proc, a = await load_album(procedure_id, album_id, current_user)
        if not photos.can_edit(proc, current_user):
            raise HTTPException(status_code=403, detail="Read-only access")
        req = await svc.requirements(proc, a)
        target = next((x for x in req["requirements"] if x["key"] == key), None)
        if not target:
            raise HTTPException(status_code=404, detail="Requirement not found")
        doc = await db.case_photos.find_one({"_id": oid(body.photo_id), "procedure_id": procedure_id, "status": "active"})
        if not doc or doc["phase"] != target["phase"]:
            raise HTTPException(status_code=400, detail=f"Choose a photograph uploaded in Phase {target['phase']}")
        before = {x["key"]: x["photo"]["id"] for x in req["requirements"] if x["photo"]}
        old_label = doc.get("label_text")
        await db.case_photos.update_one({"_id": doc["_id"]}, {"$set": {"protocol_key": key, "label_text": target["label"], "label_source": "protocol",
                                                                        "view": target["view"], "tab": target["tab"], "suggested_key": None, "updated_at": now_utc()}})
        await log_access(action="photo.updated", resource_type="case_photo", resource_id=body.photo_id, user=current_user,
                         extra={"procedure_id": procedure_id, "label": {"old": old_label, "new": target["label"]}, "via": "album_requirement"})
        slots = {k: v for k, v in (a.get("requirement_slots") or {}).items() if v != body.photo_id}
        slots[key] = body.photo_id
        na = dict(a.get("not_available") or {})
        na.pop(key, None)
        await _bump(a, {"requirement_slots": slots, "not_available": na}, current_user, "album.requirement_chosen", {"key": key, "photo_id": body.photo_id})
        after_req = await svc.requirements(proc, a)
        after = {x["key"]: x["photo"]["id"] for x in after_req["requirements"] if x["photo"]}
        lost = [x["label"] for x in after_req["requirements"] if x["key"] in before and x["key"] not in after and x["required"]]
        return {"album": pub(a), "ready": after_req["ready"], "required_total": after_req["required_total"], "complete": after_req["complete"],
                "now_missing": lost, "relabelled_from": old_label if old_label != target["label"] else None}

    @r.post("/procedures/{procedure_id}/albums/{album_id}/requirements/{key}/not-available")
    async def mark_not_available(procedure_id: str, album_id: str, key: str, body: ReasonBody, current_user: dict = Depends(get_current_user)):
        proc, a = await load_album(procedure_id, album_id, current_user)
        if not photos.can_edit(proc, current_user):
            raise HTTPException(status_code=403, detail="Read-only access")
        if body.reason not in NOT_AVAILABLE_REASONS:
            raise HTTPException(status_code=400, detail="Choose a reason from the list")
        await _require_key(proc, a, key)
        na = dict(a.get("not_available") or {})
        na[key] = body.reason
        await _bump(a, {"not_available": na}, current_user, "album.requirement_not_available", {"key": key, "reason": body.reason})
        req = await svc.requirements(proc, a)
        return {"album": pub(a), "ready": req["ready"], "required_total": req["required_total"], "complete": req["complete"]}

    @r.post("/procedures/{procedure_id}/albums/{album_id}/requirements/{key}/undo")
    async def undo_requirement(procedure_id: str, album_id: str, key: str, current_user: dict = Depends(get_current_user)):
        """Undo 'not available', 'leave out' or a chosen photo (returns the requirement to label matching)."""
        proc, a = await load_album(procedure_id, album_id, current_user)
        if not photos.can_edit(proc, current_user):
            raise HTTPException(status_code=403, detail="Read-only access")
        na = dict(a.get("not_available") or {}); na.pop(key, None)
        slots = dict(a.get("requirement_slots") or {}); slots.pop(key, None)
        excluded = [k for k in (a.get("excluded") or []) if k != key]
        await _bump(a, {"not_available": na, "requirement_slots": slots, "excluded": excluded}, current_user, "album.requirement_undo", {"key": key})
        req = await svc.requirements(proc, a)
        return {"album": pub(a), "ready": req["ready"], "required_total": req["required_total"], "complete": req["complete"]}

    @r.post("/procedures/{procedure_id}/albums/{album_id}/requirements/{key}/exclude")
    async def exclude_requirement(procedure_id: str, album_id: str, key: str, current_user: dict = Depends(get_current_user)):
        proc, a = await load_album(procedure_id, album_id, current_user)
        if not photos.can_edit(proc, current_user):
            raise HTTPException(status_code=403, detail="Read-only access")
        await _require_key(proc, a, key)
        excluded = sorted(set(a.get("excluded") or []) | {key})
        await _bump(a, {"excluded": excluded}, current_user, "album.requirement_excluded", {"key": key})
        return {"album": pub(a)}

    @r.get("/procedures/{procedure_id}/albums/{album_id}/pages")
    async def album_pages(procedure_id: str, album_id: str, current_user: dict = Depends(get_current_user)):
        proc, a = await load_album(procedure_id, album_id, current_user)
        await photos.ensure_migrated(proc)
        built = await svc.build_pages(proc, a)
        consent = await db.photo_consents.find_one({"procedure_id": procedure_id, "withdrawn_at": None})
        return {"album": pub(a), **built, "consent": photos.public_consent(consent),
                "theme": BACKDROPS, "allowed_uses": [u for u, scope in INTENDED_USES.items() if scope is None or (consent and consent.get(scope))]}


    async def _loader(pages, options):
        cache: Dict[str, Optional[Image.Image]] = {}
        ids = [c.get("photo_id") for p in pages for bl in p["blocks"] for c in bl["cells"] if c.get("type") == "photo" and not str(c.get("photo_id")).startswith("mirror:")]
        docs = {str(d["_id"]): d async for d in db.case_photos.find({"_id": {"$in": [ObjectId(i) for i in ids if ObjectId.is_valid(i)]}})}

        def loader(cell):
            pid = cell.get("photo_id")
            if pid in cache:
                return cache[pid]
            img = None
            try:
                if str(pid).startswith("mirror:"):
                    fn = str(pid)[7:]
                    fake = {"_id": f"m_{hashlib.sha1(fn.encode()).hexdigest()[:10]}", "path_rel": f"uploads/{fn}", "edit_state": {}, "face_mask": {}}
                    img = Image.open(photos.variant(fake, "display")).convert("RGB")
                else:
                    doc = docs.get(pid)
                    if doc is not None:
                        img = Image.open(photos.variant(doc, "rendered" if options.get("mask_faces", True) else "display")).convert("RGB")
            except Exception:
                img = None
            cache[pid] = img
            return img
        return loader

    INCHARGE = {"implant_incharge", "administrator"}

    def _stage_ok(stage: Optional[str], user: dict) -> bool:
        role = user.get("role")
        return role in INCHARGE or (stage == "supervisor" and role == "supervisor")

    async def _finalise(proc, a, user, extra_recipients=()):
        upd = {"status": "approved", "approved_at": now_utc(), "approved_by": user["_id"], "approved_by_name": user.get("name"),
               "approved_version": a.get("version", 1), "approval_stage": None, "updated_at": now_utc()}
        await db.photo_albums.update_one({"_id": a["_id"]}, {"$set": upd}); a.update(upd)
        await log_access(action="album.approved", resource_type="photo_album", resource_id=str(a["_id"]), user=user, extra={})
        await photos.notify([a.get("submitted_by"), proc.get("student_id"), proc.get("supervisor_id"), *extra_recipients], str(proc["_id"]),
                            f"Case album '{a['name']}' for {proc.get('patient_name', 'a case')} was approved by {user.get('name')}.", "album_approved", exclude=user["_id"])

    @r.post("/procedures/{procedure_id}/albums/{album_id}/submit")
    async def submit_album(procedure_id: str, album_id: str, current_user: dict = Depends(get_current_user)):
        """Approval follows the phase protocol: In-charge → none; Supervisor → In-charge; Student → Supervisor, then In-charge.
        Once an album has been approved, later edits need no further approval."""
        proc, a = await load_album(procedure_id, album_id, current_user)
        if not photos.can_edit(proc, current_user):
            raise HTTPException(status_code=403, detail="Read-only access")
        if a.get("approved_at"):
            raise HTTPException(status_code=409, detail="This album is already approved — further changes don't need approval")
        if a.get("status") == "submitted":
            raise HTTPException(status_code=409, detail="Already awaiting approval")
        req = await svc.requirements(proc, a)
        if not req["complete"]:
            raise HTTPException(status_code=409, detail="Match or mark every required photograph before submitting")
        role = current_user.get("role")
        base = {"submitted_at": now_utc(), "submitted_by": current_user["_id"], "submitted_by_name": current_user.get("name"),
                "step": "album", "return_note": None, "updated_at": now_utc()}
        if role in INCHARGE:
            await db.photo_albums.update_one({"_id": a["_id"]}, {"$set": base}); a.update(base)
            await _finalise(proc, a, current_user)
            return {"album": pub(a)}
        stage = "incharge" if role == "supervisor" else "supervisor"
        upd = {**base, "status": "submitted", "approval_stage": stage, "supervisor_approved_by_name": None, "supervisor_approved_at": None}
        await db.photo_albums.update_one({"_id": a["_id"]}, {"$set": upd}); a.update(upd)
        await log_access(action="album.submitted", resource_type="photo_album", resource_id=album_id, user=current_user, extra={"stage": stage})
        await photos.notify([proc.get("supervisor_id") if stage == "supervisor" else proc.get("implant_incharge_id")], procedure_id,
                            f"Case album '{a['name']}' for {proc.get('patient_name', 'a case')} was submitted for approval by {current_user.get('name')}.", "album_submitted", exclude=current_user["_id"])
        return {"album": pub(a)}

    @r.post("/procedures/{procedure_id}/albums/{album_id}/approve")
    async def approve_album(procedure_id: str, album_id: str, current_user: dict = Depends(get_current_user)):
        proc, a = await load_album(procedure_id, album_id, current_user)
        if a.get("status") != "submitted":
            raise HTTPException(status_code=409, detail="The album is not awaiting approval")
        stage = a.get("approval_stage") or "supervisor"
        if not _stage_ok(stage, current_user):
            raise HTTPException(status_code=403, detail="Waiting for the supervisor's approval" if stage == "supervisor" else "Only the Implant In-charge can give final approval")
        if a.get("submitted_by") == current_user["_id"]:
            raise HTTPException(status_code=403, detail="The person who submitted the album cannot approve it")
        if stage == "supervisor" and current_user.get("role") == "supervisor":
            upd = {"approval_stage": "incharge", "supervisor_approved_by_name": current_user.get("name"), "supervisor_approved_at": now_utc(), "updated_at": now_utc()}
            await db.photo_albums.update_one({"_id": a["_id"]}, {"$set": upd}); a.update(upd)
            await log_access(action="album.supervisor_approved", resource_type="photo_album", resource_id=album_id, user=current_user, extra={})
            await photos.notify([proc.get("implant_incharge_id")], procedure_id,
                                f"Case album '{a['name']}' for {proc.get('patient_name', 'a case')} was approved by supervisor {current_user.get('name')} and needs your final approval.", "album_submitted", exclude=current_user["_id"])
            await photos.notify([a.get("submitted_by"), proc.get("student_id")], procedure_id,
                                f"Case album '{a['name']}' was approved by supervisor {current_user.get('name')} — awaiting In-charge approval.", "album_approved", exclude=current_user["_id"])
            return {"album": pub(a)}
        await _finalise(proc, a, current_user)
        return {"album": pub(a)}

    @r.post("/procedures/{procedure_id}/albums/{album_id}/return")
    async def return_album(procedure_id: str, album_id: str, body: ReturnBody, current_user: dict = Depends(get_current_user)):
        proc, a = await load_album(procedure_id, album_id, current_user)
        if a.get("status") != "submitted":
            raise HTTPException(status_code=409, detail="The album is not awaiting approval")
        if not _stage_ok(a.get("approval_stage") or "supervisor", current_user):
            raise HTTPException(status_code=403, detail="You can't return this album at its current approval step")
        if a.get("submitted_by") == current_user["_id"]:
            raise HTTPException(status_code=403, detail="The person who submitted the album cannot return it")
        upd = {"status": "returned", "approval_stage": None, "returned_at": now_utc(), "returned_by_name": current_user.get("name"), "return_note": body.note.strip(), "updated_at": now_utc()}
        await db.photo_albums.update_one({"_id": a["_id"]}, {"$set": upd}); a.update(upd)
        await log_access(action="album.returned", resource_type="photo_album", resource_id=album_id, user=current_user, extra={"note": body.note})
        await photos.notify([a.get("submitted_by"), proc.get("student_id"), proc.get("supervisor_id")], procedure_id,
                            f"Case album '{a['name']}' was returned by {current_user.get('name')}: {body.note.strip()}", "album_returned", exclude=current_user["_id"])
        return {"album": pub(a)}

    @r.get("/procedures/{procedure_id}/albums/{album_id}/export")
    async def export_album(procedure_id: str, album_id: str, fmt: str = Query("pdf"), intended_use: str = Query("clinical_record"),
                           current_user: dict = Depends(get_current_user)):
        proc, a = await load_album(procedure_id, album_id, current_user)
        if current_user.get("role") == "nurse":
            raise HTTPException(status_code=403, detail="Read-only access")
        if not phase_state(proc)["phase4_signed_off"]:
            raise HTTPException(status_code=409, detail="The case album unlocks once Phase 4 is signed off")
        if intended_use not in INTENDED_USES:
            raise HTTPException(status_code=400, detail="Choose an intended use")
        scope = INTENDED_USES[intended_use]
        consent = await db.photo_consents.find_one({"procedure_id": procedure_id, "withdrawn_at": None})
        if scope and not (consent and consent.get(scope)):
            raise HTTPException(status_code=403, detail=f"The patient has not consented to {intended_use.replace('_', ' ')} use. Record consent in the Patient Photograph section first.")
        await photos.ensure_migrated(proc)
        built = await svc.build_pages(proc, a)
        pages = built["pages"]
        if intended_use == "social_media":  # BR-14: no age/sex, case code or dates
            for p in pages:
                p["header"]["title"] = "Implant case"
                p["header"]["sub"] = ""
                p["header"]["right"] = ""
                for bl in p["blocks"]:
                    for c in bl["cells"]:
                        c["date"] = ""
                p["panels"] = []
        loader = await _loader(pages, built["options"])
        ctx = await svc.case_context(proc)
        # BR-14: a social media file does not carry the Case ID either.
        safe_code = "Implant-case" if intended_use == "social_media" else file_safe(ctx["code"])
        base = f"{safe_code}_{a['layout']}_v{a.get('version', 1)}"
        await log_access(action="album.exported", resource_type="photo_album", resource_id=album_id, user=current_user,
                         extra={"format": fmt, "intended_use": intended_use, "pages": len(pages), "content_hash": built["content_hash"]})
        if fmt == "pdf":
            data = await asyncio.to_thread(render_pdf, pages, a["format"], loader, a["name"])
            return Response(content=data, media_type="application/pdf", headers={"Content-Disposition": f'attachment; filename="{base}.pdf"'})
        if fmt == "png":
            W, H = FORMATS[a["format"]]["px"]
            if len(pages) == 1:
                out = io.BytesIO()
                (await asyncio.to_thread(render_png, pages[0], W, H, loader)).save(out, "PNG")
                return Response(content=out.getvalue(), media_type="image/png", headers={"Content-Disposition": f'attachment; filename="{base}.png"'})
            zbuf = io.BytesIO()
            with zipfile.ZipFile(zbuf, "w", zipfile.ZIP_DEFLATED) as z:
                for p in pages:
                    out = io.BytesIO()
                    (await asyncio.to_thread(render_png, p, W, H, loader)).save(out, "PNG")
                    z.writestr(f"{base}_p{p['index']:02d}.png", out.getvalue())
            return Response(content=zbuf.getvalue(), media_type="application/zip", headers={"Content-Disposition": f'attachment; filename="{base}.zip"'})
        if fmt == "pptx":
            data = await asyncio.to_thread(render_pptx, pages, a["format"], loader, a["name"])
            return Response(content=data, media_type="application/vnd.openxmlformats-officedocument.presentationml.presentation",
                            headers={"Content-Disposition": f'attachment; filename="{base}.pptx"'})
        raise HTTPException(status_code=400, detail="Format must be pdf, png or pptx")

    @r.get("/procedures/{procedure_id}/albums/{album_id}/preview/{page_index}")
    async def preview_page(procedure_id: str, album_id: str, page_index: int, current_user: dict = Depends(get_current_user)):
        """Server-rendered PNG of one page (same renderer as export, placeholders shown) — used as a fidelity check."""
        proc, a = await load_album(procedure_id, album_id, current_user)
        built = await svc.build_pages(proc, a)
        pages = built["pages"]
        if not 1 <= page_index <= len(pages):
            raise HTTPException(status_code=404, detail="No such page")
        page = pages[page_index - 1]
        ids = [c.get("photo_id") for bl in page["blocks"] for c in bl["cells"] if c.get("type") == "photo" and not str(c.get("photo_id")).startswith("mirror:")]
        docs = {str(d["_id"]): d async for d in db.case_photos.find({"_id": {"$in": [ObjectId(i) for i in ids if ObjectId.is_valid(i)]}})}

        def loader(cell):
            pid = cell.get("photo_id")
            try:
                if str(pid).startswith("mirror:"):
                    fn = str(pid)[7:]
                    fake = {"_id": f"m_{hashlib.sha1(fn.encode()).hexdigest()[:10]}", "path_rel": f"uploads/{fn}", "edit_state": {}, "face_mask": {}}
                    return Image.open(photos.variant(fake, "thumb")).convert("RGB")
                d = docs.get(pid)
                return Image.open(photos.variant(d, "rendered")).convert("RGB") if d else None
            except Exception:
                return None
        W, H = FORMATS[a["format"]]["px"]
        out = io.BytesIO()
        render_png(page, W // 2, H // 2, loader, export=False).save(out, "JPEG", quality=80)
        return Response(content=out.getvalue(), media_type="image/jpeg")

    return r
