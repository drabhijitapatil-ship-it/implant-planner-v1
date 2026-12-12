"""Forest plot, funnel plot and PRISMA 2020 flow diagram.

One geometry is drawn to two back-ends: SVG (shown in the app with react-native-svg)
and PNG via Pillow (embedded in the Word report). No matplotlib dependency.
"""
from __future__ import annotations

import io
import math
from typing import Optional
from xml.sax.saxutils import escape

from PIL import Image, ImageDraw, ImageFont

INK = "#1A2332"
SUB = "#546E7A"
BLUE = "#1E88E5"
GREY = "#B0BEC5"
FILL = "#E3F2FD"


class Canvas:
    def __init__(self, w: int, h: int):
        self.w, self.h = w, h
        self.items: list[tuple] = []

    def line(self, x1, y1, x2, y2, color=INK, width=1.5, dash=False):
        self.items.append(("line", x1, y1, x2, y2, color, width, dash))

    def rect(self, x, y, w, h, fill=INK, stroke=None):
        self.items.append(("rect", x, y, w, h, fill, stroke))

    def poly(self, pts, fill=INK, stroke=None):
        self.items.append(("poly", pts, fill, stroke))

    def text(self, x, y, s, size=12, color=INK, anchor="start", bold=False):
        self.items.append(("text", x, y, str(s), size, color, anchor, bold))

    def circle(self, x, y, r, fill=BLUE, stroke=None):
        self.items.append(("circle", x, y, r, fill, stroke))

    # ---- back-ends
    def svg(self) -> str:
        out = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {self.w} {self.h}" width="{self.w}" height="{self.h}" font-family="Helvetica, Arial, sans-serif">',
               f'<rect x="0" y="0" width="{self.w}" height="{self.h}" fill="#FFFFFF"/>']
        for it in self.items:
            k = it[0]
            if k == "line":
                _, x1, y1, x2, y2, c, wd, dash = it
                d = ' stroke-dasharray="4 3"' if dash else ""
                out.append(f'<line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" stroke="{c}" stroke-width="{wd}"{d}/>')
            elif k == "rect":
                _, x, y, w, h, f, s = it
                st = f' stroke="{s}" stroke-width="1.2"' if s else ""
                out.append(f'<rect x="{x:.1f}" y="{y:.1f}" width="{w:.1f}" height="{h:.1f}" fill="{f}"{st}/>')
            elif k == "poly":
                _, pts, f, s = it
                st = f' stroke="{s}" stroke-width="1.2"' if s else ""
                out.append(f'<polygon points="{" ".join(f"{a:.1f},{b:.1f}" for a, b in pts)}" fill="{f}"{st}/>')
            elif k == "text":
                _, x, y, s, size, c, anchor, bold = it
                fw = ' font-weight="bold"' if bold else ""
                out.append(f'<text x="{x:.1f}" y="{y:.1f}" font-size="{size}" fill="{c}" text-anchor="{anchor}"{fw}>{escape(s)}</text>')
            elif k == "circle":
                _, x, y, r, f, s = it
                st = f' stroke="{s}" stroke-width="1"' if s else ""
                out.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{r:.1f}" fill="{f}"{st}/>')
        out.append("</svg>")
        return "".join(out)

    def png(self, scale: float = 2.0) -> bytes:
        img = Image.new("RGB", (int(self.w * scale), int(self.h * scale)), "white")
        dr = ImageDraw.Draw(img)
        fonts: dict = {}

        def font(size, bold):
            key = (size, bold)
            if key not in fonts:
                for name in (("DejaVuSans-Bold.ttf" if bold else "DejaVuSans.ttf"), ("Arial Bold.ttf" if bold else "Arial.ttf")):
                    try:
                        fonts[key] = ImageFont.truetype(name, int(size * scale))
                        break
                    except OSError:
                        continue
                else:
                    fonts[key] = ImageFont.load_default()
            return fonts[key]

        S = scale
        for it in self.items:
            k = it[0]
            if k == "line":
                _, x1, y1, x2, y2, c, wd, dash = it
                if dash:
                    n = max(1, int(math.hypot(x2 - x1, y2 - y1) / 7))
                    for i in range(n):
                        if i % 2 == 0:
                            a, b = i / n, min(1, (i + 1) / n)
                            dr.line([(S * (x1 + (x2 - x1) * a), S * (y1 + (y2 - y1) * a)), (S * (x1 + (x2 - x1) * b), S * (y1 + (y2 - y1) * b))], fill=c, width=max(1, int(wd * S)))
                else:
                    dr.line([(S * x1, S * y1), (S * x2, S * y2)], fill=c, width=max(1, int(wd * S)))
            elif k == "rect":
                _, x, y, w, h, f, s = it
                dr.rectangle([S * x, S * y, S * (x + w), S * (y + h)], fill=f, outline=s, width=max(1, int(1.2 * S)) if s else 0)
            elif k == "poly":
                _, pts, f, s = it
                dr.polygon([(S * a, S * b) for a, b in pts], fill=f, outline=s)
            elif k == "text":
                _, x, y, s, size, c, anchor, bold = it
                ft = font(size, bold)
                tw = dr.textlength(s, font=ft)
                xx = S * x - (tw if anchor == "end" else tw / 2 if anchor == "middle" else 0)
                dr.text((xx, S * y - size * S * 0.85), s, fill=c, font=ft)
            elif k == "circle":
                _, x, y, r, f, s = it
                dr.ellipse([S * (x - r), S * (y - r), S * (x + r), S * (y + r)], fill=f, outline=s)
        buf = io.BytesIO()
        img.save(buf, "PNG")
        return buf.getvalue()


def _fmt(v: float, dp: int = 2) -> str:
    return f"{v:.{dp}f}".replace("-", "−")


def _nice_ticks(lo: float, hi: float, n: int = 5) -> list[float]:
    span = hi - lo
    if span <= 0:
        return [lo]
    raw = span / n
    mag = 10 ** math.floor(math.log10(raw))
    step = min((m * mag for m in (1, 2, 2.5, 5, 10)), key=lambda s: abs(span / s - n))
    start = math.ceil(lo / step) * step
    ticks = []
    t = start
    while t <= hi + 1e-9:
        ticks.append(round(t, 10))
        t += step
    return ticks


def forest_plot(rows: list[dict], pooled: list[dict], measure_label: str, ratio: bool = False, favours=("Favours intervention", "Favours comparator"),
                null_value: Optional[float] = None, title: str = "", dp: int = 2) -> Canvas:
    """rows: [{label, est, lo, hi, weight}] on the display scale; pooled: [{label, est, lo, hi, pi: [lo, hi] | None}]."""
    left_w, right_w, plot_w = 240, 230, 320
    row_h = 24
    top = 60 if title else 40
    h = top + row_h * (len(rows) + 1) + 34 * len(pooled) + 70
    W = left_w + plot_w + right_w
    c = Canvas(W, h)
    if title:
        c.text(12, 24, title, 15, INK, bold=True)
    vals = [v for r in rows for v in (r["lo"], r["hi"]) if v is not None and math.isfinite(v)]
    vals += [v for p in pooled for v in ((p.get("pi") or [p["lo"], p["hi"]]) + [p["lo"], p["hi"]]) if v is not None and math.isfinite(v)]
    nv = null_value if null_value is not None else (1.0 if ratio else 0.0)
    vals.append(nv)
    if ratio:
        vals = [v for v in vals if v > 0]
        lo, hi = math.log(min(vals)), math.log(max(vals))
    else:
        lo, hi = min(vals), max(vals)
    pad = (hi - lo) * 0.08 or 0.5
    lo, hi = lo - pad, hi + pad

    def X(v):
        vv = math.log(v) if ratio else v
        return left_w + (vv - lo) / (hi - lo) * plot_w

    y0 = top
    c.text(12, y0, "Study", 12, SUB, bold=True)
    c.text(left_w + plot_w + 12, y0, f"{measure_label} [95% CI]", 12, SUB, bold=True)
    c.text(W - 12, y0, "Weight", 12, SUB, "end", bold=True)
    maxw = max([r.get("weight") or 0 for r in rows] + [1])
    y = y0 + row_h
    for r in rows:
        yy = y - 4
        c.text(12, y, r["label"][:34], 12)
        if r["lo"] is not None and r["hi"] is not None:
            c.line(X(max(r["lo"], math.exp(lo) if ratio else lo)), yy, X(min(r["hi"], math.exp(hi) if ratio else hi)), yy, INK, 1.4)
            sz = 4 + 8 * math.sqrt((r.get("weight") or 0) / maxw)
            c.rect(X(r["est"]) - sz / 2, yy - sz / 2, sz, sz, BLUE)
        c.text(left_w + plot_w + 12, y, f"{_fmt(r['est'], dp)} [{_fmt(r['lo'], dp)}, {_fmt(r['hi'], dp)}]", 12)
        if r.get("weight") is not None:
            c.text(W - 12, y, f"{r['weight']:.1f}%", 12, SUB, "end")
        y += row_h
    y += 6
    for p in pooled:
        yy = y - 4
        c.text(12, y, p["label"][:40], 12, INK, bold=True)
        if p.get("pi"):
            c.line(X(p["pi"][0]), yy, X(p["pi"][1]), yy, SUB, 1.2, dash=True)
        c.poly([(X(p["lo"]), yy), (X(p["est"]), yy - 7), (X(p["hi"]), yy), (X(p["est"]), yy + 7)], INK)
        c.text(left_w + plot_w + 12, y, f"{_fmt(p['est'], dp)} [{_fmt(p['lo'], dp)}, {_fmt(p['hi'], dp)}]", 12, INK, bold=True)
        if p.get("note"):
            c.text(12, y + 14, p["note"][:90], 10, SUB)
        y += 34
    axis_y = y + 4
    c.line(X(nv), y0 + 8, X(nv), axis_y, GREY, 1.2)
    c.line(left_w, axis_y, left_w + plot_w, axis_y, INK, 1.2)
    ticks = _nice_ticks(lo, hi, 5)
    for t in ticks:
        tv = math.exp(t) if ratio else t
        xx = left_w + (t - lo) / (hi - lo) * plot_w
        c.line(xx, axis_y, xx, axis_y + 4, INK, 1)
        c.text(xx, axis_y + 17, _fmt(tv, 2), 10, SUB, "middle")
    c.text(X(nv) - 6, axis_y + 34, f"← {favours[0]}", 11, SUB, "end")
    c.text(X(nv) + 6, axis_y + 34, f"{favours[1]} →", 11, SUB)
    return c


def funnel_plot(yi: list[float], sei: list[float], estimate: float, measure_label: str, ratio: bool = False) -> Canvas:
    W, H, L, B, T, R = 520, 380, 70, 50, 30, 20
    c = Canvas(W, H)
    max_se = max(sei + [0.01]) * 1.1
    xs = yi + [estimate - 1.96 * max_se, estimate + 1.96 * max_se]
    lo, hi = min(xs), max(xs)
    pad = (hi - lo) * 0.05 or 0.5
    lo, hi = lo - pad, hi + pad

    def X(v):
        return L + (v - lo) / (hi - lo) * (W - L - R)

    def Y(se):
        return T + se / max_se * (H - T - B)

    c.poly([(X(estimate), Y(0)), (X(estimate - 1.96 * max_se), Y(max_se)), (X(estimate + 1.96 * max_se), Y(max_se))], FILL)
    c.line(X(estimate), Y(0), X(estimate), Y(max_se), INK, 1.2)
    c.line(X(estimate), Y(0), X(estimate - 1.96 * max_se), Y(max_se), SUB, 1, dash=True)
    c.line(X(estimate), Y(0), X(estimate + 1.96 * max_se), Y(max_se), SUB, 1, dash=True)
    for y, s in zip(yi, sei):
        c.circle(X(y), Y(s), 4.5, BLUE, "#FFFFFF")
    c.line(L, H - B, W - R, H - B, INK, 1)
    c.line(L, T, L, H - B, INK, 1)
    for t in _nice_ticks(lo, hi, 5):
        xx = X(t)
        c.line(xx, H - B, xx, H - B + 4, INK, 1)
        c.text(xx, H - B + 18, _fmt(math.exp(t) if ratio else t, 2), 10, SUB, "middle")
    for t in _nice_ticks(0, max_se, 4):
        yy = Y(t)
        c.line(L - 4, yy, L, yy, INK, 1)
        c.text(L - 8, yy + 4, _fmt(t, 2), 10, SUB, "end")
    c.text((L + W - R) / 2, H - 10, measure_label + (" (log scale)" if ratio else ""), 12, SUB, "middle")
    c.text(16, T - 10, "Standard error", 11, SUB)
    return c


def prisma_flow(counts: dict) -> Canvas:
    W, H = 760, 640
    c = Canvas(W, H)
    bw, bh = 300, 70

    def box(x, y, lines, w=bw, h=bh, shade=False):
        c.rect(x, y, w, h, FILL if shade else "#FFFFFF", INK)
        for i, ln in enumerate(lines):
            c.text(x + 10, y + 20 + i * 16, ln[:52], 12, INK, bold=(i == 0))

    def arrow(x1, y1, x2, y2):
        c.line(x1, y1, x2, y2, INK, 1.3)
        if y2 > y1 and abs(x2 - x1) < 1:
            c.poly([(x2 - 5, y2 - 8), (x2 + 5, y2 - 8), (x2, y2)], INK)
        else:
            c.poly([(x2 - 8, y2 - 5), (x2 - 8, y2 + 5), (x2, y2)], INK)

    idf = counts["identified"]
    c.text(20, 26, "Identification of studies via databases and registers (PRISMA 2020)", 14, INK, bold=True)
    dbs = sum(idf["databases"].values())
    regs = sum(idf["registers"].values())
    box(20, 50, [f"Records identified (n = {dbs + regs})", f"Databases (n = {dbs})", f"Registers (n = {regs})"], h=82)
    rm = counts["removed_before_screening"]
    box(420, 50, ["Records removed before screening", f"Duplicates (n = {rm['duplicates']})", f"Removed by automation (n = {rm['automation']})"], w=320, h=82)
    arrow(320, 91, 420, 91)
    box(20, 170, [f"Records screened (n = {counts['screened']})"] + ([f"Still to screen (n = {counts['pending_ta']})"] if counts.get("pending_ta") else []))
    box(420, 170, [f"Records excluded (n = {counts['excluded_ta']})"], w=320)
    arrow(170, 132, 170, 170)
    arrow(320, 205, 420, 205)
    box(20, 280, [f"Reports sought for retrieval (n = {counts['sought']})"])
    box(420, 280, [f"Reports not retrieved (n = {counts['not_retrieved']})"], w=320)
    arrow(170, 240, 170, 280)
    arrow(320, 315, 420, 315)
    box(20, 390, [f"Reports assessed for eligibility (n = {counts['assessed']})"] + ([f"Still to assess (n = {counts['pending_ft']})"] if counts.get("pending_ft") else []))
    reasons = counts.get("excluded_ft_reasons") or {}
    rl = [f"Reports excluded (n = {counts['excluded_ft']})"] + [f"{k[:36]} (n = {v})" for k, v in list(reasons.items())[:5]]
    box(420, 390, rl, w=320, h=max(70, 22 + 16 * len(rl)))
    arrow(170, 350, 170, 390)
    arrow(320, 425, 420, 425)
    box(20, 520, [f"Studies included in review (n = {counts['included_studies']})", f"Reports of included studies (n = {counts['included_reports']})"], shade=True)
    arrow(170, 460, 170, 520)
    if counts.get("other_methods_screened"):
        c.text(420, 560, f"Other methods: {counts['other_methods_screened']} assessed, {counts['other_methods_included']} included", 11, SUB)
    return c
