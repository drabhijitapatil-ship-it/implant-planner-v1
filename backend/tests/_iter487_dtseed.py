# iter487: insert/delete one TEST delayed temporary on 69cfb036 (tracked by id in /tmp)
import os, sys, asyncio, datetime
from bson import ObjectId
from motor.motor_asyncio import AsyncIOMotorClient
from dotenv import load_dotenv
load_dotenv('/app/backend/.env')
PID = '69cfb036a19e1d1819e0f6fd'; F = '/tmp/iter487_dt_id'
async def main(mode):
    db = AsyncIOMotorClient(os.environ['MONGO_URL'])[os.environ['DB_NAME']]
    if mode == 'add':
        r = await db.delayed_temporaries.insert_one({"procedure_id": PID, "temporary_type": "PMMA Crown with Ti-Base", "implant_fdis": ["14"], "delivered_on": "2026-01-10",
            "note": "TEST_iter487", "status": "approved", "added_after_phase3_approval": True, "recorded_by_name": "TEST_iter487", "created_at": datetime.datetime.utcnow()})
        open(F, 'w').write(str(r.inserted_id)); print('added', r.inserted_id)
    else:
        i = open(F).read().strip(); print('deleted', (await db.delayed_temporaries.delete_one({'_id': ObjectId(i)})).deleted_count)
        print('torque recs for dt', await db.torque_records.count_documents({'delayed_temporary_id': i}))
asyncio.run(main(sys.argv[1]))
