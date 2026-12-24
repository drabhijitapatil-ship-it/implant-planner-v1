// "What's next" card — top of the case screen (UX plan item 3).
//
// One glance answers: which phase the case is in, what has to happen next,
// who it is waiting on, and what is still missing. The primary button takes
// the user straight to the action (phase form, approval box, revision).
import React from "react";
import { Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { activeRevision } from "../utils/phaseRevision";
import { isAwaitingApproval, ownerCanEdit } from "../utils/phaseEdit";
import type { RevisionPhase } from "../utils/phaseRevision";

type Tone = "action" | "waiting" | "done" | "blocked";

export type NextStep = {
  phase: string;
  title: string;
  detail?: string;
  waitingOn?: string;
  tone: Tone;
  missing: { key: string; label: string }[];
  primary?: { label: string; route?: string; jump?: string; icon?: any };
  secondary?: { label: string; route?: string; jump?: string; icon?: any };
};

const PENDING: Record<string, { phase: RevisionPhase; label: string; slot: string }> = {
  pending_phase1: { phase: "phase1", label: "Phase 1 — Diagnosis & Planning", slot: "phase1" },
  pending_phase2: { phase: "phase2", label: "Phase 2 — Implant Surgery", slot: "phase2" },
  pending_stage2_surgical: { phase: "phase3", label: "Phase 3 — Healing & Second Stage", slot: "stage2_surgical" },
  pending_stage2_prosthetic: { phase: "phase4", label: "Phase 4 Step 1 — Prosthetic", slot: "stage2_prosthetic" },
  pending_final_delivery: { phase: "phase4_step2", label: "Phase 4 Step 2 — Final Restoration", slot: "final_delivery" },
};

const START: Record<string, { label: string; button: string; route: (id: string) => string }> = {
  phase1_approved: { label: "Phase 2 — Implant Surgery", button: "Start Phase 2", route: (id) => `/procedures/submit-phase2/${id}` },
  phase2_approved: { label: "Phase 3 — Healing & Second Stage", button: "Start Phase 3", route: (id) => `/procedures/submit-stage2-surgical/${id}` },
  stage2_surgical_approved: { label: "Phase 4 Step 1 — Prosthetic", button: "Start Phase 4", route: (id) => `/procedures/submit-stage2-prosthetic/${id}` },
  stage2_prosthetic_step1_approved: { label: "Phase 4 Step 2 — Final Restoration", button: "Start Phase 4 Step 2", route: (id) => `/procedures/submit-phase4-step2/${id}` },
};

const firstName = (n?: string) => (n || "").trim() || undefined;

/** Pure: what the current user should see as the next step on this case. */
export function computeNextStep(p: any, user: any, canApproveNow: boolean): NextStep | null {
  if (!p) return null;
  const id = String(p.id || p._id || "");
  const uid = user?.id || user?._id;
  const isOwner = !!uid && (uid === p.student_id || uid === p.created_by_id);
  const student = firstName(p.student_name) || "the student";
  const sup = firstName(p.supervisor_name) || "Supervisor";
  const inc = firstName(p.implant_incharge_name) || "Implant In-Charge";
  const status: string = p.status || "";

  if (status === "permanently_rejected") {
    return { phase: "Case closed", title: "Rejected permanently", detail: p.rejection_reason || undefined, tone: "blocked", missing: [] };
  }
  if (["completed", "treatment_ended"].includes(status)) {
    return { phase: "Treatment complete", title: "All phases are done", detail: "Follow-ups and survival reviews continue from this case.", tone: "done", missing: [] };
  }
  if (status === "augmentation_in_progress") {
    return { phase: "Pre-implant augmentation", title: "Augmentation in progress", detail: "Implant planning opens once the augmentation round is complete.", waitingOn: isOwner ? "You" : student, tone: isOwner ? "action" : "waiting", missing: [] };
  }
  if (status === "pending_end_treatment_supervisor" || status === "pending_end_treatment_incharge") {
    return { phase: "End of treatment", title: "End-of-treatment request awaiting approval", waitingOn: status.endsWith("supervisor") ? sup : inc, tone: "waiting", missing: [] };
  }

  // Sent back with consideration — the student revises the same phase.
  const rev = activeRevision(p);
  if (rev) {
    return {
      phase: rev.label,
      title: isOwner ? `Revise ${rev.label} and resubmit` : `${rev.label} sent back for revision`,
      detail: rev.reason ? `Reviewer: ${rev.reason}` : undefined,
      waitingOn: isOwner ? "You" : student,
      tone: isOwner ? "action" : "waiting",
      missing: [],
      primary: isOwner ? { label: `Revise ${rev.label}`, route: rev.route, icon: "create-outline" } : undefined,
    };
  }

  if (status === "draft" && p.needs_reschedule) {
    const last = (p.draft_reversions || []).slice(-1)[0] || {};
    return {
      phase: "Phase 1 — Diagnosis & Planning",
      title: isOwner ? "Returned to draft — pick a new date and resubmit" : "Case returned to draft",
      detail: `The surgery date ${last.procedure_date || ""} passed without the patient consent form and Phase 2. Phase 1 details are kept; after resubmission Phase 1 needs approval again.`,
      waitingOn: isOwner ? "You" : student,
      tone: "blocked",
      missing: [],
      primary: isOwner ? { label: "Edit & resubmit Phase 1", route: `/(tabs)/new-procedure?draftId=${id}`, icon: "create-outline" } : undefined,
    };
  }

  if (status === "draft") {
    return {
      phase: "Phase 1 — Diagnosis & Planning",
      title: isOwner ? "Finish Phase 1 and submit for approval" : "Phase 1 is still a draft",
      waitingOn: isOwner ? "You" : student,
      tone: isOwner ? "action" : "waiting",
      missing: [],
      primary: isOwner ? { label: "Continue Phase 1", route: `/(tabs)/new-procedure?draftId=${id}`, icon: "arrow-forward" } : undefined,
    };
  }

  const pend = PENDING[status];
  if (pend) {
    const supDone = !!p[`supervisor_${pend.slot}_approved`];
    const incDone = !!p[`implant_incharge_${pend.slot}_approved`];
    const waiting = [!supDone && sup, !incDone && inc].filter(Boolean).join(" and ") || "Reviewers";
    if (canApproveNow) {
      return {
        phase: pend.label,
        title: "Your review is needed",
        detail: supDone || incDone ? `${supDone ? sup : inc} has already approved.` : undefined,
        waitingOn: "You",
        tone: "action",
        missing: [],
        primary: { label: "Review & approve", jump: "approval", icon: "checkmark-done" },
      };
    }
    const canEditPhase = isOwner && isAwaitingApproval(p, pend.phase) && ownerCanEdit(p, user, pend.phase);
    return {
      phase: pend.label,
      title: "Submitted — awaiting approval",
      detail: supDone || incDone ? `${supDone ? sup : inc} has approved; one approval left.` : "Both reviewers still to approve.",
      waitingOn: waiting,
      tone: "waiting",
      missing: [],
      secondary: canEditPhase ? { label: "Edit submission", jump: `edit:${pend.phase}`, icon: "create-outline" } : undefined,
    };
  }

  const start = START[status];
  if (start) {
    const missing: { key: string; label: string }[] = [];
    if (status === "phase1_approved") {
      if (!p.patient_consent_form) missing.push({ key: "consent", label: "Patient consent form" });
      if (!p.phase2_preop_completed_at) missing.push({ key: "preop", label: "Pre-surgical checklist" });
    }
    return {
      phase: start.label,
      title: isOwner ? `Ready to start ${start.label.split(" — ")[0]}` : `Waiting for ${student} to start ${start.label.split(" — ")[0]}`,
      waitingOn: isOwner ? "You" : status === "phase1_approved" && !p.patient_consent_form ? `${student} / Nurse` : student,
      tone: isOwner ? "action" : "waiting",
      missing,
      primary: isOwner ? { label: start.button, route: start.route(id), icon: "play-circle-outline" } : undefined,
    };
  }
  return null;
}

const TONE: Record<Tone, { bg: string; border: string; accent: string; icon: any }> = {
  action: { bg: "#E3F2FD", border: "#1565C0", accent: "#0D47A1", icon: "flash" },
  waiting: { bg: "#FFF8E1", border: "#F9A825", accent: "#8D6E00", icon: "hourglass-outline" },
  done: { bg: "#E8F5E9", border: "#2E7D32", accent: "#1B5E20", icon: "checkmark-circle" },
  blocked: { bg: "#FFEBEE", border: "#C62828", accent: "#B71C1C", icon: "close-circle" },
};

export default function WhatsNextCard({
  procedure,
  user,
  canApproveNow,
  onJump,
}: {
  procedure: any;
  user: any;
  canApproveNow: boolean;
  /** Scroll / open targets inside the case screen: "approval", "consent", "preop", "edit:<phase>". */
  onJump: (key: string) => void;
}) {
  const router = useRouter();
  const step = computeNextStep(procedure, user, canApproveNow);
  if (!step) return null;
  const t = TONE[step.tone];
  const go = (a?: { route?: string; jump?: string }) => {
    if (!a) return;
    if (a.route) router.push(a.route as any);
    else if (a.jump) onJump(a.jump);
  };

  return (
    <View
      testID="whats-next-card"
      accessibilityRole="summary"
      style={{
        marginHorizontal: 12,
        marginTop: 8,
        marginBottom: 6,
        padding: 14,
        borderRadius: 14,
        backgroundColor: t.bg,
        borderLeftWidth: 5,
        borderLeftColor: t.border,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 4 }}>
        <Ionicons name={t.icon} size={16} color={t.accent} />
        <Text style={{ marginLeft: 6, fontSize: 12, fontWeight: "800", color: t.accent, letterSpacing: 0.4, textTransform: "uppercase" }}>
          What's next
        </Text>
        <Text style={{ marginLeft: "auto", fontSize: 12, color: "#546E7A", flexShrink: 1 }} numberOfLines={1}>
          {step.phase}
        </Text>
      </View>
      <Text style={{ fontSize: 16, fontWeight: "800", color: "#1A237E" }} testID="whats-next-title">
        {step.title}
      </Text>
      {!!step.detail && (
        <Text style={{ fontSize: 13, color: "#37474F", marginTop: 3 }} numberOfLines={3}>
          {step.detail}
        </Text>
      )}
      {!!step.waitingOn && (
        <Text style={{ fontSize: 13, color: "#455A64", marginTop: 6 }} testID="whats-next-waiting">
          Waiting on: <Text style={{ fontWeight: "800", color: "#263238" }}>{step.waitingOn}</Text>
        </Text>
      )}
      {step.missing.length > 0 && (
        <View style={{ marginTop: 8 }} testID="whats-next-missing">
          <Text style={{ fontSize: 12, fontWeight: "700", color: "#B71C1C", marginBottom: 2 }}>
            Still missing ({step.missing.length})
          </Text>
          {step.missing.map((m) => (
            <TouchableOpacity
              key={m.key}
              onPress={() => onJump(m.key)}
              accessibilityRole="button"
              accessibilityLabel={`${m.label} — missing. Tap to go there`}
              hitSlop={6}
              style={{ flexDirection: "row", alignItems: "center", paddingVertical: 4 }}
              testID={`whats-next-missing-${m.key}`}
            >
              <Ionicons name="alert-circle-outline" size={15} color="#C62828" />
              <Text style={{ marginLeft: 6, fontSize: 13.5, color: "#C62828", fontWeight: "600", textDecorationLine: "underline" }}>
                {m.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      )}
      {(step.primary || step.secondary) && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10 }}>
          {step.primary && (
            <TouchableOpacity
              onPress={() => go(step.primary)}
              accessibilityRole="button"
              accessibilityLabel={step.primary.label}
              testID="whats-next-primary"
              style={{ flexDirection: "row", alignItems: "center", backgroundColor: t.border, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 10 }}
            >
              {step.primary.icon && <Ionicons name={step.primary.icon} size={17} color="#FFF" />}
              <Text style={{ color: "#FFF", fontWeight: "800", fontSize: 14, marginLeft: step.primary.icon ? 6 : 0 }}>{step.primary.label}</Text>
            </TouchableOpacity>
          )}
          {step.secondary && (
            <TouchableOpacity
              onPress={() => go(step.secondary)}
              accessibilityRole="button"
              accessibilityLabel={step.secondary.label}
              testID="whats-next-secondary"
              style={{ flexDirection: "row", alignItems: "center", borderWidth: 1.5, borderColor: t.border, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 9 }}
            >
              {step.secondary.icon && <Ionicons name={step.secondary.icon} size={16} color={t.accent} />}
              <Text style={{ color: t.accent, fontWeight: "700", fontSize: 14, marginLeft: step.secondary.icon ? 6 : 0 }}>{step.secondary.label}</Text>
            </TouchableOpacity>
          )}
        </View>
      )}
    </View>
  );
}
