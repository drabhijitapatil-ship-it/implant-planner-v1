# Snapshot/restore helper for iter479 torque dropdown UI test (case 699fbfa1, admin user prefs)
import os, sys, json, asyncio
from motor.motor_asyncio import AsyncIOMotorClient
from bson import ObjectId
from dotenv import load_dotenv
load_dotenv('/app/backend/.env')
PID = '699fbfa15279dfa7819789b8'
SNAP = '/tmp/iter479_snap.json'


async def main(mode):
    db = AsyncIOMotorClient(os.environ['MONGO_URL'])[os.environ['DB_NAME']]
    user = await db.users.find_one({'$or': [{'username': 'Abhijit.patil'}, {'identifier': 'Abhijit.patil'}, {'email': 'Abhijit.patil@dental.edu'}]})
    uid = user['_id']
    proc = await db.procedures.find_one({'_id': ObjectId(PID)}, {'screw_torque_cfg': 1})
    prefs = await db.user_prefs.find_one({'user_id': {'$in': [uid, str(uid)]}}) or {}
    if mode == 'snap':
        ids = [str(d['_id']) async for d in db.torque_records.find({'procedure_id': PID})]
        json.dump({'cfg': proc.get('screw_torque_cfg'), 'has_cfg': 'screw_torque_cfg' in proc, 'pref': prefs.get('torque_wrench'),
                   'has_pref': 'torque_wrench' in prefs, 'rec_ids': ids, 'uid': str(uid)}, open(SNAP, 'w'), default=str)
        print('snap', proc.get('screw_torque_cfg'), prefs.get('torque_wrench'), len(ids))
    elif mode == 'show':
        recs = [(d['fdi'], d['joint_kind'], d.get('applied_ncm'), d.get('wrench_label_at_save')) async for d in db.torque_records.find({'procedure_id': PID})]
        print('cfg', proc.get('screw_torque_cfg'), '\npref', prefs.get('torque_wrench'), '\nrecs', recs)
    elif mode == 'restore':
        s = json.load(open(SNAP))
        new = [d['_id'] async for d in db.torque_records.find({'procedure_id': PID}) if str(d['_id']) not in s['rec_ids']]
        if new:
            r = await db.torque_records.delete_many({'_id': {'$in': new}})
            print('deleted new records', r.deleted_count)
        if s['has_cfg']:
            await db.procedures.update_one({'_id': ObjectId(PID)}, {'$set': {'screw_torque_cfg': s['cfg']}})
        else:
            await db.procedures.update_one({'_id': ObjectId(PID)}, {'$unset': {'screw_torque_cfg': ''}})
        if s['has_pref']:
            await db.user_prefs.update_one({'user_id': {'$in': [uid, str(uid)]}}, {'$set': {'torque_wrench': s['pref']}})
        else:
            await db.user_prefs.update_one({'user_id': {'$in': [uid, str(uid)]}}, {'$unset': {'torque_wrench': ''}})
        print('restored')

asyncio.run(main(sys.argv[1]))
