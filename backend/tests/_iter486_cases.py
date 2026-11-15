# iter486: list candidate cases (read-only) for torque UI checks
import os, asyncio
from motor.motor_asyncio import AsyncIOMotorClient
from dotenv import load_dotenv
load_dotenv('/app/backend/.env')


async def main():
    db = AsyncIOMotorClient(os.environ['MONGO_URL'])[os.environ['DB_NAME']]
    users = {str(u['_id']): (u.get('username') or u.get('identifier') or u.get('email'), u.get('role')) async for u in db.users.find({}, {'username': 1, 'identifier': 1, 'email': 1, 'role': 1})}
    from collections import Counter
    c = Counter()
    async for p in db.procedures.find({}, {'status': 1, 'student_id': 1, 'patient_name': 1, 'phase3_data': 1, 'assistant_ids': 1, 'assistants': 1}):
        st = p.get('status')
        c[st] += 1
        if st in ('stage2_surgical_approved', 'pending_stage2_prosthetic', 'stage2_prosthetic_step1_approved', 'pending_final_delivery', 'completed', 'phase4_approved', 'pending_phase3', 'phase3_approved'):
            nrec = await db.torque_records.count_documents({'procedure_id': str(p['_id'])})
            print(str(p['_id']), st, users.get(str(p.get('student_id')), p.get('student_id')), p.get('patient_name'), 'p3' if p.get('phase3_data') else '-', 'recs', nrec)
    print(c)

asyncio.run(main())
