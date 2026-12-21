"""Seed library for Implanr Tutor (spec v2.1 §5–§7): rulebooks, evidence library,
superseded register, known keys, learning objectives, phase guides, literature
watchlist and the three prompts. Loaded once from data/tutor_seed_v2_1.json,
which was exported from the verified reference prototype (17 Nov 2026).

Institutions edit copies of this data in Mongo (tutor_rulebooks, tutor_evidence,
tutor_watch_topics); the seed is never changed at run time.
"""
from __future__ import annotations

import copy
import json
import re
from functools import lru_cache
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional

SEED_PATH = Path(__file__).parent / "data" / "tutor_seed_v2_1.json"
RULEBOOK_SEED_VERSION = "2.1"
EVIDENCE_SEED_VERSION = "2026-11-17"

# Known keys (§7.3). Each additional-data item with one of these keys is read by a
# rule; the first four are the spec's, the rest close data gaps in the current app
# (the app records these as categories or not at all).
KNOWN_KEYS: Dict[str, Dict[str, Any]] = {
    "hba1c_percent": {"label": "HbA1c (%)", "rule": "P1-R10", "unit": "%", "phase": 1},
    "anterior_loop_excluded": {"label": "Anterior loop excluded on CBCT (yes/no)", "rule": "P1-R02", "phase": 1},
    "manufacturer_torque_ncm": {"label": "Manufacturer prosthetic screw torque (Ncm)", "rule": "P4-R01", "unit": "Ncm", "phase": 4},
    "periodontal_status": {"label": "Periodontal status", "rule": "P1-R13", "phase": 1},
    "landmark": {"label": "Critical landmark (ian_canal, mental_foramen, sinus_floor, nasal_floor, none)", "rule": "P1-R01, P1-R03", "phase": 1},
    "height_to_landmark_mm": {"label": "Bone height to the landmark (mm)", "rule": "P1-R01, P1-R03", "unit": "mm", "phase": 1},
    "km_width_mm": {"label": "Keratinized mucosa width (mm)", "rule": "P1-R12, P3-R03", "unit": "mm", "phase": 1},
    "mucosal_thickness_mm": {"label": "Mucosal thickness (mm)", "rule": "P1-R12, P3-R04", "unit": "mm", "phase": 1},
    "facial_wall_intact": {"label": "Facial (buccal) socket wall intact (yes/no)", "rule": "P1-R11", "phase": 1},
    "medications": {"label": "Current medications (comma-separated)", "rule": "P1-R10", "phase": 1},
    "inter_implant_distance_mm": {"label": "Distance between adjacent implant shoulders (mm)", "rule": "P1-R06", "unit": "mm", "phase": 1},
    "buccal_wall_mm": {"label": "Buccal wall after osteotomy (mm)", "rule": "P2-R02", "unit": "mm", "phase": 2},
    "dehiscence": {"label": "Buccal dehiscence at placement (yes/no)", "rule": "P2-R02", "phase": 2},
    "inflammation_at_reentry": {"label": "Soft-tissue inflammation at re-entry (yes/no)", "rule": "P3-R05", "phase": 3},
    "suppuration": {"label": "Suppuration at recall (yes/no)", "rule": "P5-R01", "phase": 5},
    "bone_change_mm": {"label": "Bone change from baseline radiograph (mm, loss positive)", "rule": "P5-R01", "unit": "mm", "phase": 5},
    "bone_level_mm": {"label": "Bone level from implant shoulder (mm), when no baseline", "rule": "P5-R01", "unit": "mm", "phase": 5},
}


@lru_cache(maxsize=1)
def seed() -> Dict[str, Any]:
    return json.loads(SEED_PATH.read_text(encoding="utf-8"))


def seed_rulebook() -> Dict[str, Any]:
    rb = copy.deepcopy(seed()["rulebook"])
    rb["version"] = RULEBOOK_SEED_VERSION
    for r in rb["rules"]:
        r.setdefault("enabled", True)
    return rb


def phases() -> List[Dict[str, Any]]:
    return seed()["phases"]


def phase_guide(n: int) -> str:
    return seed()["phase_guide"][str(n)]


def objectives(n: int) -> List[str]:
    return seed()["objectives"][str(n)]


def labels() -> Dict[str, Dict[str, str]]:
    return seed()["labels"]


def prompts() -> Dict[str, str]:
    return seed()["prompts"]


def seed_evidence() -> List[Dict[str, Any]]:
    return copy.deepcopy(seed()["evidence"])


def superseded_register() -> List[Dict[str, Any]]:
    return copy.deepcopy(seed()["superseded"])


def watchlist_seed() -> List[Dict[str, Any]]:
    return copy.deepcopy(seed()["watchlist"])


def pt_filter() -> str:
    return seed()["pt_filter"]


def kb_types() -> Dict[str, str]:
    return seed()["kb_types"]


def rule_text(rule: Dict[str, Any]) -> str:
    return re.sub(r"\{(\w+)\}", lambda m: str(rule.get("params", {}).get(m.group(1), m.group(0))), rule.get("text", ""))


def evidence_by_id(entries: Iterable[Dict[str, Any]], eid: str) -> Optional[Dict[str, Any]]:
    return next((e for e in entries if e.get("id") == eid), None)


def search_evidence(entries: List[Dict[str, Any]], query: str, phase: Optional[int] = None,
                    superseded_ids: Iterable[str] = (), limit: int = 5) -> List[Dict[str, Any]]:
    """≤ `limit` current or foundational entries ranked by word overlap; never a superseded one (AC-05)."""
    sup = set(superseded_ids)
    words = [w for w in re.split(r"[^a-z0-9]+", (query or "").lower()) if len(w) > 2]
    scored = []
    for e in entries:
        if e.get("status") == "superseded" or e.get("id") in sup:
            continue
        hay = " ".join([e.get("key", ""), e.get("cite", ""), e.get("body", ""), e.get("kind", ""),
                        " ".join(e.get("topics") or [])]).lower()
        score = sum(1 for w in words if w in hay)
        if phase and phase in (e.get("phases") or []):
            score += 0.5
        if score > 0.5 or not words:
            scored.append((score, e.get("year") or 0, e))
    scored.sort(key=lambda x: (-x[0], -x[1]))
    return [{"id": e["id"], "status": e.get("status"), "kind": e.get("kind"), "body": e.get("body"), "year": e.get("year"),
             "citation": e.get("cite"), "doi": e.get("doi"), "pmid": e.get("pmid"), "key_point": e.get("key"),
             "foundational": e.get("status") == "foundational"} for _, _, e in scored[:limit]]
