/**
 * "What's next" for a case (UI/UX plan item 3).
 *
 * Pure function: given the case and the person looking at it, says which phase
 * the case is in, what has to happen next, who it is waiting on, and whether
 * the viewer is the one who has to act. The case screen turns `target` into a
 * scroll to the existing control (submit button or approval card), so every
 * gate that control already applies (consent, survival review, augmentation)
 * stays in force.
 */

import { term } from './clinic';
export type NextActionTarget = 'approve' | 'cta' | 'draft' | 'revision' | 'followup' | null;
export type NextActionTone = 'action' | 'waiting' | 'done' | 'blocked';

export interface NextAction {
  phase: number | null; // 1-5, null when closed
  phaseLabel: string;
  title: string;
  detail?: string;
  waitingOn: string[]; // names (or roles) the case is waiting on
  mine: boolean; // the viewer is the one who has to act
  tone: NextActionTone;
  target: NextActionTarget;
  ctaLabel?: string;
}

export const PHASE_NAMES: Record<number, string> = {
  1: 'Diagnosis & Treatment Planning',
  2: 'Implant Surgery',
  3: 'Healing & Second Stage',
  4: 'Prosthetic Rehabilitation',
  5: 'Follow-up & Maintenance',
};

const idOf = (v: any): string =>
  v && typeof v === 'object' ? String(v._id || v.id || '') : String(v || '');

export function phaseOfStatus(status: string): number | null {
  if (['draft', 'pending_phase1', 'rejected', 'rejected_phase1', 'augmentation_in_progress'].includes(status)) return 1;
  if (['phase1_approved', 'pending_phase2', 'rejected_phase2'].includes(status)) return 2;
  if (['phase2_approved', 'pending_stage2_surgical', 'rejected_stage2_surgical', 'stage2_surgical_rejected'].includes(status)) return 3;
  if (
    [
      'stage2_surgical_approved', 'pending_stage2_prosthetic', 'pending_phase4_step1', 'phase4_step1_approved',
      'stage2_prosthetic_step1_approved', 'pending_phase4_step2', 'pending_final_delivery', 'rejected_phase4_step1',
      'rejected_phase4_step2', 'stage2_prosthetic_rejected',
    ].includes(status)
  ) return 4;
  if (status === 'completed') return 5;
  return null;
}

// Phases where the supervisor and the In-Charge each approve separately.
const DUAL_FLAGS: Record<string, [string, string]> = {
  pending_phase1: ['supervisor_phase1_approved', 'implant_incharge_phase1_approved'],
  pending_phase2: ['supervisor_phase2_approved', 'implant_incharge_phase2_approved'],
};

const PENDING = new Set([
  'pending_phase1', 'pending_phase2', 'pending_stage2_surgical', 'pending_stage2_prosthetic',
  'pending_final_delivery', 'pending_end_treatment',
]);

const OWNER_NEXT: Record<string, { title: string; cta: string }> = {
  phase1_approved: { title: 'Record Phase 2: implant surgery', cta: 'Go to Phase 2' },
  phase2_approved: { title: 'Record Phase 3: healing and second stage', cta: 'Go to Phase 3' },
  stage2_surgical_approved: { title: 'Record Phase 4 Step 1: prosthetic planning', cta: 'Go to Phase 4' },
  stage2_prosthetic_step1_approved: { title: 'Record Phase 4 Step 2: final delivery', cta: 'Go to Phase 4 Step 2' },
};

const REJECTED = new Set([
  'rejected', 'rejected_phase1', 'rejected_phase2', 'rejected_stage2_surgical', 'stage2_surgical_rejected',
  'rejected_phase4_step1', 'rejected_phase4_step2', 'stage2_prosthetic_rejected',
]);

function approverState(p: any, uid: string) {
  const supId = idOf(p.supervisor_id);
  const incId = idOf(p.implant_incharge_id);
  const creator = idOf(p.created_by_id);
  const selfCreated =
    ['implant_incharge', 'chief_dentist'].includes(p.created_by_role) && creator === uid && (!supId || supId === uid);
  const flags = DUAL_FLAGS[p.status];
  const supDone = flags ? !!p[flags[0]] : false;
  const incDone = flags ? !!p[flags[1]] : false;
  const supName = p.supervisor_name || term('the supervisor');
  const incName = p.implant_incharge_name || term('the Implant In-Charge');
  const waiting: string[] = [];
  if (flags) {
    if (!supDone && supId) waiting.push(supName);
    if (!incDone && incId) waiting.push(incName);
    if (!waiting.length && selfCreated) waiting.push(p.created_by_name || incName);
  } else {
    // Single sign-off phases are approved by either named reviewer.
    if (supId) waiting.push(supName);
    if (incId && incId !== supId) waiting.push(incName);
  }
  let mine = false;
  if (uid) {
    const isSup = supId === uid;
    const isInc = incId === uid;
    if (!flags) mine = isSup || isInc || selfCreated;
    else if (selfCreated || (isSup && isInc)) mine = !(supDone && incDone);
    else mine = (isSup && !supDone) || (isInc && !incDone);
  }
  return { waiting, mine };
}

export function getNextAction(p: any, viewer: { id?: string | null; role?: string | null } | null): NextAction | null {
  if (!p || !p.status) return null;
  const status: string = p.status;
  const uid = String(viewer?.id || '');
  const role = viewer?.role || '';
  const isOwner = !!uid && (uid === idOf(p.student_id) || uid === idOf(p.created_by_id));
  const owner = p.student_name || p.created_by_name || 'the treating clinician';
  const phase = phaseOfStatus(status);
  const phaseLabel = phase ? `Phase ${phase} · ${PHASE_NAMES[phase]}` : 'Case closed';
  const base = { phase, phaseLabel };

  if (status === 'draft') {
    return isOwner
      ? { ...base, title: 'Finish Phase 1 and send it for approval', waitingOn: [], mine: true, tone: 'action', target: 'draft', ctaLabel: 'Continue Phase 1' }
      : { ...base, title: `Draft: waiting for ${owner} to finish Phase 1`, waitingOn: [owner], mine: false, tone: 'waiting', target: null };
  }

  if (PENDING.has(status)) {
    const { waiting, mine } = approverState(p, uid);
    const what = status === 'pending_end_treatment' ? 'the request to end treatment' : `Phase ${phase ?? ''}`.trim();
    if (mine && role !== 'student' && role !== 'nurse') {
      const own = new Set<string>();
      if (idOf(p.supervisor_id) === uid) own.add(p.supervisor_name || term('the supervisor'));
      if (idOf(p.implant_incharge_id) === uid) own.add(p.implant_incharge_name || term('the Implant In-Charge'));
      const others = waiting.filter((n) => !own.has(n));
      return {
        ...base,
        title: `Review and approve ${what}`,
        detail: others.length ? `Also waiting on ${others.join(' and ')}.` : undefined,
        waitingOn: waiting,
        mine: true,
        tone: 'action',
        target: 'approve',
        ctaLabel: 'Go to approval',
      };
    }
    return {
      ...base,
      title: `Waiting for approval of ${what}`,
      detail: waiting.length ? `With ${waiting.join(' and ')}.` : undefined,
      waitingOn: waiting,
      mine: false,
      tone: 'waiting',
      target: null,
    };
  }

  if (OWNER_NEXT[status]) {
    const n = OWNER_NEXT[status];
    return isOwner
      ? { ...base, title: n.title, waitingOn: [], mine: true, tone: 'action', target: 'cta', ctaLabel: n.cta }
      : { ...base, title: `${n.title.replace(/^Record/, 'Next:')}`, detail: `Waiting for ${owner}.`, waitingOn: [owner], mine: false, tone: 'waiting', target: null };
  }

  if (REJECTED.has(status)) {
    const reason =
      p.rejection_reason || p.phase2_rejection_reason || p.stage2_surgical_rejection_reason || p.stage2_prosthetic_rejection_reason;
    return isOwner
      ? { ...base, title: `Revise Phase ${phase ?? ''} and resubmit`.replace('  ', ' '), detail: reason ? `Reviewer: ${reason}` : 'See the reviewer’s remarks below.', waitingOn: [], mine: true, tone: 'action', target: 'revision', ctaLabel: 'See remarks' }
      : { ...base, title: `Sent back for revision`, detail: `Waiting for ${owner} to revise and resubmit.`, waitingOn: [owner], mine: false, tone: 'waiting', target: 'revision' };
  }

  if (status === 'augmentation_in_progress') {
    return { ...base, title: 'Pre-implant augmentation in progress', detail: 'Phase 2 opens once the augmentation review is approved.', waitingOn: [], mine: isOwner, tone: 'waiting', target: null };
  }
  if (status === 'completed') {
    return { ...base, title: 'Treatment complete: follow-up and maintenance', detail: 'Record recall visits from the follow-up section.', waitingOn: [], mine: isOwner, tone: 'done', target: 'followup', ctaLabel: 'Go to follow-up' };
  }
  if (status === 'permanently_rejected') {
    return { ...base, title: 'Case permanently rejected', waitingOn: [], mine: false, tone: 'blocked', target: 'revision', ctaLabel: 'See reason' };
  }
  if (status === 'cancelled' || status === 'treatment_ended') {
    return { ...base, title: status === 'cancelled' ? 'Case cancelled' : 'Treatment ended', waitingOn: [], mine: false, tone: 'blocked', target: null };
  }
  return null;
}
