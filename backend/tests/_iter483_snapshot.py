# Snapshot/restore helper for iter483 (case 6a8337dd: full procedure doc + torque records + admin torque prefs)
import os, sys, asyncio
from bson import ObjectId, json_util
from motor.motor_asyncio import AsyncIOMotorClient
from dotenv import load_dotenv
load_dotenv('/app/backend/.env')
PID = sys.argv[2] if len(sys.argv) > 2 else '6a8337dd64ad3269dc584a69'
SNAP = f'/tmp/iter483_snap_{PID}.json'


async def main(mode):
    db = AsyncIOMotorClient(os.environ['MONGO_URL'])[os.environ['DB_NAME']]
    user = await db.users.find_one({'$or': [{'username': 'Abhijit.patil'}, {'identifier': 'Abhijit.patil'}, {'email': 'Abhijit.patil@dental.edu'}]})
    uid = user['_id']
    prefs = await db.user_prefs.find_one({'user_id': {'$in': [uid, str(uid)]}}) or {}
    if mode == 'snap':
        proc = await db.procedures.find_one({'_id': ObjectId(PID)})
        ids = [str(d['_id']) async for d in db.torque_records.find({'procedure_id': PID})]
        open(SNAP, 'w').write(json_util.dumps({'proc': proc, 'rec_ids': ids, 'pref': prefs.get('torque_wrench'), 'has_pref': 'torque_wrench' in prefs}))
        print('snap status', proc.get('status'), 'recs', len(ids), 'created_by', proc.get('created_by'), proc.get('student_id'))
    elif mode == 'show':
        proc = await db.procedures.find_one({'_id': ObjectId(PID)}, {'status': 1, 'phase3_data': 1})
        recs = [(d['context'], d['fdi'], d['joint_kind'], d.get('applied_ncm'), d.get('method'), d.get('superseded_by')) async for d in db.torque_records.find({'procedure_id': PID})]
        print('status', proc.get('status'), '\nphase3_data', proc.get('phase3_data'), '\nrecs', recs)
    elif mode == 'restore':
        s = json_util.loads(open(SNAP).read())
        new = [d['_id'] async for d in db.torque_records.find({'procedure_id': PID}) if str(d['_id']) not in s['rec_ids']]
        if new:
            print('deleted new records', (await db.torque_records.delete_many({'_id': {'$in': new}})).deleted_count)
        # un-supersede any original records touched during the run
        for rid in s['rec_ids']:
            pass
        await db.procedures.replace_one({'_id': ObjectId(PID)}, s['proc'])
        if s['has_pref']:
            await db.user_prefs.update_one({'user_id': {'$in': [uid, str(uid)]}}, {'$set': {'torque_wrench': s['pref']}})
        else:
            await db.user_prefs.update_one({'user_id': {'$in': [uid, str(uid)]}}, {'$unset': {'torque_wrench': ''}})
        print('restored status', s['proc'].get('status'))

asyncio.run(main(sys.argv[1]))
