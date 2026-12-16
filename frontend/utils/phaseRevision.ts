/**
 * Reject with Consideration — per-phase revision rounds (mirrors
 * backend/phase_revision.py). The case stays at the rejected phase; that
 * phase re-opens for the student with the reviewer's comment and a
 * mandatory "corrective action" response on resubmission.
 */
import api from "./api";

export type RevisionPhase = "phase1" | "phase2" | "phase3" | "phase4" | "phase4_step2";

type Cfg = {
  label: string;
  reopenStatus: string;
  reason: string;
  type: string;
  by: string;
  at: string;
  route: (id: string) => string;
};

export const REVISION_PHASES: Record<RevisionPhase, Cfg> = {
  phase1: {
    label: "Phase 1", reopenStatus: "rejected_phase1",
    reason: "rejection_reason", type: "rejection_type", by: "rejected_by", at: "rejected_at",
    route: (id) => `/(tabs)/new-procedure?draftId=${id}`,
  },
  phase2: {
    label: "Phase 2", reopenStatus: "phase1_approved",
    reason: "phase2_rejection_reason", type: "phase2_rejection_type", by: "phase2_rejected_by", at: "phase2_rejected_at",
    route: (id) => `/procedures/submit-phase2/${id}`,
  },
  phase3: {
    label: "Phase 3", reopenStatus: "phase2_approved",
    reason: "stage2_surgical_rejection_reason", type: "stage2_surgical_rejection_type",
    by: "stage2_surgical_rejected_by", at: "stage2_surgical_rejected_at",
    route: (id) => `/procedures/submit-stage2-surgical/${id}`,
  },
  phase4: {
    label: "Phase 4 Step 1", reopenStatus: "stage2_surgical_approved",
    reason: "stage2_prosthetic_rejection_reason", type: "stage2_prosthetic_rejection_type",
    by: "stage2_prosthetic_rejected_by", at: "stage2_prosthetic_rejected_at",
    route: (id) => `/procedures/submit-stage2-prosthetic/${id}`,
  },
  phase4_step2: {
    label: "Phase 4 Step 2", reopenStatus: "stage2_prosthetic_step1_approved",
    reason: "phase4_step2_rejection_reason", type: "phase4_step2_rejection_type",
    by: "phase4_step2_rejected_by", at: "phase4_step2_rejected_at",
    route: (id) => `/procedures/submit-phase4-step2/${id}`,
  },
};

export type ActiveRevision = {
  phase: RevisionPhase;
  label: string;
  reason: string;
  by: string;
  at?: string | null;
  route: string;
};

/** The open Reject-with-Consideration round on this case (any phase), or null. */
export function activeRevision(proc: any, onlyPhase?: RevisionPhase): ActiveRevision | null {
  if (!proc) return null;
  const phase = proc.rejected_phase as RevisionPhase;
  const cfg = REVISION_PHASES[phase];
  if (!cfg || (onlyPhase && phase !== onlyPhase)) return null;
  if (proc[cfg.type] !== "reconsider" || proc.status !== cfg.reopenStatus) return null;
  const id = String(proc.id || proc._id || "");
  return {
    phase,
    label: cfg.label,
    reason: proc[cfg.reason] || "",
    by: proc[cfg.by] || "",
    at: proc[cfg.at] || null,
    route: cfg.route(id),
  };
}

/** Server-side copy of the submitted form, used to re-open a sent-back phase. */
export async function saveFormSnapshot(
  procedureId: string,
  phase: Exclude<RevisionPhase, "phase1">,
  data: Record<string, any>,
): Promise<void> {
  try {
    await api.put(`/procedures/${procedureId}/form-snapshot/${phase}`, { data });
  } catch {
    // Best effort — never block a submission on the snapshot.
  }
}

export function serverFormSnapshot(proc: any, phase: Exclude<RevisionPhase, "phase1">): Record<string, any> | null {
  const snap = proc?.form_snapshots?.[phase]?.data;
  return snap && typeof snap === "object" ? snap : null;
}
