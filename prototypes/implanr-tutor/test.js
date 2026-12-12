const fs=require('fs');
eval(fs.readFileSync(__dirname+'/src/data.js','utf8')+';globalThis.CASES=CASES;globalThis.RULEBOOK=RULEBOOK;');
const R=require('./src/rules.js');
const lib=JSON.parse(fs.readFileSync(__dirname+'/src/lib.json','utf8'));
const C=id=>CASES.find(c=>c.id===id);
const tests=[
 ['T1 C1 P1 5.0x10',1,'C1',{system:'UFII',diameter:5,length:10,prosthesis:'screw_abutment_level',augmentation:'none',timing:'late',loading_plan:'conventional',soft_tissue_plan:'none'}],
 ['T2 C1 P1 5.0x8.5 + FGG',1,'C1',{system:'UFII',diameter:5,length:8.5,prosthesis:'screw_abutment_level',augmentation:'none',timing:'late',loading_plan:'conventional',soft_tissue_plan:'fgg_km'}],
 ['T3 C2 P1 4.0x11.5 immediate load',1,'C2',{system:'UFII',diameter:4,length:11.5,prosthesis:'screw_abutment_level',augmentation:'none',timing:'late',loading_plan:'immediate',soft_tissue_plan:'none'}],
 ['T4 C3 P1 5.0x10',1,'C3',{system:'UFII',diameter:5,length:10,prosthesis:'screw_abutment_level',augmentation:'none',timing:'late',loading_plan:'conventional',soft_tissue_plan:'none'}],
 ['T5 C4 P1 4.0x10',1,'C4',{system:'UFII',diameter:4,length:10,prosthesis:'cement',augmentation:'none',timing:'late',loading_plan:'conventional',soft_tissue_plan:'none'}],
 ['T6 C2 P2 immediate, no GBR, multi',2,'C2',{loading:'immediate',contour_gbr:'no',antibiotic:'multi_day',smoking_advice:'no'}],
 ['T7 C3 P2 conventional, single, no advice',2,'C3',{loading:'conventional',contour_gbr:'no',antibiotic:'single_preop',smoking_advice:'no'}],
 ['T8 C4 P3 load now',3,'C4',{proceed:'load_now',soft_tissue:'none'}],
 ['T9 C2 P3 load now none',3,'C2',{proceed:'load_now',soft_tissue:'none'}],
 ['T10 C1 P4 cement 35deg convex',4,'C1',{retention:'cement',torque_ncm:30,retorque:'no',emergence_angle_deg:35,profile:'convex',abutment_height_mm:1,cement_protocol:'no',baseline:'no'}],
 ['T11 C1 P4 good + torque add',4,'C1',{retention:'screw_implant_level',torque_ncm:30,retorque:'yes',emergence_angle_deg:25,profile:'concave',abutment_height_mm:2.5,cement_protocol:'no',baseline:'yes'}],
 ['T12 C1 P5 health',5,'C1',{diagnosis:'health',management:'spc_only',recall_months:6,risk_plan:'no'}],
 ['T13 C2 P5 student says health',5,'C2',{diagnosis:'health',management:'spc_only',recall_months:12,risk_plan:'no'}],
 ['T14 C3 P5 PI surgical',5,'C3',{diagnosis:'peri_implantitis',management:'surgical_now',recall_months:3,risk_plan:'yes'}],
 ['T15 C4 P5 mucositis',5,'C4',{diagnosis:'mucositis',management:'ohi_pmpr',recall_months:3,risk_plan:'yes'}],
];
for (const [name,ph,cid,d] of tests){
  const c=C(cid); let add=c.additional.slice();
  if(name.startsWith('T11')) add.push({phase:4,key:'manufacturer_torque_ncm',value:'30'});
  const res=R.evaluate(ph,c,d,RULEBOOK,lib,add);
  console.log('\n==',name,JSON.stringify(R.summarise(res)));
  res.filter(r=>r.status!=='na').forEach(r=>console.log(' ',r.rule_id,r.status,r.severity,'|',r.value,'|',r.detail));
}
