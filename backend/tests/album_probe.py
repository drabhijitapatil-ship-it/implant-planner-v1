import os, requests, sys
from pymongo import MongoClient
from dotenv import load_dotenv
load_dotenv('/app/backend/.env')
db = MongoClient(os.environ['MONGO_URL'])[os.environ['DB_NAME']]
users = {u['username'] if 'username' in u else u.get('email'): u for u in db.users.find({}, {'name':1,'role':1,'username':1,'email':1})}
g = db.users.find_one({'name': {'$regex': 'Gaurav', '$options': 'i'}}, {'_id':1,'name':1,'role':1})
p = db.users.find_one({'name': {'$regex': 'Paresh', '$options': 'i'}}, {'_id':1,'name':1,'role':1})
a = db.users.find_one({'name': {'$regex': 'Abhijit', '$options': 'i'}}, {'_id':1,'name':1,'role':1})
print(g, p, a)
for proc in db.procedures.find({'student_id': {'$in': [g['_id'], str(g['_id'])]}}, {'patient_name':1,'supervisor_id':1,'implant_incharge_id':1,'phase4_signed_off':1,'status':1}).limit(40):
    n_alb = db.photo_albums.count_documents({'procedure_id': str(proc['_id'])})
    n_ph = db.case_photos.count_documents({'procedure_id': str(proc['_id']), 'status': 'active'})
    print(proc['_id'], proc.get('patient_name'), 'sup', proc.get('supervisor_id'), 'inc', proc.get('implant_incharge_id'), proc.get('status'), 'albums', n_alb, 'photos', n_ph)
print('target album', db.photo_albums.find_one({'_id': __import__('bson').ObjectId('6af34c59cad4988398a21930')}, {'procedure_id':1,'status':1,'layout':1,'approved_at':1}))
pr = db.procedures.find_one({'_id': __import__('bson').ObjectId('6ae96f60ca794ea79e16a220')}, {'student_id':1,'supervisor_id':1,'implant_incharge_id':1,'patient_name':1})
print('target proc', pr)
