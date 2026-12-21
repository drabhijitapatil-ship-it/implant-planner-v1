"""Backend checks on every tutor run (spec v2.1 §11.3) and the server-side hint gate (§11.2).

1. Parse and validate the JSON (the caller retries once on failure).
2. Remove any citation no tool returned in this run.
3. Withhold findings left with no valid citation.
4. Add a system finding for every fail / flag / missing_data rule without a finding.
5. Flag numbers in finding text that do not appear in any tool result.
"""
from __future__ import annotations

import json
import re
from typing import Any, Dict, Iterable, List, Optional, Set, Tuple

SEVERITIES = ("critical", "major", "minor")
ID_RE = re.compile(r"^(E\d{2}|T\d{2}|N\d{2,3}|P[1-5]-R\d{2}|PC-\d+|LC-\d+|K-\d+|LIB|DEPT|ADD:.+)$")


def parse_json(text: str) -> Optional[Dict[str, Any]]:
    if not text:
        return None
    t = text.strip()
    t = re.sub(r"^```(?:json)?\s*|\s*```$", "", t)
    a, b = t.find("{"), t.rfind("}")
    if a < 0 or b <= a:
        return None
    try:
        v = json.loads(t[a:b + 1])
        return v if isinstance(v, dict) else None
    except json.JSONDecodeError:
        return None


def validate_output(o: Optional[Dict[str, Any]]) -> Tuple[bool, str]:
    if not isinstance(o, dict):
        return False, "not a JSON object"
    if not isinstance(o.get("findings"), list):
        return False, "findings missing"
    for f in o["findings"]:
        if not isinstance(f, dict) or not f.get("question"):
            return False, "a finding has no question"
    return True, ""


def _str(v: Any, n: int = 1200) -> str:
    return str(v or "").strip()[:n]


def normalise(o: Dict[str, Any]) -> Dict[str, Any]:
    out = {
        "summary": _str(o.get("summary"), 600),
        "findings": [],
        "strengths": [_str(x, 300) for x in (o.get("strengths") or []) if _str(x)][:6],
        "additional_data_used": [],
        "missing_data": [_str(x, 200) for x in (o.get("missing_data") or []) if _str(x)][:10],
        "viva": [_str(x, 300) for x in (o.get("viva") or []) if _str(x)][:5],
        "similar_cases": [str(x) for x in (o.get("similar_cases") or [])][:5],
        "faculty_note": _str(o.get("faculty_note"), 1500),
    }
    for a in o.get("additional_data_used") or []:
        if isinstance(a, dict) and a.get("label"):
            out["additional_data_used"].append({"label": _str(a.get("label"), 120), "use": _str(a.get("use"), 300)})
    for i, f in enumerate(o.get("findings") or []):
        if not isinstance(f, dict):
            continue
        sev = f.get("severity") if f.get("severity") in SEVERITIES else "minor"
        out["findings"].append({
            "id": _str(f.get("id"), 10) or f"F{i + 1}", "topic": _str(f.get("topic"), 120), "severity": sev,
            "site": _str(f.get("site"), 10) or None,
            "rule_ids": [str(x) for x in (f.get("rule_ids") or []) if isinstance(x, str)][:6],
            "question": _str(f.get("question"), 500), "read": _str(f.get("read"), 900), "answer": _str(f.get("answer"), 1500),
            "citations": [str(x).strip() for x in (f.get("citations") or []) if isinstance(x, (str, int))][:10],
        })
    # Unique finding ids
    seen: Set[str] = set()
    for i, f in enumerate(out["findings"]):
        if f["id"] in seen:
            f["id"] = f"F{i + 1}"
        seen.add(f["id"])
    return out


def citation_check(out: Dict[str, Any], allowed: Set[str]) -> Dict[str, Any]:
    removed: List[Dict[str, str]] = []
    kept, withheld = [], []
    for f in out["findings"]:
        good = []
        for c in f["citations"]:
            if c in allowed and ID_RE.match(c):
                good.append(c)
            else:
                removed.append({"finding": f["id"], "citation": c})
        f["citations"] = good
        f["rule_ids"] = [r for r in f["rule_ids"] if r in allowed]
        (kept if good else withheld).append(f)
    out["findings"] = kept
    out["similar_cases"] = [x for x in out["similar_cases"] if x in allowed]
    return {"removed_citations": removed, "withheld_findings": [{"id": f["id"], "topic": f["topic"]} for f in withheld]}


def coverage(out: Dict[str, Any], results: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """System finding for every non-pass rule (per site) the tutor did not cover (AC-13)."""
    covered = {(r, f.get("site")) for f in out["findings"] for r in f["rule_ids"]}
    covered_any = {r for f in out["findings"] for r in f["rule_ids"]}
    added = []
    n = len(out["findings"])
    for r in results:
        if r["status"] in ("pass", "na"):
            continue
        key = (r["rule_id"], r.get("site"))
        if key in covered or (r["rule_id"] in covered_any and not any(f.get("site") for f in out["findings"])):
            continue
        n += 1
        q = ("What is missing from the record for this rule, and how will you obtain it?" if r["status"] == "missing_data"
             else f"The rule check reports: {r['detail']} How does your decision address this?")
        f = {"id": f"S{n}", "topic": f"{r['name']}{(' · ' + str(r['site'])) if r.get('site') else ''}", "severity": r["severity"] if r["severity"] in SEVERITIES else "major",
             "site": r.get("site"), "rule_ids": [r["rule_id"]], "question": q,
             "read": "Sources for this rule: " + ", ".join(r["sources"]) + ".", "answer": r["detail"],
             "citations": [r["rule_id"]] + list(r["sources"]), "system": True}
        out["findings"].append(f)
        covered.add(key)
        added.append({"id": f["id"], "rule_id": r["rule_id"], "site": r.get("site")})
    return added


_NUM = re.compile(r"(?<![\w.])(\d+(?:\.\d+)?)(?![\w.])")


def numbers_in(obj: Any) -> Set[str]:
    s = json.dumps(obj, ensure_ascii=False, default=str)
    out = set()
    for m in _NUM.findall(s):
        out.add(m)
        try:
            f = float(m)
            out.add(str(int(f)) if f.is_integer() else str(f))
            out.add(f"{f:.1f}")
        except ValueError:
            pass
    return out


def number_check(out: Dict[str, Any], tool_results: Iterable[Any]) -> List[Dict[str, str]]:
    known: Set[str] = set()
    for t in tool_results:
        known |= numbers_in(t)
    miss = []
    for f in out["findings"]:
        for fieldname in ("question", "read", "answer"):
            for m in _NUM.findall(f.get(fieldname) or ""):
                f2 = float(m)
                norm = str(int(f2)) if f2.is_integer() else str(f2)
                if f2 <= 5 and f2.is_integer():
                    continue  # small counts ("3 viva questions", "Type 1") are not clinical values
                if m not in known and norm not in known:
                    miss.append({"finding": f["id"], "field": fieldname, "number": m})
    return miss


def gate_finding(f: Dict[str, Any], allowed_level: int, unlock: bool, revealed: Set[int], faculty: bool) -> Dict[str, Any]:
    """What the viewer may see of one finding. Faculty see everything."""
    g = {k: v for k, v in f.items() if k not in ("read", "answer")}
    if faculty:
        g.update(read=f.get("read"), answer=f.get("answer"), level2_allowed=True, level3_allowed=True)
        return g
    l2_ok = allowed_level >= 2
    l3_ok = allowed_level >= 3 or unlock
    g["level2_allowed"], g["level3_allowed"] = l2_ok, l3_ok
    if l2_ok and 2 in revealed:
        g["read"] = f.get("read")
    if l3_ok and 3 in revealed:
        g["answer"] = f.get("answer")
    return g
