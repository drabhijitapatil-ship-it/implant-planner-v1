/**
 * UI/UX plan item 3 — "What's next" card logic.
 * Exec: cd frontend && node -e "require('sucrase/register'); require('./tests/caseNextAction.test.ts')"
 */
import { getNextAction, phaseOfStatus } from '../utils/caseNextAction';

let pass = 0, fail = 0;
const eq = (a: any, b: any, label: string) => {
  const ok = JSON.stringify(a) === JSON.stringify(b);
  if (ok) { pass++; console.log('  ✓', label); }
  else { fail++; console.log('  ✗', label, '\n      got:', JSON.stringify(a), '\n      exp:', JSON.stringify(b)); }
};

const STU = { id: 'stu', role: 'student' };
const SUP = { id: 'sup', role: 'supervisor' };
const INC = { id: 'inc', role: 'implant_incharge' };
const NUR = { id: 'nur', role: 'nurse' };
const base = {
  student_id: 'stu', created_by_id: 'stu', student_name: 'Dr Student',
  supervisor_id: 'sup', supervisor_name: 'Dr Sup', implant_incharge_id: 'inc', implant_incharge_name: 'Dr Inc',
};
const c = (status: string, extra: any = {}) => ({ ...base, status, ...extra });

console.log('caseNextAction');

// phases
eq(phaseOfStatus('draft'), 1, 'draft is Phase 1');
eq(phaseOfStatus('phase1_approved'), 2, 'phase1_approved is Phase 2');
eq(phaseOfStatus('pending_stage2_surgical'), 3, 'stage 2 surgical is Phase 3');
eq(phaseOfStatus('pending_final_delivery'), 4, 'final delivery is Phase 4');
eq(phaseOfStatus('completed'), 5, 'completed is Phase 5');
eq(phaseOfStatus('cancelled'), null, 'cancelled has no phase');

// draft
eq(getNextAction(c('draft'), STU)!.target, 'draft', 'owner of a draft is sent to finish Phase 1');
eq(getNextAction(c('draft'), SUP)!.mine, false, 'supervisor does not act on a draft');
eq(getNextAction(c('draft'), SUP)!.waitingOn, ['Dr Student'], 'draft waits on the student');

// pending, dual approval
let a = getNextAction(c('pending_phase1'), SUP)!;
eq([a.mine, a.target, a.waitingOn], [true, 'approve', ['Dr Sup', 'Dr Inc']], 'supervisor must approve pending Phase 1');
eq(a.detail, 'Also waiting on Dr Inc.', 'supervisor told the In-Charge is also pending');
a = getNextAction(c('pending_phase1', { supervisor_phase1_approved: true }), SUP)!;
eq([a.mine, a.target, a.waitingOn], [false, null, ['Dr Inc']], 'after supervisor approves, it waits only on the In-Charge');
a = getNextAction(c('pending_phase1', { supervisor_phase1_approved: true }), INC)!;
eq([a.mine, a.target], [true, 'approve'], 'In-Charge still has to approve');
a = getNextAction(c('pending_phase1'), STU)!;
eq([a.mine, a.tone, a.detail], [false, 'waiting', 'With Dr Sup and Dr Inc.'], 'student sees who the case is waiting on');
eq(getNextAction(c('pending_phase2'), { id: 'other', role: 'implant_incharge' })!.mine, false, 'an In-Charge not named on the case is not asked to approve');
eq(getNextAction(c('pending_phase1', { supervisor_id: 'nur' }), NUR)!.mine, false, 'a nurse is never asked to approve');

// single sign-off phases
a = getNextAction(c('pending_stage2_surgical'), INC)!;
eq([a.mine, a.title], [true, 'Review and approve Phase 3'], 'Phase 3 approval goes to the named reviewer');
eq(getNextAction(c('pending_end_treatment'), SUP)!.title, 'Review and approve the request to end treatment', 'end-treatment request named');

// self-created by In-Charge with no supervisor
a = getNextAction({ status: 'pending_phase1', created_by_id: 'inc', created_by_role: 'implant_incharge', implant_incharge_id: 'inc', implant_incharge_name: 'Dr Inc' }, INC)!;
eq([a.mine, a.target], [true, 'approve'], 'In-Charge who created the case with no supervisor approves it');

// owner next steps
eq(getNextAction(c('phase1_approved'), STU)!.ctaLabel, 'Go to Phase 2', 'student is sent to Phase 2');
eq(getNextAction(c('phase2_approved'), STU)!.target, 'cta', 'student is sent to Phase 3');
eq(getNextAction(c('stage2_prosthetic_step1_approved'), STU)!.title, 'Record Phase 4 Step 2: final delivery', 'Phase 4 Step 2 named');
a = getNextAction(c('phase1_approved'), SUP)!;
eq([a.mine, a.title, a.detail], [false, 'Next: Phase 2: implant surgery', 'Waiting for Dr Student.'], 'supervisor sees it is with the student');

// rejection
a = getNextAction(c('rejected_phase2', { phase2_rejection_reason: 'Torque not recorded' }), STU)!;
eq([a.mine, a.title, a.detail, a.target], [true, 'Revise Phase 2 and resubmit', 'Reviewer: Torque not recorded', 'revision'], 'student told what to revise');
eq(getNextAction(c('rejected'), SUP)!.waitingOn, ['Dr Student'], 'reviewer sees it waits on the student');

// closed and other states
eq(getNextAction(c('completed'), STU)!.target, 'followup', 'completed case points to follow-up');
eq(getNextAction(c('cancelled'), STU)!.tone, 'blocked', 'cancelled case is closed');
eq(getNextAction(c('augmentation_in_progress'), STU)!.target, null, 'augmentation has no jump target');
eq(getNextAction(c('some_new_status'), STU), null, 'unknown status shows no card');
eq(getNextAction(null, STU), null, 'no case, no card');

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
