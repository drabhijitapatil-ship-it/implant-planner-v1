"""Case presentation renderer — python-pptx, 16:9 (spec §6.7).

render(payload, logo_bytes) -> (pptx_bytes, slide_count)

Native PowerPoint text, tables and shapes so wording stays editable after
download. Photographs and radiographs are fitted inside their frame, never
cropped. The payload is already privacy-filtered by case_presentation.collect.
"""
from __future__ import annotations

import io
from typing import Any, Dict, List, Optional, Sequence, Tuple

from PIL import Image
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.oxml.ns import qn
from pptx.util import Inches, Pt

FONT = "Calibri"
W, H = 13.333, 7.5
NOT_RECORDED = "Not recorded in Implanr catalogue"

NAVY = RGBColor(0x26, 0x35, 0x58)
BLUE = RGBColor(0x4A, 0x72, 0xA0)
TEAL = RGBColor(0x4E, 0x9A, 0x92)
INK = RGBColor(0x1F, 0x26, 0x33)
GREY = RGBColor(0x5B, 0x65, 0x77)
LIGHT = RGBColor(0xF3, 0xF6, 0xF9)
LINE = RGBColor(0xD5, 0xDC, 0xE6)
WHITE = RGBColor(0xFF, 0xFF, 0xFF)
ROW_ALT = RGBColor(0xF7, 0xF9, 0xFB)
FRAME = RGBColor(0xEE, 0xF1, 0xF5)
STATUS = {"OK": RGBColor(0x2E, 0x7D, 0x4F), "Borderline": RGBColor(0xB2, 0x6B, 0x00),
          "Review": RGBColor(0xC0, 0x39, 0x2B), "Check on CBCT": RGBColor(0x2F, 0x6E, 0xB5)}
T_PRESENT, T_MISSING = WHITE, RGBColor(0xE3, 0xE7, 0xED)
T_IMPLANT, T_EXTRACT = RGBColor(0x4E, 0x9A, 0x92), RGBColor(0xD9, 0x82, 0x2B)
RISK = {"low": STATUS["OK"], "moderate": STATUS["Borderline"], "high": STATUS["Review"]}


def clip(s: Any, n: int) -> str:
    s = "" if s is None else str(s)
    return s if len(s) <= n else s[: n - 1].rstrip() + "…"


def _risk_colour(v: Any) -> RGBColor:
    t = str(v or "").lower()
    return next((c for k, c in RISK.items() if k in t), GREY)


# ── primitives ────────────────────────────────────────────────────────
def _no_effects(shape) -> None:
    spPr = shape._element.spPr
    for old in spPr.findall(qn("a:effectLst")):
        spPr.remove(old)
    spPr.append(spPr.makeelement(qn("a:effectLst"), {}))
    style = shape._element.find(qn("p:style"))
    if style is not None:
        shape._element.remove(style)


def _run(p, text, size=14, bold=False, color=INK, italic=False):
    r = p.add_run()
    r.text = str(text)
    f = r.font
    f.name, f.size, f.bold, f.italic = FONT, Pt(size), bold, italic
    f.color.rgb = color
    return r


def text(slide, x, y, w, h, content, size=14, bold=False, color=INK, align=PP_ALIGN.LEFT,
         anchor=MSO_ANCHOR.TOP, italic=False, spacing=1.0):
    tb = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tf = tb.text_frame
    tf.word_wrap = True
    tf.vertical_anchor = anchor
    tf.margin_left = tf.margin_right = Inches(0.04)
    tf.margin_top = tf.margin_bottom = Inches(0.02)
    paras = content if isinstance(content, list) else [content]
    for i, para in enumerate(paras):
        p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        p.alignment = align
        p.line_spacing = spacing
        if isinstance(para, tuple):
            t, o = para
            _run(p, t, o.get("size", size), o.get("bold", bold), o.get("color", color), o.get("italic", italic))
            if o.get("space_before"):
                p.space_before = Pt(o["space_before"])
        elif isinstance(para, list):
            for t, o in para:
                _run(p, t, o.get("size", size), o.get("bold", bold), o.get("color", color), o.get("italic", italic))
        else:
            _run(p, para, size, bold, color, italic)
    return tb


def rect(slide, x, y, w, h, fill=LIGHT, line=None, radius=None, shape=None):
    kind = shape or (MSO_SHAPE.ROUNDED_RECTANGLE if radius else MSO_SHAPE.RECTANGLE)
    shp = slide.shapes.add_shape(kind, Inches(x), Inches(y), Inches(w), Inches(h))
    if radius:
        shp.adjustments[0] = radius
    shp.fill.solid()
    shp.fill.fore_color.rgb = fill
    if line is None:
        shp.line.fill.background()
    else:
        shp.line.color.rgb = line
        shp.line.width = Pt(0.75)
    _no_effects(shp)
    return shp


def card(slide, x, y, w, h, heading=None, accent=TEAL):
    rect(slide, x, y, w, h, fill=LIGHT, radius=0.04)
    rect(slide, x, y + 0.18, 0.06, 0.32, fill=accent)
    if heading:
        text(slide, x + 0.2, y + 0.12, w - 0.35, 0.42, heading, size=15, bold=True, color=NAVY)
    return y + (0.6 if heading else 0.2)


def kv_rows(slide, x, y, w, rows: Sequence[Tuple[str, Any]], label_w=2.2, size=13, gap=0.36, maxlen=80):
    for label, value in rows:
        if value in (None, "", []):
            value = "—"
        text(slide, x, y, label_w, gap, label, size=size - 1, color=GREY)
        text(slide, x + label_w, y, w - label_w, gap, clip(value, maxlen), size=size, color=INK)
        y += gap
    return y


def picture_fit(slide, path: Optional[str], x, y, w, h, caption: Optional[str] = None):
    cap_h = 0.34 if caption else 0
    rect(slide, x, y, w, h, fill=FRAME)
    if caption:
        text(slide, x + 0.05, y + h - cap_h + 0.02, w - 0.1, cap_h, clip(caption, 70), size=11, color=GREY, align=PP_ALIGN.CENTER)
    if not path:
        return
    try:
        with Image.open(path) as im:
            iw, ih = im.size
    except Exception:
        return
    bw, bh = w - 0.1, h - cap_h - 0.1
    scale = min(bw / iw, bh / ih)
    pw, ph = iw * scale, ih * scale
    slide.shapes.add_picture(str(path), Inches(x + 0.05 + (bw - pw) / 2), Inches(y + 0.05 + (bh - ph) / 2),
                             width=Inches(pw), height=Inches(ph))


def status_runs(result: str):
    c = STATUS.get(result, GREY)
    return [("● ", {"color": c, "size": 12}), (result, {"color": c, "bold": True, "size": 12})]


def table(slide, x, y, w, rows: List[List[Any]], col_w: Sequence[float], size=12, row_h=0.38, maxlen=90):
    nrows, ncols = len(rows), len(rows[0])
    gf = slide.shapes.add_table(nrows, ncols, Inches(x), Inches(y), Inches(w), Inches(row_h * nrows))
    tbl = gf.table
    tbl.first_row = True
    tbl.horz_banding = False
    for i, cw in enumerate(col_w):
        tbl.columns[i].width = Inches(cw)
    for r in range(nrows):
        tbl.rows[r].height = Inches(row_h)
        for c in range(ncols):
            cell = tbl.cell(r, c)
            cell.margin_left = cell.margin_right = Inches(0.08)
            cell.margin_top = cell.margin_bottom = Inches(0.03)
            cell.vertical_anchor = MSO_ANCHOR.MIDDLE
            cell.fill.solid()
            cell.fill.fore_color.rgb = NAVY if r == 0 else (ROW_ALT if r % 2 == 0 else WHITE)
            tf = cell.text_frame
            tf.word_wrap = True
            p = tf.paragraphs[0]
            val = rows[r][c]
            if r == 0:
                _run(p, str(val), size, True, WHITE)
            elif isinstance(val, list):
                for t, o in val:
                    _run(p, t, o.get("size", size), o.get("bold", False), o.get("color", INK), o.get("italic", False))
            else:
                _run(p, "—" if val in (None, "") else clip(val, maxlen), size, False, INK)
    return gf


def not_recorded(size=11):
    return [(NOT_RECORDED, {"italic": True, "color": GREY, "size": size})]


# ── deck ──────────────────────────────────────────────────────────────
class Deck:
    def __init__(self, payload: Dict[str, Any], logo: Optional[bytes]):
        self.p = payload
        self.kind = payload["kind"]
        self.logo = None
        if logo:
            try:
                Image.open(io.BytesIO(logo)).verify()
                self.logo = logo
            except Exception:
                self.logo = None
        self.prs = Presentation()
        self.prs.slide_width, self.prs.slide_height = Inches(W), Inches(H)
        self.blank = self.prs.slide_layouts[6]
        self.n = 0
        self.hidden = set(payload["meta"]["options"].get("hidden_slides") or [])

    def _logo(self, s, x, y, h):
        if self.logo:
            s.shapes.add_picture(io.BytesIO(self.logo), Inches(x), Inches(y), height=Inches(h))

    def new(self, key: str, kicker: str, title: str, notes: str = ""):
        if key in self.hidden:
            return None
        s = self.prs.slides.add_slide(self.blank)
        self.n += 1
        text(s, 0.6, 0.32, 9.5, 0.32, kicker.upper(), size=12, bold=True, color=TEAL)
        text(s, 0.6, 0.6, 11.6, 0.7, clip(title, 70), size=28, bold=True, color=NAVY)
        m = self.p["meta"]
        rect(s, 0.6, 6.98, W - 1.2, 0.012, fill=LINE)
        text(s, 0.6, 7.04, 10.2, 0.3, f"Confidential — clinical teaching   |   {m['case_code']}   |   "
             f"From the {m['source_label']}, generated {m['generated_date']} by Implanr", size=10, color=GREY)
        text(s, W - 1.35, 7.04, 0.75, 0.3, str(self.n), size=10, color=GREY, align=PP_ALIGN.RIGHT)
        self._logo(s, W - 0.55, 7.03, 0.3)
        if notes:
            s.notes_slide.notes_text_frame.text = notes
        return s

    def photos(self, key: str) -> List[Dict[str, Any]]:
        return (self.p.get("photos") or {}).get(key) or []

    # ── shared slides ─────────────────────────────────────────────────
    def title(self):
        p, m, t, pt, plan = self.p, self.p["meta"], self.p["team"], self.p["patient"], self.p["plan"]
        s = self.prs.slides.add_slide(self.blank)
        self.n += 1
        rect(s, 0, 0, 4.9, H, fill=NAVY)
        if self.logo:
            rect(s, 0.75, 0.75, 1.45, 1.45, fill=WHITE, radius=0.12)
            self._logo(s, 0.87, 0.87, 1.21)
        text(s, 0.75, 2.45, 3.8, 0.4, "IMPLANR", size=13, bold=True, color=RGBColor(0x9C, 0xC8, 0xBF))
        text(s, 0.75, 2.85, 3.8, 0.7, m["case_code"], size=30, bold=True, color=WHITE)
        if m.get("org_name"):
            text(s, 0.75, 3.55, 3.8, 1.0, m["org_name"], size=13, color=RGBColor(0xD6, 0xDE, 0xEA))
        text(s, 0.75, 6.35, 3.9, 0.7, ["Confidential — clinical teaching.", "Not for circulation outside the department."],
             size=11, color=RGBColor(0xAE, 0xBB, 0xCF))
        text(s, 5.6, 0.95, 7.2, 0.4, m["kicker"], size=13, bold=True, color=TEAL)
        text(s, 5.6, 1.35, 7.2, 0.8, clip(plan["procedure_type"], 40), size=34, bold=True, color=NAVY)
        if plan.get("summary"):
            text(s, 5.6, 2.15, 7.2, 0.5, clip(plan["summary"], 60), size=20, color=BLUE)
        demo = "  ·  ".join(x for x in [f"Patient {pt['display_name']}", f"{pt['age']} y" if pt.get("age") else "", pt.get("sex") or ""] if x)
        text(s, 5.6, 2.85, 7.2, 0.45, demo, size=18)
        rect(s, 5.6, 3.6, 6.9, 0.012, fill=LINE)
        rows = [("Presented by", t.get("student")), ("Supervising faculty", t.get("supervisor")), ("Implant In-Charge", t.get("incharge"))]
        if pt.get("registration_number"):
            rows.append(("Registration no.", pt["registration_number"]))
        if self.kind == "pre_surgical":
            rows += [("Phase 1 approved", p["approvals"].get("supervisor_at")), ("Planned surgery", plan.get("surgery_date"))]
        else:
            ph = p.get("phases") or {}
            rows += [("Surgery", next((v for k, v in ph.get("surgery", []) if k == "Surgery date"), "")), ("Treatment completed", ph.get("completed"))]
        kv_rows(s, 5.6, 3.75, 6.9, rows, label_w=2.3, size=15, gap=0.44, maxlen=60)
        s.notes_slide.notes_text_frame.text = f"{m['title']}: {plan['procedure_type']}" + (f" — {plan['summary']}." if plan.get("summary") else ".")

    def profile(self):
        p, pt = self.p, self.p["patient"]
        s = self.new("profile", "Patient", "Patient profile and chief complaint",
                     f"Patient {pt['display_name']}, {pt.get('age') or '—'} y, {pt.get('sex') or '—'}. Chief complaint: {pt.get('chief_complaint') or '—'}")
        if not s:
            return
        x0 = 0.6
        if p.get("face"):
            f = p["face"][0]
            picture_fit(s, f["path"], x0, 1.5, 3.4, 4.6, caption=clip(f.get("label") or "Face", 40) + (" · eyes masked" if f.get("masked") else ""))
            x0 = 4.4
        elif p.get("photos_withheld"):
            rect(s, x0, 1.5, 3.4, 4.6, fill=FRAME)
            text(s, x0 + 0.2, 3.4, 3.0, 0.8, "Photographs withheld — consent withdrawn", size=13, color=GREY, align=PP_ALIGN.CENTER)
            x0 = 4.4
        rows = [("Patient", pt["display_name"]), ("Age / sex", " · ".join(x for x in [f"{pt['age']} y" if pt.get("age") else "", pt.get("sex") or ""] if x)),
                ("Occupation", pt.get("profession"))]
        if pt.get("registration_number"):
            rows.append(("Registration no.", pt["registration_number"]))
        y = kv_rows(s, x0, 1.55, W - x0 - 0.6, rows, label_w=2.0, size=17, gap=0.48)
        y += 0.25
        yy = card(s, x0, y, W - x0 - 0.6, 1.85, "Chief complaint")
        text(s, x0 + 0.25, yy, W - x0 - 1.1, 1.2, f"“{clip(pt.get('chief_complaint') or '—', 260)}”", size=16, italic=True)
        risk = p["medical"].get("risk_level") or "Not graded"
        c = _risk_colour(risk)
        y += 2.1
        rect(s, x0, y, 3.6, 0.55, fill=WHITE, line=c, radius=0.3)
        text(s, x0, y, 3.6, 0.55, [[("Medical risk:  ", {"color": GREY}), (risk, {"bold": True, "color": c})]], size=15,
             align=PP_ALIGN.CENTER, anchor=MSO_ANCHOR.MIDDLE)

    def medical(self):
        md = self.p["medical"]
        if not md["factors"] and not md["labs"]:
            return
        flagged = [f"{l}: {v}" for l, v, g in md["factors"] if g in ("Borderline", "Review")]
        s = self.new("medical", "Medical assessment", f"Medical assessment — {md.get('risk_level') or 'not graded'}",
                     "Findings that bear on surgery: " + ("; ".join(flagged) if flagged else "none flagged") + ".")
        if not s:
            return
        rows = [["Finding", "Recorded", "Status"]] + [[l, v, status_runs(g) if g else ""] for l, v, g in md["factors"][:13]]
        table(s, 0.6, 1.5, 7.3, rows, [2.9, 3.0, 1.4], size=12, row_h=0.39, maxlen=60)
        if md["labs"]:
            text(s, 8.3, 1.5, 4.4, 0.4, "Laboratory investigations", size=15, bold=True, color=NAVY)
            lrows = [["Test", "Value", ""]] + [[l, f"{v} {u}".strip(), status_runs(g) if g else ""] for l, v, u, g in md["labs"]]
            table(s, 8.3, 1.95, 4.4, lrows, [2.0, 1.2, 1.2], size=12, row_h=0.39)

    def dental(self):
        d = self.p["dental"]
        s = self.new("dental", "Clinical examination", "Dentition and implant sites",
                     "Teal = implant in a healed site; orange = extraction with immediate placement; grey = missing.")
        if not s:
            return
        self.tooth_chart(s, 0.6, 1.45, d)
        rows = [["Site", "Plan", "Ridge contour", "Soft tissue", "Keratinised mucosa", "O-C height", "M-D space"]]
        for st in d["per_site"][:6]:
            rows.append([st["site"], f"{st['type']} ({st['iti']})" if st["iti"] else st["type"], st["ridge"], st["soft_tissue"], st["km"],
                         f"{float(st['oc']):.1f} mm" if _isnum(st["oc"]) else "—", f"{float(st['md']):.1f} mm" if _isnum(st["md"]) else "—"])
        if len(rows) > 1:
            table(s, 0.6, 4.55, W - 1.2, rows, [0.8, 2.9, 2.3, 1.5, 2.1, 1.25, 1.28], size=12, row_h=0.36, maxlen=40)

    def tooth_chart(self, s, x, y, d):
        upper = [str(n) for n in list(range(18, 10, -1)) + list(range(21, 29))]
        lower = [str(n) for n in list(range(48, 40, -1)) + list(range(31, 39))]
        present, missing = set(d["present"]), set(d["missing"])
        sp, implants = d["site_plan"], set(d.get("implant_sites") or [])
        bw, bh, gap, mid = 0.6, 0.6, 0.05, 0.3
        for ri, row in enumerate((upper, lower)):
            yy = y + 0.1 + ri * (bh + 0.5)
            text(s, x, yy + 0.12, 1.0, 0.4, "Maxilla" if ri == 0 else "Mandible", size=12, color=GREY)
            for i, tooth in enumerate(row):
                xx = x + 1.0 + i * (bw + gap) + (mid if i >= 8 else 0)
                st = (sp.get(tooth) or {}).get("site_type")
                if st in ("immediate", "pet") and self.kind == "pre_surgical":
                    fill, fg = T_EXTRACT, WHITE
                elif tooth in implants or st:
                    fill, fg = T_IMPLANT, WHITE
                elif tooth in missing or (present and tooth not in present):
                    fill, fg = T_MISSING, GREY
                else:
                    fill, fg = T_PRESENT, INK
                rect(s, xx, yy, bw, bh, fill=fill, line=LINE if fill == T_PRESENT else None, radius=0.18)
                text(s, xx, yy, bw, bh, tooth, size=14, bold=fill in (T_IMPLANT, T_EXTRACT), color=fg, align=PP_ALIGN.CENTER, anchor=MSO_ANCHOR.MIDDLE)
        mx = x + 1.0 + 8 * (bw + gap) + mid / 2 - gap / 2
        rect(s, mx - 0.01, y, 0.02, 2 * bh + 0.7, fill=LINE)
        legend = [("Present", T_PRESENT), ("Missing", T_MISSING), ("Implant" + (" — healed site" if self.kind == "pre_surgical" else ""), T_IMPLANT)]
        if self.kind == "pre_surgical":
            legend.append(("Extract + immediate implant", T_EXTRACT))
        lx, ly = x + 1.0, y + 2 * bh + 0.8
        for label, fill in legend:
            rect(s, lx, ly + 0.07, 0.24, 0.24, fill=fill, line=LINE if fill == T_PRESENT else None, radius=0.2)
            text(s, lx + 0.3, ly, 2.9, 0.38, label, size=12, color=GREY)
            lx += 0.75 + len(label) * 0.085

    def occlusal(self):
        p = self.p
        if not p["occlusal"] and not p["aesthetic"] and not p["dental"].get("periodontal"):
            return
        s = self.new("occlusal", "Clinical examination", "Occlusal and aesthetic assessment",
                     "Occlusion and parafunction bear on loading risk; smile line and biotype on aesthetic risk.")
        if not s:
            return
        y = card(s, 0.6, 1.5, 6.0, 3.75, "Occlusal analysis")
        kv_rows(s, 0.85, y, 5.6, p["occlusal"] or [("Not recorded", "")], label_w=2.4, size=16, gap=0.55, maxlen=40)
        y = card(s, 6.9, 1.5, 5.85, 1.75, "Aesthetic risk factors", accent=BLUE)
        kv_rows(s, 7.15, y, 5.4, p["aesthetic"] or [("Not recorded", "")], label_w=2.4, size=16, gap=0.5, maxlen=40)
        y = card(s, 6.9, 3.5, 5.85, 1.75, "Periodontal status", accent=BLUE)
        text(s, 7.15, y, 5.4, 1.0, clip(p["dental"].get("periodontal") or "—", 120), size=16)

    def photo_grid(self, key: str, kicker: str, title: str, items: List[Dict[str, Any]], notes: str):
        if not items and not self.p.get("photos_withheld"):
            return
        s = self.new(key, kicker, title, notes)
        if not s:
            return
        if not items:
            text(s, 0.6, 3.3, W - 1.2, 0.6, "Photographs withheld — consent withdrawn", size=18, color=GREY, align=PP_ALIGN.CENTER)
            return
        items = items[:4]
        n = len(items)
        cols = n if n <= 3 else 2
        rows = 1 if n <= 3 else 2
        gap = 0.25
        w = (W - 1.2 - gap * (cols - 1)) / cols
        h = (5.3 - gap * (rows - 1)) / rows
        for i, it in enumerate(items):
            r, c = divmod(i, cols)
            picture_fit(s, it["path"], 0.6 + c * (w + gap), 1.45 + r * (h + gap), w, h, caption=it.get("label"))

    def radiographs_pre(self):
        rad = self.photos("1:rad")
        imps = self.p["implants"]
        if not rad and not any(i.get("bone_width") or i.get("bone_height") for i in imps):
            return
        s = self.new("radiographs", "Radiographic evaluation", "Radiographs and bone available",
                     "Pre-operative radiographs from the Patient Photograph section; bone measurements as entered in Phase 1.")
        if not s:
            return
        if rad:
            picture_fit(s, rad[0]["path"], 0.6, 1.45, 7.3 if len(rad) > 1 else W - 1.2, 3.95, caption=rad[0].get("label"))
            for i, r2 in enumerate(rad[1:3]):
                picture_fit(s, r2["path"], 8.2, 1.45 + i * 2.0, 4.53, 1.95, caption=r2.get("label"))
        rows = [["Site", "Bone width", "Bone height", "Bone type"]]
        for i in imps[:4]:
            rows.append([i["position"], _mm_txt(i.get("bone_width")), _mm_txt(i.get("bone_height")), i.get("bone_type") or "—"])
        if len(rows) > 1:
            table(s, 0.6, 5.55 if rad else 1.6, 7.3, rows, [1.0, 2.1, 2.1, 2.1], size=12, row_h=0.32)

    def site_plan(self):
        sites = [x for x in self.p["dental"]["per_site"] if x["site_type"] or x["socket"]]
        if not sites:
            return
        s = self.new("site_plan", "Diagnosis and site plan", "Plan for each site",
                     "Placement protocol per site (ITI placement types); socket findings for extraction sites.")
        if not s:
            return
        sites = sites[:3]
        n = len(sites)
        gap = 0.3
        w = (W - 1.2 - gap * (n - 1)) / n
        for i, st in enumerate(sites):
            x = 0.6 + i * (w + gap)
            accent = T_EXTRACT if st["site_type"] in ("immediate", "pet") else T_IMPLANT
            y = card(s, x, 1.5, w, 5.2, clip(f"Site {st['site']}  ·  {st['type']}", 40), accent=accent)
            rows = [("ITI placement", st["iti"] or "—")]
            if st.get("weeks_since_extraction"):
                rows.append(("Since extraction", f"{st['weeks_since_extraction']} weeks"))
            rows += st["socket"]
            if st.get("sinus_lift"):
                rows.append(("Sinus lift", str(st["sinus_lift"]).title()))
            rows += [("Ridge contour", st["ridge"]), ("Soft tissue", st["soft_tissue"]), ("Keratinised mucosa", st["km"])]
            kv_rows(s, x + 0.25, y + 0.05, w - 0.45, rows[:9], label_w=min(2.25, w * 0.5), size=14 if n < 3 else 12, gap=0.47, maxlen=36)

    def treatment(self):
        pl = self.p["plan"]
        s = self.new("treatment", "Treatment plan", "Surgical and prosthetic plan",
                     f"Surgery: {pl.get('surgery_type') or '—'}. Loading: {pl.get('loading') or '—'}. Definitive prosthesis: {pl.get('prosthetic') or '—'}.")
        if not s:
            return
        y = card(s, 0.6, 1.5, 6.0, 5.2, "Surgical plan")
        rows = [("Procedure", pl["procedure_type"]), ("Sites", pl.get("summary")), ("Surgical approach", pl.get("surgery_type")),
                ("Planned date", pl.get("surgery_date"))]
        if pl.get("sinus_lift"):
            rows.append(("Sinus lift", pl["sinus_lift"]))
        y2 = kv_rows(s, 0.85, y, 5.6, rows, label_w=2.1, size=14, gap=0.5, maxlen=60)
        text(s, 0.85, y2 + 0.1, 5.5, 0.35, "Grafting", size=13, color=GREY)
        text(s, 0.85, y2 + 0.45, 5.5, 1.3, [clip(pl.get("grafting") or "None planned", 160), (clip(pl.get("graft_material") or "", 100), {"color": GREY, "size": 13})], size=14)
        y = card(s, 6.9, 1.5, 5.85, 5.2, "Loading and prosthesis", accent=BLUE)
        text(s, 7.15, y, 5.4, 0.35, "Loading protocol", size=13, color=GREY)
        text(s, 7.15, y + 0.33, 5.4, 0.6, clip(pl.get("loading") or "—", 90), size=15)
        text(s, 7.15, y + 1.1, 5.4, 0.35, "Definitive prosthesis (Phase 1 plan)", size=13, color=GREY)
        text(s, 7.15, y + 1.43, 5.4, 1.6, clip(pl.get("prosthetic") or "—", 200), size=15)

    def implant_plan(self):
        imps = self.p["implants"]
        s = self.new("implant_plan", "Implant selection", "Implant plan",
                     "Implant per site with the bone measured on CBCT and the Implanr risk score.")
        if not s:
            return
        rows = [["Site", "Implant", "Ø × length", "Bone width", "Bone height", "Bone", "Risk"]]
        for i in imps[:8]:
            rows.append([[(i["position"], {"bold": True, "size": 14})], clip(i["sheet"].get("title") or f"{i.get('brand') or ''} {i.get('system') or ''}", 40),
                         _size(i), _mm_txt(i.get("bone_width")), _mm_txt(i.get("bone_height")), i.get("bone_type") or "—",
                         [(f"{i.get('risk_level') or '—'}" + (f" ({i['risk_score']})" if i.get("risk_score") is not None else ""),
                           {"color": _risk_colour(i.get("risk_level")), "bold": True})]])
        rh = 0.55 if len(rows) <= 5 else 0.42
        table(s, 0.6, 1.55, W - 1.2, rows, [0.8, 3.7, 1.75, 1.4, 1.45, 0.9, 2.13], size=14 if len(rows) <= 5 else 12, row_h=rh)
        st = self.p.get("student_text") or {}
        if st.get("rationale"):
            y = 1.55 + rh * len(rows) + 0.4
            bottom = min(6.75, y + 2.4)
            yy = card(s, 0.6, y, W - 1.2, bottom - y, "Rationale for implant selection", accent=BLUE)
            text(s, 0.85, yy, W - 1.7, bottom - yy - 0.5, clip(st["rationale"], 800), size=15 if len(st["rationale"]) < 450 else 12)
            text(s, 0.85, bottom - 0.45, W - 1.7, 0.35, f"Written by {st.get('updated_by_name') or 'the student'} in Implanr",
                 size=12, italic=True, color=GREY)

    def system(self, sh: Dict[str, Any]):
        missing = [label for label, v in sh["properties"] if not v]
        s = self.new("system", "Selected implant system", sh["title"],
                     "Properties from Implanr's implant data: " + (", ".join(sh.get("sources") or []) or "none on file") + ". "
                     + (f"Not yet recorded: {', '.join(missing).lower()}." if missing else ""))
        if not s:
            return
        rows = [["Property", "Detail"]] + [[label, clip(v, 150) if v else not_recorded()] for label, v in sh["properties"]]
        table(s, 0.6, 1.45, 8.3, rows, [2.5, 5.8], size=11, row_h=0.37, maxlen=150)
        y = card(s, 9.2, 1.45, 3.55, 3.2, "Manufacturer claims", accent=BLUE)
        text(s, 9.4, y, 3.2, 2.4, [clip(sh.get("claims") or "None recorded", 260),
                                  ("As reported by the manufacturer; not independent evidence.", {"italic": True, "color": GREY, "size": 11, "space_before": 6})], size=12)
        y = card(s, 9.2, 4.85, 3.55, 1.95, "Source")
        src = sh.get("sources") or ["Not recorded"]
        text(s, 9.4, y - 0.05, 3.2, 1.3, [clip("; ".join(src), 160)] + ([(f"Pages {sh['source_pages']}", {"color": GREY})] if sh.get("source_pages") else []), size=12)

    def components(self):
        imps = [i for i in self.p["implants"] if i["sheet"].get("found")]
        if not imps:
            return
        s = self.new("components", "Implant selection", "Drilling, components and torque",
                     "Drilling sequence from the Implanr drilling protocol for the planned bone type; check the full sequence in the manufacturer's IFU.")
        if not s:
            return
        rows = [["Site", "Implant", "Drilling sequence (bone)", "Insertion torque", "Cover screw / healing", "Prosthetic torque"]]
        for i in imps[:6]:
            sh = i["sheet"]
            props = dict(sh["properties"])
            steps = " → ".join(sh.get("drill_steps") or [])
            cover = sh.get("cover_screw") or (f"{sh['healing_abutments']} healing abutment option(s) in catalogue" if sh.get("healing_abutments") else None)
            rows.append([[(i["position"], {"bold": True, "size": 13})], f"{_size(i)}" + (f"\n{', '.join(sh['fixture_codes'][:1])}" if sh.get("fixture_codes") else ""),
                         (f"{clip(steps, 120)} ({i.get('bone_type') or 'D2'})" if steps else not_recorded()),
                         props.get("Recommended insertion torque") or not_recorded(),
                         cover or not_recorded(), clip(props.get("Prosthetic torque"), 80) if props.get("Prosthetic torque") else not_recorded()])
        rh = 0.75 if len(rows) <= 4 else 0.6
        table(s, 0.6, 1.5, W - 1.2, rows, [0.7, 1.8, 4.1, 1.6, 2.0, 1.93], size=11, row_h=rh, maxlen=130)

    def checks(self):
        ch = self.p["checks"]
        if not ch:
            return
        s = self.new("checks", "Planning checks", "Planning checks",
                     "Measured values against working ranges. Borderline and Review rows are prompts for discussion, not limits; the supervisor decides.")
        if not s:
            return
        rows = [["Site", "Check", "Measured", "Working range", "Basis", "Result"]]
        for c in ch[:11]:
            rows.append([c["site"], c["check"], c["measured"], c["needed"], c["rule"], status_runs(c["result"])])
        table(s, 0.6, 1.45, W - 1.2, rows, [0.9, 3.0, 1.95, 1.6, 3.15, 1.53], size=12, row_h=0.43, maxlen=60)
        text(s, 0.6, 6.55, W - 1.2, 0.35, "Working ranges are teaching defaults for discussion; clinical judgement decides.", size=11, italic=True, color=GREY)

    def timeline(self, phases):
        s = self.new("timeline", "Sequence", "Treatment sequence", "Dates appear only where they are recorded in the case.")
        if not s:
            return
        x0, y0, w = 0.6, 2.4, (W - 1.2) / 5
        rect(s, x0 + w / 2, y0 + 0.42, w * 4, 0.05, fill=LINE)
        for i, (num, name, when, done) in enumerate(phases):
            cx = x0 + i * w + w / 2
            circ = rect(s, cx - 0.45, y0, 0.9, 0.9, fill=TEAL if done else WHITE, line=TEAL if done else NAVY, shape=MSO_SHAPE.OVAL)
            circ.line.width = Pt(2)
            tf = circ.text_frame
            tf.paragraphs[0].alignment = PP_ALIGN.CENTER
            _run(tf.paragraphs[0], "✓" if done else num, 22, True, WHITE if done else NAVY)
            text(s, cx - w / 2 + 0.1, y0 + 1.1, w - 0.2, 0.4, f"Phase {num}", size=13, bold=True, color=TEAL, align=PP_ALIGN.CENTER)
            text(s, cx - w / 2 + 0.1, y0 + 1.45, w - 0.2, 0.9, name, size=15, bold=True, color=NAVY, align=PP_ALIGN.CENTER)
            text(s, cx - w / 2 + 0.1, y0 + 2.25, w - 0.2, 0.6, when or "—", size=13, color=GREY, align=PP_ALIGN.CENTER)
        if self.p["plan"].get("loading"):
            text(s, 0.6, 5.9, W - 1.2, 0.6, f"Loading: {clip(self.p['plan']['loading'], 100)}.", size=14, align=PP_ALIGN.CENTER)

    def approvals(self):
        p, a, c = self.p, self.p["approvals"], self.p["consent"]
        s = self.new("approvals", "Records", "Consent and Phase 1 approval", "Documentation status and the faculty comments given at Phase 1 approval.")
        if not s:
            return
        y = card(s, 0.6, 1.5, 4.6, 2.5, "Consent")
        kv_rows(s, 0.85, y, 4.2, [("Version", c.get("version")), ("Method", c.get("method")), ("Language", c.get("language")),
                                  ("Signed", c.get("signed_at"))], label_w=1.6, size=14, gap=0.43, maxlen=30)
        y = card(s, 0.6, 4.2, 4.6, 2.5, "Phase 1 record")
        kv_rows(s, 0.85, y, 4.2, [("Submitted", a.get("submitted")), ("Supervisor", a.get("supervisor_at")), ("In-Charge", a.get("incharge_at"))],
                label_w=1.6, size=14, gap=0.43, maxlen=30)
        y = card(s, 5.5, 1.5, 7.25, 2.5, "Supervising faculty", accent=BLUE)
        text(s, 5.75, y, 6.8, 1.7, f"“{clip(a.get('supervisor_notes') or 'No comment', 300)}”", size=15, italic=True)
        y = card(s, 5.5, 4.2, 7.25, 2.5, "Implant In-Charge", accent=BLUE)
        text(s, 5.75, y, 6.8, 1.7, f"“{clip(a.get('incharge_notes') or 'No comment', 300)}”", size=15, italic=True)

    def discussion(self, heading: str, text_heading: str):
        st = self.p.get("student_text") or {}
        pts = list(self.p.get("discussion") or []) + list(st.get("discussion_points") or [])
        s = self.new("discussion", "Discussion", heading,
                     "Rule-based points from the record, followed by the student's own points. " + " ".join(pts[6:]))
        if not s:
            return
        y = 1.55
        if st.get("rationale") and self.kind == "case":
            yy = card(s, 0.6, y, W - 1.2, 1.9, text_heading, accent=BLUE)
            text(s, 0.85, yy, W - 1.7, 1.1, clip(st["rationale"], 500), size=13)
            y += 2.1
        items = pts[: (6 if y < 2 else 4)] or ["No flags raised by the record."]
        for i, t in enumerate(items, 1):
            rect(s, 0.6, y, 0.5, 0.5, fill=TEAL, radius=0.5)
            text(s, 0.6, y, 0.5, 0.5, str(i), size=15, bold=True, color=WHITE, align=PP_ALIGN.CENTER, anchor=MSO_ANCHOR.MIDDLE)
            text(s, 1.3, y + 0.02, W - 1.9, 0.8, clip(t, 230), size=15)
            y += 0.86

    # ── case-only slides ──────────────────────────────────────────────
    def placed(self):
        ph = self.p["phases"]
        s = self.new("implant_plan", "Implant surgery", "Implants placed",
                     "Placed implants with lot number, insertion torque and stability, from Phases 2 and 3.")
        if not s:
            return
        rows = [["Site", "Implant", "Ø × length", "Lot", "Insertion torque", "ISQ (Ph 2)", "ISQ (Ph 3)", "Status"]]
        for r in ph["implant_rows"][:9]:
            rows.append([[(r["site"], {"bold": True, "size": 13})], clip(r["implant"], 34), r["size"], r["lot"], r["torque"], r["isq2"], r["isq3"], r["status"]])
        table(s, 0.6, 1.5, W - 1.2, rows, [0.75, 3.1, 1.6, 1.6, 1.5, 1.05, 1.05, 1.48], size=12, row_h=0.45)
        if len(rows) <= 6 and self.p["systems"]:
            sh = self.p["systems"][0]
            props = dict(sh["properties"])
            keyline = " · ".join(f"{k}: {v}" for k, v in props.items() if v and k in ("Connection", "Surface", "Platform switching", "Body design"))
            if keyline:
                y = card(s, 0.6, 1.5 + 0.45 * len(rows) + 0.4, W - 1.2, 1.5, f"{sh['title']} — key properties", accent=BLUE)
                text(s, 0.85, y, W - 1.7, 0.8, clip(keyline, 300), size=13)

    def surgery(self):
        ph = self.p["phases"]
        if not ph["surgery"] and not self.photos("2:clin") and not self.photos("2:rad"):
            return
        s = self.new("surgery", "Phase 2", "Implant surgery", "Surgical record from Phase 2.")
        if not s:
            return
        y = card(s, 0.6, 1.5, 5.6, 5.2, "Surgical record")
        kv_rows(s, 0.85, y, 5.2, ph["surgery"][:9] or [("Not recorded", "")], label_w=2.2, size=13, gap=0.5, maxlen=44)
        imgs = (self.photos("2:clin")[:1] + self.photos("2:rad")[:1]) or []
        for i, it in enumerate(imgs):
            picture_fit(s, it["path"], 6.5, 1.5 + i * 2.65, 6.23, 2.55, caption=it.get("label") or ("Post-operative radiograph" if i else "Surgery"))

    def healing(self):
        ph = self.p["phases"]
        imgs = self.photos("3:clin")[:1] + self.photos("3:rad")[:1]
        if not ph["healing"] and not imgs:
            return
        s = self.new("healing", "Phase 3", "Healing and second stage", "Healing and second-stage record from Phase 3.")
        if not s:
            return
        y = card(s, 0.6, 1.5, 5.6, 3.0, "Healing record")
        kv_rows(s, 0.85, y, 5.2, ph["healing"] or [("Not recorded", "")], label_w=2.4, size=14, gap=0.55, maxlen=40)
        for i, it in enumerate(imgs):
            picture_fit(s, it["path"], 6.5, 1.5 + i * 2.65, 6.23, 2.55, caption=it.get("label"))

    def prosthetic(self):
        ph = self.p["phases"]
        s = self.new("prosthetic", "Phase 4", "Prosthetic rehabilitation", "Final prosthesis and the recorded tightening torque per screw joint.")
        if not s:
            return
        y = card(s, 0.6, 1.5, 5.0, 5.2, "Prosthesis")
        yy = y
        for label, value in ph["prosthetic"][:8] or [("Not recorded", "—")]:
            long = len(str(value)) > 34
            text(s, 0.85, yy, 1.7, 0.5, label, size=12, color=GREY)
            text(s, 2.55, yy, 2.95, 0.9 if long else 0.5, clip(value, 90), size=13)
            yy += 0.85 if long else 0.5
        rows = [["Site", "Screw joint", "Phase 2", "Phase 3", "Phase 4"]]
        for r in ph["torque_rows"][:10]:
            rows.append([r["site"], clip(r["joint"], 24), r["p2"], r["p3"], r["p4"]])
        if len(rows) > 1:
            text(s, 5.9, 1.5, 6.8, 0.4, "Tightening torque record", size=15, bold=True, color=NAVY)
            table(s, 5.9, 1.95, 6.83, rows, [0.75, 2.0, 1.36, 1.36, 1.36], size=11, row_h=0.4, maxlen=30)
        else:
            text(s, 5.9, 1.5, 6.8, 0.8, "No tightening torque recorded for this case.", size=14, color=GREY)

    def outcome(self):
        before, after = self.photos("1:clin"), self.photos("4:clin")
        if not before and not after:
            return
        s = self.new("outcome", "Outcome", "Before and after", "Pre-operative photographs (Phase 1) against the delivered prosthesis (Phase 4).")
        if not s:
            return
        pairs = max(1, min(2, max(len(before), len(after))))
        h = (5.3 - 0.25 * (pairs - 1)) / pairs
        for i in range(pairs):
            y = 1.45 + i * (h + 0.25)
            b = before[i] if i < len(before) else None
            a = after[i] if i < len(after) else None
            picture_fit(s, b["path"] if b else None, 0.6, y, 5.9, h, caption=f"Before · {b.get('label') or 'Phase 1'}" if b else "Before · not recorded")
            picture_fit(s, a["path"] if a else None, 6.83, y, 5.9, h, caption=f"After · {a.get('label') or 'Phase 4'}" if a else "After · not recorded")

    def rad_series(self):
        series = [(f"Phase {n}", self.photos(f"{n}:rad")[:1]) for n in (1, 2, 3, 4)]
        series = [(lbl, it[0]) for lbl, it in series if it]
        if len(series) < 2:
            return
        s = self.new("rad_series", "Radiographic follow-through", "Radiographs across the treatment",
                     "One radiograph per phase, fitted without cropping.")
        if not s:
            return
        n = len(series)
        gap = 0.25
        w = (W - 1.2 - gap * (n - 1)) / n
        for i, (lbl, it) in enumerate(series):
            picture_fit(s, it["path"], 0.6 + i * (w + gap), 1.6, w, 4.9, caption=f"{lbl} · {it.get('label') or ''}".strip(" ·"))

    def comments(self):
        cm = self.p["phases"]["comments"]
        if not cm:
            return
        s = self.new("approvals", "Records", "Faculty comments across the case", "Comments given at each phase approval.")
        if not s:
            return
        y = 1.5
        for who, txt in cm[:7]:
            text(s, 0.6, y, 2.6, 0.6, who, size=13, bold=True, color=NAVY)
            text(s, 3.3, y, W - 3.9, 0.7, f"“{clip(txt, 220)}”", size=13, italic=True)
            y += 0.75

    # ── build ─────────────────────────────────────────────────────────
    def build(self) -> Tuple[bytes, int]:
        p = self.p
        self.title()
        self.profile()
        self.medical()
        self.dental()
        if self.kind == "pre_surgical":
            self.occlusal()
            self.photo_grid("photos", "Clinical photographs", "Intraoral photographs", self.photos("1:clin"),
                            "Phase 1 photographs from the Patient Photograph section.")
            self.radiographs_pre()
            self.site_plan()
            self.treatment()
            self.implant_plan()
            for sh in p["systems"]:
                self.system(sh)
            self.components()
            self.checks()
            self.timeline([("1", "Diagnosis & treatment planning", f"Approved {p['approvals'].get('supervisor_at') or ''}".strip(), True),
                           ("2", "Implant surgery", f"Planned {p['plan'].get('surgery_date')}" if p["plan"].get("surgery_date") else "To be scheduled", False),
                           ("3", "Healing & second stage", "To be scheduled", False), ("4", "Prosthetic rehabilitation", "To be scheduled", False),
                           ("5", "Maintenance", "Recalls after delivery", False)])
            self.approvals()
            self.discussion("Points for discussion", "")
        else:
            self.photo_grid("photos", "Pre-operative", "Pre-operative photographs", self.photos("1:clin"), "Phase 1 photographs.")
            self.radiographs_pre()
            self.site_plan()
            self.treatment()
            for sh in p["systems"]:
                self.system(sh)
            self.placed()
            self.surgery()
            self.healing()
            self.prosthetic()
            self.outcome()
            self.rad_series()
            self.timeline([(n, name, when, bool(when) and n != "5") for n, name, when in p["phases"]["timeline"]])
            self.comments()
            self.discussion("Outcome and discussion", "Outcome and reflection")
        cp = self.prs.core_properties
        cp.title = f"{p['meta']['case_code']} — {p['meta']['title']}"
        cp.author = "Implanr"
        cp.subject = cp.keywords = cp.comments = ""
        cp.last_modified_by = "Implanr"
        out = io.BytesIO()
        self.prs.save(out)
        return out.getvalue(), self.n


def _isnum(v: Any) -> bool:
    try:
        float(v)
        return True
    except (TypeError, ValueError):
        return False


def _mm_txt(v: Any) -> str:
    return f"{float(v):.1f} mm" if _isnum(v) and float(v) > 0 else "—"


def _size(i: Dict[str, Any]) -> str:
    d, l = i.get("diameter"), i.get("length")
    return f"Ø{float(d):.1f} × {float(l):g} mm" if _isnum(d) and _isnum(l) else "—"


def render(payload: Dict[str, Any], logo: Optional[bytes] = None) -> Tuple[bytes, int]:
    return Deck(payload, logo).build()
