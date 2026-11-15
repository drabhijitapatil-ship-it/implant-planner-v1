# iter487: probe cases for prosthetic plan / provisional fields + torque counts (read-only)
import os, asyncio
from motor.motor_asyncio import AsyncIOMotorClient
from dotenv import load_dotenv
load_dotenv('/app/backend/.env')
F = ['status', 'implant_procedure_type', 'num_implants', 'prosthetic_plan', 'sc_abutment_type', 'sc_retention_type', 'sc_crown_material',
     'ma_prosthesis_type', 'fa_prosthetic_plan', 'zp_prosthetic_plan', 'type_of_provisional', 'created_by_id', 'student_id', 'patient_name']


async def main():
    db = AsyncIOMotorClient(os.environ['MONGO_URL'])[os.environ['DB_NAME']]
    q = {'phase3_data': {'$exists': True, '$ne': None}}
    async for p in db.procedures.find(q).limit(60):
        p2 = p.get('phase2_data') or {}
        p3 = p.get('phase3_data') or {}
        ild = 'Immediate Loading Done' in (p2.get('prosthetic_components') or []) or p2.get('prosthetic_component') == 'Immediate Loading Done'
        n = await db.torque_records.count_documents({'procedure_id': str(p['_id'])})
        print(str(p['_id']), {k: p.get(k) for k in F if p.get(k)}, 'ILD', ild, 'p2type', p2.get('prosthesis_type'), 'p3prov', p3.get('provisional_prosthesis_type'), 'torque', n)
    print('--- stage2 pending cases')
    async for p in db.procedures.find({'status': {'$regex': 'stage2|phase3|second', '$options': 'i'}}, {'status': 1, 'created_by_id': 1, 'created_by_name': 1, 'prosthetic_plan': 1, 'implant_procedure_type': 1, 'num_implants': 1, 'phase2_data.prosthetic_components': 1}).limit(30):
        print(str(p['_id']), p.get('status'), p.get('created_by_name'), p.get('implant_procedure_type'), p.get('num_implants'), p.get('prosthetic_plan'), (p.get('phase2_data') or {}).get('prosthetic_components'))

asyncio.run(main())
