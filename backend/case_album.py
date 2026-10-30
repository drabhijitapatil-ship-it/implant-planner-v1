"""Case album — layouts, page resolution, preview JSON and PNG/PDF export (spec §6.4–6.5, §11, §12).

One declarative page model drives the in-app preview (React Native) and the
exports (Pillow → PNG, reportlab → PDF). Geometry is normalised: x ∈ [0,1],
y ∈ [0, aspect] where aspect = page height / page width.
"""
import asyncio
import hashlib
import io
import json
import re
import zipfile
from datetime import datetime, timezone
from typing import Any, Callable, Dict, List, Optional, Tuple

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from PIL import Image, ImageDraw, ImageFont
from pydantic import BaseModel, Field

from case_photos import PhotoService, oid, phase_state, now_utc
from photo_protocol_modules import NOT_AVAILABLE_REASONS, TOOTH_NAMES, resolve_case_protocol
from photo_protocol_seed import SECTION_TITLE, TABS, VIEW_LABELS

FORMATS = {  # aspect, PNG pixel size, PDF size (mm)
    "slide_16_9": {"aspect": 9 / 16, "px": (3840, 2160), "mm": (338.7, 190.5), "tall": False},
    "a4_landscape": {"aspect": 210 / 297, "px": (3508, 2480), "mm": (297, 210), "tall": False},
    "square_1_1": {"aspect": 1.0, "px": (2160, 2160), "mm": (210, 210), "tall": True},
    "portrait_4_5": {"aspect": 1.25, "px": (2160, 2700), "mm": (210, 262.5), "tall": True},
}
LAYOUTS = ["sequence", "matrix", "timeline", "before_after", "same_view", "radiographic"]
LAYOUT_LABELS = {"sequence": "Full case sequence", "matrix": "Phase matrix", "timeline": "Phase timeline",
                 "before_after": "Before / after", "same_view": "Same view, all phases",
                 "radiographic": "Radiographic series"}
BACKDROPS = {"black": {"bg": "#0B0B0D", "fg": "#F5F5F5", "muted": "#9AA0A6", "panel": "#1A1B1F", "accent": "#5AB0FF"},
             "slate": {"bg": "#263238", "fg": "#ECEFF1", "muted": "#B0BEC5", "panel": "#37474F", "accent": "#80DEEA"},
             "white": {"bg": "#FFFFFF", "fg": "#1A1A1A", "muted": "#6B7280", "panel": "#F1F3F5", "accent": "#1565C0"}}
PHASE_NAMES = {1: "Diagnosis & Treatment Planning", 2: "Implant Surgery", 3: "Healing & Second Stage",
               4: "Prosthetic Rehabilitation", 5: "Maintenance"}
INTENDED_USES = {"clinical_record": None, "teaching": "scope_teaching", "publication": "scope_publication",
                 "social_media": "scope_social_media"}
FONT_REG = "/usr/share/fonts/truetype/freefont/FreeSans.ttf"
FONT_BOLD = "/usr/share/fonts/truetype/freefont/FreeSansBold.ttf"


class AlbumCreate(BaseModel):
    name: Optional[str] = Field(None, max_length=80)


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


def _fmt_date(v: Any) -> str:
    if not v:
        return ""
    if isinstance(v, datetime):
        return v.strftime("%d %b %Y")
    s = str(v)[:10]
    try:
        return datetime.strptime(s, "%Y-%m-%d").strftime("%d %b %Y")
    except ValueError:
        return str(v)[:10]


def _as_dt(v: Any) -> Optional[datetime]:
    if isinstance(v, datetime):
        return v if v.tzinfo else v.replace(tzinfo=timezone.utc)
    if isinstance(v, str) and v:
        try:
            return datetime.fromisoformat(v[:19]).replace(tzinfo=timezone.utc)
        except ValueError:
            return None
    return None


DEFAULT_OPTIONS = {"captions": True, "dates": True, "mask_faces": True, "footer": True, "timeline_tab": "lat",
                   "matched_view": "LAT_SITE_BUCCAL", "include_follow_up": False}


# ═════════════════════════ page builder ═════════════════════════
class PageBuilder:
    def __init__(self, fmt: str, backdrop: str, ctx: Dict[str, Any], options: Dict[str, Any]):
        self.f = FORMATS[fmt]
        self.aspect = self.f["aspect"]
        self.tall = self.f["tall"]
        self.backdrop = backdrop
        self.ctx = ctx
        self.opt = options
        self.unit = 0.0215 if self.tall else 0.0118  # base text size as fraction of page width
        self.margin = 0.035
        self.header_h = 0.03 + 4.8 * self.unit
        self.footer_h = 0.03 + 2.2 * self.unit
        self.pages: List[Dict[str, Any]] = []

    # geometry
    def body(self) -> Tuple[float, float]:
        top = self.header_h + 0.01
        bottom = self.aspect - (self.footer_h if self.opt.get("footer", True) else 0.02)
        return top, bottom

    def new_page(self, kicker: str, title: Optional[str] = None, right: str = "") -> Dict[str, Any]:
        c = self.ctx
        page = {"index": len(self.pages) + 1, "aspect": self.aspect, "backdrop": self.backdrop, "unit": self.unit,
                "header": {"kicker": kicker, "title": title or c["title"], "sub": c["sub"], "right": right or c["date_span"]},
                "blocks": [], "texts": [], "paragraphs": [],
                "footer": c["footer"] if self.opt.get("footer", True) else ""}
        self.pages.append(page)
        return page

    def cell(self, entry: Optional[Dict[str, Any]], rect: Tuple[float, float, float, float], number: Optional[int] = None,
             fit: Optional[str] = None, slot_key: str = "") -> Dict[str, Any]:
        x, y, w, h = rect
        base = {"x": x, "y": y, "w": w, "h": h, "slot_key": slot_key}
        if entry is None:
            return {**base, "type": "empty"}
        if entry.get("type") == "placeholder":
            return {**base, "type": "placeholder", "label": entry["label"], "source": entry.get("source", ""), "number": number,
                    "protocol_key": entry["protocol_key"], "phase": entry["phase"], "tab": entry["tab"],
                    "not_available": bool(entry.get("not_available")), "reason": entry.get("reason")}
        p = entry["photo"] if "photo" in entry else entry
        is_rad = p.get("tab") == "rad"
        caption = p.get("label_text") or "Add a label"
        return {**base, "type": "photo", "photo_id": p["id"], "url_path": photo_url_path(p, self.opt.get("mask_faces", True)),
                "label": caption if self.opt.get("captions", True) else "", "number": number,
                "date": _fmt_date(p.get("captured_at")) if self.opt.get("dates", True) else "",
                "fit": fit or ("contain" if is_rad else "cover"), "tab": p.get("tab"), "phase": p.get("phase")}

    def row_block(self, page: Dict[str, Any], heading: str, entries: List[Any], y: float, h: float, cols: int = 4,
                  numbered: bool = True, slot_prefix: str = "") -> None:
        """Lay `entries` (≤ cols*rows) into a labelled row. Tall formats use a 2×2 grid."""
        gap = 0.012
        head_h = self.unit * 1.6
        x0, x1 = self.margin, 1 - self.margin
        if self.tall:
            cols_eff, rows = 2, 2
        else:
            cols_eff, rows = cols, 1
        cw = (x1 - x0 - gap * (cols_eff - 1)) / cols_eff
        ch = (h - head_h - gap * (rows - 1)) / rows
        cells = []
        for i, e in enumerate(entries[: cols_eff * rows]):
            cx = x0 + (i % cols_eff) * (cw + gap)
            cy = y + head_h + (i // cols_eff) * (ch + gap)
            num = e.get("number") if isinstance(e, dict) else None
            cells.append(self.cell(e, (cx, cy, cw, ch), num if numbered else None, slot_key=f"{slot_prefix}{i}"))
        page["blocks"].append({"heading": heading, "x": x0, "y": y, "w": x1 - x0, "h": h, "cells": cells})


def photo_url_path(p: Dict[str, Any], masked: bool) -> str:
    if p.get("mirror"):
        return f"/case-photos/mirror/{p['procedure_id']}/{p['filename']}?variant=display"
    return f"/case-photos/{p['id']}/file?variant={'rendered' if masked else 'display'}"


# ═════════════════════════ album service ═════════════════════════
class AlbumService:
    def __init__(self, db, photos: PhotoService, institution_name: Callable, resolve_implants: Optional[Callable] = None):
        self.db = db
        self.photos = photos
        self.institution_name = institution_name
        self.resolve_implants = resolve_implants

    async def case_context(self, proc: Dict[str, Any]) -> Dict[str, Any]:
        implants = proc.get("implants") or []
        if self.resolve_implants:
            try:
                implants = [i for i in (self.resolve_implants(proc) or []) if isinstance(i, dict)] or implants
            except Exception:
                pass
        age = proc.get("patient_age") or proc.get("age")
        sex = proc.get("patient_sex") or proc.get("patient_gender") or proc.get("sex")
        sites = [str(i.get("tooth_number") or i.get("tooth") or "") for i in implants if isinstance(i, dict)]
        sites = [s for s in sites if s]
        code = proc.get("registration_number") or str(proc["_id"])[-6:].upper()
        p2 = proc.get("phase2_data") or {}
        p3 = proc.get("phase3_data") or {}
        dates = [d for d in (_as_dt(proc.get("procedure_date")), _as_dt(proc.get("surgery_date")), _as_dt(proc.get("phase4_step2_done_date"))) if d]
        span = ""
        if dates:
            a, b = min(dates), max(dates)
            span = f"{a.strftime('%b %Y')} – {b.strftime('%b %Y')}" if a.date() != b.date() else a.strftime("%b %Y")
        inst = await self.institution_name()
        resolved = resolve_case_protocol(proc, self.photos.case_options(proc))
        teeth = resolved["teeth"]
        site_names = [f"{t} ({TOOTH_NAMES[t]})" for t in teeth]
        ptype = proc.get("implant_procedure_type") or "Implant case"
        region = ("maxilla" if resolved["arch"] == "maxillary" else "mandible") if resolved["site_mode"] != "teeth" else (
            "anterior" if all(t in {11, 12, 13, 21, 22, 23, 31, 32, 33, 41, 42, 43} for t in teeth) and teeth else "posterior")
        dims = []
        for i in implants:
            if isinstance(i, dict) and (i.get("diameter") or i.get("length")):
                dims.append(f"{i.get('diameter') or '?'} × {i.get('length') or '?'} mm")
        parts = []
        if age or sex:
            parts.append(f"A {age or ''}-year-old {str(sex or 'patient').lower()}".replace("A -year-old", "A"))
        parts.append(f"treated with {ptype.lower()}" + (f" at {', '.join(str(t) for t in teeth)}" if teeth else (f" in the {region}" if resolved["site_mode"] != "teeth" else "")) + ".")
        if dims:
            parts.append(f"Implant dimensions: {', '.join(sorted(set(dims)))}.")
        if p2.get("torque_values"):
            tv = p2["torque_values"] if isinstance(p2["torque_values"], list) else [p2["torque_values"]]
            parts.append(f"Insertion torque {', '.join(str(t) for t in tv if t)} Ncm.")
        isq = p3.get("isq_value")
        isq_list = isq if isinstance(isq, list) else ([isq] if isq else [])
        if isq_list:
            parts.append(f"ISQ {', '.join(str(t) for t in isq_list if t)}.")
        plan = (proc.get("phase4_step1_data") or {}).get("final_prosthetic_plan") or proc.get("prosthetic_plan")
        if plan:
            parts.append(f"Restored with {str(plan).lower()}" + (f", delivered {_fmt_date(proc.get('phase4_step2_done_date'))}." if proc.get("phase4_step2_done_date") else "."))
        return {
            "code": code,
            "procedure_type": ptype,
            "procedure_line": f"{ptype} – {region}",
            "site_names": site_names,
            "summary_draft": " ".join(parts),
            "title": f"Case {code}" + (f" · FDI {', '.join(sites)}" if sites else ""),
            "sub": " · ".join(x for x in [proc.get("implant_procedure_type") or "", f"{age} yrs" if age else "", str(sex or "")] if x),
            "date_span": span, "footer": "Implanr" if inst.strip().lower() == "implanr" else f"{inst} · Implanr",
            "facts": [
                ("Age / Sex", " / ".join(x for x in [str(age or ""), str(sex or "")] if x) or "—"),
                ("Site", ", ".join(str(t) for t in teeth) or ", ".join(sites) or "—"),
                ("Case type", proc.get("implant_procedure_type") or "—"),
                ("Implant", ", ".join(sorted({" ".join(x for x in [str(i.get("brand") or ""), str(i.get("system") or i.get("implant_system") or "")] if x) for i in implants if isinstance(i, dict) and (i.get("brand") or i.get("system") or i.get("implant_system"))})) or "—"),
                ("Insertion torque", ", ".join(str(t) for t in (p2.get("torque_values") or []) if t) + (" Ncm" if p2.get("torque_values") else "") or "—"),
                ("ISQ", ", ".join(str(t) for t in (p3.get("isq_value") if isinstance(p3.get("isq_value"), list) else [p3.get("isq_value")]) if t) or "—"),
                ("Prosthesis", (proc.get("phase4_step1_data") or {}).get("final_prosthetic_plan") or proc.get("prosthetic_plan") or "—"),
                ("Follow-up", f"{len(self.photos.recall_visits(proc))} recall visit(s)"),
            ],
        }

    async def requirements(self, proc: Dict[str, Any], album: Dict[str, Any]) -> Dict[str, Any]:
        """§6.8.2 — match every Phase 1–4 requirement to a photo."""
        items = [i for i in await self.photos.effective_protocol(None, proc) if i["phase"] <= 4]
        await self.photos.remap_photos(proc, items)
        slots = album.get("requirement_slots") or {}
        na = album.get("not_available") or {}
        excluded = set(album.get("excluded") or [])
        photos_by_phase: Dict[int, List[Dict[str, Any]]] = {}
        for ph in range(1, 5):
            ps = await self.photos.phase_photos(proc, ph)
            for p in ps:
                p["procedure_id"] = str(proc["_id"])
            photos_by_phase[ph] = ps
        by_id = {p["id"]: p for ps in photos_by_phase.values() for p in ps}
        reqs = []
        used = set()
        for it in items:
            chosen = by_id.get(slots.get(it["key"]) or "")
            if chosen and chosen["phase"] != it["phase"]:
                chosen = None
            photo = chosen
            how = "chosen" if chosen else None
            if not photo:
                cands = [p for p in photos_by_phase[it["phase"]] if p["tab"] == it["tab"] and p.get("protocol_key") == it["key"] and p["id"] not in used]
                cands.sort(key=lambda p: (not p.get("is_key"), str(p.get("captured_at") or "")), reverse=False)
                if cands:
                    keyed = [c for c in cands if c.get("is_key")]
                    photo = keyed[0] if keyed else sorted(cands, key=lambda p: str(p.get("captured_at") or ""))[-1]
                    how = "label"
            if photo:
                used.add(photo["id"])
                status = "chosen" if how == "chosen" else "matched"
            elif it["key"] in na:
                status = "not_available"
            elif it["required"]:
                status = "missing"
            else:
                status = "excluded" if it["key"] in excluded else "optional"
            reqs.append({**{k: it[k] for k in ("key", "phase", "tab", "label", "view", "required", "sequence", "capture_hint")},
                         "module": it.get("module_title") or "", "source": it.get("source"), "status": status,
                         "photo": photo, "reason": na.get(it["key"])})
        others = {ph: [p for p in ps if p["id"] not in used and not p.get("mirror")] for ph, ps in photos_by_phase.items()}
        required = [r for r in reqs if r["required"]]
        ready = sum(1 for r in required if r["status"] in ("matched", "chosen", "not_available"))
        return {"requirements": reqs, "others": others, "required_total": len(required), "ready": ready,
                "complete": ready == len(required), "photos_by_phase": photos_by_phase}

    async def collect(self, proc: Dict[str, Any], album: Dict[str, Any], include_follow_up: bool) -> Dict[str, Any]:
        """Per phase group: entries per tab built from matched requirements (Phases 1–4) or labels (Phase 5)."""
        tabs = await self.photos.tab_config()
        saved = album.get("tab_labels") or {}
        if saved.get("names") or saved.get("order"):
            names, order = saved.get("names") or {}, saved.get("order") or [t["key"] for t in tabs]
            tabs = sorted([{**t, "name": names.get(t["key"], t["default_name"])} for t in tabs], key=lambda t: order.index(t["key"]) if t["key"] in order else 9)
        req = await self.requirements(proc, album)
        visits = self.photos.recall_visits(proc)
        out = {"tabs": tabs, "phases": {}, "visits": visits, "requirements": req}
        for ph in range(1, 5):
            per_tab = {}
            gp = []
            for t in tabs:
                entries, missing = [], []
                for r in [x for x in req["requirements"] if x["phase"] == ph and x["tab"] == t["key"]]:
                    if r["photo"]:
                        entries.append({"type": "photo", "photo": r["photo"], "label": r["label"], "required": r["required"]})
                        gp.append(r["photo"])
                    elif r["status"] == "not_available":
                        entries.append({"type": "placeholder", "protocol_key": r["key"], "label": r["label"], "view": r["view"], "source": r["source"],
                                        "capture_hint": "", "tab": t["key"], "phase": ph, "not_available": True, "reason": r["reason"]})
                    elif r["status"] == "missing":
                        ph_e = {"type": "placeholder", "protocol_key": r["key"], "label": r["label"], "view": r["view"], "source": r["source"],
                                "capture_hint": r["capture_hint"], "tab": t["key"], "phase": ph}
                        entries.append(ph_e)
                        missing.append(ph_e)
                for n, e in enumerate(entries, 1):
                    e["number"] = n
                per_tab[t["key"]] = {"entries": entries, "missing": missing, "photos": [e["photo"] for e in entries if e["type"] == "photo"]}
            out["phases"][str(ph)] = {"phase": ph, "visit": None, "tabs": per_tab, "photos": gp}
        if include_follow_up:
            items = await self.photos.effective_protocol(5, proc)
            photos = await self.photos.phase_photos(proc, 5)
            for p in photos:
                p["procedure_id"] = str(proc["_id"])
            for v in visits:
                vp = [p for p in photos if p.get("recall_visit_id") == v["id"]]
                vitems = self.photos.visit_items(items, proc, v)
                per_tab = {}
                for t in tabs:
                    entries, missing, _ = self.photos.arrange([p for p in vp if p["tab"] == t["key"]], [i for i in vitems if i["tab"] == t["key"]])
                    per_tab[t["key"]] = {"entries": entries, "missing": missing, "photos": [e["photo"] for e in entries if e["type"] == "photo"]}
                out["phases"][f"5:{v['id']}"] = {"phase": 5, "visit": v, "tabs": per_tab, "photos": vp}
        return out

    @staticmethod
    def key_photo(photos: List[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
        if not photos:
            return None
        return next((p for p in photos if p.get("is_key")), photos[0])

    @staticmethod
    def by_view(photos: List[Dict[str, Any]], view: str, latest=False) -> Optional[Dict[str, Any]]:
        c = [p for p in photos if p.get("view") == view]
        if not c:
            return None
        k = next((p for p in c if p.get("is_key")), None)
        if k and not latest:
            return k
        return sorted(c, key=lambda p: str(p.get("captured_at") or ""))[-1 if latest else 0]

    async def build_pages(self, proc: Dict[str, Any], album: Dict[str, Any]) -> Dict[str, Any]:
        opt = {**DEFAULT_OPTIONS, **(album.get("options") or {})}
        consent = await self.db.photo_consents.find_one({"procedure_id": str(proc["_id"]), "withdrawn_at": None})
        if not (consent and consent.get("identifiable_face_allowed")):
            opt["mask_faces"] = True  # BR-22
        ctx = await self.case_context(proc)
        data = await self.collect(proc, album, bool(opt.get("include_follow_up")))
        tabs = data["tabs"]
        tab_name = {t["key"]: t["name"] for t in tabs}
        overrides = album.get("slot_overrides") or {}
        all_photos = {p["id"]: p for g in data["phases"].values() for p in g["photos"]}

        def ov(slot_key, default):
            pid = overrides.get(slot_key)
            if pid and pid in all_photos:
                return all_photos[pid]
            return default

        b = PageBuilder(album["format"], album["backdrop"], ctx, opt)
        layout = album["layout"]
        groups = list(data["phases"].values())
        top, bottom = b.body()
        avail = bottom - top
        missing_all = [m for g in groups for t in g["tabs"].values() for m in t["missing"]]

        def group_kicker(g):
            ph = g["phase"]
            k = f"PHASE {ph} · {PHASE_NAMES[ph].upper()}"
            if g["visit"]:
                k += f" · {g['visit']['label'].upper()}" + (f" ({_fmt_date(g['visit']['date'])})" if g["visit"].get("date") else "")
            return k

        self._cover_page(b, groups, ctx, ov, album.get("cover") or {})
        if layout == "sequence":
            per_row = 4
            for g in groups:
                rows = []
                for t in tabs:
                    entries = g["tabs"][t["key"]]["entries"]
                    if not entries:
                        continue
                    chunks = [entries[i:i + per_row] for i in range(0, len(entries), per_row)]
                    for ci, ch in enumerate(chunks):
                        rows.append((t["key"], tab_name[t["key"]] + (f" (cont. {ci + 1})" if ci else ""), ch))
                if not rows:
                    continue
                # Tabs 1+2 first page(s), Tabs 3+4 second page(s): pack two rows per page preserving tab grouping
                primary = [r for r in rows if r[0] in ("occ", "lat")]
                secondary = [r for r in rows if r[0] in ("eo", "rad")]
                for bundle in (primary, secondary):
                    for i in range(0, len(bundle), 2):
                        page = b.new_page(group_kicker(g))
                        pair = bundle[i:i + 2]
                        rh = (avail - 0.02) / 2
                        for ri, (tk, heading, ch) in enumerate(pair):
                            b.row_block(page, heading, ch, top + ri * (rh + 0.02), rh, per_row, slot_prefix=f"{g['phase']}:{tk}:{i + ri}:")
        elif layout == "matrix":
            page = b.new_page("PHASE MATRIX")
            cols = groups
            used_tabs = [t for t in tabs if any(g["tabs"][t["key"]]["photos"] for g in groups)] or tabs[:2]
            gap = 0.012
            label_w = 0.12
            head_h = b.unit * 1.6
            cw = (1 - 2 * b.margin - label_w - gap * (len(cols) - 1)) / max(1, len(cols))
            rh = (avail - head_h - gap * (len(used_tabs) - 1)) / max(1, len(used_tabs))
            cells = []
            for ci, g in enumerate(cols):
                x = b.margin + label_w + ci * (cw + gap)
                page["texts"].append({"x": x, "y": top, "w": cw, "h": head_h, "text": f"Phase {g['phase']}" + (f" · {g['visit']['label']}" if g["visit"] else ""),
                                      "size": 1.0, "weight": "bold", "align": "center", "color": "fg"})
                for ri, t in enumerate(used_tabs):
                    y = top + head_h + ri * (rh + gap)
                    if ci == 0:
                        page["texts"].append({"x": b.margin, "y": y, "w": label_w - 0.01, "h": rh, "text": tab_name[t["key"]], "size": 0.85, "weight": "bold", "align": "left", "color": "muted"})
                    sk = f"m:{g['phase']}:{t['key']}"
                    kp = ov(sk, self.key_photo(g["tabs"][t["key"]]["photos"]))
                    cells.append(b.cell(kp, (x, y, cw, rh), slot_key=sk))
            page["blocks"].append({"heading": "", "x": b.margin, "y": top, "w": 1 - 2 * b.margin, "h": avail, "cells": cells})
        elif layout in ("timeline", "same_view"):
            if layout == "timeline":
                tk = opt.get("timeline_tab") if opt.get("timeline_tab") in TABS else "lat"
                page = b.new_page("PHASE TIMELINE", right=tab_name[tk])
            else:
                view = opt.get("matched_view") if opt.get("matched_view") in VIEW_LABELS else "LAT_SITE_BUCCAL"
                page = b.new_page("SAME VIEW · ALL PHASES", right=VIEW_LABELS[view])
            n = len(groups)
            gap = 0.012
            if b.tall:
                cols, rows = 2, max(1, (n + 1) // 2)
            else:
                cols, rows = n, 1
            cw = (1 - 2 * b.margin - gap * (cols - 1)) / cols
            ch = (avail - gap * (rows - 1)) / rows
            cells = []
            for i, g in enumerate(groups):
                x = b.margin + (i % cols) * (cw + gap)
                y = top + (i // cols) * (ch + gap)
                if layout == "timeline":
                    sk = f"t:{g['phase']}:{g['visit']['id'] if g['visit'] else ''}"
                    p = ov(sk, self.key_photo(g["tabs"][tk]["photos"]))
                    c = b.cell(p, (x, y, cw, ch), slot_key=sk)
                else:
                    sk = f"v:{g['phase']}:{g['visit']['id'] if g['visit'] else ''}"
                    p = ov(sk, self.by_view(g["photos"], view))
                    if p is None:
                        req = next((m for t in g["tabs"].values() for m in t["missing"] if m["view"] == view), None)
                        c = b.cell(req, (x, y, cw, ch), slot_key=sk) if req else b.cell(None, (x, y, cw, ch), slot_key=sk)
                    else:
                        c = b.cell(p, (x, y, cw, ch), slot_key=sk)
                c["heading"] = f"Phase {g['phase']}" + (f" · {g['visit']['label']}" if g["visit"] else "")
                cells.append(c)
            page["blocks"].append({"heading": "", "x": b.margin, "y": top, "w": 1 - 2 * b.margin, "h": avail, "cells": cells})
        elif layout == "before_after":
            view = opt.get("matched_view") if opt.get("matched_view") in VIEW_LABELS else "LAT_SITE_BUCCAL"
            g1 = next((g for g in groups if g["phase"] == 1), None)
            after_groups = [g for g in groups if g["phase"] in (4, 5)]
            before = ov("ba:before", self.by_view(g1["photos"], view) if g1 else None)
            after = None
            for g in reversed(after_groups):
                after = self.by_view(g["photos"], view, latest=True)
                if after:
                    break
            after = ov("ba:after", after)
            days = ""
            if before and after and _as_dt(before.get("captured_at")) and _as_dt(after.get("captured_at")):
                days = f"{abs((_as_dt(after['captured_at']) - _as_dt(before['captured_at'])).days)} days between photos"
            page = b.new_page("BEFORE / AFTER", right=f"{VIEW_LABELS[view]}" + (f" · {days}" if days else ""))
            gap = 0.02
            if b.tall:
                cw, ch = 1 - 2 * b.margin, (avail - gap) / 2
                rects = [(b.margin, top, cw, ch), (b.margin, top + ch + gap, cw, ch)]
            else:
                cw = (1 - 2 * b.margin - gap) / 2
                rects = [(b.margin, top, cw, avail), (b.margin + cw + gap, top, cw, avail)]
            cells = []
            for (label, p, rect, sk, ph) in (("Before", before, rects[0], "ba:before", 1), ("After", after, rects[1], "ba:after", 4)):
                if p is None:
                    g = next((g for g in groups if g["phase"] == ph), None)
                    req = next((m for t in (g["tabs"].values() if g else []) for m in t["missing"] if m["view"] == view), None)
                    c = b.cell(req, rect, slot_key=sk) if req else b.cell(None, rect, slot_key=sk)
                else:
                    c = b.cell(p, rect, slot_key=sk)
                c["heading"] = label
                cells.append(c)
            page["blocks"].append({"heading": "", "x": b.margin, "y": top, "w": 1 - 2 * b.margin, "h": avail, "cells": cells})
        elif layout == "radiographic":
            rads = sorted([p for g in groups for p in g["tabs"]["rad"]["photos"]], key=lambda p: str(p.get("captured_at") or ""))[:8]
            page = b.new_page("RADIOGRAPHIC SERIES", right=f"{len(rads)} image(s)")
            n = max(1, len(rads))
            cols = 2 if b.tall else min(4, n)
            rows = max(1, -(-n // cols))
            gap = 0.012
            cw = (1 - 2 * b.margin - gap * (cols - 1)) / cols
            ch = (avail - gap * (rows - 1)) / rows
            cells = []
            for i, p in enumerate(rads):
                c = b.cell(p, (b.margin + (i % cols) * (cw + gap), top + (i // cols) * (ch + gap), cw, ch), i + 1, fit="contain", slot_key=f"r:{i}")
                c["heading"] = f"Phase {p.get('phase')}"
                cells.append(c)
            page["blocks"].append({"heading": "", "x": b.margin, "y": top, "w": 1 - 2 * b.margin, "h": avail, "cells": cells})

        content_hash = hashlib.sha256(json.dumps({"layout": layout, "format": album["format"], "backdrop": album["backdrop"], "options": opt,
                                                  "cover": album.get("cover") or {}, "tab_labels": album.get("tab_labels") or {},
                                                  "not_available": album.get("not_available") or {},
                                                  "slots": [(c.get("slot_key"), c.get("photo_id"), c.get("label")) for pg in b.pages for bl in pg["blocks"] for c in bl["cells"]]},
                                                 sort_keys=True, default=str).encode()).hexdigest()
        return {"pages": b.pages, "missing": missing_all, "content_hash": content_hash, "options": opt,
                "page_count": len(b.pages), "tabs": tabs, "cover_defaults": {"title": ctx["procedure_type"], "summary": ctx["summary_draft"]},
                "requirements_complete": data["requirements"]["complete"]}

    def _cover_page(self, b: PageBuilder, groups, ctx, ov, cover: Dict[str, Any]):
        """§6.8.4 — page 1: procedure title, procedure line, sites, editable summary, key details, before/after."""
        page = b.new_page("CASE ALBUM", title=cover.get("title") or ctx["procedure_type"])
        page["header"]["sub"] = ctx["procedure_line"]
        top, bottom = b.body()
        avail = bottom - top
        u = b.unit
        gap = 0.015
        text_w = (1 - 2 * b.margin) if b.tall else 0.5
        y = top
        if ctx["site_names"]:
            page["texts"].append({"x": b.margin, "y": y, "w": text_w, "h": u * 1.4, "text": "Sites: " + ", ".join(ctx["site_names"]), "size": 0.95, "weight": "bold", "color": "fg"})
            y += u * 1.8
        summary = (cover.get("summary") if cover.get("summary") is not None else ctx["summary_draft"]) or ""
        para_h = (avail * 0.24) if b.tall else (avail * 0.5)
        page["paragraphs"].append({"x": b.margin, "y": y, "w": text_w, "h": para_h, "text": summary, "size": 0.95, "color": "fg"})
        y += para_h + gap
        if cover.get("show_details", True):
            ph_ = (avail * 0.36) if b.tall else (bottom - y)
            page["panels"] = [{"x": b.margin, "y": y, "w": text_w, "h": ph_, "title": "Key details", "rows": ctx["facts"]}]
            y += ph_ + gap
        # before / after of the matched view
        view = self.opt_view(b.opt)
        g1 = next((g for g in groups if g["phase"] == 1), None)
        g4 = next((g for g in groups if g["phase"] == 4), None)
        def non_rad(g):
            return [p for p in g["photos"] if p.get("tab") != "rad"] if g else []
        before = ov("cover:before", (self.by_view(g1["photos"], view) or self.key_photo(non_rad(g1))) if g1 else None)
        after = ov("cover:after", (self.by_view(g4["photos"], view, latest=True) or self.key_photo(non_rad(g4))) if g4 else None)
        if b.tall:
            ph_h = max(0.05, bottom - y)
            cw = (1 - 2 * b.margin - gap) / 2
            rects = [(b.margin, y, cw, ph_h), (b.margin + cw + gap, y, cw, ph_h)]
        else:
            x0 = b.margin + text_w + gap
            cw = 1 - b.margin - x0
            ch = (avail - gap) / 2
            rects = [(x0, top, cw, ch), (x0, top + ch + gap, cw, ch)]
        cells = []
        for label, p, rect, sk in (("Before", before, rects[0], "cover:before"), ("After", after, rects[1], "cover:after")):
            c = b.cell(p, rect, slot_key=sk)
            c["heading"] = label
            cells.append(c)
        page["blocks"].append({"heading": "", "x": b.margin, "y": top, "w": 1 - 2 * b.margin, "h": avail, "cells": cells})

    @staticmethod
    def opt_view(opt):
        return opt.get("matched_view") if opt.get("matched_view") in VIEW_LABELS else "LAT_SITE_BUCCAL"


# ═════════════════════════ renderers ═════════════════════════
def _hex(c: str) -> Tuple[int, int, int]:
    c = c.lstrip("#")
    return int(c[0:2], 16), int(c[2:4], 16), int(c[4:6], 16)


def _font(size: int, bold=False) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(FONT_BOLD if bold else FONT_REG, max(8, int(size)))


def _fit_image(img: Image.Image, w: int, h: int, fit: str) -> Image.Image:
    if fit == "contain":
        return ImageOps_contain(img, w, h)
    sw, sh = img.size
    scale = max(w / sw, h / sh)
    nw, nh = max(1, int(sw * scale)), max(1, int(sh * scale))
    img = img.resize((nw, nh), Image.LANCZOS)
    l, t = (nw - w) // 2, (nh - h) // 2
    return img.crop((l, t, l + w, t + h))


def ImageOps_contain(img: Image.Image, w: int, h: int) -> Image.Image:
    sw, sh = img.size
    scale = min(w / sw, h / sh)
    return img.resize((max(1, int(sw * scale)), max(1, int(sh * scale))), Image.LANCZOS)


def _trim(draw: ImageDraw.ImageDraw, text: str, font, max_w: int) -> str:
    if draw.textlength(text, font=font) <= max_w:
        return text
    while text and draw.textlength(text + "…", font=font) > max_w:
        text = text[:-1]
    return text + "…"


def render_png(page: Dict[str, Any], W: int, H: int, loader: Callable[[Dict[str, Any]], Optional[Image.Image]], export=True) -> Image.Image:
    th = BACKDROPS[page["backdrop"]]
    img = Image.new("RGB", (W, H), _hex(th["bg"]))
    d = ImageDraw.Draw(img)
    u = page["unit"] * W

    def px(v):
        return int(v * W)

    hd = page["header"]
    d.text((px(0.035), px(0.03)), hd["kicker"], font=_font(u * 0.9, True), fill=_hex(th["accent"]))
    d.text((px(0.035), px(0.03) + u * 1.3), hd["title"], font=_font(u * 1.8, True), fill=_hex(th["fg"]))
    if hd.get("sub"):
        d.text((px(0.035), px(0.03) + u * 3.5), hd["sub"], font=_font(u * 0.95), fill=_hex(th["muted"]))
    if hd.get("right"):
        f = _font(u * 0.95)
        d.text((W - px(0.035) - d.textlength(hd["right"], font=f), px(0.03) + u * 0.2), hd["right"], font=f, fill=_hex(th["muted"]))
    for bl in page["blocks"]:
        if bl.get("heading"):
            d.text((px(bl["x"]), px(bl["y"])), bl["heading"], font=_font(u * 1.05, True), fill=_hex(th["fg"]))
        for c in bl["cells"]:
            x, y, w, h = px(c["x"]), px(c["y"]), px(c["w"]), px(c["h"])
            cap_h = int(u * 2.1) if (c.get("label") or c.get("date")) else 0
            head_h = int(u * 1.3) if c.get("heading") else 0
            if c.get("heading"):
                d.text((x, y), c["heading"], font=_font(u * 0.9, True), fill=_hex(th["muted"]))
            iy, ih = y + head_h, h - cap_h - head_h
            if c["type"] == "photo":
                pic = loader(c)
                d.rectangle([x, iy, x + w, iy + ih], fill=_hex(th["panel"]))
                if pic is not None:
                    pic = _fit_image(pic, w, ih, c.get("fit", "cover"))
                    img.paste(pic, (x + (w - pic.size[0]) // 2, iy + (ih - pic.size[1]) // 2))
                cap = " ".join(x_ for x_ in [f"{c['number']}." if c.get("number") else "", c.get("label") or ""] if x_)
                if cap:
                    d.text((x, iy + ih + u * 0.3), _trim(d, cap, _font(u * 0.9, True), w), font=_font(u * 0.9, True), fill=_hex(th["fg"]))
                if c.get("date"):
                    d.text((x, iy + ih + u * 1.3), c["date"], font=_font(u * 0.75), fill=_hex(th["muted"]))
            elif c["type"] == "placeholder" and not export:
                d.rectangle([x, iy, x + w, iy + ih], outline=_hex(th["muted"]), width=max(2, int(u * 0.12)))
                d.text((x + u, iy + u), _trim(d, f"{c.get('number') or ''}. {c['label']}".strip(". "), _font(u * 0.9, True), w - 2 * u), font=_font(u * 0.9, True), fill=_hex(th["muted"]))
                d.text((x + u, iy + u * 2.3), "Not available" if c.get("not_available") else "Missing photo", font=_font(u * 0.8), fill=_hex(th["muted"]))
            elif c["type"] == "empty":
                d.rectangle([x, iy, x + w, iy + ih], fill=_hex(th["panel"]))
    for para in page.get("paragraphs", []):
        f = _font(u * para.get("size", 1.0))
        maxw = px(para["w"])
        words, line, ly, lh = para["text"].split(), "", px(para["y"]), u * para.get("size", 1.0) * 1.35
        for w_ in words + ["\n"]:
            trial = (line + " " + w_).strip() if w_ != "\n" else None
            if trial is not None and d.textlength(trial, font=f) <= maxw:
                line = trial
                continue
            if line and ly + lh <= px(para["y"] + para["h"]):
                d.text((px(para["x"]), ly), line, font=f, fill=_hex(th[para.get("color", "fg")]))
                ly += lh
            line = w_ if w_ != "\n" else ""
    for t in page.get("texts", []):
        f = _font(u * t.get("size", 1.0), t.get("weight") == "bold")
        tx = px(t["x"])
        if t.get("align") == "center":
            tx = px(t["x"]) + (px(t["w"]) - d.textlength(t["text"], font=f)) / 2
        d.text((tx, px(t["y"])), _trim(d, t["text"], f, px(t["w"])), font=f, fill=_hex(th[t.get("color", "fg")]))
    for pnl in page.get("panels", []):
        x, y, w, h = px(pnl["x"]), px(pnl["y"]), px(pnl["w"]), px(pnl["h"])
        d.rounded_rectangle([x, y, x + w, y + h], radius=int(u), fill=_hex(th["panel"]))
        d.text((x + u, y + u * 0.8), pnl["title"], font=_font(u * 1.05, True), fill=_hex(th["accent"]))
        ry = y + u * 2.6
        step = max(u * 1.5, (h - u * 3) / max(1, len(pnl["rows"])))
        for k, v in pnl["rows"]:
            if ry + u > y + h:
                break
            d.text((x + u, ry), k, font=_font(u * 0.8), fill=_hex(th["muted"]))
            d.text((x + u + w * 0.38, ry), _trim(d, str(v), _font(u * 0.85, True), int(w * 0.58)), font=_font(u * 0.85, True), fill=_hex(th["fg"]))
            ry += step
    if page.get("footer"):
        f = _font(u * 0.8)
        d.text((px(0.035), H - px(0.03) - u), page["footer"], font=f, fill=_hex(th["muted"]))
    return img


def render_pdf(pages: List[Dict[str, Any]], fmt: str, loader, title: str) -> bytes:
    from reportlab.lib.utils import ImageReader
    from reportlab.pdfgen import canvas
    mm = 72 / 25.4
    Wmm, Hmm = FORMATS[fmt]["mm"]
    W, H = Wmm * mm, Hmm * mm
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=(W, H))
    c.setTitle(title)
    c.setAuthor("Implanr")
    for page in pages:
        th = BACKDROPS[page["backdrop"]]
        u = page["unit"] * W

        def px(v):
            return v * W

        def txt(x, y_top, s, size, bold=False, color="fg", max_w=None, align="left"):
            c.setFont("Helvetica-Bold" if bold else "Helvetica", size)
            c.setFillColor(th[color])
            if max_w:
                while s and c.stringWidth(s, "Helvetica-Bold" if bold else "Helvetica", size) > max_w:
                    s = s[:-1]
            if align == "center" and max_w:
                x += (max_w - c.stringWidth(s, "Helvetica-Bold" if bold else "Helvetica", size)) / 2
            c.drawString(x, H - y_top - size, s)

        c.setFillColor(th["bg"])
        c.rect(0, 0, W, H, fill=1, stroke=0)
        hd = page["header"]
        txt(px(0.035), px(0.03), hd["kicker"], u * 0.9, True, "accent")
        txt(px(0.035), px(0.03) + u * 1.3, hd["title"], u * 1.8, True)
        if hd.get("sub"):
            txt(px(0.035), px(0.03) + u * 3.5, hd["sub"], u * 0.95, color="muted")
        if hd.get("right"):
            c.setFont("Helvetica", u * 0.95)
            c.setFillColor(th["muted"])
            c.drawRightString(W - px(0.035), H - px(0.03) - u * 1.1, hd["right"])
        for bl in page["blocks"]:
            if bl.get("heading"):
                txt(px(bl["x"]), px(bl["y"]), bl["heading"], u * 1.05, True)
            for cell in bl["cells"]:
                x, y, w, h = px(cell["x"]), px(cell["y"]), px(cell["w"]), px(cell["h"])
                cap_h = u * 2.1 if (cell.get("label") or cell.get("date")) else 0
                head_h = u * 1.3 if cell.get("heading") else 0
                if cell.get("heading"):
                    txt(x, y, cell["heading"], u * 0.9, True, "muted")
                iy, ih = y + head_h, h - cap_h - head_h
                if cell["type"] == "photo":
                    c.setFillColor(th["panel"])
                    c.rect(x, H - iy - ih, w, ih, fill=1, stroke=0)
                    pic = loader(cell)
                    if pic is not None:
                        target_px = (int(w * 4), int(ih * 4))
                        pic = _fit_image(pic, *target_px, cell.get("fit", "cover"))
                        pw, ph = pic.size[0] / 4, pic.size[1] / 4
                        jpg = io.BytesIO()
                        pic.save(jpg, "JPEG", quality=90)
                        jpg.seek(0)
                        c.drawImage(ImageReader(jpg), x + (w - pw) / 2, H - iy - ih + (ih - ph) / 2, pw, ph)
                    cap = " ".join(s for s in [f"{cell['number']}." if cell.get("number") else "", cell.get("label") or ""] if s)
                    if cap:
                        txt(x, iy + ih + u * 0.3, cap, u * 0.9, True, max_w=w)
                    if cell.get("date"):
                        txt(x, iy + ih + u * 1.3, cell["date"], u * 0.75, color="muted")
                elif cell["type"] == "empty":
                    c.setFillColor(th["panel"])
                    c.rect(x, H - iy - ih, w, ih, fill=1, stroke=0)
        from reportlab.lib.utils import simpleSplit
        for para in page.get("paragraphs", []):
            size = u * para.get("size", 1.0)
            ly = px(para["y"])
            for line in simpleSplit(para["text"], "Helvetica", size, px(para["w"])):
                if ly + size * 1.35 > px(para["y"] + para["h"]):
                    break
                txt(px(para["x"]), ly, line, size, color=para.get("color", "fg"))
                ly += size * 1.35
        for t in page.get("texts", []):
            txt(px(t["x"]), px(t["y"]), t["text"], u * t.get("size", 1.0), t.get("weight") == "bold", t.get("color", "fg"), px(t["w"]), t.get("align", "left"))
        for pnl in page.get("panels", []):
            x, y, w, h = px(pnl["x"]), px(pnl["y"]), px(pnl["w"]), px(pnl["h"])
            c.setFillColor(th["panel"])
            c.roundRect(x, H - y - h, w, h, u, fill=1, stroke=0)
            txt(x + u, y + u * 0.8, pnl["title"], u * 1.05, True, "accent")
            ry = y + u * 2.6
            step = max(u * 1.5, (h - u * 3) / max(1, len(pnl["rows"])))
            for k, v in pnl["rows"]:
                if ry + u > y + h:
                    break
                txt(x + u, ry, k, u * 0.8, color="muted")
                txt(x + u + w * 0.38, ry, str(v), u * 0.85, True, max_w=w * 0.58)
                ry += step
        if page.get("footer"):
            txt(px(0.035), H - px(0.03) - u, page["footer"], u * 0.8, color="muted")
        c.showPage()
    c.save()
    return buf.getvalue()


# ═════════════════════════ router ═════════════════════════
def build_router(db, get_current_user, photos: PhotoService, institution_name: Callable, log_access: Callable, resolve_implants: Optional[Callable] = None):
    svc = AlbumService(db, photos, institution_name, resolve_implants)
    r = APIRouter(tags=["case-album"])

    def pub(a: Dict[str, Any]) -> Dict[str, Any]:
        return {"id": str(a["_id"]), "procedure_id": a["procedure_id"], "name": a["name"], "layout": a["layout"],
                "format": a["format"], "backdrop": a["backdrop"], "options": {**DEFAULT_OPTIONS, **(a.get("options") or {})},
                "slot_overrides": a.get("slot_overrides") or {}, "version": a.get("version", 1), "status": a.get("status", "draft"),
                "step": a.get("step", "match_photos"), "cover": a.get("cover") or {}, "tab_labels": a.get("tab_labels") or {},
                "not_available": a.get("not_available") or {}, "excluded": a.get("excluded") or [],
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
        if not req["complete"] and a.get("step", "match_photos") != "match_photos":
            await db.photo_albums.update_one({"_id": a["_id"]}, {"$set": {"step": "match_photos", "updated_at": now_utc()}})
            a["step"] = "match_photos"
        tabs = await photos.tab_config(current_user)
        return {"album": pub(a), "requirements": [pub_req(x) for x in req["requirements"]], "others": req["others"],
                "required_total": req["required_total"], "ready": req["ready"], "complete": req["complete"],
                "tabs": tabs, "reasons": NOT_AVAILABLE_REASONS}

    async def _require_key(proc, a, key):
        req = await svc.requirements(proc, a)
        if not any(x["key"] == key for x in req["requirements"]):
            raise HTTPException(status_code=404, detail="Requirement not found")

    async def _bump(a, upd, current_user, action, extra):
        upd["updated_at"] = now_utc()
        upd["version"] = int(a.get("version", 1)) + 1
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
        cache: Dict[str, Optional[Image.Image]] = {}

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
                    doc = db_sync_cache.get(pid)
                    if doc is not None:
                        img = Image.open(photos.variant(doc, "rendered" if built["options"].get("mask_faces", True) else "display")).convert("RGB")
            except Exception:
                img = None
            cache[pid] = img
            return img

        ids = [c.get("photo_id") for p in pages for bl in p["blocks"] for c in bl["cells"] if c.get("type") == "photo" and not str(c.get("photo_id")).startswith("mirror:")]
        db_sync_cache = {str(d["_id"]): d async for d in db.case_photos.find({"_id": {"$in": [ObjectId(i) for i in ids if ObjectId.is_valid(i)]}})}
        ctx = await svc.case_context(proc)
        safe_code = re.sub(r"[^A-Za-z0-9]+", "-", ctx["code"]).strip("-") or "case"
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
        raise HTTPException(status_code=400, detail="Format must be pdf or png")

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
