# iter487: list delayed temporaries (read-only)
import os, asyncio
from bson import ObjectId
from motor.motor_asyncio import AsyncIOMotorClient
from dotenv import load_dotenv
load_dotenv('/app/backend/.env')
async def main():
    db = AsyncIOMotorClient(os.environ['MONGO_URL'])[os.environ['DB_NAME']]
    async for d in db.delayed_temporaries.find({'deleted': {'$ne': True}}).limit(10):
        p = await db.procedures.find_one({'_id': ObjectId(d['procedure_id'])}, {'status': 1})
        print(d['procedure_id'], str(d['_id']), p and p.get('status'), {k: d.get(k) for k in ('fdis', 'type', 'status', 'open')})
asyncio.run(main())
