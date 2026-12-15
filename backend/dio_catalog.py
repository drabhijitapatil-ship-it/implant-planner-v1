"""DIO Implant (Busan, Korea) — UF II and UF III Int. Submerged systems.

Single source of truth for everything Implanr knows about DIO:
fixture grid, prosthetic components, surgical kits, DIO NAVI guided kits,
selection guide, drilling sequence and indications.

Source: DIO India Products Catalogue Ver 4 (04 Nov 2026), 48 pages.
Every value below is read from that catalogue. Values the catalogue does not
print (insertion torque, prosthetic screw torque, drill speeds, starter-drill
diameter, bone-density drilling modifications) are NOT filled in; Implanr
shows "Not recorded in Implanr catalogue" or the DIO_NOT_PRINTED text.

Wiring (all restart-safe, no manual seed script needed):
  implant_library_data.SYSTEMS      <- LIBRARY_SIZES
  implant_catalog_seed.CATALOG_EXTRA <- CATALOG_RECORDS
  server.IMPLANT_INDICATIONS         <- SERVER_INDICATIONS
  server.DRILLING_PROTOCOLS          <- DRILLING_PROTOCOL_ENTRIES
  implant_indications.IMPLANT_SYSTEM_DETAILS <- SYSTEM_DETAILS
"""
from typing import Any, Dict, List, Optional, Tuple

import dio_components_data as _cd

BRAND = "DIO"
SOURCE = "DIO India Products Catalogue Ver 4 (04 Nov 2026)"
NOT_RECORDED = "Not recorded in Implanr catalogue"
DIO_NOT_PRINTED = "Not printed in DIO catalogue — refer to the DIO surgical manual"

SYS_NARROW = "UF II Narrow"
SYS_REGULAR = "UF II Regular"
SYS_WIDE = "UF II Wide"
SYS_UF3 = "UF III"
SYSTEMS_ORDER = (SYS_NARROW, SYS_REGULAR, SYS_WIDE, SYS_UF3)

# ── Fixture grid (catalogue pp. 16–22) ─────────────────────────────────────
# diameter -> (apex Ø, HSA lengths, UV Active lengths)
_L_N = [8.5, 10, 11.5, 13, 15]
_L_N_UV = [8.5, 10, 11.5, 13]
_L_R38 = [8.5, 10, 11.5, 13, 15, 16, 18]
_L_R = [5.5, 7, 8.5, 10, 11.5, 13, 15, 16, 18]
_L_R_UV = [5.5, 7, 8.5, 10, 11.5, 13]
_L_W = [5.5, 7, 8.5, 10, 11.5, 13, 15]
_L_W_UV = [5.5, 7, 8.5, 10, 11.5, 13]

FIXTURES: Dict[str, Dict[float, Dict[str, Any]]] = {
    SYS_NARROW: {
        3.0: {"apex": 1.6, "hsa": _L_N, "uv": _L_N_UV, "note": "Ø3.0 is for the anterior region only (p.17)"},
        3.3: {"apex": 1.9, "hsa": _L_N, "uv": _L_N_UV},
    },
    SYS_REGULAR: {
        3.8: {"apex": 1.4, "hsa": _L_R38, "uv": [8.5, 10, 11.5, 13]},
        4.0: {"apex": 1.6, "hsa": _L_R, "uv": _L_R_UV},
        4.5: {"apex": 1.6, "hsa": _L_R, "uv": _L_R_UV},
        5.0: {"apex": 2.0, "hsa": _L_R, "uv": _L_R_UV},
        5.5: {"apex": 2.5, "hsa": _L_R, "uv": _L_R_UV},
    },
    SYS_WIDE: {
        5.9: {"apex": 3.6, "hsa": _L_W, "uv": _L_W_UV},
        6.4: {"apex": 3.6, "hsa": _L_W, "uv": _L_W_UV},
        6.9: {"apex": 3.6, "hsa": [7, 8.5, 10, 11.5, 13, 15], "uv": [],
              "note": "No UV Active row printed for Ø6.9"},
    },
    SYS_UF3: {
        3.8: {"apex": 1.4, "hsa": [8.5, 10, 11.5, 13], "uv": [8.5, 10, 11.5, 13]},
        4.0: {"apex": 1.6, "hsa": [7, 8.5, 10, 11.5, 13], "uv": [7, 8.5, 10, 11.5, 13]},
        4.5: {"apex": 1.6, "hsa": [7, 8.5, 10, 11.5, 13], "uv": [7, 8.5, 10, 11.5, 13]},
        5.0: {"apex": 2.0, "hsa": [7, 8.5, 10, 11.5, 13], "uv": [7, 8.5, 10, 11.5, 13]},
    },
}
HEX_MM = {SYS_NARROW: 1.7, SYS_REGULAR: 2.5, SYS_WIDE: 2.5, SYS_UF3: 2.5}
COVER_SCREW = {SYS_NARROW: "UNSCS 2700", SYS_REGULAR: "SSCS 3400", SYS_WIDE: "SSCS 3400", SYS_UF3: "SSCS 3400"}


_WIDE_CODE = {5.9: "60", 6.4: "65", 6.9: "70"}


def _fmt(v: float) -> str:
    return f"{v:g}"


def order_code(system: str, diameter: float, length: float, surface: str = "HSA",
               with_cover_screw: bool = False) -> Optional[str]:
    """DIO order code for one fixture, or None if the size is not in the catalogue.

    UF II: UF(II)[N|W] DDLLSF (fixture), …S (with cover screw), …UV3 (UV Active).
    UF III: UFIII DDLLSF / DDLLUV3.
    """
    cell = FIXTURES.get(system, {}).get(float(diameter))
    if not cell:
        return None
    lengths = cell["uv"] if surface == "UV" else cell["hsa"]
    if float(length) not in [float(x) for x in lengths]:
        return None
    # Wide fixtures are coded by nominal size: Ø5.9 → 60, Ø6.4 → 65, Ø6.9 → 70 (p.19).
    dd = _WIDE_CODE.get(float(diameter)) if system == SYS_WIDE else f"{int(round(float(diameter) * 10)):02d}"
    ll = f"{int(float(length)):02d}"
    if system == SYS_UF3:
        prefix = "UFIII"
    else:
        prefix = "UF(II)N" if system == SYS_NARROW else "UF(II)"
    if surface == "UV":
        suffix = "UV3"
    else:
        suffix = "S" if with_cover_screw else "SF"
    return f"{prefix} {dd}{ll}{suffix}"


# Implant library rows (HSA availability is the superset of UV Active).
LIBRARY_SIZES: Dict[Tuple[str, str], List[Tuple[float, float]]] = {
    (BRAND, sys_name): [(d, float(L)) for d, cell in sorted(grid.items()) for L in cell["hsa"]]
    for sys_name, grid in FIXTURES.items()
}

# ── Catalogue facts shared by every DIO record ─────────────────────────────
CONNECTION = {"type": "internal_hex", "subtype": "11° dual Morse taper + internal hex",
              "indexing": "hex (H = engaging, N = non-engaging)"}
SURFACES = [
    {"name": "HSA (Hybrid SLA)", "code_suffix": "SF / S",
     "detail": "Upper 2.5 mm micro surface Ra 0.5–1 µm; body and apex macro+micro Ra 2.0 ± 0.5 µm (p.12)"},
    {"name": "UV Active", "code_suffix": "UV3",
     "detail": "Vacuum-UV (172 nm) photofunctionalisation in DIO UV Activator 2; superhydrophilic in 20 s; "
               ">70% hydrocarbon removal at 20 s, >90% at 60 s — manufacturer data (pp.14–15, 41–44)"},
]
COMMON_FEATURES = [
    "11° dual Morse taper + internal hex connection; platform switching (p.6)",
    "Open thread; self-tapping cutting edge; 15° tapered apex; rounded apex for sinus cases (p.6)",
    "HSA (Hybrid SLA) surface; UV Active option (order-code suffix UV3)",
    "Manufacturer-reported 99.78% success (2,638/2,644 implants, single Korean clinic) and +49% bone "
    "formation vs RBM at 3 weeks — manufacturer data, not independent evidence (p.9)",
    "Guided surgery: DIO NAVI (metal sleeve in guide, 8 mm drill tube, double-contact drilling)",
]
UF2_FEATURES = ["UF II: taper-combined shape — tapered upper thread, straight body; easy insertion-depth "
                "control; 'stable torque at every bone quality' (p.12)"]
UF3_FEATURES = ["UF III: fully tapered body; extra diameter (+0.05 mm), wide thread pitch (+0.1 mm), "
                "long sharp cutting edge — designed for soft bone, sinus cases and immediate placement (pp.11–13)",
                "UF III: in soft bone DIO shortens drilling to 1–4 steps depending on diameter (under-drilling); "
                "the exact shortened steps are not printed in the catalogue (pp.11–12)"]

# Selection guide, p.13 (○ recommended, △ both systems acceptable, X not recommended)
SELECTION_GUIDE = [
    ("D1", "△", "○"), ("D2", "○", "○"), ("D3", "○", "△"), ("D4", "○", "△"),
    ("Maxillary anterior", "○", "○"), ("Maxillary posterior", "○", "△"),
    ("Mandibular anterior", "X", "○"), ("Mandibular posterior", "△", "○"),
    ("Immediate implantation after extraction", "○", "△"),
]  # (criterion, UF III, UF II)

DATA_FLAGS = [
    "Healing abutment, Regular-Wide: column printed Ø4.0 but codes are SSHA 45xx (recorded as printed) — p.23",
    "Locator, Narrow: cuff 5 and cuff 6 both printed as 02965 — p.26",
    "Short Wide is named Ø6.0/6.5/7.0 on p.16, but 5.5 mm codes exist only in the Ø5.9 and Ø6.4 rows; no Ø7.0 × 5.5",
    "'[H]' suffix on angled abutments and Regular-Wide scan adapters is not explained",
    "Two Ø6 H-scan body codes per length (…1H / …2H) are not distinguished",
    "DeSR abutment (SRP type, cementless) is described on p.27 without order codes",
    "No insertion torque, prosthetic screw torque or drill speed is printed anywhere in the catalogue",
]

DESR_COMPONENT = {
    "type": "multi_unit_abutment", "subtype": "DeSR abutment (SRP type, cementless)",
    "platform": "UF II / UF III",
    "notes": "Screw-retained prosthesis abutment for limited vertical space: accommodates <5 mm, "
             "whereas the DIO MUA needs ≥6 mm vertical height and compensates up to 45°. Two-channel "
             "version listed as 'coming soon'. Order codes not printed (p.27).",
    "part_numbers": [], "source_pages": "27",
}

SURGICAL_KITS = [
    {"code": "UF 07", "name": "UF Surgical Kit",
     "contents": "Starter drill, Lindemann drill, drill extension, Ø2.0 drill (8.5–13), parallel pins; final drills "
                 "7–13 mm: Ø2.7 (fixture 3.0/3.3), Ø3.0 (3.8), Ø3.2 (4.0), Ø3.8 (4.5), Ø4.3 (5.0); profile drills "
                 "Ø3.0/3.3/3.8/4.0/4.5/5.0; fixture drivers (narrow and regular, machine and ratchet, short and long); "
                 "screw drivers"},
    {"code": "UF 08", "name": "UF System Narrow Kit",
     "contents": "Starter drill, Ø2.0 drill, parallel pin, Ø2.7 final drill (8.5–13), profile drills Ø3.0/Ø3.3"},
    {"code": "UF M 09", "name": "UF System Wide Kit",
     "contents": "Final drills 7–11.5 mm: Ø5.0 (fixture 5.9), Ø5.5 (6.4), Ø6.0 (6.9); profile and tap drill per "
                 "wide diameter; trephines Ø3.9/4.7, Ø4.4/5.2, Ø4.9/5.7; fixture drivers"},
    {"code": "SMK 01", "name": "Sinus Master Kit", "contents": "Crestal and lateral sinus instruments"},
    {"code": "DRS 02", "name": "New Dr. SOS+ Kit",
     "contents": "17 tools for fixture, abutment and screw fracture and worn hexes (9 applications)"},
    {"code": "BEP M 00", "name": "Bone Expander Kit", "contents": "Ridge expansion"},
    {"code": "DTW 0060", "name": "Torque wrench", "contents": "Pictured with 15 / 35 / 50 marks; no torque "
                                                               "specification is assigned to any component"},
]
NAVI_KITS = [
    {"code": "UF 05", "name": "DIOnavi. Master Kit", "case": "Regular case", "offset_mm": [9, 10.5, 12]},
    {"code": "UF 11", "name": "DIOnavi. Wide Kit", "case": "Small mouth opening / posterior region",
     "offset_mm": [8, 9.5]},
    {"code": "UF 14", "name": "DIOnavi. Narrow Kit", "case": "Narrow bone / narrow interdental space",
     "offset_mm": [12]},
    {"code": "SMK 02", "name": "DIOnavi. Master Kit + Sinus Crestal Approach Kit", "case": "Sinus (hydraulic lift)"},
    {"code": "SGF 02", "name": "DIOnavi. Master Kit + Special Kit",
     "case": "Free-end, immediate placement after extraction; includes 15 mm final drill"},
]
NAVI_SLEEVE = {3.0: "Narrow", 3.3: "Narrow", 3.8: "Standard", 4.0: "Standard", 4.5: "Standard",
               5.0: "Standard", 5.5: "Wide", 6.0: "Wide", 6.5: "Wide", 7.0: "Not supported"}
NAVI_FACTS = ("DIO NAVI (pp.30–35): CBCT + intra-oral scan planned guide with a metal sleeve (no guide chips); "
              "4 mm sleeve, 8 mm drill tube; tolerance 0.01 mm / 0.143° (tube–sleeve) and 0.1 mm / 0.716° "
              "(tube–drill), overall 0.859°; double-contact drilling (profile drill expands and confirms "
              "cortex before the final drill); metal irrigation needle; green wide sleeve and Ø2.0 5 mm wide "
              "guide drill for restricted mouth opening (24.3 mm vs 29 mm working height). Sleeve map: "
              "Narrow sleeve Ø3.0/3.3 (Standard also listed), Standard Ø3.0–5.0, Wide Ø5.5–6.5, Ø7.0 not "
              "supported (chart labels wide fixtures 6.0/6.5/7.0).")


def _system_components(system: str) -> List[Dict[str, Any]]:
    base = _cd.NARROW if system == SYS_NARROW else _cd.REGULAR_WIDE
    comps = [dict(c) for c in base] + [dict(c) for c in _cd.MUA] + [dict(c) for c in _cd.ATTACHMENT]
    if system != SYS_NARROW:
        comps.append(dict(DESR_COMPONENT))
    return comps


def _record(system: str) -> Dict[str, Any]:
    grid = FIXTURES[system]
    diameters = sorted(grid)
    lengths = sorted({float(L) for c in grid.values() for L in c["hsa"]})
    features = list(COMMON_FEATURES) + (UF3_FEATURES if system == SYS_UF3 else UF2_FEATURES)
    for d, c in sorted(grid.items()):
        if c.get("note"):
            features.append(f"Ø{_fmt(d)}: {c['note']}")
    return {
        "key": f"{BRAND}|{system}",
        "brand": BRAND,
        "name": system,
        "connection": dict(CONNECTION),
        "platform_switching": True,
        "prosthetic_interface": (f"{'Narrow' if system == SYS_NARROW else 'Regular-Wide'} platform, "
                                 f"hex {HEX_MM[system]} mm"),
        "features": features,
        "implant": {
            "diameters_mm": diameters,
            "lengths_mm": lengths,
            "apex_diameters_mm": {_fmt(d): c["apex"] for d, c in sorted(grid.items())},
            "uv_active_lengths_mm": {_fmt(d): c["uv"] for d, c in sorted(grid.items())},
            "hex_mm": HEX_MM[system],
            "cover_screw": COVER_SCREW[system],
            "surfaces": SURFACES,
            "healing_modes": ["submerged"],
            "order_code_pattern": ("UFIII DDLLSF / DDLLUV3" if system == SYS_UF3 else
                                   "UF(II)[N] DDLLSF (fixture) · …S (with cover screw) · …UV3 (UV Active); "
                                   "Wide Ø5.9/6.4/6.9 coded 60/65/70"),
        },
        "components": _system_components(system),
        "surgical_kits": SURGICAL_KITS,
        "guided_kits": NAVI_KITS,
        "selection_guide": [{"criterion": c, "uf_iii": a, "uf_ii": b} for c, a, b in SELECTION_GUIDE],
        "data_flags": DATA_FLAGS,
        "source": SOURCE,
        "compatibility_notes": (
            "Narrow components (UNS…) fit UF II Ø3.0/3.3 only. Regular-Wide components (SS…, UF…) fit every "
            "hex 2.5 DIO fixture: UF II Regular, Wide, Short and UF III. MUA-level parts (M…) seat on any DIO "
            "Ø4.8 multi-unit abutment. Torque for abutment and prosthetic screws: " + NOT_RECORDED +
            " (not printed in the DIO catalogue). " + NAVI_FACTS
        ),
    }


CATALOG_RECORDS: List[Dict[str, Any]] = [_record(s) for s in SYSTEMS_ORDER]

# ── Indications ────────────────────────────────────────────────────────────
_ALL_TEETH = [f"{q}{n}" for q in (1, 2, 3, 4) for n in range(1, 9)]
_MAND_ANTERIOR = {"31", "32", "33", "41", "42", "43"}

_PROC_STD = ["Single Conventional Implant", "Multiple Conventional Implants"]
_PROC_FULL = _PROC_STD + ["Immediate Implant", "Partial Extraction Therapy", "Sinus Lift",
                          "Implant Placement with Guided Bone Regeneration", "All on 4", "All on 6",
                          "All on X", "Implant Overdenture"]

SERVER_INDICATIONS: Dict[str, Dict[str, Any]] = {
    f"{BRAND}|{SYS_NARROW}": {
        "indication": ("DIO UF II Narrow Ø3.0 / Ø3.3 × 8.5–15 mm, hex 1.7 narrow platform. Narrow ridges and "
                       "reduced interdental space; Ø3.0 is for the anterior region only. 11° Morse taper + hex, "
                       "platform switching, HSA or UV Active surface. UF II is recommended in D1–D2 and both "
                       "systems are acceptable in D3–D4 (DIO selection guide)."),
        "indicated_procedures": _PROC_STD + ["Immediate Implant", "Implant Overdenture"],
        "indicated_bone_types": ["D1", "D2", "D3", "D4"],
    },
    f"{BRAND}|{SYS_REGULAR}": {
        "indication": ("DIO UF II Regular Ø3.8–5.5 × 5.5–18 mm (5.5 mm = Short Regular, Ø4.0–5.5), hex 2.5. "
                       "Taper-combined body for all bone qualities; DIO recommends UF II for D1–D2, mandibular "
                       "anterior and posterior and maxillary anterior sites. 11° Morse taper + hex, platform "
                       "switching, HSA or UV Active surface."),
        "indicated_procedures": _PROC_FULL,
        "indicated_bone_types": ["D1", "D2", "D3", "D4"],
    },
    f"{BRAND}|{SYS_WIDE}": {
        "indication": ("DIO UF II Wide Ø5.9 / Ø6.4 / Ø6.9 × 5.5–15 mm (5.5 mm = Short Wide, Ø5.9/6.4 only), "
                       "hex 2.5 — Regular-Wide prosthetics. Molar sites and wide ridges; Wide Kit UF M 09 with "
                       "profile and tap drills."),
        "indicated_procedures": _PROC_STD + ["Immediate Implant", "Sinus Lift",
                                             "Implant Placement with Guided Bone Regeneration"],
        "indicated_bone_types": ["D1", "D2", "D3", "D4"],
    },
    f"{BRAND}|{SYS_UF3}": {
        "indication": ("DIO UF III Ø3.8–5.0 × 7–13 mm, hex 2.5. Fully tapered soft-bone implant: DIO recommends it "
                       "for D2–D4, maxillary anterior and posterior, sinus cases and immediate placement after "
                       "extraction; not recommended for the mandibular anterior region (DIO selection guide)."),
        "restricted_teeth": [t for t in _ALL_TEETH if t not in _MAND_ANTERIOR],
        "indicated_procedures": _PROC_FULL,
        "indicated_bone_types": ["D1", "D2", "D3", "D4"],
    },
}

_FEAT = ("11° dual Morse taper + internal hex, platform switching. HSA (Hybrid SLA) surface; UV Active option "
         "(VUV photofunctionalised, 20 s in UV Activator 2). Guided option: DIO NAVI.")
SYSTEM_DETAILS: Dict[str, Dict[str, str]] = {
    "dio uf ii narrow": {
        "indications": "Narrow ridges and narrow interdental spaces. Ø3.0 anterior region only; Ø3.3 narrow sites. "
                       "UF II recommended for D1–D2 and mandibular sites; acceptable in D3–D4.",
        "features": f"Taper-combined UF II body. Narrow platform (hex 1.7). Ø3.0 / 3.3 × 8.5–15 mm. {_FEAT}",
    },
    "dio uf ii regular": {
        "indications": "All bone qualities; recommended for D1–D2, maxillary anterior and mandibular sites. "
                       "Short Regular (5.5 mm) for reduced bone height.",
        "features": f"Taper-combined UF II body. Regular platform (hex 2.5). Ø3.8–5.5 × 5.5–18 mm. {_FEAT}",
    },
    "dio uf ii wide": {
        "indications": "Molar sites and wide ridges. Short Wide (5.5 mm) at Ø5.9 / 6.4.",
        "features": f"UF II Wide Ø5.9 / 6.4 / 6.9 × 5.5–15 mm on the hex 2.5 Regular-Wide platform. Wide Kit "
                    f"with profile and tap drills. {_FEAT}",
    },
    "dio uf iii": {
        "indications": "Soft bone (D2–D4), maxillary sites, sinus cases and immediate placement. Not recommended "
                       "for the mandibular anterior region.",
        "features": f"Fully tapered UF III body; +0.05 mm diameter, +0.1 mm thread pitch, long sharp cutting edge "
                    f"for self-tapping in under-prepared sites. Ø3.8–5.0 × 7–13 mm, hex 2.5. {_FEAT}",
    },
}

# ── Drilling (catalogue p.28 tray paths; p.30 profile drill) ───────────────
FINAL_DRILL = {3.0: 2.7, 3.3: 2.7, 3.8: 3.0, 4.0: 3.2, 4.5: 3.8, 5.0: 4.3,
               5.9: 5.0, 6.4: 5.5, 6.9: 6.0}
_UF07_SEQUENCE = [2.7, 3.0, 3.2, 3.8, 4.3]
_WIDE_SEQUENCE = [5.0, 5.5, 6.0]
INSERTION_TORQUE_TEXT = "Not specified by DIO catalogue — refer to the DIO surgical manual"

DRILLING_PROTOCOL_ENTRIES: Dict[str, Dict[str, Any]] = {
    f"{BRAND}|{s}": {
        "system_name": f"DIO {s}",
        "protocol_family": "dio",
        "connection": "Internal Hex + 11° Morse taper",
        "material": NOT_RECORDED,
        "surface": "HSA / UV Active",
        "kit": ("UF System Narrow Kit (UF 08) or UF Surgical Kit (UF 07)" if s == SYS_NARROW else
                "UF Surgical Kit (UF 07) + UF System Wide Kit (UF M 09)" if s == SYS_WIDE else
                "UF Surgical Kit (UF 07)"),
        "lengths": sorted({float(L) for c in FIXTURES[s].values() for L in c["hsa"]}),
    }
    for s in SYSTEMS_ORDER
}


def _step(n: int, kind: str, d: Any, depth: Any, note: str) -> Dict[str, Any]:
    return {"step": n, "drill_type": kind, "code": "—", "diameter": d, "depth": depth,
            "cortical_only": False, "rpm": "Not in DIO catalogue", "irrigation": True, "note": note}


def generate_dio_protocol(system: str, diameter: float, length: float, bone: str) -> List[Dict[str, Any]]:
    """Drill sequence read from the colour-coded path printed on the DIO kit trays.

    The trays show one path per fixture diameter; DIO prints no bone-density
    modification, drill speed or insertion torque. The same sequence is
    returned for every bone type and the notes say so.
    """
    d = float(diameter)
    L = float(length)
    grid = FIXTURES.get(system, {})
    if d not in grid or L not in [float(x) for x in grid[d]["hsa"]]:
        return []
    steps: List[Dict[str, Any]] = []
    tip = "Tray drill diagram shows a 0.5 mm tip beyond the depth marks — allow for it at the apex."
    long_note = ""
    if L > 13:
        long_note = (f" Tray final drills stop at 13 mm; the drill for a {L:g} mm fixture is "
                     f"{NOT_RECORDED.lower()} (DIOnavi Special Kit SGF 02 lists a 15 mm guided final drill).")
    elif L < 7:
        long_note = (f" Shortest depth mark on the trays is 7 mm; how DIO prepares a {L:g} mm Short site "
                     f"is {NOT_RECORDED.lower()}.")
    steps.append(_step(1, "Starter Drill", "—", "Cortex",
                       "Starter drill (UF 07 / UF 08). Diameter not printed in the DIO catalogue."))
    steps.append(_step(2, "Initial Drill", 2.0, L,
                       f"Ø2.0 drill (8.5–13 mm on tray), then check direction with the parallel pin. {tip}"))
    if system == SYS_WIDE:
        path = list(_UF07_SEQUENCE) + [x for x in _WIDE_SEQUENCE if x <= FINAL_DRILL[d]]
        for x in path:
            src = ("UF 07 path (continuation into the Wide Kit is not printed — confirm with the DIO "
                   "surgical manual)" if x in _UF07_SEQUENCE else "UF M 09 Wide Kit path (trays 7–11.5 mm)")
            final = x == FINAL_DRILL[d]
            steps.append(_step(len(steps) + 1, "Final Drill" if final else "Sequential Drill", x, L,
                               f"Ø{x:g} — {src}.{long_note if final else ''}"))
        steps.append(_step(len(steps) + 1, "Profile Drill", d, "Crestal",
                           f"Profile drill for Ø{d:g} (UF M 09). Expands the crest and confirms the cortex (p.30)."))
        steps.append(_step(len(steps) + 1, "Tap Drill", d, L,
                           f"Tap drill for Ø{d:g} (UF M 09). Bone-density indication for tapping: {NOT_RECORDED}."))
    else:
        final_d = FINAL_DRILL.get(d)
        if final_d is None:  # Ø5.5 regular: no final drill printed on any tray
            for x in _UF07_SEQUENCE:
                steps.append(_step(len(steps) + 1, "Sequential Drill", x, L, f"Ø{x:g} — UF 07 path."))
            steps.append(_step(len(steps) + 1, "Final Drill", "—", L,
                               f"Final drill for Ø{d:g}: {NOT_RECORDED} — no DIO tray carries a Ø5.5 final or "
                               "profile drill. Refer to the DIO surgical manual."))
        else:
            for x in [s for s in _UF07_SEQUENCE if s <= final_d]:
                final = x == final_d
                steps.append(_step(len(steps) + 1, "Final Drill" if final else "Sequential Drill", x, L,
                                   f"Ø{x:g} — {'UF 08 / UF 07' if system == SYS_NARROW else 'UF 07'} tray path."
                                   + (long_note if final else "")))
            steps.append(_step(len(steps) + 1, "Profile Drill", d, "Crestal",
                               f"Profile drill Ø{d:g}. Expands the crest and confirms the cortex (p.30). Whether to "
                               f"use it in soft bone: {NOT_RECORDED}."))
    if system == SYS_UF3:
        steps[-1]["note"] += (" UF III shares the UF tray; in soft bone DIO shortens this to 1–4 steps by "
                              "diameter (under-drilling) — the exact steps are not printed.")
    steps.append({"step": len(steps) + 1, "drill_type": "Implant Placement", "code": "—", "diameter": d,
                  "depth": L, "cortical_only": False, "rpm": "Not in DIO catalogue", "irrigation": False,
                  "note": (f"DIO {system} Ø{d:g} × {L:g} mm ({order_code(system, d, L) or NOT_RECORDED}). "
                           f"Insertion torque: {INSERTION_TORQUE_TEXT}.")})
    return steps


def protocol_type_label(system: str, bone: str) -> str:
    return f"DIO kit tray sequence — DIO {system} ({bone}; bone-density modification not printed by DIO)"


def protocol_notes(system: str) -> List[str]:
    notes = ["Sequence read from the colour-coded drill path on the DIO kit trays (catalogue p.28). DIO prints "
             "no bone-density modification, drill speed or insertion torque — confirm against the DIO "
             "surgical manual before surgery."]
    if system == SYS_UF3:
        notes.append("UF III in soft bone: DIO states the protocol shortens to 1–4 steps depending on diameter.")
    if system == SYS_WIDE:
        notes.append("Wide fixtures: the steps before the Ø5.0 Wide Kit drill follow the UF 07 path; "
                     "the hand-over between kits is not printed.")
    return notes
