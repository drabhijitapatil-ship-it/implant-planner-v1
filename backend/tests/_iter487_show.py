# iter487: show key fields of a case (read-only)
import os, sys, asyncio
from bson import ObjectId
from motor.motor_asyncio import AsyncIOMotorClient
from dotenv import load_dotenv
load_dotenv('/app/backend/.env')
async def main():
    db = AsyncIOMotorClient(os.environ['MONGO_URL'])[os.environ['DB_NAME']]
    for pid in sys.argv[1:]:
        p = await db.procedures.find_one({'_id': ObjectId(pid)})
        p2 = p.get('phase2_data') or {}; p3 = p.get('phase3_data') or {}
        print(pid, p.get('status'), p.get('patient_name'), p.get('implant_procedure_type'), p.get('num_implants'), 'created_by', p.get('created_by_id'), p.get('created_by_name'))
        print('  plan', {k: v for k, v in p.items() if ('plan' in k or k.startswith(('sc_', 'ma_', 'fa_', 'zp_')) or 'provisional' in k) and v and not isinstance(v, (list, dict))})
        print('  p2', {k: p2.get(k) for k in ('prosthetic_components', 'prosthetic_component', 'prosthesis_type', 'prosthesis_type_other')})
        print('  p3 keys', list(p3.keys())[:25], 'prov', p3.get('provisional_prosthesis_type'))
        print('  torque', await db.torque_records.count_documents({'procedure_id': pid}))
asyncio.run(main())
