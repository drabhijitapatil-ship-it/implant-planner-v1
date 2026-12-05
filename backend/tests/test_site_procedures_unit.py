"""Unit tests for site_procedures.py (per-site implant procedures, Dec 2026).
Pure functions — no server or database needed:
    cd backend && python -m pytest tests/test_site_procedures_unit.py -q
"""
import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import site_procedures as S  # noqa: E402


def socket(**kw):
    base = {"tooth_condition": "Root stump / retained root", "socket_type": "Type I",
            "buccal_plate": "Intact, thick (≥1 mm)", "infection": "None"}
    base.update(kw)
    return base


# ── naming ────────────────────────────────────────────────────────────────
def test_rename_and_aliases():
    assert S.normalize_procedure_type("Multiple Conventional Implants") == "Multiple Implants"
    assert S.normalize_procedure_type("Immediate Implant") == "Immediate Implant"
    assert S.is_multiple_implants("Multiple Conventional Implants")
    assert set(S.procedure_type_aliases("Multiple Implants")) == {"Multiple Implants", "Multiple Conventional Implants"}


# ── Phase 1: the 45 healed + 46 immediate case ───────────────────────────
def test_mixed_case_45_healed_46_immediate():
    payload = {
        "implant_procedure_type": "Multiple Conventional Implants",
        "missing_teeth": ["45", "46"],
        "site_plan": {"45": {"site_type": "healed"},
                      "46": {"site_type": "immediate", **socket(roots="Two roots")}},
    }
    S.apply_phase1_site_fields(payload, final=True)
    assert payload["implant_procedure_type"] == "Multiple Implants"
    assert payload["site_plan_source"] == "entered"
    assert payload["site_plan"]["46"]["site_type"] == "immediate"
    assert payload["socket_types"] == {"46": "Type I"}
    assert payload["procedure_components"] == ["Conventional implant", "Immediate implant"]
    assert payload["procedure_summary"] == "Multiple Implants — Healed: 45 · Immediate: 46"


def test_extraction_site_needs_socket_findings_at_submission():
    payload = {"implant_procedure_type": "Multiple Implants", "missing_teeth": ["45", "46"],
               "site_plan": {"45": {"site_type": "healed"}, "46": {"site_type": "immediate"}}}
    with pytest.raises(S.SiteError) as e:
        S.apply_phase1_site_fields(payload, final=True)
    assert "Tooth 46: Tooth condition" in str(e.value)
    # …but a draft save is fine
    payload2 = {"implant_procedure_type": "Multiple Implants", "missing_teeth": ["45", "46"],
                "site_plan": {"45": {"site_type": "healed"}, "46": {"site_type": "immediate"}}}
    S.apply_phase1_site_fields(payload2, final=False)


def test_every_marked_tooth_needs_a_site_type():
    payload = {"implant_procedure_type": "Multiple Implants", "missing_teeth": ["45", "46"],
               "site_plan": {"45": {"site_type": "healed"}}}
    with pytest.raises(S.SiteError, match="Tooth 46: choose the site type"):
        S.apply_phase1_site_fields(payload, final=True)


def test_site_type_must_fit_case_type():
    with pytest.raises(S.SiteError, match="not available for Single Conventional Implant"):
        S.clean_site_plan({"36": {"site_type": "immediate"}}, "Single Conventional Implant", ["36"])
    # Early placement is allowed for a single conventional implant
    assert S.clean_site_plan({"36": {"site_type": "early", "weeks_since_extraction": "8"}},
                             "Single Conventional Implant", ["36"])["36"]["weeks_since_extraction"] == "8"


def test_unmarked_teeth_dropped_and_bad_option_rejected():
    plan = S.clean_site_plan({"45": {"site_type": "healed"}, "11": {"site_type": "healed"}},
                             "Multiple Implants", ["45"])
    assert list(plan) == ["45"]
    with pytest.raises(S.SiteError, match="Buccal plate"):
        S.clean_site_plan({"46": {"site_type": "immediate", "buccal_plate": "Paper thin"}},
                          "Multiple Implants", ["46"])


def test_older_client_without_site_plan_gets_derived_plan():
    payload = {"implant_procedure_type": "Immediate Implant", "missing_teeth": ["21"],
               "socket_types": {"21": "Type II"}}
    S.apply_phase1_site_fields(payload, final=True)  # no socket findings demanded from old builds
    assert payload["site_plan_source"] == "derived"
    assert payload["site_plan"] == {"21": {"site_type": "immediate", "socket_type": "Type II"}}


# ── Sinus lift per site ───────────────────────────────────────────────────
def test_sinus_lift_only_some_sites():
    payload = {"implant_procedure_type": "Sinus Lift", "missing_teeth": ["15", "16", "17"],
               "site_plan": {"15": {"site_type": "healed", "sinus_lift": "none"},
                             "16": {"site_type": "healed", "sinus_lift": "indirect"},
                             "17": {"site_type": "healed", "sinus_lift": "direct"}}}
    S.apply_phase1_site_fields(payload, final=True)
    assert payload["sinus_lift_type"] == "Direct and Indirect Sinus Lift"
    assert S.sinus_lift_detail(payload["site_plan"]) == "Direct: 17 · Indirect: 16"
    assert "Sinus lift" in payload["procedure_components"]


def test_sinus_lift_case_needs_at_least_one_lifted_site():
    payload = {"implant_procedure_type": "Sinus Lift", "missing_teeth": ["15", "16"],
               "site_plan": {"15": {"site_type": "healed", "sinus_lift": "none"},
                             "16": {"site_type": "healed", "sinus_lift": "none"}}}
    with pytest.raises(S.SiteError, match="at least one site"):
        S.apply_phase1_site_fields(payload, final=True)


def test_legacy_sinus_lift_copied_to_every_site():
    plan = S.derive_site_plan({"implant_procedure_type": "Sinus Lift", "missing_teeth": ["16", "26"],
                               "sinus_lift_type": "Direct Sinus Lift"})
    assert plan == {"16": {"site_type": "healed", "sinus_lift": "direct"},
                    "26": {"site_type": "healed", "sinus_lift": "direct"}}


def test_sinus_lift_key_ignored_outside_sinus_lift_cases():
    plan = S.clean_site_plan({"16": {"site_type": "healed", "sinus_lift": "direct"}}, "Multiple Implants", ["16"])
    assert "sinus_lift" not in plan["16"]


# ── Phase 2 ───────────────────────────────────────────────────────────────
PLAN = {"45": {"site_type": "healed"}, "46": {"site_type": "immediate", **socket()}}


def test_phase2_outcomes_require_extraction_details_for_immediate_site():
    with pytest.raises(S.SiteError, match="Implant 46: atraumatic extraction"):
        S.clean_site_outcomes({}, PLAN, ["45", "46"], "Multiple Implants", final=True)
    out = S.clean_site_outcomes(
        {"46": {"extraction_atraumatic": "Yes", "buccal_plate_after_extraction": "Intact", "jumping_gap_mm": "2"}},
        PLAN, ["45", "46"], "Multiple Implants", final=True)
    assert out["45"] == {"site_type_planned": "healed", "site_type_done": "healed"}
    assert out["46"]["site_type_done"] == "immediate" and out["46"]["jumping_gap_mm"] == "2"


def test_phase2_deviation_needs_reason():
    with pytest.raises(S.SiteError, match="give the reason"):
        S.clean_site_outcomes({"45": {"site_type_done": "early"}}, PLAN, ["45"], "Multiple Implants", final=True)
    out = S.clean_site_outcomes({"45": {"site_type_done": "early", "deviation_reason": "Extracted 6 weeks ago"}},
                                PLAN, ["45"], "Multiple Implants", final=True)
    assert out["45"]["deviation_reason"] == "Extracted 6 weeks ago"


def test_phase2_grafting_only_at_46():
    by_site, legacy, unrec = S.resolve_phase2_grafting(
        True, {"46": {"procedures_performed": ["Socket Augmentation"], "other_graft_materials": ["Xenograft"]}},
        None, ["45", "46"])
    assert list(by_site) == ["46"] and by_site["46"]["implant_site"] is True
    assert legacy is None and unrec is False
    meta45 = S.implant_site_meta("45", PLAN, {}, by_site)
    meta46 = S.implant_site_meta("46", PLAN, {}, by_site)
    assert meta45["grafted"] is False and meta45["placement_protocol"] == "healed"
    assert meta46["grafted"] is True and meta46["placement_protocol"] == "immediate"
    assert meta46["placement_protocol_iti"] == "Type 1"


def test_phase2_graft_at_non_implant_site():
    by_site, _, _ = S.resolve_phase2_grafting(
        True, {"47": {"procedures_performed": ["Socket Preservation"]}}, None, ["45", "46"])
    assert by_site["47"]["implant_site"] is False


def test_phase2_yes_without_site_is_rejected():
    with pytest.raises(S.SiteError, match="select the site"):
        S.resolve_phase2_grafting(True, {}, None, ["45", "46"], final=True)
    with pytest.raises(S.SiteError, match="choose the augmentation procedure"):
        S.resolve_phase2_grafting(True, {"46": {"procedures_performed": []}}, None, ["45", "46"])


def test_phase2_older_client_case_level_graft():
    aug = {"procedures_performed": ["GBR"]}
    by_site, legacy, unrec = S.resolve_phase2_grafting(True, None, aug, ["36"], final=False)
    assert list(by_site) == ["36"] and legacy is None and not unrec
    by_site, legacy, unrec = S.resolve_phase2_grafting(True, None, aug, ["45", "46"], final=False)
    assert by_site == {} and legacy == aug and unrec is True


def test_augmentation_records_reader():
    proc = {"phase2_data": {"augmentation_by_site": {"46": {"procedures_performed": ["X"]}},
                            "augmentation": None}}
    assert S.augmentation_records(proc) == [("46", {"procedures_performed": ["X"]})]
    assert S.has_phase2_augmentation(proc)
    assert not S.has_phase2_augmentation({"phase2_data": {"augmentation": None}})


def test_library_names_for_site():
    assert "Immediate Implant" in S.library_procedure_names("immediate", "Multiple Implants")
    assert "Multiple Conventional Implants" in S.library_procedure_names("healed", "Multiple Implants")
