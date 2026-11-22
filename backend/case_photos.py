"""Patient Photograph section — labelled photos per phase & tab (spec v1.4, M0–M2).

Collections
  photo_protocol_items     Implanr standard (scope=implanr) + institution additions (scope=institution)
  photo_protocol_settings  {item_key, require, hidden}   (single-institution app ⇒ global)
  photo_tab_settings       {tab_key, display_name, order, updated_by, updated_at}
  case_photos              one document per photograph (see spec §5.2)
  photo_consents           per-case photography consent scopes

Files: new uploads are stored EXIF-stripped under uploads/case_photos/. Legacy
photos (Phase-1 intra-oral list, Phase-4 prosthesis photos, ImplantLens steps)
are referenced in place. Derived variants (thumb/display/rendered) are cached
under uploads/case_photos/derived/.
"""
import hashlib
import re
import uuid
from datetime import datetime
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from photo_protocol_seed import (TAB_DEFAULTS, TABS)
from photo_protocol_modules import (NOT_AVAILABLE_REASONS, admin_catalogue)
from case_photos_service import (PhotoService, ADMIN_ROLES, now_utc, oid)


class PhotoPatch(BaseModel):
    label_text: Optional[str] = Field(None, max_length=80)
    protocol_key: Optional[str] = Field(None, max_length=80)   # "" clears
    view: Optional[str] = Field(None, max_length=30)
    tab: Optional[str] = Field(None, max_length=10)
    is_key: Optional[bool] = None
    captured_at: Optional[str] = Field(None, max_length=40)
    recall_visit_id: Optional[str] = Field(None, max_length=40)
    edit_state: Optional[Dict[str, Any]] = None
    face_mask: Optional[Dict[str, Any]] = None
    accept_suggestion: Optional[bool] = None


class RemoveBody(BaseModel):
    reason: str = Field(..., min_length=2, max_length=300)


class TabRename(BaseModel):
    display_name: Optional[str] = Field(None, max_length=40)  # None ⇒ reset to default


class TabOrder(BaseModel):
    order: List[str]


class CaseOptions(BaseModel):
    flapless: Optional[bool] = None
    approach: Optional[str] = Field(None, max_length=10)
    provisional: Optional[bool] = None
    socket: Optional[bool] = None


class ProtocolSetting(BaseModel):
    require: Optional[bool] = None
    hidden: Optional[bool] = None


class InstitutionItem(BaseModel):
    phase: int = Field(..., ge=1, le=5)
    tab: str
    label: str = Field(..., min_length=2, max_length=80)
    view: str
    required: bool = False
    after_key: Optional[str] = None     # place after this item (sequence+5)
    capture_hint: Optional[str] = Field(None, max_length=200)


class ConsentBody(BaseModel):
    scope_teaching: bool = False
    scope_publication: bool = False
    scope_social_media: bool = False
    identifiable_face_allowed: bool = False
    method: str = Field("paper_scan", max_length=20)
    note: Optional[str] = Field(None, max_length=300)
    withdraw: bool = False



def build_router(db, get_current_user, user_from_token: Callable, log_access: Callable, uploads_dir: Path):
    svc = PhotoService(db, uploads_dir, log_access)
    r = APIRouter(tags=["patient-photographs"])

    async def audit(action, user, resource_id, extra=None):
        await log_access(action=action, resource_type="case_photo", resource_id=resource_id, user=user, extra=extra or {})

    # ── config (personal tab names & order, D14/D15) ──
    @r.get("/photo-config")
    async def get_config(current_user: dict = Depends(get_current_user)):
        return await svc.config(current_user)

    @r.put("/photo-config/tabs/{tab_key}")
    async def rename_tab(tab_key: str, body: TabRename, current_user: dict = Depends(get_current_user)):
        if tab_key not in TABS:
            raise HTTPException(status_code=404, detail="Unknown tab")
        name = (body.display_name or "").strip()[:40] or None
        if name:
            others = {t["name"].casefold() for t in await svc.tab_config(current_user) if t["key"] != tab_key}
            if name.casefold() in others:
                raise HTTPException(status_code=400, detail="You already use this name for another tab")
        await db.user_tab_prefs.update_one({"user_id": current_user["_id"], "tab_key": tab_key},
                                           {"$set": {"display_name": name, "updated_at": now_utc()}}, upsert=True)
        return await svc.config(current_user)

    @r.put("/photo-config/tab-order")
    async def reorder_tabs(body: TabOrder, current_user: dict = Depends(get_current_user)):
        if sorted(body.order) != sorted(TABS):
            raise HTTPException(status_code=400, detail="Order must contain every tab exactly once")
        for n, key in enumerate(body.order, 1):
            await db.user_tab_prefs.update_one({"user_id": current_user["_id"], "tab_key": key},
                                               {"$set": {"position": n, "updated_at": now_utc()}}, upsert=True)
        return await svc.config(current_user)

    @r.delete("/photo-config/tabs")
    async def reset_tabs(current_user: dict = Depends(get_current_user)):
        await db.user_tab_prefs.delete_many({"user_id": current_user["_id"]})
        return await svc.config(current_user)

    @r.get("/photo-protocol/reasons")
    async def not_available_reasons(current_user: dict = Depends(get_current_user)):
        return {"reasons": NOT_AVAILABLE_REASONS}

    @r.put("/procedures/{procedure_id}/photo-options")
    async def set_case_options(procedure_id: str, body: CaseOptions, current_user: dict = Depends(get_current_user)):
        proc = await svc.load_proc(procedure_id, current_user)
        if not svc.can_edit(proc, current_user):
            raise HTTPException(status_code=403, detail="Read-only access")
        opts = svc.case_options(proc)
        for k, v in body.model_dump(exclude_none=True).items():
            if k == "approach" and v not in ("lateral", "crestal"):
                raise HTTPException(status_code=400, detail="Approach must be lateral or crestal")
            opts[k] = v
        await db.procedures.update_one({"_id": proc["_id"]}, {"$set": {"photo_options": opts}})
        await audit("photo.case_options", current_user, procedure_id, opts)
        return {"case_options": opts}

    # ── protocol ──
    @r.get("/photo-protocol")
    async def get_protocol(phase: Optional[int] = Query(None), procedure_id: Optional[str] = Query(None),
                           current_user: dict = Depends(get_current_user)):
        settings = {x["item_key"]: x async for x in db.photo_protocol_settings.find({})}
        full = []
        seen = set()
        for it in admin_catalogue():
            if (phase and it["phase"] != phase) or it["key"] in seen:
                continue
            seen.add(it["key"])
            x = settings.get(it["key"]) or {}
            full.append({**it, "required": bool(it["implanr_required"] or x.get("require")), "hidden": bool(x.get("hidden"))})
        async for it in db.photo_protocol_items.find({"active": True, "scope": "institution"}):
            if phase and it["phase"] != phase:
                continue
            full.append({"key": it["key"], "scope": "institution", "phase": it["phase"], "tab": it["tab"], "sequence": it["sequence"],
                         "label": it["label"], "view": it["view"], "implanr_required": False, "required": bool(it["required"]),
                         "hidden": False, "capture_hint": it.get("capture_hint") or "", "module": "INST", "module_title": "Institution protocol"})
        full.sort(key=lambda i: (i["phase"], i["tab"], i["module"] != "CORE", i["module"], i["label"]))
        effective = []
        if procedure_id:
            proc = await svc.load_proc(procedure_id, current_user)
            effective = await svc.effective_protocol(phase, proc)
        return {"effective": effective, "all": full, "can_edit": current_user.get("role") in ADMIN_ROLES}

    @r.put("/photo-protocol/settings/{key}")
    async def set_protocol_setting(key: str, body: ProtocolSetting, current_user: dict = Depends(get_current_user)):
        if current_user.get("role") not in ADMIN_ROLES:
            raise HTTPException(status_code=403, detail="Only the institution admin can edit the protocol")
        it = await db.photo_protocol_items.find_one({"key": key, "active": True}) or next(
            ({**c, "required": c["implanr_required"]} for c in admin_catalogue() if c["key"] == key), None)
        if not it:
            raise HTTPException(status_code=404, detail="Unknown protocol label")
        upd: Dict[str, Any] = {}
        if body.require is not None:
            if it["scope"] == "implanr" and it["required"] and body.require is False:
                raise HTTPException(status_code=400, detail="Implanr-required labels cannot be un-required")
            if it["scope"] == "institution":
                await db.photo_protocol_items.update_one({"key": key}, {"$set": {"required": body.require}})
            else:
                upd["require"] = body.require
        if body.hidden is not None:
            if it["required"] and body.hidden:
                raise HTTPException(status_code=400, detail="Required labels cannot be hidden")
            upd["hidden"] = body.hidden
        if upd:
            await db.photo_protocol_settings.update_one({"item_key": key}, {"$set": upd}, upsert=True)
        await audit("photo.protocol_setting", current_user, key, {**upd})
        return {"ok": True}

    @r.post("/photo-protocol/items")
    async def add_institution_item(body: InstitutionItem, current_user: dict = Depends(get_current_user)):
        if current_user.get("role") not in ADMIN_ROLES:
            raise HTTPException(status_code=403, detail="Only the institution admin can edit the protocol")
        if body.tab not in TABS or body.view not in TAB_DEFAULTS[body.tab]["allowed_views"]:
            raise HTTPException(status_code=400, detail="View must belong to the chosen tab")
        seq = 5
        if body.after_key:
            after = await db.photo_protocol_items.find_one({"key": body.after_key})
            if after:
                seq = after["sequence"] + 5
        else:
            last = await db.photo_protocol_items.find_one({"phase": body.phase, "tab": body.tab}, sort=[("sequence", -1)])
            seq = (last["sequence"] + 10) if last else 10
        key = f"inst_{body.phase}_{body.tab}_{re.sub(r'[^a-z0-9]+', '_', body.label.lower()).strip('_')[:30]}_{uuid.uuid4().hex[:4]}"
        await db.photo_protocol_items.insert_one({"key": key, "scope": "institution", "phase": body.phase, "tab": body.tab,
                                                  "sequence": seq, "label": body.label.strip(), "view": body.view,
                                                  "required": body.required, "per_visit": body.phase == 5 and body.required,
                                                  "capture_hint": body.capture_hint or "", "synonyms": [], "active": True,
                                                  "created_by": current_user["_id"], "created_at": now_utc()})
        await audit("photo.protocol_item_added", current_user, key, {"label": body.label})
        return {"ok": True, "key": key}

    @r.delete("/photo-protocol/items/{key}")
    async def remove_institution_item(key: str, current_user: dict = Depends(get_current_user)):
        if current_user.get("role") not in ADMIN_ROLES:
            raise HTTPException(status_code=403, detail="Only the institution admin can edit the protocol")
        res = await db.photo_protocol_items.update_one({"key": key, "scope": "institution"}, {"$set": {"active": False}})
        if not res.matched_count:
            raise HTTPException(status_code=400, detail="Only institution labels can be removed")
        await audit("photo.protocol_item_removed", current_user, key)
        return {"ok": True}

    # ── section ──
    @r.get("/procedures/{procedure_id}/photo-section")
    async def get_section(procedure_id: str, phase: int = Query(..., ge=1, le=5), visit_id: Optional[str] = Query(None),
                          current_user: dict = Depends(get_current_user)):
        proc = await svc.load_proc(procedure_id, current_user)
        data = await svc.section(proc, phase, visit_id, current_user)
        data["can_edit"] = svc.can_edit(proc, current_user)
        return data

    @r.get("/procedures/{procedure_id}/photo-section/summary")
    async def get_summary(procedure_id: str, current_user: dict = Depends(get_current_user)):
        proc = await svc.load_proc(procedure_id, current_user)
        return await svc.summary(proc)

    # ── photos ──
    @r.post("/procedures/{procedure_id}/photos")
    async def upload_photo(procedure_id: str, file: UploadFile = File(...), phase: int = Form(...), tab: str = Form(...),
                           label_text: Optional[str] = Form(None), protocol_key: Optional[str] = Form(None),
                           view: Optional[str] = Form(None), recall_visit_id: Optional[str] = Form(None),
                           source: str = Form("device_gallery"), current_user: dict = Depends(get_current_user)):
        proc = await svc.load_proc(procedure_id, current_user)
        if not svc.can_edit(proc, current_user):
            raise HTTPException(status_code=403, detail="You cannot add photographs to this case")
        if tab not in TABS or not 1 <= phase <= 5:
            raise HTTPException(status_code=400, detail="Invalid phase or tab")
        if phase == 5 and not recall_visit_id:
            raise HTTPException(status_code=400, detail="Choose the recall visit for Phase 5 photographs")
        await svc.ensure_migrated(proc)
        saved = await svc.save_upload(await file.read(), file.filename or "photo.jpg")
        dup = await db.case_photos.find_one({"procedure_id": procedure_id, "sha256": saved["sha256"], "status": "active"})
        doc = {"procedure_id": procedure_id, "phase": phase, "tab": tab, "path_rel": saved["path_rel"], "obj_path": saved.get("obj_path"), "sha256": saved["sha256"],
               "original_name": file.filename, "content_type": "image/jpeg", "source": source, "status": "active",
               "is_key": False, "edit_state": {}, "face_mask": {}, "recall_visit_id": recall_visit_id,
               "captured_at": saved["captured_at"] or now_utc(), "created_at": now_utc(),
               "uploaded_by": current_user["_id"], "uploaded_by_name": current_user.get("name"),
               "width": saved["width"], "height": saved["height"]}
        item = next((i for i in await svc.effective_protocol(phase, proc) if i["key"] == protocol_key), None) if protocol_key else None
        if protocol_key and not item:
            raise HTTPException(status_code=400, detail="Unknown protocol label")
        if item:
            if item["tab"] != tab or item["phase"] != phase:
                raise HTTPException(status_code=400, detail="That label belongs to another phase or tab")
            doc.update({"protocol_key": item["key"], "label_text": item["label"], "label_source": "protocol", "view": item["view"]})
        elif label_text and label_text.strip():
            v = view if view in TAB_DEFAULTS[tab]["allowed_views"] else TAB_DEFAULTS[tab]["default_view"]
            doc.update({"protocol_key": None, "label_text": label_text.strip()[:80], "label_source": "own", "view": v})
        else:
            doc.update({"protocol_key": None, "label_text": "", "label_source": "none", "view": TAB_DEFAULTS[tab]["default_view"]})
        res = await db.case_photos.insert_one(doc)
        doc["_id"] = res.inserted_id
        await audit("photo.uploaded", current_user, str(res.inserted_id), {"procedure_id": procedure_id, "phase": phase, "tab": tab, "label": doc["label_text"]})
        return {"photo": svc.public_photo(doc), "duplicate_of": str(dup["_id"]) if dup else None}

    @r.patch("/procedures/{procedure_id}/photos/{photo_id}")
    async def patch_photo(procedure_id: str, photo_id: str, body: PhotoPatch, current_user: dict = Depends(get_current_user)):
        proc = await svc.load_proc(procedure_id, current_user)
        if not svc.can_edit(proc, current_user):
            raise HTTPException(status_code=403, detail="Read-only access")
        doc = await db.case_photos.find_one({"_id": oid(photo_id), "procedure_id": procedure_id, "status": "active"})
        if not doc:
            raise HTTPException(status_code=404, detail="Photograph not found")
        upd: Dict[str, Any] = {}
        changes: Dict[str, Any] = {}
        tab = doc["tab"]
        if body.tab and body.tab != doc["tab"]:
            if body.tab not in TABS:
                raise HTTPException(status_code=400, detail="Unknown tab")
            tab = body.tab
            upd["tab"] = tab
            changes["tab"] = {"old": doc["tab"], "new": tab}
            # BR-04: moving tabs clears protocol label (unless same label exists there) and key flag
            case_items = await svc.effective_protocol(doc["phase"], proc)
            same = next((i for i in case_items if i["tab"] == tab and i["label"] == doc.get("label_text")), None)
            if same:
                upd.update({"protocol_key": same["key"], "label_source": "protocol", "view": same["view"]})
            else:
                upd.update({"protocol_key": None, "label_text": "", "label_source": "none", "view": TAB_DEFAULTS[tab]["default_view"],
                            "suggested_key": None})
            upd["is_key"] = False
        key = body.protocol_key
        if body.accept_suggestion and doc.get("suggested_key"):
            key = doc["suggested_key"]
        if key is not None:
            if key == "":
                if body.label_text is None:
                    upd.update({"protocol_key": None, "label_source": "none", "label_text": ""})
            else:
                item = next((i for i in await svc.effective_protocol(doc["phase"], proc) if i["key"] == key), None)
                if not item or item["tab"] != tab or item["phase"] != doc["phase"]:
                    raise HTTPException(status_code=400, detail="That label does not belong to this phase and tab")
                upd.update({"protocol_key": key, "label_text": item["label"], "label_source": "protocol", "view": item["view"],
                            "suggested_key": None})
                changes["label"] = {"old": doc.get("label_text"), "new": item["label"]}
        if body.label_text is not None and (key is None or key == ""):
            txt = body.label_text.strip()[:80]
            upd.update({"protocol_key": None, "label_text": txt, "label_source": "own" if txt else "none", "suggested_key": None})
            changes["label"] = {"old": doc.get("label_text"), "new": txt}
        if body.view and body.view in TAB_DEFAULTS[tab]["allowed_views"] and not upd.get("protocol_key", doc.get("protocol_key")):
            upd["view"] = body.view
        if body.is_key is not None and "tab" not in upd:  # BR-04: a moved photo never carries its key mark
            if body.is_key:
                await db.case_photos.update_many({"procedure_id": procedure_id, "phase": doc["phase"], "tab": tab,
                                                  "recall_visit_id": doc.get("recall_visit_id")}, {"$set": {"is_key": False}})
            upd["is_key"] = body.is_key
            changes["is_key"] = body.is_key
        if body.captured_at:
            try:
                upd["captured_at"] = datetime.fromisoformat(body.captured_at.replace("Z", "+00:00"))
                changes["captured_at"] = {"old": str(doc.get("captured_at")), "new": body.captured_at}
            except ValueError:
                raise HTTPException(status_code=400, detail="Invalid date")
        if body.recall_visit_id is not None:
            upd["recall_visit_id"] = body.recall_visit_id or None
        if body.edit_state is not None:
            upd["edit_state"] = svc.clean_edit_state(body.edit_state)
            changes["edit_state"] = upd["edit_state"]
        if body.face_mask is not None:
            rects = [{"x": float(x["x"]), "y": float(x["y"]), "w": float(x["w"]), "h": float(x["h"])} for x in (body.face_mask.get("rects") or [])]
            upd["face_mask"] = {"rects": rects, "auto_detected": False, "confirmed_by": current_user["_id"], "confirmed_at": now_utc()}
            changes["face_mask"] = len(rects)
        if not upd:
            return {"photo": svc.public_photo(doc)}
        upd["updated_at"] = now_utc()
        await db.case_photos.update_one({"_id": doc["_id"]}, {"$set": upd})
        doc.update(upd)
        await audit("photo.updated", current_user, photo_id, {"procedure_id": procedure_id, **changes})
        return {"photo": svc.public_photo(doc)}

    @r.post("/procedures/{procedure_id}/photos/{photo_id}/remove")
    async def remove_photo(procedure_id: str, photo_id: str, body: RemoveBody, current_user: dict = Depends(get_current_user)):
        proc = await svc.load_proc(procedure_id, current_user)
        if not svc.can_edit(proc, current_user):
            raise HTTPException(status_code=403, detail="Read-only access")
        doc = await db.case_photos.find_one({"_id": oid(photo_id), "procedure_id": procedure_id, "status": "active"})
        if not doc:
            raise HTTPException(status_code=404, detail="Photograph not found")
        if current_user.get("role") == "student" and doc.get("uploaded_by") not in (None, current_user["_id"]):
            raise HTTPException(status_code=403, detail="Students can remove only their own photographs")
        await db.case_photos.update_one({"_id": doc["_id"]}, {"$set": {"status": "removed", "removed_reason": body.reason,
                                                                        "removed_by": current_user["_id"], "removed_at": now_utc(), "is_key": False}})
        await audit("photo.removed", current_user, photo_id, {"procedure_id": procedure_id, "reason": body.reason, "label": doc.get("label_text")})
        return {"ok": True}

    # ── files ──
    async def _user_or_token(current_user, token):
        user = current_user
        if not user and token:
            user = await user_from_token(token)
        if not user:
            raise HTTPException(status_code=401, detail="Authentication required")
        return user

    @r.get("/case-photos/{photo_id}/file")
    async def photo_file(photo_id: str, variant: str = Query("display"), token: Optional[str] = Query(None),
                         current_user: Optional[dict] = Depends(get_current_user_optional_factory(user_from_token))):
        user = await _user_or_token(current_user, token)
        doc = await db.case_photos.find_one({"_id": oid(photo_id)})
        if not doc:
            raise HTTPException(status_code=404, detail="Photograph not found")
        await svc.load_proc(doc["procedure_id"], user)
        if variant not in ("thumb", "display", "rendered"):
            variant = "display"
        from starlette.concurrency import run_in_threadpool
        return FileResponse(str(await run_in_threadpool(svc.variant, doc, variant)), media_type="image/jpeg")

    @r.get("/case-photos/mirror/{procedure_id}/{filename}")
    async def mirror_file(procedure_id: str, filename: str, variant: str = Query("display"), token: Optional[str] = Query(None),
                          current_user: Optional[dict] = Depends(get_current_user_optional_factory(user_from_token))):
        user = await _user_or_token(current_user, token)
        proc = await svc.load_proc(procedure_id, user)
        if not svc.mirror_allowed(proc, filename):
            raise HTTPException(status_code=404, detail="File not associated with this case")
        path = (uploads_dir / filename)
        if not path.exists():
            raise HTTPException(status_code=404, detail="File not found")
        fake = {"_id": f"m_{hashlib.sha1(filename.encode()).hexdigest()[:10]}", "path_rel": f"uploads/{filename}", "edit_state": {}, "face_mask": {}}
        try:
            return FileResponse(str(svc.variant(fake, "thumb" if variant == "thumb" else "display")), media_type="image/jpeg")
        except Exception:
            return FileResponse(str(path))

    # ── consent ──
    @r.put("/procedures/{procedure_id}/photo-consent")
    async def set_consent(procedure_id: str, body: ConsentBody, current_user: dict = Depends(get_current_user)):
        proc = await svc.load_proc(procedure_id, current_user)
        if not svc.can_edit(proc, current_user):
            raise HTTPException(status_code=403, detail="Read-only access")
        if body.withdraw:
            await db.photo_consents.update_many({"procedure_id": procedure_id, "withdrawn_at": None},
                                                {"$set": {"withdrawn_at": now_utc(), "withdrawn_by": current_user["_id"], "withdrawal_note": body.note}})
            await audit("photo.consent_withdrawn", current_user, procedure_id, {"note": body.note})
            return {"consent": None}
        await db.photo_consents.update_many({"procedure_id": procedure_id, "withdrawn_at": None},
                                            {"$set": {"superseded_at": now_utc(), "withdrawn_at": now_utc(), "superseded": True}})
        doc = {"procedure_id": procedure_id, "patient_id": proc.get("patient_id"), "scope_clinical_record": True,
               "scope_teaching": body.scope_teaching, "scope_publication": body.scope_publication,
               "scope_social_media": body.scope_social_media, "identifiable_face_allowed": body.identifiable_face_allowed,
               "method": body.method, "note": body.note, "captured_by": current_user["_id"],
               "captured_by_name": current_user.get("name"), "captured_at": now_utc(), "withdrawn_at": None}
        res = await db.photo_consents.insert_one(doc)
        doc["_id"] = res.inserted_id
        await audit("photo.consent_captured", current_user, procedure_id,
                    {k: doc[k] for k in ("scope_teaching", "scope_publication", "scope_social_media", "identifiable_face_allowed")})
        return {"consent": svc.public_consent(doc)}

    r.state_service = svc  # type: ignore[attr-defined]
    return r, svc


def get_current_user_optional_factory(user_from_token: Callable):
    """Optional bearer auth for <Image> URLs that pass ?token=."""
    from fastapi import Request

    async def dep(request: Request):
        auth = request.headers.get("authorization") or ""
        if auth.lower().startswith("bearer "):
            return await user_from_token(auth[7:])
        return None
    return dep
