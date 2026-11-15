# Read-only: find candidate cases for iter483 (Phase 2 immediate loading + phase2_approved)
import os, asyncio
from motor.motor_asyncio import AsyncIOMotorClient
from dotenv import load_dotenv
load_dotenv('/app/backend/.env')


async def main():
    db = AsyncIOMotorClient(os.environ['MONGO_URL'])[os.environ['DB_NAME']]
    q = {'$or': [{'phase2_data.prosthetic_components': 'Immediate Loading Done'}, {'phase2_data.prosthetic_component': 'Immediate Loading Done'}]}
    async for p in db.procedures.find(q, {'status': 1, 'patient_name': 1, 'phase2_data.prosthetic_components': 1, 'phase2_data.prosthetic_component': 1,
                                          'phase2_data.prosthesis_type': 1, 'prosthetic_plan': 1, 'implant_procedure_type': 1, 'created_by': 1, 'student_id': 1,
                                          'implant_plans.position': 1, 'implant_plans.tooth_number': 1, 'phase3_data': 1}).limit(40):
        n = await db.torque_records.count_documents({'procedure_id': str(p['_id']), 'context': 'phase2_temporary'})
        print(p['_id'], p.get('status'), p.get('patient_name'), p.get('implant_procedure_type'), '|', (p.get('phase2_data') or {}).get('prosthetic_components') or (p.get('phase2_data') or {}).get('prosthetic_component'),
              '| prov:', (p.get('phase2_data') or {}).get('prosthesis_type'), '| plan:', p.get('prosthetic_plan'), '| p2torque:', n,
              '| pos:', [x.get('position') or x.get('tooth_number') for x in p.get('implant_plans') or []], '| p3:', bool(p.get('phase3_data')))

asyncio.run(main())
