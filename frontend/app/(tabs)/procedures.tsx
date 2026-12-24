import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  TextInput,
  Alert,
  Modal,
  LayoutAnimation,
  useWindowDimensions,
  UIManager,
  Platform,
} from "react-native";
import ScrollView from "@/components/KeyboardAwareScrollView";
import { Ionicons } from "@expo/vector-icons";
import api from "../../utils/api";
import { useRouter, useLocalSearchParams, useFocusEffect } from "expo-router";
import { format } from "date-fns";
import { STATUS_LABELS, getStatusMeta } from "../../constants/statusMeta";
import { THEME } from "../../constants/theme";
import { useAuth } from "../../contexts/AuthContext";
import CaseSubmissionStatus from "../../components/CaseSubmissionStatus";
import { activeRevision } from "../../utils/phaseRevision";
import NurseCasesScreen from "../../components/NurseCasesScreen";
import ShareToForumModal from "../../components/ShareToForumModal";
import RescheduleModal from "../../components/RescheduleModal";
import CancelCaseModal from "../../components/CancelCaseModal";
import TransferCaseModal from "../../components/TransferCaseModal";
import ReferredCaseAssignModal from "../../components/ReferredCaseAssignModal";
import SafeDeleteModal from "../../components/SafeDeleteModal";
import CaseRiskPills from '../../components/CaseRiskPills';
import { TAB_BAR_CLEARANCE } from "../../constants/tabBar";
import { useScrollTopOnTabPress } from "@/hooks/useScrollTopOnTabPress";
import { PROCEDURE_TYPES } from "../../constants/checklist";
import { normalizeProcedureType } from "../../constants/sitePlan";


export default function ProceduresScreen() {
  const { user } = useAuth();
  // Nurses get a simplified Pending/Completed/All flow driven by consent-upload status.
  if (user?.role === "nurse") {
    return <NurseCasesScreen />;
  }
  return <DefaultProceduresScreen />;
}

const getStatusBadgeStyle = (status: string) => {
  const meta = getStatusMeta(status);
  return {
    bg: meta.solidBg,
    text: meta.solidFg,
    icon: meta.icon as any,
  };
};

const PENDING_STATUSES = new Set([
  "pending_phase1",
  "pending_phase2",
  "pending_stage2_surgical",
  "pending_phase4_step1",
  "pending_phase4_step2",
]);
const IN_PROGRESS_STATUSES = new Set([
  ...PENDING_STATUSES,
  "phase1_approved",
  "phase2_approved",
  "stage2_surgical_approved",
  "phase4_step1_approved",
]);
const REJECTED_STATUSES = new Set([
  "rejected_phase1",
  "rejected_phase2",
  "rejected_stage2_surgical",
  "rejected_phase4_step1",
  "rejected_phase4_step2",
]);

export const PHASE_OPTIONS = [
  { key: "all", label: "All Phases" },
  { key: "1", label: "Phase 1" },
  { key: "2", label: "Phase 2" },
  { key: "3", label: "Phase 3" },
  { key: "4", label: "Phase 4" },
  { key: "augmentation", label: "Augmentation" },
  { key: "follow_up", label: "Follow-up" },
];

const procTypeOf = (p: any): string =>
  normalizeProcedureType(p?.implant_procedure_type || "");

export const isNeedsMyAction = (p: any, user: any): boolean => {
  if (!user || !p) return false;
  const role = user.role;
  const uid = user.id || user._id;
  const s = p.status || "";

  if (role === "supervisor") {
    // Only cases this supervisor is named on (they're the ones they can approve).
    const isAssigned = p.supervisor_id === uid || p.created_by_id === uid;
    if (!isAssigned) return false;
    return (
      s === "pending_phase1" ||
      s === "pending_phase2" ||
      s === "pending_stage2_surgical" ||
      s === "pending_phase4_step1" ||
      s === "pending_phase4_step2" ||
      s === "pending_stage2_prosthetic" ||
      s.startsWith("pending_") ||
      p.transfer_request?.status === "pending_supervisor" ||
      p.active_referral?.status === "pending_supervisor"
    );
  }

  if (role === "implant_incharge") {
    // Referral waiting for a department In-Charge to assign it — any In-Charge
    // of that department can act on it.
    if (p.active_referral?.status === "pending_assignment") return true;
    // Approvals: only cases where this In-Charge is the named In-Charge (or
    // named supervisor). Others can still open/edit, but can't approve.
    const isNamed = p.implant_incharge_id === uid || p.supervisor_id === uid;
    if (!isNamed) return false;
    return (
      s === "pending_phase1" ||
      s === "pending_phase2" ||
      s === "pending_stage2_surgical" ||
      s === "pending_phase4_step1" ||
      s === "pending_phase4_step2" ||
      s === "pending_stage2_prosthetic" ||
      s.startsWith("pending_") ||
      p.requires_incharge_approval === true ||
      p.active_referral?.status === "pending_assignment"
    );
  }

  if (role === "student") {
    const isOwner = p.student_id === uid || p.created_by_id === uid;
    if (!isOwner) {
      return (
        p.transfer_request?.to_student_id === uid &&
        p.transfer_request?.status === "pending_recipient"
      );
    }
    // Rejected cases require revision from student:
    if (s.startsWith("rejected_")) return true;
    // Next step waiting to be submitted by student:
    if (s === "phase1_approved") return true;
    if (s === "phase2_approved") return true;
    if (s === "stage2_surgical_approved") return true;
    if (s === "phase4_step1_approved") return true;
    return false;
  }

  if (role === "nurse") {
    const needsConsent = !p.patient_consent_form;
    const needsAutoclave = !p.instruments_autoclaved?.marked_at;
    return (
      (s === "phase1_approved" || s === "phase2_approved") &&
      (needsConsent || needsAutoclave)
    );
  }

  if (user.is_admin || role === "administrator") {
    return (
      s.startsWith("pending_") ||
      s.startsWith("rejected_") ||
      p.active_referral?.status === "pending_assignment"
    );
  }

  return false;
};

export const matchesPhase = (p: any, phaseKey: string): boolean => {
  if (!phaseKey || phaseKey === "all") return true;
  const s = p.status || "";

  if (phaseKey === "1") {
    return s === "draft" || s.includes("phase1");
  }
  if (phaseKey === "2") {
    return s === "phase1_approved" || s.includes("phase2");
  }
  if (phaseKey === "3") {
    return (
      s === "phase2_approved" ||
      s.includes("stage2_surgical") ||
      s.includes("phase3")
    );
  }
  if (phaseKey === "4") {
    return (
      s === "stage2_surgical_approved" ||
      s.includes("phase4") ||
      s.includes("stage2_prosthetic") ||
      s.includes("final_delivery")
    );
  }
  if (phaseKey === "augmentation") {
    return (
      !!p.augmentation_details ||
      p.implant_procedure_type === "Implant Placement with Guided Bone Regeneration" ||
      p.implant_procedure_type === "Sinus Lift" ||
      (Array.isArray(p.augmentation_rounds) && p.augmentation_rounds.length > 0)
    );
  }
  if (phaseKey === "follow_up") {
    return (
      (Array.isArray(p.follow_up_records) && p.follow_up_records.length > 0) ||
      s === "completed"
    );
  }
  return true;
};

function DefaultProceduresScreen() {
  // Tap the bottom-tab icon → scroll this screen back to the top.
  const tabScrollRef = useRef<any>(null);
  useScrollTopOnTabPress(tabScrollRef);
  const { width } = useWindowDimensions();
  const isTablet = width >= 768;
  const { user } = useAuth();
  const [procedures, setProcedures] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  // iter-267: unified filter row — single set of tabs replaces the older
  // Action-oriented filter tabs: "Needs my action", "In progress", "Completed", "All".
  // Opens on "All" for every role. Defaulting to "Needs Action" showed an
  // empty screen whenever nothing awaited the user, who then had to clear the
  // filter to see any case. Deep links (?filter=pending / needs_action) still
  // open straight on the action tab.
  const [filter, setFilter] = useState<
    "needs_action" | "in_progress" | "completed" | "all" | "assisted"
  >("all");
  // iter-Jun-2026: cases where the signed-in PG student is the named assistant (read-only)
  const [assistedProcedures, setAssistedProcedures] = useState<any[]>([]);
  const [phaseFilter, setPhaseFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  // iter-350: org owner (is_admin) isn't auto-scoped to any department, so
  // give them a filter to narrow "My Cases" down to one instead of always
  // seeing everything org-wide. 'all' = no department_id param sent.
  const [departments, setDepartments] = useState<{ id: string; name: string; color?: string }[]>([]);
  const [deptFilter, setDeptFilter] = useState<string>("all");
  const [showFilterModal, setShowFilterModal] = useState(false);
  const [tempFilter, setTempFilter] = useState<string>("all");
  const [tempPhaseFilter, setTempPhaseFilter] = useState<string>("all");
  const [tempDeptFilter, setTempDeptFilter] = useState<string>("all");
  // Filter by Type of Implant Procedure ("all" = no filter). Legacy
  // "Multiple Conventional Implants" is grouped with "Multiple Implants".
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [tempTypeFilter, setTempTypeFilter] = useState<string>("all");
  const [shareCase, setShareCase] = useState<{
    id: string;
    patientName?: string;
  } | null>(null);
  // iter-269: case selected for reschedule via the three-dot menu.
  const [rescheduleCase, setRescheduleCase] = useState<{
    id: string;
    patientName?: string;
    currentDate?: string;
    currentTime?: string;
  } | null>(null);
  // Case selected for cancellation via the three-dot menu.
  const [cancelCase, setCancelCase] = useState<{
    id: string;
    patientName?: string;
  } | null>(null);
  // iter-385: case selected for Transfer Case via the three-dot menu.
  const [transferCase, setTransferCase] = useState<{ id: string; privileged?: boolean } | null>(null);
  const [assignReferredCase, setAssignReferredCase] = useState<{ id: string; patientName: string } | null>(null);
  const [selectedProcedureForActions, setSelectedProcedureForActions] = useState<any | null>(null);
  const [safeDeleteCase, setSafeDeleteCase] = useState<{
    id: string;
    registrationNumber?: string;
    patientName?: string;
  } | null>(null);

  const router = useRouter();
  const params = useLocalSearchParams<{ filter?: string; phase?: string }>();

  useEffect(() => {
    if (params.phase) {
      setPhaseFilter(String(params.phase));
      setFilter("all");
    } else if (params.filter) {
      if (
        ["needs_action", "in_progress", "completed", "all", "assisted"].includes(
          params.filter
        )
      ) {
        setFilter(params.filter as any);
      } else if (params.filter === "pending") {
        setFilter("needs_action");
      }
    }
  }, [params.filter, params.phase]);

  useEffect(() => {
    if (!user?.is_admin) return;
    api
      .get("/departments")
      .then((res) => setDepartments(res.data?.departments || []))
      .catch(() => {});
  }, [user?.is_admin]);

  const loadProcedures = useCallback(async () => {
    if (!user) return;
    try {
      const reqParams: any = {};
      if (user?.is_admin && deptFilter !== "all") {
        reqParams.department_id = deptFilter;
      }
      const isStudent = user?.role === "student";
      const [response, assistedRes] = await Promise.all([
        api.get("/procedures", { params: reqParams }),
        isStudent
          ? api.get("/procedures", { params: { scope: "assisted" } }).catch(() => ({ data: [] }))
          : Promise.resolve({ data: [] }),
      ]);
      // Drafts live on the New Case screen — except cases returned to draft
      // after a missed surgery date, which stay here so nobody loses track.
      const filtered = response.data.filter((p: any) => p.status !== "draft" || p.needs_reschedule);
      setProcedures(filtered);
      setAssistedProcedures(Array.isArray(assistedRes.data) ? assistedRes.data : []);
    } catch (error: any) {
      if (error?.response?.status !== 401 && error?.response?.status !== 403) {
        console.error("Failed to load procedures:", error);
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [deptFilter, user]);

  useEffect(() => {
    loadProcedures();
  }, [loadProcedures]);

  // Re-fetch on every screen focus so a case cancelled/deleted/rescheduled
  // elsewhere (by this user or another) is reflected without needing to
  // restart the app.
  useFocusEffect(
    useCallback(() => {
      loadProcedures();
    }, [loadProcedures])
  );

  const onRefresh = () => {
    setRefreshing(true);
    loadProcedures();
  };

  const handleArchive = async (id: string) => {
    if (!id) {
      Alert.alert("Error", "Missing case ID");
      return;
    }
    Alert.alert(
      "Archive",
      "Archive this case? It will be moved to Archived Cases.",
      [
        { text: "Cancel" },
        {
          text: "Archive",
          onPress: async () => {
            try {
              await api.post(`/procedures/${id}/archive`);
              setProcedures((prev: any) =>
                prev.filter((p: any) => (p.id || p._id) !== id),
              );
              Alert.alert("Done", "Case archived");
            } catch (e: any) {
              Alert.alert(
                "Error",
                e.response?.data?.detail || "Failed to archive",
              );
            }
          },
        },
      ],
    );
  };

  const handleDelete = (id: string, registrationNumber?: string, patientName?: string) => {
    if (!id) {
      Alert.alert("Error", "Missing case ID");
      return;
    }
    setSafeDeleteCase({
      id,
      registrationNumber: registrationNumber || "",
      patientName: patientName || "",
    });
  };

  const handleEdit = (id: string) => {
    router.push(`/procedures/${id}?edit=true`);
  };

  const getMenuActions = (item: any) => {
    const role = user?.role;
    if (role === "nurse") return [];
    const actions: {
      key: string;
      label: string;
      icon: string;
      color: string;
      onPress: () => void;
    }[] = [];
    const isCompleted = item.status === "completed";
    const pid = item.id || item._id;
    // iter-385: Transfer Case eligibility — shared across student,
    // department incharge, and org admin initiators. Mirrors backend
    // TRANSFER_PENDING_STATUSES.
    const transferPendingStatuses = new Set([
      "pending_phase1", "pending_phase2", "pending_stage2_surgical",
      "pending_stage2_prosthetic", "pending_final_delivery",
    ]);
    const hasPendingTransfer = !!item.transfer_request;
    const transferEligible =
      !isCompleted && !transferPendingStatuses.has(item.status) && !hasPendingTransfer;

    const isReferredToMyDept = !!(
      item.department_id &&
      user?.department_id &&
      item.department_id !== user?.department_id
    );

    if (role === "implant_incharge") {
      if (!isCompleted && !isReferredToMyDept)
        actions.push({
          key: "edit",
          label: "Edit",
          icon: "create-outline",
          color: "#1565C0",
          onPress: () => handleEdit(pid),
        });
      if (!isReferredToMyDept) {
        actions.push({
          key: "delete",
          label: "Delete",
          icon: "trash-outline",
          color: THEME.colors.danger,
          onPress: () => handleDelete(pid, item.registration_number, item.patient_name),
        });
        actions.push({
          key: "archive",
          label: "Archive",
          icon: "archive-outline",
          color: "#1565C0",
          onPress: () => handleArchive(pid),
        });
      }
      // Department In-Charge — transfer within own department, skips
      // Supervisor/In-Charge approval (they already have that authority).
      // Assign is for a case with no student yet; once assigned, further
      // moves go through Transfer Case (approval flow) instead.
      if (user?.department_id && transferEligible && item.student_id) {
        actions.push({
          key: "transfer",
          label: "Transfer Case",
          icon: "swap-horizontal-outline",
          color: "#0D47A1",
          onPress: () => setTransferCase({ id: pid, privileged: true }),
        });
      }
      if (!item.student_id) {
        actions.push({
          key: "referral_assign",
          label: "Assign to Student",
          icon: "person-add-outline",
          color: "#1565C0",
          onPress: () => setAssignReferredCase({ id: pid, patientName: item.patient_name }),
        });
      }
    } else if (role === "administrator") {
      // College / Organization Admin — same Edit + Archive as faculty (the
      // backend already permits both; the menu simply never offered them).
      if (!isCompleted && !isReferredToMyDept)
        actions.push({
          key: "edit",
          label: "Edit",
          icon: "create-outline",
          color: "#1565C0",
          onPress: () => handleEdit(pid),
        });
      if (!isReferredToMyDept)
        actions.push({
          key: "archive",
          label: "Archive",
          icon: "archive-outline",
          color: "#1565C0",
          onPress: () => handleArchive(pid),
        });
      // Organization Admin — transfer within the case's own department,
      // skips Supervisor/In-Charge approval.
      if (user?.is_admin && transferEligible && item.student_id) {
        actions.push({
          key: "transfer",
          label: "Transfer Case",
          icon: "swap-horizontal-outline",
          color: "#0D47A1",
          onPress: () => setTransferCase({ id: pid, privileged: true }),
        });
      }
      if (!item.student_id) {
        actions.push({
          key: "referral_assign",
          label: "Assign to Student",
          icon: "person-add-outline",
          color: "#1565C0",
          onPress: () => setAssignReferredCase({ id: pid, patientName: item.patient_name }),
        });
      }
    } else if (role === "supervisor") {
      if (!isCompleted && !isReferredToMyDept)
        actions.push({
          key: "edit",
          label: "Edit",
          icon: "create-outline",
          color: "#1565C0",
          onPress: () => handleEdit(pid),
        });
      if (!isReferredToMyDept) {
        actions.push({
          key: "archive",
          label: "Archive",
          icon: "archive-outline",
          color: "#1565C0",
          onPress: () => handleArchive(pid),
        });
      }
    } else if (role === "student") {
      if (!isReferredToMyDept) {
        actions.push({
          key: "archive",
          label: "Archive",
          icon: "archive-outline",
          color: "#1565C0",
          onPress: () => handleArchive(pid),
        });
      }
      // iter-385: Transfer Case — student can only initiate transfer of a
      // case they currently own.
      const isCurrentOwner = item.student_id === user?.id;
      if (isCurrentOwner && transferEligible) {
        actions.push({
          key: "transfer",
          label: "Transfer Case",
          icon: "swap-horizontal-outline",
          color: "#0D47A1",
          onPress: () => setTransferCase({ id: pid }),
        });
      }
    }
    // Add to Discussion Forum — Students (own case), Supervisors (supervised), In-Charges (any)
    const canShare =
      role === "implant_incharge" ||
      (role === "supervisor" && item.supervisor_id === user?.id) ||
      (role === "student" &&
        (item.student_id === user?.id || item.created_by_id === user?.id));
    if (canShare) {
      actions.push({
        key: "forum",
        label: "Add to Discussion Forum",
        icon: "chatbubbles-outline",
        color: "#1565C0",
        onPress: () =>
          setShareCase({ id: pid, patientName: item.patient_name }),
      });
    }
    // iter-269: Reschedule — case creator + faculty, only while
    // Phase 2 has NOT been initiated. Eligibility set mirrors backend
    // RESCHEDULE_ELIGIBLE_STATUSES.
    const rescheduleEligible = new Set([
      "draft",
      "pending_phase1",
      "rejected_phase1",
      "phase1_approved",
    ]);
    const isCreator =
      item.created_by_id === user?.id || item.student_id === user?.id;
    // Only this case's own Supervisor / In-Charge (plus the org admin) —
    // mirrors the backend reschedule permission.
    const isFaculty =
      item.supervisor_id === user?.id ||
      item.implant_incharge_id === user?.id ||
      !!(user as any)?.is_admin ||
      role === "administrator" ||
      role === "super_admin";
    if (rescheduleEligible.has(item.status) && (isCreator || isFaculty)) {
      actions.push({
        key: "reschedule",
        label: "Reschedule",
        icon: "calendar-outline",
        color: "#1565C0",
        onPress: () =>
          setRescheduleCase({
            id: pid,
            patientName: item.patient_name,
            currentDate: item.procedure_date,
            currentTime: item.procedure_time,
          }),
      });
    }
    // Cancel scheduled case — case creator (student) or faculty, any time
    // before completion. Mirrors backend CANCEL_BLOCKED_STATUSES.
    const cancelBlocked = new Set(["draft", "completed", "cancelled"]);
    const isSupervisorOnCase =
      role === "supervisor" && item.supervisor_id === user?.id;
    const canCancel =
      !cancelBlocked.has(item.status) &&
      (isCreator ||
        isSupervisorOnCase ||
        role === "implant_incharge" ||
        role === "administrator" ||
        role === "super_admin");
    if (canCancel) {
      actions.push({
        key: "cancel",
        label: "Cancel Case",
        icon: "close-circle-outline",
        color: "#C62828",
        onPress: () =>
          setCancelCase({ id: pid, patientName: item.patient_name }),
      });
    }
    return actions;
  };

  const renderProcedure = ({ item }: any) => {
    const isAssistedView = filter === "assisted" || !!item.viewer_is_assistant;
    const actions = isAssistedView ? [] : getMenuActions(item);
    const statusStyle = getStatusBadgeStyle(item.status);

    return (
      <TouchableOpacity
        style={[
          styles.procedureCard,
          isTablet && {
            flex: 1,
            maxWidth: "48.5%",
            marginBottom: 16,
          },
        ]}
        onPress={() => {
          router.push(`/procedures/${item.id}`);
        }}
      >
        {/* Card Header Row */}
        <View style={styles.procedureHeader}>
          <View style={styles.headerLeft}>
            <Text style={styles.patientName} numberOfLines={1}>{item.patient_name}</Text>
            {isAssistedView ? (
              <View style={styles.assistingChip} data-testid={`assisting-chip-${item.id}`}>
                <Ionicons name="eye-outline" size={11} color="#4527A0" />
                <Text style={styles.assistingChipTxt}>Assisting · read-only</Text>
              </View>
            ) : null}
          </View>
          <View style={styles.headerRight}>
            <View style={styles.registrationBadge}>
              <Text style={styles.registrationNumber}>#{item.registration_number}</Text>
            </View>
            {actions.length > 0 && (
              <TouchableOpacity
                onPress={(e) => {
                  e.stopPropagation();
                  setSelectedProcedureForActions(item);
                }}
                style={styles.threeDotButton}
                data-testid={`three-dot-menu-${item.id}`}
              >
                <Ionicons name="ellipsis-vertical" size={20} color="#666" />
              </TouchableOpacity>
            )}
          </View>
        </View>

        {/* Status Banner */}
        {activeRevision(item) ? (
          <View style={[styles.statusBanner, { backgroundColor: "#EF6C00" }]} testID={`revision-status-${item.id}`}>
            <Ionicons name="refresh-circle" size={16} color="#FFF" />
            <Text style={[styles.statusText, { color: "#FFF" }]} numberOfLines={1}>
              {activeRevision(item)!.label}: Rejected with Consideration — revise & resubmit
            </Text>
          </View>
        ) : (
          <View style={[styles.statusBanner, { backgroundColor: statusStyle.bg }]}>
            <Ionicons name={statusStyle.icon} size={16} color={statusStyle.text} />
            <Text style={[styles.statusText, { color: statusStyle.text }]} numberOfLines={1}>
              {STATUS_LABELS[item.status as keyof typeof STATUS_LABELS] || item.status}
            </Text>
          </View>
        )}

        {/* Referred Case Chip (conditional) */}
        {!!item.active_referral && (
          <View style={{
            flexDirection: 'row',
            alignItems: 'center',
            backgroundColor: '#EFF6FF',
            borderColor: '#BFDBFE',
            borderWidth: 1,
            borderRadius: 8,
            paddingHorizontal: 8,
            paddingVertical: 5,
            marginTop: 6,
          }}>
            <Ionicons name="swap-horizontal" size={14} color="#1D4ED8" style={{ marginRight: 6 }} />
            <Text style={{ fontSize: 12, fontWeight: '700', color: '#1E40AF', flex: 1 }} numberOfLines={1}>
              Referred: {item.active_referral.from_department_name || 'Primary Dept'} ➔ {item.active_referral.to_department_name || 'Referred Dept'}
              {item.active_referral.assigned_phase ? ` (${item.active_referral.assigned_phase})` : ''}
            </Text>
          </View>
        )}

        {item.status === "draft" && item.needs_reschedule ? (
          <View
            style={[styles.rescheduledChip, { backgroundColor: "#FFEBEE" }]}
            testID={`reverted-draft-chip-${item.id}`}
          >
            <Ionicons name="arrow-undo-outline" size={14} color="#C62828" />
            <Text style={[styles.rescheduledChipTxt, { color: "#C62828" }]}>
              Returned to draft · new date needed
            </Text>
          </View>
        ) : null}

        {/* Rescheduled Badge (conditional) */}
        {Array.isArray(item.reschedule_history) && item.reschedule_history.length > 0 ? (
          <View
            style={styles.rescheduledChip}
            data-testid={`rescheduled-chip-${item.id}`}
          >
            <Ionicons name="calendar-outline" size={14} color="#E65100" />
            <Text style={styles.rescheduledChipTxt}>
              Rescheduled
              {item.reschedule_history.length > 1
                ? ` · ${item.reschedule_history.length}×`
                : ""}
            </Text>
          </View>
        ) : null}

        {/* Pre-Implant Augmentation Done Badge (conditional) — the case went
            through bone graft augmentation and is now past it (status no
            longer augmentation_in_progress). */}
        {item.augmentation_required && (item.augmentations || []).length > 0 && item.status !== 'augmentation_in_progress' && (
          <View style={{
            flexDirection: 'row',
            alignItems: 'center',
            backgroundColor: '#EFEBE9',
            borderColor: '#D7CCC8',
            borderWidth: 1,
            borderRadius: 8,
            paddingHorizontal: 8,
            paddingVertical: 5,
            marginTop: 6,
          }} data-testid={`aug-done-badge-${item.id}`}>
            <Ionicons name="bandage" size={14} color="#5D4037" style={{ marginRight: 6 }} />
            <Text style={{ fontSize: 12, fontWeight: '700', color: '#5D4037', flex: 1 }} numberOfLines={1}>
              Pre-Implant Augmentation ✓
            </Text>
          </View>
        )}

        <View style={styles.divider} />
                <CaseRiskPills procedure={item} variant="card" prefix={`case-${item.id}`} />


        {/* iter-Jun-2026 (v8): Zygoma / Pterygoid / Config pills — highlights
            advanced procedure types at-a-glance on the My Cases list. */}
        {(() => {
          const pt = String(item.implant_procedure_type || '');
          const hasZyg = /zygoma/i.test(pt);
          const hasPter = /pterygoid/i.test(pt);
          const cfg = String(item.zygoma_pterygoid_configuration || '').trim();
          if (!hasZyg && !hasPter) return null;
          return (
            <View style={styles.zygPillRow} data-testid={`zyg-pills-${item.id}`}>
              {hasZyg && (
                <View style={[styles.zygPill, { backgroundColor: '#FFF3E0', borderColor: '#FB8C00' }]} data-testid={`zyg-pill-zygoma-${item.id}`}>
                  <Ionicons name="body-outline" size={11} color="#E65100" />
                  <Text style={[styles.zygPillTxt, { color: '#E65100' }]}>Zygoma</Text>
                </View>
              )}
              {hasPter && (
                <View style={[styles.zygPill, { backgroundColor: '#E3F2FD', borderColor: '#1E88E5' }]} data-testid={`zyg-pill-pterygoid-${item.id}`}>
                  <Ionicons name="triangle-outline" size={11} color="#1565C0" />
                  <Text style={[styles.zygPillTxt, { color: '#1565C0' }]}>Pterygoid</Text>
                </View>
              )}
              {!!cfg && (
                <View style={[styles.zygPill, { backgroundColor: '#EDE7F6', borderColor: '#5E35B1' }]} data-testid={`zyg-pill-config-${item.id}`}>
                  <Ionicons name="options-outline" size={11} color="#4527A0" />
                  <Text style={[styles.zygPillTxt, { color: '#4527A0' }]} numberOfLines={1}>{cfg}</Text>
                </View>
              )}
            </View>
          );
        })()}

        {/* Details Alignment (2-column layout) */}
        <View style={styles.detailsContainer}>
          {/* Left Column */}
          <View style={styles.detailsColumn}>
            {item.student_name ? (
              <View style={styles.detailItem}>
                <View style={[styles.detailIconContainer, { backgroundColor: '#E8F5E9' }]}>
                  <Ionicons name="person" size={16} color="#2E7D32" />
                </View>
                <View style={styles.detailTextContainer}>
                  <Text style={styles.detailLabel}>Student</Text>
                  <Text style={styles.detailValue} numberOfLines={1}>
                    {item.student_name}
                  </Text>
                </View>
              </View>
            ) : null}

            {item.assistant_name && !isAssistedView ? (
              <View style={styles.detailItem}>
                <View style={[styles.detailIconContainer, { backgroundColor: '#EDE7F6' }]}>
                  <Ionicons name="people" size={16} color="#673AB7" />
                </View>
                <View style={styles.detailTextContainer}>
                  <Text style={styles.detailLabel}>Assistant</Text>
                  <Text style={styles.detailValue} numberOfLines={1}>
                    {item.assistant_name}
                  </Text>
                </View>
              </View>
            ) : null}

            <View style={styles.detailItem}>
              <View style={[styles.detailIconContainer, { backgroundColor: '#E3F2FD' }]}>
                <Ionicons name="school" size={16} color="#1565C0" />
              </View>
              <View style={styles.detailTextContainer}>
                <Text style={styles.detailLabel}>Supervisor</Text>
                <Text style={styles.detailValue} numberOfLines={1}>
                  {item.supervisor_name}
                </Text>
              </View>
            </View>

            {/* Shift Site here if Student is not there */}
            {!item.student_name && (
              <View style={styles.detailItem}>
                <View style={[styles.detailIconContainer, { backgroundColor: '#E8EAF6' }]}>
                  <Ionicons name="location" size={16} color="#3F51B5" />
                </View>
                <View style={styles.detailTextContainer}>
                  <Text style={styles.detailLabel}>Site</Text>
                  <Text style={styles.detailValue} numberOfLines={1}>
                    {item.implant_site}
                  </Text>
                </View>
              </View>
            )}
          </View>

          {/* Vertical Divider */}
          <View style={styles.verticalDivider} />

          {/* Right Column */}
          <View style={styles.detailsColumn}>
            <View style={styles.detailItem}>
              <View style={[styles.detailIconContainer, { backgroundColor: '#EDE7F6' }]}>
                <Ionicons name="calendar" size={16} color="#673AB7" />
              </View>
              <View style={styles.detailTextContainer}>
                <Text style={styles.detailLabel}>Date & Time</Text>
                <Text style={styles.detailValue} numberOfLines={1}>
                  {format(new Date(item.procedure_date), "MMM dd, yyyy")} at {item.procedure_time}
                </Text>
              </View>
            </View>

            {/* Only show Site here if Student is present */}
            {!!item.student_name && (
              <View style={styles.detailItem}>
                <View style={[styles.detailIconContainer, { backgroundColor: '#E8EAF6' }]}>
                  <Ionicons name="location" size={16} color="#3F51B5" />
                </View>
                <View style={styles.detailTextContainer}>
                  <Text style={styles.detailLabel}>Site</Text>
                  <Text style={styles.detailValue} numberOfLines={1}>
                    {item.implant_site}
                  </Text>
                </View>
              </View>
            )}
          </View>
        </View>

        {/* compact 4-cell Treatment Progress strip */}
        <CaseSubmissionStatus procedure={item} user={user} compact />

        {item.rejection_reason && (
          <View style={styles.rejectionContainer}>
            <Ionicons name="alert-circle" size={16} color="#F44336" />
            <Text style={styles.rejectionText}>{item.rejection_reason}</Text>
          </View>
        )}
      </TouchableOpacity>
    );
  };

  const filterButtons = useMemo(
    () => [
      // "All" first: it is the default, so the selected tab is never the one
      // pushed off-screen on narrow phones.
      { key: "all", label: "All", shortLabel: "All" },
      { key: "needs_action", label: "Needs Action", shortLabel: "Action" },
      { key: "in_progress", label: "In Progress", shortLabel: "In Progress" },
      { key: "completed", label: "Completed", shortLabel: "Completed" },
      ...(user?.role === "student" ? [{ key: "assisted", label: "Assisted", shortLabel: "Assisted" }] : []),
    ],
    [user?.role]
  );

  // Keep the selected status tab visible (e.g. arriving via ?filter=needs_action).
  const segmentScrollRef = useRef<any>(null);
  const segmentX = useRef<Record<string, number>>({});
  useEffect(() => {
    const t = setTimeout(() => {
      const x = segmentX.current[filter];
      if (typeof x === "number") segmentScrollRef.current?.scrollTo({ x: Math.max(0, x - 16), animated: true });
    }, 50);
    return () => clearTimeout(t);
  }, [filter]);

  const sourceList: any[] = filter === "assisted" ? assistedProcedures : procedures;

  const searchFiltered = useMemo(() => {
    if (!searchQuery.trim()) return sourceList;
    const q = searchQuery.toLowerCase();
    return sourceList.filter((p: any) => (
      p.patient_name?.toLowerCase().includes(q) ||
      p.registration_number?.toLowerCase().includes(q) ||
      p.student_name?.toLowerCase().includes(q) ||
      p.supervisor_name?.toLowerCase().includes(q)
    ));
  }, [sourceList, searchQuery]);

  // Tab counts: computed per role for "Needs my action", plus in_progress, completed, all, assisted.
  const tabCounts = useMemo<Record<string, number>>(() => {
    const filterBySearch = (list: any[]) => {
      if (!searchQuery.trim()) return list;
      const q = searchQuery.toLowerCase();
      return list.filter((p: any) =>
        p.patient_name?.toLowerCase().includes(q) ||
        p.registration_number?.toLowerCase().includes(q) ||
        p.student_name?.toLowerCase().includes(q) ||
        p.supervisor_name?.toLowerCase().includes(q)
      );
    };
    const ownSearchFiltered = filterBySearch(procedures);
    const assistedSearchFiltered = filterBySearch(assistedProcedures);

    return {
      needs_action: ownSearchFiltered.filter((p: any) => isNeedsMyAction(p, user)).length,
      in_progress: ownSearchFiltered.filter((p: any) =>
        IN_PROGRESS_STATUSES.has(p.status)
      ).length,
      completed: ownSearchFiltered.filter((p: any) => p.status === "completed")
        .length,
      all: ownSearchFiltered.length,
      assisted: assistedSearchFiltered.length,
    };
  }, [procedures, assistedProcedures, searchQuery, user]);

  const filteredProcedures = useMemo(() => {
    return searchFiltered.filter((p: any) => {
      if (filter === "assisted") {
        if (phaseFilter !== "all") {
          if (!matchesPhase(p, phaseFilter)) return false;
        }
        return true;
      }

      // 1. Action / Status Filter
      if (filter === "needs_action") {
        if (!isNeedsMyAction(p, user)) return false;
      } else if (filter === "in_progress") {
        if (!IN_PROGRESS_STATUSES.has(p.status)) return false;
      } else if (filter === "completed") {
        if (p.status !== "completed") return false;
      }

      // 2. Phase Filter
      if (phaseFilter !== "all") {
        if (!matchesPhase(p, phaseFilter)) return false;
      }

      // 3. Type of Implant Procedure
      if (typeFilter !== "all" && procTypeOf(p) !== typeFilter) return false;

      return true;
    });
  }, [filter, phaseFilter, typeFilter, searchFiltered, user]);

  // Types offered in the filter: the standard list (in picker order) plus
  // any other type present on this user's cases (e.g. Existing Implant).
  const typeOptions = useMemo(() => {
    const present = new Set(procedures.map(procTypeOf).filter(Boolean));
    const ordered = (PROCEDURE_TYPES as string[]).filter((t) => present.has(t));
    const extra = Array.from(present).filter((t) => !ordered.includes(t)).sort();
    return [...ordered, ...extra];
  }, [procedures]);

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={THEME.colors.primary} />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* Plain Search Header */}
      <View style={isTablet && { maxWidth: 960, alignSelf: "center", width: "100%" }}>
        <View style={styles.searchRow}>
          <View style={styles.searchContainer} data-testid="search-bar-container">
            <Ionicons
              name="search"
              size={18}
              color="#999"
              style={{ marginLeft: 12 }}
            />
            <TextInput
              style={styles.searchInput}
              placeholder="Search by patient, registration, student..."
              placeholderTextColor="#999"
              value={searchQuery}
              onChangeText={setSearchQuery}
              autoCorrect={false}
              data-testid="search-input"
            />
            {searchQuery.length > 0 && (
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Remove" hitSlop={10}
                onPress={() => setSearchQuery("")}
                style={{ padding: 8 }}
                data-testid="search-clear"
              >
                <Ionicons name="close-circle" size={20} color="#999" />
              </TouchableOpacity>
            )}
          </View>

          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Options" hitSlop={10}
            style={[
              styles.filterIconButton,
              (filter !== "all" || phaseFilter !== "all" || deptFilter !== "all" || typeFilter !== "all") && styles.filterIconButtonActive,
            ]}
            onPress={() => {
              setTempFilter(filter);
              setTempPhaseFilter(phaseFilter);
              setTempDeptFilter(deptFilter);
              setTempTypeFilter(typeFilter);
              setShowFilterModal(true);
            }}
            data-testid="open-filter-modal-btn"
          >
            <Ionicons
              name="options-outline"
              size={20}
              color={(filter !== "all" || phaseFilter !== "all" || deptFilter !== "all" || typeFilter !== "all") ? "#FFF" : "#1565C0"}
            />
            {(filter !== "all" || phaseFilter !== "all" || deptFilter !== "all" || typeFilter !== "all") && (
              <View style={styles.filterBadgeDot} />
            )}
          </TouchableOpacity>
        </View>
      </View>

      {/* Action-Oriented Segmented Control */}
      <View style={[styles.segmentedWrapper, isTablet && { maxWidth: 960, alignSelf: "center", width: "100%" }]}>
        <ScrollView
          ref={segmentScrollRef}
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={[styles.segmentedContainerScroll]}
          data-testid="segmented-filter-bar"
        >
          {filterButtons.map((btn) => {
            const isActive = filter === btn.key;
            const count = tabCounts[btn.key] ?? 0;
            const isActionTab = btn.key === "needs_action";
            const displayLabel = isTablet ? btn.label : (btn.shortLabel || btn.label);
            return (
              <TouchableOpacity
                key={btn.key}
                style={[
                  styles.segmentItem,
                  isActive && styles.segmentItemActive,
                  btn.key === "assisted" && !isActive && styles.filterButtonAssisted,
                ]}
                onPress={() => setFilter(btn.key as any)}
                onLayout={(e) => { segmentX.current[btn.key] = e.nativeEvent.layout.x; }}
                activeOpacity={0.7}
                testID={`filter-tab-${btn.key}`}
                {...({ "data-testid": `filter-tab-${btn.key}` } as any)}
              >
                <Text
                  style={[
                    styles.segmentText,
                    isActive && styles.segmentTextActive,
                  ]}
                  numberOfLines={1}
                >
                  {displayLabel}
                </Text>
                <View
                  style={[
                    styles.segmentBadge,
                    isActive ? styles.segmentBadgeActive : styles.segmentBadgeInactive,
                    isActionTab && count > 0 && styles.segmentBadgeAlert,
                  ]}
                >
                  <Text
                    style={[
                      styles.segmentBadgeText,
                      isActive ? styles.segmentBadgeTextActive : styles.segmentBadgeTextInactive,
                      isActionTab && count > 0 && styles.segmentBadgeTextAlert,
                    ]}
                  >
                    {count}
                  </Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {/* Phase Chip Row */}
      <View style={[styles.phaseChipsWrapper, isTablet && { maxWidth: 960, alignSelf: "center", width: "100%" }]}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.phaseChipsScroll}
        >
          {PHASE_OPTIONS.map((ph) => {
            const isPhaseActive = phaseFilter === ph.key;
            return (
              <TouchableOpacity
                key={ph.key}
                style={[
                  styles.phaseChip,
                  isPhaseActive && styles.phaseChipActive,
                ]}
                onPress={() => setPhaseFilter(ph.key)}
                activeOpacity={0.7}
                testID={`phase-chip-${ph.key}`}
                {...({ "data-testid": `phase-chip-${ph.key}` } as any)}
              >
                <Text
                  style={[
                    styles.phaseChipText,
                    isPhaseActive && styles.phaseChipTextActive,
                  ]}
                >
                  {ph.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {/* Applied Filters Chips Bar */}
      {(filter !== "all" || phaseFilter !== "all" || deptFilter !== "all" || typeFilter !== "all") && (
        <View style={[styles.appliedFiltersRow, isTablet && { maxWidth: 960, alignSelf: "center", width: "100%" }]}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ alignItems: "center", gap: 8 }}>
            {filter !== "all" && (
              <View style={styles.appliedChip}>
                <Text style={styles.appliedChipText}>
                  Action: {filterButtons.find((b) => b.key === filter)?.label || filter}
                </Text>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="Remove" hitSlop={10} onPress={() => setFilter("all" as any)}>
                  <Ionicons name="close-circle" size={16} color="#1565C0" />
                </TouchableOpacity>
              </View>
            )}

            {phaseFilter !== "all" && (
              <View style={styles.appliedChip}>
                <Text style={styles.appliedChipText}>
                  Phase: {PHASE_OPTIONS.find((ph) => ph.key === phaseFilter)?.label || phaseFilter}
                </Text>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="Remove" hitSlop={10} onPress={() => setPhaseFilter("all")}>
                  <Ionicons name="close-circle" size={16} color="#1565C0" />
                </TouchableOpacity>
              </View>
            )}

            {typeFilter !== "all" && (
              <View style={styles.appliedChip}>
                <Text style={styles.appliedChipText}>Type: {typeFilter}</Text>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="Remove" hitSlop={10} onPress={() => setTypeFilter("all")}>
                  <Ionicons name="close-circle" size={16} color="#1565C0" />
                </TouchableOpacity>
              </View>
            )}

            {deptFilter !== "all" && (
              <View style={styles.appliedChip}>
                <Text style={styles.appliedChipText}>
                  Dept: {departments.find((d) => d.id === deptFilter)?.name || deptFilter}
                </Text>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="Remove" hitSlop={10} onPress={() => setDeptFilter("all")}>
                  <Ionicons name="close-circle" size={16} color="#1565C0" />
                </TouchableOpacity>
              </View>
            )}

            <TouchableOpacity
              onPress={() => {
                setFilter("all" as any);
                setPhaseFilter("all");
                setDeptFilter("all");
                setTypeFilter("all");
              }}
              style={{ paddingVertical: 4, paddingHorizontal: 6 }}
            >
              <Text style={styles.clearAllText}>Clear All</Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      )}


      {filteredProcedures.length === 0 ? (
        <View style={styles.emptyState}>
          <Ionicons
            name={searchQuery ? "search-outline" : "document-text-outline"}
            size={64}
            color="#CCC"
          />
          <Text style={styles.emptyText}>
            {searchQuery
              ? "No matching cases found"
              : filter === "assisted"
                ? "You have not been added as an assistant on any case yet"
                : "No procedures found"}
          </Text>
        </View>
      ) : (
        <FlatList ref={tabScrollRef}
          key={isTablet ? "tablet-grid" : "mobile-list"}
          numColumns={isTablet ? 2 : 1}
          columnWrapperStyle={isTablet ? { justifyContent: "space-between" } : undefined}
          data={filteredProcedures}
          renderItem={renderProcedure}
          keyExtractor={(item: any) => item.id}
          initialNumToRender={6}
          maxToRenderPerBatch={6}
          updateCellsBatchingPeriod={40}
          windowSize={5}
          removeClippedSubviews
          decelerationRate="fast"
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
          }
          contentContainerStyle={[
            styles.listContainer,
            { paddingBottom: TAB_BAR_CLEARANCE },
            isTablet && {
              maxWidth: 960,
              alignSelf: "center",
              width: "100%",
            }
          ]}
          keyboardShouldPersistTaps="handled"
        />
      )}
      {shareCase && (
        <ShareToForumModal
          visible={!!shareCase}
          procedureId={shareCase.id}
          patientName={shareCase.patientName}
          onClose={() => setShareCase(null)}
          onShared={(tid) => {
            setShareCase(null);
            router.push(`/forum/${tid}` as any);
          }}
        />
      )}
      {rescheduleCase && (
        <RescheduleModal
          visible={!!rescheduleCase}
          procedureId={rescheduleCase.id}
          patientName={rescheduleCase.patientName}
          currentDate={rescheduleCase.currentDate}
          currentTime={rescheduleCase.currentTime}
          onClose={() => setRescheduleCase(null)}
          onRescheduled={() => {
            setRescheduleCase(null);
            loadProcedures();
          }}
        />
      )}
      {cancelCase && (
        <CancelCaseModal
          visible={!!cancelCase}
          procedureId={cancelCase.id}
          patientName={cancelCase.patientName}
          onClose={() => setCancelCase(null)}
          onCancelled={() => {
            setCancelCase(null);
            loadProcedures();
          }}
        />
      )}
      {transferCase && (
        <TransferCaseModal
          procedureId={transferCase.id}
          privileged={transferCase.privileged}
          onClose={() => setTransferCase(null)}
          onSubmitted={() => { setTransferCase(null); loadProcedures(); }}
        />
      )}
      {assignReferredCase && (
        <ReferredCaseAssignModal
          visible={!!assignReferredCase}
          procedureId={assignReferredCase.id}
          patientName={assignReferredCase.patientName}
          onClose={() => setAssignReferredCase(null)}
          onSuccess={() => {
            setAssignReferredCase(null);
            loadProcedures();
          }}
        />
      )}
      {safeDeleteCase && (
        <SafeDeleteModal
          visible={!!safeDeleteCase}
          procedureId={safeDeleteCase.id}
          registrationNumber={safeDeleteCase.registrationNumber}
          patientName={safeDeleteCase.patientName}
          onClose={() => setSafeDeleteCase(null)}
          onSuccess={(deletedId) => {
            setProcedures((prev: any) =>
              prev.filter((p: any) => (p.id || p._id) !== deletedId)
            );
            setSafeDeleteCase(null);
          }}
        />
      )}
      {selectedProcedureForActions && (
        <Modal
          visible={!!selectedProcedureForActions}
          animationType="slide"
          transparent
          onRequestClose={() => {
            setSelectedProcedureForActions(null);
          }}
        >
          <TouchableOpacity
            style={{
              flex: 1,
              backgroundColor: "rgba(0,0,0,0.45)",
              justifyContent: "flex-end",
            }}
            activeOpacity={1}
            onPress={() => {
              setSelectedProcedureForActions(null);
            }}
            data-testid={`popup-menu-${selectedProcedureForActions.id}`}
          >
            <TouchableOpacity
              activeOpacity={1}
              style={{
                backgroundColor: "#FFF",
                borderTopLeftRadius: 20,
                borderTopRightRadius: 20,
                paddingHorizontal: 20,
                paddingTop: 12,
                paddingBottom: 24,
                maxHeight: "80%",
              }}
              onPress={(e) => e.stopPropagation()}
            >
              {/* Drag Handle indicator */}
              <View
                style={{
                  width: 36,
                  height: 4,
                  borderRadius: 2,
                  backgroundColor: "#CBD5E1",
                  alignSelf: "center",
                  marginBottom: 16,
                }}
              />

              {/* Header: Patient Name & Reg Number */}
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  marginBottom: 16,
                  paddingBottom: 12,
                  borderBottomWidth: 1,
                  borderBottomColor: "#F1F5F9",
                }}
              >
                <View style={{ flex: 1, marginRight: 8 }}>
                  <Text
                    style={{ fontSize: 18, fontWeight: "700", color: "#0F172A" }}
                    numberOfLines={1}
                  >
                    {selectedProcedureForActions.patient_name}
                  </Text>
                  <Text style={{ fontSize: 12, color: "#64748B", marginTop: 2 }}>
                    #{selectedProcedureForActions.registration_number}
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={() => {
                    setSelectedProcedureForActions(null);
                  }}
                  style={{ padding: 4 }}
                >
                  <Ionicons name="close-circle" size={24} color="#94A3B8" />
                </TouchableOpacity>
              </View>

              {/* Action items list */}
              <ScrollView style={{ maxHeight: 340 }}>
                {getMenuActions(selectedProcedureForActions).map((action: any) => (
                  <TouchableOpacity
                    key={action.key}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 14,
                      paddingVertical: 14,
                      paddingHorizontal: 12,
                      borderRadius: 10,
                      marginBottom: 6,
                      backgroundColor: "#F8FAFC",
                    }}
                    onPress={() => {
                      setSelectedProcedureForActions(null);
                      action.onPress();
                    }}
                    data-testid={`menu-${action.key}-${selectedProcedureForActions.id}`}
                  >
                    <View
                      style={{
                        width: 36,
                        height: 36,
                        borderRadius: 18,
                        backgroundColor: (action.color || "#1565C0") + "15",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <Ionicons name={action.icon as any} size={18} color={action.color || "#1565C0"} />
                    </View>
                    <Text
                      style={{
                        fontSize: 15,
                        fontWeight: "600",
                        color: action.color === "#C62828" ? "#DC2626" : "#1E293B",
                        flex: 1,
                      }}
                    >
                      {action.label}
                    </Text>
                    <Ionicons name="chevron-forward" size={16} color="#94A3B8" />
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </TouchableOpacity>
          </TouchableOpacity>
        </Modal>
      )}

      {/* Bottom Sheet Filter Modal */}
      <Modal
        visible={showFilterModal}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setShowFilterModal(false)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setShowFilterModal(false)}
        >
          <TouchableOpacity
            style={styles.bottomSheetContainer}
            activeOpacity={1}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Filter Procedures</Text>
              <TouchableOpacity
                onPress={() => setShowFilterModal(false)}
                style={styles.sheetCloseBtn}
              >
                <Ionicons name="close" size={22} color="#666" />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.sheetBody} showsVerticalScrollIndicator={false}>
              {/* Status Section */}
              <Text style={styles.filterSectionTitle}>Status</Text>
              <View style={styles.chipGroup}>
                {filterButtons.map((btn) => {
                  const isActive = tempFilter === btn.key;
                  const count = tabCounts[btn.key] ?? 0;
                  return (
                    <TouchableOpacity
                      key={btn.key}
                      testID={`filter-tab-${btn.key}`}
                      {...({ 'data-testid': `filter-tab-${btn.key}` } as any)}
                      style={[
                        styles.modalChip,
                        isActive && styles.modalChipActive,
                      ]}
                      onPress={() => setTempFilter(btn.key as any)}
                    >
                      <Text
                        style={[
                          styles.modalChipText,
                          isActive && styles.modalChipTextActive,
                        ]}
                      >
                        {btn.label} ({count})
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Phase Section */}
              <Text style={[styles.filterSectionTitle, { marginTop: 20 }]}>
                Phase
              </Text>
              <View style={styles.chipGroup}>
                {PHASE_OPTIONS.map((ph) => {
                  const isActive = tempPhaseFilter === ph.key;
                  return (
                    <TouchableOpacity
                      key={ph.key}
                      testID={`modal-phase-${ph.key}`}
                      {...({ 'data-testid': `modal-phase-${ph.key}` } as any)}
                      style={[
                        styles.modalChip,
                        isActive && styles.modalChipActive,
                      ]}
                      onPress={() => setTempPhaseFilter(ph.key)}
                    >
                      <Text
                        style={[
                          styles.modalChipText,
                          isActive && styles.modalChipTextActive,
                        ]}
                      >
                        {ph.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Type of Implant Procedure */}
              {typeOptions.length > 0 && (
                <>
                  <Text style={[styles.filterSectionTitle, { marginTop: 20 }]}>
                    Type of Implant Procedure
                  </Text>
                  <View style={styles.chipGroup}>
                    {["all", ...typeOptions].map((t) => {
                      const isActive = tempTypeFilter === t;
                      return (
                        <TouchableOpacity
                          key={t}
                          testID={`modal-type-${t}`}
                          {...({ 'data-testid': `modal-type-${t}` } as any)}
                          style={[styles.modalChip, isActive && styles.modalChipActive]}
                          onPress={() => setTempTypeFilter(t)}
                        >
                          <Text style={[styles.modalChipText, isActive && styles.modalChipTextActive]}>
                            {t === "all" ? "All Types" : t}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </>
              )}

              {/* Department Section */}
              {user?.is_admin && departments.length > 0 && (
                <>
                  <Text style={[styles.filterSectionTitle, { marginTop: 20 }]}>
                    Department
                  </Text>
                  <View style={styles.chipGroup}>
                    {[{ id: "all", name: "All Departments" }, ...departments].map(
                      (dept) => {
                        const isActive = tempDeptFilter === dept.id;
                        const color = dept.id !== "all" ? dept.color : undefined;
                        return (
                          <TouchableOpacity
                            key={dept.id}
                            style={[
                              styles.modalChip,
                              isActive &&
                                (color
                                  ? { backgroundColor: color, borderColor: color }
                                  : styles.modalChipActive),
                            ]}
                            onPress={() => setTempDeptFilter(dept.id)}
                          >
                            {color && !isActive && (
                              <View
                                style={[
                                  styles.deptChipColorDot,
                                  { backgroundColor: color },
                                ]}
                              />
                            )}
                            <Text
                              style={[
                                styles.modalChipText,
                                isActive &&
                                  (color
                                    ? styles.deptChipTextActiveDark
                                    : styles.modalChipTextActive),
                              ]}
                            >
                              {dept.name}
                            </Text>
                          </TouchableOpacity>
                        );
                      }
                    )}
                  </View>
                </>
              )}
            </ScrollView>

            <View style={styles.sheetFooter}>
              <TouchableOpacity
                style={styles.resetFilterBtn}
                onPress={() => {
                  setTempFilter("all");
                  setTempPhaseFilter("all");
                  setTempDeptFilter("all");
                  setTempTypeFilter("all");
                }}
              >
                <Text style={styles.resetFilterText}>Reset All</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.applyFilterBtn}
                onPress={() => {
                  setFilter(tempFilter as any);
                  setPhaseFilter(tempPhaseFilter);
                  setDeptFilter(tempDeptFilter);
                  setTypeFilter(tempTypeFilter);
                  setShowFilterModal(false);
                }}
              >
                <Text style={styles.applyFilterText}>Apply Filters</Text>
              </TouchableOpacity>
            </View>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#F5F5F5",
  },
  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  backButton: {
    flexDirection: "row",
    alignItems: "center",
    padding: 16,
    backgroundColor: "#FFF",
    borderBottomWidth: 1,
    borderBottomColor: "#E5E5EA",
    gap: 8,
  },
  backButtonText: {
    fontSize: 16,
    color: "#1565C0",
    fontWeight: "500",
  },
  filterContainer: {
    flexDirection: "row",
    padding: 16,
    gap: 6,
    backgroundColor: "#FFF",
    borderBottomWidth: 1,
    borderBottomColor: "#E5E5EA",
  },
  filterButton: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 4,
    borderRadius: 8,
    backgroundColor: "#F5F5F5",
    alignItems: "center",
  },
  filterButtonActive: {
    backgroundColor: "#1565C0",
  },
  filterText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#666",
  },
  filterTextActive: {
    color: "#FFF",
  },
  filterCount: {
    fontSize: 11,
    fontWeight: "700",
    color: "#9AA0A6",
  },
  filterCountActive: {
    color: "#E3F2FD",
  },
  deptFilterRow: {
    flexDirection: "row",
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 2,
    backgroundColor: "#FFF",
  },
  deptChip: {
    position: "relative",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: "#F5F5F5",
    borderWidth: 1,
    borderColor: "#E5E5EA",
  },
  deptChipColorDot: { width: 7, height: 7, borderRadius: 3.5 },
  deptChipActive: {
    backgroundColor: "#1565C0",
    borderColor: "#1565C0",
  },
  deptChipMine: {
    borderColor: "#FFD54F",
  },
  deptChipDot: {
    position: "absolute",
    top: -2,
    right: -2,
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: "#43A047",
    borderWidth: 1.5,
    borderColor: "#FFF",
  },
  deptChipText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#546E7A",
  },
  deptChipTextActive: {
    color: "#FFF",
  },
  // Department chips fill with a pastel color — dark text stays readable
  // on top, unlike the white text used for the generic "All" chip fill.
  deptChipTextActiveDark: {
    color: "#37474F",
  },
  searchRow: {
    flexDirection: "row",
    alignItems: "center",
    marginHorizontal: 16,
    marginTop: 10,
    marginBottom: 6,
  },
  searchContainer: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFF",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E5E5EA",
  },
  filterIconButton: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: "#FFF",
    borderWidth: 1,
    borderColor: "#E5E5EA",
    alignItems: "center",
    justifyContent: "center",
    marginLeft: 8,
    position: "relative",
  },
  filterIconButtonActive: {
    backgroundColor: "#1565C0",
    borderColor: "#1565C0",
  },
  filterBadgeDot: {
    position: "absolute",
    top: 8,
    right: 8,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: "#FF5252",
    borderWidth: 1,
    borderColor: "#FFF",
  },
  segmentedWrapper: {
    marginBottom: 8,
    marginTop: 4,
  },
  segmentedContainer: {
    flexDirection: "row",
    backgroundColor: "transparent",
    borderRadius: 12,
    padding: 2,
    borderWidth: 0,
    borderColor: "transparent",
  },
  segmentedContainerScroll: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 2,
    paddingHorizontal: 16,
    gap: 8,
  },
  segmentItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 999,
    gap: 6,
    alignSelf: "flex-start",
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#E6EEF8",
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1,
  },
  segmentItemActive: {
    backgroundColor: "#2563EB",
    borderColor: "#2563EB",
    shadowColor: "#2563EB",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 4,
  },
  segmentText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#475569",
  },
  segmentTextActive: {
    color: "#FFFFFF",
    fontWeight: "700",
  },
  segmentBadge: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 999,
    minWidth: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  segmentBadgeInactive: {
    backgroundColor: "#EEF2FF",
  },
  segmentBadgeActive: {
    backgroundColor: "rgba(255,255,255,0.22)",
  },
  segmentBadgeAlert: {
    backgroundColor: "#FFF2F2",
  },
  segmentBadgeText: {
    fontSize: 12,
    fontWeight: "700",
  },
  segmentBadgeTextInactive: {
    color: "#1E293B",
  },
  segmentBadgeTextActive: {
    color: "#FFFFFF",
  },
  segmentBadgeTextAlert: {
    color: "#C62828",
  },
  phaseChipsWrapper: {
    marginBottom: 12,
  },
  phaseChipsScroll: {
    paddingHorizontal: 16,
    paddingVertical: 2,
    gap: 8,
  },
  phaseChip: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#E6EEF8",
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1,
  },
  phaseChipActive: {
    backgroundColor: "#2563EB",
    borderColor: "#2563EB",
    shadowColor: "#2563EB",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 4,
  },
  phaseChipText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#475569",
  },
  phaseChipTextActive: {
    color: "#FFFFFF",
    fontWeight: "700",
  },
  appliedFiltersRow: {
    paddingHorizontal: 16,
    marginBottom: 8,
  },
  appliedChip: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#E3F2FD",
    borderWidth: 1,
    borderColor: "#90CAF9",
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 4,
    gap: 6,
  },
  appliedChipText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#1565C0",
  },
  clearAllText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#DC3545",
    marginLeft: 4,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.5)",
    justifyContent: "flex-end",
  },
  bottomSheetContainer: {
    backgroundColor: "#FFF",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    maxHeight: "80%",
  },
  sheetHandle: {
    width: 38,
    height: 5,
    borderRadius: 3,
    backgroundColor: "#E0E0E0",
    alignSelf: "center",
    marginBottom: 14,
  },
  sheetHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 16,
  },
  sheetTitle: {
    fontSize: 18,
    fontWeight: "800",
    color: "#1A237E",
  },
  sheetCloseBtn: {
    padding: 4,
  },
  sheetBody: {
    marginBottom: 16,
  },
  filterSectionTitle: {
    fontSize: 14,
    fontWeight: "700",
    color: "#333",
    marginBottom: 10,
  },
  chipGroup: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  modalChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: "#F5F7FA",
    borderWidth: 1,
    borderColor: "#E0E5EC",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  modalChipActive: {
    backgroundColor: "#1565C0",
    borderColor: "#1565C0",
  },
  modalChipText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#555",
  },
  modalChipTextActive: {
    color: "#FFF",
  },
  sheetFooter: {
    flexDirection: "row",
    gap: 12,
    alignItems: "center",
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: "#F0F0F0",
  },
  resetFilterBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#CFD8DC",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#F8F9FA",
  },
  resetFilterText: {
    fontSize: 14,
    fontWeight: "700",
    color: "#546E7A",
  },
  applyFilterBtn: {
    flex: 2,
    paddingVertical: 14,
    borderRadius: 12,
    backgroundColor: "#1565C0",
    alignItems: "center",
    justifyContent: "center",
  },
  applyFilterText: {
    fontSize: 14,
    fontWeight: "700",
    color: "#FFF",
  },
  searchInput: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 10,
    fontSize: 14,
    color: "#1A1A1A",
  },
  emptyState: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 32,
  },
  emptyText: {
    fontSize: 16,
    color: "#999",
    marginTop: 16,
  },
  listContainer: {
    padding: 16,
  },
  procedureCard: {
    backgroundColor: "#FFF",
    borderRadius: 16,
    padding: 18,
    marginBottom: 12,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 6,
    elevation: 3,
  },
  procedureHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 12,
  },
  headerLeft: {
    flex: 1,
    marginRight: 8,
  },
  headerRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  registrationBadge: {
    backgroundColor: "#F1F3F4",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  registrationNumber: {
    fontSize: 12,
    color: "#5F6368",
    fontWeight: "600",
  },
  patientName: {
    fontSize: 20,
    fontWeight: "700",
    color: "#0B1930",
  },
  statusBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    marginBottom: 8,
  },
  statusText: {
    fontSize: 13,
    fontWeight: "600",
    flex: 1,
  },
  rescheduledChip: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 6,
    marginTop: 4,
    marginBottom: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: "#FFF3E0",
  },
  rescheduledChipTxt: {
    fontSize: 12,
    fontWeight: "600",
    color: "#E65100",
  },
  assistingChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    alignSelf: "flex-start",
    marginTop: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: "#EDE7F6",
    borderWidth: 1,
    borderColor: "#D1C4E9",
  },
  assistingChipTxt: {
    fontSize: 11,
    fontWeight: "700",
    color: "#4527A0",
  },
  filterButtonAssisted: {
    backgroundColor: "#EDE7F6",
  },
  divider: {
    height: 1,
    backgroundColor: "#F0F0F0",
    marginVertical: 12,
  },
  detailsContainer: {
    flexDirection: "row",
    alignItems: "stretch",
    marginBottom: 14,
  },
  detailsColumn: {
    flex: 1,
    gap: 18,
  },
  verticalDivider: {
    width: 1,
    backgroundColor: "#E2E8F0",
    marginHorizontal: 12,
  },
  detailItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  detailIconContainer: {
    width: 36,
    height: 36,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  detailTextContainer: {
    flex: 1,
  },
  detailLabel: {
    fontSize: 12,
    color: "#64748B",
    fontWeight: "500",
    marginBottom: 2,
  },
  detailValue: {
    fontSize: 13,
    fontWeight: "600",
    color: "#0F172A",
  },
  rejectionContainer: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFEBEE",
    padding: 12,
    borderRadius: 8,
    marginTop: 8,
    gap: 8,
  },
  rejectionText: {
    fontSize: 13,
    color: "#F44336",
    flex: 1,
  },
  // iter-Jun-2026 (v8): Zygoma / Pterygoid procedure-type pills.
  zygPillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 6,
    marginBottom: 4,
  },
  zygPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    borderWidth: 1,
    maxWidth: 240,
  },
  zygPillTxt: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  menuContainer: {
    position: "relative",
  },
  threeDotButton: {
    padding: 4,
  },
  popupMenu: {
    position: "absolute",
    top: 30,
    right: 0,
    backgroundColor: "#FFF",
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: "#1565C0",
    paddingVertical: 4,
    minWidth: 160,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 8,
    zIndex: 100,
  },
  popupItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  popupItemText: {
    fontSize: 14,
    fontWeight: "600",
  },
});
