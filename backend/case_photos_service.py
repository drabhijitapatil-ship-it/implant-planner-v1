"""PhotoService — effective protocol, uploads, derived variants, consent, legacy migration (spec §5)."""
import hashlib
import json
import re
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional

from bson import ObjectId
from case_continuity import on_followup_team
from fastapi import HTTPException

from photo_protocol_seed import (IMPLANTLENS_STEP_MAP, SECTION_TITLE, TAB_DEFAULTS, TABS, VIEW_LABELS)
from photo_protocol_modules import (default_options, resolve_case_protocol)
from case_photos_images import _open_image, apply_edits, apply_mask, fit_long_edge, _exif_datetime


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
    assert_case_access = None  # set by server.py: the organisation check for one case

    async def load_proc(self, procedure_id: str, user: dict) -> Dict[str, Any]:
        proc = await self.db.procedures.find_one({"_id": oid(procedure_id)})
        if not proc:
            raise HTTPException(status_code=404, detail="Procedure not found")
        if self.assert_case_access:
            await self.assert_case_access(proc, user)
        role, uid = user.get("role"), user.get("_id")
        if role == "student" and not (proc.get("student_id") == uid or uid in (proc.get("previous_students") or [])
                                      or proc.get("assistant_id") == uid or proc.get("created_by_id") == uid
                                      or on_followup_team(proc, uid)):
            raise HTTPException(status_code=403, detail="Access denied")
        if role == "supervisor" and proc.get("supervisor_id") != uid and proc.get("created_by_id") != uid and not on_followup_team(proc, uid):
            raise HTTPException(status_code=403, detail="Access denied")
        return proc

    @staticmethod
    def can_edit(proc: Dict[str, Any], user: dict) -> bool:
        role, uid = user.get("role"), user.get("_id")
        if role not in EDIT_ROLES:
            return False
        if role == "student":
            return proc.get("student_id") == uid or proc.get("created_by_id") == uid or on_followup_team(proc, uid)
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
        """Bring photos stored on the case record into the photo section.
        Incremental: runs on every load and only adds photos not imported yet
        (tracked by legacy_ref), so photos uploaded in later phase forms —
        e.g. Phase 4 prosthesis photos — still reach the section."""
        pid = str(proc["_id"])
        have = set(await self.db.case_photos.distinct("legacy_ref", {"procedure_id": pid}))
        sources = [proc.get("intraoral_photos"), (proc.get("phase2_data") or {}).get("intraoral_photos"),
                   (proc.get("phase3_data") or {}).get("intraoral_photos"),
                   (proc.get("phase4_step1_data") or {}).get("intraoral_photos"),
                   proc.get("phase4_step2_prosthesis_photos") or (proc.get("phase4_step2_data") or {}).get("prosthesis_photos")]
        if proc.get("photo_section_migrated_v1") and not any(sources) and not proc.get("photos"):
            return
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
        # Intra-oral photos taken in the Phase 2 / 3 / 4 forms.
        for phase, data_key in ((2, "phase2_data"), (3, "phase3_data"), (4, "phase4_step1_data")):
            for idx, f in enumerate((proc.get(data_key) or {}).get("intraoral_photos") or []):
                if not isinstance(f, dict) or not f.get("filename"):
                    continue
                label = f.get("label") or ""
                exact, sugg = self.match_label(label, items, phase, None)
                tab = exact["tab"] if exact else ("occ" if "occlusal" in label.lower() else "lat")
                docs.append(mk(phase, tab, label, f"uploads/{f['filename']}", f.get("original_name") or f["filename"],
                               f.get("content_type"), f"{data_key}.intraoral_photos:{idx}", protocol=exact, suggested=sugg))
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
        docs = [d for d in docs if d["legacy_ref"] not in have]
        if docs:
            await self.db.case_photos.insert_many(docs)
        if not proc.get("photo_section_migrated_v1"):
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
        snap = (proc.get("photo_protocol_snapshots") or {}).get(str(phase))
        if snap and phase in phase_state(proc)["signed_off"]:
            inst = [i for i in items if i["scope"] == "institution"]
            items = sorted([{**i, "scope": "implanr", "phase": phase, "per_visit": phase == 5, "visit_rule": None, "synonyms": []} for i in snap] + inst,
                           key=lambda i: (i["tab"], i["sequence"]))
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

    # ── notifications (N1–N4) ──
    async def notify(self, user_ids, procedure_id: str, message: str, kind: str, exclude: Optional[str] = None):
        for uid in {u for u in user_ids if u and u != exclude}:
            await self.db.notifications.insert_one({"user_id": uid, "procedure_id": procedure_id, "message": message,
                                                    "type": kind, "read": False, "created_at": now_utc()})

    async def signoff_notice(self, procedure_id: str, phase: int, actor: dict):
        """N1 + protocol snapshot: freeze the phase protocol and list missing required photographs."""
        proc = await self.db.procedures.find_one({"_id": oid(procedure_id)})
        if not proc:
            return
        items = await self.effective_protocol(phase, proc)
        snap = {str(phase): [{k: i[k] for k in ("key", "tab", "label", "view", "required", "sequence", "capture_hint", "source")} | {"module_title": i.get("module_title", "")} for i in items]}
        await self.db.procedures.update_one({"_id": proc["_id"]}, {"$set": {f"photo_protocol_snapshots.{phase}": snap[str(phase)]}})
        photos = await self.phase_photos(proc, phase)
        missing = []
        for t in TABS:
            _, m, _ = self.arrange([p for p in photos if p["tab"] == t], [i for i in items if i["tab"] == t])
            missing += m
        if not missing:
            return
        names = ", ".join(m["label"] for m in missing[:6]) + (f" and {len(missing) - 6} more" if len(missing) > 6 else "")
        msg = f"Phase {phase} sign-off requested for {proc.get('patient_name', 'this case')}: {len(missing)} required photograph(s) missing — {names}. Sign-off is not blocked."
        await self.notify([proc.get("student_id"), proc.get("supervisor_id"), proc.get("implant_incharge_id")], procedure_id, msg, "photo_missing")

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
    @staticmethod
    def clean_edit_state(es: Dict[str, Any]) -> Dict[str, Any]:
        """Validate viewer edits; drop anything malformed so rendering can't break."""
        out: Dict[str, Any] = {}
        try:
            rot = int(es.get("rotation") or 0) % 360
            if rot in (90, 180, 270):
                out["rotation"] = rot
        except (TypeError, ValueError):
            pass
        if es.get("mirror") is True:
            out["mirror"] = True
        c = es.get("crop")
        if isinstance(c, dict):
            try:
                x, y, w, h = (min(1.0, max(0.0, float(c[k]))) for k in ("x", "y", "w", "h"))
                w, h = min(w, 1 - x), min(h, 1 - y)
                if w >= 0.05 and h >= 0.05 and (w < 0.999 or h < 0.999):
                    out["crop"] = {"x": round(x, 4), "y": round(y, 4), "w": round(w, 4), "h": round(h, 4)}
            except (KeyError, TypeError, ValueError):
                pass
        return out

    def abs_path(self, doc: Dict[str, Any]) -> Path:
        return (self.uploads.parent / doc["path_rel"]).resolve()

    def variant(self, doc: Dict[str, Any], kind: str) -> Path:
        src = self.abs_path(doc)
        if not src.exists():
            # Local disk is a cache: restore the original from S3 when it is missing
            # (uploads are mirrored to S3 — see s3_storage / server._s3_put_async).
            try:
                import s3_storage
                if s3_storage.is_configured():
                    s3_storage.fetch_to_local(src, self.uploads)
            except Exception:
                pass
        if not src.exists():
            raise HTTPException(status_code=404, detail="Photo file not found")
        sig = hashlib.sha1(json.dumps({"e": doc.get("edit_state") or {}, "m": doc.get("face_mask") or {} if kind == "rendered" else {},
                                       "k": kind, "mt": src.stat().st_mtime}, sort_keys=True, default=str).encode()).hexdigest()[:12]
        out = self.derived / f"{doc['_id']}_{kind}_{sig}.jpg"
        if out.exists():
            return out
        img = apply_edits(_open_image(src), self.clean_edit_state(doc.get("edit_state") or {}))
        if kind == "rendered":
            img = apply_mask(img, doc.get("face_mask"))
        img = fit_long_edge(img, 480 if kind == "thumb" else 2560)
        part = out.with_suffix(f".{uuid.uuid4().hex}.part")
        img.save(part, "JPEG", quality=88 if kind == "thumb" else 92)
        part.replace(out)
        return out

    async def backfill_object_storage(self) -> int:
        """One-time (idempotent) copy of locally stored case photos into S3."""
        from starlette.concurrency import run_in_threadpool
        import s3_storage
        if not s3_storage.is_configured():
            return 0
        n = 0
        async for doc in self.db.case_photos.find({"obj_path": {"$in": [None, ""]}, "path_rel": {"$exists": True}}, {"path_rel": 1}):
            src = self.abs_path(doc)
            if not src.exists():
                continue
            try:
                ok = await run_in_threadpool(s3_storage.put_file, src, self.uploads, "image/jpeg")
            except Exception:
                continue
            if ok:
                await self.db.case_photos.update_one({"_id": doc["_id"]}, {"$set": {"obj_path": s3_storage._key_for(src, self.uploads)}})
                n += 1
        return n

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
        except Exception as e:
            tmp.unlink(missing_ok=True)
            import logging
            logging.getLogger(__name__).warning("case photo unreadable: name=%s size=%d head=%r err=%s",
                                                original_name, len(data), data[:16], e)
            if not data:
                raise HTTPException(status_code=400, detail="The photo arrived empty — please pick it again")
            raise HTTPException(status_code=400, detail="The file is not a readable image")
        name = f"{uuid.uuid4().hex}.jpg"
        img.save(self.store / name, "JPEG", quality=92)
        tmp.unlink(missing_ok=True)
        # Durable copy in S3 (local disk is only a cache). Best-effort: an S3
        # hiccup never blocks the upload; the startup backfill retries later.
        obj_path = None
        try:
            from starlette.concurrency import run_in_threadpool
            import s3_storage
            if s3_storage.is_configured():
                dest = self.store / name
                if await run_in_threadpool(s3_storage.put_file, dest, self.uploads, "image/jpeg"):
                    obj_path = s3_storage._key_for(dest, self.uploads)
        except Exception:
            pass
        return {"path_rel": f"uploads/case_photos/{name}", "obj_path": obj_path, "sha256": hashlib.sha256(data).hexdigest(),
                "captured_at": captured, "width": img.size[0], "height": img.size[1]}


