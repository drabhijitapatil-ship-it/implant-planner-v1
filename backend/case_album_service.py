"""AlbumService — case context, requirement matching, page resolution, approval state (spec §11–12)."""
import hashlib
import json
from typing import Any, Callable, Dict, List, Optional

from case_number import case_label
from case_photos_service import PhotoService
from photo_protocol_modules import TOOTH_NAMES, resolve_case_protocol
from photo_protocol_seed import TABS, VIEW_LABELS
from case_album_pages import DEFAULT_OPTIONS, PHASE_NAMES, PageBuilder, _as_dt, _fmt_date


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
        code = case_label(proc)  # never the college's registration number (BR-19)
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
                         "photo": photo, "reason": na.get(it["key"]) if not photo else None})
        others = {ph: [p for p in ps if p["id"] not in used and not p.get("mirror")] for ph, ps in photos_by_phase.items()}
        required = [r for r in reqs if r["required"]]
        ready = sum(1 for r in required if r["status"] in ("matched", "chosen", "not_available"))
        return {"requirements": reqs, "others": others, "required_total": len(required), "ready": ready,
                "complete": ready == len(required), "photos_by_phase": photos_by_phase}

    @staticmethod
    def needs_label(p: Dict[str, Any]) -> bool:
        return not p.get("mirror") and not p.get("label_text") and not p.get("protocol_key")

    async def selection(self, proc: Dict[str, Any], album: Dict[str, Any], tabs=None, req=None) -> Dict[str, Any]:
        """Every uploaded photo per phase group (Phases 1–4, each Phase 5 visit) and tab, in album order,
        with the user's tick state. New photos start ticked; `selection.order` holds manual ordering."""
        tabs = tabs or await self.photos.tab_config()
        req = req or await self.requirements(proc, album)
        sel = album.get("selection") or {}
        deselected = set(sel.get("deselected") or [])
        orders = sel.get("order") or {}
        groups = []

        def finish(gkey, phase, visit, per_tab_auto, labels):
            out_tabs = []
            for t in tabs:
                auto = per_tab_auto.get(t["key"], [])
                ids = [p["id"] for p in auto]
                want = [i for i in orders.get(f"{gkey}|{t['key']}", []) if i in ids]
                ordered = want + [i for i in ids if i not in want]
                by = {p["id"]: p for p in auto}
                out_tabs.append({"key": t["key"], "name": t["name"], "photos": [
                    {**by[i], "selected": i not in deselected, "needs_label": self.needs_label(by[i]), "album_label": labels.get(i) or by[i].get("label_text") or ""}
                    for i in ordered]})
            if any(t["photos"] for t in out_tabs):
                groups.append({"key": gkey, "phase": phase, "visit": visit, "tabs": out_tabs})

        for ph in range(1, 5):
            labels, per_tab = {}, {}
            for t in tabs:
                matched = [r for r in req["requirements"] if r["phase"] == ph and r["tab"] == t["key"] and r["photo"]]
                for r in matched:
                    labels[r["photo"]["id"]] = r["label"]
                seen = {r["photo"]["id"] for r in matched}
                rest = [p for p in req["photos_by_phase"].get(ph, []) if p["tab"] == t["key"] and p["id"] not in seen]
                rest.sort(key=lambda p: (self.needs_label(p), str(p.get("captured_at") or "")))
                per_tab[t["key"]] = [r["photo"] for r in matched] + rest
            finish(str(ph), ph, None, per_tab, labels)
        items = await self.photos.effective_protocol(5, proc)
        photos5 = await self.photos.phase_photos(proc, 5)
        for p in photos5:
            p["procedure_id"] = str(proc["_id"])
        visits = self.photos.recall_visits(proc)
        vids = {v["id"] for v in visits}
        for v in visits + ([{"id": "", "label": "Unassigned visit"}] if any(p.get("recall_visit_id") not in vids for p in photos5) else []):
            vp = [p for p in photos5 if (p.get("recall_visit_id") == v["id"]) or (not v["id"] and p.get("recall_visit_id") not in vids)]
            vitems = self.photos.visit_items(items, proc, v) if v["id"] else []
            per_tab = {}
            for t in tabs:
                entries, _, _ = self.photos.arrange([p for p in vp if p["tab"] == t["key"]], [i for i in vitems if i["tab"] == t["key"]], include_placeholders=False)
                ordered = [e["photo"] for e in entries if e["type"] == "photo"]
                got = {p["id"] for p in ordered}
                ordered += [p for p in vp if p["tab"] == t["key"] and p["id"] not in got]
                ordered.sort(key=lambda p: self.needs_label(p))
                per_tab[t["key"]] = ordered
            finish(f"5:{v['id']}", 5, v if v["id"] else {**v, "date": None}, per_tab, {})
        flat = [p for g in groups for t in g["tabs"] for p in t["photos"]]
        return {"groups": groups, "selected": sum(1 for p in flat if p["selected"]),
                "unlabelled_selected": sum(1 for p in flat if p["selected"] and p["needs_label"]), "total": len(flat)}

    async def collect(self, proc: Dict[str, Any], album: Dict[str, Any]) -> Dict[str, Any]:
        """Per phase group: the ticked, labelled photos per tab in album order (Phases 1–4 + Phase 5 visits)."""
        tabs = await self.photos.tab_config()
        saved = album.get("tab_labels") or {}
        if saved.get("names") or saved.get("order"):
            names, order = saved.get("names") or {}, saved.get("order") or [t["key"] for t in tabs]
            tabs = sorted([{**t, "name": names.get(t["key"], t["default_name"])} for t in tabs], key=lambda t: order.index(t["key"]) if t["key"] in order else 9)
        req = await self.requirements(proc, album)
        sel = await self.selection(proc, album, tabs, req)
        out = {"tabs": tabs, "phases": {}, "visits": self.photos.recall_visits(proc), "requirements": req}
        for g in sel["groups"]:
            per_tab, gp = {}, []
            for t in g["tabs"]:
                entries = [{"type": "photo", "photo": p, "label": p["album_label"], "required": False}
                           for p in t["photos"] if p["selected"] and not p["needs_label"]]
                for n, e in enumerate(entries, 1):
                    e["number"] = n
                missing = []
                if g["phase"] <= 4:
                    missing = [{"type": "placeholder", "protocol_key": r["key"], "label": r["label"], "view": r["view"], "source": r["source"],
                                "capture_hint": r["capture_hint"], "tab": t["key"], "phase": g["phase"]}
                               for r in req["requirements"] if r["phase"] == g["phase"] and r["tab"] == t["key"] and r["status"] == "missing"]
                per_tab[t["key"]] = {"entries": entries, "missing": missing, "photos": [e["photo"] for e in entries]}
                gp += per_tab[t["key"]]["photos"]
            out["phases"][g["key"]] = {"phase": g["phase"], "visit": g["visit"], "tabs": per_tab, "photos": gp}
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
        data = await self.collect(proc, album)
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
        groups = [g for g in data["phases"].values() if g["photos"]]  # phases without photos leave no gap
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
            self._sequence_pages(b, groups, tabs, tab_name, top, avail, group_kicker)
        elif layout == "matrix" and groups:
            used_tabs = [t for t in tabs if any(g["tabs"][t["key"]]["photos"] for g in groups)]
            gap = 0.012
            strip = b.aspect != 210 / 297  # non-A4-landscape: section name in a strip above each row (no cut-off)
            label_w = 0 if strip else 0.12
            strip_h = b.unit * 1.7 if strip else 0
            head_h = b.unit * 3.2
            per_page = 3 if b.tall else 5  # more phases/visits continue on the next page
            for start in range(0, len(groups), per_page):
                cols = groups[start:start + per_page]
                page = b.new_page("PHASE MATRIX" + (" (cont.)" if start else ""))
                cw = (1 - 2 * b.margin - label_w - gap * (len(cols) - 1)) / max(1, len(cols))
                rh = (avail - head_h - gap * (len(used_tabs) - 1)) / max(1, len(used_tabs)) - strip_h
                cells = []
                for ci, g in enumerate(cols):
                    x = b.margin + label_w + ci * (cw + gap)
                    page["texts"].append({"x": x, "y": top, "w": cw, "h": head_h * 0.5, "text": f"Phase {g['phase']}" + (f" · {g['visit']['label']}" if g["visit"] else ""),
                                          "size": 1.0, "weight": "bold", "align": "center", "color": "fg"})
                    page["texts"].append({"x": x, "y": top + head_h * 0.5, "w": cw, "h": head_h * 0.45, "text": PHASE_NAMES[g["phase"]],
                                          "size": 0.8, "weight": "normal", "align": "center", "color": "muted"})
                    for ri, t in enumerate(used_tabs):
                        y = top + head_h + ri * (rh + strip_h + gap)
                        if ci == 0:
                            if strip:
                                page["texts"].append({"x": b.margin, "y": y, "w": 1 - 2 * b.margin, "h": strip_h, "text": tab_name[t["key"]], "size": 0.85, "weight": "bold", "align": "left", "color": "muted"})
                            else:
                                page["texts"].append({"x": b.margin, "y": y, "w": label_w - 0.01, "h": rh, "text": tab_name[t["key"]], "size": 0.85, "weight": "bold", "align": "left", "color": "muted"})
                        y += strip_h
                        vid = g["visit"]["id"] if g["visit"] else ""
                        sk = f"m:{g['phase']}:{t['key']}" + (f":{vid}" if vid else "")
                        ps = g["tabs"][t["key"]]["photos"]
                        n_sub = max(1, len(ps))
                        sw = (cw - 0.006 * (n_sub - 1)) / n_sub
                        for si, p in enumerate(ps):
                            cells.append(b.cell(ov(f"{sk}:{si}", p), (x + si * (sw + 0.006), y, sw, rh), slot_key=f"{sk}:{si}"))
                        if not ps:
                            cells.append(b.cell(None, (x, y, cw, rh), slot_key=sk))
                            page["texts"].append({"x": x, "y": y + rh / 2 - b.unit, "w": cw, "h": b.unit * 2, "text": "Not taken",
                                                  "size": 0.8, "weight": "normal", "align": "center", "color": "muted"})
                page["blocks"].append({"heading": "", "x": b.margin, "y": top, "w": 1 - 2 * b.margin, "h": avail, "cells": cells})
        elif layout in ("timeline", "same_view") and groups:
            if layout == "timeline":
                tk = opt.get("timeline_tab") if opt.get("timeline_tab") in TABS else "lat"
                kicker, right, prefix = "PHASE TIMELINE", tab_name[tk], "t"
            else:
                view = opt.get("matched_view") if opt.get("matched_view") in VIEW_LABELS else "LAT_SITE_BUCCAL"
                kicker, right, prefix = "SAME VIEW · ALL PHASES", VIEW_LABELS[view], "v"
            # one column per phase (every ticked photo stacked, max 3 per column → continuation columns)
            columns = []
            for g in groups:
                if layout == "timeline":
                    ps = g["tabs"][tk]["photos"] or self.non_rad(g)[:1] or g["photos"][:1]
                else:
                    ps = [p for p in g["photos"] if p.get("view") == view] or self.non_rad(g)[:1] or g["photos"][:1]
                head = f"Phase {g['phase']}" + (f" · {g['visit']['label']}" if g["visit"] else "")
                gid = f"{g['phase']}:{g['visit']['id'] if g['visit'] else ''}"
                for ci in range(0, len(ps), 3):
                    columns.append((head + (" (cont.)" if ci else ""), [(f"{prefix}:{gid}:{ci + j}", p) for j, p in enumerate(ps[ci:ci + 3])]))
            per_page = 2 if b.tall else 5
            gap = 0.012
            for start in range(0, len(columns), per_page):
                chunk = columns[start:start + per_page]
                page = b.new_page(kicker + (" (cont.)" if start else ""), right=right)
                cw = (1 - 2 * b.margin - gap * (len(chunk) - 1)) / len(chunk)
                cells = []
                for i, (head, items) in enumerate(chunk):
                    x = b.margin + i * (cw + gap)
                    ch = (avail - gap * (len(items) - 1)) / len(items)
                    for j, (sk, p) in enumerate(items):
                        c = b.cell(ov(sk, p), (x, top + j * (ch + gap), cw, ch), slot_key=sk)
                        if j == 0:
                            c["heading"] = head
                        cells.append(c)
                page["blocks"].append({"heading": "", "x": b.margin, "y": top, "w": 1 - 2 * b.margin, "h": avail, "cells": cells})
        elif layout == "before_after":
            # every ticked Phase 1 photo paired with the matching photo (same view, else same tab) from the final phase
            g1 = next((g for g in groups if g["phase"] == 1), None)
            after_groups = [g for g in groups if g["phase"] in (4, 5)] or [g for g in groups if g["phase"] > 1]
            ga = after_groups[-1] if after_groups else None
            befores = list(g1["photos"]) if g1 else []
            pool = list(ga["photos"]) if ga else []
            pairs = []
            for bp in befores:
                m = next((p for p in pool if bp.get("view") and p.get("view") == bp.get("view")), None) or next((p for p in pool if p.get("tab") == bp.get("tab")), None)
                if m:
                    pool.remove(m)
                pairs.append((bp, m))
            pairs += [(None, p) for p in pool]
            gap = 0.02
            if b.tall:
                cw, ch = 1 - 2 * b.margin, (avail - gap) / 2
                rects = [(b.margin, top, cw, ch), (b.margin, top + ch + gap, cw, ch)]
            else:
                cw = (1 - 2 * b.margin - gap) / 2
                rects = [(b.margin, top, cw, avail), (b.margin + cw + gap, top, cw, avail)]
            for i, (bp, ap) in enumerate(pairs):
                bp, ap = ov(f"ba:{i}:before", bp), ov(f"ba:{i}:after", ap)
                days = ""
                if bp and ap and _as_dt(bp.get("captured_at")) and _as_dt(ap.get("captured_at")):
                    days = f"{abs((_as_dt(ap['captured_at']) - _as_dt(bp['captured_at'])).days)} days between photos"
                lbl = (bp or ap).get("label_text") or ""
                page = b.new_page("BEFORE / AFTER", right=" · ".join(x for x in (lbl, days) if x))
                cells = []
                for (label, p, rect, sk) in self._present((("Before", bp, f"ba:{i}:before"), ("After", ap, f"ba:{i}:after")), rects):
                    c = b.cell(p, rect, slot_key=sk)
                    c["heading"] = label
                    cells.append(c)
                page["blocks"].append({"heading": "", "x": b.margin, "y": top, "w": 1 - 2 * b.margin, "h": avail, "cells": cells})
        elif layout == "radiographic":
            rads = sorted([p for g in groups for p in g["tabs"]["rad"]["photos"]], key=lambda p: (int(p.get("phase") or 0), str(p.get("captured_at") or "")))
            per_page = 8
            for start in range(0, len(rads), per_page):
                chunk = rads[start:start + per_page]
                page = b.new_page("RADIOGRAPHIC SERIES", right=f"{len(rads)} image(s)")
                n = max(1, len(chunk))
                cols = 2 if b.tall else min(4, n)
                rows = max(1, -(-n // cols))
                gap = 0.012
                cw = (1 - 2 * b.margin - gap * (cols - 1)) / cols
                ch = (avail - gap * (rows - 1)) / rows
                cells = []
                for j, p in enumerate(chunk):
                    i = start + j
                    c = b.cell(p, (b.margin + (j % cols) * (cw + gap), top + (j // cols) * (ch + gap), cw, ch), i + 1, fit="contain", slot_key=f"r:{i}")
                    c["heading"] = f"Phase {p.get('phase')} · {PHASE_NAMES.get(int(p.get('phase') or 0), '')}".rstrip(" ·")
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
        non_rad = self.non_rad
        before = ov("cover:before", (self.by_view(g1["photos"], view) or self.key_photo(non_rad(g1))) if g1 else None)
        later = [g for g in groups if g["phase"] >= 4] or [g for g in groups if g["phase"] > 1]
        g_after = g4 or (later[-1] if later else None)
        after = ov("cover:after", (self.by_view(g_after["photos"], view, latest=True) or self.key_photo(non_rad(g_after)) or self.key_photo(g_after["photos"])) if g_after else None)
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
        for label, p, rect, sk in self._present((("Before", before, "cover:before"), ("After", after, "cover:after")), rects):
            c = b.cell(p, rect, slot_key=sk)
            c["heading"] = label
            cells.append(c)
        page["blocks"].append({"heading": "", "x": b.margin, "y": top, "w": 1 - 2 * b.margin, "h": avail, "cells": cells})

    # ---- Full Case Sequence page packing -------------------------------------------------------------
    @staticmethod
    def _photo_area(w: float, h: float, rad: bool) -> float:
        """Visible photo area for a cell (page units are width-normalised on both axes): radiographs are letterboxed
        (contain), photos fill the cell (cover) but heavy cropping is worth less."""
        ia = 4 / 3
        fit = min(w, h * ia) * min(h, w / ia)
        return fit if rad else fit * 0.6 + w * h * 0.4

    def _best_rows(self, b, sections, avail_w: float, avail_h: float):
        """Choose how to split the ordered sections into rows so the photos come out as large as possible."""
        n = len(sections)
        gap, head_h = 0.012, b.unit * 1.6
        best, best_score = None, -1.0
        for mask in range(1 << max(0, n - 1)):
            rows, cur = [], [sections[0]]
            for i in range(1, n):
                if mask >> (i - 1) & 1:
                    rows.append(cur); cur = [sections[i]]
                else:
                    cur.append(sections[i])
            rows.append(cur)
            if any(sum(len(s[2]) for s in r) > 5 for r in rows):
                continue
            rh = (avail_h - gap * (len(rows) - 1)) / len(rows) - head_h
            if rh <= 0:
                continue
            score = 0.0
            for r in rows:
                k = sum(len(s[2]) for s in r)
                cw = (avail_w - gap * (k - 1) - 0.02 * (len(r) - 1)) / k
                for s in r:
                    for e in s[2]:
                        score += self._photo_area(cw, rh, e["photo"].get("tab") == "rad")
            if score > best_score:
                best, best_score = rows, score
        return best

    def _sequence_pages(self, b, groups, tabs, tab_name, top, avail, group_kicker):
        """Full Case Sequence: sections ('Phase N · Tab') flow continuously; several sections share a row and a page
        whenever they fit, and the row arrangement that gives the largest photos is used — no half-empty pages."""
        cap = 6 if b.tall else 8          # photos per page
        max_sections = 4 if b.tall else 5
        sections = []
        for g in groups:
            vid = g["visit"]["id"] if g["visit"] else ""
            short = f"Phase {g['phase']}" + (f" · {g['visit']['label']}" if g["visit"] else "")
            for t in tabs:
                entries = g["tabs"][t["key"]]["entries"]
                for ci in range(0, len(entries), 4):
                    heading = f"{short} · {tab_name[t['key']]}" + (f" (cont. {ci // 4 + 1})" if ci else "")
                    sections.append((g, heading, entries[ci:ci + 4], f"{g['phase']}:{t['key']}:{vid}:{ci // 4}:"))
        pages, cur, cnt = [], [], 0
        for s in sections:
            if cur and (cnt + len(s[2]) > cap or len(cur) >= max_sections):
                pages.append(cur); cur, cnt = [], 0
            cur.append(s); cnt += len(s[2])
        if cur:
            pages.append(cur)
        gap, head_h, sec_gap = 0.012, b.unit * 1.6, 0.02
        x0, avail_w = b.margin, 1 - 2 * b.margin
        for chunk in pages:
            gs = []
            for s in chunk:
                if s[0] not in gs:
                    gs.append(s[0])
            kicker = group_kicker(gs[0]) if len(gs) == 1 else " · ".join(f"PHASE {g['phase']}" + (f" ({g['visit']['label'].upper()})" if g["visit"] else "") for g in gs)
            page = b.new_page(kicker)
            rows = self._best_rows(b, chunk, avail_w, avail)
            rh = (avail - gap * (len(rows) - 1)) / len(rows)
            for ri, r in enumerate(rows):
                y = top + ri * (rh + gap)
                k = sum(len(s[2]) for s in r)
                cw = (avail_w - gap * (k - 1) - sec_gap * (len(r) - 1)) / k
                x = x0
                for (g, heading, entries, prefix) in r:
                    w = cw * len(entries) + gap * (len(entries) - 1)
                    cells = [b.cell(e, (x + i * (cw + gap), y + head_h, cw, rh - head_h), e.get("number"), slot_key=f"{prefix}{i}")
                             for i, e in enumerate(entries)]
                    page["blocks"].append({"heading": heading, "x": x, "y": y, "w": w, "h": rh, "cells": cells})
                    x += w + sec_gap

    @staticmethod
    def _present(slots, rects):
        """Drop missing photos; a lone photo takes the space of both slots (no blank box)."""
        have = [(lbl, p, sk) for lbl, p, sk in slots if p is not None]
        if len(have) == 1:
            (x0, y0, w0, h0), (x1, y1, w1, h1) = rects
            union = (x0, y0, max(x0 + w0, x1 + w1) - x0, max(y0 + h0, y1 + h1) - y0)
            return [(have[0][0], have[0][1], union, have[0][2])]
        return [(lbl, p, rects[i], sk) for i, (lbl, p, sk) in enumerate(have)]

    @staticmethod
    def non_rad(g):
        return [p for p in g["photos"] if p.get("tab") != "rad"] if g else []

    @staticmethod
    def opt_view(opt):
        return opt.get("matched_view") if opt.get("matched_view") in VIEW_LABELS else "LAT_SITE_BUCCAL"
