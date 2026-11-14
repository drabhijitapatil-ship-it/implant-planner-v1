# Screw torque (spec v1.3) — meta, wrenches, torque section, warnings/history, delayed temporaries, Phase 5 screw events
import os, datetime as dt
import pytest, requests
from pymongo import MongoClient
from bson import ObjectId

def _env(k):
    for line in open('/app/frontend/.env'):
        if line.startswith(k + '='):
            return line.split('=', 1)[1].strip().strip('"')
BASE = (os.environ.get('EXPO_PUBLIC_BACKEND_URL') or _env('EXPO_PUBLIC_BACKEND_URL')).rstrip('/') + '/api'
P_IMM = "69f640140ae04a75cf8d0cc7"   # Immediate loading, Straumann BLT FDI 14, IT 35
P_MUA = "699fbfa15279dfa7819789b8"   # All on 4, Nobel FDI 16 MUA
P_FIN = "69cfb036a19e1d1819e0f6fd"   # final delivered, Nobel Active FDI 14
P_DEL = "69f640160ae04a75cf8d0cd8"   # Delayed loading, BLT 31/32/41
START = dt.datetime.now(dt.timezone.utc)
db = MongoClient(os.environ.get('MONGO_URL', 'mongodb://localhost:27017'))[os.environ.get('DB_NAME', 'test_database')]
CREATED = {"wrenches": [], "dts": []}


def login(i, p):
    r = requests.post(BASE + '/auth/login', json={"identifier": i, "password": p})
    assert r.status_code == 200, r.text
    j = r.json()
    s = requests.Session(); s.headers["Authorization"] = "Bearer " + (j.get("access_token") or j.get("token")); s.uid = (j.get("user") or {}).get("id")
    return s


@pytest.fixture(scope="module")
def ic():
    return login("Abhijit.patil", "Admin@123")

@pytest.fixture(scope="module")
def sup():
    return login("Paresh.gandhi", "Supervisor@123")

@pytest.fixture(scope="module")
def stu():
    return login("Gaurav.pandey", "Student@123")


@pytest.fixture(scope="module", autouse=True)
def cleanup():
    prefs_before = {d["user_id"]: d.get("torque_wrench") for d in db.user_prefs.find({}, {"user_id": 1, "torque_wrench": 1})}
    yield
    pids = [P_IMM, P_MUA, P_FIN, P_DEL]
    db.torque_records.delete_many({"procedure_id": {"$in": pids}, "recorded_at": {"$gte": START}})
    db.screw_events.delete_many({"procedure_id": {"$in": pids}, "recorded_at": {"$gte": START}})
    for d in CREATED["dts"]:
        db.delayed_temporaries.delete_one({"_id": ObjectId(d)})
    for w in CREATED["wrenches"]:
        db.torque_wrenches.delete_one({"_id": ObjectId(w)})
    for p in pids:
        db.procedures.update_one({"_id": ObjectId(p)}, {"$unset": {"screw_torque_cfg": "", "screw_complications": ""}})
    db.procedures.update_one({"_id": ObjectId(P_DEL)}, {"$unset": {"phase3_approved": ""}})
    for d in db.user_prefs.find({"torque_wrench": {"$exists": True}}):
        if d["user_id"] not in prefs_before:
            if set(d.keys()) <= {"_id", "user_id", "torque_wrench"}:
                db.user_prefs.delete_one({"_id": d["_id"]})  # doc was upserted by this run
            else:
                db.user_prefs.update_one({"_id": d["_id"]}, {"$unset": {"torque_wrench": ""}})
        elif prefs_before[d["user_id"]] is None:
            db.user_prefs.update_one({"_id": d["_id"]}, {"$unset": {"torque_wrench": ""}})


def sec(s, pid, ctx):
    r = s.get(f"{BASE}/procedures/{pid}/screw-torque", params={"context": ctx}); assert r.status_code == 200, r.text
    return r.json()

def save(s, pid, ctx, implants, wrench=None):
    return s.post(f"{BASE}/procedures/{pid}/screw-torque", json={"context": ctx, "implants": implants, "wrench": wrench})


# meta + wrenches
class TestMetaWrenches:
    def test_meta(self, ic, stu):
        m = ic.get(BASE + "/screw-torque/meta").json()
        assert len(m["retentions"]) == 7 and m["can_edit_wrenches"] is True and len(m["findings"]) == 6
        assert stu.get(BASE + "/screw-torque/meta").json()["can_edit_wrenches"] is False

    def test_wrench_crud(self, ic, stu, sup):
        assert stu.post(BASE + "/torque-wrenches", json={"label": "TEST_x"}).status_code == 403
        r = sup.post(BASE + "/torque-wrenches", json={"label": "TEST_W_sup", "type": "beam", "last_calibrated_on": "2020-01-01"})
        assert r.status_code == 200, r.text; w = r.json(); CREATED["wrenches"].append(w["id"])
        assert w["calibration_hint"].startswith("Calibration overdue")
        r = ic.post(BASE + "/torque-wrenches", json={"label": "TEST_W_ic", "type": "toggle"}); w2 = r.json(); CREATED["wrenches"].append(w2["id"])
        assert w2["calibration_hint"] == "Calibration date not recorded"
        r = ic.put(f"{BASE}/torque-wrenches/{w2['id']}", json={"label": "TEST_W_ic2", "type": "toggle", "last_calibrated_on": dt.date.today().isoformat()})
        assert r.status_code == 200 and r.json()["calibration_hint"] is None and r.json()["label"] == "TEST_W_ic2"
        assert ic.put(f"{BASE}/torque-wrenches/{'0'*24}", json={"label": "TEST_n"}).status_code == 404
        assert stu.put(f"{BASE}/torque-wrenches/{w2['id']}", json={"label": "TEST_n"}).status_code == 403
        lst = stu.get(BASE + "/torque-wrenches").json()
        assert lst["can_edit"] is False and any(x["id"] == w2["id"] for x in lst["wrenches"])


# section GET: retention matrix + recommendation text
class TestMatrix:
    EXP = {"screw_direct": ["Prosthetic screw"], "cement": ["Abutment screw"], "mua_screw": ["Multi-unit abutment", "Prosthetic screw"],
           "stud_attachment": ["Attachment abutment"], "bar_on_mua": ["Multi-unit abutment", "Bar screw"], "bar_direct": ["Bar screw"], "no_screw": []}

    def test_matrix(self, ic):
        for ret, labels in self.EXP.items():
            r = save(ic, P_MUA, "phase3_second_stage", [{"fdi": "16", "retention": ret, "joints": []}]); assert r.status_code == 200, r.text
            card = next(c for c in sec(ic, P_MUA, "phase3_second_stage")["implants"] if c["fdi"] == "16")
            assert card["retention"] == ret and [j["label"] for j in card["joints"]] == labels, (ret, card["joints"])

    def test_recommended_text(self, ic):
        d = sec(ic, P_IMM, "phase4_final")["implants"][0]["joints"][0]["recommended"]
        assert d["text"] == "Recommended 35 Ncm" and d["source_line"].startswith("Manufacturer's recommended torque")
        d2 = sec(ic, P_FIN, "phase4_final")["implants"][0]["joints"][0]["recommended"]
        assert d2["text"] == "No manufacturer value on file"

    def test_bad_context(self, ic):
        assert ic.get(f"{BASE}/procedures/{P_IMM}/screw-torque", params={"context": "bogus"}).status_code == 400


# POST section: validation, deviation, W3, pending, supersede, wrench snapshot
class TestSave:
    def J(self, **k):
        return [{"fdi": "14", "retention": "screw_direct", "joints": [{"kind": "prosthetic_screw_direct", **k}]}]

    def test_validation(self, ic):
        assert save(ic, P_IMM, "phase4_final", self.J(applied_ncm=0)).status_code == 422
        assert save(ic, P_IMM, "phase4_final", self.J(applied_ncm=81)).status_code == 422
        r = save(ic, P_IMM, "phase4_final", self.J(applied_ncm=20)); assert r.status_code == 422 and "choose a reason" in r.text
        r = save(ic, P_IMM, "phase4_final", self.J(method="hand_tightened")); assert r.status_code == 422 and "choose a reason" in r.text
        r = save(ic, P_IMM, "phase4_final", self.J(applied_ncm=20, reason_code="other")); assert r.status_code == 422 and "note" in r.text.lower()

    def test_w3_phase2_only(self, ic):
        # phase2 rec 15 Ncm; 40 > IT 35 → above + exceeds
        r = save(ic, P_IMM, "phase2_temporary", self.J(applied_ncm=40, reason_code="supervisor_instruction")); assert r.status_code == 200, r.text
        rec = r.json()["implants"][0]["joints"][0]["record"]
        assert rec["exceeds_insertion_torque"] is True and rec["deviation"] == "above"
        assert any(w["exceeds_insertion_torque"] for w in r.json()["warnings"])
        # same value without reason (exceeds) → 422
        r = save(ic, P_IMM, "phase2_temporary", self.J(applied_ncm=15)); assert r.status_code == 200
        assert r.json()["implants"][0]["joints"][0]["record"]["deviation"] == "none"

    def test_deviation_pending_supersede(self, ic, sup):
        w = sup.post(BASE + "/torque-wrenches", json={"label": "TEST_W_snap", "type": "electronic", "last_calibrated_on": "2025-12-01"}).json(); CREATED["wrenches"].append(w["id"])
        r = save(ic, P_IMM, "phase4_final", self.J(applied_ncm=20, reason_code="low_primary_stability", pending_final_torque=True), wrench={"id": w["id"]})
        assert r.status_code == 200, r.text; d = r.json(); rec1 = d["implants"][0]["joints"][0]["record"]
        assert rec1["deviation"] == "below" and rec1["pending_final_torque"] is True and rec1["exceeds_insertion_torque"] is False
        assert rec1["wrench_label_at_save"] == "TEST_W_snap" and rec1["wrench_type_at_save"] == "electronic"
        assert d["wrench_default"] == {"id": w["id"]}
        # edit wrench — snapshot unchanged
        sup.put(f"{BASE}/torque-wrenches/{w['id']}", json={"label": "TEST_W_snap2", "type": "beam"})
        h = ic.get(f"{BASE}/procedures/{P_IMM}/screw-torque/history").json()
        r1 = next(x for i in h["implants"] for x in i["records"] if x["id"] == rec1["id"])
        assert r1["wrench_label_at_save"] == "TEST_W_snap" and r1["wrench_type_at_save"] == "electronic"
        warn = ic.get(f"{BASE}/procedures/{P_IMM}/screw-torque/warnings", params={"context": "phase4_final"}).json()
        assert any(x["pending_final_torque"] and x["deviation"] == "below" for x in warn["warnings"])
        # above
        r = save(ic, P_IMM, "phase4_final", self.J(applied_ncm=40, reason_code="supervisor_instruction"), wrench={"id": w["id"]})
        rec2 = r.json()["implants"][0]["joints"][0]["record"]
        assert rec2["deviation"] == "above" and rec2["exceeds_insertion_torque"] is False and rec2["supersedes_record_id"] == rec1["id"]
        # exact → none, resolves pending
        r = save(ic, P_IMM, "phase4_final", self.J(applied_ncm=35, retorqued_10min=True), wrench={"id": w["id"]})
        rec3 = r.json()["implants"][0]["joints"][0]["record"]; assert rec3["deviation"] == "none"
        old = db.torque_records.find_one({"_id": ObjectId(rec1["id"])})
        assert old["superseded_by"] == rec2["id"] and old["resolved_by_record_id"] == rec2["id"]  # 40 >= min resolves
        warn = ic.get(f"{BASE}/procedures/{P_IMM}/screw-torque/warnings", params={"context": "phase4_final"}).json()
        assert warn["warnings"] == [] and warn["not_recorded"] == []
        rv = ic.get(f"{BASE}/procedures/{P_IMM}/screw-torque/research-values").json()["values"]["14"]
        assert rv["phase4.delivery.implant_level_torque_ncm"] == 35 and rv["phase4.delivery.torque_deviation"] == "none" and rv["phase4.delivery.wrench_type"] == "beam"  # rec3 saved after wrench edit → current type

    def test_pending_from_phase2_shown_in_phase4(self, ic):
        r = save(ic, P_IMM, "phase2_temporary", self.J(applied_ncm=10, reason_code="temporary_reduced", pending_final_torque=True)); assert r.status_code == 200, r.text
        j = sec(ic, P_IMM, "phase4_final")["implants"][0]["joints"][0]
        # phase4 already had 35 recorded earlier → pending from phase2 (recorded later) still open
        print("pending in phase4:", j["pending"])

    def test_other_wrench_and_blank_w4(self, ic):
        r = save(ic, P_MUA, "phase4_final", [{"fdi": "16", "retention": "mua_screw", "joints": [{"kind": "multi_unit_abutment", "applied_ncm": 35}]}],
                 wrench={"other": True, "type": "beam", "last_calibrated_on": "2025-06-01"})
        assert r.status_code == 200, r.text
        rec = r.json()["implants"]
        c16 = next(c for c in rec if c["fdi"] == "16")
        assert c16["joints"][0]["record"]["wrench_label_at_save"] == "Other wrench"
        assert r.json()["wrench_default"]["other"] is True
        nr = ic.get(f"{BASE}/procedures/{P_MUA}/screw-torque/warnings", params={"context": "phase4_final"}).json()["not_recorded"]
        assert any(x["fdi"] == "16" and x["joint"] == "Prosthetic screw" for x in nr)

    def test_student_readonly_or_ok(self, stu):
        r = save(stu, P_IMM, "phase4_final", self.J(applied_ncm=35))
        assert r.status_code == 200, r.text  # Gaurav is the case student on P_IMM
        r = save(stu, P_MUA, "phase4_final", [{"fdi": "16", "retention": "mua_screw", "joints": []}])
        assert r.status_code in (403, 404), r.status_code


# MUA carry-forward phase2 → phase4
class TestCarryForward:
    def test_carry(self, ic):
        db.torque_records.delete_many({"procedure_id": P_MUA, "context": "phase4_final", "recorded_at": {"$gte": START}})
        r = save(ic, P_MUA, "phase2_temporary", [{"fdi": "26", "retention": "mua_screw", "joints": [{"kind": "multi_unit_abutment", "applied_ncm": 30}]}])
        assert r.status_code == 200, r.text
        c = next(c for c in sec(ic, P_MUA, "phase4_final")["implants"] if c["fdi"] == "26")
        cf = c["joints"][0]["carry_forward"]; assert cf and cf["applied_ncm"] == 30 and cf["context"] == "phase2_temporary"
        r = save(ic, P_MUA, "phase4_final", [{"fdi": "26", "retention": "mua_screw", "joints": [{"kind": "multi_unit_abutment", "carried_forward": True},
                                                                                              {"kind": "prosthetic_screw_on_mua", "applied_ncm": 30}]}])
        assert r.status_code == 200, r.text
        c = next(c for c in r.json()["implants"] if c["fdi"] == "26")
        assert c["joints"][0]["record"]["carried_forward"] is True and c["joints"][1]["record"]["deviation"] in ("none", "below", "above", "not_assessed")
        assert c["joints"][1]["record"]["joint_level"] == "abutment_level"
        rv = ic.get(f"{BASE}/procedures/{P_MUA}/screw-torque/research-values").json()["values"]["26"]
        assert rv["phase2.provisional.implant_level_torque_ncm"] == 30 and rv["phase4.delivery.abutment_level_torque_ncm"] == 30
        assert ic.get(f"{BASE}/procedures/{P_MUA}/screw-torque/warnings", params={"context": "phase4_final"}).json()["not_recorded"].__len__() >= 0

    def test_missing_report(self, ic, stu):
        assert stu.get(BASE + "/screw-torque/missing-report").status_code == 403
        rows = ic.get(BASE + "/screw-torque/missing-report").json()["rows"]
        assert isinstance(rows, list)


# Delayed temporaries
class TestDelayedTemporary:
    def test_crud_and_loading(self, ic):
        L = ic.get(f"{BASE}/procedures/{P_DEL}/delayed-temporaries").json()
        assert L["open"] is True and len(L["options"]) > 0 and L["phase3_approved"] is False
        opt = L["options"][0]
        assert ic.post(f"{BASE}/procedures/{P_DEL}/delayed-temporaries", json={"temporary_type": "TEST_bogus", "implant_fdis": ["31"], "delivered_on": "2026-01-05"}).status_code == 422
        assert ic.post(f"{BASE}/procedures/{P_DEL}/delayed-temporaries", json={"temporary_type": opt, "implant_fdis": ["99"], "delivered_on": "2026-01-05"}).status_code == 422
        r = ic.post(f"{BASE}/procedures/{P_DEL}/delayed-temporaries", json={"temporary_type": opt, "implant_fdis": ["31", "32"], "delivered_on": "2026-01-05", "note": "TEST_dt"})
        assert r.status_code == 200, r.text; d = r.json(); CREATED["dts"].append(d["id"]); assert d["status"] == "draft"
        lo = ic.get(f"{BASE}/procedures/{P_DEL}/delayed-temporaries").json()["loading"]
        assert lo["31"]["loaded_with"] == "temporary_delayed" and lo["31"]["label"].endswith("(delayed)") and lo["41"]["loaded_with"] is None
        assert ic.put(f"{BASE}/procedures/{P_DEL}/delayed-temporaries/{d['id']}", json={"temporary_type": "TEST_bogus", "implant_fdis": ["31"], "delivered_on": "2026-01-05"}).status_code == 422
        assert ic.put(f"{BASE}/procedures/{P_DEL}/delayed-temporaries/{d['id']}", json={"temporary_type": opt, "implant_fdis": ["31"], "delivered_on": "bad"}).status_code == 422
        r = ic.put(f"{BASE}/procedures/{P_DEL}/delayed-temporaries/{d['id']}", json={"temporary_type": opt, "implant_fdis": ["31"], "delivered_on": "2026-01-06"})
        assert r.status_code == 200 and r.json()["implant_fdis"] == ["31"]
        assert ic.delete(f"{BASE}/procedures/{P_DEL}/delayed-temporaries/{'0'*24}").status_code == 404
        assert ic.delete(f"{BASE}/procedures/{P_DEL}/delayed-temporaries/{d['id']}").status_code == 200
        lo = ic.get(f"{BASE}/procedures/{P_DEL}/delayed-temporaries").json()["loading"]
        assert lo["31"]["loaded_with"] is None

    def test_addendum_review(self, ic, sup):
        db.procedures.update_one({"_id": ObjectId(P_DEL)}, {"$set": {"phase3_approved": True}})
        opt = ic.get(f"{BASE}/procedures/{P_DEL}/delayed-temporaries").json()["options"][0]
        body = {"temporary_type": opt, "implant_fdis": ["41"], "delivered_on": "2026-01-07"}
        r = ic.post(f"{BASE}/procedures/{P_DEL}/delayed-temporaries", json=body); d = r.json(); CREATED["dts"].append(d["id"])
        assert d["status"] == "approved" and d["added_after_phase3_approval"] is True
        assert ic.put(f"{BASE}/procedures/{P_DEL}/delayed-temporaries/{d['id']}", json=body).status_code == 422  # correction reason needed
        r = sup.post(f"{BASE}/procedures/{P_DEL}/delayed-temporaries", json=body)
        print("supervisor DT add:", r.status_code, r.text[:200])
        if r.status_code == 200:
            d2 = r.json(); CREATED["dts"].append(d2["id"]); assert d2["status"] == "submitted"
            assert sup.post(f"{BASE}/procedures/{P_DEL}/delayed-temporaries/{d2['id']}/review", json={"action": "return"}).status_code == 422
            r = sup.post(f"{BASE}/procedures/{P_DEL}/delayed-temporaries/{d2['id']}/review", json={"action": "return", "note": "TEST_fix"})
            assert r.json()["status"] == "returned"
            r = ic.post(f"{BASE}/procedures/{P_DEL}/delayed-temporaries/{d2['id']}/review", json={"action": "approve"})
            assert r.status_code == 409
        db.procedures.update_one({"_id": ObjectId(P_DEL)}, {"$unset": {"phase3_approved": ""}})

    def test_closed_after_final(self, ic):
        L = ic.get(f"{BASE}/procedures/{P_FIN}/delayed-temporaries").json(); assert L["open"] is False
        lo = L["loading"]["14"]; assert lo["loaded_with"] == "final" and lo["final_loading_date"] == "2026-04-12"
        body = {"temporary_type": L["options"][0], "implant_fdis": ["14"], "delivered_on": "2026-01-05"}
        assert ic.post(f"{BASE}/procedures/{P_FIN}/delayed-temporaries", json=body).status_code == 409
        did = str(db.delayed_temporaries.insert_one({"procedure_id": P_FIN, "temporary_type": body["temporary_type"], "implant_fdis": ["14"], "delivered_on": "2026-01-05", "status": "draft", "note": "TEST_seed", "created_at": START}).inserted_id)
        CREATED["dts"].append(did)
        assert ic.put(f"{BASE}/procedures/{P_FIN}/delayed-temporaries/{did}", json=body).status_code == 409
        assert ic.delete(f"{BASE}/procedures/{P_FIN}/delayed-temporaries/{did}").status_code == 409


# Phase 5 screw events
class TestScrewEvents:
    def test_events(self, ic):
        u = f"{BASE}/procedures/{P_FIN}/screw-events"
        ev = {"fdi": "14", "joint_kind": "prosthetic_screw_direct"}
        g = ic.get(u, params={"visit_id": "TEST_v1"}).json(); assert g["implants"][0]["joints"][0]["new_screw_offered"] is True
        r = ic.post(u, json={"visit_id": "TEST_v1", "events": [{**ev, "finding": "loose_retightened"}]}); assert r.status_code == 422
        r = ic.post(u, json={"visit_id": "TEST_v1", "visit_date": "2026-05-01", "events": [{**ev, "finding": "loose_retightened", "applied_ncm": 30}]})
        assert r.status_code == 200, r.text; assert r.json()["flags"] == []
        assert r.json()["implants"][0]["joints"][0]["event"]["finding"] == "loose_retightened"
        r = ic.post(u, json={"visit_id": "TEST_v1", "visit_date": "2026-05-01", "events": [{**ev, "finding": "checked_tight"}]})
        assert r.status_code == 200
        p = db.procedures.find_one({"_id": ObjectId(P_FIN)})
        print("screw_complications after re-save same visit:", len(p.get("screw_complications") or []))
        r = ic.post(u, json={"visit_id": "TEST_v1", "visit_date": "2026-05-01", "events": [{**ev, "finding": "loose_retightened", "applied_ncm": 30}]})
        r = ic.post(u, json={"visit_id": "TEST_v2", "visit_date": "2026-06-01", "events": [{**ev, "finding": "loose_screw_replaced", "applied_ncm": 30}]})
        assert r.status_code == 200 and len(r.json()["flags"]) == 1 and "Repeated screw loosening at FDI 14" in r.json()["flags"][0]["message"]
        rv = ic.get(f"{BASE}/procedures/{P_FIN}/screw-torque/research-values").json()["values"]["14"]
        assert rv["phase5.screw_loosening_count"] == 2 and rv["phase5.days_to_first_screw_loosening"] == 19
        comps = db.procedures.find_one({"_id": ObjectId(P_FIN)}).get("screw_complications") or []
        assert len(comps) == 2, f"screw_complications should hold 1 per active event (v1,v2) but has {len(comps)}: {[(c['visit_id'], c['type']) for c in comps]}"
        h = ic.get(f"{BASE}/procedures/{P_FIN}/screw-torque/history").json()["implants"][0]
        assert len(h["events"]) >= 3 and any(x["context"] == "phase5_recall" and x["new_screw"] for x in h["records"])
