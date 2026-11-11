"""AlbumService — case context, requirement matching, page resolution, approval state (spec §11–12)."""
import hashlib
import json
from typing import Any, Callable, Dict, List, Optional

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

    async def collect(self, proc: Dict[str, Any], album: Dict[str, Any]) -> Dict[str, Any]:
        """Per phase group: entries per tab built from matched requirements + labelled photos (Phases 1–4) or labels (Phase 5 visits)."""
        tabs = await self.photos.tab_config()
        saved = album.get("tab_labels") or {}
        if saved.get("names") or saved.get("order"):
            names, order = saved.get("names") or {}, saved.get("order") or [t["key"] for t in tabs]
            tabs = sorted([{**t, "name": names.get(t["key"], t["default_name"])} for t in tabs], key=lambda t: order.index(t["key"]) if t["key"] in order else 9)
        req = await self.requirements(proc, album)
        visits = self.photos.recall_visits(proc)
        out = {"tabs": tabs, "phases": {}, "visits": visits, "requirements": req}
        excluded = set(album.get("excluded") or [])
        for ph in range(1, 5):
            per_tab = {}
            gp = []
            for t in tabs:
                # Only real photographs go on the pages — missing shots leave no gap (placeholders stay in `missing`).
                entries, missing = [], []
                for r in [x for x in req["requirements"] if x["phase"] == ph and x["tab"] == t["key"]]:
                    if r["photo"] and r["key"] not in excluded:
                        entries.append({"type": "photo", "photo": r["photo"], "label": r["label"], "required": r["required"]})
                        gp.append(r["photo"])
                    elif r["status"] == "missing":
                        missing.append({"type": "placeholder", "protocol_key": r["key"], "label": r["label"], "view": r["view"], "source": r["source"],
                                        "capture_hint": r["capture_hint"], "tab": t["key"], "phase": ph})
                # labelled phase photos that aren't matched to a protocol shot (unlabelled ones stay out)
                extra = sorted([p for p in req["others"].get(ph, []) if p["tab"] == t["key"] and p.get("label_text")],
                               key=lambda p: str(p.get("captured_at") or ""))
                for p in extra:
                    entries.append({"type": "photo", "photo": p, "label": p.get("label_text"), "required": False})
                    gp.append(p)
                for n, e in enumerate(entries, 1):
                    e["number"] = n
                per_tab[t["key"]] = {"entries": entries, "missing": missing, "photos": [e["photo"] for e in entries if e["type"] == "photo"]}
            out["phases"][str(ph)] = {"phase": ph, "visit": None, "tabs": per_tab, "photos": gp}
        # Phase 5 (Maintenance): every recall visit that has labelled photographs
        items = await self.photos.effective_protocol(5, proc)
        photos = await self.photos.phase_photos(proc, 5)
        for p in photos:
            p["procedure_id"] = str(proc["_id"])
        for v in visits:
            vp = [p for p in photos if p.get("recall_visit_id") == v["id"]]
            vitems = self.photos.visit_items(items, proc, v)
            per_tab = {}
            gp = []
            for t in tabs:
                entries, missing, _ = self.photos.arrange([p for p in vp if p["tab"] == t["key"]], [i for i in vitems if i["tab"] == t["key"]], include_placeholders=False)
                entries = [e for e in entries if e["type"] == "photo" and not e.get("needs_label")]
                for n, e in enumerate(entries, 1):
                    e["number"] = n
                per_tab[t["key"]] = {"entries": entries, "missing": missing, "photos": [e["photo"] for e in entries]}
                gp += per_tab[t["key"]]["photos"]
            if gp:
                out["phases"][f"5:{v['id']}"] = {"phase": 5, "visit": v, "tabs": per_tab, "photos": gp}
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
        elif layout == "matrix" and groups:
            used_tabs = [t for t in tabs if any(g["tabs"][t["key"]]["photos"] for g in groups)]
            gap = 0.012
            label_w = 0.12
            head_h = b.unit * 3.2
            per_page = 3 if b.tall else 5  # more phases/visits continue on the next page
            for start in range(0, len(groups), per_page):
                cols = groups[start:start + per_page]
                page = b.new_page("PHASE MATRIX" + (" (cont.)" if start else ""))
                cw = (1 - 2 * b.margin - label_w - gap * (len(cols) - 1)) / max(1, len(cols))
                rh = (avail - head_h - gap * (len(used_tabs) - 1)) / max(1, len(used_tabs))
                cells = []
                for ci, g in enumerate(cols):
                    x = b.margin + label_w + ci * (cw + gap)
                    page["texts"].append({"x": x, "y": top, "w": cw, "h": head_h * 0.5, "text": f"Phase {g['phase']}" + (f" · {g['visit']['label']}" if g["visit"] else ""),
                                          "size": 1.0, "weight": "bold", "align": "center", "color": "fg"})
                    page["texts"].append({"x": x, "y": top + head_h * 0.5, "w": cw, "h": head_h * 0.45, "text": PHASE_NAMES[g["phase"]],
                                          "size": 0.8, "weight": "normal", "align": "center", "color": "muted"})
                    for ri, t in enumerate(used_tabs):
                        y = top + head_h + ri * (rh + gap)
                        if ci == 0:
                            page["texts"].append({"x": b.margin, "y": y, "w": label_w - 0.01, "h": rh, "text": tab_name[t["key"]], "size": 0.85, "weight": "bold", "align": "left", "color": "muted"})
                        vid = g["visit"]["id"] if g["visit"] else ""
                        sk = f"m:{g['phase']}:{t['key']}" + (f":{vid}" if vid else "")
                        kp = ov(sk, self.key_photo(g["tabs"][t["key"]]["photos"]))
                        cells.append(b.cell(kp, (x, y, cw, rh), slot_key=sk))
                        if kp is None:
                            page["texts"].append({"x": x, "y": y + rh / 2 - b.unit, "w": cw, "h": b.unit * 2, "text": "Not taken",
                                                  "size": 0.8, "weight": "normal", "align": "center", "color": "muted"})
                page["blocks"].append({"heading": "", "x": b.margin, "y": top, "w": 1 - 2 * b.margin, "h": avail, "cells": cells})
        elif layout in ("timeline", "same_view") and groups:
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
                    p = ov(sk, self.key_photo(g["tabs"][tk]["photos"]) or self.key_photo(self.non_rad(g)) or self.key_photo(g["photos"]))
                    c = b.cell(p, (x, y, cw, ch), slot_key=sk)
                else:
                    sk = f"v:{g['phase']}:{g['visit']['id'] if g['visit'] else ''}"
                    p = ov(sk, self.by_view(g["photos"], view) or self.key_photo(self.non_rad(g)) or self.key_photo(g["photos"]))
                    c = b.cell(p, (x, y, cw, ch), slot_key=sk)
                c["heading"] = f"Phase {g['phase']}" + (f" · {g['visit']['label']}" if g["visit"] else "")
                cells.append(c)
            page["blocks"].append({"heading": "", "x": b.margin, "y": top, "w": 1 - 2 * b.margin, "h": avail, "cells": cells})
        elif layout == "before_after":
            view = opt.get("matched_view") if opt.get("matched_view") in VIEW_LABELS else "LAT_SITE_BUCCAL"
            g1 = next((g for g in groups if g["phase"] == 1), None)
            after_groups = [g for g in groups if g["phase"] in (4, 5)] or [g for g in groups if g["phase"] > 1]
            before = ov("ba:before", (self.by_view(g1["photos"], view) or self.key_photo(self.non_rad(g1))) if g1 else None)
            after = None
            for g in reversed(after_groups):
                after = self.by_view(g["photos"], view, latest=True)
                if after:
                    break
            if after is None and after_groups:
                after = self.key_photo(self.non_rad(after_groups[-1]))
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
            for (label, p, rect, sk) in self._present((("Before", before, "ba:before"), ("After", after, "ba:after")), rects):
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
