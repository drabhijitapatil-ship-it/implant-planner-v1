# iter487: seed prosthetic plan/provisional fields for UI tests. usage: python _iter487_seed.py <mode>
import os, sys, asyncio
from bson import ObjectId
from motor.motor_asyncio import AsyncIOMotorClient
from dotenv import load_dotenv
load_dotenv('/app/backend/.env')
A, B = '6a8337dd64ad3269dc584a69', '69cfde8b356c7405230a9dcc'
async def main(mode):
    db = AsyncIOMotorClient(os.environ['MONGO_URL'])[os.environ['DB_NAME']]
    if mode == 'A':
        await db.procedures.update_one({'_id': ObjectId(A)}, {'$set': {'type_of_provisional': 'Fixed Provisional',
            'phase3_data': {'provisional_prosthesis_type': 'Other', 'provisional_prosthesis_type_other': 'TEST_PMMA Hybrid', 'checklist_items': {}}}})
    elif mode == 'B':
        await db.procedures.update_one({'_id': ObjectId(B)}, {'$set': {'sc_abutment_type': 'Stock Abutment', 'sc_retention_type': 'Screw Retained',
            'sc_crown_material': 'Other', 'sc_crown_material_other': 'TEST_PEEK', 'type_of_provisional': 'Other', 'type_of_provisional_other': 'TEST_Essix'}})
    elif mode == 'B_form':
        await db.procedures.update_one({'_id': ObjectId(B)}, {'$set': {'status': 'phase2_approved'}})
    elif mode == 'B_back':
        await db.procedures.update_one({'_id': ObjectId(B)}, {'$set': {'status': 'stage2_surgical_approved'}})
    print('done', mode)
asyncio.run(main(sys.argv[1]))
