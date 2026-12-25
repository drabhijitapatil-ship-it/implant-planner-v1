"""Case continuity rules that need no database."""
import os
import sys
from datetime import date

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import case_continuity as cc  # noqa: E402

ROUTINE = {"survival_review": {"36": {"status": "Surviving"}}, "general": {"pain": "No"},
           "soft_tissue": {"36": {"bleeding_on_probing": {"status": "Present"}, "swelling": {"status": "Absent"}}},
           "prosthesis_occlusion": {"implant_mobility": {"36": "Absence of mobility"}, "prosthesis_stability": "Stable",
                                    "prosthesis_integrity": "No wear and tear or fracture detected", "component_integrity": "All components are intact"}}


def test_routine_visit_has_no_flags():
    assert cc.complication_flags(ROUTINE) == []
    assert cc.complication_flags({}) == []


@pytest.mark.parametrize("patch,text", [
    ({"survival_review": {"36": {"status": "Failed"}}}, "Implant 36: failed"),
    ({"prosthesis_occlusion": {"implant_mobility": {"36": "Horizontal mobility up to 0.5 mm"}}}, "Implant 36 mobility"),
    ({"prosthesis_occlusion": {"implant_mobility": "Minimum clinically visible mobility"}}, "Implant mobility"),
    ({"soft_tissue": {"36": {"soft_tissue_inflammation": {"status": "Present"}}}}, "Soft tissue inflammation at 36"),
    ({"soft_tissue": {"swelling": {"status": "Present"}, "bleeding_on_probing": {"status": "Absent"}}}, "Swelling"),
    ({"general": {"pain": "Yes"}}, "Pain"),
    ({"prosthesis_occlusion": {"prosthesis_integrity": "Fractured prosthesis"}}, "Fractured prosthesis"),
    ({"prosthesis_occlusion": {"component_integrity": "Mobile abutment"}}, "Mobile abutment"),
    ({"overdenture": {"attachment_integrity": "No retention"}}, "Attachment has no retention"),
])
def test_complications_are_flagged(patch, text):
    assert cc.complication_flags({**ROUTINE, **patch}) == [text]


@pytest.mark.parametrize("who,role,sup,inc,expected", [
    ("pg", "student", "s", "i", "pending_supervisor"), ("pg", "student", "i", "i", "pending_supervisor"),
    ("s", "supervisor", "s", "i", "pending_incharge"), ("i", "implant_incharge", "s", "i", "pending_supervisor"),
    ("i", "implant_incharge", "i", "i", "approved"), ("a", "administrator", "s", "i", "pending_supervisor"),
    ("s", "supervisor", "s", None, "approved"), ("pg", "student", None, "i", "pending_incharge")])
def test_who_reviews(who, role, sup, inc, expected):
    assert cc.initial_status(who, role, sup, inc) == expected


def test_recall_dates():
    p = {"phase4_step2_done_date": "2026-08-31"}
    assert cc.recall_info(p, date(2026, 9, 1))["next_due"] == "2027-02-28"
    assert [cc.recall_info(p, d)["recall_status"] for d in (date(2026, 9, 1), date(2027, 1, 29), date(2027, 3, 30), date(2027, 3, 31))] \
        == ["scheduled", "due", "due", "overdue"]
    p["followups"] = [{"date": "2027-03-01", "status": "approved"}, {"date": "2027-06-01", "status": "rejected"}]
    p["maintenance"] = {"recall_months": 3}
    assert cc.recall_info(p, date(2027, 3, 2))["next_due"] == "2027-06-01"
    assert cc.recall_info({}, date(2027, 3, 2))["recall_status"] == "no_date"


def test_logbook_is_deidentified():
    row = cc.logbook_rows([{"_id": "CASEID", "student_id": "u", "patient_name": "Asha Rao", "registration_number": "OP123", "mobile_number": "98", "age": "47",
                            "sex": "Female", "procedure_date": "2026-05-17", "notes": "secret", "implant_plans": [{"position": "36", "brand": "B", "system": "S", "diameter": 4, "length": 10}]}], "u")[0]
    text = str(row)
    assert row["month"] == "2026-05" and row["age_group"] == "40-49" and row["sites"] == "36"
    assert not any(x in text for x in ("Asha", "OP123", "98", "CASEID", "05-17", "secret", "47"))
    assert cc.csv_safe("=1+1") == "'=1+1"
