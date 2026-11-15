# Iter 485 — Torque Comparison (Phase 2/3/4 side by side) API + "Prosthesis & Screw Torque" section in Case Report PDF
import os, io, datetime as dt
import pytest, requests
from pymongo import MongoClient
from bson import ObjectId
from pypdf import PdfReader


def _env(k):
    for line in open('/app/frontend/.env'):
        if line.startswith(k + '='):
            return line.split('=', 1)[1].strip().strip('"')


BASE = (os.environ.get('EXPO_PUBLIC_BACKEND_URL') or _env('EXPO_PUBLIC_BACKEND_URL') or _env('EXPO_BACKEND_URL')).rstrip('/') + '/api'
P = "6a8337dd64ad3269dc584a69"
P_EMPTY = "699fbfa15279dfa7819789b8"
db = MongoClient(os.environ['MONGO_URL'])[os.environ['DB_NAME']]
S = {}


@pytest.fixture(scope="module")
def ic():
    r = requests.post(BASE + '/auth/login', json={"identifier": "Abhijit.patil", "password": "Admin@123"})
    assert r.status_code == 200, r.text
    j = r.json(); s = requests.Session(); s.headers["Authorization"] = "Bearer " + (j.get("access_token") or j.get("token"))
    return s


@pytest.fixture(scope="module", autouse=True)
def snapshot():
    snaps = {pid: db.procedures.find_one({"_id": ObjectId(pid)}) for pid in (P, P_EMPTY)}
    ids = {pid: [d["_id"] for d in db.torque_records.find({"procedure_id": pid})] for pid in (P, P_EMPTY)}
    yield
    for pid, orig in snaps.items():
        db.procedures.replace_one({"_id": ObjectId(pid)}, orig)
        db.torque_records.delete_many({"procedure_id": pid, "_id": {"$nin": ids[pid]}})


def sec(s, ctx):
    r = s.get(f"{BASE}/procedures/{P}/screw-torque", params={"context": ctx})
    assert r.status_code == 200, r.text
    return r.json()


def save(s, ctx, val_fn, date):
    d = sec(s, ctx)
    imps = [{"fdi": c["fdi"], "retention": c["retention"], "mua_angled": False,
             "joints": [{"kind": j["kind"], "method": "torque_wrench", "applied_ncm": val_fn(c["fdi"], j["kind"]),
                         "reason_code": "temporary_reduced"} for j in c["joints"]]} for c in d["implants"]]
    r = s.post(f"{BASE}/procedures/{P}/screw-torque", json={"context": ctx, "visit_date": date, "implants": imps})
    assert r.status_code == 200, r.text
    return d


def cmp_(s, pid=P):
    r = s.get(f"{BASE}/procedures/{pid}/screw-torque/comparison")
    assert r.status_code == 200, r.text
    return r.json()


class TestComparisonAPI:
    # auth required
    def test_401_without_auth(self):
        r = requests.get(f"{BASE}/procedures/{P}/screw-torque/comparison")
        assert r.status_code in (401, 403), r.status_code

    # empty case: rows [] + prosthesis keys present
    def test_empty_shape(self, ic):
        d = cmp_(ic, P_EMPTY)
        assert d["rows"] == [] or isinstance(d["rows"], list)
        assert set(d["prosthesis"].keys()) == {"final", "provisional_phase2", "provisional_phase3"}
        S["empty_rows"] = len(d["rows"])

    # seed: phase2 = 15/25, phase3 second stage = 20 (PS) / 25 (MUA unchanged), phase4 = 35 (PS) / 30 (MUA)
    def test_seed_and_compare(self, ic):
        assert cmp_(ic)["rows"] == [], "case expected to start with no torque records"
        d2 = save(ic, "phase2_temporary", lambda f, k: 25 if k == "multi_unit_abutment" else 15, "2026-01-05")
        S["p2_fdis"] = [c["fdi"] for c in d2["implants"]]
        save(ic, "phase3_second_stage", lambda f, k: 25 if k == "multi_unit_abutment" else 20, "2026-01-12")
        d4 = save(ic, "phase4_final", lambda f, k: 30 if k == "multi_unit_abutment" else 35, "2026-01-20")
        S["p4_fdis"] = [c["fdi"] for c in d4["implants"]]
        d = cmp_(ic)
        assert d["rows"], d
        S["rows"] = d["rows"]
        for r in d["rows"]:
            for k in ("fdi", "kind", "label", "system"):
                assert k in r
            for col in ("phase2", "phase3", "phase4"):
                c = r.get(col)
                if c:
                    for k in ("applied_ncm", "method", "visit_date", "deviation", "delta", "carried_forward"):
                        assert k in c, (col, k, c)
        # check deltas on implants with all 3 phases
        full = [r for r in d["rows"] if r.get("phase2") and r.get("phase3") and r.get("phase4")]
        assert full, [(r["fdi"], r["kind"], list(r)) for r in d["rows"]]
        for r in full:
            mua = r["kind"] == "multi_unit_abutment"
            assert r["phase2"]["applied_ncm"] == (25 if mua else 15)
            assert r["phase2"]["delta"] is None
            assert r["phase2"]["visit_date"] == "2026-01-05"
            assert r["phase3"]["applied_ncm"] == (25 if mua else 20)
            assert r["phase3"]["delta"] == (0 if mua else 5)
            assert r["phase4"]["applied_ncm"] == (30 if mua else 35)
            assert r["phase4"]["delta"] == (5 if mua else 15)
            assert r["phase4"]["visit_date"] == "2026-01-20"

    # resave phase3 -> only latest active (superseded excluded)
    def test_supersede_uses_latest(self, ic):
        save(ic, "phase3_second_stage", lambda f, k: 25 if k == "multi_unit_abutment" else 18, "2026-01-13")
        for r in cmp_(ic)["rows"]:
            if r.get("phase3") and r["kind"] != "multi_unit_abutment":
                assert r["phase3"]["applied_ncm"] == 18, r
                assert r["phase3"]["visit_date"] == "2026-01-13"
                if r.get("phase4"):
                    assert r["phase4"]["delta"] == 17, r

    # voided record ignored; phase3_delayed_temporary does not override phase3_second_stage
    def test_voided_and_delayed_precedence(self, ic):
        row = next(r for r in cmp_(ic)["rows"] if r.get("phase3") and r.get("phase4"))
        base = db.torque_records.find_one({"procedure_id": P, "fdi": row["fdi"], "joint_kind": row["kind"], "context": "phase4_final", "superseded_by": None})
        now = dt.datetime.utcnow() + dt.timedelta(minutes=5)
        extra = []
        for ctx, val, voided in (("phase4_final", 77, True), ("phase3_delayed_temporary", 11, False)):
            doc = {k: v for k, v in base.items() if k != "_id"}
            doc.update({"context": ctx, "applied_ncm": val, "voided": voided, "superseded_by": None, "recorded_at": now, "visit_date": "2026-01-25",
                        "note": "TEST_iter485"})
            extra.append(db.torque_records.insert_one(doc).inserted_id)
        S["extra"] = extra
        r2 = next(r for r in cmp_(ic)["rows"] if r["fdi"] == row["fdi"] and r["kind"] == row["kind"])
        assert r2["phase4"]["applied_ncm"] == row["phase4"]["applied_ncm"], "voided record must be ignored"
        assert r2["phase3"]["applied_ncm"] == row["phase3"]["applied_ncm"], "second-stage must win over delayed temporary"
        db.torque_records.delete_many({"_id": {"$in": extra}})

    # phase3 delayed temp used when no second-stage record exists
    def test_delayed_temp_fallback(self, ic):
        row = next(r for r in cmp_(ic)["rows"] if r.get("phase4"))
        base = db.torque_records.find_one({"procedure_id": P, "fdi": row["fdi"], "joint_kind": row["kind"], "context": "phase4_final", "superseded_by": None})
        ss = list(db.torque_records.find({"procedure_id": P, "fdi": row["fdi"], "joint_kind": row["kind"], "context": "phase3_second_stage", "superseded_by": None}))
        db.torque_records.update_many({"_id": {"$in": [x["_id"] for x in ss]}}, {"$set": {"superseded_by": "TEST_tmp"}})
        doc = {k: v for k, v in base.items() if k != "_id"}
        doc.update({"context": "phase3_delayed_temporary", "applied_ncm": 12, "superseded_by": None, "voided": False, "visit_date": "2026-01-15", "note": "TEST_iter485"})
        nid = db.torque_records.insert_one(doc).inserted_id
        try:
            r2 = next(r for r in cmp_(ic)["rows"] if r["fdi"] == row["fdi"] and r["kind"] == row["kind"])
            assert r2["phase3"]["applied_ncm"] == 12
            assert r2["phase3"].get("context") == "phase3_delayed_temporary"
            if r2.get("phase2") and r2["phase2"]["applied_ncm"] is not None:
                assert r2["phase3"]["delta"] == 12 - r2["phase2"]["applied_ncm"]
        finally:
            db.torque_records.delete_one({"_id": nid})
            db.torque_records.update_many({"_id": {"$in": [x["_id"] for x in ss]}}, {"$set": {"superseded_by": None}})

    # prosthesis types from phase data
    def test_prosthesis_types(self, ic):
        db.procedures.update_one({"_id": ObjectId(P)}, {"$set": {"phase2_data.prosthesis_type": "TEST_Prov2 Acrylic",
                                                                  "phase3_data.provisional_prosthesis_type": "TEST_Prov3 PMMA",
                                                                  "phase4_step1_data.ma_final_prosthesis_type": "Other",
                                                                  "phase4_step1_data.ma_final_prosthesis_type_other": "TEST_Final Zirconia"}})
        p = cmp_(ic)["prosthesis"]
        assert p == {"final": "TEST_Final Zirconia", "provisional_phase2": "TEST_Prov2 Acrylic", "provisional_phase3": "TEST_Prov3 PMMA"}, p


class TestCaseReportPDF:
    def _text(self, ic, pid):
        r = ic.post(f"{BASE}/procedures/{pid}/case-report", json={}, timeout=120)
        assert r.status_code == 200, r.text[:300]
        assert r.content[:4] == b"%PDF"
        return "\n".join(pg.extract_text() or "" for pg in PdfReader(io.BytesIO(r.content)).pages)

    # section present with prosthesis + table + deltas, and before AI summaries
    def test_pdf_has_torque_section(self, ic):
        db.procedures.update_one({"_id": ObjectId(P)}, {"$set": {"ai_case_summary": "TEST_AI summary marker"}})
        t = self._text(ic, P)
        S["pdf_text"] = t
        assert "Prosthesis & Screw Torque" in t
        for s in ("Final Prosthesis", "TEST_Final Zirconia", "Provisional (Phase 2)", "TEST_Prov2 Acrylic", "Provisional (Phase 3)", "TEST_Prov3 PMMA",
                  "Implant", "Screw joint", "Phase 2 provisional", "Phase 3 re-check", "Phase 4 final", "35 Ncm (+17)", "18 Ncm (+3)"):
            assert s in t, f"missing '{s}'"
        assert t.index("Prosthesis & Screw Torque") < t.index("AI Clinical Summary")

    # phase3 provisional same as phase2 -> not repeated
    def test_pdf_hides_same_phase3_provisional(self, ic):
        db.procedures.update_one({"_id": ObjectId(P)}, {"$set": {"phase3_data.provisional_prosthesis_type": "TEST_Prov2 Acrylic"}})
        t = self._text(ic, P)
        assert "Provisional (Phase 2)" in t and "Provisional (Phase 3)" not in t

    # no torque records -> PDF still generates
    def test_pdf_no_torque(self, ic):
        t = self._text(ic, P_EMPTY)
        assert len(t) > 50
        if S.get("empty_rows") == 0:
            print("empty case has section:", "Prosthesis & Screw Torque" in t)
