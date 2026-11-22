"""Case album renderers — Pillow PNG, reportlab PDF, python-pptx PPTX from the same page JSON."""
import io
from typing import Any, Callable, Dict, List, Optional, Tuple

from PIL import Image, ImageDraw, ImageFont

from case_album_pages import BACKDROPS, FORMATS, FONT_BOLD, FONT_REG


# ═════════════════════════ renderers ═════════════════════════
def _hex(c: str) -> Tuple[int, int, int]:
    c = c.lstrip("#")
    return int(c[0:2], 16), int(c[2:4], 16), int(c[4:6], 16)


# FreeSans may not be installed on every server (e.g. Amazon Linux); try the
# usual alternatives, then Pillow's built-in font, so exports never fail.
_FONT_FALLBACKS = {
    False: [FONT_REG, "/usr/share/fonts/dejavu/DejaVuSans.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
            "/usr/share/fonts/liberation/LiberationSans-Regular.ttf", "/Library/Fonts/Arial.ttf"],
    True: [FONT_BOLD, "/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
           "/usr/share/fonts/liberation/LiberationSans-Bold.ttf", "/Library/Fonts/Arial Bold.ttf"],
}


def _font(size: int, bold=False) -> ImageFont.FreeTypeFont:
    size = max(8, int(size))
    for path in _FONT_FALLBACKS[bool(bold)]:
        try:
            return ImageFont.truetype(path, size)
        except OSError:
            continue
    return ImageFont.load_default(size)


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


def render_pptx(pages: List[Dict[str, Any]], fmt: str, loader, title: str) -> bytes:
    """§12 — one slide per page; every photo is a separate picture, captions are editable text boxes."""
    from pptx import Presentation
    from pptx.dml.color import RGBColor
    from pptx.enum.shapes import MSO_SHAPE
    from pptx.util import Emu, Pt
    Wmm, Hmm = FORMATS[fmt]["mm"]
    prs = Presentation()
    prs.slide_width, prs.slide_height = Emu(int(Wmm * 36000)), Emu(int(Hmm * 36000))
    W, H = prs.slide_width, prs.slide_height
    blank = prs.slide_layouts[6]

    def rgb(h):
        return RGBColor(*_hex(h))

    for page in pages:
        th = BACKDROPS[page["backdrop"]]
        u = page["unit"] * W
        sl = prs.slides.add_slide(blank)
        bg = sl.background.fill
        bg.solid()
        bg.fore_color.rgb = rgb(th["bg"])

        def px(v):
            return int(v * W)

        def tb(x, y, w, h, text, size_emu, bold=False, color="fg"):
            box = sl.shapes.add_textbox(Emu(int(x)), Emu(int(y)), Emu(max(int(w), 1)), Emu(max(int(h), 1)))
            tf = box.text_frame
            tf.word_wrap = True
            tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = 0
            p = tf.paragraphs[0]
            p.text = text
            p.font.size = Pt(max(6, size_emu / 12700))
            p.font.bold = bold
            p.font.color.rgb = rgb(th[color])
            p.font.name = "Arial"

        hd = page["header"]
        tb(px(0.035), px(0.03), W * 0.6, u * 1.2, hd["kicker"], u * 0.9, True, "accent")
        tb(px(0.035), px(0.03) + u * 1.3, W * 0.8, u * 2.2, hd["title"], u * 1.8, True)
        if hd.get("sub"):
            tb(px(0.035), px(0.03) + u * 3.5, W * 0.8, u * 1.2, hd["sub"], u * 0.95, False, "muted")
        if hd.get("right"):
            tb(W * 0.55, px(0.03), W * 0.415, u * 1.2, hd["right"], u * 0.95, False, "muted")
        for bl in page["blocks"]:
            if bl.get("heading"):
                tb(px(bl["x"]), px(bl["y"]), px(bl["w"]), u * 1.3, bl["heading"], u * 1.05, True)
            for c in bl["cells"]:
                x, y, w, h = px(c["x"]), px(c["y"]), px(c["w"]), px(c["h"])
                cap_h = u * 2.1 if (c.get("label") or c.get("date")) else 0
                head_h = u * 1.3 if c.get("heading") else 0
                if c.get("heading"):
                    tb(x, y, w, head_h, c["heading"], u * 0.9, True, "muted")
                iy, ih = y + head_h, h - cap_h - head_h
                if c["type"] != "photo":
                    continue
                pic = loader(c)
                if pic is not None:
                    tw, tht = max(1, int(w / 9525 * 2)), max(1, int(ih / 9525 * 2))
                    pic = _fit_image(pic, tw, tht, c.get("fit", "cover"))
                    pw, ph = pic.size[0] / tw * w, pic.size[1] / tht * ih
                    buf = io.BytesIO()
                    pic.save(buf, "JPEG", quality=90)
                    buf.seek(0)
                    sl.shapes.add_picture(buf, Emu(int(x + (w - pw) / 2)), Emu(int(iy + (ih - ph) / 2)), Emu(int(pw)), Emu(int(ph)))
                cap = " ".join(s_ for s_ in [f"{c['number']}." if c.get("number") else "", c.get("label") or ""] if s_)
                if cap:
                    tb(x, iy + ih + u * 0.3, w, u, cap, u * 0.9, True)
                if c.get("date"):
                    tb(x, iy + ih + u * 1.3, w, u, c["date"], u * 0.75, False, "muted")
        for para in page.get("paragraphs", []):
            tb(px(para["x"]), px(para["y"]), px(para["w"]), px(para["h"]), para["text"], u * para.get("size", 1.0), False, para.get("color", "fg"))
        for t in page.get("texts", []):
            tb(px(t["x"]), px(t["y"]), px(t["w"]), u * 1.4, t["text"], u * t.get("size", 1.0), t.get("weight") == "bold", t.get("color", "fg"))
        for pnl in page.get("panels", []):
            x, y, w, h = px(pnl["x"]), px(pnl["y"]), px(pnl["w"]), px(pnl["h"])
            shp = sl.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, Emu(x), Emu(y), Emu(w), Emu(h))
            shp.fill.solid()
            shp.fill.fore_color.rgb = rgb(th["panel"])
            shp.line.fill.background()
            tb(x + u, y + u * 0.8, w - 2 * u, u * 1.3, pnl["title"], u * 1.05, True, "accent")
            ry = y + u * 2.6
            step = max(u * 1.5, (h - u * 3) / max(1, len(pnl["rows"])))
            for k, v in pnl["rows"]:
                if ry + u > y + h:
                    break
                tb(x + u, ry, w * 0.36, u * 1.2, k, u * 0.8, False, "muted")
                tb(x + u + w * 0.38, ry, w * 0.58, u * 1.2, str(v), u * 0.85, True)
                ry += step
        if page.get("footer"):
            tb(px(0.035), H - px(0.03) - u, W * 0.8, u * 1.2, page["footer"], u * 0.8, False, "muted")
    out = io.BytesIO()
    prs.save(out)
    return out.getvalue()


