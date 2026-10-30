"""Case album — formats, backdrops, declarative PageBuilder (spec §6.4–6.5)."""
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple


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


