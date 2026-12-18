// Editing a submitted phase until BOTH reviewers approve it
// (mirrors backend/phase_edit.py).
//
// While a phase is pending approval:
//  - the case owner can reopen the phase form and save changes (any partial
//    approval is withdrawn server-side and both reviewers are asked to review);
//  - the Supervisor / Implant In-Charge can edit the remark they left.
import api from "./api";
import { REVISION_PHASES, RevisionPhase } from "./phaseRevision";

type Slot = { pending: string; slot: string; notes: string };

export const EDIT_SLOTS: Record<RevisionPhase, Slot> = {
  phase1: { pending: "pending_phase1", slot: "phase1", notes: "phase1" },
  phase2: { pending: "pending_phase2", slot: "phase2", notes: "phase2" },
  phase3: { pending: "pending_stage2_surgical", slot: "stage2_surgical", notes: "phase3" },
  phase4: { pending: "pending_stage2_prosthetic", slot: "stage2_prosthetic", notes: "phase4_step1" },
  phase4_step2: { pending: "pending_final_delivery", slot: "final_delivery", notes: "phase4_step2" },
};

export function phaseLabel(phase: RevisionPhase): string {
  return REVISION_PHASES[phase].label;
}

/** Submitted and still waiting for at least one of the two approvals. */
export function isAwaitingApproval(proc: any, phase: RevisionPhase): boolean {
  const cfg = EDIT_SLOTS[phase];
  if (!proc || proc.status !== cfg.pending) return false;
  return !(proc[`supervisor_${cfg.slot}_approved`] && proc[`implant_incharge_${cfg.slot}_approved`]);
}

export function isCaseOwner(proc: any, user: any): boolean {
  const uid = user?.id || user?._id;
  return !!uid && (proc?.student_id === uid || proc?.created_by_id === uid);
}

/** The owner can reopen the form. Phases 2-4 reopen from the copy of the form
 *  saved at submission; cases submitted before that copy existed can't be
 *  reopened safely (the form would start blank). */
export function ownerCanEdit(proc: any, user: any, phase: RevisionPhase): boolean {
  if (!isAwaitingApproval(proc, phase) || !isCaseOwner(proc, user)) return false;
  if (phase === "phase1") return true;
  return !!proc?.form_snapshots?.[phase]?.data;
}

/** Reviewer seats on this case the user holds. */
export function myReviewerSeats(proc: any, user: any): ("supervisor" | "incharge")[] {
  const uid = user?.id || user?._id;
  if (!uid) return [];
  const seats: ("supervisor" | "incharge")[] = [];
  if (proc?.supervisor_id === uid) seats.push("supervisor");
  if (proc?.implant_incharge_id === uid) seats.push("incharge");
  return seats;
}

export function remarkField(phase: RevisionPhase, seat: "supervisor" | "incharge"): string {
  return `${EDIT_SLOTS[phase].notes}_${seat}_notes`;
}

/** Has this reviewer already acted on the phase (approved it or left a remark)? */
export function reviewerHasRemarkOrApproval(proc: any, phase: RevisionPhase, seat: "supervisor" | "incharge"): boolean {
  const slot = EDIT_SLOTS[phase].slot;
  const flag = seat === "supervisor" ? `supervisor_${slot}_approved` : `implant_incharge_${slot}_approved`;
  return !!proc?.[flag] || !!proc?.[remarkField(phase, seat)];
}

export async function saveRemark(procedureId: string, phase: RevisionPhase, comment: string) {
  return api.put(`/procedures/${procedureId}/phase-remark`, { phase, comment });
}
