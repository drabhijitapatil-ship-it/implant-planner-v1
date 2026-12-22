"""Case presentations (spec: Implanr_Case_Presentation_Build_Spec v1.0, Dec 2026).

Two PowerPoint decks built on the server from the case record:

* ``pre_surgical`` — "Pre-Surgical Case Presentation", available once Phase 1
  is approved. Everything recorded in Phase 1 plus the features and properties
  of the selected implant(s).
* ``case`` — "Case Presentation", available once Phase 4 is complete. The whole
  case: Phase 1 work-up, surgery, healing, prosthesis, outcome photographs,
  radiograph series and torque record.

Rules (spec §2, §7):
* values come only from the case record, the implant library and the student's
  own text blocks — nothing is estimated or generated;
* privacy is applied here, before the renderer sees any data (initials by
  default, no registration number, masked face, no patient name in file names);
* each build is a new version, tied to a hash of the data it used, so a deck is
  marked out of date when the record changes.
"""
from __future__ import annotations

import asyncio
import hashlib
import io
import json
import logging
import shutil
import subprocess
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Awaitable, Callable, Dict, List, Optional

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel, Field

from case_photos import get_current_user_optional_factory
from case_photos_service import PhotoService, phase_state
from case_presentation_checks import (BORDERLINE, INFO, REVIEW, DEFAULT_RANGES, adjacency_reminders,
                                      selection_guide_checks, site_checks)

log = logging.getLogger(__name__)

KINDS: Dict[str, Dict[str, str]] = {
    "pre_surgical": {"title": "Pre-Surgical Case Presentation", "kicker": "PRE-SURGICAL CASE PRESENTATION",
                     "slug": "pre_surgical_case_presentation"},
    "case": {"title": "Case Presentation", "kicker": "CASE PRESENTATION", "slug": "case_presentation"},
}
NOT_RECORDED = "Not recorded in Implanr catalogue"
FACULTY_ROLES = {"supervisor", "implant_incharge", "administrator"}
LOCKED_SLIDES = {"title", "profile", "treatment", "implant_plan", "system", "discussion"}   # BR-12
DEFAULT_OPTIONS = {"show_full_name": False, "show_registration_number": False, "show_face_photo": True, "hidden_slides": []}
BUILD_STALE_SECONDS = 180
DONE_STATUSES = {"completed", "pending_end_treatment_supervisor", "pending_end_treatment_incharge"}

SITE_TYPE_LABEL = {"healed": "Healed site", "early": "Early placement", "immediate": "Immediate placement",
                   "pet": "Partial extraction therapy", "failed_implant": "Previously failed implant site"}
SITE_TYPE_ITI = {"immediate": "Type 1", "pet": "Type 1", "early": "Type 2/3", "healed": "Type 4"}
SOCKET_LABELS = {"tooth_condition": "Tooth condition", "socket_type": "Socket type (Elian)", "buccal_plate": "Buccal plate",
                 "infection": "Infection", "roots": "Roots"}
MED_LABELS = {"diabetes": "Diabetes", "hypertension": "Hypertension", "smoking": "Smoking",
              "bisphosphonates": "Bisphosphonates / antiresorptives", "anticoagulants": "Anticoagulants",
              "osteoporosis": "Osteoporosis", "radiation": "Head & neck radiation", "asa_class": "ASA status"}
LAB_ROWS = [("hba1c", "HbA1c", "%"), ("hb", "Haemoglobin", "g/dL"), ("tlc", "Total leucocyte count", "/cumm"),
            ("bleeding_time", "Bleeding time", "min"), ("clotting_time", "Clotting time", "min"),
            ("prothrombin_time", "Prothrombin time", "s"), ("inr", "INR", "")]
LAB_KEYS = {k for k, _, _ in LAB_ROWS}

PHASE1_FIELDS = [
    "patient_name", "age", "sex", "profession", "chief_complaint", "implant_procedure_type", "num_implants",
    "missing_teeth", "teeth_present", "site_plan", "edentulous_site_measurements", "clinical_exam_per_site",
    "ridge_contour", "soft_tissue_thickness", "keratinized_mucosa", "occlusocervical_height", "mesiodistal_space",
    "periodontal_status", "occlusal_scheme", "parafunction_habit", "vertical_dimension", "vertical_dimension_mm",
    "available_interarch_space", "opposing_arch", "opposing_dentition", "tmj", "smile_line", "gingival_biotype",
    "medical_assessment", "medical_risk_level", "implant_plans", "procedure_surgery_type", "guided_surgery_type",
    "loading_type", "prosthetic_plan", "prosthetic_plan_other", "bone_graft_specifications",
    "bone_graft_material_details", "sinus_lift_type", "procedure_date", "patient_consent_form",
    "phase1_supervisor_notes", "phase1_incharge_notes", "arch",
]
LATER_FIELDS = [
    "implants", "phase2_data", "phase2_actual_done_date", "phase2_supervisor_notes", "phase2_incharge_notes",
    "phase2_student_notes", "phase3_data", "phase3_done_date", "phase3_supervisor_notes", "phase3_incharge_notes",
    "phase3_student_notes", "phase4_step1_data", "phase4_step2_data", "phase4_step1_done_date", "phase4_step2_done_date",
    "phase4_step1_supervisor_notes", "phase4_step1_incharge_notes", "phase4_step2_supervisor_notes",
    "phase4_step2_incharge_notes", "phase4_step2_student_notes", "phase2_survival_review", "treatment_completed_at",
]


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def _aware(v: Any) -> Optional[datetime]:
    if isinstance(v, datetime):
        return v if v.tzinfo else v.replace(tzinfo=timezone.utc)
    if isinstance(v, str) and v:
        try:
            d = datetime.fromisoformat(v.replace("Z", "+00:00"))
            return d if d.tzinfo else d.replace(tzinfo=timezone.utc)
        except ValueError:
            return None
    return None


def fmt_date(v: Any) -> str:
    d = _aware(v)
    if d:
        return d.strftime("%d %b %Y")
    return str(v) if v not in (None, "") else ""


def initials(name: str) -> str:
    parts = [p for p in (name or "").replace(".", " ").split() if p[:1].isalpha()]
    return " ".join(p[0].upper() + "." for p in parts[:3]) or "—"


def case_code(proc: Dict[str, Any]) -> str:
    return proc.get("badge_case_id") or f"IMP{str(proc['_id'])[-4:].upper()}"


def _num(v: Any) -> Optional[float]:
    try:
        return float(str(v).replace("mm", "").strip())
    except (TypeError, ValueError):
        return None


def _norm(s: Any) -> str:
    return "".join(ch for ch in str(s or "").lower() if ch.isalnum())


def _mm(v: Any) -> str:
    n = _num(v)
    return f"{n:.1f} mm" if n else "—"


def _join(v: Any) -> str:
    if isinstance(v, (list, tuple)):
        return ", ".join(str(x) for x in v if x not in (None, ""))
    return "" if v is None else str(v)


def availability(proc: Dict[str, Any], kind: str) -> Dict[str, Any]:
    st = phase_state(proc)
    if kind == "pre_surgical":
        if proc.get("case_origin") == "existing_implants":
            return {"available": False, "reason": "Not available for existing-implant cases (no implant is being planned)."}
        if 1 not in st["signed_off"]:
            return {"available": False, "reason": "Available once Phase 1 is approved."}
        return {"available": True, "reason": ""}
    if proc.get("status") in DONE_STATUSES or proc.get("treatment_completed_at"):
        return {"available": True, "reason": ""}
    return {"available": False, "reason": "Available once Phase 4 is complete."}


def med_grade(key: str, value: Any) -> str:
    v = str(value or "").strip()
    if v in ("", "N/A"):
        return ""
    if v == "No":
        return "OK"
    if v in ("Uncontrolled", "Heavy (>10/day)") or (v == "Yes" and key in ("osteoporosis", "radiation", "bisphosphonates")):
        return REVIEW
    if v in ("Controlled", "Light (<10/day)", "Yes"):
        return BORDERLINE
    return ""


def lab_grade(key: str, raw: Any) -> str:
    try:
        n = float(str(raw).strip())
    except ValueError:
        return ""
    if key == "hba1c":
        return REVIEW if n >= 9 else BORDERLINE if n > 7 else "OK"
    if key == "tlc":
        return "OK" if 4000 <= n <= 11000 else REVIEW
    if key == "inr":
        return "OK" if n <= 1.5 else BORDERLINE if n <= 3.0 else REVIEW
    return "OK"


# ───────────────────────────── implant data sheet ─────────────────────────────
class ImplantData:
    """Properties of a planned / placed implant from Implanr's own data only (BR-06).

    Sources, in order of preference: an imported manufacturer data sheet
    (`implant_datasheets`, DIO-library format), the Implanr implant catalogue
    (`implant_catalog`), the institutional indications text, and the Implanr
    drilling protocol. A value none of them holds prints NOT_RECORDED.
    """

    def __init__(self, db, drilling_cb: Optional[Callable[..., Awaitable[Optional[Dict[str, Any]]]]] = None,
                 indications_cb: Optional[Callable[[str, str], Optional[Dict[str, str]]]] = None):
        self.db = db
        self.drilling_cb = drilling_cb
        self.indications_cb = indications_cb
        self._cache: Dict[str, Any] = {}

    async def _datasheet(self, brand: str, system: str) -> Optional[Dict[str, Any]]:
        b, s = _norm(brand), _norm(system)
        async for d in self.db.implant_datasheets.find({"active": {"$ne": False}}):
            sysrec = d.get("system") or {}
            if b and b not in _norm(sysrec.get("manufacturer")):
                continue
            names = [sysrec.get("implant_line"), sysrec.get("system_name"), sysrec.get("system_id")]
            if any(n and (_norm(n) == s or _norm(n).startswith(s) or s.startswith(_norm(n))) for n in names):
                return d
        return None

    async def _catalog(self, brand: str, system: str) -> Optional[Dict[str, Any]]:
        doc = await self.db.implant_catalog.find_one({"key": f"{brand}|{system}"})
        if doc:
            return doc
        b, s = _norm(brand), _norm(system)
        async for c in self.db.implant_catalog.find({}, {"_id": 1, "brand": 1, "name": 1}):
            cb, cn = _norm(c.get("brand")), _norm(c.get("name"))
            if b and cb and (cb.startswith(b) or b.startswith(cb)) and s and cn and (cn.startswith(s) or s.startswith(cn)):
                return await self.db.implant_catalog.find_one({"_id": c["_id"]})
        return None

    @staticmethod
    def _connection(c: Any) -> Optional[str]:
        if isinstance(c, str):
            return c
        if isinstance(c, dict):
            parts = [str(c.get("type") or "").replace("_", " ").capitalize()]
            if c.get("subtype"):
                parts.append(str(c["subtype"]).replace("_", " "))
            if c.get("indexing"):
                parts.append(" / ".join(str(x).replace("_", "-") for x in c["indexing"]))
            return " — ".join(p for p in parts if p) or None
        return None

    @staticmethod
    def _torque_summary(components: List[Dict[str, Any]], diameter: Optional[float]) -> Optional[str]:
        # same component types the screw-torque feature reads (screw_torque.LIB_TYPES)
        names = {"final_abutment": "Abutment screw", "esthetic_abutment": "Abutment screw", "screw_retained_abutment": "Abutment screw",
                 "ti_base": "Ti-base screw", "variobase_crown": "Ti-base screw", "multi_unit_abutment": "Multi-unit abutment",
                 "prosthetic_screw": "Prosthetic screw", "overdenture_attachment": "Attachment", "locator_abutment": "Attachment",
                 "novaloc_abutment": "Attachment", "ball_attachment": "Attachment"}
        out: Dict[str, List[float]] = {}
        for c in components or []:
            if diameter and c.get("platforms_mm"):
                plats = [p for p in c["platforms_mm"] if isinstance(p, (int, float))]
                if plats and not any(abs(float(p) - diameter) <= 0.6 for p in plats):
                    continue
            lo, hi = c.get("recommended_torque_min_ncm"), c.get("recommended_torque_max_ncm")
            tv = [lo, hi if hi is not None else lo] if lo is not None else c.get("torque_ncm")
            tv = tv if isinstance(tv, list) else ([tv] if tv is not None else [])
            tv = [float(x) for x in tv if isinstance(x, (int, float))]
            if tv and c.get("type") in names:
                out.setdefault(names[c["type"]], []).extend(tv)
        if not out:
            return None
        parts = []
        for k, v in out.items():
            lo, hi = min(v), max(v)
            parts.append(f"{k} {lo:g} Ncm" if lo == hi else f"{k} {lo:g}–{hi:g} Ncm")
        return "; ".join(parts)

    async def sheet(self, brand: str, system: str, diameter: Any, length: Any, bone: Optional[str] = None) -> Dict[str, Any]:
        brand, system = str(brand or "").strip(), str(system or "").strip()
        d, l = _num(diameter), _num(length)
        key = f"{brand}|{system}|{d}|{l}|{bone}"
        if key in self._cache:
            return self._cache[key]
        ds = await self._datasheet(brand, system) if brand or system else None
        cat = await self._catalog(brand, system) if brand and system else None
        inst = None
        if self.indications_cb:
            try:
                inst = self.indications_cb(brand, system)
            except Exception:
                inst = None
        drill = None
        if self.drilling_cb and d and l:
            try:
                drill = await self.drilling_cb(brand, system, d, l, bone or "D2")
            except Exception:
                drill = None
        sysrec = (ds or {}).get("system") or {}
        catimp = (cat or {}).get("implant") or {}
        sources: List[str] = []

        def pick(*vals):
            for src, v in vals:
                if v not in (None, "", [], {}):
                    if src and src not in sources:
                        sources.append(src)
                    return v
            return None

        S_DS = f"{sysrec.get('source') or (ds or {}).get('source') or 'Manufacturer catalogue'}" if ds else None
        S_CAT, S_IND, S_DRILL = "Implanr implant catalogue", "Institutional implant indications", "Implanr drilling protocol"
        ps = (cat or {}).get("platform_switching")
        insertion = None
        for n in (drill or {}).get("notes") or []:
            if "insertion torque" in str(n).lower():
                insertion = str(n).split(":", 1)[-1].strip()
        torque = self._torque_summary((cat or {}).get("components") or [], d)
        sizes = None
        if catimp.get("diameters_mm"):
            sizes = f"Ø {', '.join(f'{x:g}' for x in catimp['diameters_mm'] if isinstance(x, (int, float)))} mm"
            if catimp.get("lengths_mm"):
                sizes += f"; lengths {', '.join(f'{x:g}' for x in catimp['lengths_mm'] if isinstance(x, (int, float)))} mm"
        props = [
            ("Manufacturer", pick((S_DS, sysrec.get("manufacturer")), (None, brand))),
            ("Material", pick((S_DS, sysrec.get("material")), (S_CAT, (cat or {}).get("material")))),
            ("Body design", pick((S_DS, sysrec.get("design")), (S_CAT, (cat or {}).get("body_design")))),
            ("Thread", pick((S_DS, sysrec.get("thread_detail")), (S_CAT, (cat or {}).get("thread_design")))),
            ("Connection", pick((S_DS, sysrec.get("connection")), (S_CAT, self._connection((cat or {}).get("connection"))))),
            ("Platform switching", pick((S_DS, sysrec.get("platform_switching")), (S_CAT, None if ps is None else ("Yes" if ps else "No")))),
            ("Surface", pick((S_DS, sysrec.get("surface")), (S_CAT, _join((cat or {}).get("surface_options")) or (cat or {}).get("surface")))),
            ("Sizes / platforms", pick((S_DS, sysrec.get("platforms")), (S_CAT, sizes))),
            ("Healing modes", pick((S_CAT, _join(catimp.get("healing_modes")).replace("_", " ")))),
            ("Indications", pick((S_DS, sysrec.get("bone_indication")), (S_IND, (inst or {}).get("indications")))),
            ("Key features", pick((S_CAT, "; ".join(str(x) for x in ((cat or {}).get("features") or [])[:4])), (S_IND, (inst or {}).get("features")))),
            ("Recommended insertion torque", pick((S_DS, sysrec.get("insertion_torque")), (S_DRILL, insertion))),
            ("Prosthetic torque", pick((S_DS, sysrec.get("prosthetic_screw_torque")), (S_CAT, torque))),
        ]
        steps = []
        for s in (drill or {}).get("steps") or []:
            name = str(s.get("drill_type") or "")
            if name.lower().startswith("implant placement"):
                continue
            dia = s.get("diameter")
            steps.append(f"{name}{f' Ø{dia}' if dia not in (None, '', '—') else ''}")
        fixtures = []
        if ds and d and l:
            fixtures = [f for f in ds.get("fixtures") or [] if abs((_num(f.get("diameter_mm")) or 0) - d) < 0.01
                        and abs((_num(f.get("length_mm")) or 0) - l) < 0.01]
        cover = None
        if fixtures:
            cover = fixtures[0].get("cover_screw")
        has = [c for c in ((cat or {}).get("components") or []) if c.get("type") == "healing_abutment"]
        guide = []
        line = sysrec.get("implant_line") or system
        for row in (ds or {}).get("selection_guide") or []:
            if line in row:
                guide.append({"criterion": row.get("criterion", ""), "item": row.get("item", ""), "value": row[line],
                              "others": {k: v for k, v in row.items() if k not in ("criterion", "item", line)}})
        found = bool(ds or cat or inst)
        out = {
            "found": found, "brand": brand, "system": system, "line": line,
            "title": f"{brand} {sysrec.get('system_name') or (cat or {}).get('name') or system}".strip(),
            "diameter": d, "length": l, "bone": bone,
            "properties": [(label, v) for label, v in props],
            "claims": sysrec.get("manufacturer_claims"),
            "source_pages": sysrec.get("source_pages"),
            "sources": sources,
            "drill_steps": steps, "drill_system": (drill or {}).get("system_name"),
            "fixture_codes": [f"{f.get('order_code')} ({f.get('surface')})" for f in fixtures if f.get("order_code")],
            "cover_screw": cover,
            "healing_abutments": len(has),
            "selection_guide": guide,
            "library_version": (ds or {}).get("version") or (cat or {}).get("updated_at"),
        }
        self._cache[key] = out
        return out


# ───────────────────────────── service ─────────────────────────────
class PresentationService:
    def __init__(self, db, photos: PhotoService, uploads_dir: Path, log_access: Callable,
                 implant_data: ImplantData, resolve_implants: Optional[Callable] = None,
                 branding_cb: Optional[Callable[[Dict[str, Any]], Awaitable[Dict[str, Any]]]] = None,
                 torque_cb: Optional[Callable[[Any, Dict[str, Any]], Awaitable[Dict[str, Any]]]] = None,
                 logo_path: Optional[Path] = None):
        self.db = db
        self.photos = photos
        self.root = Path(uploads_dir) / "case_presentations"
        self.uploads = Path(uploads_dir)
        self.log_access = log_access
        self.implants = implant_data
        self.resolve_implants = resolve_implants
        self.branding_cb = branding_cb
        self.torque_cb = torque_cb
        self.logo_path = logo_path
        self._tasks: Dict[str, asyncio.Task] = {}

    # ── helpers ──
    async def ranges(self) -> Dict[str, float]:
        doc = await self.db.app_settings.find_one({"_id": "case_presentation_ranges"}) or {}
        return {k: float(doc[k]) for k in DEFAULT_RANGES if isinstance(doc.get(k), (int, float))}

    def _implants(self, proc: Dict[str, Any]) -> List[Dict[str, Any]]:
        imps: List[Dict[str, Any]] = []
        if self.resolve_implants:
            try:
                imps = [i for i in (self.resolve_implants(proc) or []) if isinstance(i, dict)]
            except Exception:
                imps = []
        if not imps:
            imps = [i for i in (proc.get("implants") or []) if isinstance(i, dict)]
        return [i for i in imps if i.get("_active_in_treatment", True) is not False]

    async def consent_state(self, procedure_id: str) -> Dict[str, Any]:
        active = await self.db.photo_consents.find_one({"procedure_id": procedure_id, "withdrawn_at": None}, sort=[("captured_at", -1)])
        withdrawn = await self.db.photo_consents.find_one({"procedure_id": procedure_id, "withdrawn_at": {"$ne": None}})
        return {"active": active, "withdrawn": bool(withdrawn and not active),
                "identifiable_face_allowed": bool(active and active.get("identifiable_face_allowed"))}

    async def photo_docs(self, procedure_id: str, phases: List[int]) -> List[Dict[str, Any]]:
        docs = [d async for d in self.db.case_photos.find({"procedure_id": procedure_id, "status": "active", "phase": {"$in": phases}})]
        docs.sort(key=lambda d: (d.get("phase", 0), {"eo": 0, "occ": 1, "lat": 2, "rad": 3}.get(d.get("tab"), 9),
                                 not d.get("is_key"), d.get("sequence") or 0, str(d.get("captured_at") or d.get("created_at") or "")))
        return docs

    async def source_hash(self, proc: Dict[str, Any], kind: str) -> str:
        fields = PHASE1_FIELDS + (LATER_FIELDS if kind == "case" else [])
        phases = [1] if kind == "pre_surgical" else [1, 2, 3, 4]
        pids = [(str(d["_id"]), json.dumps([d.get("edit_state"), d.get("face_mask"), d.get("label_text")], sort_keys=True, default=str))
                for d in await self.photo_docs(str(proc["_id"]), phases)]
        blob = json.dumps({"f": {k: proc.get(k) for k in fields}, "p": pids}, sort_keys=True, default=str)
        return hashlib.sha256(blob.encode()).hexdigest()

    async def texts(self, procedure_id: str, kind: str) -> Dict[str, Any]:
        d = await self.db.case_presentation_texts.find_one({"procedure_id": procedure_id, "kind": kind}) or {}
        return {"rationale": d.get("rationale") or "", "discussion_points": d.get("discussion_points") or [],
                "updated_by_name": d.get("updated_by_name"), "updated_at": d.get("updated_at")}

    def file_path(self, procedure_id: str, name: str) -> Path:
        return self.root / procedure_id / name

    def ensure_local(self, p: Path) -> bool:
        if p.exists():
            return True
        try:
            import s3_storage
            if s3_storage.is_configured():
                return s3_storage.fetch_to_local(p, self.uploads)
        except Exception:
            pass
        return p.exists()

    # ── payload ──
    async def collect(self, proc: Dict[str, Any], kind: str, options: Dict[str, Any], built_by_name: str) -> Dict[str, Any]:
        opt = {**DEFAULT_OPTIONS, **(options or {})}
        opt["hidden_slides"] = [k for k in (opt.get("hidden_slides") or []) if k not in LOCKED_SLIDES]
        pid = str(proc["_id"])
        await self.photos.ensure_migrated(proc)
        consent = await self.consent_state(pid)
        ranges = await self.ranges()
        branding = {}
        if self.branding_cb:
            try:
                branding = await self.branding_cb(proc) or {}
            except Exception:
                branding = {}

        # patient (privacy here — BR-10)
        name = proc.get("patient_name") or ""
        patient = {"display_name": name if opt["show_full_name"] else initials(name),
                   "age": proc.get("age") or proc.get("patient_age"), "sex": proc.get("sex") or proc.get("patient_sex"),
                   "profession": proc.get("profession"), "chief_complaint": proc.get("chief_complaint"),
                   "registration_number": proc.get("registration_number") if opt["show_registration_number"] else None}

        # medical
        med = proc.get("medical_assessment") or {}
        factors = [(MED_LABELS.get(k, k.replace("_", " ").capitalize()), str(v), med_grade(k, v))
                   for k, v in med.items() if k not in LAB_KEYS and v not in (None, "")]
        labs = [(lbl, str(med[k]), unit, lab_grade(k, med[k])) for k, lbl, unit in LAB_ROWS if med.get(k) not in (None, "", "N/A")]

        # sites
        site_plan = proc.get("site_plan") or {}
        exam = proc.get("clinical_exam_per_site") or {}
        meas = proc.get("edentulous_site_measurements") or {}
        plans = [p for p in (proc.get("implant_plans") or []) if isinstance(p, dict)]
        site_keys = sorted({str(t) for t in (proc.get("missing_teeth") or [])} | set(map(str, site_plan)) |
                           {str(p.get("position")) for p in plans if p.get("position")},
                           key=lambda x: (not x.isdigit(), int(x) if x.isdigit() else 0, x))
        per_site = []
        for pos in site_keys:
            sp = site_plan.get(pos) or {}
            ex = exam.get(pos) or {}
            ms = meas.get(pos) or {}
            single = len(site_keys) == 1
            per_site.append({
                "site": pos, "site_type": sp.get("site_type"),
                "type": SITE_TYPE_LABEL.get(sp.get("site_type"), "Implant site" if pos in {str(p.get('position')) for p in plans} else "Missing"),
                "iti": SITE_TYPE_ITI.get(sp.get("site_type"), ""),
                "ridge": ex.get("ridge_contour") or (proc.get("ridge_contour") if single else None) or "—",
                "soft_tissue": ex.get("soft_tissue_thickness") or (proc.get("soft_tissue_thickness") if single else None) or "—",
                "km": ex.get("keratinized_mucosa") or (proc.get("keratinized_mucosa") if single else None) or "—",
                "oc": ms.get("oc") or (proc.get("occlusocervical_height") if single else None),
                "md": ms.get("md") or (proc.get("mesiodistal_space") if single else None),
                "socket": [(SOCKET_LABELS[k], sp[k]) for k in SOCKET_LABELS if sp.get(k)],
                "weeks_since_extraction": sp.get("weeks_since_extraction"),
                "sinus_lift": sp.get("sinus_lift") if sp.get("sinus_lift") not in (None, "none") else None,
            })

        # implants: planned (Phase 1) or placed (case deck)
        placed = self._implants(proc) if kind == "case" else []
        src = placed or [{"tooth_number": p.get("position"), **p} for p in plans]
        implants, systems, checks = [], {}, []
        for p in src:
            pos = str(p.get("tooth_number") or p.get("position") or "")
            plan = next((x for x in plans if str(x.get("position")) == pos), {})
            bone = p.get("bone_type") or plan.get("bone_type")
            sh = await self.implants.sheet(p.get("brand"), p.get("system") or p.get("system_name"), p.get("diameter"), p.get("length"), bone)
            implants.append({"position": pos, "brand": p.get("brand"), "system": p.get("system") or p.get("system_name"),
                             "diameter": _num(p.get("diameter")), "length": _num(p.get("length")),
                             "bone_width": _num(p.get("bone_width") or plan.get("bone_width")),
                             "bone_height": _num(p.get("bone_height") or plan.get("bone_height")),
                             "bone_type": bone, "risk_level": plan.get("risk_level"), "risk_score": plan.get("risk_score"),
                             "sheet": sh})
            if sh.get("found"):
                systems.setdefault(sh["title"], sh)
        for p in plans:
            pos = str(p.get("position") or "")
            sh = next((i["sheet"] for i in implants if i["position"] == pos), None)
            checks += site_checks(p, site_plan.get(pos) or {}, meas.get(pos) or {}, ranges)
            checks += selection_guide_checks(p, site_plan.get(pos) or {}, sh or {})
        checks += adjacency_reminders(plans, ranges)

        # photos
        phases = [1] if kind == "pre_surgical" else [1, 2, 3, 4]
        docs = [] if consent["withdrawn"] else await self.photo_docs(pid, phases)
        photo_sets: Dict[str, List[Dict[str, Any]]] = {}
        face = []
        for d in docs:
            tab, ph = d.get("tab"), d.get("phase")
            if tab == "eo":
                if not opt["show_face_photo"] or ph != 1:
                    continue
                masked = bool((d.get("face_mask") or {}).get("rects"))
                if not masked and not consent["identifiable_face_allowed"]:
                    continue  # never place an unmasked face without consent (BR-11)
                face.append({"doc": d, "label": d.get("label_text") or "Face", "masked": masked})
                continue
            photo_sets.setdefault(f"{ph}:{'rad' if tab == 'rad' else 'clin'}", []).append({"doc": d, "label": d.get("label_text") or ""})

        async def to_path(entry):
            try:
                entry["path"] = str(await asyncio.to_thread(self.photos.variant, entry["doc"], "rendered"))
            except Exception:
                entry["path"] = None
            entry.pop("doc", None)
            return entry
        for lst in [face] + list(photo_sets.values()):
            for e in lst:
                await to_path(e)
        face = [f for f in face if f.get("path")][:1]
        photo_sets = {k: [e for e in v if e.get("path")] for k, v in photo_sets.items()}

        a = {"submitted": fmt_date(proc.get("phase1_requested_at") or proc.get("submitted_at")),
             "supervisor_at": fmt_date(proc.get("supervisor_phase1_approved_at")),
             "incharge_at": fmt_date(proc.get("implant_incharge_phase1_approved_at")),
             "supervisor_notes": proc.get("phase1_supervisor_notes"), "incharge_notes": proc.get("phase1_incharge_notes")}
        consent_form = proc.get("patient_consent_form") or {}
        loading = proc.get("loading_type")
        plan = {
            "procedure_type": proc.get("implant_procedure_type") or "Implant case",
            "summary": proc.get("procedure_summary") or " · ".join(
                f"{SITE_TYPE_LABEL.get(s['site_type'], '').split(' ')[0]}: {s['site']}" for s in per_site if s["site_type"]),
            "surgery_type": " — ".join(x for x in [proc.get("procedure_surgery_type"), proc.get("guided_surgery_type")] if x),
            "loading": _join(loading), "prosthetic": proc.get("prosthetic_plan_other") or proc.get("prosthetic_plan"),
            "grafting": proc.get("bone_graft_specifications"), "graft_material": proc.get("bone_graft_material_details"),
            "sinus_lift": proc.get("sinus_lift_type"), "surgery_date": fmt_date(proc.get("procedure_date")),
        }
        texts = await self.texts(pid, kind)
        payload: Dict[str, Any] = {
            "kind": kind,
            "meta": {"title": KINDS[kind]["title"], "kicker": KINDS[kind]["kicker"], "case_code": case_code(proc),
                     "org_name": branding.get("name") or "", "generated_date": now_utc().strftime("%d %b %Y"),
                     "source_label": "approved Phase 1 record" if kind == "pre_surgical" else "completed case record",
                     "options": opt},
            "team": {"student": proc.get("student_name"), "supervisor": proc.get("supervisor_name"),
                     "incharge": proc.get("implant_incharge_name")},
            "patient": patient, "face": face,
            "medical": {"risk_level": proc.get("medical_risk_level"), "factors": factors, "labs": labs},
            "dental": {"present": [str(t) for t in proc.get("teeth_present") or []], "missing": [str(t) for t in proc.get("missing_teeth") or []],
                       "site_plan": site_plan, "per_site": per_site, "periodontal": proc.get("periodontal_status"),
                       "implant_sites": [i["position"] for i in implants]},
            "occlusal": [(k, v) for k, v in [("Occlusal scheme", proc.get("occlusal_scheme")), ("Parafunction", proc.get("parafunction_habit")),
                                             ("Vertical dimension", proc.get("vertical_dimension") or proc.get("vertical_dimension_mm")),
                                             ("Interarch space", f"{proc['available_interarch_space']} mm" if proc.get("available_interarch_space") else None),
                                             ("Opposing dentition", proc.get("opposing_dentition") or proc.get("opposing_arch")),
                                             ("TMJ", proc.get("tmj"))] if v],
            "aesthetic": [(k, v) for k, v in [("Smile line", proc.get("smile_line")), ("Gingival biotype", proc.get("gingival_biotype"))] if v],
            "photos": photo_sets, "photos_withheld": consent["withdrawn"],
            "plan": plan, "implants": implants, "systems": list(systems.values()), "checks": checks,
            "consent": {"version": consent_form.get("version"), "method": consent_form.get("method") or ("e-signature" if consent_form.get("esigned") else "uploaded" if consent_form.get("filename") else None),
                        "language": consent_form.get("language"), "signed_at": fmt_date(consent_form.get("signed_at") or consent_form.get("uploaded_at"))},
            "approvals": a, "student_text": texts,
            "built_by": built_by_name,
        }
        if kind == "case":
            payload["phases"] = await self._later_phases(proc, placed or implants)
        payload["discussion"] = self._discussion(payload)
        payload["logo_bytes"] = branding.get("logo_bytes")
        return payload

    async def _later_phases(self, proc: Dict[str, Any], placed: List[Dict[str, Any]]) -> Dict[str, Any]:
        p2 = proc.get("phase2_data") or {}
        p3 = proc.get("phase3_data") or {}
        s1 = proc.get("phase4_step1_data") or {}
        s2 = proc.get("phase4_step2_data") or {}
        per2 = p2.get("per_implant") or {}
        trace = p2.get("implant_traceability") or {}
        torques = p2.get("torque_values") or []
        isq3 = p3.get("isq_value")
        isq3 = isq3 if isinstance(isq3, list) else ([isq3] if isq3 not in (None, "") else [])
        rows = []
        for i, imp in enumerate(placed):
            pos = str(imp.get("tooth_number") or imp.get("position") or "")
            rec = per2.get(pos) or {}
            tr = trace.get(pos) or trace.get(f"idx{i}") or {}
            torque = rec.get("torque_ncm") or imp.get("insertion_torque_ncm") or (torques[i] if i < len(torques) else None)
            rows.append({"site": pos,
                         "implant": " ".join(x for x in [str(imp.get("brand") or ""), str(imp.get("system") or imp.get("system_name") or "")] if x) or "—",
                         "size": f"Ø{_num(imp.get('diameter')):.1f} × {_num(imp.get('length')):g} mm" if _num(imp.get("diameter")) and _num(imp.get("length")) else "—",
                         "lot": tr.get("lot") or imp.get("lot_number") or "—",
                         "torque": f"{torque} Ncm" if torque not in (None, "") else "—",
                         "isq2": str(rec.get("isq") or imp.get("isq") or "—"),
                         "isq3": str(isq3[i]) if i < len(isq3) and isq3[i] not in (None, "") else "—",
                         "timing": rec.get("timing_type") or "—",
                         "status": imp.get("_survival_status") or "Active"})
        surgery = [(k, v) for k, v in [
            ("Surgery date", fmt_date(proc.get("phase2_actual_done_date") or proc.get("phase2_date"))),
            ("Flap design", p2.get("flap_design")), ("Drilling", p2.get("drilling_type")),
            ("Grafting", p2.get("bone_graft_details")), ("Multi-unit abutments", "Placed" if p2.get("mua_placed") else None),
            ("Immediate prosthesis", p2.get("prosthesis_type")),
            ("Healing abutment cuff", _join(p2.get("healing_abutment_cuff_height")) + " mm" if p2.get("healing_abutment_cuff_height") else None),
            ("Sutures", "Placed" if p2.get("sutures_placed") else None)] if v]
        healing = [(k, v) for k, v in [
            ("Second stage", fmt_date(proc.get("phase3_done_date") or proc.get("stage2_surgical_completed_at"))),
            ("ISQ at second stage", ", ".join(str(x) for x in isq3 if x not in (None, "")) or None),
            ("Healing abutment height", f"{p3['healing_abutment_height']} mm" if p3.get("healing_abutment_height") else None)] if v]
        prosth = [(k, v) for k, v in [
            ("Final prosthesis", s1.get("final_prosthetic_plan") or proc.get("final_prosthetic_plan") or proc.get("prosthetic_plan")),
            ("Material", s1.get("prosthetic_material")), ("Abutment", s1.get("custom_abutment")),
            ("Impression", s1.get("impression_type")), ("Attachment", s1.get("overdenture_attachment")),
            ("Delivered", fmt_date(proc.get("phase4_step2_done_date"))),
            ("Delivery confirmed", None if s2.get("confirmation_statement") is None else ("Yes" if s2.get("confirmation_statement") else "No"))] if v]
        torque_rows, prosthesis = [], {}
        if self.torque_cb:
            try:
                cmp = await self.torque_cb(self.db, proc) or {}
                prosthesis = cmp.get("prosthesis") or {}
                for r in cmp.get("rows") or []:
                    def cell(c):
                        if not c:
                            return "—"
                        t = f"{c['applied_ncm']} Ncm" if c.get("applied_ncm") is not None else str(c.get("method") or "—").replace("_", " ")
                        return t + (" (outside rec.)" if c.get("deviation") in ("below", "above") else "")
                    torque_rows.append({"site": r.get("fdi"), "joint": r.get("label"), "p2": cell(r.get("phase2")),
                                        "p3": cell(r.get("phase3")), "p4": cell(r.get("phase4"))})
            except Exception:
                log.exception("case presentation: torque comparison failed")
        timeline = [
            ("1", "Diagnosis & planning", fmt_date(proc.get("supervisor_phase1_approved_at") or proc.get("phase1_completed_at"))),
            ("2", "Implant surgery", fmt_date(proc.get("phase2_actual_done_date") or proc.get("phase2_completed_at"))),
            ("3", "Healing & second stage", fmt_date(proc.get("phase3_done_date") or proc.get("stage2_surgical_completed_at"))),
            ("4", "Prosthetic rehabilitation", fmt_date(proc.get("phase4_step2_done_date") or proc.get("treatment_completed_at"))),
            ("5", "Maintenance", "Recalls after delivery"),
        ]
        comments = []
        for ph, keys in (("Phase 1", ("phase1_supervisor_notes", "phase1_incharge_notes")),
                         ("Phase 2", ("phase2_supervisor_notes", "phase2_incharge_notes")),
                         ("Phase 3", ("phase3_supervisor_notes", "phase3_incharge_notes")),
                         ("Phase 4", ("phase4_step2_supervisor_notes", "phase4_step2_incharge_notes"))):
            for role, k in zip(("Supervisor", "In-Charge"), keys):
                if proc.get(k):
                    comments.append((f"{ph} · {role}", proc[k]))
        return {"implant_rows": rows, "surgery": surgery, "healing": healing, "prosthetic": prosth,
                "torque_rows": torque_rows, "prosthesis": prosthesis, "timeline": timeline, "comments": comments,
                "completed": fmt_date(proc.get("treatment_completed_at") or proc.get("phase4_step2_done_date"))}

    @staticmethod
    def _discussion(p: Dict[str, Any]) -> List[str]:
        out: List[str] = []
        if p["kind"] == "pre_surgical":
            for c in p["checks"]:
                if c["result"] in (BORDERLINE, REVIEW):
                    out.append(c.get("say") or f"Site {c['site']} — {c['check']}: measured {c['measured']} against a working range of {c['needed']} ({c['rule']}).")
            for c in p["checks"]:
                if c["result"] == INFO:
                    out.append(f"Sites {c['site']} — {c['check']} ({c['needed']} {c['rule']}) is not measured yet; confirm it on the CBCT plan.")
        for sh in p["systems"]:
            props = dict(sh["properties"])
            if not props.get("Recommended insertion torque") or not props.get("Prosthetic torque"):
                out.append(f"{sh['title']} — torque values are not complete in the Implanr catalogue; confirm them from the manufacturer's IFU.")
        flags = [f"{f[0]} {str(f[1]).lower()}" for f in p["medical"]["factors"] if f[2] in (BORDERLINE, REVIEW)]
        if flags and p["kind"] == "pre_surgical":
            hb = next((l[1] for l in p["medical"]["labs"] if l[0] == "HbA1c"), None)
            out.append("Medical — " + "; ".join(flags) + (f" (HbA1c {hb} %)" if hb else "") +
                       ": note the bearing on healing, surgical timing and antibiotic cover.")
        if p["kind"] == "case":
            for r in (p.get("phases") or {}).get("torque_rows") or []:
                if "outside rec." in " ".join([r["p2"], r["p3"], r["p4"]]):
                    out.append(f"Site {r['site']} — {r['joint']}: a recorded tightening torque was outside the manufacturer's recommendation.")
        return out

    # ── build ──
    async def build(self, proc: Dict[str, Any], kind: str, user: Optional[dict], options: Optional[Dict[str, Any]],
                    trigger: str) -> Dict[str, Any]:
        from case_presentation_render import render as render_deck
        pid = str(proc["_id"])
        av = availability(proc, kind)
        if not av["available"]:
            raise HTTPException(status_code=409, detail=av["reason"])
        busy = await self.db.case_presentations.find_one({"procedure_id": pid, "kind": kind, "status": "building"})
        if busy and (now_utc() - (_aware(busy.get("started_at")) or now_utc())).total_seconds() < BUILD_STALE_SECONDS:
            raise HTTPException(status_code=409, detail="A presentation is already being built — try again in a moment.")
        last = await self.db.case_presentations.find_one({"procedure_id": pid, "kind": kind}, sort=[("version", -1)])
        version = int((last or {}).get("version") or 0) + 1
        opt = {**DEFAULT_OPTIONS, **(options or {})}
        doc = {"procedure_id": pid, "kind": kind, "version": version, "status": "building", "trigger": trigger,
               "options": opt, "started_at": now_utc(), "built_by": (user or {}).get("_id") or "system",
               "built_by_name": (user or {}).get("name") or "Implanr (automatic)"}
        res = await self.db.case_presentations.insert_one(doc)
        try:
            payload = await self.collect(proc, kind, opt, doc["built_by_name"])
            src_hash = await self.source_hash(proc, kind)
            logo = None
            if payload.get("logo_bytes"):
                logo = payload["logo_bytes"]
            elif self.logo_path and self.logo_path.exists():
                logo = self.logo_path.read_bytes()
            payload.pop("logo_bytes", None)
            data, slide_count = await asyncio.to_thread(render_deck, payload, logo)
            base = f"{case_code(proc)}_{KINDS[kind]['slug']}_v{version}"
            folder = self.root / pid
            folder.mkdir(parents=True, exist_ok=True)
            pptx = folder / f"{base}.pptx"
            pptx.write_bytes(data)
            files = {"pptx": {"name": pptx.name, "size": len(data), "sha256": hashlib.sha256(data).hexdigest()}}
            pdf = await asyncio.to_thread(convert_to_pdf, pptx)
            if pdf:
                files["pdf"] = {"name": pdf.name, "size": pdf.stat().st_size}
            for f in files.values():
                self._mirror(folder / f["name"])
            upd = {"status": "ready", "files": files, "slide_count": slide_count, "source_hash": src_hash,
                   "built_at": now_utc(), "library_versions": {s["title"]: str(s.get("library_version") or "") for s in payload["systems"]}}
            await self.db.case_presentations.update_one({"_id": res.inserted_id}, {"$set": upd})
            doc.update(upd)
            await self.log_access(action="case_presentation.built", resource_type="case_presentation",
                                  resource_id=str(res.inserted_id), user=user, extra={"procedure_id": pid, "kind": kind, "version": version, "trigger": trigger})
        except HTTPException:
            await self.db.case_presentations.delete_one({"_id": res.inserted_id})
            raise
        except Exception as e:  # pragma: no cover - logged and shown as "failed"
            log.exception("case presentation build failed")
            await self.db.case_presentations.update_one({"_id": res.inserted_id}, {"$set": {"status": "failed", "error": str(e)[:300], "built_at": now_utc()}})
            doc.update({"status": "failed", "error": str(e)[:300]})
        doc["_id"] = res.inserted_id
        return doc

    def _mirror(self, p: Path) -> None:
        try:
            import s3_storage
            if s3_storage.is_configured():
                s3_storage.put_file(p, self.uploads)
        except Exception:
            pass

    def schedule(self, procedure_id: str, kind: str, trigger: str) -> None:
        """Fire-and-forget build (Phase approval hook, first open). Never raises."""
        key = f"{procedure_id}:{kind}"
        t = self._tasks.get(key)
        if t and not t.done():
            return

        async def run():
            try:
                proc = await self.db.procedures.find_one({"_id": ObjectId(procedure_id)})
                if not proc or not availability(proc, kind)["available"]:
                    return
                if await self.db.case_presentations.find_one({"procedure_id": procedure_id, "kind": kind, "status": {"$in": ["ready", "building"]}}):
                    return
                doc = await self.build(proc, kind, None, None, trigger)
                if doc.get("status") == "ready":
                    msg = f"{KINDS[kind]['title']} ready for case {case_code(proc)}."
                    for uid in filter(None, {proc.get("student_id"), proc.get("supervisor_id")}):
                        await self.db.notifications.insert_one({"user_id": uid, "procedure_id": procedure_id, "message": msg,
                                                                "type": "case_presentation", "read": False, "created_at": datetime.utcnow()})
            except Exception:
                log.exception("scheduled case presentation build failed")
        try:
            self._tasks[key] = asyncio.get_running_loop().create_task(run())
        except RuntimeError:
            pass

    def public(self, d: Dict[str, Any], current_hash: Optional[str]) -> Dict[str, Any]:
        files = d.get("files") or {}
        return {"id": str(d["_id"]), "version": d.get("version"), "status": d.get("status"), "trigger": d.get("trigger"),
                "built_by_name": d.get("built_by_name"), "built_at": d.get("built_at") or d.get("started_at"),
                "slide_count": d.get("slide_count"), "has_pdf": "pdf" in files, "options": d.get("options") or {},
                "is_current": bool(current_hash and d.get("source_hash") == current_hash), "error": d.get("error"),
                "presented": d.get("presented"), "file_names": {k: v.get("name") for k, v in files.items()}}


def convert_to_pdf(pptx: Path) -> Optional[Path]:
    """PPTX → PDF with LibreOffice (headless). Returns None when LibreOffice is not installed."""
    exe = shutil.which("soffice") or shutil.which("libreoffice")
    if not exe:
        return None
    try:
        with tempfile.TemporaryDirectory() as profile:
            subprocess.run([exe, f"-env:UserInstallation=file://{profile}", "--headless", "--convert-to", "pdf",
                            "--outdir", str(pptx.parent), str(pptx)], check=True, capture_output=True, timeout=150)
        out = pptx.with_suffix(".pdf")
        return out if out.exists() else None
    except Exception:
        log.exception("PDF conversion failed")
        return None


def page_image(pdf: Path, page: int, width: int = 1600) -> Path:
    out = pdf.with_name(f"{pdf.stem}_p{page}_{width}.jpg")
    if out.exists():
        return out
    import pymupdf
    with pymupdf.open(str(pdf)) as docpdf:
        if not 1 <= page <= docpdf.page_count:
            raise HTTPException(status_code=404, detail="No such slide")
        pg = docpdf[page - 1]
        zoom = width / pg.rect.width
        pix = pg.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom))
        pix.save(str(out), jpg_quality=82)
    return out


# ───────────────────────────── router ─────────────────────────────
class BuildBody(BaseModel):
    show_full_name: bool = False
    show_registration_number: bool = False
    show_face_photo: bool = True
    hidden_slides: List[str] = []


class TextBody(BaseModel):
    rationale: str = Field("", max_length=800)
    discussion_points: List[str] = Field(default_factory=list, max_length=4)


class PresentedBody(BaseModel):
    presented_on: Optional[str] = Field(None, max_length=30)
    comment: str = Field("", max_length=500)


def build_router(db, get_current_user, user_from_token: Callable, photos: PhotoService, svc: PresentationService):
    r = APIRouter(tags=["case-presentation"])
    optional_user = get_current_user_optional_factory(user_from_token)

    def check_kind(kind: str) -> None:
        if kind not in KINDS:
            raise HTTPException(status_code=404, detail="Unknown presentation")

    async def version_doc(pid: str, kind: str, version: int) -> Dict[str, Any]:
        d = await db.case_presentations.find_one({"procedure_id": pid, "kind": kind, "version": version})
        if not d:
            raise HTTPException(status_code=404, detail="Version not found")
        return d

    @r.get("/procedures/{procedure_id}/case-presentations/{kind}")
    async def get_presentation(procedure_id: str, kind: str, current_user: dict = Depends(get_current_user)):
        check_kind(kind)
        proc = await photos.load_proc(procedure_id, current_user)
        av = availability(proc, kind)
        versions = [d async for d in db.case_presentations.find({"procedure_id": procedure_id, "kind": kind}).sort("version", -1)]
        for d in versions:   # a build interrupted by a restart must not stay "building" for ever
            if d.get("status") == "building" and (now_utc() - (_aware(d.get("started_at")) or now_utc())).total_seconds() > BUILD_STALE_SECONDS:
                d.update({"status": "failed", "error": "Build interrupted — try again"})
                await db.case_presentations.update_one({"_id": d["_id"]}, {"$set": {"status": "failed", "error": d["error"]}})
        current = await svc.source_hash(proc, kind) if av["available"] else None
        can_edit = photos.can_edit(proc, current_user)
        if av["available"] and can_edit and not versions:
            svc.schedule(procedure_id, kind, "first_open")   # cases approved before this feature existed
        return {"kind": kind, "title": KINDS[kind]["title"], **av, "can_edit": can_edit,
                "can_mark_presented": current_user.get("role") in FACULTY_ROLES,
                "pdf_supported": bool(shutil.which("soffice") or shutil.which("libreoffice")),
                "locked_slides": sorted(LOCKED_SLIDES), "text": await svc.texts(procedure_id, kind),
                "versions": [svc.public(d, current) for d in versions], "building": not versions and av["available"] and can_edit}

    @r.post("/procedures/{procedure_id}/case-presentations/{kind}/build")
    async def build(procedure_id: str, kind: str, body: BuildBody, current_user: dict = Depends(get_current_user)):
        check_kind(kind)
        proc = await photos.load_proc(procedure_id, current_user)
        if not photos.can_edit(proc, current_user):
            raise HTTPException(status_code=403, detail="Read-only access")
        doc = await svc.build(proc, kind, current_user, body.model_dump(), "rebuild_by_user")
        return {"version": svc.public(doc, doc.get("source_hash"))}

    @r.put("/procedures/{procedure_id}/case-presentations/{kind}/text")
    async def put_text(procedure_id: str, kind: str, body: TextBody, current_user: dict = Depends(get_current_user)):
        check_kind(kind)
        proc = await photos.load_proc(procedure_id, current_user)
        if not photos.can_edit(proc, current_user):
            raise HTTPException(status_code=403, detail="Read-only access")
        pts = [p.strip()[:200] for p in body.discussion_points if p and p.strip()][:4]
        await db.case_presentation_texts.update_one(
            {"procedure_id": procedure_id, "kind": kind},
            {"$set": {"rationale": body.rationale.strip(), "discussion_points": pts, "updated_by": current_user["_id"],
                      "updated_by_name": current_user.get("name"), "updated_at": now_utc()}}, upsert=True)
        await svc.log_access(action="case_presentation.text_saved", resource_type="case_presentation", resource_id=procedure_id,
                             user=current_user, extra={"kind": kind})
        return {"text": await svc.texts(procedure_id, kind)}

    @r.post("/procedures/{procedure_id}/case-presentations/{kind}/{version}/presented")
    async def mark_presented(procedure_id: str, kind: str, version: int, body: PresentedBody, current_user: dict = Depends(get_current_user)):
        check_kind(kind)
        if current_user.get("role") not in FACULTY_ROLES:
            raise HTTPException(status_code=403, detail="Only faculty can record a presentation")
        await photos.load_proc(procedure_id, current_user)
        d = await version_doc(procedure_id, kind, version)
        if d.get("status") != "ready":
            raise HTTPException(status_code=409, detail="This version is not ready")
        pres = {"on": body.presented_on or now_utc().strftime("%Y-%m-%d"), "comment": body.comment.strip(),
                "recorded_by": current_user["_id"], "recorded_by_name": current_user.get("name"), "recorded_at": now_utc()}
        await db.case_presentations.update_one({"_id": d["_id"]}, {"$set": {"presented": pres}})
        proc = await db.procedures.find_one({"_id": ObjectId(procedure_id)}, {"student_id": 1})
        if proc and proc.get("student_id"):
            await db.notifications.insert_one({"user_id": proc["student_id"], "procedure_id": procedure_id,
                                               "message": f"{KINDS[kind]['title']} marked as presented by {current_user.get('name')}.",
                                               "type": "case_presentation", "read": False, "created_at": datetime.utcnow()})
        await svc.log_access(action="case_presentation.presented", resource_type="case_presentation", resource_id=str(d["_id"]),
                             user=current_user, extra={"procedure_id": procedure_id, "kind": kind, "version": version})
        return {"presented": pres}

    async def _file(procedure_id: str, kind: str, version: int, fmt: str, user: dict) -> Path:
        await photos.load_proc(procedure_id, user)
        d = await version_doc(procedure_id, kind, version)
        f = (d.get("files") or {}).get(fmt)
        if not f:
            raise HTTPException(status_code=404, detail="File not available for this version")
        p = svc.file_path(procedure_id, f["name"])
        if not svc.ensure_local(p):
            raise HTTPException(status_code=404, detail="File not found")
        return p

    @r.get("/procedures/{procedure_id}/case-presentations/{kind}/{version}/file")
    async def download(procedure_id: str, kind: str, version: int, fmt: str = Query("pptx"), token: Optional[str] = Query(None),
                       current_user: Optional[dict] = Depends(optional_user)):
        check_kind(kind)
        user = current_user or (await user_from_token(token) if token else None)
        if not user:
            raise HTTPException(status_code=401, detail="Authentication required")
        if fmt not in ("pptx", "pdf"):
            raise HTTPException(status_code=400, detail="fmt must be pptx or pdf")
        p = await _file(procedure_id, kind, version, fmt, user)
        await svc.log_access(action=f"case_presentation.downloaded_{fmt}", resource_type="case_presentation",
                             resource_id=procedure_id, user=user, extra={"kind": kind, "version": version})
        media = "application/pdf" if fmt == "pdf" else "application/vnd.openxmlformats-officedocument.presentationml.presentation"
        return FileResponse(str(p), media_type=media, filename=p.name)

    @r.get("/procedures/{procedure_id}/case-presentations/{kind}/{version}/slides/{page}")
    async def slide_image(procedure_id: str, kind: str, version: int, page: int, w: int = Query(1600, ge=320, le=2400),
                          token: Optional[str] = Query(None), current_user: Optional[dict] = Depends(optional_user)):
        check_kind(kind)
        user = current_user or (await user_from_token(token) if token else None)
        if not user:
            raise HTTPException(status_code=401, detail="Authentication required")
        p = await _file(procedure_id, kind, version, "pdf", user)
        width = 800 if w <= 800 else 1600 if w <= 1600 else 2400
        img = await asyncio.to_thread(page_image, p, page, width)
        return FileResponse(str(img), media_type="image/jpeg")

    return r
