"""
Implant-system specific Indications & Features — server-side mirror of the
frontend constants/implantIndications.ts, used to enrich the AI "Explain
Recommendation" prompt so the LLM grounds its rationale in the institution's
own clinical guidance instead of generic literature.

Sourced verbatim from the institutional "Implant Specific Indications" Word
doc (Feb 2026). Keys are normalised against `${brand} ${system}` lower-case
so dropdown labels and stored implant rows resolve to the same entry.
"""

from __future__ import annotations
import re
from typing import Optional, Dict


def key_of(brand: Optional[str], system: Optional[str]) -> str:
    raw = f"{brand or ''} {system or ''}".lower()
    raw = re.sub(r"[\u2013\u2014]", "-", raw)
    raw = re.sub(r"[^a-z0-9& ]+", " ", raw)
    raw = re.sub(r"\s+", " ", raw).strip()
    return raw


IMPLANT_SYSTEM_DETAILS: Dict[str, Dict[str, str]] = {
    "neodent drive gm acqua": {"indications": "D3 and D4 bone types. Immediate implant placement.", "features": "Grand Morse Connection. SLA surface treatment. Tapered body, square threads. Reverse cutting chambers. Double thread. Hydrophilic surface. Aggressive design for soft bone."},
    "neodent drive gm neoporous": {"indications": "D3 and D4 bone types. Immediate implant placement.", "features": "Grand Morse Connection. Acid-etched surface. Tapered body, square threads, reverse cutting chambers, double thread. Acqua hydrophilic surface. Aggressive design for soft bone."},
    "neodent helix gm acqua": {"indications": "D1, D2, D3, and D4 bone types. Immediate implant placement.", "features": "Grand Morse Connection. SLA surface treatment. Full dual tapered implant. Hybrid contour with a cylindrical coronal part and conical on apical area. Active apex including a soft, rounded, small tip and helicoidal flutes. Dynamic progressive thread design. Double-threaded implant."},
    "neodent helix gm neoporous": {"indications": "D1, D2, D3, and D4 bone types. Immediate implant placement.", "features": "Grand Morse Connection. Acid-etched surface. Full dual tapered implant. Hybrid contour with a cylindrical coronal part and conical on the apical area. Active apex including a soft, rounded, small tip and helicoidal flutes. Dynamic progressive thread design. Double-threaded implant."},
    "neodent titamax gm acqua": {"indications": "D1 and D2 bone types. Implant Placement with Guided Bone Regeneration.", "features": "SLA surface treatment. Grand Morse Connection. Cylindrical implant (parallel walls). V-shape threads, double-threaded implant, self-tapping apex."},
    "neodent titamax gm neoporous": {"indications": "D1 and D2 bone types. Implant Placement with Guided Bone Regeneration areas.", "features": "Acid-etched surface. Grand Morse Connection. Cylindrical implant (parallel walls). V-shape threads, double-threaded implant, self-tapping apex."},
    "nobel biocare nobelactive np": {"indications": "Conventional and immediate implant placement in 11, 12, 21, 22, 31, 32, 41, 42. Narrow edentulous ridges. Reduced mesiodistal spaces. Sites requiring minimal osteotomy expansion. Soft bone requiring enhanced primary stability.", "features": "Tapered Bone-Compacting Macrodesign produces lateral bone compression during insertion. Progressive Thread Design enhances apical anchorage. Apical Cutting Chambers facilitate self-drilling. Narrow Platform Prosthetic Interface. Internal Conical Connection for joint stability and crestal bone preservation. TiUnite Surface."},
    "nobel biocare nobel active rp": {"indications": "D3, D4 bone types. Immediate implant placement for 11, 12, 13, 14, 21, 22, 23, 24.", "features": "Universal diameter platform. Enhanced load distribution. Broad prosthetic compatibility for crowns, bridges, ASC restorations, multi-unit prosthetics, and digital workflows."},
    "nobel biocare nobelactive wp": {"indications": "Conventional and immediate implant placement in 16, 17, 26, 27, 36, 37, 46, 47. Wide ridges. Bruxism / high occlusal force cases.", "features": "Wide-Diameter Platform. High Insertion Stability in posterior sites. Improved Emergence for molar restorations. Greater resistance to bending forces."},
    "nobel biocare nobel parallel np": {"indications": "D1, D2, D3, D4 bone types. 12, 22, 31, 32, 41, 42 regions. Narrow ridge. Delayed loading.", "features": "Parallel-Walled body. Tapered apex. Full-Length threading. Narrow prosthetic platform. Straightforward drilling protocol."},
    "nobel biocare nobelparallel rp": {"indications": "D1, D2, D3, D4 bone types. Single Unit. Multi-unit Bridge Restorations. Full arch rehabilitations — All on 4, All on 6, All on X.", "features": "Universal standard diameter. Conical connection with hexagonal interlock. Compatible with ASC abutments, CAD/CAM, multi-unit systems and guided surgery. Predictable insertion without excessive bone compression."},
    "nobel biocare nobelparallel wp": {"indications": "Indicated for 36, 37, 46, 47, wide ridges, three-unit bridge.", "features": "Wide platform posterior design. Increased functional surface area. Improved prosthetic emergence profile. Strong connection mechanics."},
    "biohorizons tapered pro": {"indications": "Single-tooth replacement, fixed bridges, full-arch rehabilitation, immediate implant placement, immediate loading, delayed placement.", "features": "Anatomically tapered body. Deep buttress threads. Self-tapping cutting flutes. Laser-Lok collar. Platform-switched reduced collar. Conical internal hex connection."},
    "biohorizons tapered pro conical rbt": {"indications": "D1-D4 bone types. Single tooth replacement. Multi-unit bridge. Immediate placement. All on 4, All on 6, All on X.", "features": "7.5° deep conical connection. 6-cam indexing. Tapered body. Aggressive deep buttress threads. Self-tapping apical flutes. Laser-Lok collar. Platform switching. Single prosthetic platform."},
    "biohorizons tapered short conical rbt": {"indications": "Compromised bone height of 9-10 mm. Single conventional implant placement. Multi-unit bridge.", "features": "Short implant design (6.0 mm / 7.5 mm). Tapered body. Aggressive thread profile. Deep internal conical connection. Platform-switching. Laser-Lok collar with RBT body surface. Reduced/conventional drilling protocols."},
    "biohorizons tapered im": {"indications": "Immediate molar implant placement in 16, 17, 26, 27, 36, 37, 46, 47. Wide posterior ridges. High occlusal load posterior zones.", "features": "Large-diameter design for fresh molar sockets. Aggressive buttress threads. Narrow collar. Platform-switching. Laser-Lok surface."},
    "biohorizons tapered short": {"indications": "Indicated for 8-10 mm bone height in 16, 17, 26, 27, 36, 37, 46, 47.", "features": "Short length design (6.0/7.5 mm). Tapered body + aggressive thread profile. Platform-switched Laser-Lok collar. Compatible with fully guided surgery."},
    "biohorizons narrow diameter": {"indications": "Indicated for 12, 22, 31, 32, 33, 41, 42, 43 with narrow spaces.", "features": "Reduced diameter for limited mesiodistal/ridge width. Tapered body with buttress threads. Laser-Lok surface."},
    "conelog progressive line": {"indications": "Single-tooth, fixed bridges, full-arch rehabilitation, immediate placement, immediate loading, delayed placement, limited bone height.", "features": "Deep internal conical connection. Integrated platform switching. Bone-level design. Tapered body. Buttress + coronal anchoring threads. Promote/Promote Plus surface. 3.3 mm narrow option, 7 mm short option."},
    "bredent mini 2 sky": {"indications": "Narrow ridge — 3 to 4 mm bone width in 31, 32, 41, 42 regions.", "features": "Reduced diameter. 5° rotation-locked conical connection. Three-stage functional design. Hydrophilic ocs surface."},
    "bredent copa sky": {"indications": "Indicated in 35-37, 45-47 with 6-8 mm of bone height (compromised height).", "features": "Short, wide-body implant. Tissue-level restorative concept. Two prosthetic shoulder options (F05/F15)."},
    "bredent narrow sky": {"indications": "Narrow ridges with 4-5 mm bone width in 12, 22, 31, 32, 41, 42 regions.", "features": "Reduced diameter. SKY prosthetic platform compatibility. Atraumatic placement and primary stability."},
    "bredent blue sky": {"indications": "Conventional and immediate placement. Single crowns, bridges, full-arch. Soft to medium density bone.", "features": "Root-form with tapered macrodesign. Aggressive thread geometry. Osseo Connect Surface (ocs hydrophilic). Internal conical connection."},
    "bredent sky classic": {"indications": "D1, D2 bone types. Conventional single placement. Multi-unit bridges.", "features": "Cylindrical parallel-wall design. Conventional implant geometry. Shared prosthetic ecosystem with BlueSky platform."},
    "b&b dental ev line": {"indications": "D3 and D4 bone. Immediate implants with immediate loading. Sites requiring bone condensation and high primary stability.", "features": "Self-tapping double-thread design. High insertion torque with osteocondensation. Penetrating apical tip. Reverse taper collar with annular microsplines. Morse taper + internal hex connection."},
    "b&b dental 3p": {"indications": "D1 and D2 bone types.", "features": "Triple-thread spiral with 60° bevelled profile. Rounded bone-friendly apex. Increased BIC surface. Collar micro-threading. Morse taper + internal hex connection."},
    "b&b dental 3p long": {"indications": "Indicated for Pterygoid Implant.", "features": ""},
    "b&b dental wide line": {"indications": "Indicated for immediate extraction in 16, 17, 26, 27, 36, 37, 46, 47. Indicated when adequate bone width is available with limited bone height.", "features": "Wide diameter body (5.5-6.0 mm). Parallel-taper macrodesign. Triple-thread spiral. Bone-friendly rounded apex. Reverse taper collar."},
    "b&b dental dura-vit slim": {"indications": "Indicated for narrow ridge — 4-5 mm bone width. 31, 32, 33, 41, 42, 43 regions.", "features": "Reduced diameter (Ø3.0/Ø3.4). Conical-hex connection. High prosthetic stability. Self-tapping double/triple-thread options."},
    "straumann blx roxolid slactive - rb platform": {"indications": "D1, D2, D3, D4 bone types. Immediate, early and conventional placement and loading. Single tooth, multi-unit bridges, full-arch / all-on-X rehabilitations and partial extraction therapy.", "features": "Roxolid® (TiZr) alloy — higher tensile strength than cpTi. SLActive® hydrophilic surface for accelerated osseointegration (3-4 wk). Tapered bone-level body with apically self-cutting threads (dynamic bone management). Straumann TorcFit™ 15° conical-cylindrical connection. RB prosthetic platform (Ø3.5/4.0/4.5)."},
    "straumann blx roxolid slactive - wb platform": {"indications": "D1-D4 bone types. Immediate, early and conventional placement and loading. Wide ridges, posterior molars, fresh extraction sockets and full-arch all-on-X.", "features": "Wide-Base (WB) Roxolid® bone-level tapered implant. SLActive® hydrophilic surface. Straumann TorcFit™ connection. WB prosthetic platform (Ø5.0/5.5/6.0). Greater functional surface for posterior loads."},
    "straumann blx roxolid sla - rb platform": {"indications": "D1-D4 bone types. Conventional delayed-loading single and multi-unit restorations.", "features": "Roxolid® bone-level tapered implant. SLA® (sandblasted, large-grit, acid-etched) surface. Straumann TorcFit™ 15° conical-cylindrical connection. RB prosthetic platform (Ø3.5/4.0/4.5)."},
    "straumann blx roxolid sla - wb platform": {"indications": "D1-D4 bone types. Conventional delayed-loading single and multi-unit restorations in wide ridges and posterior sites.", "features": "Wide-Base (WB) Roxolid® bone-level tapered implant. SLA® surface. Straumann TorcFit™ connection. WB prosthetic platform (Ø5.0/5.5/6.0)."},
    "adin unp closefit": {"indications": "Very narrow ridges, lateral incisors, mandibular incisors. D1-D4 with immediate function.", "features": "Ultra-Narrow Platform Ø2.75. Conical Hex / Morse-taper connection. OsseoFix™ surface. Ti-6Al-4V ELI alloy. Single Pilot Drill Ø2.5 protocol."},
    "adin np closefit": {"indications": "Narrow ridges and tight spaces. D1-D4 with immediate function.", "features": "Narrow Platform Ø3.0. Conical Hex / Morse-taper connection. OsseoFix™ surface. Ti-6Al-4V ELI alloy. Tri-Step™ pilot drill."},
    "adin rp closefit": {"indications": "Standard ridges. D1-D4 with immediate function.", "features": "Regular Platform Ø3.5. Conical Hex / Morse-taper connection. OsseoFix™ surface. Ti-6Al-4V ELI alloy."},
    "adin wp closefit": {"indications": "Wide ridges, posterior molars. D1-D4 with immediate function and All-on-X.", "features": "Wide Platform Ø4.3/5.0. Conical Hex / Morse-taper connection. OsseoFix™ surface. Ti-6Al-4V ELI alloy."},
    "adin touareg-os": {"indications": "D1-D4 with immediate function. Single, multi-unit and full-arch All-on-X.", "features": "Tapered self-tapping 2-piece. Bone-condensing macrodesign. Standard Internal Hex connection. OsseoFix™ (Calcium-Phosphate RBM) surface. Ø3.5/3.75/4.2/5.0/6.0."},
    "adin touareg-s": {"indications": "D1-D4 with immediate function. Single, multi-unit and full-arch All-on-X.", "features": "Tapered self-tapping 2-piece. Bone-condensing macrodesign. Standard Internal Hex connection. AB/AE (Alumina-Oxide Blasted + Acid-Etched) surface. Ø3.5/3.75/4.2/5.0/6.0."},
    "adin swell": {"indications": "D1-D4 bone types. Conventional and immediate placement.", "features": "Straight parallel-walled slightly tapered 2-piece with V-shaped thread. Standard Internal Hex connection. AB/AE surface. Ø3.3/3.75/4.2/5.0/6.0."},
    "adin one": {"indications": "Narrow ridges, flapless minimally-invasive surgery, lateral/mandibular incisors. Immediate function.", "features": "One-piece tapered spiral implant with integrated abutment. AB/AE surface. Ti-6Al-4V ELI alloy. Ø3.0/3.3/3.6/4.2/5.0."},
    # ── iter-368 (Feb 2026) — Global D (France) ─────────────────────────────
    # Keys match `key_of()` normalization: hyphens and dots collapse to spaces.
    "global d in kone universal": {
        "indications": "Universal indications — single tooth, multiple unit, and full-arch rehabilitation. Immediate and delayed placement. Healed ridges. Compatible with guided and freehand surgery. Diameters Ø3.5-5.0 mm and lengths 6-15 mm cover most clinical scenarios.",
        "features": "8° Morse taper Internal Conical Connection with universal prosthetic platform. Bone-level implant. Cylindro-Conical body with double self-tapping threads. SA² (Sand-blasted, Acid-etched) surface. Titanium construction. Compatible with the Ultimate Surgical Kit (shared drilling protocol with the 3.0 Implant).",
    },
    "global d 3 0 implant": {
        "indications": "Narrow ridges and reduced mesio-distal spaces. Specifically indicated for maxillary lateral incisors (12, 22) and mandibular incisors (31, 32, 41, 42). Use only where a standard-diameter implant cannot be placed without compromising bone width or inter-radicular space.",
        "features": "Ø3.0 dedicated small-diameter implant. 5° Morse taper Internal Conical Connection on a dedicated 3.0 prosthetic platform. Cylindrical bone-level body with self-tapping thread. SA² surface. Titanium. Dedicated 3.0 Surgical Kit (also compatible with the Ultimate Surgical Kit).",
    },
    "global d twinkone 4": {
        "indications": "Ultra-short (4 mm length) implant for severely resorbed posterior maxilla and posterior mandible (16, 17, 26, 27, 36, 37, 46, 47). Enables restoration where residual bone height is insufficient for standard implants — allows the clinician to avoid sinus lift procedures in the maxilla and to remain clear of the inferior alveolar nerve in the mandible.",
        "features": "Ultra-Short cylindrical body (L=4 mm). External Conical Connection on a dedicated prosthetic platform. Self-tapping thread. SA² surface. Titanium. Diameters Ø4.0 and Ø4.5. Dedicated twinkone 4 Surgical Kit.",
    },
}


# ── Dec 2026 — DIO UF II / UF III (DIO catalogue Ver 4) ────────────────────
from dio_catalog import SYSTEM_DETAILS as _DIO_SYSTEM_DETAILS  # noqa: E402

IMPLANT_SYSTEM_DETAILS.update(_DIO_SYSTEM_DETAILS)


def get_details(brand: Optional[str], system: Optional[str]) -> Optional[Dict[str, str]]:
    """Fuzzy prefix-match against the dropdown label so storage variants resolve."""
    if not brand and not system:
        return None
    k = key_of(brand, system)
    if k in IMPLANT_SYSTEM_DETAILS:
        return IMPLANT_SYSTEM_DETAILS[k]
    for key, val in IMPLANT_SYSTEM_DETAILS.items():
        if k.startswith(key) or key.startswith(k):
            return val
    return None
