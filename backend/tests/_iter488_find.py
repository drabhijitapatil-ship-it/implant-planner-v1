# iter488: list candidate cases for Phase 1 plan composition UI tests (read-only)
import os, asyncio
from motor.motor_asyncio import AsyncIOMotorClient
from dotenv import load_dotenv
load_dotenv('/app/backend/.env')
async def main():
    db = AsyncIOMotorClient(os.environ['MONGO_URL'])[os.environ['DB_NAME']]
    users = {str(u['_id']): u.get('username') or u.get('email') async for u in db.users.find({}, {'username': 1, 'email': 1})}
    async for p in db.procedures.find({}, {'status': 1, 'implant_procedure_type': 1, 'num_implants': 1, 'prosthetic_plan': 1, 'created_by': 1, 'created_by_id': 1, 'student_id': 1,
                                           'sc_abutment_type': 1, 'ma_prosthesis_type': 1, 'fa_prosthetic_plan': 1, 'zp_prosthetic_plan': 1, 'phase2_data.prosthetic_components': 1, 'phase2_data.prosthetic_component': 1, 'patient_name': 1}):
        st = p.get('status')
        if st not in ('phase1_approved', 'phase2_submitted', 'phase2_approved', 'phase3_submitted', 'stage2_surgical_approved', 'phase3_approved'):
            continue
        owner = users.get(str(p.get('created_by_id') or p.get('created_by') or p.get('student_id')), str(p.get('created_by_id') or p.get('created_by')))
        p2 = p.get('phase2_data') or {}
        print(str(p['_id']), st, '|', p.get('implant_procedure_type'), '|', p.get('num_implants'), '| plan=', repr(p.get('prosthetic_plan')), '| sc=', p.get('sc_abutment_type'), 'ma=', p.get('ma_prosthesis_type'),
              'fa=', p.get('fa_prosthetic_plan'), 'zp=', p.get('zp_prosthetic_plan'), '| owner', owner, '| p2', p2.get('prosthetic_components'), p2.get('prosthetic_component'))
asyncio.run(main())
