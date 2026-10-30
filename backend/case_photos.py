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
import io
import json
import re
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional

from bson import ObjectId
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse, Response
from PIL import Image, ImageDraw, ImageOps
from pydantic import BaseModel, Field

from photo_protocol_seed import (IMPLANTLENS_STEP_MAP, SECTION_TITLE, TAB_DEFAULTS, TABS, VIEW_LABELS)
from photo_protocol_modules import (NOT_AVAILABLE_REASONS, admin_catalogue, default_options, resolve_case_protocol)

try:  # HEIC support
    from pillow_heif import register_heif_opener
    register_heif_opener()
except Exception:  # pragma: no cover
    pass

ADMIN_ROLES = {"implant_incharge", "administrator"}
EDIT_ROLES = {"student", "supervisor", "implant_incharge", "administrator"}
IMAGE_EXT = {".jpg", ".jpeg", ".png", ".heic", ".heif", ".webp"}
MAX_PHOTO_BYTES = 25 * 1024 * 1024

# Procedure status ladder → which phases are signed off.
_STATUS_RANK = {
    "draft": 0, "pending_phase1": 0, "rejected": 0,
    "phase1_approved": 1, "pending_phase2": 1,
    "phase2_approved": 2, "pending_stage2_surgical": 2,
    "stage2_surgical_approved": 3, "pending_stage2_prosthetic": 3, "stage2_prosthetic_step1_approved": 3,
    "pending_final_delivery": 3,
    "completed": 4, "pending_end_treatment_supervisor": 4, "pending_end_treatment_incharge": 4, "treatment_ended": 4,
}


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def phase_state(proc: Dict[str, Any]) -> Dict[str, Any]:
    rank = _STATUS_RANK.get(proc.get("status") or "", 0)
    return {"signed_off": [p for p in range(1, 5) if rank >= p], "phase_reached": min(rank + 1, 5),
            "phase4_signed_off": rank >= 4}


def normalise_label(s: str) -> str:
    s = (s or "").casefold().strip()
    s = re.sub(r"\b\d{2}(\s*[–-]\s*\d{2})?\b", "", s)  # site-agnostic: drop FDI numbers
    s = re.sub(r"\b(implant site|labial|buccal|buccal/labial|maxillary|mandibular|right|left|right and left)\b", "", s)
    s = re.sub(r"[–—\-_/]+", " ", s)
    s = re.sub(r"[^\w\s]", "", s)
    return re.sub(r"\s+", " ", s).strip()


def _token_overlap(a: str, b: str) -> float:
    ta, tb = set(a.split()), set(b.split())
    if not ta or not tb:
        return 0.0
    return len(ta & tb) / max(len(ta), len(tb))


def oid(s: str) -> ObjectId:
    try:
        return ObjectId(s)
    except Exception:
        raise HTTPException(status_code=404, detail="Not found")


# ─────────────────────────── image helpers ───────────────────────────
def _open_image(path: Path) -> Image.Image:
    img = Image.open(path)
    img = ImageOps.exif_transpose(img)
    return img.convert("RGB")


def apply_edits(img: Image.Image, edit_state: Optional[Dict[str, Any]]) -> Image.Image:
    es = edit_state or {}
    crop = es.get("crop")
    if crop and all(k in crop for k in ("x", "y", "w", "h")) and crop["w"] > 0.05 and crop["h"] > 0.05:
        W, H = img.size
        box = (int(crop["x"] * W), int(crop["y"] * H), int((crop["x"] + crop["w"]) * W), int((crop["y"] + crop["h"]) * H))
        img = img.crop(box)
    rot = int(es.get("rotation") or 0) % 360
    if rot:
        img = img.rotate(-rot, expand=True)
    if es.get("mirror"):
        img = ImageOps.mirror(img)
    return img


def apply_mask(img: Image.Image, face_mask: Optional[Dict[str, Any]]) -> Image.Image:
    rects = (face_mask or {}).get("rects") or []
    if not rects:
        return img
    d = ImageDraw.Draw(img)
    W, H = img.size
    for r in rects:
        d.rectangle([r["x"] * W, r["y"] * H, (r["x"] + r["w"]) * W, (r["y"] + r["h"]) * H], fill=(10, 10, 10))
    return img


def fit_long_edge(img: Image.Image, long_edge: int) -> Image.Image:
    W, H = img.size
    if max(W, H) <= long_edge:
        return img
    scale = long_edge / max(W, H)
    return img.resize((max(1, int(W * scale)), max(1, int(H * scale))), Image.LANCZOS)


def _exif_datetime(path: Path) -> Optional[datetime]:
    try:
        exif = Image.open(path).getexif()
        raw = exif.get(36867) or exif.get(306)  # DateTimeOriginal / DateTime
        if raw:
            return datetime.strptime(str(raw)[:19], "%Y:%m:%d %H:%M:%S").replace(tzinfo=timezone.utc)
    except Exception:
        pass
    return None


# ───────────────────────────── models ─────────────────────────────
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


# ═══════════════════════════ service ═══════════════════════════
class PhotoService:
    def __init__(self, db, uploads_dir: Path, log_access: Callable):
        self.db = db
        self.uploads = uploads_dir
        self.store = uploads_dir / "case_photos"
        self.derived = self.store / "derived"
        self.store.mkdir(parents=True, exist_ok=True)
        self.derived.mkdir(parents=True, exist_ok=True)
        self.log_access = log_access

    # ── seed ──
    async def seed(self):
        # v1.6: Implanr items come from the module resolver; retire the flat v1.4 rows (institution items stay).
        await self.db.photo_protocol_items.update_many({"scope": "implanr"}, {"$set": {"active": False}})
        await self.db.case_photos.create_index([("procedure_id", 1), ("phase", 1), ("tab", 1)])
        await self.db.user_tab_prefs.create_index([("user_id", 1), ("tab_key", 1)], unique=True)

    # ── access ──
    async def load_proc(self, procedure_id: str, user: dict) -> Dict[str, Any]:
        proc = await self.db.procedures.find_one({"_id": oid(procedure_id)})
        if not proc:
            raise HTTPException(status_code=404, detail="Procedure not found")
        role, uid = user.get("role"), user.get("_id")
        if role == "student" and not (proc.get("student_id") == uid or uid in (proc.get("previous_students") or [])
                                      or proc.get("assistant_id") == uid or proc.get("created_by_id") == uid):
            raise HTTPException(status_code=403, detail="Access denied")
        if role == "supervisor" and proc.get("supervisor_id") != uid and proc.get("created_by_id") != uid:
            raise HTTPException(status_code=403, detail="Access denied")
        return proc

    @staticmethod
    def can_edit(proc: Dict[str, Any], user: dict) -> bool:
        role, uid = user.get("role"), user.get("_id")
        if role not in EDIT_ROLES:
            return False
        if role == "student":
            return proc.get("student_id") == uid or proc.get("created_by_id") == uid
        return True

    # ── configuration ──
    async def tab_config(self, user: Optional[dict] = None) -> List[Dict[str, Any]]:
        """D14/D15 — names and order are personal (UserTabPreference); defaults for everyone else."""
        prefs = {}
        if user:
            prefs = {p["tab_key"]: p async for p in self.db.user_tab_prefs.find({"user_id": user["_id"]})}
        out = []
        for key in TABS:
            d, p = TAB_DEFAULTS[key], prefs.get(key) or {}
            out.append({"key": key, "default_name": d["display_name"], "name": p.get("display_name") or d["display_name"],
                        "order": p.get("position") or d["order"], "default_order": d["order"], "allowed_views": d["allowed_views"],
                        "default_view": d["default_view"], "personalised": bool(p.get("display_name") or p.get("position"))})
        out.sort(key=lambda t: (t["order"], t["default_order"]))
        return out

    async def config(self, user: Optional[dict] = None) -> Dict[str, Any]:
        return {"section_title": SECTION_TITLE, "tabs": await self.tab_config(user), "views": VIEW_LABELS}

    # ── case options (flapless / approach / provisional) ──
    @staticmethod
    def case_options(proc: Dict[str, Any]) -> Dict[str, Any]:
        return {**default_options(proc), **(proc.get("photo_options") or {})}

    # ── protocol ──
    async def effective_protocol(self, phase: Optional[int] = None, proc: Optional[Dict[str, Any]] = None) -> List[Dict[str, Any]]:
        """§6.1 — module items rendered for the case ∪ institution items, with institution settings applied."""
        settings = {s["item_key"]: s async for s in self.db.photo_protocol_settings.find({})}
        out: List[Dict[str, Any]] = []
        if proc is not None:
            resolved = resolve_case_protocol(proc, self.case_options(proc))
            for it in resolved["items"]:
                if phase and it["phase"] != phase:
                    continue
                s = settings.get(it["base_key"]) or {}
                if not it["required"] and s.get("hidden"):
                    continue
                out.append({**it, "required": bool(it["required"] or s.get("require")),
                            "source": "Implanr standard" if it["required"] else ("Institution protocol" if s.get("require") else "Implanr optional")})
        q: Dict[str, Any] = {"active": True, "scope": "institution"}
        if phase:
            q["phase"] = phase
        async for it in self.db.photo_protocol_items.find(q):
            out.append({"key": it["key"], "base_key": it["key"], "scope": "institution", "phase": it["phase"], "tab": it["tab"],
                        "sequence": it["sequence"], "label": it["label"], "view": it["view"], "required": bool(it["required"]),
                        "per_visit": it["phase"] == 5, "visit_rule": "every_visit" if it["phase"] == 5 else None,
                        "capture_hint": it.get("capture_hint") or "", "synonyms": it.get("synonyms") or [],
                        "module": "INST", "module_title": "Institution protocol", "source": "Institution protocol"})
        out.sort(key=lambda i: (i["phase"], i["tab"], i["sequence"], i["label"]))
        return out

    async def remap_photos(self, proc: Dict[str, Any], items: List[Dict[str, Any]]):
        """BR-20 — exact (normalised, site-agnostic) label/synonym matches re-point photos at the case protocol."""
        keys = {i["key"] for i in items}
        pid = str(proc["_id"])
        async for d in self.db.case_photos.find({"procedure_id": pid, "status": "active"}):
            if d.get("protocol_key") in keys:
                continue
            label = d.get("label_text") or ""
            if not label:
                continue
            exact, sugg = self.match_label(label, items, d["phase"], d["tab"])
            if exact:
                await self.db.case_photos.update_one({"_id": d["_id"]}, {"$set": {"protocol_key": exact["key"], "label_text": exact["label"],
                                                                                   "label_source": "protocol", "view": exact["view"], "suggested_key": None,
                                                                                   "remapped_from": label}})
            elif d.get("protocol_key") or sugg:
                await self.db.case_photos.update_one({"_id": d["_id"]}, {"$set": {"protocol_key": None, "label_source": "legacy_unmapped",
                                                                                   "suggested_key": sugg["key"] if sugg else None}})

    # ── legacy mapping ──
    @staticmethod
    def match_label(label: str, items: List[Dict[str, Any]], phase: int, tab: Optional[str]):
        """Returns (exact_item | None, suggested_item | None)."""
        n = normalise_label(label)
        if not n:
            return None, None
        cands = [i for i in items if i["phase"] == phase and (tab is None or i["tab"] == tab)]
        for i in cands:
            if n == normalise_label(i["label"]) or n in {normalise_label(s) for s in i["synonyms"]}:
                return i, None
        best, score = None, 0.0
        for i in cands:
            sc = max([_token_overlap(n, normalise_label(i["label"]))] + [_token_overlap(n, normalise_label(s)) for s in i["synonyms"]])
            if sc > score:
                best, score = i, sc
        return None, (best if score >= 0.6 else None)

    # ── migration (idempotent, per procedure) ──
    async def ensure_migrated(self, proc: Dict[str, Any]):
        if proc.get("photo_section_migrated_v1"):
            return
        pid = str(proc["_id"])
        items = await self.effective_protocol(None, proc)
        docs: List[Dict[str, Any]] = []

        def mk(phase, tab, label, path_rel, original_name, content_type, legacy_ref, view=None, protocol=None, suggested=None, uploaded_at=None):
            d = {"procedure_id": pid, "phase": phase, "tab": tab, "label_text": label, "path_rel": path_rel,
                 "original_name": original_name, "content_type": content_type or "image/jpeg", "source": "legacy",
                 "legacy_ref": legacy_ref, "status": "active", "is_key": False, "edit_state": {}, "face_mask": {},
                 "recall_visit_id": None, "created_at": uploaded_at or proc.get("created_at") or now_utc(),
                 "captured_at": uploaded_at or proc.get("created_at") or now_utc(), "uploaded_by": proc.get("student_id")}
            if protocol:
                d.update({"protocol_key": protocol["key"], "label_source": "protocol", "view": protocol["view"],
                          "label_text": protocol["label"]})
            else:
                d.update({"protocol_key": None, "label_source": "legacy_unmapped" if label else "none",
                          "view": view or TAB_DEFAULTS[tab]["default_view"], "suggested_key": suggested["key"] if suggested else None})
            return d

        for idx, f in enumerate(proc.get("intraoral_photos") or []):
            if not f.get("filename"):
                continue
            label = f.get("label") or ""
            exact, sugg = self.match_label(label, items, 1, None)
            tab = exact["tab"] if exact else ("occ" if "occlusal" in label.lower() else "lat")
            docs.append(mk(1, tab, label, f"uploads/{f['filename']}", f.get("original_name") or f["filename"],
                           f.get("content_type"), f"intraoral_photos:{idx}", protocol=exact, suggested=sugg))
        p4 = proc.get("phase4_step2_prosthesis_photos") or (proc.get("phase4_step2_data") or {}).get("prosthesis_photos") or []
        for idx, f in enumerate(p4):
            if not f.get("filename"):
                continue
            label = f.get("label") or ""
            exact, sugg = self.match_label(label, items, 4, None)
            tab = exact["tab"] if exact else ("occ" if "occlusal" in label.lower() else "lat")
            docs.append(mk(4, tab, label, f"uploads/{f['filename']}", f.get("original_name") or f["filename"],
                           f.get("content_type"), f"prosthesis_photos:{idx}", protocol=exact, suggested=sugg))
        for step_id, recs in (proc.get("photos") or {}).items():
            m = IMPLANTLENS_STEP_MAP.get(step_id)
            if not m or not isinstance(recs, list):
                continue
            phase, tab, key = m
            prot = next((i for i in items if i["key"] == key), None) if key else None
            for r in recs:
                if not r.get("filename"):
                    continue
                label = prot["label"] if prot else step_id.replace("_", " ").title()
                ua = r.get("uploaded_at")
                if isinstance(ua, str):
                    try:
                        ua = datetime.fromisoformat(ua.replace("Z", "+00:00"))
                    except Exception:
                        ua = None
                docs.append(mk(phase, tab, label, f"uploads/photos/{r['filename']}", r.get("original_name") or r["filename"],
                               r.get("content_type"), f"implantlens:{step_id}:{r['filename']}", protocol=prot, uploaded_at=ua))
        if docs:
            await self.db.case_photos.insert_many(docs)
        await self.db.procedures.update_one({"_id": proc["_id"]}, {"$set": {"photo_section_migrated_v1": True}})
        proc["photo_section_migrated_v1"] = True

    # ── radiograph mirrors (read-only Tab 4 entries from existing uploads) ──
    @staticmethod
    def mirrors(proc: Dict[str, Any], phase: int) -> List[Dict[str, Any]]:
        out = []

        def add(f, key, label, view, date=None):
            fn = (f or {}).get("filename") if isinstance(f, dict) else f
            if not fn:
                return
            ct = (f.get("content_type") or "") if isinstance(f, dict) else ""
            if ct and not ct.startswith("image/"):
                return
            if not ct and Path(fn).suffix.lower() not in IMAGE_EXT:
                return
            out.append({"id": f"mirror:{fn}", "mirror": True, "filename": fn, "protocol_key": key, "label_text": label,
                        "view": view, "tab": "rad", "phase": phase, "captured_at": date or proc.get("created_at"),
                        "original_name": (f.get("original_name") if isinstance(f, dict) else fn) or fn})

        if phase == 1:
            for f in (proc.get("cbct_files") or []):
                add(f, None, "CBCT cross-section", "RAD_CBCT")
            if proc.get("cbct_file"):
                add({"filename": proc["cbct_file"], "content_type": proc.get("cbct_content_type"), "original_name": proc.get("cbct_original_name")},
                    None, "CBCT cross-section", "RAD_CBCT")
        elif phase == 2:
            p2 = proc.get("phase2_data") or {}
            for f in (p2.get("iopa_files") or []):
                add(f, None, "Post-op IOPA", "RAD_IOPA", proc.get("surgery_date"))
            add(p2.get("opg_file"), None, "Post-op OPG", "RAD_OPG", proc.get("surgery_date"))
        elif phase == 3:
            for f in ((proc.get("phase3_data") or {}).get("iopa_files") or []):
                add(f, None, "IOPA at second stage", "RAD_IOPA")
        elif phase == 4:
            p4 = proc.get("phase4_step2_data") or {}
            for tooth, f in (p4.get("iopa_uploads") or {}).items():
                add(f, None, "IOPA at delivery", "RAD_IOPA", proc.get("phase4_step2_done_date"))
            add(p4.get("opg_upload"), None, "OPG at crown delivery", "RAD_OPG", proc.get("phase4_step2_done_date"))
        return out

    @staticmethod
    def mirror_allowed(proc: Dict[str, Any], filename: str) -> bool:
        return any(m["filename"] == filename for ph in range(1, 5) for m in PhotoService.mirrors(proc, ph))

    # ── recall visits (Phase 5) ──
    @staticmethod
    def recall_visits(proc: Dict[str, Any]) -> List[Dict[str, Any]]:
        return [{"id": str(f.get("number")), "label": f.get("label") or f"Follow-up {f.get('number')}", "date": f.get("date"),
                 "status": f.get("status")} for f in (proc.get("followups") or []) if f.get("status") != "rejected"]

    # ── sequence + missing engines ──
    def public_photo(self, d: Dict[str, Any]) -> Dict[str, Any]:
        return {"id": str(d["_id"]), "phase": d["phase"], "tab": d["tab"], "label_text": d.get("label_text") or "",
                "protocol_key": d.get("protocol_key"), "label_source": d.get("label_source") or "none", "view": d.get("view"),
                "is_key": bool(d.get("is_key")), "captured_at": d.get("captured_at"), "created_at": d.get("created_at"),
                "edit_state": d.get("edit_state") or {}, "face_mask": d.get("face_mask") or {},
                "recall_visit_id": d.get("recall_visit_id"), "suggested_key": d.get("suggested_key"),
                "original_name": d.get("original_name"), "source": d.get("source"), "mirror": False}

    def arrange(self, photos: List[Dict[str, Any]], items: List[Dict[str, Any]], include_placeholders=True):
        """Spec §6.2 / §6.3 — returns ordered entries (photo | placeholder) and missing list."""
        by_key: Dict[str, List[Dict[str, Any]]] = {}
        others, unlabelled = [], []
        norm_index: Dict[str, str] = {}
        for i in items:
            norm_index.setdefault(normalise_label(i["label"]), i["key"])
            for syn in i.get("synonyms") or []:
                norm_index.setdefault(normalise_label(syn), i["key"])
        for p in photos:
            k = p.get("protocol_key")
            if (not k or not any(i["key"] == k for i in items)) and p.get("mirror"):
                k = norm_index.get(normalise_label(p.get("label_text") or ""))
                if k:
                    p["protocol_key"] = k
            if k and any(i["key"] == k for i in items):
                by_key.setdefault(k, []).append(p)
            elif p.get("label_text"):
                others.append(p)
            else:
                unlabelled.append(p)

        def dkey(p):
            return (str(p.get("captured_at") or ""), str(p.get("created_at") or ""))

        entries, missing, optional = [], [], []
        for it in items:
            have = sorted(by_key.get(it["key"], []), key=dkey)
            if have:
                for p in have:
                    entries.append({"type": "photo", "photo": p, "label": p.get("label_text") or it["label"], "required": it["required"]})
            elif it["required"]:
                ph = {"type": "placeholder", "protocol_key": it["key"], "label": it["label"], "view": it["view"],
                      "source": it["source"], "capture_hint": it["capture_hint"], "tab": it["tab"], "phase": it["phase"],
                      "module": it.get("module_title") or ""}
                missing.append(ph)
                if include_placeholders:
                    entries.append(ph)
            else:
                optional.append({"protocol_key": it["key"], "label": it["label"], "view": it["view"]})
        for p in sorted(others, key=dkey):
            entries.append({"type": "photo", "photo": p, "label": p.get("label_text"), "required": False})
        for p in sorted(unlabelled, key=dkey):
            entries.append({"type": "photo", "photo": p, "label": "", "required": False, "needs_label": True})
        for n, e in enumerate(entries, 1):
            e["number"] = n
        return entries, missing, optional

    async def phase_photos(self, proc: Dict[str, Any], phase: int) -> List[Dict[str, Any]]:
        docs = [self.public_photo(d) async for d in self.db.case_photos.find(
            {"procedure_id": str(proc["_id"]), "phase": phase, "status": "active"})]
        return docs + self.mirrors(proc, phase)

    @staticmethod
    def visit_items(items: List[Dict[str, Any]], proc: Dict[str, Any], visit: Optional[Dict[str, Any]]) -> List[Dict[str, Any]]:
        """Phase 5: 'annual' items are required only on visits ≥ 11 months after delivery."""
        from datetime import datetime as _dt
        delivered = proc.get("phase4_step2_done_date")
        annual_due = False
        try:
            if visit and visit.get("date") and delivered:
                annual_due = (_dt.fromisoformat(str(visit["date"])[:10]) - _dt.fromisoformat(str(delivered)[:10])).days >= 330
        except ValueError:
            annual_due = False
        out = []
        for i in items:
            if i.get("visit_rule") == "annual" and not annual_due:
                out.append({**i, "required": False, "source": "Annual recall"})
            else:
                out.append(i)
        return out

    async def section(self, proc: Dict[str, Any], phase: int, visit_id: Optional[str] = None, user: Optional[dict] = None) -> Dict[str, Any]:
        await self.ensure_migrated(proc)
        tabs = await self.tab_config(user)
        items = await self.effective_protocol(phase, proc)
        await self.remap_photos(proc, items)
        photos = await self.phase_photos(proc, phase)
        visits = self.recall_visits(proc) if phase == 5 else []
        if phase == 5:
            if visit_id is None and visits:
                visit_id = visits[-1]["id"]
            photos = [p for p in photos if (p.get("recall_visit_id") or None) == visit_id]
            items = self.visit_items(items, proc, next((v for v in visits if v["id"] == visit_id), None))
        out_tabs = []
        total_missing = 0
        for t in tabs:
            tp = [p for p in photos if p["tab"] == t["key"]]
            ti = [i for i in items if i["tab"] == t["key"]]
            entries, missing, optional = self.arrange(tp, ti)
            total_missing += len(missing)
            out_tabs.append({**t, "entries": entries, "missing": missing, "missing_count": len(missing),
                             "optional": optional, "photo_count": len(tp), "labels": ti})
        st = phase_state(proc)
        consent = await self.db.photo_consents.find_one({"procedure_id": str(proc["_id"]), "withdrawn_at": None}, sort=[("captured_at", -1)])
        return {"procedure_id": str(proc["_id"]), "phase": phase, "section_title": SECTION_TITLE, "tabs": out_tabs,
                "missing_count": total_missing, "signed_off": phase in st["signed_off"], "phase_reached": st["phase_reached"],
                "phase4_signed_off": st["phase4_signed_off"], "recall_visits": visits, "visit_id": visit_id,
                "consent": self.public_consent(consent), "views": VIEW_LABELS, "case_options": self.case_options(proc),
                "procedure_type": proc.get("implant_procedure_type"), "tooth_names": resolve_case_protocol(proc)["tooth_names"]}

    async def summary(self, proc: Dict[str, Any]) -> Dict[str, Any]:
        await self.ensure_migrated(proc)
        items = await self.effective_protocol(None, proc)
        await self.remap_photos(proc, items)
        st = phase_state(proc)
        phases = {}
        for ph in range(1, 6):
            photos = await self.phase_photos(proc, ph)
            if ph == 5:
                visits = self.recall_visits(proc)
                photos = [p for p in photos if visits and p.get("recall_visit_id") == visits[-1]["id"]]
                items = [i for i in items if i["phase"] != 5] + self.visit_items([i for i in items if i["phase"] == 5], proc, visits[-1] if visits else None)
            miss = 0
            for t in TABS:
                _, m, _ = self.arrange([p for p in photos if p["tab"] == t], [i for i in items if i["phase"] == ph and i["tab"] == t])
                miss += len(m)
            phases[str(ph)] = {"photo_count": len(photos), "missing_count": miss}
        return {"phases": phases, **st}

    # ── consent ──
    @staticmethod
    def public_consent(c: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
        if not c:
            return None
        return {"id": str(c["_id"]), "scope_clinical_record": True, "scope_teaching": bool(c.get("scope_teaching")),
                "scope_publication": bool(c.get("scope_publication")), "scope_social_media": bool(c.get("scope_social_media")),
                "identifiable_face_allowed": bool(c.get("identifiable_face_allowed")), "method": c.get("method"),
                "note": c.get("note"), "captured_by_name": c.get("captured_by_name"), "captured_at": c.get("captured_at")}

    # ── files ──
    def abs_path(self, doc: Dict[str, Any]) -> Path:
        return (self.uploads.parent / doc["path_rel"]).resolve()

    def variant(self, doc: Dict[str, Any], kind: str) -> Path:
        src = self.abs_path(doc)
        if not src.exists():
            raise HTTPException(status_code=404, detail="Photo file not found")
        sig = hashlib.sha1(json.dumps({"e": doc.get("edit_state") or {}, "m": doc.get("face_mask") or {} if kind == "rendered" else {},
                                       "k": kind, "mt": src.stat().st_mtime}, sort_keys=True, default=str).encode()).hexdigest()[:12]
        out = self.derived / f"{doc['_id']}_{kind}_{sig}.jpg"
        if out.exists():
            return out
        img = apply_edits(_open_image(src), doc.get("edit_state"))
        if kind == "rendered":
            img = apply_mask(img, doc.get("face_mask"))
        img = fit_long_edge(img, 480 if kind == "thumb" else 2560)
        img.save(out, "JPEG", quality=88 if kind == "thumb" else 92)
        return out

    async def save_upload(self, data: bytes, original_name: str) -> Dict[str, Any]:
        ext = Path(original_name or "photo.jpg").suffix.lower()
        if ext not in IMAGE_EXT:
            raise HTTPException(status_code=400, detail="Only JPEG, PNG, HEIC or WEBP photographs are accepted")
        if len(data) > MAX_PHOTO_BYTES:
            raise HTTPException(status_code=400, detail="Photograph exceeds 25 MB")
        tmp = self.store / f"tmp_{uuid.uuid4().hex}{ext}"
        tmp.write_bytes(data)
        captured = _exif_datetime(tmp)
        try:
            img = _open_image(tmp)  # EXIF orientation applied, all tags dropped (GPS/serial stripped)
        except Exception:
            tmp.unlink(missing_ok=True)
            raise HTTPException(status_code=400, detail="The file is not a readable image")
        name = f"{uuid.uuid4().hex}.jpg"
        img.save(self.store / name, "JPEG", quality=92)
        tmp.unlink(missing_ok=True)
        return {"path_rel": f"uploads/case_photos/{name}", "sha256": hashlib.sha256(data).hexdigest(),
                "captured_at": captured, "width": img.size[0], "height": img.size[1]}


# ═══════════════════════════ router ═══════════════════════════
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
        doc = {"procedure_id": procedure_id, "phase": phase, "tab": tab, "path_rel": saved["path_rel"], "sha256": saved["sha256"],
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
            upd["edit_state"] = {k: body.edit_state.get(k) for k in ("crop", "rotation", "mirror") if body.edit_state.get(k) is not None}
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
        return FileResponse(str(svc.variant(doc, variant)), media_type="image/jpeg")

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
