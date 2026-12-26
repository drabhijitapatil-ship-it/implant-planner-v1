"""Screw torque section of the server-made case report (fpdf). Data comes from screw_torque.torque_report,
the same source the app's EXPORT / PRINT summary uses, so the two PDFs always agree."""
from typing import Any, Callable, Dict, List

PURPLE, GREY, RED, AMBER, BLACK = (69, 39, 160), (90, 90, 90), (198, 40, 40), (180, 70, 0), (0, 0, 0)
METHOD = {"hand_tightened": "Hand-tightened", "not_recorded": "Not recorded"}


def render(pdf, safe: Callable[[Any], str], add_section_title: Callable, report: Dict[str, Any], cmp: Dict[str, Any]) -> None:
    if report["empty"] and not any(cmp["prosthesis"].values()):
        return
    latin = safe
    safe = lambda t: latin(str(t).replace("\u2013", "-").replace("\u2014", "-").replace("\u2265", ">=").replace("\u00d7", "x"))  # noqa: E731
    width = pdf.w - pdf.l_margin - pdf.r_margin

    def room(mm: float):
        if pdf.get_y() + mm > pdf.h - pdf.b_margin:
            pdf.add_page()

    def line(text: str, style: str = "", size: float = 9, color=BLACK):
        pdf.set_font("Helvetica", style, size)
        pdf.set_text_color(*color)
        pdf.set_x(pdf.l_margin)
        pdf.multi_cell(width, 5, safe(text))
        pdf.set_text_color(*BLACK)

    def table(heads: List[str], shares: List[float], rows: List[Dict[str, Any]]):
        """rows: {cells: [str], colors: {index: rgb}}. Cells wrap; a row never splits across pages; heads repeat."""
        w = [width * x / sum(shares) for x in shares]

        def head():
            pdf.set_font("Helvetica", "B", 8.5)
            pdf.set_fill_color(237, 231, 246)
            pdf.set_x(pdf.l_margin)
            for h, ww in zip(heads, w):
                pdf.cell(ww, 7, safe(h), border=1, fill=True)
            pdf.ln(7)

        def wrap(text: str, ww: float) -> List[str]:
            out: List[str] = []
            for part in safe(text).split("\n"):
                cur = ""
                for word in part.split(" "):
                    trial = f"{cur} {word}".strip()
                    if pdf.get_string_width(trial) <= ww - 3:
                        cur = trial
                        continue
                    if cur:
                        out.append(cur)
                    while pdf.get_string_width(word) > ww - 3:
                        n = max(1, next((k for k in range(len(word), 0, -1) if pdf.get_string_width(word[:k]) <= ww - 3), 1))
                        out.append(word[:n])
                        word = word[n:]
                    cur = word
                out.append(cur)
            return out

        room(22)
        pdf.set_draw_color(190, 190, 200)
        head()
        for r in rows:
            pdf.set_font("Helvetica", "", 8.5)
            cells = [wrap(str(c or "-"), ww) for c, ww in zip(r["cells"], w)]
            h = max(len(c) for c in cells) * 4.2 + 2.4
            if pdf.get_y() + h > pdf.h - pdf.b_margin:
                pdf.add_page()
                head()
                pdf.set_font("Helvetica", "", 8.5)
            x, y = pdf.l_margin, pdf.get_y()
            for i, (c, ww) in enumerate(zip(cells, w)):
                pdf.rect(x, y, ww, h)
                pdf.set_text_color(*r.get("colors", {}).get(i, BLACK))
                for n, t in enumerate(c):
                    pdf.set_xy(x + 0.5, y + 1.2 + n * 4.2)
                    pdf.cell(ww - 1, 4.2, t)
                x += ww
            pdf.set_text_color(*BLACK)
            pdf.set_xy(pdf.l_margin, y + h)

    room(60)
    add_section_title("Prosthesis & Screw Torque", *PURPLE)
    p = cmp["prosthesis"]
    for label, key in (("Final prosthesis", "final"), ("Provisional, Phase 2", "provisional_phase2"), ("Provisional, Phase 3", "provisional_phase3")):
        if p.get(key) and not (key == "provisional_phase3" and p.get(key) == p.get("provisional_phase2")):
            line(f"{label}: {p[key]}")

    if cmp["rows"]:
        pdf.ln(2)
        room(30)
        line("Summary, all phases", "B", 10, PURPLE)
        rows = []
        for r in cmp["rows"]:
            cells, colors = [r["fdi"], r["label"]], {}
            for i, col in enumerate(("phase2", "phase3", "phase4")):
                c = r.get(col)
                if not c:
                    cells.append("-")
                    continue
                txt = f"{c['applied_ncm']} Ncm" if c.get("applied_ncm") is not None else METHOD.get(c.get("method"), "Not recorded")
                if c.get("delta"):
                    txt += f" ({'+' if c['delta'] > 0 else ''}{c['delta']})"
                cells.append(txt)
                if c.get("deviation") in ("below", "above"):
                    colors[2 + i] = RED
                elif c.get("delta"):
                    colors[2 + i] = AMBER
            rows.append({"cells": cells, "colors": colors})
        table(["Site", "Screw joint", "Phase 2", "Phase 3", "Phase 4 final"], [13, 40, 40, 40, 40], rows)
        line("Brackets show the change from the previous phase. Red is outside the manufacturer's recommended torque.", "I", 8, GREY)

    for s in report["sections"]:
        pdf.ln(3)
        room(45)
        line(s["title"], "B", 10, PURPLE)
        if s.get("prosthesis"):
            line(f"Prosthesis: {s['prosthesis']}")
        if s["details"]:
            line(", ".join(x for x in s["details"] if x), "", 8.5, GREY)
        if s["rows"]:
            table(["Site", "Screw joint", "Applied", "Recommended", "Result", "Details"], [13, 32, 25, 27, 33, 60],
                  [{"cells": [r["fdi"], r["joint"], r["applied"], r["recommended"], r["result"], ". ".join(r["checks"] + r["notes"])],
                    "colors": {2: RED, 4: RED} if r["flag"] else {}} for r in s["rows"]])
        else:
            line("No screw torque recorded.", "I", 8.5, GREY)
        for label, key in (("Torque wrench", "wrenches"), ("Cement", "cement"), ("Recorded by", "recorded")):
            if s[key]:
                line(f"{label}: " + "; ".join(s[key]), "", 8.5, GREY)

    if report["events"]:
        pdf.ln(3)
        room(45)
        line("Phase 5 - Screw Checks at Recall", "B", 10, PURPLE)
        table(["Date", "Site", "Screw joint", "Finding", "Torque", "Details"], [22, 13, 32, 42, 25, 56],
              [{"cells": [e["date"], e["fdi"], e["joint"], e["finding"], e["applied"], ". ".join(e["notes"])], "colors": {3: RED} if e["flag"] else {}}
               for e in report["events"]])
        wr = list(dict.fromkeys(e["wrench"] for e in report["events"] if e.get("wrench")))
        if wr:
            line("Torque wrench: " + "; ".join(wr), "", 8.5, GREY)

    if report["loading"]:
        pdf.ln(3)
        room(30)
        line("Loading Dates", "B", 10, PURPLE)
        table(["Site", "First loading", "Loaded with", "Final loading"], [13, 35, 90, 35],
              [{"cells": [x["fdi"], x.get("loading_date"), (x.get("label") or "").replace("Loaded with ", "").capitalize(), x.get("final_loading_date")]}
               for x in report["loading"]])
    if not report["empty"]:
        line("Torque values are those read from the torque wrench by the clinician. Recommended values are the manufacturer's.", "I", 8, GREY)
    pdf.ln(4)
