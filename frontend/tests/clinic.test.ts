// Run: node -e "require('sucrase/register'); require('./tests/clinic.test.ts')"
import { asAppUser, appRole, clinicRoleLabel, isClinic, serverTerm, setClinicMode, term, tt } from '../utils/clinic';
let pass = 0, fail = 0;
const eq = (a: any, b: any, m: string) => { if (JSON.stringify(a) === JSON.stringify(b)) pass++; else { fail++; console.log('FAIL', m, '\n   got', a, '\n  want', b); } };

// College accounts: nothing changes
const stu = { role: 'student', org_type: 'college' };
eq(asAppUser(stu), stu, 'college user is untouched');
eq(term('Supervisor + Implant In-Charge approval for the student'), 'Supervisor + Implant In-Charge approval for the student', 'college words are untouched');
eq(serverTerm('Awaiting Implant In-Charge'), 'Awaiting Implant In-Charge', 'college messages are untouched');
eq(clinicRoleLabel('nurse'), null, 'college roles have no clinic label');

// Roles
eq(asAppUser({ role: 'chief_dentist', org_type: 'clinic' } as any), { role: 'implant_incharge', org_type: 'clinic', staff_role: 'chief_dentist' }, 'chief dentist');
eq(isClinic(), true, 'clinic wording is on');
eq((asAppUser({ role: 'dentist' } as any) as any).role, 'supervisor', 'older server without org_type still works');
eq(isClinic(), true, '... and is recognised as a clinic');
const once = asAppUser({ role: 'dental_assistant', org_type: 'clinic' } as any) as any;
eq(asAppUser(once), once, 'applying it twice changes nothing');
eq([once.role, clinicRoleLabel(once.role), appRole('dentist'), appRole('student'), appRole(null)], ['nurse', 'Dental Assistant', 'supervisor', 'student', ''], 'role helpers');
asAppUser({ role: 'administrator', org_type: 'clinic' } as any); eq(isClinic(), true, 'clinic administrator gets clinic wording');

// Words
for (const [a, b] of [
  ['Implant In-Charge', 'Chief Dentist'], ['Implant Incharge:', 'Chief Dentist:'], ['Supervisor', 'Dentist'], ['Supervisors', 'Dentists'], ['STUDENT', 'TREATING DENTIST'],
  ['Students', 'Treating dentists'], ["Student's Notes", "Treating dentist's Notes"], ['the supervisor', 'the dentist'], ['Nurses cannot access', 'Dental assistants cannot access'],
  ['Please select an implant in-charge.', 'Please select a chief dentist.'], ['Supervising Faculty', 'Supervising Dentists'], ['your department', 'your clinic'],
  ['Name of Postgraduate Student', 'Name of Treating Dentist'], ['Awaiting Supervisor', 'Awaiting Dentist'], ['in charge of the case', 'in charge of the case'],
  ['Implant placement', 'Implant placement'], ['Studentized residual', 'Studentized residual'],
] as const) eq(term(a), b, `term: ${a}`);
const name = 'Student Supervisor Desai';
eq(tt`Supervisor: ${name}, ${2} students`, `Dentist: ${name}, 2 treating dentists`, 'names in templates are never changed');
eq(serverTerm(`You have been assigned as Instructor for a new procedure by Dr A for patient ${name}`), `You have been assigned as Dentist for a new procedure by Dr A for patient ${name}`, 'server message keeps the patient name');
eq(serverTerm('Only the Implant In-Charge can change this'), 'Only the Chief Dentist can change this', 'server error');

// Signing out returns to college wording
asAppUser(null); eq([isClinic(), term('Supervisor')], [false, 'Supervisor'], 'sign-out resets the wording');
setClinicMode(false);
console.log(`clinic: ${pass} passed, ${fail} failed`); if (fail) process.exit(1);
