# iter488: snapshot/seed/restore for Phase 1 structured-plan UI tests. usage: python _iter488_seed.py <snap|restore|mode>
import os, sys, asyncio
from bson import ObjectId, json_util
from motor.motor_asyncio import AsyncIOMotorClient
from dotenv import load_dotenv
load_dotenv('/app/backend/.env')
X, L, Z, S = '69cfae83a19e1d1819e0f6e5', '69c18816de2fde0ddcc9cfe9', '6a8337dd64ad3269dc584a69', '69cfde8b356c7405230a9dcc'
PIDS = [X, L, Z, S]
SNAP = '/tmp/iter488_snap.json'
SC = {'sc_abutment_type': 'Stock Abutment', 'sc_retention_type': 'Screw Retained', 'sc_crown_material': 'Other', 'sc_crown_material_other': 'PEEK'}
MODES = {
    'sc': (X, {'implant_procedure_type': 'Single Conventional Implant', 'prosthetic_plan': '', **SC}),
    'ma': (X, {'implant_procedure_type': 'Multiple Conventional Implants', 'num_implants': 'Multiple Implants', 'prosthetic_plan': '',
               'ma_prosthesis_type': 'Splinted Crowns', 'ma_abutment_type': 'Multi-unit Abutment', 'ma_retention_type': 'Screw Retained', 'ma_crown_material': 'Zirconia'}),
    'fa': (X, {'implant_procedure_type': 'All on 4', 'prosthetic_plan': '', 'fa_prosthetic_plan': 'Fixed Hybrid Prosthesis'}),
    'zp': (X, {'implant_procedure_type': 'Quad Zygoma Implants', 'prosthetic_plan': '', 'zp_prosthetic_plan': 'Other', 'zp_prosthetic_plan_other': 'TEST_Ti-bar Zirconia'}),
    'ov': (X, {'implant_procedure_type': 'Immediate Implant', 'num_implants': 'Single Implant', 'prosthetic_plan': '', **SC}),
    'legacy': (X, {'prosthetic_plan': 'Fixed hybrid'}),
    'both': (X, {'prosthetic_plan': 'Fixed hybrid', **SC}),
    'pfm': (X, {'prosthetic_plan': 'PFM Crown', **SC}),
    'z4': (Z, {'zp_prosthetic_plan': 'Other', 'zp_prosthetic_plan_other': 'TEST_Zirconia Hybrid'}),
    's4': (S, {**SC}),
}
async def main(mode):
    db = AsyncIOMotorClient(os.environ['MONGO_URL'])[os.environ['DB_NAME']]
    if mode == 'snap':
        docs = {p: await db.procedures.find_one({'_id': ObjectId(p)}) for p in PIDS}
        open(SNAP, 'w').write(json_util.dumps(docs)); print('snapped', len(docs))
    elif mode == 'restore':
        docs = json_util.loads(open(SNAP).read())
        for p, d in docs.items():
            r = await db.procedures.replace_one({'_id': ObjectId(p)}, d); print('restored', p, r.modified_count)
    elif mode == 'resetX':
        docs = json_util.loads(open(SNAP).read())
        await db.procedures.replace_one({'_id': ObjectId(X)}, docs[X]); print('resetX')
    else:
        pid, s = MODES[mode]
        await db.procedures.update_one({'_id': ObjectId(pid)}, {'$set': s}); print('seeded', mode, pid)
asyncio.run(main(sys.argv[1]))
