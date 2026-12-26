import { appRole, isClinic, term } from '@/utils/clinic';
import { THEME } from '@/constants/theme';
import React, {
  useState,
  useEffect,
  createContext,
  useContext as useReactContext,
  useRef,
  useMemo,
} from "react";
import {
  View,
  Text,
  StyleSheet,
  ActivityIndicator,
  Alert,
  TextInput,
  Image,
  Modal,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  Animated as RNAnimated,
  LayoutAnimation,
  UIManager,
} from "react-native";
import { TouchableOpacity } from "@/components/Touchable";
import ScrollView from "@/components/KeyboardAwareScrollView";

if (
  Platform.OS === "android" &&
  UIManager.setLayoutAnimationEnabledExperimental
) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import RiskPill from "../../components/RiskPill";
import PatientHeaderStrip from "../../components/PatientHeaderStrip";
import CaseResearchCard from "../../components/CaseResearchCard";
import PrescriptionEditor from "../../components/PrescriptionEditor";
import EraGuidance from "../../components/EraGuidance";
import {
  computeEra,
  isAnteriorMaxillaCase,
  ERA_FACTORS,
  RISK_COLORS,
} from "../../utils/aestheticRisk";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import api, {
  getAuthFileUrl,
  mintCbctToken,
  cbctFileUrl,
  cbctViewUrl,
  getToken,
  mintFileToken,
} from "../../utils/api";
import { CaramesSeverityStrip } from "../../components/AtrophyClassificationChip";
import { useAuth } from "../../contexts/AuthContext";
import { showUploadPicker } from "../../utils/uploadPicker";
import {
  downloadConsentTemplate,
  printConsentTemplate,
} from "../../utils/consentPdf";
import { impressionRows } from "../../utils/impressionOptions";
import BackButton from "../../components/BackButton";
import NextActionCard from "../../components/case/NextActionCard";
import PhaseTabs from "../../components/case/PhaseTabs";
import { getNextAction } from "../../utils/caseNextAction";
import { isNetworkError, OFFLINE_SUBMIT_TITLE } from "../../utils/connectivity";
import { recordRecentCase } from "../../utils/recentCases";
import { findNextPending } from "../../utils/reviewQueue";
import ResubmissionChanges from "../../components/case/ResubmissionChanges";

import ImplantTraceabilityCard from "../../components/ImplantTraceabilityCard";
import RadiographThumb from "../../components/RadiographThumb";
import ReferCaseButton from "../../components/ReferCaseButton";
import ImplantInfoCard from "../../components/ImplantInfoCard";
import {
  STATUS_COLORS,
  STATUS_LABELS,
  CHECKLIST_DATA,
  PROCEDURE_TYPES,
  LOADING_TYPES,
  ARCH_CONDITION_OPTIONS,
  RIDGE_CONTOUR_OPTIONS,
  SOFT_TISSUE_OPTIONS,
  KERATINIZED_MUCOSA_OPTIONS,
  OCCLUSAL_SCHEME_OPTIONS,
  PARAFUNCTION_HABIT_OPTIONS,
  VERTICAL_DIMENSION_OPTIONS,
  TMJ_OPTIONS,
  SMILE_LINE_OPTIONS,
  GINGIVAL_BIOTYPE_OPTIONS,
  FLAP_DESIGN_OPTIONS,
  DRILLING_TYPE_OPTIONS,
  PROSTHETIC_COMPONENT_OPTIONS,
  normalizeSurgeryApproach,
  isGuidedApproach,
  FP_MATERIAL_OPTIONS,
  OVERDENTURE_ATTACHMENT_OPTIONS,
  CUSTOM_ABUTMENT_OPTIONS,
  MEDICAL_RISK_FACTORS,
  calculateMedicalRisk,
  getProstheticOptions,
  SURGERY_APPROACH_TYPES,
  GUIDED_SURGERY_TYPES,
  STATIC_GUIDE_TYPES,
  SLEEVE_TYPES,
  DYNAMIC_NAV_SYSTEMS,
} from "../../constants/checklist";
import { ASA_CLASSES, getAsaInfo } from "../../constants/asa";
import {
  OptionDesc,
  PROVISIONAL_GROUPED_OPTIONS,
  SC_ABUTMENT_TYPE_OPTIONS,
  SC_RETENTION_TYPE_OPTIONS,
  SC_CROWN_MATERIAL_OPTIONS,
} from "../../constants/singleConventional";
import {
  GROUP_A_PROSTHESIS_TYPE_OPTIONS,
  GROUP_A_ABUTMENT_TYPE_OPTIONS,
  GROUP_A_RETENTION_OPTIONS,
  GROUP_A_CROWN_MATERIAL_OPTIONS,
  GROUP_C_PROSTHETIC_PLAN_OPTIONS,
  getGroupBPlanOptions,
  getEffectiveWorkflow,
  getProvisionalOptionsForProcType,
} from "../../constants/prosthesisWorkflows";
import { canUseTutor } from "../../utils/tutorApi";
import { format } from "date-fns";
import {
  generateProcedurePDF,
  printProcedurePDF,
  generateLabSlipPDF,
  generateTerminationSummaryPDF,
  printTerminationSummaryPDF,
  generatePhase3HandoffPDF,
  printPhase3HandoffPDF,
} from "../../utils/pdfGenerator";
import { downloadPreopBriefing } from "../../utils/preopBriefingPdf";
import CaseImplantPlanning from "../../components/CaseImplantPlanning"; // iter-209: removed CaseCompletionBadge — its facts merged into the green
import ZygomaPterygoidPhase1Review from "../../components/ZygomaPterygoidPhase1Review";
import AdvancedClinicalCard from "../../components/AdvancedClinicalCard";
import TransferApprovalCard from "../../components/TransferApprovalCard";
import ContributionTimelineCard from "../../components/ContributionTimelineCard";
import FollowUpSection from "../../components/FollowUpSection";
import AugmentationSection from "../../components/AugmentationSection";
import AugmentationPhase2Review from "../../components/AugmentationPhase2Review";
import AddImplantSection from "../../components/AddImplantSection";
import ScanFilesSection from "../../components/ScanFilesSection";
import AssistantCard from "../../components/AssistantCard";
import ClinicalDiagnosisCard from "../../components/ClinicalDiagnosisCard";
// Treatment Complete banner above the timeline.
import ImplantLifecycleTimeline from "../../components/ImplantLifecycleTimeline";
import ExportPrintMenu from "../../components/ExportPrintMenu";
import Phase2EditModal from "../../components/Phase2EditModal";
import RescheduleModal from "../../components/RescheduleModal";
import AugmentationChecklist from "../../components/AugmentationChecklist";
import ClinicalEvaluationBanner from "../../components/ClinicalEvaluationBanner";
import EndTreatmentPendingBanner from "../../components/EndTreatmentPendingBanner";
import PatientHistoryStrip from "../../components/PatientHistoryStrip";
import PatientPhotographSection from "../../components/photos/PatientPhotographSection";
import CasePresentationSection from "../../components/CasePresentationSection";
import TorqueSection from "../../components/torque/TorqueSection";
import TorqueWarningsCard from "../../components/torque/TorqueWarningsCard";
import LoadingDatesCard from "../../components/torque/LoadingDatesCard";
import TorqueComparisonCard from "../../components/torque/TorqueComparisonCard";
import { composePhase1Plan, provisionalStages, immediateLoadingDone } from "../../utils/prostheticPlan";
import Phase3TorqueCard from "../../components/torque/Phase3TorqueCard";
import ScrewCheckSection from "../../components/torque/ScrewCheckSection";
import StaffPickerRow from "../../components/StaffPickerRow";
import { uploadConsentFile, consentUploadError } from "../../utils/consentUpload";
import PulsingDoubleArrow from "../../components/onboarding/primitives/PulsingDoubleArrow";
import AsyncStorage from "@react-native-async-storage/async-storage";
import SiteDetailsCard, { Phase2GraftBySite } from "../../components/SiteDetailsCard";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withSequence,
  withDelay,
  runOnJS,
} from "react-native-reanimated";
import * as Linking from "expo-linking";
import { notify } from '../../utils/toast';
import ToastHost from '../../components/ToastHost';

// Edit mode context for passing edit state to InfoRow
const EditContext = createContext<{
  isEditMode: boolean;
  editingField: string | null;
  editValues: Record<string, any>;
  saving: boolean;
  procedure: any;
  startEdit: (field: string, value: any) => void;
  saveField: (field: string) => void;
  cancelEdit: () => void;
  setEditValues: React.Dispatch<React.SetStateAction<Record<string, any>>>;
} | null>(null);

/**
 * Map a procedure status → the cumulative phase trail to render in the
 * top-of-case breadcrumb pill: every phase the case has visibly entered,
 * with `currentIndex` marking the active one (haloed + animated chevron
 * leading into it). Final entry "Done" appears only on completion.
 */
function getProgressTrail(
  status: string,
  caseOrigin?: string,
): { phases: string[]; currentIndex: number } {
  // iter-225: existing-implant cases skip Phase 2 (surgery already done in the
  // past — captured in the existing_implants[] array on Phase 1 instead).
  const isExisting = caseOrigin === "existing_implants";
  if (["draft", "pending_phase1"].includes(status)) {
    return { phases: ["Phase 1"], currentIndex: 0 };
  }
  if (["phase1_approved", "pending_phase2"].includes(status)) {
    return isExisting
      ? { phases: ["Phase 1", "Phase 3"], currentIndex: 1 }
      : { phases: ["Phase 1", "Phase 2"], currentIndex: 1 };
  }
  if (["phase2_approved", "pending_stage2_surgical"].includes(status)) {
    return isExisting
      ? { phases: ["Phase 1", "Phase 3"], currentIndex: 1 }
      : { phases: ["Phase 1", "Phase 2", "Phase 3"], currentIndex: 2 };
  }
  if (
    [
      "stage2_surgical_approved",
      "pending_stage2_prosthetic",
      "stage2_prosthetic_step1_approved",
      "pending_final_delivery",
    ].includes(status)
  ) {
    return isExisting
      ? { phases: ["Phase 1", "Phase 3", "Phase 4"], currentIndex: 2 }
      : {
          phases: ["Phase 1", "Phase 2", "Phase 3", "Phase 4"],
          currentIndex: 3,
        };
  }
  if (status === "completed") {
    return isExisting
      ? { phases: ["Phase 1", "Phase 3", "Phase 4", "Done"], currentIndex: 3 }
      : {
          phases: ["Phase 1", "Phase 2", "Phase 3", "Phase 4", "Done"],
          currentIndex: 4,
        };
  }
  return { phases: ["Phase 1"], currentIndex: 0 };
}

/**
 * Legacy helper kept for callers that still ask for the "current/next" pair
 * (used elsewhere in this file for phase-specific banners). Derives from the
 * trail so both stay in sync.
 */
function getProgressPair(
  status: string,
  caseOrigin?: string,
): { current: string; next: string | null } {
  const { phases, currentIndex } = getProgressTrail(status, caseOrigin);
  const current = phases[currentIndex];
  if (status === "completed") return { current: "Done", next: null };
  // iter-225: respect the same skip-Phase-2 rule when computing "next".
  const labels =
    caseOrigin === "existing_implants"
      ? ["Phase 1", "Phase 3", "Phase 4", "Done"]
      : ["Phase 1", "Phase 2", "Phase 3", "Phase 4", "Done"];
  const idx = labels.indexOf(current);
  const next = idx >= 0 && idx < labels.length - 1 ? labels[idx + 1] : null;
  return { current, next };
}

// ─── Field Options Map ───────────────────────────────────
// Maps fieldKey → picker config. When editing a field present here,
// InfoRow renders a Dropdown/Chip picker constrained to these options
// (instead of a free-text TextInput).
type FieldOptionsConfig = {
  options: string[] | { value: string; label: string }[];
  multi?: boolean; // multi-select array (e.g. loading_type)
  bool?: boolean; // Yes/No → store true/false
  // Sibling free-text field used when "Other" is picked (e.g.
  // sc_abutment_type → sc_abutment_type_other). Cleared on any other choice.
  otherKey?: string;
};

// Flatten {label}/grouped option lists from the workflow constants into the
// plain label list the picker uses (deduped, "Other" kept last).
const labelsOf = (
  list:
    | Array<OptionDesc | { group: string; options: OptionDesc[] }>
    | null
    | undefined,
): string[] => {
  const out: string[] = [];
  for (const item of list || []) {
    const opts = "options" in item ? item.options : [item as OptionDesc];
    for (const o of opts)
      if (o?.label && !out.includes(o.label)) out.push(o.label);
  }
  const i = out.indexOf("Other");
  if (i >= 0) out.splice(i, 1);
  out.push("Other");
  return out;
};

// iter-Feb-2026 workflow plan fields (Phase 1) — options depend on the
// case's effective workflow (SC / Group A / B / C).
const WORKFLOW_PLAN_FIELDS: Record<string, (proc: any) => string[] | null> = {
  sc_abutment_type: () => labelsOf(SC_ABUTMENT_TYPE_OPTIONS),
  sc_retention_type: () => labelsOf(SC_RETENTION_TYPE_OPTIONS),
  sc_crown_material: () => labelsOf(SC_CROWN_MATERIAL_OPTIONS),
  ma_prosthesis_type: () => labelsOf(GROUP_A_PROSTHESIS_TYPE_OPTIONS),
  ma_abutment_type: () => labelsOf(GROUP_A_ABUTMENT_TYPE_OPTIONS),
  ma_retention_type: () => labelsOf(GROUP_A_RETENTION_OPTIONS),
  ma_crown_material: () => labelsOf(GROUP_A_CROWN_MATERIAL_OPTIONS),
  fa_prosthetic_plan: (p) =>
    labelsOf(getGroupBPlanOptions(p?.implant_procedure_type)),
  zp_prosthetic_plan: () => labelsOf(GROUP_C_PROSTHETIC_PLAN_OPTIONS),
  type_of_provisional: (p) => {
    const wf = getEffectiveWorkflow(p?.implant_procedure_type, p?.num_implants);
    if (wf === "SC") return labelsOf(PROVISIONAL_GROUPED_OPTIONS);
    const list = getProvisionalOptionsForProcType(
      p?.implant_procedure_type || "",
    );
    return list ? labelsOf(list) : labelsOf(PROVISIONAL_GROUPED_OPTIONS);
  },
};

const FIELD_OPTIONS: Record<string, FieldOptionsConfig> = {
  // Patient / Demographics
  sex: { options: ["Male", "Female"] },
  periodontal_status: { options: ["Good", "Fair", "Poor"] },

  // Procedure Details
  implant_procedure_type: { options: PROCEDURE_TYPES },
  // iter-307: in-place edit for Number-of-Implants sub-choice
  num_implants: { options: ["Single Implant", "Multiple Implants"] },
  overdenture_type: {
    options: ["Implant Retained Overdenture", "Implant Supported Overdenture"],
  },
  arch: { options: ["Maxillary", "Mandibular"] },
  loading_type: { options: LOADING_TYPES, multi: true },
  // iter-387: surgical-approach cascade (Phase 1 plan).
  procedure_surgery_type: { options: SURGERY_APPROACH_TYPES },
  guided_surgery_type: { options: GUIDED_SURGERY_TYPES },
  static_guide_type: { options: STATIC_GUIDE_TYPES },
  sleeve_type: { options: SLEEVE_TYPES },
  dynamic_nav_system: { options: DYNAMIC_NAV_SYSTEMS },

  // Clinical Examination
  arch_condition: { options: ARCH_CONDITION_OPTIONS },
  ridge_contour: { options: RIDGE_CONTOUR_OPTIONS },
  soft_tissue_thickness: { options: SOFT_TISSUE_OPTIONS },
  keratinized_mucosa: { options: KERATINIZED_MUCOSA_OPTIONS },

  // Occlusal Analysis
  occlusal_scheme: { options: OCCLUSAL_SCHEME_OPTIONS },
  parafunction_habit: { options: PARAFUNCTION_HABIT_OPTIONS },
  vertical_dimension: { options: VERTICAL_DIMENSION_OPTIONS },
  opposing_dentition: {
    options: [
      "Natural Dentition",
      "Fixed Partial Denture",
      "Fixed Implant Prosthesis",
      "Removable Prosthesis",
      "Edentulous",
    ],
  },
  opposing_arch: {
    options: [
      "Natural Dentition",
      "Fixed Partial Denture",
      "Fixed Implant Prosthesis",
      "Removable Prosthesis",
      "Edentulous",
    ],
  },
  tmj: { options: TMJ_OPTIONS },

  // Aesthetic Risk
  smile_line: { options: SMILE_LINE_OPTIONS },
  gingival_biotype: { options: GINGIVAL_BIOTYPE_OPTIONS },

  // Medical Assessment (nested) — handled per-field
  "medical_assessment.diabetes": {
    options: ["No", "Controlled", "Uncontrolled"],
  },
  "medical_assessment.smoking": {
    options: ["No", "Light (<10/day)", "Heavy (>10/day)"],
  },
  "medical_assessment.anticoagulant": { options: ["No", "Yes"] },
  "medical_assessment.osteoporosis": { options: ["No", "Yes"] },
  "medical_assessment.radiation": { options: ["No", "Yes"] },

  // Phase 2 — Surgical
  "phase2_data.anesthesia_adequate": { options: ["Yes", "No"] },
  "phase2_data.flap_design": { options: FLAP_DESIGN_OPTIONS },
  "phase2_data.drilling_type": { options: DRILLING_TYPE_OPTIONS },
  // iter-391: actual guided-drilling cascade (mirrors the Phase 1 plan).
  "phase2_data.drilling_guided_surgery_type": { options: GUIDED_SURGERY_TYPES },
  "phase2_data.drilling_static_guide_type": { options: STATIC_GUIDE_TYPES },
  "phase2_data.drilling_sleeve_type": { options: SLEEVE_TYPES },
  "phase2_data.drilling_dynamic_nav_system": { options: DYNAMIC_NAV_SYSTEMS },
  "phase2_data.implant_seated_correctly": {
    options: ["Yes", "No"],
    bool: true,
  },
  "phase2_data.bone_graft_used": { options: ["Yes", "No"], bool: true },
  "phase2_data.prosthetic_component": { options: PROSTHETIC_COMPONENT_OPTIONS },
  // iter-311: child fields revealed by the prosthetic_component cascade.
  // Free-text numeric for cuff height; dropdown for prosthesis type
  // (options resolved dynamically — see resolveFieldOptions for the
  // Phase-1-procedure-aware list).
  "phase2_data.healing_abutment_cuff_height": { numeric: true } as any,
  "phase2_data.prosthesis_type": { options: ["Fixed", "Removable"] },
  "phase2_data.sutures_placed": { options: ["Yes", "No"], bool: true },
  "phase2_data.hemostasis_achieved": { options: ["Yes", "No"], bool: true },

  // Phase 4 Step 1 — Prosthetic
  "phase4_step1_data.prosthetic_material": { options: FP_MATERIAL_OPTIONS },
  "phase4_step1_data.overdenture_attachment": {
    options: OVERDENTURE_ATTACHMENT_OPTIONS,
  },
  "phase4_step1_data.custom_abutment": { options: CUSTOM_ABUTMENT_OPTIONS },
  "phase4_step1_data.impression_type": {
    options: [
      { value: "intraoral_scans", label: "Intraoral Scans" },
      { value: "conventional_impressions", label: "Conventional Impressions" },
    ],
  },
  "phase4_step1_data.payment_complete": { options: ["Yes", "No"], bool: true },
  "phase4_step1_data.components_available": {
    options: ["Yes", "No"],
    bool: true,
  },
};

// Resolve options at runtime for fields whose options depend on other fields
function resolveFieldOptions(
  fieldKey: string,
  procedure: any,
): FieldOptionsConfig | null {
  // Dynamic: Prosthetic Plan depends on procedure_type + loading_type + num_implants (iter-307)
  if (fieldKey === "prosthetic_plan" && procedure?.implant_procedure_type) {
    const opts = getProstheticOptions(
      procedure.implant_procedure_type,
      procedure.loading_type || [],
      procedure.num_implants || "",
    );
    return opts.length > 0 ? { options: opts } : null;
  }
  if (
    fieldKey === "final_prosthetic_plan" ||
    fieldKey === "phase4_step1_data.final_prosthetic_plan"
  ) {
    if (procedure?.implant_procedure_type) {
      const opts = getProstheticOptions(
        procedure.implant_procedure_type,
        procedure.loading_type || [],
        procedure.num_implants || "",
      );
      return opts.length > 0 ? { options: opts } : null;
    }
    return null;
  }
  if (WORKFLOW_PLAN_FIELDS[fieldKey]) {
    const opts = WORKFLOW_PLAN_FIELDS[fieldKey](procedure);
    return opts && opts.length > 0
      ? { options: opts, otherKey: `${fieldKey}_other` }
      : null;
  }
  if (fieldKey.startsWith("aesthetic_risk.")) {
    const factorKey = fieldKey.split(".").pop() as string;
    const f = ERA_FACTORS.find((x) => x.key === factorKey);
    return f ? { options: f.options.map((o) => o.value) } : null;
  }
  return FIELD_OPTIONS[fieldKey] || null;
}

// Open a document URL for viewing. `Linking.openURL` hands PDFs to Android's
// ACTION_VIEW resolver, which on many devices shows a bare "Open/Download"
// stub screen instead of actually rendering the file (Chrome isn't always
// the resolver, and even when it is, some devices route .pdf straight to a
// separate viewer app). Downloading the bytes locally and handing them to
// the native share/open sheet skips that stub entirely — the OS opens the
// file directly (or lets the user pick a viewer) with no intermediate page.
// Images are left on the browser path since inline image viewing in-browser
// already works fine and doesn't hit this bug.
async function openDocument(url: string, filename: string) {
  const isPdf = /\.pdf($|\?)/i.test(filename);
  if (!isPdf) {
    await Linking.openURL(url);
    return;
  }
  try {
    const localUri = `${FileSystem.cacheDirectory}${filename.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
    const { uri } = await FileSystem.downloadAsync(url, localUri);
    if (await Sharing.isAvailableAsync()) {
      await Sharing.shareAsync(uri, {
        mimeType: "application/pdf",
        UTI: "com.adobe.pdf",
      });
    } else {
      await Linking.openURL(url); // fallback if sharing isn't available on this device
    }
  } catch {
    await Linking.openURL(url); // download/share failed — fall back to the old behavior
  }
}

/** Photo section for phase n shows on the case page once that phase has been
 * submitted (during filling it lives at the end of the phase form). */
const PHOTO_SUBMITTED_PHASE: Record<string, number> = {
  draft: 1, pending_phase1: 1, rejected: 1, phase1_approved: 1,
  rejected_phase1: 1, pending_phase1_approval: 1, augmentation_in_progress: 1, permanently_rejected: 1,
  pending_phase2: 2, phase2_approved: 2,
  pending_stage2_surgical: 3, stage2_surgical_approved: 3,
  pending_stage2_prosthetic: 4, stage2_prosthetic_step1_approved: 4, pending_final_delivery: 4,
};
function photoPhaseVisible(status: string, phase: number): boolean {
  return phase <= (PHOTO_SUBMITTED_PHASE[status] ?? 5);
}

export default function ProcedureDetailScreen() {
  const { id, edit, anchor } = useLocalSearchParams();
  const { user } = useAuth();
  const router = useRouter();

  const [procedure, setProcedure] = useState<any>(null);
  // Bumped whenever a screw-torque section saves so the comparison card refetches while open.
  const [torqueVersion, setTorqueVersion] = useState(0);
  const torqueSaved = () => setTorqueVersion((v) => v + 1);
  const [loading, setLoading] = useState(true);
  const [noAccess, setNoAccess] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  // iter-269: reschedule modal toggled from the Schedule section header.
  const [showReschedule, setShowReschedule] = useState(false);
  const [showRejectDialog, setShowRejectDialog] = useState(false);
  const [rejectionReason, setRejectionReason] = useState("");
  const [rejectionType, setRejectionType] = useState<
    "permanent" | "reconsider" | null
  >(null);
  const [pdfLoading, setPdfLoading] = useState(false);
  // iter-329: Pre-Op Briefing PDF (Sinus Lift only) — local spinner so
  // the button doesn't fight with the Case Report's pdfLoading state.
  const [preopLoading, setPreopLoading] = useState(false);
  // iter-196: free-text note entered on case-detail right before the
  // Generate-Lab-Slip click. Optional. Limited to 150 words. Passed
  // into the slip generator as `lab_slip_note` so the PDF can render it.
  const [labSlipNote, setLabSlipNote] = useState("");
  const [activeReferral, setActiveReferral] = useState<any>(null);
  const [approvalComment, setApprovalComment] = useState("");
  const [authToken, setAuthToken] = useState("");
  const [cbctToken, setCbctToken] = useState("");
  const [smartPlannerReport, setSmartPlannerReport] = useState<any>(null);
  const [smartPlannerLoading, setSmartPlannerLoading] = useState(false);
  const [showSmartPlanner, setShowSmartPlanner] = useState(false);
  const [aiSummary, setAiSummary] = useState("");
  const [aiSummaryLoading, setAiSummaryLoading] = useState(false);
  // ── AI Summary editing state (Clinical + Surgical) ─────────────────
  const [editingAiClinical, setEditingAiClinical] = useState(false);
  const [editingAiSurgical, setEditingAiSurgical] = useState(false);
  const [aiSurgicalOpen, setAiSurgicalOpen] = useState(false);
  const [aiClinicalDraft, setAiClinicalDraft] = useState("");
  const [aiSurgicalDraft, setAiSurgicalDraft] = useState("");
  const [aiSavingClinical, setAiSavingClinical] = useState(false);
  const [aiSavingSurgical, setAiSavingSurgical] = useState(false);
  const [aiSurgicalLoading, setAiSurgicalLoading] = useState(false);
  const [aiChatVisible, setAiChatVisible] = useState(false);
  // iter-276: pulse animation removed — case-detail AI FAB stays stable.
  const [aiChatHistory, setAiChatHistory] = useState<any[]>([]);
  const [aiChatInput, setAiChatInput] = useState("");
  const [aiChatSending, setAiChatSending] = useState(false);
  const aiChatScrollRef = useRef<ScrollView | null>(null);
  // Main page scroller — used by the case-detail progress pill to jump
  // straight to the current phase's section when tapped.
  const mainScrollRef = useRef<ScrollView | null>(null);
  // y-positions of each phase section (recorded via onLayout). Indexed by
  // the same keys returned by getProgressPair().current.
  const phaseAnchors = useRef<Record<string, number>>({});
  const transferAnchorY = useRef<number>(0);

  // Edit mode state
  const isEditMode =
    edit === "true" &&
    (user?.role === "implant_incharge" ||
      user?.role === "supervisor" ||
      user?.role === "administrator");
  const [editingField, setEditingField] = useState<string | null>(null);
  const [editValues, setEditValues] = useState<Record<string, any>>({});
  const [saving, setSaving] = useState(false);
  const [showEditHistory, setShowEditHistory] = useState(false);
  // Bottom-sheet for Implant In-Charge's "Edit Patient Consent Form" on any
  // case they didn't schedule. Exposes Reprint + Upload actions.
  const [showInchargeConsentEdit, setShowInchargeConsentEdit] = useState(false);
  const [uploadingConsent, setUploadingConsent] = useState(false);
  // Phase 2 edit-request (reviewer side — supervisor/in-charge open modal when student flags an issue)
  const [showPhase2EditModal, setShowPhase2EditModal] = useState(false);

  // AI Exit Summary (only for `treatment_ended` cases). Auto-generated
  // on first load, editable by case owner / supervisor / in-charge / admin.
  const [exitSummaryLoading, setExitSummaryLoading] = useState(false);
  const [editingExitSummary, setEditingExitSummary] = useState(false);
  const [exitSummaryDraft, setExitSummaryDraft] = useState("");
  const [savingExitSummary, setSavingExitSummary] = useState(false);

  // ── Phase Accordion Collapse State ──────────────────────────────────────────
  // Determine smart defaults: collapse completed prior phases, keep active open.
  const getInitialCollapsed = (status: string | undefined) => {
    const s = status || "";
    const p1done = !["draft", "pending_phase1"].includes(s);
    const p2done = [
      "phase2_approved",
      "pending_phase3",
      "phase3_approved",
      "pending_phase4_step1",
      "phase4_step1_approved",
      "pending_phase4_step2",
      "phase4_step2_approved",
      "completed",
      "treatment_ended",
    ].includes(s);
    const p3done = [
      "phase3_approved",
      "pending_phase4_step1",
      "phase4_step1_approved",
      "pending_phase4_step2",
      "phase4_step2_approved",
      "completed",
      "treatment_ended",
    ].includes(s);
    const p4done = ["completed", "treatment_ended"].includes(s);
    return { p1: p1done, p2: p2done, p3: p3done, p4: p4done };
  };

  const [collapsedPhases, setCollapsedPhases] = useState<{
    p1: boolean;
    p2: boolean;
    p3: boolean;
    p4: boolean;
  }>({ p1: false, p2: false, p3: false, p4: false });

  // Re-apply smart defaults whenever the procedure status changes (e.g. after load)
  const [phasesInitialized, setPhasesInitialized] = useState(false);

  // Patient header strip → tap a risk pill to open Phase 1 and scroll to that
  // section. Measured against the scroll content (not summed onLayout
  // offsets), so nesting inside Phase 1 doesn't throw the position off.
  const eraSectionRef = useRef<View | null>(null);
  const medicalSectionRef = useRef<View | null>(null);
  const jumpToPhase1Section = (target: React.RefObject<View | null>) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setCollapsedPhases((prev) => ({ ...prev, p1: false }));
    setTimeout(() => {
      const scroll: any = mainScrollRef.current;
      const inner = scroll?.getInnerViewRef?.() ?? scroll?.getInnerViewNode?.();
      const node: any = target.current;
      if (!scroll || !inner || !node?.measureLayout) return;
      try {
        node.measureLayout(
          inner,
          (_x: number, y: number) =>
            scroll.scrollTo({ y: Math.max(0, y - 12), animated: true }),
          () => {},
        );
      } catch {}
    }, 350);
  };

  // ── "What's next" card and phase tabs (UI/UX plan item 3) ──────────────
  // Zero-size markers placed just above the controls the card points to.
  // The card scrolls to them; the controls keep their own gates.
  const nextAnchorRefs = useRef<Record<string, View | null>>({});
  const scrollToAnchor = (key: string, offset = 12) => {
    if (Platform.OS === "web" && typeof document !== "undefined") {
      const el = document.querySelector(`[data-testid="${key}"]`) as HTMLElement | null;
      if (!el) return;
      let p: HTMLElement | null = el.parentElement;
      while (p && p !== document.body) {
        const st = window.getComputedStyle(p);
        if ((st.overflowY === "auto" || st.overflowY === "scroll") && p.scrollHeight > p.clientHeight + 8) break;
        p = p.parentElement;
      }
      if (!p || p === document.body) { el.scrollIntoView({ behavior: "smooth", block: "start" }); return; }
      // react-native-web replaces the scroller's scrollTo with the RN
      // signature, so animate scrollTop directly.
      const scroller = p;
      const to = Math.max(0, el.getBoundingClientRect().top - p.getBoundingClientRect().top + p.scrollTop - offset);
      const from = scroller.scrollTop;
      const t0 = Date.now();
      const dur = Math.min(550, 250 + Math.abs(to - from) * 0.25);
      const step = () => {
        const k = Math.min(1, (Date.now() - t0) / dur);
        scroller.scrollTop = from + (to - from) * (1 - Math.pow(1 - k, 3));
        if (k < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
      return;
    }
    const scroll: any = mainScrollRef.current;
    const inner = scroll?.getInnerViewRef?.() ?? scroll?.getInnerViewNode?.();
    const node: any = nextAnchorRefs.current[key];
    if (!scroll || !inner || !node?.measureLayout) return;
    try {
      node.measureLayout(inner, (_x: number, y: number) => scroll.scrollTo({ y: Math.max(0, y - offset), animated: true }), () => {});
    } catch {}
  };
  const anchorRef = (key: string) => (r: View | null) => { nextAnchorRefs.current[key] = r; };
  // UI/UX plan item 6: remember this case for "Recent cases" in search.
  useEffect(() => {
    if (procedure?.status) recordRecentCase(String(user?.id || (user as any)?._id || ""), procedure);
  }, [procedure?.id, procedure?._id, procedure?.status]);
  const nextAction = useMemo(
    () => getNextAction(procedure, user ? { id: String(user.id || (user as any)._id || ""), role: user.role } : null),
    [procedure, user],
  );
  // UI/UX plan item 8: the reviewer's next waiting case, for "Approve & open next".
  const [reviewQueue, setReviewQueue] = useState<{ nextId: string | null; waiting: number } | null>(null);
  useEffect(() => {
    const uidStr = String(user?.id || (user as any)?._id || "");
    if (!nextAction?.mine || nextAction.target !== "approve" || !uidStr) { setReviewQueue(null); return; }
    let alive = true;
    findNextPending({ id: uidStr, role: user?.role }, String(id))
      .then((q) => { if (alive) setReviewQueue(q); })
      .catch(() => { if (alive) setReviewQueue(null); });
    return () => { alive = false; };
  }, [nextAction?.mine, nextAction?.target, id]);
  const goToNextAction = () => {
    const t = nextAction?.target;
    if (!t) return;
    if (t === "draft") { router.push(`/(tabs)/new-procedure?draftId=${id}` as any); return; }
    const key = t === "approve" ? "anchor-approve" : t === "cta" ? "anchor-cta" : t === "revision" ? "anchor-revision" : "anchor-followup";
    scrollToAnchor(key);
  };
  const scrollToPhaseTab = (n: number) => {
    if (n === 5) { scrollToAnchor("anchor-followup"); return; }
    const key = `p${n}` as "p1" | "p2" | "p3" | "p4";
    setCollapsedPhases((prev) => {
      if (!prev[key]) return prev;
      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
      return { ...prev, [key]: false };
    });
    setTimeout(() => {
      if (Platform.OS === "web") { scrollToAnchor(`phase${n}-accordion-header`, 8); return; }
      const y = phaseAnchors.current[key];
      if (typeof y === "number") mainScrollRef.current?.scrollTo({ y: Math.max(0, y - 8), animated: true });
    }, 350);
  };

  const togglePhase = (key: "p1" | "p2" | "p3" | "p4") => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setCollapsedPhases((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const expandAllPhases = () => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setCollapsedPhases({ p1: false, p2: false, p3: false, p4: false });
  };

  const collapseAllPhases = () => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setCollapsedPhases({ p1: true, p2: true, p3: true, p4: true });
  };

  const getPhaseBadge = (
    phaseKey: "p1" | "p2" | "p3" | "p4",
    status: string | undefined,
  ): { label: string; color: string; bg: string } => {
    const s = status || "";
    if (phaseKey === "p1") {
      if (["draft", "pending_phase1"].includes(s))
        return { label: "In Progress", color: THEME.colors.primary, bg: THEME.colors.primarySubtle };
      if (s === "phase1_rejected")
        return { label: "Rejected", color: THEME.colors.danger, bg: THEME.colors.dangerLight };
      return { label: "Approved", color: THEME.colors.success, bg: THEME.colors.successLight };
    }
    if (phaseKey === "p2") {
      if (
        ![
          "phase1_approved",
          "pending_phase2",
          "phase2_submitted",
          "phase2_approved",
          "pending_phase3",
          "phase3_approved",
          "pending_phase4_step1",
          "phase4_step1_approved",
          "pending_phase4_step2",
          "phase4_step2_approved",
          "completed",
          "treatment_ended",
        ].includes(s)
      )
        return { label: "Not Started", color: THEME.colors.textMuted, bg: THEME.colors.background };
      if (["phase1_approved", "pending_phase2", "phase2_submitted"].includes(s))
        return { label: "In Progress", color: THEME.colors.teal, bg: THEME.colors.tealLight };
      if (s === "phase2_rejected")
        return { label: "Rejected", color: THEME.colors.danger, bg: THEME.colors.dangerLight };
      return { label: "Approved", color: THEME.colors.success, bg: THEME.colors.successLight };
    }
    if (phaseKey === "p3") {
      if (
        ![
          "phase3_submitted",
          "phase3_approved",
          "pending_phase4_step1",
          "phase4_step1_approved",
          "pending_phase4_step2",
          "phase4_step2_approved",
          "completed",
          "treatment_ended",
        ].includes(s)
      ) {
        if (["phase2_approved", "pending_phase3"].includes(s))
          return { label: "In Progress", color: THEME.colors.success, bg: THEME.colors.successLight };
        return { label: "Not Started", color: THEME.colors.textMuted, bg: THEME.colors.background };
      }
      return { label: "Approved", color: THEME.colors.success, bg: THEME.colors.successLight };
    }
    // p4
    if (["completed", "treatment_ended"].includes(s))
      return { label: "Completed", color: THEME.colors.success, bg: THEME.colors.successLight };
    if (
      [
        "pending_phase4_step1",
        "phase4_step1_approved",
        "pending_phase4_step2",
        "phase4_step2_approved",
      ].includes(s)
    )
      return { label: "In Progress", color: THEME.colors.warning, bg: THEME.colors.warningLight };
    return { label: "Not Started", color: THEME.colors.textMuted, bg: THEME.colors.background };
  };
  // ────────────────────────────────────────────────────────────────────────────

  const uploadConsentForProcedure = async () => {
    try {
      const picked = await showUploadPicker([
        "application/pdf",
        "image/png",
        "image/jpeg",
        "image/heic",
        "image/heif",
      ]);
      if (!picked) return;
      setUploadingConsent(true);
      await uploadConsentFile(String(id), picked);
      // Reload through GET so the case keeps its computed fields (id, active
      // implants, referral) — the upload response is the raw record.
      await loadProcedure();
      notify(
        "Uploaded",
        "Patient consent form uploaded. Phase 2 is now unlocked.",
      );
    } catch (err: any) {
      notify("Upload Failed", consentUploadError(err));
    } finally {
      setUploadingConsent(false);
    }
  };

  const canEditField = (fieldKey?: string) => {
    if (!isEditMode) return false;
    if (procedure?.status === "completed") return false;

    const isReferredToMyDept = !!(
      procedure?.department_id &&
      user?.department_id &&
      procedure?.department_id !== user?.department_id
    );

    if (isReferredToMyDept || activeReferral) {
      const assignedPhase = activeReferral?.assigned_phase_num || 2;
      if (fieldKey) {
        let fieldPhase = 1;
        if (
          fieldKey.startsWith("phase2_data") ||
          fieldKey.startsWith("torque_values") ||
          fieldKey === "bone_graft_used"
        ) {
          fieldPhase = 2;
        } else if (
          fieldKey.startsWith("phase3_data") ||
          fieldKey.startsWith("stage2_surgical") ||
          fieldKey.startsWith("stage2_prosthetic") ||
          fieldKey === "isq_value"
        ) {
          fieldPhase = 3;
        } else if (
          fieldKey.startsWith("phase4") ||
          fieldKey === "final_prosthetic_plan"
        ) {
          fieldPhase = 4;
        }

        if (fieldPhase !== assignedPhase) {
          return false;
        }
      }
    }

    return true;
  };

  const startEdit = (fieldKey: string, currentValue: any) => {
    setEditingField(fieldKey);
    setEditValues((prev) => ({ ...prev, [fieldKey]: currentValue }));
  };

  const saveField = async (fieldKey: string) => {
    setSaving(true);
    try {
      // Resolve raw input value, converting Yes/No → bool where configured
      const cfg = resolveFieldOptions(fieldKey, procedure);
      let rawValue = editValues[fieldKey];
      if (cfg?.bool) {
        if (rawValue === "Yes") rawValue = true;
        else if (rawValue === "No") rawValue = false;
      }
      const fields: any = {};
      if (cfg?.otherKey) {
        const otherText = String(editValues[`${fieldKey}::other`] ?? "").trim();
        if (rawValue === "Other" && !otherText) {
          notify("Missing", "Please describe the option under 'Other'.");
          return;
        }
        // Clear the old "Other" text when a listed option is chosen, so the
        // case screen doesn't keep showing "Other — …".
        fields[cfg.otherKey] = rawValue === "Other" ? otherText : "";
      }
      // Support nested field paths like "phase2_data.torque_values" and deeper
      // ones like "aesthetic_risk.sites.11.infection_at_site" (deep-merged copy).
      if (fieldKey.includes(".")) {
        const parts = fieldKey.split(".");
        const parent = parts[0];
        const clone = JSON.parse(JSON.stringify(procedure[parent] || {}));
        let cur = clone;
        for (let i = 1; i < parts.length - 1; i++) {
          if (!cur[parts[i]] || typeof cur[parts[i]] !== "object")
            cur[parts[i]] = {};
          cur = cur[parts[i]];
        }
        cur[parts[parts.length - 1]] = rawValue;
        fields[parent] = clone;
      } else {
        fields[fieldKey] = rawValue;
      }
      console.log("[saveField] PATCH fields:", JSON.stringify(fields));
      const res = await api.patch(`/procedures/${id}/edit-fields`, { fields });
      console.log(
        "[saveField] response phase2_data:",
        JSON.stringify(res.data?.phase2_data),
      );
      setProcedure(res.data);
      setEditingField(null);
      notify("Saved", "Field updated successfully");
    } catch (e: any) {
      console.log(
        "[saveField] error:",
        JSON.stringify(e.response?.data || e.message),
      );
      notify("Error", e.response?.data?.detail || "Failed to save");
    } finally {
      setSaving(false);
    }
  };

  const cancelEdit = () => {
    setEditingField(null);
  };

  // Persist the "pill hint seen" flag — kept as a top-level helper so it can
  // be invoked via runOnJS from a reanimated callback (worklet → JS thread).
  const persistPillHintSeen = () => {
    AsyncStorage.setItem("case_pill_hint_seen_v1", "1").catch(() => {});
  };

  // EditableInfoRow uses context-aware InfoRow (no longer needed as separate wrapper)
  // All InfoRow components automatically show pencil icons in edit mode via EditContext

  useEffect(() => {
    getToken("access_token").then((t) => setAuthToken(t || ""));
  }, []);

  // Mint one procedure-scoped CBCT token (QR-code mechanism) so thumbnails and the
  // View buttons load via the public /cbct/file route — no auth header, no JWT in URL.
  useEffect(() => {
    const hasCbct = procedure?.cbct_files?.length > 0 || !!procedure?.cbct_file;
    if (hasCbct && id) {
      mintCbctToken(id as string)
        .then(setCbctToken)
        .catch(() => {});
    }
  }, [procedure?.cbct_files, procedure?.cbct_file, id]);

  useEffect(() => {
    // user is null for a moment when the case is opened from a direct link;
    // loadProcedure does nothing until the sign-in is restored.
    loadProcedure();
  }, [id, user?.id]);

  // Initialize collapsed phases with smart defaults once procedure loads (first load only)
  useEffect(() => {
    if (procedure && !phasesInitialized) {
      setCollapsedPhases(getInitialCollapsed(procedure.status));
      setPhasesInitialized(true);
    }
  }, [procedure, phasesInitialized]);

  // iter-379: When the case is opened via a transfer notification deep-link
  // (?anchor=transfer|handoff), auto-scroll to the TransferApprovalCard once
  // both the procedure has loaded and the anchor's layout has been measured.
  useEffect(() => {
    if (!anchor || !procedure) return;
    const wants = String(anchor).toLowerCase();
    if (wants === "followup") {
      const t = setTimeout(() => scrollToAnchor("anchor-followup"), 700);
      return () => clearTimeout(t);
    }
    if (wants !== "transfer" && wants !== "handoff") return;
    const timer = setTimeout(() => {
      const y = transferAnchorY.current;
      if (y > 0 && mainScrollRef.current) {
        try {
          mainScrollRef.current.scrollTo({
            y: Math.max(0, y - 80),
            animated: true,
          });
        } catch {
          /* no-op */
        }
      }
    }, 450); // wait for the ScrollView layout pass to settle
    return () => clearTimeout(timer);
  }, [anchor, procedure]);

  // ── One-time pulse hint on the case-detail progress pill ──
  // The first time a user lands on a case where a phase is in flight (pill is
  // tappable), we bounce the pill twice so they discover that tapping it jumps
  // them to that phase's section. After the animation, persist a flag so it
  // never plays again — discoverability without nagging.
  const PILL_HINT_KEY = "case_pill_hint_seen_v1";
  const pillScale = useSharedValue(1);
  useEffect(() => {
    if (!procedure?.status) return;
    const pair = getProgressPair(procedure.status, procedure.case_origin);
    const tappable =
      ["Phase 1", "Phase 2", "Phase 3", "Phase 4"].includes(pair.current) &&
      !!pair.next;
    if (!tappable) return;
    let cancelled = false;
    AsyncStorage.getItem(PILL_HINT_KEY)
      .then((v) => {
        if (cancelled || v) return;
        // Two-beat bounce: 1 → 1.18 → 1 → 1.10 → 1, total ~1.05s, after a 600ms settle delay.
        pillScale.value = withDelay(
          600,
          withSequence(
            withTiming(1.18, { duration: 220 }),
            withTiming(1.0, { duration: 220 }),
            withTiming(1.1, { duration: 180 }),
            withTiming(1.0, { duration: 220 }, (finished) => {
              if (finished) {
                runOnJS(persistPillHintSeen)();
              }
            }),
          ),
        );
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [procedure?.status]);
  const pillAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pillScale.value }],
  }));

  const loadProcedure = async () => {
    if (!user) return;
    try {
      const response = await api.get(`/procedures/${id}`);
      setProcedure(response.data);
      // Re-read the access token AFTER the fetch: if the stored token was
      // expired at mount, the api interceptor has just refreshed it during
      // this request. File URLs (IOPA/OPG/consent thumbnails) are signed with
      // `authToken` — seeding it only at mount left them carrying a dead JWT,
      // so radiographs rendered blank for anyone opening the case later.
      getToken("access_token").then((t) => {
        if (t) setAuthToken(t);
      });
      // Auto-load existing Smart Planner report if available
      if (response.data?.smart_planner_report) {
        setSmartPlannerReport(response.data.smart_planner_report);
        setShowSmartPlanner(true);
      }
      // AI case summary is loaded on-demand only (via AI SUMMARY button)
      if (response.data?.ai_chat_history) {
        setAiChatHistory(response.data.ai_chat_history);
      }
      try {
        const refRes = await api.get(`/procedures/${id}/referrals`);
        const active = (refRes.data?.referrals || []).find(
          (r: any) => r.status === "active" || r.status === "pending",
        );
        setActiveReferral(active || null);
      } catch (e) {
        // silent catch
      }
      // Auto-generate the AI Exit Summary for terminated cases. Silent,
      // best-effort — the summary is cached on the procedure doc so
      // subsequent loads just hydrate. Never blocks the UI on failure.
      if (
        response.data?.status === "treatment_ended" &&
        !response.data?.ai_exit_summary?.text
      ) {
        (async () => {
          try {
            setExitSummaryLoading(true);
            const r = await api.post(
              `/procedures/${id}/generate-exit-summary`,
              {},
            );
            if (r?.data?.ai_exit_summary) {
              setProcedure((prev: any) =>
                prev
                  ? { ...prev, ai_exit_summary: r.data.ai_exit_summary }
                  : prev,
              );
            }
          } catch (e) {
            console.warn("Exit summary auto-generate skipped:", e);
          } finally {
            setExitSummaryLoading(false);
          }
        })();
      }
    } catch (error: any) {
      if (error?.response?.status === 403) setNoAccess(true);
      else if (error?.response?.status !== 401) {
        console.error("Failed to load procedure:", error);
        notify("Error", "Failed to load procedure details");
      }
    } finally {
      setLoading(false);
    }
  };

  // AI Exit Summary helpers ──────────────────────────────────
  const regenerateExitSummary = async () => {
    try {
      setExitSummaryLoading(true);
      const r = await api.post(`/procedures/${id}/generate-exit-summary`, {
        force: true,
      });
      if (r?.data?.ai_exit_summary) {
        setProcedure((prev: any) =>
          prev ? { ...prev, ai_exit_summary: r.data.ai_exit_summary } : prev,
        );
      }
    } catch (e: any) {
      notify(
        "Error",
        e?.response?.data?.detail || "Failed to regenerate the AI Exit Summary",
      );
    } finally {
      setExitSummaryLoading(false);
    }
  };

  const saveExitSummaryEdit = async () => {
    const t = (exitSummaryDraft || "").trim();
    if (!t) {
      notify("Empty", "Please enter the summary text.");
      return;
    }
    try {
      setSavingExitSummary(true);
      const r = await api.patch(`/procedures/${id}/exit-summary`, { text: t });
      if (r?.data?.ai_exit_summary) {
        setProcedure((prev: any) =>
          prev ? { ...prev, ai_exit_summary: r.data.ai_exit_summary } : prev,
        );
      }
      setEditingExitSummary(false);
    } catch (e: any) {
      notify(
        "Error",
        e?.response?.data?.detail || "Failed to save exit summary edit",
      );
    } finally {
      setSavingExitSummary(false);
    }
  };

  const canEditExitSummary = () => {
    const role = user?.role;
    if (!role) return false;
    if (
      role === "supervisor" ||
      role === "implant_incharge" ||
      role === "administrator"
    )
      return true;
    if (
      role === "student" &&
      String(procedure?.student_id || "") ===
        String((user as any)?._id || (user as any)?.id || "")
    )
      return true;
    return false;
  };

  const generateSmartPlanner = async () => {
    try {
      setSmartPlannerLoading(true);
      const res = await api.post(`/procedures/${id}/smart-planner`);
      setSmartPlannerReport(res.data);
      setShowSmartPlanner(true);
    } catch (error: any) {
      notify(
        "Error",
        error?.response?.data?.detail ||
          "Failed to generate Smart Planner report",
      );
    } finally {
      setSmartPlannerLoading(false);
    }
  };

  // ── AI Summary helpers (Clinical + Surgical) ──────────────────────
  const generateAiSurgicalSummary = async () => {
    setAiSurgicalLoading(true);
    try {
      await api.post("/ai/surgical-notes", { procedure_id: id });
      await loadProcedure();
    } catch (e: any) {
      notify(
        "Error",
        e?.response?.data?.detail || "Failed to generate surgical summary",
      );
    } finally {
      setAiSurgicalLoading(false);
    }
  };

  const saveAiSummary = async (
    summaryType: "case_summary" | "surgical_notes",
    content: string,
  ) => {
    const setSaving =
      summaryType === "case_summary"
        ? setAiSavingClinical
        : setAiSavingSurgical;
    setSaving(true);
    try {
      await api.patch(`/procedures/${id}/ai-summary`, {
        summary_type: summaryType,
        content,
      });
      await loadProcedure();
      if (summaryType === "case_summary") {
        setEditingAiClinical(false);
        setAiSummary("");
      } else {
        setEditingAiSurgical(false);
      }
    } catch (e: any) {
      notify(
        "Error",
        e?.response?.data?.detail || "Failed to save summary",
      );
    } finally {
      setSaving(false);
    }
  };

  const handleApprove = async (openNext: boolean = false) => {
    const isFacultyIncharge =
      user?.role === "implant_incharge" || user?.is_admin;
    if (isFacultyIncharge && activeReferral) {
      Alert.alert(
        "Approve & Return Options",
        term("This case has an active referral into your department. Do you want to approve this phase and return the case to the originating department?"),
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Approve Only",
            onPress: () => processApproval(false, openNext),
          },
          {
            text: "Approve & Return Case",
            style: "default",
            onPress: () => processApproval(true, openNext),
          },
        ],
      );
    } else {
      Alert.alert(
        "Approve Procedure",
        "Are you sure you want to approve this procedure?",
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Approve",
            onPress: () => processApproval(false, openNext),
          },
        ],
      );
    }
  };

  const processApproval = async (returnCase: boolean, openNext: boolean = false) => {
    setActionLoading(true);
    try {
      await api.post(getApproveEndpoint(), {
        action: "approve",
        comment: approvalComment.trim() || null,
      });

      if (returnCase && activeReferral) {
        await api.post(`/referrals/${activeReferral.id}/complete`, {
          outcome: "returned",
          notes:
            approvalComment.trim() ||
            "Phase approved and returned to originating department.",
        });
        notify(
          "Success",
          term("Procedure approved and returned to original student in originating department!"),
        );
      } else {
        notify("Success", "Procedure approved successfully");
      }

      setApprovalComment("");
      if (openNext) {
        // Re-check the queue now: others may have approved meanwhile.
        const q = await findNextPending({ id: String(user?.id || (user as any)?._id || ""), role: user?.role }, String(id)).catch(() => null);
        if (q?.nextId) {
          router.replace(`/procedures/${q.nextId}` as any);
          return;
        }
        notify("Queue cleared", "No more cases are waiting for your approval.");
      }
      loadProcedure();
    } catch (error: any) {
      if (isNetworkError(error)) {
        notify(OFFLINE_SUBMIT_TITLE, "Nothing was sent. Your comment is still in the box. Try again when you are back online.");
      } else {
        notify(
          "Error",
          error.response?.data?.detail || "Failed to approve procedure",
        );
      }
    } finally {
      setActionLoading(false);
    }
  };

  const handleReject = async () => {
    if (!rejectionReason.trim()) {
      notify("Error", "Please provide a reason for rejection");
      return;
    }
    if (!rejectionType) {
      notify("Error", "Please select a rejection type");
      return;
    }

    setActionLoading(true);
    try {
      await api.post(getApproveEndpoint(), {
        action: "reject",
        rejection_reason: rejectionReason,
        rejection_type: rejectionType,
      });
      const typeLabel =
        rejectionType === "permanent"
          ? "permanently rejected"
          : "rejected with consideration";
      notify("Success", `Procedure ${typeLabel}`);
      setShowRejectDialog(false);
      setRejectionReason("");
      setRejectionType(null);
      loadProcedure();
    } catch (error: any) {
      if (isNetworkError(error)) {
        notify(OFFLINE_SUBMIT_TITLE, "Nothing was sent. Your comment is still in the box. Try again when you are back online.");
      } else {
        notify(
          "Error",
          error.response?.data?.detail || "Failed to reject procedure",
        );
      }
    } finally {
      setActionLoading(false);
    }
  };

  const canApprove = () => {
    if (!procedure) return false;
    // Students and nurses cannot approve
    if (user?.role === "nurse" || user?.role === "student") return false;

    // Only the people NAMED on the case approve it — the assigned supervisor
    // and the assigned In-Charge (or the In-Charge who created it with no
    // separate supervisor). Other In-Charges / admins can view & edit only.
    // Mirrors _check_user_approval_rights on the backend.
    const uid = String(user?.id || (user as any)?._id || "");
    const idOf = (v: any) =>
      v && typeof v === "object"
        ? String(v._id || v.id || "")
        : String(v || "");
    const supId = idOf(procedure.supervisor_id);
    const incId = idOf(procedure.implant_incharge_id);
    const selfCreatedIncharge =
      ["implant_incharge", "chief_dentist"].includes(
        procedure.created_by_role,
      ) &&
      idOf(procedure.created_by_id) === uid &&
      (!supId || supId === uid);
    const isNamedApprover =
      !!uid && (uid === supId || uid === incId || selfCreatedIncharge);
    if (!isNamedApprover) return false;

    const PENDING = new Set([
      "pending_phase1",
      "pending_phase2",
      "pending_stage2_surgical",
      "pending_stage2_prosthetic",
      "pending_final_delivery",
      "pending_end_treatment",
    ]);

    return PENDING.has(procedure.status);
  };

  const canSubmitPhase2 = () => {
    if (!procedure) return false;
    const isOwner =
      user?.id === procedure.student_id || user?.id === procedure.created_by_id;
    return isOwner && procedure.status === "phase1_approved";
  };

  // iter-393 Fix #3: true when this case has a Pre-Implant Augmentation
  // round whose Step 3 Review was approved and Phase 2 has opened
  // (mirrors AugmentationPhase2Review's own visibility gate). When true,
  // the entry point into Phase 2 must be the CTA attached to that review
  // card instead of the standalone "PHASE 1 APPROVED" button, so the
  // augmentation summary is an enforced gate rather than a passive card.
  const hasApprovedAugmentationGate = () => {
    if (!procedure) return false;
    const inPhase2 = ["phase1_approved", "pending_phase2"].includes(
      procedure.status,
    );
    if (!inPhase2) return false;
    const rounds: any[] = procedure.augmentations || [];
    return rounds.some((r) => r.status === "step3_approved" && r.step3);
  };

  const canSubmitStage2Surgical = () => {
    if (!procedure) return false;
    const isOwner =
      user?.id === procedure.student_id || user?.id === procedure.created_by_id;
    return isOwner && procedure.status === "phase2_approved";
  };

  const canSubmitStage2Prosthetic = () => {
    if (!procedure) return false;
    const isOwner =
      user?.id === procedure.student_id || user?.id === procedure.created_by_id;
    return isOwner && procedure.status === "stage2_surgical_approved";
  };

  const canSubmitPhase4Step2 = () => {
    if (!procedure) return false;
    const isOwner =
      user?.id === procedure.student_id || user?.id === procedure.created_by_id;
    return isOwner && procedure.status === "stage2_prosthetic_step1_approved";
  };

  const getApproveEndpoint = () => {
    if (procedure?.status === "pending_stage2_surgical")
      return `/procedures/${id}/stage2/surgical/approve`;
    if (procedure?.status === "pending_stage2_prosthetic")
      return `/procedures/${id}/stage2/prosthetic/approve`;
    if (procedure?.status === "pending_final_delivery")
      return `/procedures/${id}/stage2/prosthetic/step2/approve`;
    return `/procedures/${id}/approve`;
  };

  const canEdit = () => {
    if (!procedure) return false;
    if (user?.role === "nurse") return false;
    if (user?.role === "implant_incharge" || user?.role === "administrator")
      return true;
    if (user?.role === "supervisor" && user?.id === procedure.supervisor_id)
      return true;
    if (
      user?.role === "student" &&
      user?.id === procedure.student_id &&
      procedure.status === "pending_phase1"
    ) {
      return true;
    }
    return false;
  };

  const canExportPDF = () => {
    if (!procedure) return false;
    // Nurses only see Phase 1 info; the case report PDF contains all phases, so hide it.
    if (user?.role === "nurse") return false;
    // Allow PDF export from pending_phase1 onwards (all non-draft statuses)
    return procedure.status !== "draft";
  };

  const canViewAiSummary = () => {
    if (!procedure || procedure.status === "draft") return false;
    // Students: always see AI Summary for their own cases
    if (user?.role === "student") return true;
    // Supervisors: see AI Summary for their own cases AND student cases under them
    if (user?.role === "supervisor") return true;
    // Implant In-Charge: see AI Summary for ALL cases
    if (user?.role === "implant_incharge") return true;
    return false;
  };

  const currentUserId = String(user?.id || (user as any)?._id || "");
  const extractId = (val: any) => {
    if (!val) return "";
    if (typeof val === "object") return String(val._id || val.id || "");
    return String(val);
  };
  const supervisorId = extractId(procedure?.supervisor_id);
  const inchargeId = extractId(procedure?.implant_incharge_id);
  const isSupervisorOnCase = Boolean(
    currentUserId && supervisorId && currentUserId === supervisorId,
  );
  const isInchargeOnCase = Boolean(
    currentUserId && inchargeId && currentUserId === inchargeId,
  );
  const samePersonBothRoles = Boolean(
    (supervisorId && inchargeId && supervisorId === inchargeId) ||
    (isSupervisorOnCase && isInchargeOnCase),
  );

  // Reject panel — drawn IN PLACE of the Approve / Reject buttons (any
  // phase), so it opens exactly where the reviewer tapped Reject instead
  // of further down the page.
  const renderRejectDialog = () => (
      <View style={styles.rejectDialog}>
        {!rejectionType ? (
          <>
            <Text style={styles.dialogTitle}>
              Select Rejection Type
            </Text>
            <TouchableOpacity accessibilityRole="button"
              style={styles.rejectPermanentBtn}
              onPress={() => setRejectionType("permanent")}
              data-testid="reject-permanently-btn"
            >
              <Ionicons name="ban" size={20} color={THEME.colors.textInverse} />
              <View style={{ flex: 1 }}>
                <Text style={styles.rejectTypeBtnText}>
                  Reject Permanently
                </Text>
                <Text style={styles.rejectTypeDesc}>
                  Case will be stopped. No further phases can proceed.
                </Text>
              </View>
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button"
              style={styles.rejectReconsiderBtn}
              onPress={() => setRejectionType("reconsider")}
              data-testid="reject-reconsider-btn"
            >
              <Ionicons name="refresh" size={20} color={THEME.colors.textInverse} />
              <View style={{ flex: 1 }}>
                <Text style={styles.rejectTypeBtnText}>
                  Reject with Consideration
                </Text>
                <Text style={styles.rejectTypeDesc}>
                  {term("Student can edit the rejected phase and resubmit.")}
                </Text>
              </View>
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button"
              style={styles.dialogCancelButton}
              onPress={() => {
                setShowRejectDialog(false);
                setRejectionType(null);
              }}
            >
              <Text style={styles.dialogCancelText}>Cancel</Text>
            </TouchableOpacity>
          </>
        ) : (
          <>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 8,
                marginBottom: 12,
              }}
            >
              <Ionicons
                name={rejectionType === "permanent" ? "ban" : "refresh"}
                size={20}
                color={
                  rejectionType === "permanent" ? THEME.colors.danger : THEME.colors.warning
                }
              />
              <Text style={styles.dialogTitle}>
                {rejectionType === "permanent"
                  ? "Reject Permanently"
                  : "Reject with Consideration"}
              </Text>
            </View>
            <View
              style={{
                backgroundColor:
                  rejectionType === "permanent" ? THEME.colors.dangerLight : THEME.colors.warningLight,
                padding: 10,
                borderRadius: 8,
                marginBottom: 12,
              }}
            >
              <Text
                style={{
                  fontSize: 12,
                  color:
                    rejectionType === "permanent"
                      ? THEME.colors.danger
                      : THEME.colors.warning,
                }}
              >
                {rejectionType === "permanent"
                  ? "This action is final. The case cannot be moved forward after permanent rejection."
                  : term("The student will be notified and can edit this phase based on your feedback, then resubmit for approval.")}
              </Text>
            </View>
            <TextInput accessibilityLabel={rejectionType === "permanent"
                  ? "Enter reason for permanent rejection"
                  : "Enter reason for reconsideration"}
              style={styles.dialogInput}
              value={rejectionReason}
              onChangeText={setRejectionReason}
              placeholder={
                rejectionType === "permanent"
                  ? "Enter reason for permanent rejection"
                  : "Enter reason for reconsideration"
              }
              multiline
              numberOfLines={4}
              data-testid="rejection-reason-input"
            />
            <View style={styles.dialogButtons}>
              <TouchableOpacity accessibilityRole="button"
                style={styles.dialogCancelButton}
                onPress={() => {
                  setRejectionType(null);
                  setRejectionReason("");
                }}
              >
                <Text style={styles.dialogCancelText}>Back</Text>
              </TouchableOpacity>
              <TouchableOpacity accessibilityRole="button"
                style={[
                  rejectionType === "permanent"
                    ? styles.dialogConfirmButton
                    : styles.dialogReconsiderConfirmBtn,
                  actionLoading && styles.buttonDisabled,
                ]}
                onPress={handleReject}
                disabled={actionLoading}
                data-testid="confirm-rejection-btn"
              >
                {actionLoading ? (
                  <ActivityIndicator color={THEME.colors.textInverse} />
                ) : (
                  <Text style={styles.dialogConfirmText}>
                    {rejectionType === "permanent"
                      ? "Reject Permanently"
                      : "Reject & Request Revision"}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </>
        )}
      </View>
  );

  const renderApprovalActions = () => {
    if (!canApprove()) return null;
    if (showRejectDialog) return renderRejectDialog();
    // In-Charge self-created case: their submission already approved both
    // slots, so no buttons. Only when no DIFFERENT supervisor is assigned —
    // otherwise the In-Charge still approves their own slot from here.
    if (
      user?.role === "implant_incharge" &&
      appRole(procedure.created_by_role) === "implant_incharge" &&
      user?.id === procedure.created_by_id &&
      (!supervisorId || supervisorId === user?.id)
    ) {
      return null;
    }

    let heading = "Your Remarks (optional)";
    if (
      samePersonBothRoles &&
      (isSupervisorOnCase ||
        isInchargeOnCase ||
        user?.role === "implant_incharge")
    ) {
      heading = "Comment (optional)";
    } else if (isSupervisorOnCase && !isInchargeOnCase) {
      heading = term("Supervisor Comment (optional)");
    } else if (isInchargeOnCase && !isSupervisorOnCase) {
      heading = term("Implant In-Charge Comment (optional)");
    }

    return (
      <View
        style={{
          marginTop: 12,
          marginBottom: 16,
          marginHorizontal: 12,
          backgroundColor: THEME.colors.surface,
          borderRadius: 16,
          padding: 16,
          borderWidth: 1,
          borderColor: THEME.colors.border,
          shadowColor: THEME.colors.primary,
          shadowOffset: { width: 0, height: 2 },
          shadowOpacity: 0.08,
          shadowRadius: 8,
          elevation: 3,
        }}
        data-testid="approval-action-card"
      >
        <ResubmissionChanges procedureId={String(id)} status={procedure.status} />
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 10,
            marginBottom: 16,
          }}
        >
          <View
            style={{
              width: 34,
              height: 34,
              borderRadius: 17,
              backgroundColor: THEME.colors.primaryLight,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Ionicons name="checkbox-outline" size={18} color={THEME.colors.primary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 16, fontWeight: "800", color: THEME.colors.primary }}>
              Review this phase
            </Text>
            <Text style={{ fontSize: 12, color: THEME.colors.textMuted, marginTop: 2 }}>
              Add remarks if needed, then approve or reject.
            </Text>
          </View>
          {samePersonBothRoles && (
            <View
              style={{
                backgroundColor: THEME.colors.primaryLight,
                borderWidth: 1,
                borderColor: THEME.colors.primaryBorder,
                paddingHorizontal: 10,
                paddingVertical: 4,
                borderRadius: 999,
              }}
            >
              <Text
                style={{ fontSize: 12, fontWeight: "700", color: THEME.colors.primaryDark }}
              >
                {term("Supervisor + In-Charge")}
              </Text>
            </View>
          )}
        </View>

        <View
          style={{
            marginTop: 14,
            backgroundColor: THEME.colors.surfaceSubtle,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: THEME.colors.border,
            padding: 12,
          }}
          data-testid="approval-comment-box"
          testID="approval-comment-box"
        >
          <Text
            style={{
              fontSize: 12,
              fontWeight: "700",
              color: THEME.colors.primaryDark,
              marginBottom: 6,
            }}
          >
            {heading}
          </Text>
          <TextInput accessibilityLabel={term("Write your remarks for the postgraduate student")}
            style={{
              borderWidth: 1,
              borderColor: THEME.colors.primaryBorder,
              borderRadius: 10,
              padding: 10,
              fontSize: 14,
              backgroundColor: THEME.colors.surface,
              minHeight: 64,
              textAlignVertical: "top",
            }}
            value={approvalComment}
            onChangeText={setApprovalComment}
            placeholder={term("Write your remarks for the postgraduate student...")}
            multiline
            testID="approval-comment-input"
          />
          {user?.role !== "implant_incharge" && (
            <Text
              style={{
                fontSize: 12,
                color: THEME.colors.primary,
                marginTop: 6,
                fontStyle: "italic",
              }}
            >
              {term("This comment will be visible to the student and included in the PDF.")}
            </Text>
          )}
        </View>

        <View
          style={{
            marginTop: 14,
            flexDirection: "row",
            gap: 12,
          }}
        >
          <TouchableOpacity accessibilityRole="button"
            style={[
              styles.approveButton,
              styles.approvalActionPrimaryButton,
              actionLoading && styles.buttonDisabled,
            ]}
            onPress={() => handleApprove(false)}
            disabled={actionLoading}
            data-testid="approve-btn"
          >
            {actionLoading ? (
              <ActivityIndicator color={THEME.colors.textInverse} />
            ) : (
              <>
                <Ionicons name="checkmark-circle" size={20} color={THEME.colors.textInverse} />
                <Text style={styles.buttonText}>Approve</Text>
              </>
            )}
          </TouchableOpacity>

          <TouchableOpacity accessibilityRole="button"
            style={[
              styles.rejectButton,
              styles.approvalActionSecondaryButton,
              actionLoading && styles.buttonDisabled,
            ]}
            onPress={() => setShowRejectDialog(true)}
            disabled={actionLoading}
            data-testid="reject-btn"
          >
            <Ionicons name="close-circle" size={20} color={THEME.colors.textInverse} />
            <Text style={styles.buttonText}>Reject</Text>
          </TouchableOpacity>
        </View>
        {!!reviewQueue?.nextId && (
          <TouchableOpacity accessibilityRole="button"
            accessibilityLabel={`Approve and open the next case, ${reviewQueue.waiting} more waiting`}
            style={[{ marginTop: 10, minHeight: 44, borderRadius: 12, borderWidth: 1.5, borderColor: THEME.colors.success, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingHorizontal: 12 }, actionLoading && styles.buttonDisabled]}
            onPress={() => handleApprove(true)}
            disabled={actionLoading}
            testID="approve-next-btn"
          >
            <Ionicons name="play-skip-forward" size={18} color={THEME.colors.success} />
            <Text style={{ color: THEME.colors.success, fontWeight: "700", fontSize: 15 }}>
              Approve & open next ({reviewQueue.waiting} more waiting)
            </Text>
          </TouchableOpacity>
        )}
      </View>
    );
  };

  const handleExportPDF = async () => {
    if (!procedure) return;
    setPdfLoading(true);
    try {
      await generateProcedurePDF(procedure);
    } catch (error) {
      console.error("Failed to generate PDF:", error);
    } finally {
      setPdfLoading(false);
    }
  };

  const handleDeleteProcedure = () => {
    if (!procedure) return;
    Alert.alert(
      "Delete Patient Record",
      `Are you sure you want to permanently delete the record for ${procedure.patient_name}? This action cannot be undone.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            try {
              await api.delete(`/procedures/${procedure.id || procedure._id}`);
              Alert.alert("Deleted", "Patient record has been deleted.", [
                { text: "OK", onPress: () => router.back() },
              ]);
            } catch (error: any) {
              notify(
                "Error",
                error.response?.data?.detail || "Failed to delete record",
              );
            }
          },
        },
      ],
    );
  };

  const renderChecklistSection = (sectionKey: string, sectionTitle: string) => {
    const sectionData = procedure.checklist?.[sectionKey];
    if (!sectionData || !sectionData.items || sectionData.items.length === 0) {
      return null;
    }

    const checklistDef =
      CHECKLIST_DATA[sectionKey as keyof typeof CHECKLIST_DATA];

    return (
      <View key={sectionKey} style={styles.section}>
        <Text accessibilityRole="header" style={styles.sectionTitle}>{sectionTitle}</Text>
        {sectionData.items.map((item: any) => {
          const itemDef = (checklistDef as any)?.items?.find(
            (i: any) => i.id === item.id,
          );
          return (
            <View key={item.id} style={styles.checklistItem}>
              <Ionicons
                name={item.value ? "checkmark-circle" : "close-circle"}
                size={20}
                color={item.value ? THEME.colors.success : THEME.colors.danger}
              />
              <Text style={styles.checklistLabel}>
                {itemDef?.label || item.label || item.id}
              </Text>
            </View>
          );
        })}

        {sectionData.additional_fields &&
          Object.keys(sectionData.additional_fields).length > 0 && (
            <View style={styles.additionalFields}>
              {Object.entries(sectionData.additional_fields).map(
                ([key, value]) => (
                  <View key={key} style={styles.additionalField}>
                    <Text style={styles.additionalFieldLabel}>{key}:</Text>
                    <Text style={styles.additionalFieldValue}>
                      {value as string}
                    </Text>
                  </View>
                ),
              )}
            </View>
          )}
      </View>
    );
  };

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={THEME.colors.primary} />
      </View>
    );
  }

  if (!procedure) {
    return (
      <View style={styles.errorContainer}>
        <Text style={[styles.errorText, { textAlign: "center", paddingHorizontal: 32 }]}>
          {noAccess ? "You can't open this case. Only the team looking after it can." : "Procedure not found"}
        </Text>
        <TouchableOpacity
          accessibilityRole="button"
          onPress={() => (router.canGoBack() ? router.back() : router.replace("/procedures" as any))}
          style={{ marginTop: 16, minHeight: 44, paddingHorizontal: 20, justifyContent: "center" }}
          testID="case-unavailable-back"
        >
          <Text style={{ color: THEME.colors.primary, fontWeight: "700", fontSize: 15 }}>Go back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  // Who may reassign Supervisor / In-Charge (mirrors PATCH /procedures/{id}/staff):
  // In-Charge / admin until the case closes; the creator while Phase 1 is open.
  const canChangeStaff =
    !["completed", "cancelled", "permanently_rejected"].includes(procedure.status) &&
    !procedure.viewer_is_assistant &&
    (user?.is_admin ||
      ["implant_incharge", "administrator", "chief_dentist"].includes(user?.role || "") ||
      ([procedure.created_by_id, procedure.student_id].includes(user?.id) &&
        ["draft", "pending_phase1", "rejected_phase1"].includes(procedure.status)));

  return (
    <EditContext.Provider
      value={
        canEditField()
          ? {
              isEditMode,
              editingField,
              editValues,
              saving,
              procedure,
              startEdit,
              saveField,
              cancelEdit,
              setEditValues,
            }
          : null
      }
    >
      <SafeAreaView style={styles.container} edges={["top", "bottom"]}>
        <View style={styles.pageHeader} data-testid="case-detail-header">
          <BackButton testID="case-detail-back-btn" />
          <Text style={styles.pageHeaderTitle} numberOfLines={1}>
            Case Details
          </Text>
          {!isClinic() && <ReferCaseButton
            procedureId={String(id)}
            caseDepartmentId={procedure?.department_id}
            caseStudentId={procedure?.student_id}
            caseSupervisorId={procedure?.supervisor_id}
          />}
        </View>
        {!!(activeReferral || procedure?.active_referral) && (
          <View
            style={{
              marginHorizontal: 16,
              marginTop: 8,
              marginBottom: 4,
              padding: 12,
              backgroundColor: THEME.colors.primarySubtle,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: THEME.colors.primaryBorder,
              flexDirection: "row",
              alignItems: "center",
            }}
          >
            <Ionicons
              name="swap-horizontal"
              size={22}
              color={THEME.colors.primary}
              style={{ marginRight: 10 }}
            />
            <View style={{ flex: 1 }}>
              <Text
                style={{ fontSize: 13, fontWeight: "700", color: THEME.colors.primaryDark }}
              >
                {term("Referred Case (Cross-Department)")}
              </Text>
              <Text style={{ fontSize: 12, color: THEME.colors.primaryDark, marginTop: 2 }}>
                From:{" "}
                <Text style={{ fontWeight: "600" }}>
                  {(activeReferral || procedure?.active_referral)
                    ?.from_department_name || "Primary Dept"}
                </Text>
                {"  →  "}
                To:{" "}
                <Text style={{ fontWeight: "600" }}>
                  {(activeReferral || procedure?.active_referral)
                    ?.to_department_name || "Referred Dept"}
                </Text>
              </Text>
              {!!(activeReferral || procedure?.active_referral)
                ?.assigned_phase && (
                <Text style={{ fontSize: 12, color: THEME.colors.primary, marginTop: 2 }}>
                  Assigned Phase:{" "}
                  {
                    (activeReferral || procedure?.active_referral)
                      ?.assigned_phase
                  }
                </Text>
              )}
            </View>
          </View>
        )}
        {/* Pre-Implant Augmentation status banner — the case sits at
            status "augmentation_in_progress" for the entire Step 1→3
            lifecycle, which used to fall through STATUS_LABELS/STATUS_COLORS
            with no entry (blank pill) and looked like a stuck/ambiguous
            Phase 1. This banner replaces that generic pill (hidden above
            for this status) with an explicit, correctly-worded state:
            "Augmentation In Progress" while a round is still open, flipping
            to "Pre-Implant Augmentation Completed" once Step 3 is approved
            and cleared to proceed to Phase 2. */}
        {(() => {
          if (procedure?.status !== "augmentation_in_progress") return null;
          const rounds = procedure?.augmentations || [];
          const currentRound = rounds[rounds.length - 1];
          if (!currentRound) return null;
          const cleared =
            currentRound.status === "step3_approved" &&
            procedure?.augmentation_outcome === "proceed_phase2";
          const roundStatusText: Record<string, string> = {
            step1_pending: "Step 1 — Pre-procedure Details pending",
            step2_pending: "Step 2 — Post-procedure Details pending",
            pending_supervisor: term("Step 2 submitted — awaiting Supervisor review"),
            pending_incharge:
              term("Step 2 approved by Supervisor — awaiting Implant In-Charge review"),
            approved: "Step 2 approved — Step 3 review pending",
          };
          return (
            <View
              style={{
                marginHorizontal: 16,
                marginTop: 8,
                marginBottom: 4,
                padding: 12,
                backgroundColor: cleared ? THEME.colors.successLight : THEME.colors.warningLight,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: cleared ? THEME.colors.successBorder : THEME.colors.warningBorder,
                flexDirection: "row",
                alignItems: "center",
              }}
              testID="augmentation-status-banner"
            >
              <Ionicons
                name={cleared ? "checkmark-circle" : "bandage"}
                size={22}
                color={cleared ? THEME.colors.successDark : THEME.colors.warning}
                style={{ marginRight: 10 }}
              />
              <View style={{ flex: 1 }}>
                <Text
                  style={{
                    fontSize: 13,
                    fontWeight: "700",
                    color: cleared ? THEME.colors.successDark : THEME.colors.warning,
                  }}
                >
                  {cleared
                    ? "Pre-Implant Augmentation Completed"
                    : "Augmentation In Progress"}
                </Text>
                <Text
                  style={{
                    fontSize: 12,
                    color: cleared ? THEME.colors.success : THEME.colors.warning,
                    marginTop: 2,
                  }}
                >
                  {cleared
                    ? "Bone graft cleared — proceed to Phase 2 to continue with implant placement."
                    : `Round ${currentRound.round || 1} — ${
                        roundStatusText[currentRound.status] || "In progress"
                      }`}
                </Text>
              </View>
            </View>
          );
        })()}
        {/* KeyboardAvoidingView so inline inputs (approval/rejection comments,
          field edits) aren't hidden behind the keyboard — the comment box sits
          near the bottom of a long scroll and was fully covered on phones. */}
        {/* iOS: the ScrollView insets itself for the keyboard
          (automaticallyAdjustKeyboardInsets) instead of KeyboardAvoidingView
          padding, which resized the page under the scroll and made it bounce. */}
        {!procedure.viewer_is_assistant && (
          <PhaseTabs
            current={nextAction?.phase ?? null}
            completed={procedure.status === "completed"}
            onSelect={scrollToPhaseTab}
          />
        )}
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={undefined}>
          <ScrollView
            ref={mainScrollRef}
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            automaticallyAdjustKeyboardInsets
            keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "none"}
          >
            {!!nextAction && !procedure.viewer_is_assistant && (
              <NextActionCard action={nextAction} onGo={goToNextAction} />
            )}
            {/* Pre-Op Augmentation Checklist (iter-136) — auto-derived rule-based
            augmentation/grafting plan items. Hidden on completed cases (already
            signed off; reviewable inside the phase data sections). */}
            {procedure.status !== "completed" && (
              <AugmentationChecklist
                procedureId={String(id)}
                canSignOff={[
                  "supervisor",
                  "implant_incharge",
                  "administrator",
                ].includes(user?.role || "")}
                readOnly={!!procedure.viewer_is_assistant}
              />
            )}
            {/* iter-Jun-2026: read-only banner for the named assistant */}
            {procedure.viewer_is_assistant && (
              <View
                style={{
                  backgroundColor: THEME.colors.purpleLight,
                  borderBottomWidth: 2,
                  borderBottomColor: THEME.colors.purple,
                  paddingHorizontal: 16,
                  paddingVertical: 10,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 10,
                }}
                testID="assistant-readonly-banner"
                data-testid="assistant-readonly-banner"
              >
                <Ionicons name="eye-outline" size={20} color={THEME.colors.purple} />
                <Text
                  style={{
                    fontSize: 13,
                    fontWeight: "700",
                    color: THEME.colors.purple,
                    flex: 1,
                  }}
                >
                  Assisting · read-only — you can review Phase 1 to Phase 4 of
                  this case
                </Text>
              </View>
            )}
            {/* Edit Mode Banner */}
            {isEditMode && (
              <View
                style={{
                  backgroundColor: THEME.colors.primaryLight,
                  borderBottomWidth: 2,
                  borderBottomColor: THEME.colors.primary,
                  paddingHorizontal: 16,
                  paddingVertical: 10,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 10,
                }}
                data-testid="edit-mode-banner"
              >
                <Ionicons name="create" size={20} color={THEME.colors.primary} />
                <Text
                  style={{
                    fontSize: 14,
                    fontWeight: "700",
                    color: THEME.colors.primary,
                    flex: 1,
                  }}
                >
                  Edit Mode — Tap pencil icon to edit
                </Text>
                <TouchableOpacity accessibilityRole="button"
                  style={{
                    backgroundColor: THEME.colors.gold,
                    borderRadius: 8,
                    paddingHorizontal: 14,
                    paddingVertical: 6,
                  }}
                  onPress={() => router.push("/(tabs)/dashboard")}
                  data-testid="edit-done-btn"
                >
                  <Text
                    style={{ color: THEME.colors.textInverse, fontSize: 13, fontWeight: "700" }}
                  >
                    Done
                  </Text>
                </TouchableOpacity>
              </View>
            )}

            <View style={styles.statusCard}>
              {procedure.status !== "completed" &&
                procedure.status !== "augmentation_in_progress" && (
                  <View
                    style={[
                      styles.statusBadge,
                      {
                        backgroundColor:
                          STATUS_COLORS[
                            procedure.status as keyof typeof STATUS_COLORS
                          ],
                      },
                    ]}
                  >
                    <Text style={styles.statusText}>
                      {
                        STATUS_LABELS[
                          procedure.status as keyof typeof STATUS_LABELS
                        ]
                      }
                    </Text>
                  </View>
                )}
              {procedure.status !== "completed" &&
                procedure.status !== "augmentation_in_progress" &&
                (() => {
                  const trail = getProgressTrail(
                    procedure.status,
                    procedure.case_origin,
                  );
                  const phaseToNum: Record<string, number | null> = {
                    "Phase 1": 1,
                    "Phase 2": 2,
                    "Phase 3": 3,
                    "Phase 4": 4,
                    Done: null,
                  };
                  const HEADER_OFFSET = 80;
                  const scrollToPhase = (phaseLabel: string, ev?: any) => {
                    const phaseNum = phaseToNum[phaseLabel];
                    if (!phaseNum) return; // 'Done' chip is non-scrolling
                    // Ensure the target phase is expanded before scrolling
                    const anchorKey = `p${phaseNum}` as
                      | "p1"
                      | "p2"
                      | "p3"
                      | "p4";
                    setCollapsedPhases((prev) => {
                      if (prev[anchorKey]) {
                        LayoutAnimation.configureNext(
                          LayoutAnimation.Presets.easeInEaseOut,
                        );
                        return { ...prev, [anchorKey]: false };
                      }
                      return prev;
                    });
                    // Delay scroll slightly to let LayoutAnimation expand the content
                    const doScroll = () => {
                      if (
                        Platform.OS === "web" &&
                        typeof document !== "undefined"
                      ) {
                        let pillEl = (ev && ev.currentTarget) as
                          | HTMLElement
                          | undefined;
                        if (!pillEl || !(pillEl instanceof HTMLElement)) {
                          pillEl =
                            (document.querySelector(
                              '[data-testid="case-progress-indicator"]',
                            ) as HTMLElement | null) || undefined;
                        }
                        let scrollEl: HTMLElement | null = null;
                        if (pillEl) {
                          let p: HTMLElement | null = pillEl.parentElement;
                          while (p && p !== document.body) {
                            const s = window.getComputedStyle(p);
                            if (
                              (s.overflowY === "auto" ||
                                s.overflowY === "scroll") &&
                              p.scrollHeight > p.clientHeight + 8
                            ) {
                              scrollEl = p;
                              break;
                            }
                            p = p.parentElement;
                          }
                        }
                        const sectionEl = document.querySelector(
                          `[data-testid="phase${phaseNum}-full-data-section"]`,
                        ) as HTMLElement | null;
                        if (scrollEl && sectionEl) {
                          const sRect = scrollEl.getBoundingClientRect();
                          const tRect = sectionEl.getBoundingClientRect();
                          const top = Math.max(
                            0,
                            tRect.top -
                              sRect.top +
                              scrollEl.scrollTop -
                              HEADER_OFFSET,
                          );
                          const start = scrollEl.scrollTop;
                          const dist = top - start;
                          if (Math.abs(dist) < 2) return;
                          const duration = Math.min(
                            550,
                            250 + Math.abs(dist) * 0.25,
                          );
                          const t0 =
                            typeof performance !== "undefined"
                              ? performance.now()
                              : Date.now();
                          const ease = (k: number) => 1 - Math.pow(1 - k, 3);
                          const step = () => {
                            const now =
                              typeof performance !== "undefined"
                                ? performance.now()
                                : Date.now();
                            const k = Math.min(1, (now - t0) / duration);
                            scrollEl.scrollTop = start + dist * ease(k);
                            if (k < 1) requestAnimationFrame(step);
                          };
                          if (typeof requestAnimationFrame !== "undefined")
                            requestAnimationFrame(step);
                          else scrollEl.scrollTop = top;
                          return;
                        }
                        if (sectionEl) {
                          try {
                            sectionEl.scrollIntoView({
                              behavior: "smooth",
                              block: "start",
                            });
                          } catch {}
                          return;
                        }
                      }
                      const anchorKey2 = `p${phaseNum}` as
                        | "p1"
                        | "p2"
                        | "p3"
                        | "p4";
                      const y = phaseAnchors.current[anchorKey2];
                      if (typeof y === "number") {
                        mainScrollRef.current?.scrollTo({
                          y: Math.max(0, y - HEADER_OFFSET),
                          animated: true,
                        });
                      }
                    }; // end doScroll
                    setTimeout(doScroll, 350);
                  };
                  return (
                    <Animated.View style={pillAnimatedStyle}>
                      <View
                        style={styles.progressInline}
                        testID="case-progress-indicator"
                      >
                        {trail.phases.map((label, i) => {
                          const isCurrent = i === trail.currentIndex;
                          const isCompleted = i < trail.currentIndex;
                          const isDone = label === "Done";
                          return (
                            <React.Fragment key={`${label}-${i}`}>
                              {i > 0 &&
                                (i === trail.currentIndex && !isDone ? (
                                  <PulsingDoubleArrow
                                    color={THEME.colors.primary}
                                    size={11}
                                    delayMs={120}
                                  />
                                ) : (
                                  <Ionicons
                                    name="chevron-forward"
                                    size={12}
                                    color={THEME.colors.iconMuted}
                                    style={{ marginHorizontal: 2 }}
                                  />
                                ))}
                              <TouchableOpacity
                                onPress={(ev) => scrollToPhase(label, ev)}
                                activeOpacity={0.7}
                                style={[
                                  styles.progressChip,
                                  isCurrent && styles.progressChipCurrent,
                                  isCompleted && styles.progressChipCompleted,
                                ]}
                                testID={`case-progress-chip-${i}`}
                                accessibilityRole="button"
                                accessibilityLabel={
                                  isCurrent
                                    ? `Current: ${label}`
                                    : `Jump to ${label} section`
                                }
                              >
                                <Text
                                  style={[
                                    styles.progressChipText,
                                    isCurrent && styles.progressChipTextCurrent,
                                    isCompleted &&
                                      styles.progressChipTextCompleted,
                                  ]}
                                >
                                  {label}
                                </Text>
                                {isDone && (
                                  <Ionicons
                                    name="checkmark-circle"
                                    size={12}
                                    color={THEME.colors.success}
                                    style={{ marginLeft: 3 }}
                                  />
                                )}
                              </TouchableOpacity>
                            </React.Fragment>
                          );
                        })}
                      </View>
                    </Animated.View>
                  );
                })()}
            </View>

            {/* End Treatment PENDING approval banner. Shown while the case
                is awaiting the next approver in the chain. Approver sees
                Approve / Reject buttons; everyone else sees a status-only view. */}
            {(procedure.status === "pending_end_treatment_supervisor" ||
              procedure.status === "pending_end_treatment_incharge") && (
              <EndTreatmentPendingBanner
                procedure={procedure}
                currentUser={user}
                onResolved={() => loadProcedure()}
              />
            )}

            {/* End Treatment REJECTED banner. Shown when the last
                end-treatment request was rejected; auto-hides once a new
                survival review or approval cycle overwrites it. */}
            {procedure.end_treatment_rejected &&
              procedure.status !== "treatment_ended" && (
                <View
                  style={styles.rejectedBanner}
                  testID="end-treatment-rejected-banner"
                >
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 8,
                      marginBottom: 4,
                    }}
                  >
                    <Ionicons name="alert-circle" size={18} color={THEME.colors.dangerDark} />
                    <Text style={styles.rejectedTitle}>
                      End treatment rejected
                    </Text>
                  </View>
                  <Text style={styles.rejectedBody}>
                    Rejected by{" "}
                    {procedure.end_treatment_rejected.by_name || "—"} ·{" "}
                    {procedure.end_treatment_rejected.by_role || ""}
                  </Text>
                  <Text style={styles.rejectedReason}>
                    "{procedure.end_treatment_rejected.comment}"
                  </Text>
                </View>
              )}

            {/* Treatment Termination Summary banner — rendered when the case
                status is `treatment_ended` (End Implant Treatment on the
                Survival Review). Provides the download / print entry-point
                for the medico-legal termination PDF. */}
            {procedure.status === "treatment_ended" && (
              <View
                style={styles.terminationBanner}
                testID="termination-banner"
              >
                <View style={styles.terminationTopRow}>
                  <View style={styles.terminationIconWrap}>
                    <Ionicons name="close-circle" size={22} color={THEME.colors.textInverse} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.terminationTitle}>
                      Implant Treatment Terminated
                    </Text>
                    <Text style={styles.terminationSubtitle}>
                      Ended by {procedure.treatment_ended_decision_maker || "—"}
                      {procedure.treatment_ended_at
                        ? ` · ${new Date(procedure.treatment_ended_at).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}`
                        : ""}
                    </Text>
                  </View>
                </View>
                {procedure.treatment_ended_reason && (
                  <View
                    style={styles.terminationReasonBox}
                    testID="termination-reason"
                  >
                    <Text style={styles.terminationReasonLabel}>
                      Reason on record
                    </Text>
                    <Text style={styles.terminationReasonText}>
                      "{procedure.treatment_ended_reason}"
                    </Text>
                  </View>
                )}
                <View style={styles.terminationActions}>
                  <TouchableOpacity accessibilityRole="button"
                    style={[
                      styles.terminationBtn,
                      styles.terminationBtnPrimary,
                      pdfLoading && styles.buttonDisabled,
                    ]}
                    onPress={async () => {
                      setPdfLoading(true);
                      try {
                        await generateTerminationSummaryPDF(procedure);
                      } finally {
                        setPdfLoading(false);
                      }
                    }}
                    disabled={pdfLoading}
                    testID="termination-download-btn"
                    data-testid="termination-download-btn"
                  >
                    {pdfLoading ? (
                      <ActivityIndicator color={THEME.colors.textInverse} size="small" />
                    ) : (
                      <>
                        <Ionicons
                          name="download-outline"
                          size={16}
                          color={THEME.colors.textInverse}
                        />
                        <Text style={styles.terminationBtnText}>
                          Download Summary PDF
                        </Text>
                      </>
                    )}
                  </TouchableOpacity>
                  <TouchableOpacity accessibilityRole="button"
                    style={[styles.terminationBtn, styles.terminationBtnGhost]}
                    onPress={async () => {
                      setPdfLoading(true);
                      try {
                        await printTerminationSummaryPDF(procedure);
                      } finally {
                        setPdfLoading(false);
                      }
                    }}
                    disabled={pdfLoading}
                    testID="termination-print-btn"
                    data-testid="termination-print-btn"
                  >
                    <Ionicons name="print-outline" size={16} color={THEME.colors.danger} />
                    <Text
                      style={[styles.terminationBtnText, { color: THEME.colors.danger }]}
                    >
                      Print
                    </Text>
                  </TouchableOpacity>
                </View>
                <Text style={styles.terminationFoot}>
                  No further replacement, healing or prosthetic phases can be
                  recorded on this case.
                </Text>

                {/* AI Exit Summary — soft clinical recommendations
                    auto-generated on first load and editable by case-owner /
                    supervisor / in-charge / administrator. */}
                <View
                  style={styles.exitSummaryCard}
                  testID="ai-exit-summary-card"
                >
                  <View style={styles.exitSummaryHeader}>
                    <View style={styles.exitSummaryTitleRow}>
                      <Ionicons
                        name="sparkles-outline"
                        size={16}
                        color={THEME.colors.dangerDark}
                      />
                      <Text style={styles.exitSummaryTitle}>
                        AI Exit Summary
                      </Text>
                      {procedure.ai_exit_summary?.edited && (
                        <View style={styles.exitSummaryEditedPill}>
                          <Text style={styles.exitSummaryEditedText}>
                            edited
                          </Text>
                        </View>
                      )}
                    </View>
                    {canEditExitSummary() &&
                      !editingExitSummary &&
                      !!procedure.ai_exit_summary?.text && (
                        <View style={{ flexDirection: "row", gap: 6 }}>
                          <TouchableOpacity accessibilityRole="button"
                            onPress={() => {
                              setExitSummaryDraft(
                                procedure.ai_exit_summary?.text || "",
                              );
                              setEditingExitSummary(true);
                            }}
                            style={styles.exitSummaryActionBtn}
                            testID="exit-summary-edit-btn"
                            data-testid="exit-summary-edit-btn"
                          >
                            <Ionicons
                              name="create-outline"
                              size={13}
                              color={THEME.colors.dangerDark}
                            />
                            <Text style={styles.exitSummaryActionText}>
                              Edit
                            </Text>
                          </TouchableOpacity>
                          <TouchableOpacity accessibilityRole="button"
                            onPress={regenerateExitSummary}
                            disabled={exitSummaryLoading}
                            style={[
                              styles.exitSummaryActionBtn,
                              exitSummaryLoading && { opacity: 0.5 },
                            ]}
                            testID="exit-summary-regenerate-btn"
                            data-testid="exit-summary-regenerate-btn"
                          >
                            <Ionicons
                              name="refresh"
                              size={13}
                              color={THEME.colors.dangerDark}
                            />
                            <Text style={styles.exitSummaryActionText}>
                              Regenerate
                            </Text>
                          </TouchableOpacity>
                        </View>
                      )}
                  </View>

                  {exitSummaryLoading && !procedure.ai_exit_summary?.text ? (
                    <View
                      style={styles.exitSummaryLoading}
                      testID="exit-summary-loading"
                    >
                      <ActivityIndicator size="small" color={THEME.colors.dangerDark} />
                      <Text style={styles.exitSummaryLoadingText}>
                        Drafting clinical recommendations…
                      </Text>
                    </View>
                  ) : editingExitSummary ? (
                    <View testID="exit-summary-editor">
                      <TextInput accessibilityLabel="Clinical exit summary"
                        value={exitSummaryDraft}
                        onChangeText={setExitSummaryDraft}
                        style={styles.exitSummaryInput}
                        multiline
                        editable={!savingExitSummary}
                        placeholder="Clinical exit summary..."
                        placeholderTextColor={THEME.colors.placeholder}
                        testID="exit-summary-input"
                        data-testid="exit-summary-input"
                      />
                      <View style={styles.exitSummaryEditActions}>
                        <TouchableOpacity accessibilityRole="button"
                          onPress={() => {
                            setEditingExitSummary(false);
                            setExitSummaryDraft("");
                          }}
                          style={[
                            styles.exitSummaryActionBtn,
                            { borderColor: THEME.colors.borderStrong },
                          ]}
                          disabled={savingExitSummary}
                        >
                          <Text
                            style={[
                              styles.exitSummaryActionText,
                              { color: THEME.colors.textSecondary },
                            ]}
                          >
                            Cancel
                          </Text>
                        </TouchableOpacity>
                        <TouchableOpacity accessibilityRole="button"
                          onPress={saveExitSummaryEdit}
                          style={[
                            styles.exitSummaryActionBtn,
                            styles.exitSummaryActionBtnPrimary,
                            savingExitSummary && { opacity: 0.6 },
                          ]}
                          disabled={savingExitSummary}
                          testID="exit-summary-save-btn"
                          data-testid="exit-summary-save-btn"
                        >
                          {savingExitSummary ? (
                            <ActivityIndicator size="small" color={THEME.colors.textInverse} />
                          ) : (
                            <>
                              <Ionicons
                                name="checkmark"
                                size={13}
                                color={THEME.colors.textInverse}
                              />
                              <Text
                                style={[
                                  styles.exitSummaryActionText,
                                  { color: THEME.colors.textInverse },
                                ]}
                              >
                                Save
                              </Text>
                            </>
                          )}
                        </TouchableOpacity>
                      </View>
                    </View>
                  ) : procedure.ai_exit_summary?.text ? (
                    <Text
                      style={styles.exitSummaryBody}
                      testID="exit-summary-text"
                    >
                      {procedure.ai_exit_summary.text}
                    </Text>
                  ) : (
                    <View style={styles.exitSummaryEmpty}>
                      <Text style={styles.exitSummaryEmptyText}>
                        Exit summary not yet generated.
                      </Text>
                      {canEditExitSummary() && (
                        <TouchableOpacity accessibilityRole="button"
                          onPress={regenerateExitSummary}
                          style={[
                            styles.exitSummaryActionBtn,
                            styles.exitSummaryActionBtnPrimary,
                          ]}
                          testID="exit-summary-generate-btn"
                          data-testid="exit-summary-generate-btn"
                        >
                          <Ionicons name="sparkles" size={13} color={THEME.colors.textInverse} />
                          <Text
                            style={[
                              styles.exitSummaryActionText,
                              { color: THEME.colors.textInverse },
                            ]}
                          >
                            Generate
                          </Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  )}
                  <Text style={styles.exitSummaryDisclaimer}>
                    AI-drafted recommendation · verify clinically before acting
                    · included in the Termination Summary PDF.
                  </Text>
                </View>
              </View>
            )}

            {/* Always-visible patient summary (outside the phase accordions) —
            name, age/sex, registration and tappable risk pills. */}
            <PatientHeaderStrip
              procedure={procedure}
              onAestheticPress={() => jumpToPhase1Section(eraSectionRef)}
              onMedicalPress={() => jumpToPhase1Section(medicalSectionRef)}
            />

            {/* Research Module: studies this case is in / eligible for */}
            <CaseResearchCard procedureId={String(id)} role={user?.role} />

            {/* ── Treatment Complete + Case Summary + Digital Sign-Off (rendered above timeline on completion) ── */}
            {procedure.status === "completed" && (
              <>
                <View style={styles.completedBanner}>
                  <Ionicons name="trophy" size={28} color={THEME.colors.success} />
                  <Text style={styles.completedText}>Treatment Complete</Text>
                  <Text style={styles.completedSubtext}>
                    All protocols have been approved successfully
                  </Text>
                  {/* iter-209: merged the yellow Case Completed badge facts directly
                  into this green banner so the case summary lives in one place.
                  Removes the duplicate yellow card that used to sit at the
                  bottom of the page, just above the implant-planning section. */}
                  {procedure.case_id && (
                    <Text
                      style={styles.completedCaseId}
                      testID="completed-case-id"
                    >
                      {procedure.case_id}
                    </Text>
                  )}
                  <View
                    style={styles.completedFactsGrid}
                    testID="completed-facts"
                  >
                    {(() => {
                      const operator =
                        procedure.student_name ||
                        (appRole(procedure.created_by_role) !== "student"
                          ? procedure.created_by_name
                          : null);
                      const operatorLabel = procedure.student_name
                        ? term("Student")
                        : appRole(procedure.created_by_role) === "supervisor"
                          ? term("Supervisor")
                          : appRole(procedure.created_by_role) === "implant_incharge"
                            ? term("Implant In-Charge")
                            : "Operator";
                      const completedOn = procedure.completed_at
                        ? new Date(procedure.completed_at).toLocaleDateString(
                            "en-IN",
                            { day: "numeric", month: "long", year: "numeric" },
                          )
                        : null;
                      const facts: {
                        icon: any;
                        label: string;
                        value: string | null | undefined;
                      }[] = [
                        {
                          icon: "person",
                          label: operatorLabel,
                          value: operator,
                        },
                        {
                          icon: "medkit",
                          label: "Procedure",
                          value: procedure.implant_procedure_type,
                        },
                        {
                          icon: "medical",
                          label: "Implants",
                          value:
                            procedure.number_of_implants != null
                              ? String(procedure.number_of_implants)
                              : null,
                        },
                        {
                          icon: "calendar",
                          label: "Completed",
                          value: completedOn,
                        },
                      ];
                      return facts
                        .filter((f) => f.value)
                        .map((f, i) => (
                          <View key={i} style={styles.completedFactRow}>
                            <Ionicons name={f.icon} size={14} color={THEME.colors.success} />
                            <Text style={styles.completedFactLabel}>
                              {f.label}:
                            </Text>
                            <Text
                              style={styles.completedFactValue}
                              numberOfLines={1}
                            >
                              {f.value}
                            </Text>
                          </View>
                        ));
                    })()}
                  </View>
                </View>
                <View
                  style={{
                    marginHorizontal: 16,
                    marginTop: 12,
                    marginBottom: 16,
                    backgroundColor: THEME.colors.surface,
                    borderRadius: 14,
                    borderWidth: 1.5,
                    borderColor: THEME.colors.success,
                    padding: 16,
                  }}
                  testID="digital-signoff-card"
                >
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 8,
                      marginBottom: 12,
                    }}
                  >
                    <Ionicons name="ribbon" size={20} color={THEME.colors.success} />
                    <Text
                      style={{
                        fontSize: 15,
                        fontWeight: "700",
                        color: THEME.colors.success,
                      }}
                    >
                      Digital Sign-Off
                    </Text>
                    <View
                      style={{
                        marginLeft: "auto",
                        backgroundColor: THEME.colors.successLight,
                        paddingHorizontal: 8,
                        paddingVertical: 2,
                        borderRadius: 8,
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 12,
                          fontWeight: "700",
                          color: THEME.colors.success,
                          letterSpacing: 0.5,
                        }}
                      >
                        ATTESTED
                      </Text>
                    </View>
                  </View>
                  {(() => {
                    const fmt = (v: any) => {
                      if (!v) return "—";
                      try {
                        const d = new Date(v);
                        return d.toLocaleString(undefined, {
                          dateStyle: "medium",
                          timeStyle: "short",
                        });
                      } catch {
                        return String(v);
                      }
                    };
                    const rows = [
                      {
                        role: term("Supervising Faculty"),
                        name: procedure.supervisor_name,
                        at: procedure.supervisor_final_delivery_approved_at,
                        note: procedure.phase4_step2_supervisor_notes,
                      },
                      {
                        role: term("Implant In-Charge"),
                        name: procedure.implant_incharge_name,
                        at: procedure.implant_incharge_final_delivery_approved_at,
                        note: procedure.phase4_step2_incharge_notes,
                      },
                    ];
                    return rows.map((r, i) => (
                      <View
                        key={i}
                        style={{
                          paddingVertical: 8,
                          borderTopWidth: i === 0 ? 0 : 1,
                          borderTopColor: THEME.colors.borderLight,
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 12,
                            color: THEME.colors.success,
                            fontWeight: "600",
                            textTransform: "uppercase",
                            letterSpacing: 0.5,
                          }}
                        >
                          {r.role}
                        </Text>
                        <Text
                          style={{
                            fontSize: 14,
                            color: THEME.colors.successDark,
                            fontWeight: "700",
                            marginTop: 2,
                          }}
                        >
                          {r.name || "—"}
                        </Text>
                        <Text
                          style={{
                            fontSize: 12,
                            color: THEME.colors.success,
                            marginTop: 2,
                          }}
                        >
                          {fmt(r.at)}
                        </Text>
                        {r.note ? (
                          <Text
                            style={{
                              fontSize: 12,
                              color: THEME.colors.textBody,
                              marginTop: 4,
                              fontStyle: "italic",
                            }}
                          >
                            "{r.note}"
                          </Text>
                        ) : null}
                      </View>
                    ));
                  })()}
                  <Text
                    style={{
                      fontSize: 12,
                      color: THEME.colors.success,
                      marginTop: 10,
                      fontStyle: "italic",
                    }}
                  >
                    Auto-stamped on case completion. Subsequent edits are
                    recorded in the case audit log.
                  </Text>
                </View>
                {user?.role !== "nurse" && (
                  <ImplantInfoCard procedureId={String(id)} />
                )}
              </>
            )}

            {/* iter-211: Existing Implants readback — only renders for Path A
            cases (case_origin === 'existing_implants'). Shows implant
            inventory + prosthesis history + structured failure analysis so
            the prosthodontist sees the clinical context immediately when
            opening the case from the Phase 4 inbox. */}
            {procedure.case_origin === "existing_implants" && (
              <View
                style={{
                  backgroundColor: THEME.colors.surface,
                  borderRadius: 12,
                  padding: 14,
                  marginBottom: 12,
                  borderLeftWidth: 4,
                  borderLeftColor: THEME.colors.primary,
                  borderWidth: 1,
                  borderColor: THEME.colors.borderLight,
                }}
                testID="existing-implants-block"
              >
                {/* iter-225: centred pill replacing the verbose "Path A (Replace
                Prosthesis Only)" label. Cleaner and matches the case-detail
                visual rhythm. */}
                <View style={{ alignItems: "center", marginBottom: 12 }}>
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 8,
                      backgroundColor: THEME.colors.primaryLight,
                      borderColor: THEME.colors.primaryMuted,
                      borderWidth: 1.5,
                      paddingHorizontal: 16,
                      paddingVertical: 8,
                      borderRadius: 999,
                    }}
                  >
                    <Ionicons
                      name="archive-outline"
                      size={18}
                      color={THEME.colors.primaryDark}
                    />
                    <Text
                      style={{
                        fontSize: 14,
                        fontWeight: "800",
                        color: THEME.colors.primaryDark,
                        letterSpacing: 0.3,
                      }}
                    >
                      Existing Implants · Prosthesis-Only
                    </Text>
                  </View>
                </View>

                {Array.isArray(procedure.existing_implants) &&
                procedure.existing_implants.length > 0 ? (
                  procedure.existing_implants.map((row: any, idx: number) => (
                    <View
                      key={idx}
                      style={{
                        backgroundColor: THEME.colors.surfaceSubtle,
                        borderRadius: 8,
                        borderWidth: 1,
                        borderColor: THEME.colors.primaryBorder,
                        padding: 10,
                        marginBottom: 8,
                      }}
                      testID={`existing-implant-row-${idx}`}
                    >
                      <View
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 8,
                          marginBottom: 6,
                        }}
                      >
                        <View
                          style={{
                            backgroundColor: THEME.colors.primary,
                            paddingHorizontal: 10,
                            paddingVertical: 4,
                            borderRadius: 6,
                          }}
                        >
                          <Text
                            style={{
                              color: THEME.colors.textInverse,
                              fontWeight: "800",
                              fontSize: 12,
                            }}
                          >
                            Implant {row.tooth || "—"}
                          </Text>
                        </View>
                        {row.system_unknown ? (
                          <View
                            style={{
                              backgroundColor: THEME.colors.goldLight,
                              borderColor: THEME.colors.goldBorder,
                              borderWidth: 1,
                              paddingHorizontal: 8,
                              paddingVertical: 4,
                              borderRadius: 999,
                            }}
                          >
                            <Text
                              style={{
                                fontSize: 12,
                                color: THEME.colors.warning,
                                fontWeight: "700",
                              }}
                            >
                              System Unknown
                            </Text>
                          </View>
                        ) : (
                          <Text
                            style={{
                              fontSize: 13,
                              color: THEME.colors.primaryDark,
                              fontWeight: "700",
                              flex: 1,
                            }}
                            numberOfLines={1}
                          >
                            {[row.brand, row.system]
                              .filter(Boolean)
                              .join(" · ") || "—"}
                          </Text>
                        )}
                      </View>
                      {!row.system_unknown && (
                        <View
                          style={{
                            flexDirection: "row",
                            flexWrap: "wrap",
                            gap: 12,
                            marginBottom: 4,
                          }}
                        >
                          {row.connection_type && (
                            <Text style={{ fontSize: 12, color: THEME.colors.textBody }}>
                              Conn:{" "}
                              <Text style={{ fontWeight: "700" }}>
                                {row.connection_type}
                              </Text>
                            </Text>
                          )}
                          {row.platform && (
                            <Text style={{ fontSize: 12, color: THEME.colors.textBody }}>
                              Platform:{" "}
                              <Text style={{ fontWeight: "700" }}>
                                {row.platform}
                              </Text>
                            </Text>
                          )}
                          {row.diameter_mm != null && (
                            <Text style={{ fontSize: 12, color: THEME.colors.textBody }}>
                              Ø:{" "}
                              <Text style={{ fontWeight: "700" }}>
                                {row.diameter_mm} mm
                              </Text>
                            </Text>
                          )}
                          {row.length_mm != null && (
                            <Text style={{ fontSize: 12, color: THEME.colors.textBody }}>
                              L:{" "}
                              <Text style={{ fontWeight: "700" }}>
                                {row.length_mm} mm
                              </Text>
                            </Text>
                          )}
                          {row.gingival_height_mm != null && (
                            <Text style={{ fontSize: 12, color: THEME.colors.textBody }}>
                              GH:{" "}
                              <Text style={{ fontWeight: "700" }}>
                                {row.gingival_height_mm} mm
                              </Text>
                            </Text>
                          )}
                        </View>
                      )}
                      {(row.surgery_date ||
                        row.original_surgeon ||
                        row.abutment_present !== null) && (
                        <Text
                          style={{
                            fontSize: 12,
                            color: THEME.colors.textMuted,
                            lineHeight: 17,
                          }}
                        >
                          {row.surgery_date
                            ? `Placed: ${row.surgery_date}`
                            : ""}
                          {row.surgery_date && row.original_surgeon
                            ? "  •  "
                            : ""}
                          {row.original_surgeon
                            ? `Surgeon: ${row.original_surgeon}`
                            : ""}
                          {(row.surgery_date || row.original_surgeon) &&
                          row.abutment_present !== null
                            ? "  •  "
                            : ""}
                          {row.abutment_present === true
                            ? "Abutment in place"
                            : row.abutment_present === false
                              ? "No abutment"
                              : ""}
                        </Text>
                      )}
                      {row.notes && (
                        <Text
                          style={{
                            fontSize: 12,
                            color: THEME.colors.textBody,
                            marginTop: 4,
                            fontStyle: "italic",
                          }}
                        >
                          "{row.notes}"
                        </Text>
                      )}
                      {/* iter-228: per-implant IOPA thumbnail (resolved from
                      `existing_implants[i].iopa_url` first, then positional
                      `radiographs.iopas[i]`). Visible to the creator,
                      supervisor of record, and implant in-charge. */}
                      {(() => {
                        const perImplant =
                          row.iopa_url ||
                          (procedure.radiographs?.iopas || [])[idx] ||
                          "";
                        if (!perImplant) return null;
                        return (
                          <RadiographThumb
                            filename={String(perImplant)}
                            testID={`existing-impl-iopa-${idx}`}
                            label={`IOPA · Implant ${row.tooth || "—"}`}
                          />
                        );
                      })()}
                    </View>
                  ))
                ) : (
                  <Text
                    style={{ fontSize: 12, color: THEME.colors.textMuted, fontStyle: "italic" }}
                  >
                    No implants captured.
                  </Text>
                )}

                {/* iter-228: case-level OPG / CBCT for full-arch existing-implant
                cases. Falls back to either the wizard-level `radiographs.opg_url`
                or the legacy `cbct_file` field. */}
                {(procedure.radiographs?.opg_url || procedure.cbct_file) && (
                  <View
                    style={{ marginTop: 4 }}
                    testID="existing-implants-opg-block"
                  >
                    <RadiographThumb
                      filename={String(
                        procedure.radiographs?.opg_url || procedure.cbct_file,
                      )}
                      testID="existing-impl-opg-thumb"
                      label="OPG / CBCT"
                    />
                  </View>
                )}

                {/* Prosthesis history & failure analysis */}
                {procedure.prosthesis_history &&
                  procedure.prosthesis_history.had_prosthesis && (
                    <View
                      style={{
                        marginTop: 8,
                        paddingTop: 12,
                        borderTopWidth: 1,
                        borderTopColor: THEME.colors.borderLight,
                      }}
                      testID="prosthesis-history-block"
                    >
                      <Text
                        style={{
                          fontSize: 13,
                          fontWeight: "800",
                          color: THEME.colors.primary,
                          marginBottom: 6,
                        }}
                      >
                        Prosthesis History
                      </Text>
                      <View
                        style={{
                          flexDirection: "row",
                          flexWrap: "wrap",
                          gap: 12,
                          marginBottom: 8,
                        }}
                      >
                        {procedure.prosthesis_history.prosthesis_type && (
                          <Text style={{ fontSize: 12, color: THEME.colors.textBody }}>
                            Type:{" "}
                            <Text style={{ fontWeight: "700" }}>
                              {procedure.prosthesis_history.prosthesis_type}
                            </Text>
                          </Text>
                        )}
                        {procedure.prosthesis_history.material && (
                          <Text style={{ fontSize: 12, color: THEME.colors.textBody }}>
                            Material:{" "}
                            <Text style={{ fontWeight: "700" }}>
                              {procedure.prosthesis_history.material}
                            </Text>
                          </Text>
                        )}
                        {procedure.prosthesis_history.placement_date && (
                          <Text style={{ fontSize: 12, color: THEME.colors.textBody }}>
                            Placed:{" "}
                            <Text style={{ fontWeight: "700" }}>
                              {procedure.prosthesis_history.placement_date}
                            </Text>
                          </Text>
                        )}
                        {procedure.prosthesis_history.lab_name && (
                          <Text style={{ fontSize: 12, color: THEME.colors.textBody }}>
                            Lab:{" "}
                            <Text style={{ fontWeight: "700" }}>
                              {procedure.prosthesis_history.lab_name}
                            </Text>
                          </Text>
                        )}
                      </View>

                      {procedure.prosthesis_history.failed && (
                        <View
                          style={{
                            backgroundColor: THEME.colors.surfaceSubtle,
                            borderRadius: 8,
                            borderWidth: 1,
                            borderColor: THEME.colors.dangerBorder,
                            padding: 10,
                          }}
                          testID="failure-analysis-block"
                        >
                          <View
                            style={{
                              flexDirection: "row",
                              alignItems: "center",
                              gap: 6,
                              marginBottom: 8,
                            }}
                          >
                            <Ionicons
                              name="warning"
                              size={16}
                              color={THEME.colors.danger}
                            />
                            <Text
                              style={{
                                fontSize: 13,
                                fontWeight: "800",
                                color: THEME.colors.danger,
                                letterSpacing: 0.3,
                              }}
                            >
                              Failure Analysis
                            </Text>
                          </View>
                          {Array.isArray(
                            procedure.prosthesis_history.failure_categories,
                          ) &&
                            procedure.prosthesis_history.failure_categories
                              .length > 0 && (
                              <View
                                style={{
                                  flexDirection: "row",
                                  flexWrap: "wrap",
                                  gap: 6,
                                  marginBottom: 6,
                                }}
                              >
                                {procedure.prosthesis_history.failure_categories.map(
                                  (c: string) => (
                                    <View
                                      key={c}
                                      style={{
                                        backgroundColor: THEME.colors.danger,
                                        paddingHorizontal: 10,
                                        paddingVertical: 4,
                                        borderRadius: 999,
                                      }}
                                    >
                                      <Text
                                        style={{
                                          color: THEME.colors.textInverse,
                                          fontSize: 12,
                                          fontWeight: "700",
                                        }}
                                      >
                                        {c}
                                      </Text>
                                    </View>
                                  ),
                                )}
                              </View>
                            )}
                          {Array.isArray(
                            procedure.prosthesis_history.failure_modes,
                          ) &&
                            procedure.prosthesis_history.failure_modes.length >
                              0 && (
                              <View style={{ marginBottom: 6 }}>
                                <Text
                                  style={{
                                    fontSize: 12,
                                    fontWeight: "700",
                                    color: THEME.colors.brown,
                                    marginBottom: 3,
                                  }}
                                >
                                  MODES
                                </Text>
                                <View
                                  style={{
                                    flexDirection: "row",
                                    flexWrap: "wrap",
                                    gap: 4,
                                  }}
                                >
                                  {procedure.prosthesis_history.failure_modes.map(
                                    (m: string) => (
                                      <View
                                        key={m}
                                        style={{
                                          backgroundColor: THEME.colors.dangerLight,
                                          borderWidth: 1,
                                          borderColor: THEME.colors.dangerBorder,
                                          paddingHorizontal: 8,
                                          paddingVertical: 3,
                                          borderRadius: 6,
                                        }}
                                      >
                                        <Text
                                          style={{
                                            color: THEME.colors.dangerDark,
                                            fontSize: 12,
                                            fontWeight: "600",
                                          }}
                                        >
                                          {m}
                                        </Text>
                                      </View>
                                    ),
                                  )}
                                </View>
                              </View>
                            )}
                          {Array.isArray(
                            procedure.prosthesis_history.suspected_root_causes,
                          ) &&
                            procedure.prosthesis_history.suspected_root_causes
                              .length > 0 && (
                              <View style={{ marginBottom: 6 }}>
                                <Text
                                  style={{
                                    fontSize: 12,
                                    fontWeight: "700",
                                    color: THEME.colors.brown,
                                    marginBottom: 3,
                                  }}
                                >
                                  SUSPECTED ROOT CAUSES
                                </Text>
                                <View
                                  style={{
                                    flexDirection: "row",
                                    flexWrap: "wrap",
                                    gap: 4,
                                  }}
                                >
                                  {procedure.prosthesis_history.suspected_root_causes.map(
                                    (c: string) => (
                                      <View
                                        key={c}
                                        style={{
                                          backgroundColor: THEME.colors.warningLight,
                                          borderWidth: 1,
                                          borderColor: THEME.colors.warningBorder,
                                          paddingHorizontal: 8,
                                          paddingVertical: 3,
                                          borderRadius: 6,
                                        }}
                                      >
                                        <Text
                                          style={{
                                            color: THEME.colors.warning,
                                            fontSize: 12,
                                            fontWeight: "600",
                                          }}
                                        >
                                          {c}
                                        </Text>
                                      </View>
                                    ),
                                  )}
                                </View>
                              </View>
                            )}
                          {procedure.prosthesis_history.failure_narrative && (
                            <Text
                              style={{
                                fontSize: 12,
                                color: THEME.colors.text,
                                marginTop: 6,
                                fontStyle: "italic",
                                lineHeight: 18,
                              }}
                            >
                              "{procedure.prosthesis_history.failure_narrative}"
                            </Text>
                          )}
                          {Array.isArray(
                            procedure.prosthesis_history.attachments,
                          ) &&
                            procedure.prosthesis_history.attachments.length >
                              0 && (
                              <View
                                style={{
                                  flexDirection: "row",
                                  gap: 6,
                                  flexWrap: "wrap",
                                  marginTop: 8,
                                }}
                              >
                                {procedure.prosthesis_history.attachments.map(
                                  (url: string, i: number) => (
                                    <View
                                      key={i}
                                      style={{
                                        flexDirection: "row",
                                        alignItems: "center",
                                        gap: 4,
                                        backgroundColor: THEME.colors.primaryLight,
                                        paddingHorizontal: 8,
                                        paddingVertical: 5,
                                        borderRadius: 999,
                                      }}
                                    >
                                      <Ionicons
                                        name="image"
                                        size={12}
                                        color={THEME.colors.primary}
                                      />
                                      <Text
                                        style={{
                                          fontSize: 12,
                                          color: THEME.colors.primary,
                                          fontWeight: "700",
                                        }}
                                      >
                                        Attachment {i + 1}
                                      </Text>
                                    </View>
                                  ),
                                )}
                              </View>
                            )}
                        </View>
                      )}
                    </View>
                  )}
              </View>
            )}
            {/* iter-341/343: Implant Survival Review card. Appears once a
            case has reached Phase 2 (any post-phase2 status) and stays
            visible even after Phase 3+ so retrospective reviews are
            possible. Requires at least one implant in any of the three
            data sources (implants[], existing_implants[], implant_plans[]).
        */}

            {procedure?.phase2_completed_at ? (
              <ImplantLifecycleTimeline
                procedureId={String(procedure.id || procedure._id)}
              />
            ) : null}
            {/* Treatment Timeline / Progress Tracker */}
            <View
              style={styles.timelineContainer}
              testID="treatment-timeline"
              data-testid="treatment-timeline"
            >
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  marginBottom: 12,
                }}
              >
                <Text style={styles.timelineTitle}>Treatment Progress</Text>
                {(() => {
                  // Total treatment duration: earliest known phase date to latest.
                  const candidates = [
                    procedure.procedure_date,
                    procedure.phase2_actual_done_date,
                    procedure.phase3_done_date,
                    procedure.phase4_step1_done_date,
                    procedure.phase4_step2_done_date,
                  ].filter(Boolean) as string[];
                  if (candidates.length < 2) return null;
                  const dates = candidates
                    .map((d) => new Date(d))
                    .filter((d) => !isNaN(d.getTime()));
                  if (dates.length < 2) return null;
                  const min = new Date(
                    Math.min(...dates.map((d) => d.getTime())),
                  );
                  const max = new Date(
                    Math.max(...dates.map((d) => d.getTime())),
                  );
                  const days = Math.max(
                    0,
                    Math.round(
                      (max.getTime() - min.getTime()) / (1000 * 60 * 60 * 24),
                    ),
                  );
                  const label =
                    days < 7
                      ? `${days} day${days === 1 ? "" : "s"}`
                      : days < 60
                        ? `${Math.round(days / 7)} week${Math.round(days / 7) === 1 ? "" : "s"}`
                        : `${Math.round(days / 30)} month${Math.round(days / 30) === 1 ? "" : "s"} (${days} days)`;
                  return (
                    <View
                      style={styles.durationPill}
                      testID="treatment-duration-pill"
                      data-testid="treatment-duration-pill"
                    >
                      <Ionicons name="time-outline" size={12} color={THEME.colors.primary} />
                      <Text style={styles.durationPillText}>
                        Total: {label}
                      </Text>
                    </View>
                  );
                })()}
              </View>
              <View style={styles.timelineSteps}>
                {(() => {
                  // iter-225: drop the Phase 2 step for existing-implant cases —
                  // the implant surgery already happened and is captured in
                  // existing_implants[] on Phase 1.
                  const isExistingImplant =
                    procedure.case_origin === "existing_implants";
                  // iter-272: each completed phase shows the assigned approver(s).
                  // Phase 1-4 all require sign-off from the supervisor +
                  // implant in-charge. We treat the assigned roles as the
                  // approver line — accurate because the dual-approval gate
                  // only opens once both have stamped. We avoid stacking a
                  // second "Dr." prefix when the stored name already starts
                  // with a clinical title (Dr./Prof./Mr./Mrs./Ms.).
                  const TITLE_RE = /^(dr\.?|prof\.?|mr\.?|mrs\.?|ms\.?)\s/i;
                  const withDoctorTitle = (n?: string) => {
                    if (!n) return "";
                    return TITLE_RE.test(n.trim())
                      ? n.trim()
                      : `Dr. ${n.trim()}`;
                  };
                  const sup = procedure.supervisor_name?.trim();
                  const inc = procedure.implant_incharge_name?.trim();
                  const approverParts: string[] = [];
                  if (sup) approverParts.push(withDoctorTitle(sup));
                  if (inc && inc !== sup)
                    approverParts.push(withDoctorTitle(inc));
                  const phaseApprover = approverParts.length
                    ? `Approved by ${approverParts.join(" & ")}`
                    : null;
                  const allSteps = [
                    {
                      key: "phase1",
                      label: "Phase 1",
                      subtitle: isExistingImplant
                        ? "Examination and Case Details"
                        : "Diagnosis and Treatment Planning",
                      done: [
                        "phase1_approved",
                        "pending_phase2",
                        "phase2_approved",
                        "pending_stage2_surgical",
                        "stage2_surgical_approved",
                        "pending_stage2_prosthetic",
                        "completed",
                      ].includes(procedure.status),
                      // Pre-Implant Augmentation keeps the case at status
                      // "augmentation_in_progress" while Phase 1 is still
                      // effectively open (planning resumes after Step 3) —
                      // treat it the same as pending_phase1 here so Phase 1
                      // shows as the active step, not a plain unstarted dot.
                      active:
                        procedure.status === "pending_phase1" ||
                        procedure.status === "augmentation_in_progress",
                      timestamp:
                        procedure.status === "augmentation_in_progress" ||
                        procedure.status === "treatment_ended"
                          ? null
                          : procedure.phase1_completed_at,
                      approver: phaseApprover,
                    },
                    {
                      key: "phase2",
                      label: "Phase 2",
                      subtitle: "Implant Surgery",
                      done: [
                        "phase2_approved",
                        "pending_stage2_surgical",
                        "stage2_surgical_approved",
                        "pending_stage2_prosthetic",
                        "completed",
                      ].includes(procedure.status),
                      active: ["phase1_approved", "pending_phase2"].includes(
                        procedure.status,
                      ),
                      timestamp: procedure.phase2_completed_at,
                      approver: phaseApprover,
                    },
                    {
                      key: "stage2s",
                      label: "Phase 3",
                      subtitle: "Healing and Second Stage Surgery",
                      done: [
                        "stage2_surgical_approved",
                        "pending_stage2_prosthetic",
                        "completed",
                      ].includes(procedure.status),
                      active: [
                        "phase2_approved",
                        "pending_stage2_surgical",
                      ].includes(procedure.status),
                      timestamp: procedure.stage2_surgical_completed_at,
                      approver: phaseApprover,
                    },
                    {
                      key: "stage2p",
                      label: "Phase 4",
                      subtitle: "Prosthetic Rehabilitation",
                      done: procedure.status === "completed",
                      active: [
                        "stage2_surgical_approved",
                        "pending_stage2_prosthetic",
                      ].includes(procedure.status),
                      timestamp: procedure.stage2_prosthetic_completed_at,
                      approver: phaseApprover,
                    },
                    {
                      key: "complete",
                      label: "Complete",
                      subtitle: "Treatment Done",
                      done: procedure.status === "completed",
                      active: false,
                      timestamp: procedure.treatment_completed_at,
                      approver: null /* duplicate of Phase 4 — keep clean */,
                    },
                  ];
                  return isExistingImplant
                    ? allSteps.filter((s) => s.key !== "phase2")
                    : allSteps;
                })().map((step: any, index, arr) => (
                  <View key={step.key} style={styles.timelineStep}>
                    <View style={styles.timelineNodeCol}>
                      <View
                        style={[
                          styles.timelineNode,
                          step.done && styles.timelineNodeDone,
                          step.active && styles.timelineNodeActive,
                        ]}
                      >
                        {step.done ? (
                          <Ionicons name="checkmark" size={14} color={THEME.colors.textInverse} />
                        ) : step.active ? (
                          <View style={styles.timelinePulse} />
                        ) : (
                          <View style={styles.timelineDot} />
                        )}
                      </View>
                      {index < arr.length - 1 && (
                        <View
                          style={[
                            styles.timelineLine,
                            step.done && styles.timelineLineDone,
                          ]}
                        />
                      )}
                    </View>
                    <View style={styles.timelineLabelCol}>
                      <Text
                        style={[
                          styles.timelineLabel,
                          step.done && styles.timelineLabelDone,
                          step.active && styles.timelineLabelActive,
                        ]}
                      >
                        {step.label}
                      </Text>
                      <Text style={styles.timelineSubtitle}>
                        {step.subtitle}
                      </Text>
                      {step.done && step.approver ? (
                        <Text
                          style={styles.timelineApprover}
                          numberOfLines={2}
                          data-testid={`timeline-approver-${step.key}`}
                        >
                          {step.approver}
                        </Text>
                      ) : null}
                      {step.timestamp && (
                        <Text style={styles.timelineTimestamp}>
                          {format(new Date(step.timestamp), "MMM dd, HH:mm")}
                        </Text>
                      )}
                    </View>
                  </View>
                ))}
              </View>
            </View>

            {/* ── Passive "Awaiting student to start Phase N" indicator ─────────
             For reviewers (Supervisor / In-Charge / Administrator) who are NOT
             the case owner — they can't tap to act on the next phase themselves,
             so we surface who is blocking progress at a glance. Hidden for the
             owner (who sees the big actionable CTA instead) and for Nurse. */}
            {(() => {
              const isOwner =
                !!(procedure.student_id && user?.id === procedure.student_id) ||
                !!(
                  procedure.created_by_id &&
                  user?.id === procedure.created_by_id
                );
              const isReviewer =
                user?.role === "supervisor" ||
                user?.role === "implant_incharge" ||
                user?.role === "administrator" ||
                user?.role === "super_admin";
              if (!isReviewer || isOwner) return null;
              const waitingMap: Record<string, string> = {
                phase1_approved:
                  term("Awaiting student to start Phase 2 — Implant Surgery"),
                phase2_approved:
                  term("Awaiting student to start Phase 3 — Healing and Second Stage Surgery"),
                stage2_surgical_approved:
                  term("Awaiting student to start Phase 4 — Prosthetic Rehabilitation"),
                stage2_prosthetic_step1_approved:
                  term("Awaiting student to start Phase 4 Step 2 — Final Restoration"),
              };
              const msg = waitingMap[procedure.status];
              if (!msg) return null;
              return (
                <View
                  style={styles.awaitingRow}
                  testID="awaiting-next-phase-indicator"
                >
                  <Ionicons
                    name="hourglass-outline"
                    size={14}
                    color={THEME.colors.textSecondary}
                  />
                  <Text style={styles.awaitingText}>{msg}</Text>
                </View>
              );
            })()}

            {/* iter-189: Pre-Op countdown banner — visible to all team members on a
            phase1_approved case where Pre-Op is not yet stamped. Surgery time is
            parsed from procedure_date + procedure_time (24h or 12h format). */}
            {(() => {
              if (procedure?.status !== "phase1_approved") return null;
              if (procedure?.phase2_preop_completed_at) return null;
              const dateStr = procedure?.procedure_date;
              const timeStr = procedure?.procedure_time;
              if (!dateStr || !timeStr) return null;
              // Try 12h then 24h.
              let surgeryAt: Date | null = null;
              const t1 = new Date(`${dateStr} ${timeStr}`);
              if (!isNaN(t1.getTime())) surgeryAt = t1;
              if (!surgeryAt) return null;
              const diffMs = surgeryAt.getTime() - Date.now();
              // Show only if surgery is within next 24h (and not >2h past — tolerate
              // delayed start of the case).
              if (diffMs < -2 * 3600 * 1000 || diffMs > 24 * 3600 * 1000)
                return null;
              const absMin = Math.max(0, Math.round(diffMs / 60000));
              const h = Math.floor(absMin / 60);
              const m = absMin % 60;
              const remaining = h > 0 ? `${h}h ${m}m` : `${m}m`;
              const urgent = absMin <= 30;
              const bgColor = urgent ? THEME.colors.dangerLight : THEME.colors.warningLight;
              const accent = urgent ? THEME.colors.danger : THEME.colors.warning;
              return (
                <View
                  style={{
                    marginHorizontal: 16,
                    marginVertical: 8,
                    backgroundColor: bgColor,
                    borderLeftWidth: 4,
                    borderLeftColor: accent,
                    borderRadius: 8,
                    padding: 12,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 10,
                  }}
                  testID="preop-countdown-banner"
                >
                  <Ionicons
                    name={urgent ? "alert-circle" : "time-outline"}
                    size={20}
                    color={accent}
                  />
                  <View style={{ flex: 1 }}>
                    <Text
                      style={{ color: accent, fontSize: 13, fontWeight: "700" }}
                    >
                      {urgent ? "URGENT — " : ""}Surgery in {remaining}
                    </Text>
                    <Text style={{ color: accent, fontSize: 12, marginTop: 2 }}>
                      Pre-Surgical Checklist not yet completed.
                    </Text>
                  </View>
                </View>
              );
            })()}

            {/* Phase 2 edit-request banner for Supervisor / In-Charge / Admin.
            Shown only if there is a pending request on this case. Tap "Edit Now"
            opens Phase2EditModal which patches phase2_data.prosthesis_type /
            healing_abutment_cuff_height and calls /resolve. */}
            {(() => {
              const pending = Array.isArray(procedure?.phase2_edit_requests)
                ? procedure.phase2_edit_requests.find(
                    (r: any) => r?.status === "pending",
                  )
                : null;
              if (!pending) return null;
              const canResolve =
                user?.role === "implant_incharge" ||
                user?.role === "administrator" ||
                user?.role === "super_admin" ||
                (user?.role === "supervisor" &&
                  procedure?.supervisor_id === user?.id);
              if (!canResolve) return null;
              return (
                <View
                  style={styles.phase2EditBanner}
                  testID="phase2-edit-request-banner"
                >
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 8,
                      marginBottom: 6,
                    }}
                  >
                    <Ionicons name="alert-circle" size={18} color={THEME.colors.warning} />
                    <Text style={styles.phase2EditBannerTitle}>
                      {pending.requested_by_name || term("Student")} requested Phase 2
                      edit
                    </Text>
                  </View>
                  {!!pending.note && (
                    <Text style={styles.phase2EditBannerNote}>
                      “{pending.note}”
                    </Text>
                  )}
                  <TouchableOpacity accessibilityRole="button"
                    style={styles.phase2EditResolveBtn}
                    onPress={() => setShowPhase2EditModal(true)}
                    testID="phase2-edit-open-modal-btn"
                  >
                    <Ionicons name="create-outline" size={16} color={THEME.colors.textInverse} />
                    <Text style={styles.phase2EditResolveText}>Edit Now</Text>
                  </TouchableOpacity>
                </View>
              );
            })()}

            {/* Consent form action row. Upload/Replace/Edit is restricted to the
            Phase 1 lifecycle (pending_phase1 or phase1_approved) — after Phase 2
            submission the consent form is locked and can no longer be changed.
            Viewing the already-uploaded form, however, stays available for the
            rest of the case lifecycle (audit/reference) instead of disappearing.
            Upload is restricted to the case scheduler (owner) + Nurse. Non-owner Supervisor /
            In-Charge / Admin can only VIEW the uploaded file once it exists — they don't get
            the Upload button or the blank template print/export, which aren't useful for them. */}
            {(() => {
              const isOwner =
                !!(procedure.student_id && user?.id === procedure.student_id) ||
                !!(
                  procedure.created_by_id &&
                  user?.id === procedure.created_by_id
                );
              const canUpload = user?.role === "nurse" || isOwner;
              const canViewOnly =
                !canUpload &&
                [
                  "supervisor",
                  "implant_incharge",
                  "administrator",
                  "super_admin",
                  "dentist",
                  "chief_dentist",
                ].includes(user?.role || "");
              const phase1Window =
                procedure.status === "pending_phase1" ||
                procedure.status === "phase1_approved";
              const consentUploaded = !!procedure.patient_consent_form;
              if (!phase1Window) {
                // Locked window (Phase 2+): no upload/edit, but keep the
                // already-uploaded form viewable for anyone who could
                // otherwise see this action row.
                if (!consentUploaded || !(canUpload || canViewOnly))
                  return null;
                const filename = procedure.patient_consent_form?.filename;
                const openLockedConsent = async () => {
                  try {
                    // Legacy e-signed consent stored only the signature image:
                    // open the complete signed form instead.
                    if (
                      procedure.consent_esign?.filename &&
                      (!filename || /\.png$/i.test(filename))
                    ) {
                      await downloadConsentTemplate(String(id));
                      return;
                    }
                    if (!filename) {
                      notify("Error", "Consent form filename missing");
                      return;
                    }
                    const fileUrl = await mintFileToken(filename);
                    await openDocument(fileUrl, filename);
                  } catch {
                    notify("Error", "Could not open consent form");
                  }
                };
                return (
                  <View
                    style={styles.consentActionRow}
                    testID="consent-action-row"
                  >
                    <TouchableOpacity accessibilityRole="button"
                      style={[
                        styles.consentActionBtn,
                        styles.consentActionBtnSecondary,
                      ]}
                      onPress={openLockedConsent}
                      activeOpacity={0.85}
                      testID="consent-view-uploaded-btn"
                    >
                      <Ionicons
                        name="document-text-outline"
                        size={16}
                        color={THEME.colors.textInverse}
                      />
                      <Text style={styles.consentActionBtnTextSecondary}>
                        View Patient Consent Form
                      </Text>
                    </TouchableOpacity>
                  </View>
                );
              }
              // Non-owner sup/in-charge/admin: render an "Awaiting Student/Nurse..." pill when
              // no consent has been uploaded yet, so reviewers can see the status at a glance.
              if (!canUpload && !canViewOnly) return null;
              const openUploadedConsent = async () => {
                try {
                  // patient_consent_form is an object ({filename, original_name,
                  // ...}), not a bare filename — and mintFileToken pulls a fresh
                  // scoped token at click time instead of reusing whatever access
                  // token happened to be in state when the screen loaded (which
                  // may have since expired, causing this to "sometimes" fail).
                  const filename = procedure.patient_consent_form?.filename;
                  // Consents e-signed before the server started saving the full
                  // signed PDF stored only the signature image — show the
                  // complete form (generated with that signature) instead.
                  if (
                    procedure.consent_esign?.filename &&
                    (!filename || /\.png$/i.test(filename))
                  ) {
                    await downloadConsentTemplate(String(id));
                    return;
                  }
                  if (!filename) {
                    notify("Error", "Consent form filename missing");
                    return;
                  }
                  const fileUrl = await mintFileToken(filename);
                  await openDocument(fileUrl, filename);
                } catch {
                  notify("Error", "Could not open consent form");
                }
              };
              // Reviewers (supervisor / in-charge / admin) see ONLY a passive "Awaiting..."
              // pill when consent is not yet uploaded. The "Edit Patient Consent Form" action
              // for In-Charge is gated to appear ONLY after the student/nurse has uploaded.
              if (canViewOnly && !consentUploaded) {
                return (
                  <View
                    style={styles.consentActionRow}
                    testID="consent-action-row"
                  >
                    <View
                      style={styles.awaitingRow}
                      testID="awaiting-consent-indicator"
                    >
                      <Ionicons
                        name="hourglass-outline"
                        size={14}
                        color={THEME.colors.textSecondary}
                      />
                      <Text style={styles.awaitingText}>
                        {term("Awaiting Student/Nurse to upload the patient consent form")}
                      </Text>
                    </View>
                  </View>
                );
              }
              return (
                <View
                  style={styles.consentActionRow}
                  testID="consent-action-row"
                >
                  {canUpload && (
                    <TouchableOpacity accessibilityRole="button"
                      style={[
                        styles.consentActionBtn,
                        styles.consentActionBtnPrimary,
                        uploadingConsent && styles.buttonDisabled,
                      ]}
                      onPress={uploadConsentForProcedure}
                      disabled={uploadingConsent}
                      activeOpacity={0.85}
                      testID="consent-upload-btn"
                    >
                      {uploadingConsent ? (
                        <ActivityIndicator color={THEME.colors.textInverse} size="small" />
                      ) : (
                        <>
                          <Ionicons
                            name={
                              consentUploaded
                                ? "refresh"
                                : "cloud-upload-outline"
                            }
                            size={16}
                            color={THEME.colors.textInverse}
                          />
                          <Text style={styles.consentActionBtnText}>
                            {consentUploaded
                              ? "Replace consent form"
                              : "Upload consent form"}
                          </Text>
                        </>
                      )}
                    </TouchableOpacity>
                  )}
                  {canUpload && (
                    <TouchableOpacity accessibilityRole="button"
                      style={[
                        styles.consentActionBtn,
                        styles.consentActionBtnEsign,
                      ]}
                      onPress={() =>
                        router.push(`/procedures/consent-sign/${id}` as any)
                      }
                      activeOpacity={0.85}
                      testID="consent-esign-btn"
                    >
                      <Ionicons name="finger-print" size={16} color={THEME.colors.textInverse} />
                      <Text style={styles.consentActionBtnText}>
                        {consentUploaded
                          ? "Re-sign on this device"
                          : "e-Sign on this device"}
                      </Text>
                    </TouchableOpacity>
                  )}
                  {canUpload && (
                    <ExportPrintMenu
                      label="Export / Print consent form"
                      buttonStyle={[
                        styles.consentActionBtn,
                        styles.consentActionBtnSecondary,
                      ]}
                      textStyle={styles.consentActionBtnTextSecondary}
                      triggerIcon="share-outline"
                      triggerIconSize={14}
                      testID="consent-export-print-action"
                      popoverTitle="Patient Consent Form"
                      printLabel="Print consent form"
                      exportLabel="Download PDF"
                      onPrint={() => printConsentTemplate(id as string)}
                      onExport={() => downloadConsentTemplate(id as string)}
                    />
                  )}
                  {canUpload && !consentUploaded && (
                    <Text style={styles.consentActionHint}>
                      Template is pre-filled with patient & procedure details.
                      Print, get the patient to sign, then tap Upload above.
                    </Text>
                  )}
                  {canViewOnly && consentUploaded && (
                    <TouchableOpacity accessibilityRole="button"
                      style={[
                        styles.consentActionBtn,
                        styles.consentActionBtnSecondary,
                      ]}
                      onPress={openUploadedConsent}
                      activeOpacity={0.85}
                      testID="consent-view-uploaded-btn"
                    >
                      <Ionicons
                        name="document-text-outline"
                        size={16}
                        color={THEME.colors.textInverse}
                      />
                      <Text style={styles.consentActionBtnTextSecondary}>
                        View Patient Consent Form
                      </Text>
                    </TouchableOpacity>
                  )}
                  {/* Implant In-Charge can ALWAYS edit the consent on any case
                  they're not the owner of. Opens a bottom-sheet with the
                  same two actions (Reprint + Upload) as the scheduler. */}
                  {user?.role === "implant_incharge" && !canUpload && (
                    <TouchableOpacity accessibilityRole="button"
                      style={[
                        styles.consentActionBtn,
                        styles.consentActionBtnPrimary,
                      ]}
                      onPress={() => setShowInchargeConsentEdit(true)}
                      activeOpacity={0.85}
                      testID="incharge-edit-consent-btn"
                    >
                      <Ionicons name="create-outline" size={16} color={THEME.colors.textInverse} />
                      <Text style={styles.consentActionBtnText}>
                        Edit Patient Consent Form
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
              );
            })()}
            {/* Dec 2026: consents for implants added mid-treatment. Each
                addition carries its own consent; the original consent above
                stays on file untouched. */}
            {Array.isArray(procedure.additional_consent_forms) &&
              procedure.additional_consent_forms.length > 0 && (
                <View
                  style={[styles.consentActionRow, { flexDirection: "column", alignItems: "stretch", gap: 6 }]}
                  testID="additional-consents-row"
                >
                  <Text style={{ fontSize: 13, fontWeight: "700", color: THEME.colors.textBody }}>
                    Consent for added implant{procedure.additional_consent_forms.length > 1 ? "s" : ""}
                  </Text>
                  {procedure.additional_consent_forms.map((c: any, i: number) => (
                    <TouchableOpacity accessibilityRole="button"
                      key={`${c.filename}-${i}`}
                      style={[styles.consentActionBtn, styles.consentActionBtnSecondary]}
                      onPress={async () => {
                        try {
                          const fileUrl = await mintFileToken(c.filename);
                          await openDocument(fileUrl, c.filename);
                        } catch {
                          notify("Error", "Could not open consent form");
                        }
                      }}
                      testID={`additional-consent-${i}`}
                    >
                      <Ionicons name="document-text-outline" size={16} color={THEME.colors.textInverse} />
                      <Text style={styles.consentActionBtnTextSecondary}>
                        Site {c.tooth_number}
                        {c.esigned ? " · e-signed" : ""} · {String(c.uploaded_at || c.attached_at || "").slice(0, 10)}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
            {(procedure.status === "pending_phase1" ||
              procedure.status === "pending_phase2" ||
              procedure.status === "pending_stage2_surgical" ||
              procedure.status === "pending_stage2_prosthetic") && (
              <View style={styles.approvalSection}>
                <Text style={styles.approvalTitle}>
                  {procedure.status === "pending_phase1"
                    ? "Phase 1 Approval Status"
                    : procedure.status === "pending_phase2"
                      ? "Phase 2 Approval Status"
                      : procedure.status === "pending_stage2_surgical"
                        ? "Phase 3 Approval Status"
                        : "Phase 4 Approval Status"}
                </Text>
                <View style={styles.approvalRow}>
                  <Ionicons
                    name={
                      (
                        procedure.status === "pending_phase1"
                          ? procedure.supervisor_phase1_approved
                          : procedure.status === "pending_phase2"
                            ? procedure.supervisor_phase2_approved
                            : procedure.status === "pending_stage2_surgical"
                              ? procedure.supervisor_stage2_surgical_approved
                              : procedure.supervisor_stage2_prosthetic_approved
                      )
                        ? "checkmark-circle"
                        : "time"
                    }
                    size={24}
                    color={
                      (
                        procedure.status === "pending_phase1"
                          ? procedure.supervisor_phase1_approved
                          : procedure.status === "pending_phase2"
                            ? procedure.supervisor_phase2_approved
                            : procedure.status === "pending_stage2_surgical"
                              ? procedure.supervisor_stage2_surgical_approved
                              : procedure.supervisor_stage2_prosthetic_approved
                      )
                        ? THEME.colors.success
                        : THEME.colors.gold
                    }
                  />
                  <Text style={styles.approvalText}>
                    {term("Supervisor:")}{" "}
                    {(
                      procedure.status === "pending_phase1"
                        ? procedure.supervisor_phase1_approved
                        : procedure.status === "pending_phase2"
                          ? procedure.supervisor_phase2_approved
                          : procedure.status === "pending_stage2_surgical"
                            ? procedure.supervisor_stage2_surgical_approved
                            : procedure.supervisor_stage2_prosthetic_approved
                    )
                      ? "Approved"
                      : "Pending"}
                  </Text>
                </View>
                <View style={styles.approvalRow}>
                  <Ionicons
                    name={
                      (
                        procedure.status === "pending_phase1"
                          ? procedure.implant_incharge_phase1_approved
                          : procedure.status === "pending_phase2"
                            ? procedure.implant_incharge_phase2_approved
                            : procedure.status === "pending_stage2_surgical"
                              ? procedure.implant_incharge_stage2_surgical_approved
                              : procedure.implant_incharge_stage2_prosthetic_approved
                      )
                        ? "checkmark-circle"
                        : "time"
                    }
                    size={24}
                    color={
                      (
                        procedure.status === "pending_phase1"
                          ? procedure.implant_incharge_phase1_approved
                          : procedure.status === "pending_phase2"
                            ? procedure.implant_incharge_phase2_approved
                            : procedure.status === "pending_stage2_surgical"
                              ? procedure.implant_incharge_stage2_surgical_approved
                              : procedure.implant_incharge_stage2_prosthetic_approved
                      )
                        ? THEME.colors.success
                        : THEME.colors.gold
                    }
                  />
                  <Text style={styles.approvalText}>
                    {term("Implant Incharge:")}{" "}
                    {(
                      procedure.status === "pending_phase1"
                        ? procedure.implant_incharge_phase1_approved
                        : procedure.status === "pending_phase2"
                          ? procedure.implant_incharge_phase2_approved
                          : procedure.status === "pending_stage2_surgical"
                            ? procedure.implant_incharge_stage2_surgical_approved
                            : procedure.implant_incharge_stage2_prosthetic_approved
                    )
                      ? "Approved"
                      : "Pending"}
                  </Text>
                </View>
              </View>
            )}
            {procedure.status === "pending_phase1" && (
              <>
                <View ref={anchorRef("anchor-approve")} collapsable={false} testID="anchor-approve" data-testid="anchor-approve" />
                {renderApprovalActions()}
              </>
            )}

            <View ref={anchorRef("anchor-revision")} collapsable={false} testID="anchor-revision" data-testid="anchor-revision" />
            {/* Permanently Rejected Banner */}
            {procedure.status === "permanently_rejected" && (
              <View
                style={{
                  margin: 16,
                  padding: 16,
                  backgroundColor: THEME.colors.dangerLight,
                  borderRadius: 12,
                  borderWidth: 2,
                  borderColor: THEME.colors.danger,
                }}
                data-testid="permanent-rejection-banner"
              >
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 8,
                    marginBottom: 8,
                  }}
                >
                  <Ionicons name="ban" size={22} color={THEME.colors.danger} />
                  <Text
                    style={{
                      fontSize: 16,
                      fontWeight: "700",
                      color: THEME.colors.dangerDark,
                    }}
                  >
                    Permanently Rejected
                  </Text>
                </View>
                <Text
                  style={{ fontSize: 13, color: THEME.colors.danger, marginBottom: 6 }}
                >
                  Phase {procedure.rejected_phase?.replace("phase", "") || "?"}{" "}
                  was permanently rejected by{" "}
                  {procedure.rejected_by ||
                    procedure.phase2_rejected_by ||
                    procedure.stage2_surgical_rejected_by ||
                    procedure.stage2_prosthetic_rejected_by ||
                    "reviewer"}
                  .
                </Text>
                <View
                  style={{
                    backgroundColor: THEME.colors.surface,
                    padding: 10,
                    borderRadius: 8,
                  }}
                >
                  <Text
                    style={{ fontSize: 12, color: THEME.colors.textSecondary, fontWeight: "600" }}
                  >
                    Reason:
                  </Text>
                  <Text style={{ fontSize: 13, color: THEME.colors.text, marginTop: 2 }}>
                    {procedure.rejection_reason ||
                      procedure.phase2_rejection_reason ||
                      procedure.stage2_surgical_rejection_reason ||
                      procedure.stage2_prosthetic_rejection_reason ||
                      "No reason provided"}
                  </Text>
                </View>
                <Text
                  style={{
                    fontSize: 12,
                    color: THEME.colors.textMuted,
                    marginTop: 8,
                    fontStyle: "italic",
                  }}
                >
                  This case cannot proceed further.
                </Text>
              </View>
            )}

            {/* Rejected with Consideration Banner */}
            {procedure.rejected_phase &&
              procedure.status !== "permanently_rejected" &&
              (() => {
                const phase = procedure.rejected_phase;
                const isReconsider =
                  (phase === "phase1" &&
                    procedure.rejection_type === "reconsider") ||
                  (phase === "phase2" &&
                    procedure.phase2_rejection_type === "reconsider") ||
                  (phase === "phase3" &&
                    procedure.stage2_surgical_rejection_type ===
                      "reconsider") ||
                  (phase === "phase4" &&
                    procedure.stage2_prosthetic_rejection_type ===
                      "reconsider");
                const reason =
                  phase === "phase1"
                    ? procedure.rejection_reason
                    : phase === "phase2"
                      ? procedure.phase2_rejection_reason
                      : phase === "phase3"
                        ? procedure.stage2_surgical_rejection_reason
                        : procedure.stage2_prosthetic_rejection_reason;
                const rejBy =
                  phase === "phase1"
                    ? procedure.rejected_by
                    : phase === "phase2"
                      ? procedure.phase2_rejected_by
                      : phase === "phase3"
                        ? procedure.stage2_surgical_rejected_by
                        : procedure.stage2_prosthetic_rejected_by;

                if (!isReconsider) return null;
                return (
                  <View
                    style={{
                      margin: 16,
                      padding: 16,
                      backgroundColor: THEME.colors.warningLight,
                      borderRadius: 12,
                      borderWidth: 2,
                      borderColor: THEME.colors.warningBorder,
                    }}
                    data-testid="reconsider-rejection-banner"
                  >
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 8,
                        marginBottom: 8,
                      }}
                    >
                      <Ionicons name="refresh" size={22} color={THEME.colors.warning} />
                      <Text
                        style={{
                          fontSize: 16,
                          fontWeight: "700",
                          color: THEME.colors.warning,
                        }}
                      >
                        Revision Requested
                      </Text>
                    </View>
                    <Text
                      style={{
                        fontSize: 13,
                        color: THEME.colors.warning,
                        marginBottom: 6,
                      }}
                    >
                      Phase {phase.replace("phase", "")} was sent back for
                      revision by {rejBy || "reviewer"}.
                    </Text>
                    <View
                      style={{
                        backgroundColor: THEME.colors.surface,
                        padding: 10,
                        borderRadius: 8,
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 12,
                          color: THEME.colors.textSecondary,
                          fontWeight: "600",
                        }}
                      >
                        Feedback:
                      </Text>
                      <Text
                        style={{ fontSize: 13, color: THEME.colors.text, marginTop: 2 }}
                      >
                        {reason || "No reason provided"}
                      </Text>
                    </View>
                    <Text style={{ fontSize: 12, color: THEME.colors.textMuted, marginTop: 8 }}>
                      Please make the required changes and resubmit this phase
                      for approval.
                    </Text>
                  </View>
                );
              })()}

            <View ref={anchorRef("anchor-cta")} collapsable={false} testID="anchor-cta" data-testid="anchor-cta" />
            {/* Submit Phase 2 Button — gated by Patient Consent Form.
                iter-393 Fix #3: when an approved Pre-Implant Augmentation
                round exists (hasApprovedAugmentationGate), this standalone
                entry point is suppressed — the ONLY way into Phase 2 is the
                equivalent CTA rendered attached to <AugmentationPhase2Review>
                further down, so the review card is an enforced gate rather
                than a passive summary the user can scroll past. */}
            {canSubmitPhase2() && !hasApprovedAugmentationGate() && (
              <View style={styles.phase2ButtonContainer}>
                {procedure.patient_consent_form ? (
                  <>
                    <TouchableOpacity accessibilityRole="button"
                      style={styles.phase2Button}
                      onPress={() =>
                        router.push(`/procedures/submit-phase2/${id}`)
                      }
                      data-testid="phase2-submit-btn"
                    >
                      <Ionicons
                        name="checkmark-circle"
                        size={24}
                        color={THEME.colors.textInverse}
                      />
                      <View style={styles.phase2ButtonTextContainer}>
                        <Text style={styles.phase2ButtonTitle}>
                          PHASE 1 APPROVED
                        </Text>
                        <Text style={styles.phase2ButtonSubtitle}>
                          Tap to complete Phase 2 - Implant Surgery
                        </Text>
                      </View>
                      <Ionicons name="chevron-forward" size={24} color={THEME.colors.textInverse} />
                    </TouchableOpacity>
                    {user?.role !== "nurse" &&
                      procedure.instruments_autoclaved?.marked && (
                        <View
                          style={styles.autoclaveBadge}
                          testID="instruments-autoclaved-badge"
                        >
                          <View style={styles.autoclaveBadgeIcon}>
                            <Ionicons
                              name="shield-checkmark"
                              size={16}
                              color={THEME.colors.textInverse}
                            />
                          </View>
                          <View style={styles.autoclaveBadgeTextWrap}>
                            <Text style={styles.autoclaveBadgeTitle}>
                              {term("Nurse has prepped instruments")}
                            </Text>
                            <Text
                              style={styles.autoclaveBadgeSub}
                              numberOfLines={1}
                            >
                              Autoclaved
                              {procedure.instruments_autoclaved?.marked_by_name
                                ? ` by ${procedure.instruments_autoclaved.marked_by_name}`
                                : ""}
                              {procedure.instruments_autoclaved?.marked_at
                                ? ` · ${format(new Date(procedure.instruments_autoclaved.marked_at), "MMM dd · hh:mm a")}`
                                : ""}
                            </Text>
                          </View>
                        </View>
                      )}
                  </>
                ) : (
                  <TouchableOpacity accessibilityRole="button"
                    style={[
                      styles.phase2Button,
                      {
                        backgroundColor: uploadingConsent
                          ? THEME.colors.primaryMuted
                          : THEME.colors.primary,
                      },
                    ]}
                    onPress={uploadConsentForProcedure}
                    disabled={uploadingConsent}
                    data-testid="upload-consent-phase2-btn"
                  >
                    {uploadingConsent ? (
                      <ActivityIndicator size="small" color={THEME.colors.textInverse} />
                    ) : (
                      <Ionicons name="cloud-upload" size={22} color={THEME.colors.textInverse} />
                    )}
                    <View style={styles.phase2ButtonTextContainer}>
                      <Text
                        style={[styles.phase2ButtonTitle, { fontSize: 15 }]}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                      >
                        UPLOAD CONSENT FORM
                      </Text>
                      <Text
                        style={styles.phase2ButtonSubtitle}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                      >
                        Phase 2 unlocks once the signed consent is uploaded
                      </Text>
                    </View>
                    {!uploadingConsent && (
                      <Ionicons name="chevron-forward" size={22} color={THEME.colors.textInverse} />
                    )}
                  </TouchableOpacity>
                )}
              </View>
            )}

            {/* Start Stage 2 Surgical Button — gated behind Implant Survival
                Review. When Phase 2 is approved and implants exist but the
                survival review hasn't been submitted, this button routes to
                the survival review screen instead of Phase 3 directly. Once
                submitted (or if there are no implants), it behaves like the
                original Phase 3 CTA. */}
            {canSubmitStage2Surgical() &&
              (() => {
                const hasImplants = !!(
                  procedure.implants?.length ||
                  procedure.existing_implants?.length ||
                  procedure.implant_plans?.length
                );
                return (
                  <View style={styles.phase2ButtonContainer}>
                    <TouchableOpacity accessibilityRole="button"
                      style={[
                        styles.phase2Button,
                        { backgroundColor: THEME.colors.primary },
                      ]}
                      onPress={() =>
                        router.push(
                          `/procedures/survival-review/${procedure.id || procedure._id}` as any,
                        )
                      }
                      data-testid="survival-review-cta"
                      testID="survival-review-cta"
                    >
                      <Ionicons name="pulse" size={24} color={THEME.colors.textInverse} />
                      <View style={styles.phase2ButtonTextContainer}>
                        <Text style={styles.phase2ButtonTitle}>
                          IMPLANT SURVIVAL REVIEW
                        </Text>
                        <Text style={styles.phase2ButtonSubtitle}>
                          {hasImplants
                            ? "Tap to record a new failure or continue to Phase 3"
                            : "Continue to Phase 3"}
                        </Text>
                      </View>
                      <Ionicons name="chevron-forward" size={24} color={THEME.colors.textInverse} />
                    </TouchableOpacity>
                    {!hasImplants && (
                      <TouchableOpacity accessibilityRole="button"
                        style={[
                          styles.phase2Button,
                          { backgroundColor: THEME.colors.primary, marginTop: 8 },
                        ]}
                        onPress={() =>
                          router.push(
                            `/procedures/submit-stage2-surgical/${id}`,
                          )
                        }
                        data-testid="stage2-surgical-btn"
                        testID="stage2-surgical-btn"
                      >
                        <Ionicons name="medkit" size={24} color={THEME.colors.textInverse} />
                        <View style={styles.phase2ButtonTextContainer}>
                          <Text style={styles.phase2ButtonTitle}>
                            {procedure.case_origin === "existing_implants"
                              ? "PHASE 1 APPROVED"
                              : "PHASE 2 APPROVED"}
                          </Text>
                          <Text style={styles.phase2ButtonSubtitle}>
                            Tap to start Phase 3
                          </Text>
                        </View>
                        <Ionicons
                          name="chevron-forward"
                          size={24}
                          color={THEME.colors.textInverse}
                        />
                      </TouchableOpacity>
                    )}
                  </View>
                );
              })()}

            {/* Start Stage 2 Prosthetic Button */}
            {canSubmitStage2Prosthetic() && (
              <View style={styles.phase2ButtonContainer}>
                <TouchableOpacity accessibilityRole="button"
                  style={[styles.phase2Button, { backgroundColor: THEME.colors.purple }]}
                  onPress={() =>
                    router.push(`/procedures/submit-stage2-prosthetic/${id}`)
                  }
                  data-testid="stage2-prosthetic-btn"
                >
                  <Ionicons name="construct" size={24} color={THEME.colors.textInverse} />
                  <View style={styles.phase2ButtonTextContainer}>
                    {/* iter-229: an existing-implant case can reach this card
                    two ways:
                    (a) Phase 1 routed directly to Phase 4 Step 1 — `phase3_skipped`
                        is true. CTA must say "PHASE 1 APPROVED".
                    (b) Phase 1 → Phase 3 (approved) → Phase 4 Step 1 — `phase3_skipped`
                        is false. CTA reverts to the routine "PHASE 3 APPROVED" copy
                        so the user sees the same affordance as a regular workflow. */}
                    {procedure.case_origin === "existing_implants" &&
                    procedure.phase3_skipped ? (
                      <>
                        <Text style={styles.phase2ButtonTitle}>
                          PHASE 1 APPROVED
                        </Text>
                        <Text style={styles.phase2ButtonSubtitle}>
                          Tap to start Phase 4 Step 1 Prosthetic Planning
                        </Text>
                      </>
                    ) : (
                      <>
                        <Text style={styles.phase2ButtonTitle}>
                          PHASE 3 APPROVED
                        </Text>
                        <Text style={styles.phase2ButtonSubtitle}>
                          Tap to start Phase 4 Step 1 - Final Prosthesis &
                          Impressions
                        </Text>
                      </>
                    )}
                  </View>
                  <Ionicons name="chevron-forward" size={24} color={THEME.colors.textInverse} />
                </TouchableOpacity>
              </View>
            )}

            {/* Phase 4 Step 2 Button */}
            {canSubmitPhase4Step2() && (
              <View style={styles.phase2ButtonContainer}>
                <TouchableOpacity accessibilityRole="button"
                  style={[styles.phase2Button, { backgroundColor: THEME.colors.successDark }]}
                  onPress={() =>
                    router.push(`/procedures/submit-phase4-step2/${id}`)
                  }
                  data-testid="phase4-step2-btn"
                >
                  <Ionicons name="trophy" size={24} color={THEME.colors.textInverse} />
                  <View style={styles.phase2ButtonTextContainer}>
                    <Text style={styles.phase2ButtonTitle}>
                      PHASE 4 STEP 1 APPROVED
                    </Text>
                    <Text style={styles.phase2ButtonSubtitle}>
                      Tap to complete Step 2 - Trial & Prosthesis Delivery
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={24} color={THEME.colors.textInverse} />
                </TouchableOpacity>
              </View>
            )}

            {/* iter-271: Removed the redundant 4-cell `CaseSubmissionStatus`
            widget that used to sit here. The vertical Treatment Progress
            timeline near the top of the page already conveys the same
            phase-by-phase completion state. */}

            {/* Instruments Autoclaved Badge moved inline under PHASE 1 APPROVED button (canSubmitPhase2). */}

            {/* ── Phase Accordion Toolbar (Expand All / Collapse All) ──────── */}
            {(() => {
              const anyExpanded =
                !collapsedPhases.p1 ||
                !collapsedPhases.p2 ||
                !collapsedPhases.p3 ||
                !collapsedPhases.p4;
              const openCount =
                (!collapsedPhases.p1 ? 1 : 0) +
                (!collapsedPhases.p2 ? 1 : 0) +
                (!collapsedPhases.p3 ? 1 : 0) +
                (!collapsedPhases.p4 ? 1 : 0);
              return (
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    paddingHorizontal: 16,
                    paddingVertical: 8,
                    marginTop: 6,
                    marginBottom: 2,
                  }}
                >
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 8,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: "700",
                        color: THEME.colors.textMuted,
                        letterSpacing: 0.6,
                        textTransform: "uppercase",
                      }}
                    >
                      Procedure Phases
                    </Text>
                    <View
                      style={{
                        backgroundColor: THEME.colors.background,
                        paddingHorizontal: 7,
                        paddingVertical: 2,
                        borderRadius: 6,
                        borderWidth: 1,
                        borderColor: THEME.colors.border,
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 12,
                          fontWeight: "600",
                          color: THEME.colors.textBody,
                        }}
                      >
                        {openCount}/4 Open
                      </Text>
                    </View>
                  </View>
                  <TouchableOpacity accessibilityRole="button"
                    onPress={anyExpanded ? collapseAllPhases : expandAllPhases}
                    activeOpacity={0.7}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 5,
                      paddingHorizontal: 10,
                      paddingVertical: 5,
                      borderRadius: 8,
                      backgroundColor: THEME.colors.surface,
                      borderWidth: 1,
                      borderColor: THEME.colors.border,
                    }}
                    accessibilityLabel={
                      anyExpanded ? "Collapse all phases" : "Expand all phases"
                    }
                  >
                    <Ionicons
                      name={anyExpanded ? "contract-outline" : "expand-outline"}
                      size={13}
                      color={THEME.colors.textMuted}
                    />
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: "600",
                        color: THEME.colors.textBody,
                      }}
                    >
                      {anyExpanded ? "Collapse All" : "Expand All"}
                    </Text>
                  </TouchableOpacity>
                </View>
              );
            })()}

            {/* ═══════════ PHASE 1 ACCORDION ═══════════ */}
            {(() => {
              const badge = getPhaseBadge("p1", procedure.status);
              const isOpen = !collapsedPhases.p1;
              return (
                <>
                  {/* Phase 1 Accordion Header */}
                  <TouchableOpacity accessibilityRole="button"
                    onPress={() => togglePhase("p1")}
                    activeOpacity={0.7}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      backgroundColor: THEME.colors.surface,
                      paddingVertical: 12,
                      paddingHorizontal: 16,
                      marginHorizontal: 12,
                      marginTop: 4,
                      marginBottom: isOpen ? 8 : 10,
                      borderRadius: 14,
                      borderWidth: 1,
                      borderColor: THEME.colors.border,
                      borderLeftWidth: 4,
                      borderLeftColor: THEME.colors.primary,
                      shadowColor: THEME.colors.black,
                      shadowOffset: { width: 0, height: 1 },
                      shadowOpacity: 0.04,
                      shadowRadius: 3,
                      elevation: 1,
                    }}
                    testID="phase1-accordion-header"
                    data-testid="phase1-accordion-header"
                  >
                    <View
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: 8,
                        backgroundColor: THEME.colors.primarySubtle,
                        alignItems: "center",
                        justifyContent: "center",
                        marginRight: 12,
                      }}
                    >
                      <Ionicons
                        name="document-text-outline"
                        size={18}
                        color={THEME.colors.primary}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text
                        style={{
                          fontSize: 14.5,
                          fontWeight: "700",
                          color: THEME.colors.text,
                          letterSpacing: 0.2,
                        }}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.8}
                      >
                        Phase 1 — Diagnosis & Planning
                      </Text>
                      <Text
                        style={{ fontSize: 12, color: THEME.colors.textMuted, marginTop: 2 }}
                        numberOfLines={1}
                      >
                        {procedure.patient_name || "Patient Plan"}
                        {procedure.implant_site
                          ? ` · Site ${procedure.implant_site}`
                          : ""}
                      </Text>
                    </View>
                    <View
                      style={{
                        backgroundColor: badge.bg,
                        paddingHorizontal: 8,
                        paddingVertical: 3,
                        borderRadius: 6,
                        marginRight: 8,
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 12,
                          fontWeight: "700",
                          color: badge.color,
                        }}
                      >
                        {badge.label}
                      </Text>
                    </View>
                    <Ionicons
                      name={isOpen ? "chevron-up" : "chevron-down"}
                      size={18}
                      color={THEME.colors.textMuted}
                    />
                  </TouchableOpacity>

                  {/* Phase 1 Content */}
                  {isOpen && (
                    <>
                      <View
                        style={styles.section}
                        testID="phase1-full-data-section"
                        data-testid="phase1-full-data-section"
                        onLayout={(e) => {
                          phaseAnchors.current["p1"] = e.nativeEvent.layout.y;
                        }}
                      >
                        <Text accessibilityRole="header" style={styles.sectionTitle}>
                          Patient Information
                        </Text>
                        <InfoRow
                          icon="person"
                          label="Patient Name"
                          value={procedure.patient_name}
                        />
                        <InfoRow
                          icon="card"
                          label="Registration Number"
                          value={procedure.registration_number}
                        />
                        {!!procedure.case_number && (
                          <InfoRow
                            icon="pricetag-outline"
                            label="Case ID"
                            value={procedure.case_number}
                            readOnly
                          />
                        )}
                        {!!(procedure.age || procedure.sex) && (
                          <InfoRow
                            icon="person-outline"
                            label="Age / Sex"
                            value={[procedure.age, procedure.sex].filter(Boolean).join(" / ")}
                            readOnly
                          />
                        )}
                        {!!procedure.profession && (
                          <InfoRow
                            icon="briefcase-outline"
                            label="Profession"
                            value={procedure.profession}
                            readOnly
                          />
                        )}
                        {!!procedure.mobile_number && (
                          <InfoRow
                            icon="call-outline"
                            label="Mobile Number"
                            value={procedure.mobile_number}
                            readOnly
                          />
                        )}
                        {!!procedure.patient_email && (
                          <InfoRow
                            icon="mail-outline"
                            label="Email"
                            value={procedure.patient_email}
                            readOnly
                          />
                        )}
                        {!!procedure.chief_complaint && (
                          <InfoRow
                            icon="chatbox-ellipses-outline"
                            label="Chief Complaint"
                            value={procedure.chief_complaint}
                            readOnly
                          />
                        )}
                        <InfoRow
                          icon="medical"
                          label="Implant Site"
                          value={procedure.implant_site}
                        />
                      </View>
                      <PatientHistoryStrip procedure={procedure} />

                      {/* iter-Jun-2026 (v9, Chunk 2): Zygoma / Pterygoid Phase 1 read-only
            review — visible to all roles (student / supervisor / in-charge /
            admin) so everyone reviews the same clinical data. Renders nothing
            when procedure_type is not a Zygoma/Pterygoid variant. */}
                      <ZygomaPterygoidPhase1Review procedure={procedure} />

                      {/* iter-Jun-2026 (v13, Chunk B, Ask 3): Advanced Clinical (Zygoma) is
            now a standalone card on the Case Details page. It is NOT gated by
            Phase 2 submission — students can fill it independently, and it
            carries its own "Send for Approval" workflow (30-day follow-up). */}
                      <AdvancedClinicalCard
                        procedure={procedure}
                        onChanged={loadProcedure}
                        currentUserRole={user?.role}
                      />

                      <AddImplantSection
                        procedure={procedure}
                        onChanged={loadProcedure}
                      />

                      <ClinicalEvaluationBanner procedureId={String(id)} />

                      <View style={styles.section}>
                        <Text accessibilityRole="header" style={styles.sectionTitle}>Staff</Text>
                        {/* Once a referral-assign has happened (original_student_id
                  backed up), show the originating and receiving department's
                  teams as two separate cards instead of one merged list —
                  a referred case has two distinct staff teams, not one. */}
                        {procedure.original_student_id ? (
                          <>
                            <View
                              style={{
                                backgroundColor: THEME.colors.surfaceSubtle,
                                borderRadius: 12,
                                borderWidth: 1,
                                borderColor: THEME.colors.border,
                                padding: 12,
                                marginBottom: 10,
                              }}
                            >
                              <Text
                                style={{
                                  fontSize: 12,
                                  fontWeight: "700",
                                  color: THEME.colors.textBody,
                                  marginBottom: 6,
                                }}
                              >
                                {(activeReferral || procedure?.active_referral)
                                  ?.from_department_name ||
                                  term("Originating Department")}
                              </Text>
                              {!!procedure.original_student_name && (
                                <InfoRow
                                  icon="school"
                                  label={term("Student")}
                                  value={procedure.original_student_name}
                                />
                              )}
                              {!!procedure.original_supervisor_name && (
                                <InfoRow
                                  icon="school"
                                  label={term("Supervisor")}
                                  value={procedure.original_supervisor_name}
                                />
                              )}
                              {!!procedure.implant_incharge_name && (
                                <InfoRow
                                  icon="medkit"
                                  label={term("Implant Incharge")}
                                  value={procedure.implant_incharge_name}
                                />
                              )}
                            </View>
                            <View
                              style={{
                                backgroundColor: THEME.colors.primarySubtle,
                                borderRadius: 12,
                                borderWidth: 1,
                                borderColor: THEME.colors.primaryBorder,
                                padding: 12,
                              }}
                            >
                              <Text
                                style={{
                                  fontSize: 12,
                                  fontWeight: "700",
                                  color: THEME.colors.primary,
                                  marginBottom: 6,
                                }}
                              >
                                {(activeReferral || procedure?.active_referral)
                                  ?.to_department_name || term("Referred Department")}
                              </Text>
                              {!!procedure.student_name && (
                                <InfoRow
                                  icon="school"
                                  label={term("Student")}
                                  value={procedure.student_name}
                                />
                              )}
                              {!!procedure.supervisor_name && (
                                <InfoRow
                                  icon="school"
                                  label={term("Supervisor")}
                                  value={procedure.supervisor_name}
                                />
                              )}
                              {!!procedure.assigned_incharge_name && (
                                <InfoRow
                                  icon="medkit"
                                  label={term("Implant Incharge")}
                                  value={procedure.assigned_incharge_name}
                                />
                              )}
                            </View>
                          </>
                        ) : user?.role === "nurse" ? (
                          // Nurse view — keep existing full-staff render, unchanged.
                          <>
                            {procedure.original_student_name ||
                            procedure.student_name ? (
                              <InfoRow
                                icon="school"
                                label={term("Student")}
                                value={
                                  procedure.original_student_name ||
                                  procedure.student_name
                                }
                              />
                            ) : procedure.created_by_name &&
                              appRole(procedure.created_by_role) !== "student" ? (
                              <InfoRow
                                icon="person"
                                label={
                                  appRole(procedure.created_by_role) === "supervisor"
                                    ? term("Operator (Supervisor)")
                                    : appRole(procedure.created_by_role) ===
                                        "implant_incharge"
                                      ? term("Operator (Implant Incharge)")
                                      : "Operator"
                                }
                                value={procedure.created_by_name}
                              />
                            ) : null}
                            <InfoRow
                              icon="school"
                              label={term("Supervisor")}
                              value={
                                procedure.original_supervisor_name ||
                                procedure.supervisor_name
                              }
                            />
                            <InfoRow
                              icon="medkit"
                              label={term("Implant Incharge")}
                              value={procedure.implant_incharge_name}
                            />
                          </>
                        ) : appRole(procedure.created_by_role) === "implant_incharge" ? (
                          // In-Charge scheduled the case — show only Implant In-Charge.
                          <StaffPickerRow
                            procedureId={String(id)}
                            slot="implant_incharge_id"
                            label={term("Implant Incharge")}
                            icon="medkit"
                            name={procedure.implant_incharge_name || procedure.created_by_name}
                            currentId={procedure.implant_incharge_id}
                            canChange={canChangeStaff}
                            onChanged={loadProcedure}
                          />
                        ) : appRole(procedure.created_by_role) === "supervisor" ? (
                          // Supervisor scheduled the case — show Supervisor + Implant In-Charge only.
                          <>
                            <StaffPickerRow
                              procedureId={String(id)}
                              slot="supervisor_id"
                              label={term("Supervisor")}
                              icon="school"
                              name={procedure.supervisor_name || procedure.original_supervisor_name || procedure.created_by_name}
                              currentId={procedure.supervisor_id}
                              canChange={canChangeStaff}
                              onChanged={loadProcedure}
                            />
                            <StaffPickerRow
                              procedureId={String(id)}
                              slot="implant_incharge_id"
                              label={term("Implant Incharge")}
                              icon="medkit"
                              name={procedure.implant_incharge_name}
                              currentId={procedure.implant_incharge_id}
                              canChange={canChangeStaff}
                              onChanged={loadProcedure}
                            />
                          </>
                        ) : (
                          // Student-scheduled (default) — show Student + Supervisor + Implant In-Charge.
                          <>
                            {procedure.original_student_name ||
                            procedure.student_name ? (
                              <InfoRow
                                icon="school"
                                label={term("Student")}
                                value={
                                  procedure.original_student_name ||
                                  procedure.student_name
                                }
                              />
                            ) : null}
                            <StaffPickerRow
                              procedureId={String(id)}
                              slot="supervisor_id"
                              label={term("Supervisor")}
                              icon="school"
                              name={procedure.supervisor_name || procedure.original_supervisor_name}
                              currentId={procedure.supervisor_id}
                              canChange={canChangeStaff}
                              onChanged={loadProcedure}
                            />
                            <StaffPickerRow
                              procedureId={String(id)}
                              slot="implant_incharge_id"
                              label={term("Implant Incharge")}
                              icon="medkit"
                              name={procedure.implant_incharge_name}
                              currentId={procedure.implant_incharge_id}
                              canChange={canChangeStaff}
                              onChanged={loadProcedure}
                            />
                          </>
                        )}
                      </View>

                      <AssistantCard
                        procedure={procedure}
                        onChanged={loadProcedure}
                      />

                      <View style={styles.section}>
                        <Text accessibilityRole="header" style={styles.sectionTitle}>Payment</Text>
                        <InfoRow
                          icon="receipt"
                          label="Receipt Number"
                          value={procedure.receipt_number}
                        />
                        <InfoRow
                          icon="cash"
                          label="Amount Paid"
                          value={`₹${procedure.amount_paid}`}
                        />
                      </View>

                      <View style={styles.section}>
                        <View style={resStyles.sectionHeaderRow}>
                          <Text accessibilityRole="header" style={styles.sectionTitle}>Schedule</Text>
                          {(() => {
                            // iter-269: surface a Reschedule pill in the Schedule
                            // section header when the case is still pre-Phase-2 AND
                            // the current user is either the creator or faculty.
                            const eligibleStatuses = new Set([
                              "draft",
                              "pending_phase1",
                              "rejected_phase1",
                              "phase1_approved",
                            ]);
                            const isCreator =
                              procedure.created_by_id === user?.id ||
                              procedure.student_id === user?.id;
                            const isFaculty =
                              user?.role === "supervisor" ||
                              user?.role === "implant_incharge" ||
                              user?.role === "administrator" ||
                              user?.role === "super_admin";
                            if (!eligibleStatuses.has(procedure.status))
                              return null;
                            if (!(isCreator || isFaculty)) return null;
                            return (
                              <TouchableOpacity accessibilityRole="button"
                                style={resStyles.rescheduleBtn}
                                onPress={() => setShowReschedule(true)}
                                testID="open-reschedule-btn"
                                data-testid="open-reschedule-btn"
                              >
                                <Ionicons
                                  name="calendar-outline"
                                  size={14}
                                  color={THEME.colors.primary}
                                />
                                <Text style={resStyles.rescheduleTxt}>
                                  Reschedule
                                </Text>
                              </TouchableOpacity>
                            );
                          })()}
                        </View>
                        <InfoRow
                          icon="calendar"
                          label="Date"
                          value={
                            procedure.procedure_date
                              ? format(
                                  new Date(procedure.procedure_date),
                                  "MMM dd, yyyy",
                                )
                              : "N/A"
                          }
                        />
                        <InfoRow
                          icon="time"
                          label="Time"
                          value={procedure.procedure_time}
                        />

                        {/* iter-269: reschedule audit trail */}
                        {Array.isArray(procedure.reschedule_history) &&
                        procedure.reschedule_history.length > 0 ? (
                          <View
                            style={resStyles.historyWrap}
                            data-testid="reschedule-history"
                          >
                            <Text style={resStyles.historyTitle}>
                              Reschedule history
                            </Text>
                            {procedure.reschedule_history.map(
                              (h: any, idx: number) => (
                                <View
                                  key={h.id || idx}
                                  style={resStyles.historyItem}
                                >
                                  <Ionicons
                                    name="swap-horizontal"
                                    size={14}
                                    color={THEME.colors.textSecondary}
                                  />
                                  <View style={{ flex: 1 }}>
                                    <Text style={resStyles.historyLine}>
                                      <Text style={{ fontWeight: "700" }}>
                                        {h.from_date || "—"} {h.from_time || ""}
                                      </Text>
                                      <Text> → </Text>
                                      <Text style={{ fontWeight: "700" }}>
                                        {h.to_date} {h.to_time}
                                      </Text>
                                    </Text>
                                    <Text
                                      style={resStyles.historyMeta}
                                      numberOfLines={2}
                                    >
                                      by {h.by_user_name || "Unknown"}
                                      {h.by_user_role
                                        ? ` · ${String(h.by_user_role).replace(/_/g, " ")}`
                                        : ""}
                                      {h.at
                                        ? ` · ${new Date(h.at).toLocaleString()}`
                                        : ""}
                                    </Text>
                                    {h.reason ? (
                                      <Text style={resStyles.historyReason}>
                                        “{h.reason}”
                                      </Text>
                                    ) : null}
                                  </View>
                                </View>
                              ),
                            )}
                          </View>
                        ) : null}
                      </View>

                      {/* iter-Jun-2026 (v10, Chunk 3): Zygoma/Pterygoid Extended Workflow
                CTA has been retired. All cases (including advanced) now use the
                standard Phase 2-5 screens with the new tabbed per-implant UI
                (PhaseStep2TabbedView) — see /procedures/submit-phase2/[id]. */}

                      {/* Procedure Type & Plan */}
                      {procedure.implant_procedure_type && (
                        <View
                          style={styles.section}
                          data-testid="procedure-type-section"
                        >
                          {/* iter-331: Procedure Details title row with optional inline
                PRE-OP BRIEFING button (Sinus Lift only). Moved here from
                the bottom action bar so the EXPORT/PRINT pill is no
                longer cramped, and so the briefing — which is generated
                exclusively for sinus cases — lives next to the Sinus
                Lift fields it documents. */}
                          <View
                            style={{
                              flexDirection: "row",
                              alignItems: "center",
                              justifyContent: "space-between",
                              flexWrap: "wrap",
                              gap: 8,
                            }}
                          >
                            <Text accessibilityRole="header" style={styles.sectionTitle}>
                              Procedure Details
                            </Text>
                            {procedure.implant_procedure_type ===
                              "Sinus Lift" &&
                              user?.role !== "nurse" && (
                                <TouchableOpacity accessibilityRole="button"
                                  style={{
                                    flexDirection: "row",
                                    alignItems: "center",
                                    gap: 6,
                                    backgroundColor: THEME.colors.success,
                                    paddingHorizontal: 12,
                                    paddingVertical: 7,
                                    borderRadius: 18,
                                    opacity: preopLoading ? 0.6 : 1,
                                  }}
                                  disabled={preopLoading}
                                  onPress={async () => {
                                    setPreopLoading(true);
                                    try {
                                      await downloadPreopBriefing(
                                        procedure.id || procedure._id,
                                      );
                                    } finally {
                                      setPreopLoading(false);
                                    }
                                  }}
                                  data-testid="preop-briefing-btn"
                                  testID="preop-briefing-btn"
                                >
                                  {preopLoading ? (
                                    <ActivityIndicator
                                      color={THEME.colors.textInverse}
                                      size="small"
                                    />
                                  ) : (
                                    <>
                                      <Ionicons
                                        name="document-text"
                                        size={14}
                                        color={THEME.colors.textInverse}
                                      />
                                      <Text
                                        style={{
                                          color: THEME.colors.textInverse,
                                          fontSize: 12,
                                          fontWeight: "800",
                                          letterSpacing: 0.3,
                                        }}
                                      >
                                        PRE-OP BRIEFING
                                      </Text>
                                    </>
                                  )}
                                </TouchableOpacity>
                              )}
                          </View>
                          <InfoRow
                            icon="construct"
                            label="Type of Implant Procedure"
                            value={procedure.implant_procedure_type}
                            fieldKey="implant_procedure_type"
                          />
                          {procedure.overdenture_type && (
                            <InfoRow
                              icon="layers"
                              label="Type of Overdenture"
                              value={procedure.overdenture_type}
                              fieldKey="overdenture_type"
                            />
                          )}
                          {/* iter-387: surgical-approach cascade echoed on the case detail */}
                          {procedure.procedure_surgery_type && (
                            <InfoRow
                              icon="hand-left"
                              label="Procedure Type"
                              value={procedure.procedure_surgery_type}
                              fieldKey="procedure_surgery_type"
                            />
                          )}
                          {procedure.guided_surgery_type && (
                            <InfoRow
                              icon="navigate"
                              label="Type of Guided Surgery"
                              value={procedure.guided_surgery_type}
                              fieldKey="guided_surgery_type"
                            />
                          )}
                          {procedure.static_guide_type && (
                            <InfoRow
                              icon="grid"
                              label="Type of Static Guide"
                              value={procedure.static_guide_type}
                              fieldKey="static_guide_type"
                            />
                          )}
                          {procedure.sleeve_type && (
                            <InfoRow
                              icon="ellipse"
                              label="Type of Sleeve"
                              value={procedure.sleeve_type}
                              fieldKey="sleeve_type"
                            />
                          )}
                          {procedure.dynamic_nav_system && (
                            <InfoRow
                              icon="compass"
                              label="Dynamic Navigation System"
                              value={procedure.dynamic_nav_system}
                              fieldKey="dynamic_nav_system"
                            />
                          )}
                          {/* iter-307: Echo the Number-of-Implants sub-choice (only set
                for Immediate / PET / GBR / Guided Surgery) so faculty
                can scan it from the case detail without opening Phase 1. */}
                          {procedure.num_implants && (
                            <InfoRow
                              icon="layers"
                              label="Number of Implants"
                              value={procedure.num_implants}
                              fieldKey="num_implants"
                            />
                          )}
                          {/* Dec 2026: per-site plan + In-Charge correction */}
                          <SiteDetailsCard
                            procedure={procedure}
                            canCorrect={user?.role === "implant_incharge"}
                            onUpdated={(p) => setProcedure(p)}
                          />
                          {procedure.arch && (
                            <InfoRow
                              icon="tablet-landscape"
                              label="Arch"
                              value={procedure.arch}
                              fieldKey="arch"
                            />
                          )}
                          {procedure.loading_type?.length > 0 && (
                            <InfoRow
                              icon="flash"
                              label="Loading Type"
                              value={procedure.loading_type.join(", ")}
                              fieldKey="loading_type"
                            />
                          )}
                          {procedure.prosthetic_plan && (
                            <InfoRow
                              icon="build"
                              label="Prosthetic Plan"
                              value={procedure.prosthetic_plan}
                              fieldKey="prosthetic_plan"
                            />
                          )}
                          {procedure.prosthetic_plan_other && (
                            <InfoRow
                              icon="create"
                              label="Prosthetic Plan (Other)"
                              value={procedure.prosthetic_plan_other}
                              fieldKey="prosthetic_plan_other"
                            />
                          )}
                          {/* iter-Feb-2026 / -C — SC (pure or overlap-Single) plan fields. */}
                          {(() => {
                            const _num = procedure?.num_implants || "";
                            const _overlap = [
                              "Immediate Implant",
                              "Partial Extraction Therapy",
                              "Implant Placement with Guided Bone Regeneration",
                              "Guided Surgery",
                              "Sinus Lift",
                            ].includes(procedure?.implant_procedure_type);
                            const isSCEff =
                              procedure?.implant_procedure_type ===
                                "Single Conventional Implant" ||
                              (_overlap && _num === "Single Implant");
                            if (!isSCEff) return null;
                            const rowVal = (val: string, other: string) =>
                              val === "Other" && other
                                ? `Other — ${other}`
                                : val;
                            return (
                              <>
                                {procedure.type_of_provisional && (
                                  <InfoRow
                                    icon="medkit"
                                    label="Type of Provisional"
                                    value={rowVal(
                                      procedure.type_of_provisional,
                                      procedure.type_of_provisional_other,
                                    )}
                                    fieldKey="type_of_provisional"
                                  />
                                )}
                                {procedure.sc_abutment_type && (
                                  <InfoRow
                                    icon="cube"
                                    label="Abutment Type"
                                    value={rowVal(
                                      procedure.sc_abutment_type,
                                      procedure.sc_abutment_type_other,
                                    )}
                                    fieldKey="sc_abutment_type"
                                  />
                                )}
                                {procedure.sc_retention_type && (
                                  <InfoRow
                                    icon="link"
                                    label="Type of Retention"
                                    value={rowVal(
                                      procedure.sc_retention_type,
                                      procedure.sc_retention_type_other,
                                    )}
                                    fieldKey="sc_retention_type"
                                  />
                                )}
                                {procedure.sc_crown_material && (
                                  <InfoRow
                                    icon="diamond"
                                    label="Crown Material"
                                    value={rowVal(
                                      procedure.sc_crown_material,
                                      procedure.sc_crown_material_other,
                                    )}
                                    fieldKey="sc_crown_material"
                                  />
                                )}
                              </>
                            );
                          })()}
                          {/* iter-Feb-2026-B / -C — Multiple / Full-Arch / Zygoma workflow fields. */}
                          {(() => {
                            const _num = procedure?.num_implants || "";
                            const _overlap = [
                              "Immediate Implant",
                              "Partial Extraction Therapy",
                              "Implant Placement with Guided Bone Regeneration",
                              "Guided Surgery",
                              "Sinus Lift",
                            ].includes(procedure?.implant_procedure_type);
                            const isSCEff =
                              procedure?.implant_procedure_type ===
                                "Single Conventional Implant" ||
                              (_overlap && _num === "Single Implant");
                            if (isSCEff) return null;
                            return (
                              <>
                                {procedure.type_of_provisional && (
                                  <InfoRow
                                    icon="medkit"
                                    label="Type of Provisional"
                                    value={
                                      procedure.type_of_provisional ===
                                        "Other" &&
                                      procedure.type_of_provisional_other
                                        ? `Other — ${procedure.type_of_provisional_other}`
                                        : procedure.type_of_provisional
                                    }
                                    fieldKey="type_of_provisional"
                                  />
                                )}
                                {procedure.ma_prosthesis_type && (
                                  <InfoRow
                                    icon="cube"
                                    label="Prosthesis Type"
                                    value={
                                      procedure.ma_prosthesis_type ===
                                        "Other" &&
                                      procedure.ma_prosthesis_type_other
                                        ? `Other — ${procedure.ma_prosthesis_type_other}`
                                        : procedure.ma_prosthesis_type
                                    }
                                    fieldKey="ma_prosthesis_type"
                                  />
                                )}
                                {procedure.ma_abutment_type && (
                                  <InfoRow
                                    icon="cube"
                                    label="Abutment Type"
                                    value={
                                      procedure.ma_abutment_type === "Other" &&
                                      procedure.ma_abutment_type_other
                                        ? `Other — ${procedure.ma_abutment_type_other}`
                                        : procedure.ma_abutment_type
                                    }
                                    fieldKey="ma_abutment_type"
                                  />
                                )}
                                {procedure.ma_retention_type && (
                                  <InfoRow
                                    icon="link"
                                    label="Type of Retention"
                                    value={
                                      procedure.ma_retention_type === "Other" &&
                                      procedure.ma_retention_type_other
                                        ? `Other — ${procedure.ma_retention_type_other}`
                                        : procedure.ma_retention_type
                                    }
                                    fieldKey="ma_retention_type"
                                  />
                                )}
                                {procedure.ma_crown_material && (
                                  <InfoRow
                                    icon="diamond"
                                    label="Crown/Bridge Material"
                                    value={
                                      procedure.ma_crown_material === "Other" &&
                                      procedure.ma_crown_material_other
                                        ? `Other — ${procedure.ma_crown_material_other}`
                                        : procedure.ma_crown_material
                                    }
                                    fieldKey="ma_crown_material"
                                  />
                                )}
                                {procedure.fa_prosthetic_plan && (
                                  <InfoRow
                                    icon="build"
                                    label="Prosthetic Plan"
                                    value={
                                      procedure.fa_prosthetic_plan ===
                                        "Other" &&
                                      procedure.fa_prosthetic_plan_other
                                        ? `Other — ${procedure.fa_prosthetic_plan_other}`
                                        : procedure.fa_prosthetic_plan
                                    }
                                    fieldKey="fa_prosthetic_plan"
                                  />
                                )}
                                {procedure.zp_prosthetic_plan && (
                                  <InfoRow
                                    icon="build"
                                    label="Prosthetic Plan"
                                    value={
                                      procedure.zp_prosthetic_plan ===
                                        "Other" &&
                                      procedure.zp_prosthetic_plan_other
                                        ? `Other — ${procedure.zp_prosthetic_plan_other}`
                                        : procedure.zp_prosthetic_plan
                                    }
                                    fieldKey="zp_prosthetic_plan"
                                  />
                                )}
                              </>
                            );
                          })()}
                        </View>
                      )}

                      {/* ── Full-Arch Atrophy Treatment Plan (silent institutional guidance) ── */}
                      {procedure.atrophy_assessment &&
                        (procedure.atrophy_assessment.maxilla ||
                          procedure.atrophy_assessment.mandible) && (
                          <View
                            style={[
                              styles.section,
                              {
                                borderLeftWidth: 4,
                                borderLeftColor: THEME.colors.primary,
                              },
                            ]}
                            testID="atrophy-treatment-plan-section"
                          >
                            <View
                              style={{
                                flexDirection: "row",
                                alignItems: "center",
                                gap: 8,
                                marginBottom: 12,
                              }}
                            >
                              <Ionicons
                                name="layers"
                                size={20}
                                color={THEME.colors.primaryDark}
                              />
                              <Text accessibilityRole="header"
                                style={[
                                  styles.sectionTitle,
                                  {
                                    marginBottom: 0,
                                    color: THEME.colors.primaryDark,
                                    fontSize: 17,
                                  },
                                ]}
                              >
                                Full-Arch Treatment Plan
                              </Text>
                            </View>
                            {(["maxilla", "mandible"] as const).map((arch) => {
                              const a = procedure.atrophy_assessment[arch];
                              if (!a || !a.class) return null;
                              const palette: Record<
                                string,
                                { bg: string; fg: string; border: string }
                              > = {
                                CCI: {
                                  bg: THEME.colors.successLight,
                                  fg: THEME.colors.successDark,
                                  border: THEME.colors.success,
                                },
                                CCII: {
                                  bg: THEME.colors.primaryLight,
                                  fg: THEME.colors.primaryDark,
                                  border: THEME.colors.primary,
                                },
                                CCIII: {
                                  bg: THEME.colors.goldLight,
                                  fg: THEME.colors.warning,
                                  border: THEME.colors.warningBorder,
                                },
                                CCIV: {
                                  bg: THEME.colors.dangerLight,
                                  fg: THEME.colors.dangerDark,
                                  border: THEME.colors.danger,
                                },
                                CCV: {
                                  bg: THEME.colors.pinkLight,
                                  fg: THEME.colors.pink,
                                  border: THEME.colors.pink,
                                },
                              };
                              const p = palette[a.class] || palette.CCI;
                              return (
                                <View
                                  key={arch}
                                  style={{
                                    marginBottom: 14,
                                    padding: 12,
                                    backgroundColor: THEME.colors.surfaceSubtle,
                                    borderRadius: 10,
                                  }}
                                  data-testid={`atrophy-detail-${arch}`}
                                >
                                  <View
                                    style={{
                                      flexDirection: "row",
                                      flexWrap: "wrap",
                                      gap: 8,
                                      alignItems: "center",
                                      marginBottom: 8,
                                    }}
                                  >
                                    <Text
                                      style={{
                                        fontSize: 13,
                                        fontWeight: "700",
                                        color: THEME.colors.primaryDark,
                                        textTransform: "capitalize",
                                      }}
                                    >
                                      {arch}
                                    </Text>
                                  </View>
                                  {/* Verbatim Carames bone definition */}
                                  {(a.anterior_definition ||
                                    a.posterior_definition) && (
                                    <View
                                      style={{
                                        backgroundColor: p.bg,
                                        borderColor: p.border,
                                        borderLeftWidth: 4,
                                        borderRadius: 8,
                                        padding: 10,
                                        marginBottom: 8,
                                      }}
                                      data-testid={`atrophy-definition-${arch}`}
                                    >
                                      {a.anterior_definition ? (
                                        <>
                                          <Text
                                            style={{
                                              fontSize: 12,
                                              color: p.fg,
                                              fontWeight: "600",
                                              marginBottom: 4,
                                            }}
                                          >
                                            {a.anterior_definition}
                                          </Text>
                                          {a.anterior_severity ? (
                                            <CaramesSeverityStrip
                                              region="anterior"
                                              severity={a.anterior_severity}
                                              measuredHeight={String(
                                                a.inputs?.anterior_height_mm ??
                                                  "",
                                              )}
                                              measuredWidth={String(
                                                a.inputs?.anterior_width_mm ??
                                                  "",
                                              )}
                                              testIdSuffix={`detail-${arch}-anterior`}
                                            />
                                          ) : null}
                                        </>
                                      ) : null}
                                      {a.posterior_definition ? (
                                        <>
                                          <Text
                                            style={{
                                              fontSize: 12,
                                              color: p.fg,
                                              fontWeight: "600",
                                            }}
                                          >
                                            {a.posterior_definition}
                                          </Text>
                                          {a.posterior_severity ? (
                                            <CaramesSeverityStrip
                                              region="posterior"
                                              severity={a.posterior_severity}
                                              measuredHeight={String(
                                                a.inputs?.posterior_height_mm ??
                                                  "",
                                              )}
                                              measuredWidth={String(
                                                a.inputs?.posterior_width_mm ??
                                                  "",
                                              )}
                                              testIdSuffix={`detail-${arch}-posterior`}
                                            />
                                          ) : null}
                                        </>
                                      ) : null}
                                    </View>
                                  )}
                                  <Text
                                    style={{
                                      fontSize: 12,
                                      color: THEME.colors.primary,
                                      marginBottom: 6,
                                    }}
                                  >
                                    Measurements — Anterior:{" "}
                                    {a.inputs?.anterior_height_mm ?? "—"} mm
                                    height, {a.inputs?.anterior_width_mm ?? "—"}{" "}
                                    mm width · Posterior:{" "}
                                    {a.inputs?.posterior_height_mm ?? "—"} mm
                                    height,{" "}
                                    {a.inputs?.posterior_width_mm ?? "—"} mm
                                    width
                                  </Text>
                                  {/* Decision aid (how to choose between the three options) */}
                                  {Array.isArray(a.decision_aid) &&
                                    a.decision_aid.length > 0 && (
                                      <View
                                        style={{
                                          backgroundColor: THEME.colors.successLight,
                                          borderColor: THEME.colors.successBorder,
                                          borderLeftWidth: 3,
                                          borderRadius: 8,
                                          padding: 10,
                                          marginBottom: 8,
                                        }}
                                        data-testid={`atrophy-detail-decision-aid-${arch}`}
                                      >
                                        <View
                                          style={{
                                            flexDirection: "row",
                                            alignItems: "center",
                                            gap: 6,
                                            marginBottom: 6,
                                          }}
                                        >
                                          <Ionicons
                                            name="bulb-outline"
                                            size={14}
                                            color={THEME.colors.success}
                                          />
                                          <Text
                                            style={{
                                              fontSize: 12,
                                              fontWeight: "700",
                                              color: THEME.colors.success,
                                            }}
                                          >
                                            How to choose between these options
                                          </Text>
                                        </View>
                                        {a.decision_aid.map(
                                          (line: string, i: number) => {
                                            const isRec =
                                              a.recommended_option_index === i;
                                            return (
                                              <Text
                                                key={i}
                                                style={{
                                                  fontSize: 12,
                                                  color: THEME.colors.success,
                                                  lineHeight: 17,
                                                  marginBottom:
                                                    i ===
                                                    a.decision_aid.length - 1
                                                      ? 0
                                                      : 4,
                                                  fontWeight: isRec
                                                    ? "800"
                                                    : "400",
                                                }}
                                              >
                                                {isRec ? <Ionicons name="checkmark" size={13} accessibilityLabel="Recommended" /> : "•"}{" "}
                                                {line}
                                              </Text>
                                            );
                                          },
                                        )}
                                      </View>
                                    )}
                                  {(a.treatment_options || []).map(
                                    (opt: any, i: number) => {
                                      const isRec =
                                        a.recommended_option_index === i;
                                      return (
                                        <View
                                          key={i}
                                          style={{
                                            marginBottom:
                                              i ===
                                              a.treatment_options.length - 1
                                                ? 0
                                                : 10,
                                            paddingTop: i === 0 ? 0 : 10,
                                            borderTopWidth: i === 0 ? 0 : 1,
                                            borderTopColor: THEME.colors.border,
                                            ...(isRec
                                              ? {
                                                  backgroundColor: THEME.colors.successLight,
                                                  borderLeftWidth: 3,
                                                  borderLeftColor: THEME.colors.success,
                                                  borderRadius: 6,
                                                  padding: 8,
                                                  marginLeft: -8,
                                                }
                                              : {}),
                                          }}
                                          data-testid={`atrophy-detail-option-${arch}-${i}${isRec ? "-recommended" : ""}`}
                                        >
                                          <View
                                            style={{
                                              flexDirection: "row",
                                              alignItems: "center",
                                              flexWrap: "wrap",
                                              gap: 6,
                                            }}
                                          >
                                            <Text
                                              style={{
                                                fontSize: 13,
                                                fontWeight: "700",
                                                color: p.fg,
                                              }}
                                            >
                                              {opt.headline ||
                                                `${opt.implant_count} implants (${opt.kind})`}
                                            </Text>
                                            {isRec ? (
                                              <View
                                                style={{
                                                  backgroundColor: THEME.colors.success,
                                                  paddingHorizontal: 8,
                                                  paddingVertical: 2,
                                                  borderRadius: 999,
                                                }}
                                              >
                                                <Text
                                                  style={{
                                                    fontSize: 12,
                                                    color: THEME.colors.textInverse,
                                                    fontWeight: "800",
                                                  }}
                                                >
                                                  RECOMMENDED FOR THIS PATIENT
                                                </Text>
                                              </View>
                                            ) : null}
                                          </View>
                                          {isRec && a.recommendation_reason ? (
                                            <Text
                                              style={{
                                                fontSize: 12,
                                                color: THEME.colors.success,
                                                marginTop: 4,
                                                fontStyle: "italic",
                                              }}
                                            >
                                              Why: {a.recommendation_reason}
                                            </Text>
                                          ) : null}
                                          <Text
                                            style={{
                                              fontSize: 12,
                                              color: THEME.colors.textBody,
                                              marginTop: 4,
                                              lineHeight: 17,
                                            }}
                                          >
                                            {opt.description_short ||
                                              opt.description ||
                                              opt.placement}
                                          </Text>
                                        </View>
                                      );
                                    },
                                  )}
                                  {a.loading_recommendation && (
                                    <Text
                                      style={{
                                        fontSize: 12,
                                        color: THEME.colors.textBody,
                                        marginTop: 10,
                                        fontStyle: "italic",
                                      }}
                                    >
                                      Loading: {a.loading_recommendation}
                                    </Text>
                                  )}
                                  {a.augmentation_note && (
                                    <Text
                                      style={{
                                        fontSize: 12,
                                        color: THEME.colors.textBody,
                                        marginTop: 4,
                                        fontStyle: "italic",
                                      }}
                                    >
                                      Augmentation guidance:{" "}
                                      {a.augmentation_note}
                                    </Text>
                                  )}
                                </View>
                              );
                            })}
                          </View>
                        )}

                      {/* Clinical Examination */}
                      {(procedure.occlusocervical_height ||
                        procedure.mesiodistal_space ||
                        procedure.edentulous_sites?.length > 0 ||
                        procedure.edentulous_site ||
                        procedure.arch_condition ||
                        procedure.ridge_contour ||
                        procedure.soft_tissue_thickness ||
                        procedure.keratinized_mucosa ||
                        procedure.periodontal_status) && (
                        <View
                          style={[
                            styles.section,
                            { borderLeftWidth: 4, borderLeftColor: THEME.colors.primary },
                          ]}
                          data-testid="clinical-examination-section"
                        >
                          <View
                            style={{
                              flexDirection: "row",
                              alignItems: "center",
                              gap: 8,
                              marginBottom: 8,
                            }}
                          >
                            <Ionicons name="search" size={20} color={THEME.colors.primary} />
                            <Text accessibilityRole="header"
                              style={[
                                styles.sectionTitle,
                                { marginBottom: 0, color: THEME.colors.primary },
                              ]}
                            >
                              Clinical Examination
                            </Text>
                          </View>
                          {(procedure.occlusocervical_height ||
                            procedure.mesiodistal_space) && (
                            <View style={{ marginBottom: 6 }}>
                              <Text
                                style={{
                                  fontSize: 14,
                                  fontWeight: "700",
                                  color: THEME.colors.primary,
                                  marginBottom: 4,
                                }}
                              >
                                Edentulous Site
                              </Text>
                              {procedure.occlusocervical_height && (
                                <InfoRow
                                  icon="resize"
                                  label="Occlusocervical Height"
                                  value={`${procedure.occlusocervical_height} mm`}
                                />
                              )}
                              {procedure.mesiodistal_space && (
                                <InfoRow
                                  icon="resize"
                                  label="Mesiodistal Space"
                                  value={`${procedure.mesiodistal_space} mm`}
                                />
                              )}
                            </View>
                          )}
                          {procedure.edentulous_sites?.length > 0 && (
                            <InfoRow
                              icon="grid"
                              label="Edentulous Sites"
                              value={procedure.edentulous_sites.join(", ")}
                              fieldKey="edentulous_sites"
                            />
                          )}
                          {procedure.edentulous_site &&
                            !procedure.edentulous_sites?.length && (
                              <InfoRow
                                icon="grid"
                                label="Edentulous Site"
                                value={procedure.edentulous_site}
                                fieldKey="edentulous_site"
                              />
                            )}
                          {procedure.arch_condition && (
                            <InfoRow
                              icon="ellipse"
                              label={
                                procedure.arch === "Maxillary"
                                  ? "Maxillary Arch Condition"
                                  : procedure.arch === "Mandibular"
                                    ? "Mandibular Arch Condition"
                                    : "Arch Condition"
                              }
                              value={procedure.arch_condition}
                              fieldKey="arch_condition"
                            />
                          )}
                          {procedure.ridge_contour && (
                            <InfoRow
                              icon="analytics"
                              label="Ridge Contour"
                              value={procedure.ridge_contour}
                              fieldKey="ridge_contour"
                            />
                          )}
                          {procedure.soft_tissue_thickness && (
                            <InfoRow
                              icon="layers"
                              label="Soft Tissue Thickness"
                              value={procedure.soft_tissue_thickness}
                              fieldKey="soft_tissue_thickness"
                            />
                          )}
                          {procedure.keratinized_mucosa && (
                            <InfoRow
                              icon="resize"
                              label="Keratinized Mucosa"
                              value={procedure.keratinized_mucosa}
                              fieldKey="keratinized_mucosa"
                            />
                          )}
                          {procedure.periodontal_status && (
                            <InfoRow
                              icon="pulse"
                              label="Periodontal Status"
                              value={procedure.periodontal_status}
                              fieldKey="periodontal_status"
                            />
                          )}
                        </View>
                      )}

                      {/* Occlusal Analysis */}
                      {(procedure.occlusal_scheme ||
                        procedure.parafunction_habit ||
                        procedure.vertical_dimension ||
                        procedure.opposing_dentition ||
                        procedure.vertical_dimension_mm ||
                        procedure.available_interarch_space ||
                        procedure.opposing_arch ||
                        procedure.tmj) && (
                        <View
                          style={[
                            styles.section,
                            { borderLeftWidth: 4, borderLeftColor: THEME.colors.purple },
                          ]}
                          data-testid="occlusal-analysis-section"
                        >
                          <View
                            style={{
                              flexDirection: "row",
                              alignItems: "center",
                              gap: 8,
                              marginBottom: 8,
                            }}
                          >
                            <Ionicons
                              name="fitness"
                              size={20}
                              color={THEME.colors.purple}
                            />
                            <Text accessibilityRole="header"
                              style={[
                                styles.sectionTitle,
                                { marginBottom: 0, color: THEME.colors.purple },
                              ]}
                            >
                              Occlusal Analysis
                            </Text>
                          </View>
                          {procedure.available_interarch_space && (
                            <InfoRow
                              icon="resize"
                              label={
                                procedure.arch === "Maxillary"
                                  ? "Maxillary Restorative Space"
                                  : procedure.arch === "Mandibular"
                                    ? "Mandibular Restorative Space"
                                    : "Restorative Space"
                              }
                              value={`${procedure.available_interarch_space} mm`}
                            />
                          )}
                          {procedure.opposing_arch && (
                            <InfoRow
                              icon="people"
                              label="Opposing Arch"
                              value={procedure.opposing_arch}
                              fieldKey="opposing_arch"
                            />
                          )}
                          {procedure.occlusal_scheme && (
                            <InfoRow
                              icon="swap-horizontal"
                              label="Occlusal Scheme"
                              value={procedure.occlusal_scheme}
                              fieldKey="occlusal_scheme"
                            />
                          )}
                          {procedure.parafunction_habit && (
                            <InfoRow
                              icon="alert-circle"
                              label="Parafunctional Habits"
                              value={procedure.parafunction_habit}
                              fieldKey="parafunction_habit"
                            />
                          )}
                          {procedure.vertical_dimension && (
                            <InfoRow
                              icon="arrow-up"
                              label="Vertical Dimension"
                              value={procedure.vertical_dimension}
                              fieldKey="vertical_dimension"
                            />
                          )}
                          {procedure.vertical_dimension_mm && (
                            <InfoRow
                              icon="arrow-up"
                              label="Vertical Dimension (mm)"
                              value={procedure.vertical_dimension_mm}
                              fieldKey="vertical_dimension_mm"
                            />
                          )}
                          {procedure.opposing_dentition && (
                            <InfoRow
                              icon="git-compare"
                              label="Opposing Dentition"
                              value={procedure.opposing_dentition}
                              fieldKey="opposing_dentition"
                            />
                          )}
                          {procedure.tmj && (
                            <InfoRow
                              icon="pulse"
                              label="TMJ Assessment"
                              value={procedure.tmj}
                              fieldKey="tmj"
                            />
                          )}
                        </View>
                      )}

                      {(() => {
                        const era = computeEra(procedure);
                        if (era.assessed === 0) return null;
                        const anterior = isAnteriorMaxillaCase(
                          procedure.missing_teeth,
                        );
                        const multi = era.sites.length > 1;
                        const legacySites = !procedure.aesthetic_risk?.sites;
                        const siteFieldKey = (leader: string, key: string) =>
                          legacySites
                            ? `aesthetic_risk.${key}`
                            : `aesthetic_risk.sites.${leader}.${key}`;
                        const renderRow = (
                          r: any,
                          fieldKey: string | undefined,
                          tid: string,
                        ) => (
                          <View
                            key={tid}
                            style={{
                              flexDirection: "row",
                              alignItems: "center",
                              gap: 8,
                            }}
                            testID={tid}
                            data-testid={tid}
                          >
                            <View style={{ flex: 1 }}>
                              <InfoRow
                                icon={
                                  r.key === "smile_line"
                                    ? "eye"
                                    : r.key === "gingival_biotype"
                                      ? "leaf"
                                      : r.key === "edentulous_span"
                                        ? "resize"
                                        : "ellipse-outline"
                                }
                                label={r.label}
                                value={r.value}
                                readOnly={r.key === "edentulous_span"}
                                fieldKey={fieldKey}
                              />
                            </View>
                            <RiskPill
                              level={r.risk}
                              testID={`${tid.replace("-row-", "-pill-")}`}
                            />
                          </View>
                        );
                        const overallCard = (
                          title: string,
                          o: any,
                          tid: string,
                        ) => {
                          const oc = o.overall
                            ? RISK_COLORS[o.overall as "Low"]
                            : null;
                          if (!oc) return null;
                          return (
                            <View
                              style={{
                                flexDirection: "row",
                                alignItems: "center",
                                gap: 12,
                                marginTop: 10,
                                padding: 12,
                                borderRadius: 12,
                                borderWidth: 1.5,
                                borderColor: oc.border,
                                backgroundColor: oc.bg,
                              }}
                              testID={tid}
                              data-testid={tid}
                            >
                              <View style={{ flex: 1 }}>
                                <Text
                                  style={{
                                    fontSize: 14,
                                    fontWeight: "700",
                                    color: THEME.colors.text,
                                  }}
                                >
                                  {title}
                                </Text>
                                <Text
                                  style={{
                                    fontSize: 12,
                                    color: THEME.colors.textSecondary,
                                    marginTop: 2,
                                  }}
                                >
                                  {o.assessed}/{o.total} factors assessed ·{" "}
                                  {o.counts.High} high · {o.counts.Medium}{" "}
                                  medium · {o.counts.Low} low
                                </Text>
                              </View>
                              <RiskPill level={o.overall} large />
                            </View>
                          );
                        };
                        return (
                          <View
                            style={[
                              styles.section,
                              {
                                borderLeftWidth: 4,
                                borderLeftColor: THEME.colors.pink,
                              },
                            ]}
                            data-testid="aesthetic-risk-section"
                            ref={eraSectionRef}
                            collapsable={false}
                          >
                            <View
                              style={{
                                flexDirection: "row",
                                alignItems: "center",
                                gap: 8,
                                marginBottom: 8,
                              }}
                            >
                              <Ionicons
                                name="happy"
                                size={20}
                                color={THEME.colors.pink}
                              />
                              <Text accessibilityRole="header"
                                style={[
                                  styles.sectionTitle,
                                  {
                                    marginBottom: 0,
                                    color: THEME.colors.pink,
                                    flex: 1,
                                  },
                                ]}
                              >
                                Aesthetic Risk Assessment
                              </Text>
                              <RiskPill
                                level={era.overall}
                                testID="era-detail-overall-pill"
                              />
                            </View>
                            {era.patientRows
                              .filter(
                                (r) =>
                                  r.value &&
                                  (anterior ||
                                    r.key === "smile_line" ||
                                    r.key === "gingival_biotype"),
                              )
                              .map((r) =>
                                renderRow(
                                  r,
                                  r.key === "smile_line" ||
                                    r.key === "gingival_biotype"
                                    ? r.key
                                    : `aesthetic_risk.${r.key}`,
                                  `era-detail-row-${r.key}`,
                                ),
                              )}
                            {anterior &&
                              era.sites.map((site, idx) => (
                                <View
                                  key={site.leader}
                                  style={
                                    multi
                                      ? {
                                          borderWidth: 1.5,
                                          borderColor: THEME.colors.pinkBorder,
                                          borderRadius: 12,
                                          padding: 10,
                                          marginTop: 10,
                                          backgroundColor: THEME.colors.surfaceSubtle,
                                        }
                                      : undefined
                                  }
                                  testID={`era-detail-site-${site.leader}`}
                                  data-testid={`era-detail-site-${site.leader}`}
                                >
                                  {multi && (
                                    <View
                                      style={{
                                        flexDirection: "row",
                                        alignItems: "center",
                                        gap: 6,
                                        marginBottom: 4,
                                      }}
                                    >
                                      <Ionicons
                                        name="location"
                                        size={14}
                                        color={THEME.colors.pink}
                                      />
                                      <Text
                                        style={{
                                          flex: 1,
                                          fontSize: 13,
                                          fontWeight: "700",
                                          color: THEME.colors.pink,
                                        }}
                                      >
                                        Area {idx + 1} — {site.label}
                                      </Text>
                                      <RiskPill level={site.overall} />
                                    </View>
                                  )}
                                  {site.rows
                                    .filter((r) => r.value)
                                    .map((r) =>
                                      renderRow(
                                        r,
                                        r.key === "edentulous_span"
                                          ? undefined
                                          : siteFieldKey(site.leader, r.key),
                                        multi
                                          ? `era-detail-row-${r.key}-${site.leader}`
                                          : `era-detail-row-${r.key}`,
                                      ),
                                    )}
                                  {overallCard(
                                    multi
                                      ? `Aesthetic Risk — ${site.label}`
                                      : "Overall Aesthetic Risk",
                                    site,
                                    multi
                                      ? `era-detail-site-${site.leader}-overall`
                                      : "era-detail-overall",
                                  )}
                                  <EraGuidance
                                    rows={[...era.patientRows, ...site.rows]}
                                    overall={site.overall}
                                    complete={site.assessed >= site.total}
                                    testID={
                                      multi
                                        ? `era-detail-guidance-${site.leader}`
                                        : "era-detail-guidance"
                                    }
                                  />
                                </View>
                              ))}
                            {anterior &&
                              multi &&
                              overallCard(
                                "Overall Aesthetic Risk (case — highest area)",
                                era,
                                "era-detail-overall",
                              )}
                          </View>
                        );
                      })()}

                      {procedure.ios_file && (
                        <View
                          style={styles.section}
                          data-testid="ios-file-section"
                        >
                          <Text accessibilityRole="header" style={styles.sectionTitle}>
                            IOS or Intra-oral Photos
                          </Text>
                          <TouchableOpacity accessibilityRole="button"
                            style={styles.cbctFileRow}
                            onPress={async () => {
                              try {
                                const fileUrl = await mintFileToken(
                                  procedure.ios_file,
                                );
                                await openDocument(fileUrl, procedure.ios_file);
                              } catch (e) {
                                notify("Error", "Could not open file");
                              }
                            }}
                            data-testid="ios-file-download"
                          >
                            <Ionicons name="camera" size={22} color={THEME.colors.primary} />
                            <Text style={styles.cbctFileName} numberOfLines={1}>
                              {procedure.ios_original_name ||
                                "Intra-oral Photo"}
                            </Text>
                            <Ionicons
                              name="download-outline"
                              size={20}
                              color={THEME.colors.primary}
                            />
                          </TouchableOpacity>
                        </View>
                      )}

                      {/* CBCT Reports - Thumbnails */}
                      {(procedure.cbct_files?.length > 0 ||
                        procedure.cbct_file) && (
                        <View
                          style={styles.section}
                          data-testid="cbct-file-section"
                        >
                          <Text accessibilityRole="header" style={styles.sectionTitle}>CBCT Reports</Text>
                          {procedure.cbct_files?.length > 0 ? (
                            procedure.cbct_files.map((f: any, idx: number) => {
                              const fileUrl = cbctToken
                                ? cbctFileUrl(cbctToken, f.filename)
                                : "";
                              const isImage =
                                f.filename?.match(/\.(png|jpg|jpeg)$/i);
                              return (
                                <View
                                  key={idx}
                                  style={{
                                    flexDirection: "row",
                                    alignItems: "center",
                                    marginBottom: 10,
                                    gap: 10,
                                    backgroundColor: THEME.colors.primaryLight,
                                    padding: 8,
                                    borderRadius: 10,
                                  }}
                                  data-testid={`cbct-thumb-${idx}`}
                                >
                                  {isImage && fileUrl ? (
                                    <Image
                                      source={{ uri: fileUrl }}
                                      style={{
                                        width: 50,
                                        height: 50,
                                        borderRadius: 8,
                                        borderWidth: 1,
                                        borderColor: THEME.colors.primaryMuted,
                                      }}
                                      resizeMode="cover"
                                    />
                                  ) : (
                                    <View
                                      style={{
                                        width: 50,
                                        height: 50,
                                        borderRadius: 8,
                                        backgroundColor: THEME.colors.primaryBorder,
                                        alignItems: "center",
                                        justifyContent: "center",
                                      }}
                                    >
                                      <Ionicons
                                        name="document-attach"
                                        size={24}
                                        color={THEME.colors.primary}
                                      />
                                    </View>
                                  )}
                                  <View style={{ flex: 1 }}>
                                    <Text
                                      style={{
                                        fontSize: 13,
                                        fontWeight: "700",
                                        color: THEME.colors.text,
                                      }}
                                    >
                                      CBCT Report {idx + 1}
                                    </Text>
                                    <Text
                                      style={{ fontSize: 12, color: THEME.colors.textMuted }}
                                      numberOfLines={1}
                                    >
                                      {f.original_name}
                                    </Text>
                                  </View>
                                  <TouchableOpacity accessibilityRole="button"
                                    style={{
                                      backgroundColor: THEME.colors.success,
                                      borderRadius: 8,
                                      paddingVertical: 6,
                                      paddingHorizontal: 12,
                                      flexDirection: "row",
                                      alignItems: "center",
                                      gap: 4,
                                    }}
                                    onPress={async () => {
                                      try {
                                        const t =
                                          cbctToken ||
                                          (await mintCbctToken(id as string));
                                        if (!cbctToken) setCbctToken(t);
                                        await Linking.openURL(
                                          cbctViewUrl(t, f.filename),
                                        );
                                      } catch {
                                        notify(
                                          "Error",
                                          "Could not open file",
                                        );
                                      }
                                    }}
                                    data-testid={`view-cbct-detail-${idx}`}
                                  >
                                    <Ionicons
                                      name="open-outline"
                                      size={14}
                                      color={THEME.colors.textInverse}
                                    />
                                    <Text
                                      style={{
                                        color: THEME.colors.textInverse,
                                        fontSize: 12,
                                        fontWeight: "700",
                                      }}
                                    >
                                      View
                                    </Text>
                                  </TouchableOpacity>
                                </View>
                              );
                            })
                          ) : (
                            <TouchableOpacity accessibilityRole="button"
                              style={{
                                flexDirection: "row",
                                alignItems: "center",
                                justifyContent: "center",
                                gap: 8,
                                backgroundColor: THEME.colors.success,
                                borderRadius: 10,
                                paddingVertical: 14,
                                paddingHorizontal: 20,
                              }}
                              onPress={async () => {
                                try {
                                  const t =
                                    cbctToken ||
                                    (await mintCbctToken(id as string));
                                  if (!cbctToken) setCbctToken(t);
                                  await Linking.openURL(
                                    cbctViewUrl(t, procedure.cbct_file),
                                  );
                                } catch (e) {
                                  notify("Error", "Could not open file");
                                }
                              }}
                              data-testid="cbct-file-download"
                            >
                              <Ionicons
                                name="document-attach"
                                size={20}
                                color={THEME.colors.textInverse}
                              />
                              <Text
                                style={{
                                  color: THEME.colors.textInverse,
                                  fontSize: 15,
                                  fontWeight: "700",
                                  flex: 1,
                                }}
                              >
                                View CBCT Report
                              </Text>
                              <Ionicons
                                name="open-outline"
                                size={18}
                                color={THEME.colors.textInverse}
                              />
                            </TouchableOpacity>
                          )}
                        </View>
                      )}

                      {/* Patient Photograph section — Phase 1 (labelled photos per tab) */}
                      {user?.role !== "nurse" && photoPhaseVisible(procedure.status, 1) && (
                        <View style={{ marginHorizontal: 12 }}>
                          <PatientPhotographSection procedureId={String(id)} phase={1} embedded onChanged={() => loadProcedure()} />
                        </View>
                      )}

                      {/* Phase 1 Pre-Surgical Checklist — shown right after Phase 1 data */}
                      {procedure.checklist?.pre_surgical && (
                        <>
                          {renderChecklistSection(
                            "pre_surgical",
                            "Phase 1: Pre-Surgical Protocol",
                          )}
                        </>
                      )}

                      {/* Medical Assessment */}
                      {procedure.medical_assessment &&
                        Object.keys(procedure.medical_assessment).length >
                          0 && (
                          <View
                            style={[
                              styles.section,
                              {
                                borderLeftWidth: 4,
                                borderLeftColor: THEME.colors.danger,
                              },
                            ]}
                            data-testid="medical-assessment-section"
                            ref={medicalSectionRef}
                            collapsable={false}
                          >
                            <View
                              style={{
                                flexDirection: "row",
                                alignItems: "center",
                                gap: 8,
                                marginBottom: 8,
                              }}
                            >
                              <Ionicons
                                name="heart"
                                size={20}
                                color={THEME.colors.danger}
                              />
                              <Text accessibilityRole="header"
                                style={[
                                  styles.sectionTitle,
                                  { marginBottom: 0, color: THEME.colors.dangerDark },
                                ]}
                              >
                                Medical Assessment
                              </Text>
                              {procedure.medical_risk_level && (
                                <View
                                  style={{
                                    backgroundColor:
                                      procedure.medical_risk_level ===
                                      "Low Risk"
                                        ? THEME.colors.successLight
                                        : procedure.medical_risk_level ===
                                            "Moderate Risk"
                                          ? THEME.colors.warningLight
                                          : THEME.colors.dangerLight,
                                    borderRadius: 8,
                                    paddingHorizontal: 10,
                                    paddingVertical: 4,
                                  }}
                                >
                                  <Text
                                    style={{
                                      fontSize: 12,
                                      fontWeight: "700",
                                      color:
                                        procedure.medical_risk_level ===
                                        "Low Risk"
                                          ? THEME.colors.success
                                          : procedure.medical_risk_level ===
                                              "Moderate Risk"
                                            ? THEME.colors.warning
                                            : THEME.colors.danger,
                                    }}
                                  >
                                    {procedure.medical_risk_level}
                                  </Text>
                                </View>
                              )}
                            </View>
                            {Object.entries(procedure.medical_assessment)
                              .filter(
                                ([key]) =>
                                  ![
                                    "hb",
                                    "tlc",
                                    "bleeding_time",
                                    "clotting_time",
                                    "prothrombin_time",
                                    "inr",
                                    "hba1c",
                                    "cigarettes_per_day",
                                    "asa_class",
                                  ].includes(key),
                              )
                              .map(([key, value]) => {
                                const isNoRisk = (value as string) === "No";
                                const isHighRisk =
                                  ["Uncontrolled", "Heavy (>10/day)"].some(
                                    (h) => (value as string).includes?.(h),
                                  ) ||
                                  (["osteoporosis", "radiation"].includes(
                                    key,
                                  ) &&
                                    (value as string) === "Yes");
                                const iconName = isNoRisk
                                  ? "checkmark-circle"
                                  : isHighRisk
                                    ? "warning"
                                    : "alert-circle";
                                const iconColor = isNoRisk
                                  ? THEME.colors.success
                                  : isHighRisk
                                    ? THEME.colors.danger
                                    : THEME.colors.warning;
                                const factor = MEDICAL_RISK_FACTORS.find(
                                  (f) => f.id === key,
                                );
                                const factorLabel =
                                  factor?.label || key.replace(/_/g, " ");
                                const medFieldKey = `medical_assessment.${key}`;
                                const rowEditing = editingField === medFieldKey;
                                const rowEditValue =
                                  editValues[medFieldKey] ?? value;

                                const handleStartRowEdit = () => {
                                  if (!factor) return;
                                  startEdit(medFieldKey, value);
                                };
                                const handleSaveRow = async () => {
                                  const updatedMedical = {
                                    ...procedure.medical_assessment,
                                    [key]: rowEditValue,
                                  };
                                  const riskInfo =
                                    calculateMedicalRisk(updatedMedical);
                                  setSaving(true);
                                  try {
                                    const res = await api.patch(
                                      `/procedures/${id}/edit-fields`,
                                      {
                                        fields: {
                                          medical_assessment: updatedMedical,
                                          medical_risk_level: riskInfo.level,
                                        },
                                      },
                                    );
                                    setProcedure(res.data);
                                    setEditingField(null);
                                    notify(
                                      "Saved",
                                      "Medical assessment updated",
                                    );
                                  } catch (e: any) {
                                    notify(
                                      "Error",
                                      e.response?.data?.detail ||
                                        "Failed to save",
                                    );
                                  } finally {
                                    setSaving(false);
                                  }
                                };

                                return (
                                  <View
                                    key={key}
                                    style={{
                                      paddingVertical: 8,
                                      borderBottomWidth: 1,
                                      borderBottomColor: THEME.colors.borderLight,
                                    }}
                                  >
                                    <View
                                      style={{
                                        flexDirection: "row",
                                        alignItems: "center",
                                      }}
                                    >
                                      <Ionicons
                                        name={iconName}
                                        size={20}
                                        color={iconColor}
                                      />
                                      <View style={{ marginLeft: 12, flex: 1 }}>
                                        <Text
                                          style={{
                                            fontSize: 12,
                                            color: THEME.colors.textSecondary,
                                            textTransform: "capitalize",
                                          }}
                                        >
                                          {factorLabel}
                                        </Text>
                                        <Text
                                          style={{
                                            fontSize: 14,
                                            color: THEME.colors.text,
                                            fontWeight: "500",
                                          }}
                                        >
                                          {value as string}
                                        </Text>
                                      </View>
                                      {!isNoRisk && !rowEditing && (
                                        <View
                                          style={{
                                            backgroundColor: isHighRisk
                                              ? THEME.colors.dangerLight
                                              : THEME.colors.warningLight,
                                            borderRadius: 6,
                                            paddingHorizontal: 8,
                                            paddingVertical: 2,
                                            marginRight: 6,
                                          }}
                                        >
                                          <Text
                                            style={{
                                              fontSize: 12,
                                              fontWeight: "600",
                                              color: isHighRisk
                                                ? THEME.colors.danger
                                                : THEME.colors.warning,
                                            }}
                                          >
                                            {isHighRisk ? "HIGH" : "MODERATE"}
                                          </Text>
                                        </View>
                                      )}
                                      {canEditField() &&
                                        !rowEditing &&
                                        factor && (
                                          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Edit"
                                            onPress={handleStartRowEdit}
                                            style={{ padding: 4 }}
                                            data-testid={`edit-medical-${key}`}
                                          >
                                            <Ionicons
                                              name="pencil"
                                              size={14}
                                              color={THEME.colors.primary}
                                            />
                                          </TouchableOpacity>
                                        )}
                                    </View>
                                    {rowEditing && factor && (
                                      <View
                                        style={{ marginTop: 8, marginLeft: 32 }}
                                      >
                                        <View
                                          style={{
                                            flexDirection: "row",
                                            flexWrap: "wrap",
                                            gap: 6,
                                          }}
                                        >
                                          {factor.options.map((opt) => {
                                            const selected =
                                              rowEditValue === opt;
                                            return (
                                              <TouchableOpacity accessibilityRole="button"
                                                key={opt}
                                                onPress={() =>
                                                  setEditValues((prev) => ({
                                                    ...prev,
                                                    [medFieldKey]: opt,
                                                  }))
                                                }
                                                style={{
                                                  paddingHorizontal: 12,
                                                  paddingVertical: 6,
                                                  borderRadius: 16,
                                                  borderWidth: 1,
                                                  borderColor: selected
                                                    ? THEME.colors.primary
                                                    : THEME.colors.borderStrong,
                                                  backgroundColor: selected
                                                    ? THEME.colors.primary
                                                    : THEME.colors.surface,
                                                }}
                                              >
                                                <Text
                                                  style={{
                                                    fontSize: 12,
                                                    fontWeight: "600",
                                                    color: selected
                                                      ? THEME.colors.textInverse
                                                      : THEME.colors.textBody,
                                                  }}
                                                >
                                                  {opt}
                                                </Text>
                                              </TouchableOpacity>
                                            );
                                          })}
                                        </View>
                                        <View
                                          style={{
                                            flexDirection: "row",
                                            gap: 6,
                                            marginTop: 8,
                                          }}
                                        >
                                          <TouchableOpacity accessibilityRole="button"
                                            onPress={handleSaveRow}
                                            disabled={saving}
                                            style={{
                                              backgroundColor: THEME.colors.success,
                                              borderRadius: 6,
                                              paddingHorizontal: 10,
                                              paddingVertical: 6,
                                              flexDirection: "row",
                                              alignItems: "center",
                                              gap: 4,
                                            }}
                                          >
                                            {saving ? (
                                              <ActivityIndicator
                                                size="small"
                                                color={THEME.colors.textInverse}
                                              />
                                            ) : (
                                              <Ionicons
                                                name="checkmark"
                                                size={14}
                                                color={THEME.colors.textInverse}
                                              />
                                            )}
                                            <Text
                                              style={{
                                                color: THEME.colors.textInverse,
                                                fontSize: 12,
                                                fontWeight: "700",
                                              }}
                                            >
                                              Save
                                            </Text>
                                          </TouchableOpacity>
                                          <TouchableOpacity accessibilityRole="button"
                                            onPress={cancelEdit}
                                            style={{
                                              backgroundColor: THEME.colors.danger,
                                              borderRadius: 6,
                                              paddingHorizontal: 10,
                                              paddingVertical: 6,
                                              flexDirection: "row",
                                              alignItems: "center",
                                              gap: 4,
                                            }}
                                          >
                                            <Ionicons
                                              name="close"
                                              size={14}
                                              color={THEME.colors.textInverse}
                                            />
                                            <Text
                                              style={{
                                                color: THEME.colors.textInverse,
                                                fontSize: 12,
                                                fontWeight: "700",
                                              }}
                                            >
                                              Cancel
                                            </Text>
                                          </TouchableOpacity>
                                        </View>
                                      </View>
                                    )}
                                  </View>
                                );
                              })}
                            {/* iter-453: ASA Classification — mandatory Phase 1 field, editable inline */}
                            {(() => {
                              const asaKey = "medical_assessment.asa_class";
                              const asaVal =
                                (procedure.medical_assessment as any)
                                  ?.asa_class || "";
                              const asaInfo = getAsaInfo(asaVal);
                              const asaEditing = editingField === asaKey;
                              const asaEditVal = editValues[asaKey] ?? asaVal;
                              const saveAsa = async () => {
                                if (!asaEditVal) {
                                  notify(
                                    "Missing",
                                    "Please select an ASA class",
                                  );
                                  return;
                                }
                                const updatedMedical = {
                                  ...(procedure.medical_assessment || {}),
                                  asa_class: asaEditVal,
                                };
                                setSaving(true);
                                try {
                                  const res = await api.patch(
                                    `/procedures/${id}/edit-fields`,
                                    {
                                      fields: {
                                        medical_assessment: updatedMedical,
                                      },
                                    },
                                  );
                                  setProcedure(res.data);
                                  setEditingField(null);
                                  notify(
                                    "Saved",
                                    "ASA classification updated",
                                  );
                                } catch (e: any) {
                                  notify(
                                    "Error",
                                    e.response?.data?.detail ||
                                      "Failed to save",
                                  );
                                } finally {
                                  setSaving(false);
                                }
                              };
                              return (
                                <View
                                  style={{
                                    paddingVertical: 8,
                                    borderBottomWidth: 1,
                                    borderBottomColor: THEME.colors.borderLight,
                                  }}
                                  testID="asa-readonly"
                                  data-testid="asa-readonly"
                                >
                                  <View
                                    style={{
                                      flexDirection: "row",
                                      alignItems: "center",
                                    }}
                                  >
                                    <Ionicons
                                      name={
                                        asaInfo
                                          ? asaInfo.decision === "Proceed"
                                            ? "checkmark-circle"
                                            : asaInfo.decision === "Conditional"
                                              ? "alert-circle"
                                              : "close-circle"
                                          : "help-circle"
                                      }
                                      size={20}
                                      color={asaInfo?.color || THEME.colors.danger}
                                    />
                                    <View style={{ marginLeft: 12, flex: 1 }}>
                                      <Text
                                        style={{ fontSize: 12, color: THEME.colors.textSecondary }}
                                      >
                                        ASA Classification
                                      </Text>
                                      <Text
                                        style={{
                                          fontSize: 14,
                                          color: THEME.colors.text,
                                          fontWeight: "500",
                                        }}
                                        data-testid="asa-readonly-value"
                                      >
                                        {asaInfo
                                          ? `ASA ${asaInfo.cls} — ${asaInfo.definition}`
                                          : "Not recorded"}
                                      </Text>
                                      {asaInfo && (
                                        <Text
                                          style={{
                                            fontSize: 12,
                                            color: asaInfo.color,
                                            marginTop: 2,
                                          }}
                                        >
                                          {asaInfo.decision} ·{" "}
                                          {asaInfo.requiredAction}
                                        </Text>
                                      )}
                                    </View>
                                    {!asaEditing && asaInfo && (
                                      <View
                                        style={{
                                          backgroundColor: asaInfo.bg,
                                          borderRadius: 6,
                                          paddingHorizontal: 8,
                                          paddingVertical: 2,
                                          marginRight: 6,
                                        }}
                                      >
                                        <Text
                                          style={{
                                            fontSize: 12,
                                            fontWeight: "700",
                                            color: asaInfo.color,
                                          }}
                                        >
                                          {asaInfo.decision.toUpperCase()}
                                        </Text>
                                      </View>
                                    )}
                                    {canEditField() && !asaEditing && (
                                      <TouchableOpacity accessibilityRole="button" accessibilityLabel="Edit"
                                        onPress={() =>
                                          startEdit(asaKey, asaVal)
                                        }
                                        style={{ padding: 4 }}
                                        testID="edit-medical-asa_class"
                                        data-testid="edit-medical-asa_class"
                                      >
                                        <Ionicons
                                          name="pencil"
                                          size={14}
                                          color={THEME.colors.primary}
                                        />
                                      </TouchableOpacity>
                                    )}
                                  </View>
                                  {asaEditing && (
                                    <View
                                      style={{ marginTop: 8, marginLeft: 32 }}
                                    >
                                      <View
                                        style={{
                                          flexDirection: "row",
                                          flexWrap: "wrap",
                                          gap: 6,
                                        }}
                                      >
                                        {ASA_CLASSES.map((c) => {
                                          const sel = asaEditVal === c.cls;
                                          return (
                                            <TouchableOpacity accessibilityRole="button"
                                              key={c.cls}
                                              onPress={() =>
                                                setEditValues((prev) => ({
                                                  ...prev,
                                                  [asaKey]: c.cls,
                                                }))
                                              }
                                              style={{
                                                paddingHorizontal: 14,
                                                paddingVertical: 6,
                                                borderRadius: 16,
                                                borderWidth: 1,
                                                borderColor: sel
                                                  ? c.color
                                                  : THEME.colors.borderStrong,
                                                backgroundColor: sel
                                                  ? c.color
                                                  : THEME.colors.surface,
                                              }}
                                              testID={`asa-edit-option-${c.cls}`}
                                              data-testid={`asa-edit-option-${c.cls}`}
                                            >
                                              <Text
                                                style={{
                                                  fontSize: 12,
                                                  fontWeight: "700",
                                                  color: sel
                                                    ? THEME.colors.textInverse
                                                    : THEME.colors.textBody,
                                                }}
                                              >
                                                {c.cls}
                                              </Text>
                                            </TouchableOpacity>
                                          );
                                        })}
                                      </View>
                                      <View
                                        style={{
                                          flexDirection: "row",
                                          gap: 6,
                                          marginTop: 8,
                                        }}
                                      >
                                        <TouchableOpacity accessibilityRole="button"
                                          onPress={saveAsa}
                                          disabled={saving}
                                          style={{
                                            backgroundColor: THEME.colors.success,
                                            borderRadius: 6,
                                            paddingHorizontal: 10,
                                            paddingVertical: 6,
                                            flexDirection: "row",
                                            alignItems: "center",
                                            gap: 4,
                                          }}
                                          testID="asa-edit-save"
                                          data-testid="asa-edit-save"
                                        >
                                          {saving ? (
                                            <ActivityIndicator
                                              size="small"
                                              color={THEME.colors.textInverse}
                                            />
                                          ) : (
                                            <Ionicons
                                              name="checkmark"
                                              size={14}
                                              color={THEME.colors.textInverse}
                                            />
                                          )}
                                          <Text
                                            style={{
                                              color: THEME.colors.textInverse,
                                              fontSize: 12,
                                              fontWeight: "700",
                                            }}
                                          >
                                            Save
                                          </Text>
                                        </TouchableOpacity>
                                        <TouchableOpacity accessibilityRole="button"
                                          onPress={cancelEdit}
                                          style={{
                                            backgroundColor: THEME.colors.danger,
                                            borderRadius: 6,
                                            paddingHorizontal: 10,
                                            paddingVertical: 6,
                                            flexDirection: "row",
                                            alignItems: "center",
                                            gap: 4,
                                          }}
                                        >
                                          <Ionicons
                                            name="close"
                                            size={14}
                                            color={THEME.colors.textInverse}
                                          />
                                          <Text
                                            style={{
                                              color: THEME.colors.textInverse,
                                              fontSize: 12,
                                              fontWeight: "700",
                                            }}
                                          >
                                            Cancel
                                          </Text>
                                        </TouchableOpacity>
                                      </View>
                                    </View>
                                  )}
                                </View>
                              );
                            })()}
                            {/* Read-only Haematology Examination + HbA1c display block.
                Phase-1 lab values captured at case-creation time. Not part
                of the risk-scoring above; surfaced separately so reviewers
                can compare to clinical thresholds (e.g. HbA1c > 9 % hard
                blocks immediate loading via the clinical-rule engine). */}
                            {(() => {
                              const ma: any =
                                procedure.medical_assessment || {};
                              const labRows: {
                                id: string;
                                label: string;
                                suffix?: string;
                              }[] = [
                                { id: "hba1c", label: "HbA1c", suffix: "%" },
                                {
                                  id: "hb",
                                  label: "Haemoglobin (Hb)",
                                  suffix: "g/dL",
                                },
                                {
                                  id: "tlc",
                                  label: "Total Leucocyte Count",
                                  suffix: "/cumm",
                                },
                                {
                                  id: "bleeding_time",
                                  label: "Bleeding Time",
                                  suffix: "min",
                                },
                                {
                                  id: "clotting_time",
                                  label: "Clotting Time",
                                  suffix: "min",
                                },
                                {
                                  id: "prothrombin_time",
                                  label: "Prothrombin Time",
                                  suffix: "sec",
                                },
                                {
                                  id: "inr",
                                  label: "International Normalised Ratio (INR)",
                                },
                              ];
                              const present = labRows.filter(
                                (r) =>
                                  ma[r.id] !== undefined &&
                                  ma[r.id] !== "" &&
                                  ma[r.id] !== null,
                              );
                              if (present.length === 0) return null;
                              return (
                                <View
                                  style={{
                                    marginTop: 10,
                                    paddingTop: 10,
                                    borderTopWidth: 1,
                                    borderTopColor: THEME.colors.border,
                                  }}
                                  testID="haematology-readonly"
                                  data-testid="haematology-readonly"
                                >
                                  <Text
                                    style={{
                                      fontSize: 13,
                                      fontWeight: "700",
                                      color: THEME.colors.primaryDark,
                                      marginBottom: 6,
                                    }}
                                  >
                                    Haematology Examination
                                  </Text>
                                  {present.map((r) => (
                                    <View
                                      key={r.id}
                                      style={{
                                        flexDirection: "row",
                                        justifyContent: "space-between",
                                        paddingVertical: 4,
                                      }}
                                      testID={`haematology-readonly-${r.id}`}
                                      data-testid={`haematology-readonly-${r.id}`}
                                    >
                                      <Text
                                        style={{
                                          fontSize: 13,
                                          color: THEME.colors.textBody,
                                        }}
                                      >
                                        {r.label}
                                      </Text>
                                      <Text
                                        style={{
                                          fontSize: 13,
                                          color: THEME.colors.text,
                                          fontWeight: "600",
                                        }}
                                      >
                                        {String(ma[r.id])}
                                        {r.suffix ? ` ${r.suffix}` : ""}
                                      </Text>
                                    </View>
                                  ))}
                                </View>
                              );
                            })()}
                          </View>
                        )}

                      {/* Pre-operative Prescription (Phase 1) — after Medical Assessment / ASA.
                          Also offered while Phase 1 is open, so it can be added to cases
                          created without it; the editor hides itself from non-editors. */}
                      {(procedure.preop_prescription_required ||
                        (procedure.preop_prescription?.drugs || []).length > 0 ||
                        ["draft", "pending_phase1", "rejected_phase1"].includes(
                          procedure.status,
                        )) && (
                        <View style={{ marginHorizontal: 12 }}>
                          <PrescriptionEditor
                            kind="preop"
                            procedure={procedure}
                            onChanged={() => loadProcedure()}
                          />
                        </View>
                      )}

                      {procedure.bone_graft_specifications && (
                        <View style={styles.section}>
                          <Text accessibilityRole="header" style={styles.sectionTitle}>
                            Bone Graft/Membrane
                          </Text>
                          <Text style={styles.specText}>
                            {procedure.bone_graft_specifications}
                          </Text>
                        </View>
                      )}

                      {(procedure.implant_region ||
                        procedure.implant_company) && (
                        <View style={styles.section}>
                          <Text accessibilityRole="header" style={styles.sectionTitle}>
                            Implant Details
                          </Text>
                          {procedure.implant_region && (
                            <View style={styles.detailRow}>
                              <Text style={styles.detailLabel}>Region:</Text>
                              <Text style={styles.specText}>
                                {procedure.implant_region}
                              </Text>
                            </View>
                          )}
                          {procedure.implant_company && (
                            <View style={styles.detailRow}>
                              <Text style={styles.detailLabel}>Company:</Text>
                              <Text style={styles.specText}>
                                {procedure.implant_company}
                              </Text>
                            </View>
                          )}
                        </View>
                      )}

                      {/* Final Prosthetic Plan - always visible to everyone when set */}
                      {procedure.final_prosthetic_plan && (
                        <View
                          style={[
                            styles.section,
                            { borderLeftWidth: 4, borderLeftColor: THEME.colors.warningBorder },
                          ]}
                          data-testid="final-prosthetic-plan-section"
                        >
                          <View
                            style={{
                              flexDirection: "row",
                              alignItems: "center",
                              gap: 8,
                              marginBottom: 8,
                            }}
                          >
                            <Ionicons
                              name="construct"
                              size={20}
                              color={THEME.colors.warning}
                            />
                            <Text accessibilityRole="header"
                              style={[
                                styles.sectionTitle,
                                { marginBottom: 0, color: THEME.colors.warning },
                              ]}
                            >
                              Final Prosthetic Plan
                            </Text>
                          </View>
                          <View
                            style={{
                              backgroundColor: THEME.colors.goldLight,
                              borderRadius: 8,
                              padding: 12,
                            }}
                          >
                            <Text
                              style={{
                                fontSize: 15,
                                fontWeight: "600",
                                color: THEME.colors.text,
                              }}
                            >
                              {procedure.final_prosthetic_plan}
                            </Text>
                            {/* iter-Feb-2026 — Single-Conventional-Implant granular Final Plan.
                      When the case is Single Conventional Implant AND Phase 4 Step 1
                      captured the 3-part breakdown, surface each field so reviewers
                      see the exact abutment / retention / material chosen. */}
                            {(() => {
                              const _num = procedure?.num_implants || "";
                              const _overlap = [
                                "Immediate Implant",
                                "Partial Extraction Therapy",
                                "Implant Placement with Guided Bone Regeneration",
                                "Guided Surgery",
                                "Sinus Lift",
                              ].includes(procedure?.implant_procedure_type);
                              const isSCEff =
                                procedure?.implant_procedure_type ===
                                  "Single Conventional Implant" ||
                                (_overlap && _num === "Single Implant");
                              const p4 = procedure.phase4_step1_data || {};
                              if (!isSCEff) return null;
                              if (
                                !p4.sc_final_abutment_type &&
                                !p4.sc_final_retention_type &&
                                !p4.sc_final_crown_material
                              )
                                return null;
                              const rowVal = (v: string, o: string) =>
                                v === "Other" && o ? `Other — ${o}` : v;
                              return (
                                <View
                                  style={{
                                    marginTop: 10,
                                    paddingTop: 10,
                                    borderTopWidth: StyleSheet.hairlineWidth,
                                    borderTopColor: THEME.colors.goldBorder,
                                  }}
                                >
                                  {!!p4.sc_final_abutment_type && (
                                    <Text
                                      style={{
                                        fontSize: 13,
                                        color: THEME.colors.brown,
                                        marginTop: 4,
                                      }}
                                    >
                                      <Text style={{ fontWeight: "700" }}>
                                        Abutment:{" "}
                                      </Text>
                                      {rowVal(
                                        p4.sc_final_abutment_type,
                                        p4.sc_final_abutment_type_other,
                                      )}
                                    </Text>
                                  )}
                                  {!!p4.sc_final_retention_type && (
                                    <Text
                                      style={{
                                        fontSize: 13,
                                        color: THEME.colors.brown,
                                        marginTop: 4,
                                      }}
                                    >
                                      <Text style={{ fontWeight: "700" }}>
                                        Retention:{" "}
                                      </Text>
                                      {rowVal(
                                        p4.sc_final_retention_type,
                                        p4.sc_final_retention_type_other,
                                      )}
                                    </Text>
                                  )}
                                  {!!p4.sc_final_crown_material && (
                                    <Text
                                      style={{
                                        fontSize: 13,
                                        color: THEME.colors.brown,
                                        marginTop: 4,
                                      }}
                                    >
                                      <Text style={{ fontWeight: "700" }}>
                                        Crown Material:{" "}
                                      </Text>
                                      {rowVal(
                                        p4.sc_final_crown_material,
                                        p4.sc_final_crown_material_other,
                                      )}
                                    </Text>
                                  )}
                                </View>
                              );
                            })()}
                            {/* iter-Feb-2026-B — Multiple / Full-Arch / Zygoma Final Plan breakdown. */}
                            {procedure.phase4_step1_data &&
                              (procedure.phase4_step1_data
                                .ma_final_prosthesis_type ||
                                procedure.phase4_step1_data
                                  .ma_final_abutment_type ||
                                procedure.phase4_step1_data
                                  .ma_final_retention_type ||
                                procedure.phase4_step1_data
                                  .ma_final_crown_material ||
                                procedure.phase4_step1_data
                                  .fa_final_prosthetic_plan ||
                                procedure.phase4_step1_data
                                  .zp_final_prosthetic_plan) && (
                                <View
                                  style={{
                                    marginTop: 10,
                                    paddingTop: 10,
                                    borderTopWidth: StyleSheet.hairlineWidth,
                                    borderTopColor: THEME.colors.goldBorder,
                                  }}
                                >
                                  {[
                                    [
                                      "Prosthesis Type",
                                      procedure.phase4_step1_data
                                        .ma_final_prosthesis_type_other ||
                                        procedure.phase4_step1_data
                                          .ma_final_prosthesis_type,
                                    ],
                                    [
                                      "Abutment Type",
                                      procedure.phase4_step1_data
                                        .ma_final_abutment_type_other ||
                                        procedure.phase4_step1_data
                                          .ma_final_abutment_type,
                                    ],
                                    [
                                      "Type of Retention",
                                      procedure.phase4_step1_data
                                        .ma_final_retention_type_other ||
                                        procedure.phase4_step1_data
                                          .ma_final_retention_type,
                                    ],
                                    [
                                      "Crown/Bridge Material",
                                      procedure.phase4_step1_data
                                        .ma_final_crown_material_other ||
                                        procedure.phase4_step1_data
                                          .ma_final_crown_material,
                                    ],
                                    [
                                      "Prosthetic Plan",
                                      procedure.phase4_step1_data
                                        .fa_final_prosthetic_plan_other ||
                                        procedure.phase4_step1_data
                                          .fa_final_prosthetic_plan,
                                    ],
                                    [
                                      "Prosthetic Plan",
                                      procedure.phase4_step1_data
                                        .zp_final_prosthetic_plan_other ||
                                        procedure.phase4_step1_data
                                          .zp_final_prosthetic_plan,
                                    ],
                                  ]
                                    .filter(([, v]) => !!v)
                                    .map(([lbl, v]) => (
                                      <Text
                                        key={String(lbl) + String(v)}
                                        style={{
                                          fontSize: 13,
                                          color: THEME.colors.brown,
                                          marginTop: 4,
                                        }}
                                      >
                                        <Text style={{ fontWeight: "700" }}>
                                          {lbl}:{" "}
                                        </Text>
                                        {v}
                                      </Text>
                                    ))}
                                </View>
                              )}
                          </View>
                        </View>
                      )}

                      {/* Implant Planning (Phase 1 Step 2) — placed in the order the student fills it in */}
                      {procedure.status === "pending_phase1" &&
                        procedure.case_origin !== "existing_implants" && (
                          <View
                            style={{
                              marginHorizontal: 12,
                              marginBottom: 12,
                              borderRadius: 16,
                              overflow: "hidden",
                              backgroundColor: THEME.colors.surface,
                              borderWidth: 1,
                              borderColor: THEME.colors.border,
                            }}
                          >
                            <View
                              style={{
                                backgroundColor: THEME.colors.primaryLight,
                                paddingVertical: 10,
                                paddingHorizontal: 12,
                              }}
                            >
                              <Text
                                style={{
                                  fontSize: 13,
                                  fontWeight: "700",
                                  color: THEME.colors.primary,
                                  textAlign: "center",
                                }}
                              >
                                Phase 1 Required: Complete Implant Planning Below
                              </Text>
                            </View>
                            <CaseImplantPlanning
                              procedureId={id as string}
                              isOwner={
                                user?.id === procedure.student_id ||
                                user?.id === procedure.created_by_id
                              }
                              userRole={user?.role || ""}
                              torqueValues={procedure.torque_values}
                              procedureStatus={procedure.status}
                              procedureType={procedure.implant_procedure_type}
                              patientName={procedure.patient_name}
                              patientId={procedure.patient_id}
                              procedureDate={procedure.procedure_date}
                              missingTeeth={procedure.missing_teeth}
                            />
                          </View>
                        )}

                      {/* Phase 1 Clinical Diagnosis (Atlas engine) — last item of Phase 1, right before Phase 2. Editable by creator, supervisor, in-charge */}
                      {procedure.phase1_diagnosis?.text && (
                        <View
                          style={{ marginHorizontal: -4, marginBottom: 12 }}
                          testID="dx-section"
                          data-testid="dx-section"
                        >
                          <ClinicalDiagnosisCard
                            procedureId={id as string}
                            initial={procedure.phase1_diagnosis}
                            autoGenerate={false}
                            compact
                            readOnly={
                              procedure.status === "completed" ||
                              !(
                                user?.role === "implant_incharge" ||
                                user?.role === "administrator" ||
                                user?.id === procedure.student_id ||
                                user?.id === procedure.created_by_id ||
                                (user?.role === "supervisor" &&
                                  user?.id === procedure.supervisor_id)
                              )
                            }
                            onChange={(dx) =>
                              setProcedure((p: any) =>
                                p ? { ...p, phase1_diagnosis: dx } : p,
                              )
                            }
                          />
                        </View>
                      )}
                      {procedure.remark && (
                        <View style={styles.section}>
                          <Text accessibilityRole="header" style={styles.sectionTitle}>
                            Phase 1 Remarks
                          </Text>
                          <Text style={styles.specText}>
                            {procedure.remark}
                          </Text>
                        </View>
                      )}

                      {/* iter-248: Phase 1 approval comments — shown after either or
            both approvers leave a note. Supervisor first, In-Charge
            second, matching the Phase 4 layout already in the app. Each
            block only renders if that role left a comment. */}
                      {(procedure.phase1_supervisor_notes ||
                        procedure.phase1_incharge_notes) && (
                        <View
                          style={styles.section}
                          data-testid="phase1-approval-comments"
                        >
                          <Text accessibilityRole="header" style={styles.sectionTitle}>
                            Phase 1 Approval Comments
                          </Text>
                          {procedure.phase1_supervisor_notes && (
                            <View
                              style={{
                                marginBottom: 8,
                                backgroundColor: THEME.colors.purpleLight,
                                borderRadius: 8,
                                padding: 12,
                              }}
                              data-testid="phase1-supervisor-comment"
                            >
                              <Text
                                style={{
                                  fontSize: 14,
                                  fontWeight: "700",
                                  color: THEME.colors.purple,
                                  marginBottom: 8,
                                }}
                              >
                                {term("Supervisor Comment")}
                              </Text>
                              <Text
                                style={{
                                  fontSize: 14,
                                  color: THEME.colors.text,
                                  lineHeight: 20,
                                }}
                              >
                                {procedure.phase1_supervisor_notes}
                              </Text>
                            </View>
                          )}
                          {procedure.phase1_incharge_notes && (
                            <View
                              style={{
                                marginBottom: 8,
                                backgroundColor: THEME.colors.successLight,
                                borderRadius: 8,
                                padding: 12,
                              }}
                              data-testid="phase1-incharge-comment"
                            >
                              <Text
                                style={{
                                  fontSize: 14,
                                  fontWeight: "700",
                                  color: THEME.colors.success,
                                  marginBottom: 8,
                                }}
                              >
                                {term("Implant In-Charge Comment")}
                              </Text>
                              <Text
                                style={{
                                  fontSize: 14,
                                  color: THEME.colors.text,
                                  lineHeight: 20,
                                }}
                              >
                                {procedure.phase1_incharge_notes}
                              </Text>
                            </View>
                          )}
                        </View>
                      )}

                      {/* Dec 2026: Pre-Surgical Case Presentation — available once Phase 1 is approved */}
                      {user?.role !== "nurse" &&
                        !["draft", "pending_phase1", "rejected"].includes(procedure.status) &&
                        procedure.case_origin !== "existing_implants" && (
                          <CasePresentationSection procedureId={String(id)} kind="pre_surgical" accent={THEME.colors.primary} />
                        )}

                    </>
                  )}
                </>
              );
            })()}

            {/* ═══════════ PHASE 2: SURGICAL PROTOCOLS - Full Data Display ═══════════ */}
            {user?.role !== "nurse" &&
              procedure.phase2_data &&
              Object.keys(procedure.phase2_data).length > 0 &&
              (() => {
                const badge2 = getPhaseBadge("p2", procedure.status);
                const isOpen2 = !collapsedPhases.p2;
                return (
                  <>
                    {/* Phase 2 Accordion Header */}
                    <TouchableOpacity accessibilityRole="button"
                      onPress={() => togglePhase("p2")}
                      activeOpacity={0.7}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        backgroundColor: THEME.colors.surface,
                        paddingVertical: 12,
                        paddingHorizontal: 16,
                        marginHorizontal: 12,
                        marginTop: 4,
                        marginBottom: isOpen2 ? 8 : 10,
                        borderRadius: 14,
                        borderWidth: 1,
                        borderColor: THEME.colors.border,
                        borderLeftWidth: 4,
                        borderLeftColor: THEME.colors.teal,
                        shadowColor: THEME.colors.black,
                        shadowOffset: { width: 0, height: 1 },
                        shadowOpacity: 0.04,
                        shadowRadius: 3,
                        elevation: 1,
                      }}
                      testID="phase2-accordion-header"
                      data-testid="phase2-accordion-header"
                    >
                      <View
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: 8,
                          backgroundColor: THEME.colors.tealLight,
                          alignItems: "center",
                          justifyContent: "center",
                          marginRight: 12,
                        }}
                      >
                        <Ionicons
                          name="medkit-outline"
                          size={18}
                          color={THEME.colors.teal}
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text
                          style={{
                            fontSize: 14.5,
                            fontWeight: "700",
                            color: THEME.colors.text,
                            letterSpacing: 0.2,
                          }}
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          minimumFontScale={0.8}
                        >
                          Phase 2 — Implant Surgery
                        </Text>
                        <Text
                          style={{
                            fontSize: 12,
                            color: THEME.colors.textMuted,
                            marginTop: 2,
                          }}
                          numberOfLines={1}
                        >
                          {procedure.phase2_data?.implant_systems?.length > 0
                            ? `${procedure.phase2_data.implant_systems.length} implant system(s) recorded`
                            : "Surgical Protocols & Placement"}
                        </Text>
                      </View>
                      <View
                        style={{
                          backgroundColor: badge2.bg,
                          paddingHorizontal: 8,
                          paddingVertical: 3,
                          borderRadius: 6,
                          marginRight: 8,
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 12,
                            fontWeight: "700",
                            color: badge2.color,
                          }}
                        >
                          {badge2.label}
                        </Text>
                      </View>
                      <Ionicons
                        name={isOpen2 ? "chevron-up" : "chevron-down"}
                        size={18}
                        color={THEME.colors.textMuted}
                      />
                    </TouchableOpacity>

                    {/* Phase 2 Content */}
                    {isOpen2 && (
                      <View
                        style={[
                          styles.section,
                          {
                            borderLeftWidth: 4,
                            borderLeftColor: THEME.colors.teal,
                            marginTop: 0,
                            marginBottom: 16,
                            padding: 18,
                            backgroundColor: THEME.colors.surface,
                          },
                        ]}
                        testID="phase2-full-data-section"
                        data-testid="phase2-full-data-section"
                        onLayout={(e) => {
                          phaseAnchors.current["p2"] = e.nativeEvent.layout.y;
                        }}
                      >
                        {/* Pre-Surgery Checklist */}
                        {procedure.phase2_data.pre_surgery_checklist &&
                          Object.keys(
                            procedure.phase2_data.pre_surgery_checklist,
                          ).length > 0 && (
                            <View style={{ marginBottom: 16 }}>
                              <Text
                                style={{
                                  fontSize: 14,
                                  fontWeight: "700",
                                  color: THEME.colors.primary,
                                  marginBottom: 8,
                                }}
                              >
                                Pre-Surgery Checklist
                              </Text>
                              {Object.entries(
                                procedure.phase2_data.pre_surgery_checklist,
                              ).map(([key, val]) => (
                                <View
                                  key={key}
                                  style={{
                                    flexDirection: "row",
                                    alignItems: "center",
                                    paddingVertical: 6,
                                    borderBottomWidth: 1,
                                    borderBottomColor: THEME.colors.borderLight,
                                  }}
                                >
                                  <Ionicons
                                    name={val ? "checkbox" : "square-outline"}
                                    size={20}
                                    color={val ? THEME.colors.success : THEME.colors.textMuted}
                                  />
                                  <Text
                                    style={{
                                      marginLeft: 10,
                                      fontSize: 13,
                                      color: THEME.colors.text,
                                      textTransform: "capitalize",
                                    }}
                                  >
                                    {key.replace(/_/g, " ")}
                                  </Text>
                                </View>
                              ))}
                            </View>
                          )}

                        {/* Surgical Procedure Details */}
                        <View style={{ marginBottom: 16 }}>
                          <Text
                            style={{
                              fontSize: 14,
                              fontWeight: "700",
                              color: THEME.colors.primary,
                              marginBottom: 8,
                            }}
                          >
                            Surgical Procedure
                          </Text>
                          {procedure.phase2_data.anesthesia_adequate && (
                            <InfoRow
                              icon="water"
                              label="Anaesthesia Adequate"
                              value={procedure.phase2_data.anesthesia_adequate}
                              fieldKey="phase2_data.anesthesia_adequate"
                            />
                          )}
                          {procedure.phase2_data.anesthesia_details && (
                            <InfoRow
                              icon="alert"
                              label="Anaesthesia Notes"
                              value={procedure.phase2_data.anesthesia_details}
                              fieldKey="phase2_data.anesthesia_details"
                            />
                          )}
                          {procedure.phase2_data.flap_design && (
                            <InfoRow
                              icon="cut"
                              label="Incision / Flap Design"
                              value={procedure.phase2_data.flap_design}
                              fieldKey="phase2_data.flap_design"
                            />
                          )}
                          {procedure.phase2_data.drilling_type && (
                            <InfoRow
                              icon="hardware-chip"
                              label="Drilling Type"
                              value={procedure.phase2_data.drilling_type}
                              fieldKey="phase2_data.drilling_type"
                            />
                          )}
                          {/* iter-391: actual drilling cascade + plan-vs-actual comparison */}
                          {isGuidedApproach(
                            procedure.phase2_data.drilling_type,
                          ) &&
                            procedure.phase2_data
                              .drilling_guided_surgery_type && (
                              <InfoRow
                                icon="navigate"
                                label="Type of Guided Surgery (actual)"
                                fieldKey="phase2_data.drilling_guided_surgery_type"
                                value={
                                  procedure.phase2_data
                                    .drilling_guided_surgery_type
                                }
                              />
                            )}
                          {isGuidedApproach(
                            procedure.phase2_data.drilling_type,
                          ) &&
                            procedure.phase2_data
                              .drilling_static_guide_type && (
                              <InfoRow
                                icon="layers"
                                label="Type of Static Guide (actual)"
                                fieldKey="phase2_data.drilling_static_guide_type"
                                value={
                                  procedure.phase2_data
                                    .drilling_static_guide_type
                                }
                              />
                            )}
                          {isGuidedApproach(
                            procedure.phase2_data.drilling_type,
                          ) &&
                            procedure.phase2_data.drilling_sleeve_type && (
                              <InfoRow
                                icon="ellipse-outline"
                                label="Type of Sleeve (actual)"
                                fieldKey="phase2_data.drilling_sleeve_type"
                                value={
                                  procedure.phase2_data.drilling_sleeve_type
                                }
                              />
                            )}
                          {isGuidedApproach(
                            procedure.phase2_data.drilling_type,
                          ) &&
                            procedure.phase2_data
                              .drilling_dynamic_nav_system && (
                              <InfoRow
                                icon="compass"
                                label="Dynamic Navigation System (actual)"
                                fieldKey="phase2_data.drilling_dynamic_nav_system"
                                value={
                                  procedure.phase2_data
                                    .drilling_dynamic_nav_system
                                }
                              />
                            )}
                          {(() => {
                            const p2: any = procedure.phase2_data;
                            const plannedApproach = normalizeSurgeryApproach(
                              procedure.procedure_surgery_type,
                            );
                            if (!plannedApproach || !p2.drilling_type)
                              return null;
                            const diffs: string[] = [];
                            if (p2.drilling_type !== plannedApproach)
                              diffs.push(
                                `Drilling Type: ${plannedApproach} → ${p2.drilling_type}`,
                              );
                            if (isGuidedApproach(p2.drilling_type)) {
                              if (
                                p2.drilling_guided_surgery_type &&
                                p2.drilling_guided_surgery_type !==
                                  (procedure.guided_surgery_type || "")
                              )
                                diffs.push(
                                  `Guided Surgery: ${procedure.guided_surgery_type || "—"} → ${p2.drilling_guided_surgery_type}`,
                                );
                              if (
                                p2.drilling_static_guide_type &&
                                p2.drilling_static_guide_type !==
                                  (procedure.static_guide_type || "")
                              )
                                diffs.push(
                                  `Static Guide: ${procedure.static_guide_type || "—"} → ${p2.drilling_static_guide_type}`,
                                );
                              if (
                                p2.drilling_sleeve_type &&
                                p2.drilling_sleeve_type !==
                                  (procedure.sleeve_type || "")
                              )
                                diffs.push(
                                  `Sleeve: ${procedure.sleeve_type || "—"} → ${p2.drilling_sleeve_type}`,
                                );
                              if (
                                p2.drilling_dynamic_nav_system &&
                                p2.drilling_dynamic_nav_system !==
                                  (procedure.dynamic_nav_system || "")
                              )
                                diffs.push(
                                  `Dynamic Nav System: ${procedure.dynamic_nav_system || "—"} → ${p2.drilling_dynamic_nav_system}`,
                                );
                            }
                            if (diffs.length === 0) {
                              return (
                                <View
                                  style={{
                                    flexDirection: "row",
                                    alignItems: "center",
                                    gap: 6,
                                    backgroundColor: THEME.colors.successLight,
                                    borderRadius: 8,
                                    borderWidth: 1,
                                    borderColor: THEME.colors.successBorder,
                                    padding: 8,
                                    marginVertical: 6,
                                  }}
                                  testID="drilling-as-planned-tag"
                                >
                                  <Ionicons
                                    name="checkmark-circle"
                                    size={16}
                                    color={THEME.colors.successDark}
                                  />
                                  <Text
                                    style={{
                                      fontSize: 12,
                                      fontWeight: "700",
                                      color: THEME.colors.successDark,
                                      flex: 1,
                                    }}
                                  >
                                    Drilling performed as planned in Phase 1
                                  </Text>
                                </View>
                              );
                            }
                            return (
                              <View
                                style={{
                                  backgroundColor: THEME.colors.warningLight,
                                  borderRadius: 8,
                                  borderWidth: 1,
                                  borderColor: THEME.colors.warningBorder,
                                  padding: 8,
                                  marginVertical: 6,
                                }}
                                testID="drilling-protocol-changed-tag"
                              >
                                <View
                                  style={{
                                    flexDirection: "row",
                                    alignItems: "center",
                                    gap: 6,
                                    marginBottom: 2,
                                  }}
                                >
                                  <Ionicons
                                    name="warning"
                                    size={15}
                                    color={THEME.colors.warning}
                                  />
                                  <Text
                                    style={{
                                      fontSize: 12,
                                      fontWeight: "800",
                                      color: THEME.colors.warning,
                                    }}
                                  >
                                    Protocol changed vs Phase 1 plan
                                  </Text>
                                </View>
                                {diffs.map((d, i) => (
                                  <Text
                                    key={i}
                                    style={{
                                      fontSize: 12,
                                      color: THEME.colors.brown,
                                      marginTop: 1,
                                    }}
                                  >
                                    {d}
                                  </Text>
                                ))}
                              </View>
                            );
                          })()}
                          {procedure.phase2_data.implant_seated_correctly !==
                            undefined && (
                            <InfoRow
                              icon="checkmark-done"
                              label="Implant Seated Correctly"
                              value={
                                procedure.phase2_data.implant_seated_correctly
                                  ? "Yes"
                                  : "No"
                              }
                              fieldKey="phase2_data.implant_seated_correctly"
                            />
                          )}
                          {procedure.phase2_data.implant_seated_comment && (
                            <InfoRow
                              icon="chatbox"
                              label="Implant Seating Notes"
                              value={
                                procedure.phase2_data.implant_seated_comment
                              }
                              fieldKey="phase2_data.implant_seated_comment"
                            />
                          )}
                          {/* Torque + Implant Traceability — right after Implant Insertion, as in the Phase 2 form */}
                        {/* Implant Traceability + Torque Values Achieved — Phase 2 data, shown
                            inside the Phase 2 accordion (moved out of Phase 1). */}
                        <ImplantTraceabilityCard
                          traceability={
                            procedure.phase2_data?.implant_traceability
                          }
                          labelFor={(pos) => `Implant ${pos}`}
                          plans={procedure.implant_plans || []}
                          procedureId={String(id)}
                          canEdit={
                            user?.role !== "nurse" &&
                            procedure.status !== "completed" &&
                            (user?.id === procedure.student_id ||
                              user?.id === procedure.created_by_id ||
                              user?.id === procedure.supervisor_id ||
                              user?.role === "implant_incharge")
                          }
                          onChanged={loadProcedure}
                        />

                        {procedure.torque_values &&
                          procedure.torque_values.length > 0 && (
                            <View
                              style={styles.section}
                              data-testid="torque-values-section"
                            >
                              <View
                                style={{
                                  flexDirection: "row",
                                  alignItems: "center",
                                  gap: 8,
                                  marginBottom: 12,
                                }}
                              >
                                <Ionicons
                                  name="speedometer"
                                  size={20}
                                  color={THEME.colors.warning}
                                />
                                <Text accessibilityRole="header"
                                  style={[
                                    styles.sectionTitle,
                                    { marginBottom: 0, color: THEME.colors.warning },
                                  ]}
                                >
                                  Torque Values Achieved
                                </Text>
                              </View>
                              {procedure.torque_values.map(
                                (tv: number, idx: number) => {
                                  const toothLabel = procedure.implant_plans?.[
                                    idx
                                  ]?.position
                                    ? `Implant ${procedure.implant_plans[idx].position}`
                                    : `Implant ${idx + 1}`;
                                  return (
                                    <View
                                      key={idx}
                                      style={{
                                        flexDirection: "row",
                                        alignItems: "center",
                                        paddingVertical: 8,
                                        borderBottomWidth:
                                          idx <
                                          procedure.torque_values.length - 1
                                            ? 1
                                            : 0,
                                        borderBottomColor: THEME.colors.borderLight,
                                      }}
                                    >
                                      <View
                                        style={{
                                          backgroundColor: THEME.colors.warningLight,
                                          borderRadius: 8,
                                          paddingHorizontal: 10,
                                          paddingVertical: 6,
                                          marginRight: 12,
                                        }}
                                      >
                                        <Text
                                          style={{
                                            fontSize: 13,
                                            fontWeight: "600",
                                            color: THEME.colors.warning,
                                          }}
                                        >
                                          {toothLabel}
                                        </Text>
                                      </View>
                                      <Text
                                        style={{
                                          fontSize: 18,
                                          fontWeight: "700",
                                          color: THEME.colors.warning,
                                        }}
                                      >
                                        {tv}
                                      </Text>
                                      <Text
                                        style={{
                                          fontSize: 13,
                                          color: THEME.colors.textMuted,
                                          marginLeft: 4,
                                        }}
                                      >
                                        Ncm
                                      </Text>
                                    </View>
                                  );
                                },
                              )}
                            </View>
                          )}
                          {/* iter-210: removed the duplicate Torque Values chips from the
                  Phase 2 readback. The dedicated orange "Torque Values
                  Achieved" card (rendered at the top of this Phase 2
                  accordion, next to Implant Traceability) is the single source
                  of truth so the value isn't displayed twice on the case page. */}
                          {/* Dec 2026: grafting recorded per site */}
                          {Object.keys(
                            procedure.phase2_data.augmentation_by_site || {},
                          ).length > 0 ||
                          procedure.phase2_data.augmentation_site_unrecorded ? (
                            <Phase2GraftBySite procedure={procedure} />
                          ) : procedure.phase2_data.augmentation ? (
                            <>
                              <InfoRow
                                icon="fitness"
                                label="Bone & Soft Tissue Augmentation"
                                readOnly
                                value="Yes"
                              />
                              {(
                                procedure.phase2_data.augmentation
                                  .procedures_performed || []
                              ).length > 0 && (
                                <InfoRow
                                  icon="construct"
                                  label="Augmentation Procedure"
                                  readOnly
                                  value={procedure.phase2_data.augmentation.procedures_performed.join(
                                    ", ",
                                  )}
                                />
                              )}
                              {(() => {
                                const a = procedure.phase2_data.augmentation;
                                const mats = [
                                  ...(a.autogenous_used === "Yes"
                                    ? [
                                        `Autogenous${(a.autogenous_sites || []).length ? ` (${a.autogenous_sites.join(", ")})` : ""}`,
                                      ]
                                    : []),
                                  ...(a.allograft_used === "Yes"
                                    ? ["Allograft"]
                                    : []),
                                  ...(a.other_graft_materials || []),
                                ];
                                return mats.length ? (
                                  <InfoRow
                                    icon="flask"
                                    label="Graft Materials"
                                    readOnly
                                    value={mats.join(", ")}
                                  />
                                ) : null;
                              })()}
                              {procedure.phase2_data.augmentation
                                .membrane_used === "Yes" && (
                                <InfoRow
                                  icon="layers"
                                  label="Membrane"
                                  readOnly
                                  value={
                                    (
                                      procedure.phase2_data.augmentation
                                        .membrane_types || []
                                    ).join(", ") || "Yes"
                                  }
                                />
                              )}
                              {(
                                procedure.phase2_data.augmentation.fixation ||
                                []
                              ).length > 0 && (
                                <InfoRow
                                  icon="hardware-chip"
                                  label="Fixation"
                                  readOnly
                                  value={procedure.phase2_data.augmentation.fixation.join(
                                    ", ",
                                  )}
                                />
                              )}
                              {procedure.phase2_data.augmentation
                                .soft_tissue_graft === "Yes" && (
                                <InfoRow
                                  icon="leaf"
                                  label="Soft Tissue Graft"
                                  readOnly
                                  value={
                                    (
                                      procedure.phase2_data.augmentation
                                        .soft_tissue_types || []
                                    ).join(", ") || "Yes"
                                  }
                                />
                              )}
                              {!!procedure.phase2_data.augmentation
                                .healing_protocol && (
                                <InfoRow
                                  icon="hourglass"
                                  label="Healing Protocol"
                                  readOnly
                                  value={
                                    procedure.phase2_data.augmentation
                                      .healing_protocol === "Custom"
                                      ? procedure.phase2_data.augmentation
                                          .healing_custom_text
                                      : procedure.phase2_data.augmentation
                                          .healing_protocol
                                  }
                                />
                              )}
                            </>
                          ) : (
                            <>
                              {procedure.phase2_data.bone_graft_used !==
                                undefined && (
                                <InfoRow
                                  icon="fitness"
                                  label="Bone & Soft Tissue Augmentation"
                                  fieldKey="phase2_data.bone_graft_used"
                                  value={
                                    procedure.phase2_data.bone_graft_used
                                      ? "Yes"
                                      : "No"
                                  }
                                />
                              )}
                              {procedure.phase2_data.bone_graft_used &&
                                procedure.phase2_data.bone_graft_details && (
                                  <InfoRow
                                    icon="document-text"
                                    label="Bone Graft Details"
                                    value={
                                      procedure.phase2_data.bone_graft_details
                                    }
                                  />
                                )}
                            </>
                          )}
                          {procedure.phase2_data.implant_other_notes && (
                            <InfoRow
                              icon="document-text"
                              label="Other Implant Notes"
                              value={procedure.phase2_data.implant_other_notes}
                            />
                          )}
                          {/* Per-implant Prosthetic Component readback. When
                        Phase 2 stored `prosthetic_components[]` (multi-implant
                        per-implant flow), render one card per implant showing
                        its FDI-labelled component + only the sub-info that
                        belongs to that implant's chosen component. Cover
                        Screw shows no cuff height; Healing Abutment shows the
                        mm; Immediate Loading shows the prosthesis type. */}
                          {(() => {
                            const perImplant =
                              procedure.phase2_data.prosthetic_components;
                            const cuffs =
                              procedure.phase2_data
                                .healing_abutment_cuff_height;
                            const singleComponent =
                              procedure.phase2_data.prosthetic_component;
                            // iter-Jun-2026 (v13, Chunk E, Ask 2): "Prosthesis Type" and
                            // "Prosthetic Plan" are conceptually the same. Source BOTH
                            // labels from procedure.prosthetic_plan so they always show
                            // the same detailed value across Phase 2 + Phase 3 views.
                            // Final prosthesis = the Phase 1 plan, composed across the
                            // SC / Group A / B / C structured fields with legacy fallback.
                            const prosthesisType = composePhase1Plan(procedure);
                            // Provisional actually delivered at Phase 2 surgery (Immediate Loading Done).
                            const _prov = procedure.phase2_data.prosthesis_type;
                            const provisionalLabel = _prov
                              ? _prov === "Other"
                                ? procedure.phase2_data.prosthesis_type_other || "Other"
                                : _prov
                              : "";
                            const plans =
                              procedure.implant_plans ||
                              procedure.implants ||
                              [];
                            const _fdi = (i: number) => {
                              const p = plans[i] || {};
                              const t = p.tooth_number || p.tooth || p.position;
                              return t ? `Implant ${t}` : "Implant —";
                            };
                            // iter-Jun-2026 (v13, Chunk D, Ask 2): color outline per
                            // implant type — Orange = Zygoma, Blue = Pterygoid,
                            // Yellow = Conventional. Only the border color changes;
                            // header text + status chip stay neutral.
                            const _outlineFor = (i: number) => {
                              const p = plans[i] || {};
                              const t = String(
                                p.implant_type || "",
                              ).toLowerCase();
                              if (t === "zygoma")
                                return { border: THEME.colors.warningBorder, width: 2 };
                              if (t === "pterygoid")
                                return { border: THEME.colors.primary, width: 2 };
                              if (t === "conventional")
                                return { border: THEME.colors.goldBorder, width: 2 };
                              return { border: THEME.colors.border, width: 1 };
                            };
                            const _hasAnyImmediateLoading = Array.isArray(
                              perImplant,
                            )
                              ? perImplant.includes("Immediate Loading Done")
                              : singleComponent === "Immediate Loading Done";
                            if (
                              Array.isArray(perImplant) &&
                              perImplant.length > 0
                            ) {
                              return (
                                <View
                                  style={{ marginTop: 8, marginBottom: 8 }}
                                  data-testid="phase2-per-implant-readback"
                                >
                                  <Text
                                    style={{
                                      fontSize: 13,
                                      fontWeight: "700",
                                      color: THEME.colors.textBody,
                                      marginBottom: 6,
                                      marginLeft: 4,
                                    }}
                                  >
                                    Prosthetic Component (per implant)
                                  </Text>
                                  {/* iter-Jun-2026 (v13, Chunk D, Ask 3): Global Prosthesis
                                Type summary row — surfaced at the top of the review
                                when any implant had Immediate Loading Done, so the
                                value the operator picked in Phase 2 Step 2 is
                                visible at a glance (previously only appeared inline
                                on each implant chip). */}
                                  {_hasAnyImmediateLoading && (
                                    <View
                                      style={{
                                        borderWidth: 1,
                                        borderColor: THEME.colors.warningBorder,
                                        backgroundColor: THEME.colors.goldLight,
                                        borderRadius: 8,
                                        padding: 10,
                                        marginBottom: 8,
                                        gap: 6,
                                      }}
                                      testID="phase2-prosthesis-type-summary"
                                      data-testid="phase2-prosthesis-type-summary"
                                    >
                                      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
                                        <Ionicons name="cube-outline" size={16} color={THEME.colors.warning} />
                                        <Text style={{ fontSize: 12, color: THEME.colors.brown, fontWeight: "700" }}>Final Prosthesis:</Text>
                                        <Text style={{ fontSize: 12.5, color: THEME.colors.textBody, fontWeight: "700", flex: 1 }}>
                                          {prosthesisType || "— (not recorded)"}
                                        </Text>
                                      </View>
                                      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }} testID="phase2-provisional-summary" data-testid="phase2-provisional-summary">
                                        <Ionicons name="construct-outline" size={16} color={THEME.colors.warning} />
                                        <Text style={{ fontSize: 12, color: THEME.colors.brown, fontWeight: "700" }}>Provisional Prosthesis:</Text>
                                        <Text style={{ fontSize: 12.5, color: THEME.colors.textBody, fontWeight: "700", flex: 1 }}>
                                          {provisionalLabel || "— (not recorded)"}
                                        </Text>
                                      </View>
                                    </View>
                                  )}
                                  {perImplant.map((pc: string, idx: number) => {
                                    const cuff = Array.isArray(cuffs)
                                      ? cuffs[idx]
                                      : null;
                                    const chipColor =
                                      pc === "Cover Screw Placed"
                                        ? THEME.colors.purple
                                        : pc === "Healing Abutment Placed"
                                          ? THEME.colors.teal
                                          : pc === "Immediate Loading Done"
                                            ? THEME.colors.warning
                                            : THEME.colors.textMuted;
                                    const chipBg =
                                      pc === "Cover Screw Placed"
                                        ? THEME.colors.purpleLight
                                        : pc === "Healing Abutment Placed"
                                          ? THEME.colors.tealLight
                                          : pc === "Immediate Loading Done"
                                            ? THEME.colors.warningLight
                                            : THEME.colors.surfaceMuted;
                                    const outline = _outlineFor(idx);
                                    return (
                                      <View
                                        key={idx}
                                        style={{
                                          borderWidth: outline.width,
                                          borderColor: outline.border,
                                          borderRadius: 8,
                                          backgroundColor: THEME.colors.surfaceSubtle,
                                          padding: 10,
                                          marginBottom: 8,
                                        }}
                                        data-testid={`phase2-implant-card-${idx}`}
                                      >
                                        <View
                                          style={{
                                            flexDirection: "row",
                                            alignItems: "center",
                                            flexWrap: "wrap",
                                            gap: 6,
                                          }}
                                        >
                                          <Text
                                            style={{
                                              fontSize: 13,
                                              fontWeight: "800",
                                              color: THEME.colors.text,
                                            }}
                                          >
                                            {_fdi(idx)}
                                          </Text>
                                          <View
                                            style={{
                                              backgroundColor: chipBg,
                                              borderColor: chipColor,
                                              borderWidth: 1,
                                              paddingHorizontal: 8,
                                              paddingVertical: 2,
                                              borderRadius: 999,
                                            }}
                                          >
                                            <Text
                                              style={{
                                                fontSize: 12,
                                                fontWeight: "700",
                                                color: chipColor,
                                                letterSpacing: 0.3,
                                                textTransform: "uppercase",
                                              }}
                                            >
                                              {pc || "—"}
                                            </Text>
                                          </View>
                                        </View>
                                        {pc === "Healing Abutment Placed" &&
                                          cuff !== undefined &&
                                          cuff !== null &&
                                          String(cuff).trim() !== "" && (
                                            <Text
                                              style={{
                                                marginTop: 4,
                                                fontSize: 12.5,
                                                color: THEME.colors.textBody,
                                              }}
                                            >
                                              Healing abutment cuff height:{" "}
                                              <Text
                                                style={{
                                                  fontWeight: "700",
                                                  color: THEME.colors.teal,
                                                }}
                                              >
                                                {cuff} mm
                                              </Text>
                                            </Text>
                                          )}
                                        {pc === "Immediate Loading Done" &&
                                          !!provisionalLabel && (
                                            <Text
                                              style={{
                                                marginTop: 4,
                                                fontSize: 12.5,
                                                color: THEME.colors.textBody,
                                              }}
                                            >
                                              Provisional prosthesis:{" "}
                                              <Text
                                                style={{
                                                  fontWeight: "700",
                                                  color: THEME.colors.warning,
                                                }}
                                              >
                                                {provisionalLabel}
                                              </Text>
                                            </Text>
                                          )}
                                      </View>
                                    );
                                  })}
                                </View>
                              );
                            }
                            // Legacy single-component flow (single implant / full-arch).
                            return (
                              <>
                                {singleComponent && (
                                  <InfoRow
                                    icon="cube"
                                    label="Prosthetic Component"
                                    value={singleComponent}
                                    fieldKey="phase2_data.prosthetic_component"
                                  />
                                )}
                                {/* Global Prosthesis Type summary for the legacy flow. */}
                                {!!(singleComponent === "Immediate Loading Done" && prosthesisType) && (
                                  <InfoRow
                                    icon="cube-outline"
                                    label="Final Prosthesis"
                                    value={prosthesisType}
                                  />
                                )}
                                {singleComponent === "Immediate Loading Done" && !!provisionalLabel && (
                                  <InfoRow
                                    icon="construct-outline"
                                    label="Provisional Prosthesis"
                                    value={provisionalLabel}
                                    fieldKey="phase2_data.prosthesis_type"
                                  />
                                )}
                                {cuffs &&
                                  (Array.isArray(cuffs) ? (
                                    cuffs.map((val: string, idx: number) =>
                                      val !== undefined &&
                                      val !== null &&
                                      String(val).trim() !== "" ? (
                                        <InfoRow
                                          key={idx}
                                          icon="resize"
                                          label={`Healing Abutment Cuff Height (${_fdi(idx)})`}
                                          value={`${val} mm`}
                                        />
                                      ) : null,
                                    )
                                  ) : (
                                    <InfoRow
                                      icon="resize"
                                      label="Healing Abutment Cuff Height"
                                      value={`${cuffs} mm`}
                                      fieldKey="phase2_data.healing_abutment_cuff_height"
                                    />
                                  ))}
                              </>
                            );
                          })()}
                          {/* iter-311: empty-state placeholder rows so the operator
                  can populate the child field after switching the parent
                  via inline edit.  Parent change triggers backend-side
                  cascade clearing, then these rows surface the missing
                  child as a tap-to-add InfoRow.  Scoped per parent value:
                    Cover Screw Placed     → no children expected
                    Healing Abutment Placed → cuff_height
                    Immediate Loading Done  → prosthesis_type
                  Multi-implant Cuff Heights are handled by Phase2EditModal
                  (richer per-implant inputs); we only fast-path the
                  single-implant case here. */}
                          {/* iter-Jun-2026 (v13, Chunk D, Ask 3): The per-implant
                    (multi) flow renders its own inline chips + a summary
                    banner just above — do NOT surface the single-implant
                    "Tap to add" placeholders in that case, otherwise the
                    review shows a stray "Prosthesis Type: Tap to add" row
                    under the per-implant list. */}
                          {!Array.isArray(
                            procedure.phase2_data.prosthetic_components,
                          ) &&
                            procedure.phase2_data.prosthetic_component ===
                              "Healing Abutment Placed" &&
                            // [""] (blank cuff saved by older builds) counts as missing too.
                            ![].concat(procedure.phase2_data.healing_abutment_cuff_height ?? [])
                              .some((v: any) => String(v ?? "").trim() !== "") &&
                            (procedure.implant_plans?.length || 0) <= 1 && (
                              <InfoRow
                                icon="resize"
                                label="Healing Abutment Cuff Height (mm)"
                                value="Tap to add"
                                fieldKey="phase2_data.healing_abutment_cuff_height"
                              />
                            )}
                          {!Array.isArray(
                            procedure.phase2_data.prosthetic_components,
                          ) &&
                            procedure.phase2_data.prosthetic_component ===
                              "Immediate Loading Done" &&
                            !procedure.phase2_data.prosthesis_type && (
                              <InfoRow
                                icon="cube"
                                label="Provisional Prosthesis"
                                value="Tap to add"
                                fieldKey="phase2_data.prosthesis_type"
                              />
                            )}
                          {/* Phase 2 provisional screw torque — read-only inside Prosthetic Component; Edit reopens it. */}
                          {user?.role !== "nurse" &&
                            [procedure.phase2_data.prosthetic_component, ...(procedure.phase2_data.prosthetic_components || [])].includes("Immediate Loading Done") && (
                              <TorqueSection
                                lockable
                                procedureId={String(id)}
                                context="phase2_temporary"
                                style={{ marginHorizontal: 0, marginTop: 8 }}
                                onSaved={torqueSaved}
                                title="Provisional prosthesis screw torque"
                              />
                            )}
                          {user?.role !== "nurse" &&
                            [procedure.phase2_data.prosthetic_component, ...(procedure.phase2_data.prosthetic_components || [])].includes("Immediate Loading Done") && (
                              <TorqueWarningsCard procedureId={String(id)} context="phase2_temporary" refreshKey={torqueVersion} style={{ marginHorizontal: 0 }} />
                            )}
                          {/* iter-139: Multi-unit Abutment read-only summary (full-arch Immediate Loading) */}
                          {(procedure.phase2_data.multi_unit_abutment_placed ===
                            "yes" ||
                            procedure.phase2_data.multi_unit_abutment_placed ===
                              "no") && (
                            <View
                              style={{
                                marginTop: 10,
                                marginBottom: 10,
                                backgroundColor: THEME.colors.primaryLight,
                                borderColor: THEME.colors.primaryBorder,
                                borderWidth: 1.5,
                                borderRadius: 12,
                                padding: 12,
                              }}
                              data-testid="mua-readonly-section"
                            >
                              <Text
                                style={{
                                  fontSize: 13,
                                  fontWeight: "700",
                                  color: THEME.colors.primary,
                                  marginBottom: 6,
                                  letterSpacing: 0.3,
                                }}
                              >
                                Multi-unit Abutment Placed:{" "}
                                {procedure.phase2_data
                                  .multi_unit_abutment_placed === "yes"
                                  ? "Yes"
                                  : "No"}
                              </Text>
                              {procedure.phase2_data
                                .multi_unit_abutment_placed === "yes" &&
                                Array.isArray(
                                  procedure.phase2_data
                                    .multi_unit_abutment_details,
                                ) &&
                                procedure.phase2_data
                                  .multi_unit_abutment_details.length > 0 && (
                                  <View style={{ marginTop: 4 }}>
                                    {procedure.phase2_data.multi_unit_abutment_details.map(
                                      (row: any, idx: number) => (
                                        <View
                                          key={idx}
                                          style={{
                                            flexDirection: "row",
                                            alignItems: "center",
                                            gap: 8,
                                            paddingVertical: 6,
                                            borderBottomWidth:
                                              idx <
                                              procedure.phase2_data
                                                .multi_unit_abutment_details
                                                .length -
                                                1
                                                ? 1
                                                : 0,
                                            borderBottomColor: THEME.colors.primaryBorder,
                                          }}
                                          data-testid={`mua-readonly-row-${idx}`}
                                        >
                                          <View
                                            style={{
                                              backgroundColor: THEME.colors.primaryBorder,
                                              paddingHorizontal: 10,
                                              paddingVertical: 6,
                                              borderRadius: 8,
                                              minWidth: 70,
                                              alignItems: "center",
                                            }}
                                          >
                                            <Text
                                              style={{
                                                fontSize: 12,
                                                fontWeight: "700",
                                                color: THEME.colors.primaryDark,
                                              }}
                                            >
                                              Implant {row?.tooth ?? "—"}
                                            </Text>
                                          </View>
                                          <View
                                            style={{
                                              flex: 1,
                                              flexDirection: "row",
                                              gap: 10,
                                              flexWrap: "wrap",
                                            }}
                                          >
                                            <Text
                                              style={{
                                                fontSize: 13,
                                                color: THEME.colors.primaryDark,
                                              }}
                                            >
                                              <Text
                                                style={{ fontWeight: "600" }}
                                              >
                                                Angulation:{" "}
                                              </Text>
                                              {(row?.angulation || "")
                                                .toString()
                                                .trim() !== ""
                                                ? `${row.angulation}°`
                                                : "—"}
                                            </Text>
                                            <Text
                                              style={{
                                                fontSize: 13,
                                                color: THEME.colors.primaryDark,
                                              }}
                                            >
                                              <Text
                                                style={{ fontWeight: "600" }}
                                              >
                                                Cuff Height:{" "}
                                              </Text>
                                              {(row?.cuff_height || "")
                                                .toString()
                                                .trim() !== ""
                                                ? `${row.cuff_height} mm`
                                                : "—"}
                                            </Text>
                                          </View>
                                        </View>
                                      ),
                                    )}
                                  </View>
                                )}
                            </View>
                          )}
                          {procedure.phase2_data.sutures_placed !==
                            undefined && (
                            <InfoRow
                              icon="bandage"
                              label="Sutures Placed"
                              value={
                                procedure.phase2_data.sutures_placed
                                  ? "Yes"
                                  : "No"
                              }
                              fieldKey="phase2_data.sutures_placed"
                            />
                          )}
                          {procedure.phase2_data.hemostasis_achieved !==
                            undefined && (
                            <InfoRow
                              icon="water"
                              label="Hemostasis Achieved"
                              value={
                                procedure.phase2_data.hemostasis_achieved
                                  ? "Yes"
                                  : "No"
                              }
                              fieldKey="phase2_data.hemostasis_achieved"
                            />
                          )}

                          {/* Post Surgical Radiographs - IOPA Thumbnails */}
                          {procedure.phase2_data.iopa_files &&
                            procedure.phase2_data.iopa_files.length > 0 && (
                              <View
                                style={{ marginTop: 12, marginBottom: 8 }}
                                data-testid="iopa-files-section"
                              >
                                <Text
                                  style={{
                                    fontSize: 14,
                                    fontWeight: "700",
                                    color: THEME.colors.primary,
                                    marginBottom: 10,
                                  }}
                                >
                                  {procedure.phase2_data.iopa_files.length === 1
                                    ? "Post Surgical Radiograph"
                                    : "Post Surgical Radiographs"}{" "}
                                  - IOPA
                                </Text>
                                {procedure.phase2_data.iopa_files.map(
                                  (f: any, idx: number) => {
                                    const baseUrl = api.defaults.baseURL || "";
                                    const fileUrl = `${baseUrl}/uploads/${f.filename}?token=${authToken}`;
                                    const isImage =
                                      f.filename?.match(/\.(png|jpg|jpeg)$/i);
                                    return (
                                      <View
                                        key={idx}
                                        style={{
                                          flexDirection: "row",
                                          alignItems: "center",
                                          marginBottom: 10,
                                          gap: 10,
                                          backgroundColor: THEME.colors.primaryLight,
                                          padding: 8,
                                          borderRadius: 10,
                                        }}
                                        data-testid={`iopa-thumb-${idx}`}
                                      >
                                        {isImage ? (
                                          <Image
                                            source={{ uri: fileUrl }}
                                            style={{
                                              width: 60,
                                              height: 60,
                                              borderRadius: 8,
                                              borderWidth: 1,
                                              borderColor: THEME.colors.primaryMuted,
                                            }}
                                            resizeMode="cover"
                                          />
                                        ) : (
                                          <View
                                            style={{
                                              width: 60,
                                              height: 60,
                                              borderRadius: 8,
                                              backgroundColor: THEME.colors.primaryBorder,
                                              alignItems: "center",
                                              justifyContent: "center",
                                            }}
                                          >
                                            <Ionicons
                                              name="document-attach"
                                              size={28}
                                              color={THEME.colors.primary}
                                            />
                                          </View>
                                        )}
                                        <View style={{ flex: 1 }}>
                                          <Text
                                            style={{
                                              fontSize: 13,
                                              fontWeight: "700",
                                              color: THEME.colors.text,
                                            }}
                                          >
                                            {f.tooth_label
                                              ? f.tooth_label.startsWith(
                                                  "Implant",
                                                )
                                                ? f.tooth_label
                                                : `Implant ${f.tooth_label}`
                                              : `Implant ${idx + 1}`}
                                          </Text>
                                          <Text
                                            style={{
                                              fontSize: 12,
                                              color: THEME.colors.textMuted,
                                            }}
                                            numberOfLines={1}
                                          >
                                            {f.original_name}
                                          </Text>
                                        </View>
                                        <TouchableOpacity accessibilityRole="button"
                                          style={{
                                            backgroundColor: THEME.colors.success,
                                            borderRadius: 8,
                                            paddingVertical: 6,
                                            paddingHorizontal: 12,
                                            flexDirection: "row",
                                            alignItems: "center",
                                            gap: 4,
                                          }}
                                          onPress={async () => {
                                            // Thumbnail above uses the (possibly stale) authToken —
                                            // fine for a best-effort preview. The View tap mints a
                                            // fresh scoped token so opening the full file doesn't
                                            // depend on how long ago the screen loaded.
                                            try {
                                              const freshUrl =
                                                await mintFileToken(f.filename);
                                              await openDocument(
                                                freshUrl,
                                                f.filename,
                                              );
                                            } catch {
                                              notify(
                                                "Error",
                                                "Could not open file",
                                              );
                                            }
                                          }}
                                          data-testid={`view-iopa-detail-${idx}`}
                                        >
                                          <Ionicons
                                            name="open-outline"
                                            size={14}
                                            color={THEME.colors.textInverse}
                                          />
                                          <Text
                                            style={{
                                              color: THEME.colors.textInverse,
                                              fontSize: 12,
                                              fontWeight: "700",
                                            }}
                                          >
                                            View
                                          </Text>
                                        </TouchableOpacity>
                                      </View>
                                    );
                                  },
                                )}
                              </View>
                            )}

                          {/* OPG Thumbnail */}
                          {procedure.phase2_data.opg_file &&
                            procedure.phase2_data.opg_file.filename && (
                              <View
                                style={{ marginTop: 8, marginBottom: 8 }}
                                data-testid="opg-file-section"
                              >
                                <Text
                                  style={{
                                    fontSize: 14,
                                    fontWeight: "700",
                                    color: THEME.colors.primary,
                                    marginBottom: 10,
                                  }}
                                >
                                  OPG Radiograph
                                </Text>
                                {(() => {
                                  const baseUrl = api.defaults.baseURL || "";
                                  const fileUrl = `${baseUrl}/uploads/${procedure.phase2_data.opg_file.filename}?token=${authToken}`;
                                  const isImage =
                                    procedure.phase2_data.opg_file.filename?.match(
                                      /\.(png|jpg|jpeg)$/i,
                                    );
                                  return (
                                    <View
                                      style={{
                                        flexDirection: "row",
                                        alignItems: "center",
                                        gap: 10,
                                        backgroundColor: THEME.colors.primaryLight,
                                        padding: 10,
                                        borderRadius: 10,
                                      }}
                                      data-testid="opg-thumb"
                                    >
                                      {isImage ? (
                                        <Image
                                          source={{ uri: fileUrl }}
                                          style={{
                                            width: 70,
                                            height: 70,
                                            borderRadius: 8,
                                            borderWidth: 1,
                                            borderColor: THEME.colors.primaryMuted,
                                          }}
                                          resizeMode="cover"
                                        />
                                      ) : (
                                        <View
                                          style={{
                                            width: 70,
                                            height: 70,
                                            borderRadius: 8,
                                            backgroundColor: THEME.colors.primaryBorder,
                                            alignItems: "center",
                                            justifyContent: "center",
                                          }}
                                        >
                                          <Ionicons
                                            name="document-attach"
                                            size={32}
                                            color={THEME.colors.primary}
                                          />
                                        </View>
                                      )}
                                      <View style={{ flex: 1 }}>
                                        <Text
                                          style={{
                                            fontSize: 13,
                                            fontWeight: "700",
                                            color: THEME.colors.text,
                                          }}
                                        >
                                          OPG
                                        </Text>
                                        <Text
                                          style={{
                                            fontSize: 12,
                                            color: THEME.colors.textMuted,
                                          }}
                                          numberOfLines={1}
                                        >
                                          {
                                            procedure.phase2_data.opg_file
                                              .original_name
                                          }
                                        </Text>
                                      </View>
                                      <TouchableOpacity accessibilityRole="button"
                                        style={{
                                          backgroundColor: THEME.colors.success,
                                          borderRadius: 8,
                                          paddingVertical: 8,
                                          paddingHorizontal: 14,
                                          flexDirection: "row",
                                          alignItems: "center",
                                          gap: 4,
                                        }}
                                        onPress={async () => {
                                          try {
                                            const freshUrl =
                                              await mintFileToken(
                                                procedure.phase2_data.opg_file
                                                  .filename,
                                              );
                                            await openDocument(
                                              freshUrl,
                                              procedure.phase2_data.opg_file
                                                .filename,
                                            );
                                          } catch {
                                            notify(
                                              "Error",
                                              "Could not open file",
                                            );
                                          }
                                        }}
                                        data-testid="view-opg-detail"
                                      >
                                        <Ionicons
                                          name="open-outline"
                                          size={14}
                                          color={THEME.colors.textInverse}
                                        />
                                        <Text
                                          style={{
                                            color: THEME.colors.textInverse,
                                            fontSize: 12,
                                            fontWeight: "700",
                                          }}
                                        >
                                          View
                                        </Text>
                                      </TouchableOpacity>
                                    </View>
                                  );
                                })()}
                              </View>
                            )}
                        </View>

                        {/* Post-Operative Checklist */}
                        {procedure.phase2_data.post_op_checklist &&
                          Object.keys(procedure.phase2_data.post_op_checklist)
                            .length > 0 && (
                            <View style={{ marginBottom: 16 }}>
                              <Text
                                style={{
                                  fontSize: 14,
                                  fontWeight: "700",
                                  color: THEME.colors.primary,
                                  marginBottom: 8,
                                }}
                              >
                                Post-Operative Checklist
                              </Text>
                              {Object.entries(
                                procedure.phase2_data.post_op_checklist,
                              ).map(([key, val]) => (
                                <View
                                  key={key}
                                  style={{
                                    flexDirection: "row",
                                    alignItems: "center",
                                    paddingVertical: 6,
                                    borderBottomWidth: 1,
                                    borderBottomColor: THEME.colors.borderLight,
                                  }}
                                >
                                  <Ionicons
                                    name={val ? "checkbox" : "square-outline"}
                                    size={20}
                                    color={val ? THEME.colors.success : THEME.colors.textMuted}
                                  />
                                  <Text
                                    style={{
                                      marginLeft: 10,
                                      fontSize: 13,
                                      color: THEME.colors.text,
                                      textTransform: "capitalize",
                                    }}
                                  >
                                    {key.replace(/_/g, " ")}
                                  </Text>
                                </View>
                              ))}
                            </View>
                          )}

                    {/* Prescription (Rx) — faculty review/correct & sign during Phase 2;
                        creator/nurse can download the signed PDF once approved. Placed after
                        the Post-Operative Checklist, matching the order of the Phase 2 form. */}
                    {(!!procedure.prescription?.drugs?.length ||
                      procedure.status === "pending_phase2") && (
                      <View>
                        <PrescriptionEditor
                          procedure={procedure}
                          onChanged={loadProcedure}
                        />
                      </View>
                    )}

                        {/* Notes & Remarks */}
                        {(procedure.phase2_student_notes ||
                          procedure.phase2_remark) && (
                          <View
                            style={{
                              marginBottom: 8,
                              backgroundColor: THEME.colors.surfaceSubtle,
                              borderRadius: 8,
                              padding: 12,
                            }}
                          >
                            <Text
                              style={{
                                fontSize: 14,
                                fontWeight: "700",
                                color: THEME.colors.primary,
                                marginBottom: 8,
                              }}
                            >
                              {appRole(procedure.created_by_role) === "student"
                                ? term("Student's Notes")
                                : "Operator's Notes"}
                            </Text>
                            <Text
                              style={{
                                fontSize: 14,
                                color: THEME.colors.text,
                                lineHeight: 20,
                              }}
                            >
                              {procedure.phase2_student_notes ||
                                procedure.phase2_remark}
                            </Text>
                          </View>
                        )}
                        {procedure.phase2_supervisor_notes && (
                          <View
                            style={{
                              marginBottom: 8,
                              backgroundColor: THEME.colors.purpleLight,
                              borderRadius: 8,
                              padding: 12,
                            }}
                          >
                            <Text
                              style={{
                                fontSize: 14,
                                fontWeight: "700",
                                color: THEME.colors.purple,
                                marginBottom: 8,
                              }}
                            >
                              {term("Remarks by Supervising Faculty")}
                            </Text>
                            <Text
                              style={{
                                fontSize: 14,
                                color: THEME.colors.text,
                                lineHeight: 20,
                              }}
                            >
                              {procedure.phase2_supervisor_notes}
                            </Text>
                          </View>
                        )}
                        {procedure.phase2_incharge_notes && (
                          <View
                            style={{
                              marginBottom: 8,
                              backgroundColor: THEME.colors.successLight,
                              borderRadius: 8,
                              padding: 12,
                            }}
                          >
                            <Text
                              style={{
                                fontSize: 14,
                                fontWeight: "700",
                                color: THEME.colors.success,
                                marginBottom: 8,
                              }}
                            >
                              {term("Remarks by Implant In-Charge")}
                            </Text>
                            <Text
                              style={{
                                fontSize: 14,
                                color: THEME.colors.text,
                                lineHeight: 20,
                              }}
                            >
                              {procedure.phase2_incharge_notes}
                            </Text>
                          </View>
                        )}
                        {/* Patient Photograph section — Phase 2, last as at the end of the Phase 2 form */}
                        {user?.role !== "nurse" && photoPhaseVisible(procedure.status, 2) && (
                          <PatientPhotographSection procedureId={String(id)} phase={2} embedded onChanged={() => loadProcedure()} />
                        )}
                      </View>
                    )}
                  </>
                );
              })()}

            {/* AI Surgical Summary — Generate after Phase 2 approval; editable + persisted to PDF */}
            {(() => {
              const phase2Approved = [
                "phase2_approved",
                "pending_stage2_surgical",
                "stage2_surgical_approved",
                "pending_stage2_prosthetic",
                "stage2_prosthetic_step1_approved",
                "pending_final_delivery",
                "completed",
              ].includes(procedure.status);
              if (user?.role === "nurse") return null;
              if (!phase2Approved && !procedure.ai_surgical_notes) return null;
              const hasNotes = !!procedure.ai_surgical_notes;
              const open = aiSurgicalOpen || editingAiSurgical;
              // No summary yet: just a compact button.
              if (!hasNotes) {
                if (!phase2Approved) return null;
                return (
                  <TouchableOpacity accessibilityRole="button"
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      alignSelf: "flex-start",
                      gap: 6,
                      marginHorizontal: 12,
                      marginBottom: 12,
                      borderWidth: 1.5,
                      borderColor: THEME.colors.primary,
                      borderRadius: 20,
                      paddingVertical: 8,
                      paddingHorizontal: 14,
                      backgroundColor: THEME.colors.surface,
                      opacity: aiSurgicalLoading ? 0.6 : 1,
                    }}
                    onPress={async () => {
                      await generateAiSurgicalSummary();
                      setAiSurgicalOpen(true);
                    }}
                    disabled={aiSurgicalLoading}
                    testID="ai-surgical-generate-btn"
                  >
                    {aiSurgicalLoading ? (
                      <ActivityIndicator color={THEME.colors.primary} size="small" />
                    ) : (
                      <Ionicons name="document-text-outline" size={16} color={THEME.colors.primary} />
                    )}
                    <Text style={{ color: THEME.colors.primary, fontSize: 13, fontWeight: "700" }}>
                      {aiSurgicalLoading ? "Generating…" : "Generate Surgical Summary"}
                    </Text>
                  </TouchableOpacity>
                );
              }
              return (
                <View
                  style={[
                    styles.section,
                    { borderLeftWidth: 4, borderLeftColor: THEME.colors.primary, paddingVertical: 12 },
                  ]}
                  testID="ai-surgical-summary-section"
                >
                  <TouchableOpacity accessibilityRole="button"
                    style={{ flexDirection: "row", alignItems: "center", gap: 8 }}
                    onPress={() => setAiSurgicalOpen(!aiSurgicalOpen)}
                    disabled={editingAiSurgical}
                    testID="ai-surgical-toggle"
                  >
                    <Ionicons name="document-text-outline" size={18} color={THEME.colors.primary} />
                    <Text style={{ flex: 1, fontSize: 15, fontWeight: "700", color: THEME.colors.primary }}>
                      Surgical Summary
                    </Text>
                    <Ionicons name={open ? "chevron-up" : "chevron-down"} size={18} color={THEME.colors.textSecondary} />
                  </TouchableOpacity>
                  {open && !editingAiSurgical && (
                    <View style={{ flexDirection: "row", gap: 8, justifyContent: "flex-end", marginTop: 8, marginBottom: 8 }}>
                      <TouchableOpacity accessibilityRole="button" accessibilityLabel="Edit"
                        onPress={() => {
                          setAiSurgicalDraft(procedure.ai_surgical_notes || "");
                          setEditingAiSurgical(true);
                        }}
                        style={{ padding: 6, borderRadius: 8, backgroundColor: THEME.colors.primaryLight }}
                        data-testid="ai-surgical-edit-btn"
                      >
                        <Ionicons name="pencil" size={16} color={THEME.colors.primary} />
                      </TouchableOpacity>
                      <TouchableOpacity accessibilityRole="button" accessibilityLabel="Refresh"
                        onPress={() =>
                          Alert.alert(
                            "Regenerate Summary",
                            "This will replace the current Surgical Summary with a freshly generated one. Edits you have made will be lost. Continue?",
                            [
                              { text: "Cancel", style: "cancel" },
                              { text: "Regenerate", style: "destructive", onPress: generateAiSurgicalSummary },
                            ],
                          )
                        }
                        disabled={aiSurgicalLoading}
                        style={{ padding: 6, borderRadius: 8, backgroundColor: THEME.colors.primaryLight, opacity: aiSurgicalLoading ? 0.5 : 1 }}
                        testID="ai-surgical-regenerate-btn"
                      >
                        {aiSurgicalLoading ? (
                          <ActivityIndicator size="small" color={THEME.colors.primary} />
                        ) : (
                          <Ionicons name="refresh" size={16} color={THEME.colors.primary} />
                        )}
                      </TouchableOpacity>
                    </View>
                  )}
                  {editingAiSurgical && <View style={{ height: 10 }} />}
                  {open && !editingAiSurgical && (
                    <View
                      style={{
                        backgroundColor: THEME.colors.primaryLight,
                        borderRadius: 12,
                        padding: 14,
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 13,
                          color: THEME.colors.textBody,
                          lineHeight: 20,
                        }}
                      >
                        {procedure.ai_surgical_notes}
                      </Text>
                    </View>
                  )}

                  {editingAiSurgical && (
                    <View>
                      <TextInput
                        style={{
                          borderWidth: 1.5,
                          borderColor: THEME.colors.primaryBorder,
                          borderRadius: 10,
                          padding: 12,
                          fontSize: 13,
                          backgroundColor: THEME.colors.surface,
                          minHeight: 160,
                          textAlignVertical: "top",
                          color: THEME.colors.textBody,
                          lineHeight: 20,
                        }}
                        value={aiSurgicalDraft}
                        onChangeText={setAiSurgicalDraft}
                        multiline
                        testID="ai-surgical-edit-input"
                      />
                      <View
                        style={{
                          flexDirection: "row",
                          justifyContent: "flex-end",
                          gap: 10,
                          marginTop: 10,
                        }}
                      >
                        <TouchableOpacity accessibilityRole="button"
                          onPress={() => {
                            setEditingAiSurgical(false);
                            setAiSurgicalDraft("");
                          }}
                          disabled={aiSavingSurgical}
                          style={{
                            paddingVertical: 10,
                            paddingHorizontal: 16,
                            borderRadius: 8,
                            backgroundColor: THEME.colors.surfaceMuted,
                          }}
                          testID="ai-surgical-cancel-btn"
                        >
                          <Text
                            style={{
                              fontSize: 13,
                              fontWeight: "700",
                              color: THEME.colors.textSecondary,
                            }}
                          >
                            Cancel
                          </Text>
                        </TouchableOpacity>
                        <TouchableOpacity accessibilityRole="button"
                          onPress={() =>
                            saveAiSummary("surgical_notes", aiSurgicalDraft)
                          }
                          disabled={aiSavingSurgical}
                          style={{
                            paddingVertical: 10,
                            paddingHorizontal: 16,
                            borderRadius: 8,
                            backgroundColor: THEME.colors.primary,
                            opacity: aiSavingSurgical ? 0.6 : 1,
                          }}
                          testID="ai-surgical-save-btn"
                        >
                          {aiSavingSurgical ? (
                            <ActivityIndicator color={THEME.colors.textInverse} size="small" />
                          ) : (
                            <Text
                              style={{
                                fontSize: 13,
                                fontWeight: "700",
                                color: THEME.colors.textInverse,
                              }}
                            >
                              Save
                            </Text>
                          )}
                        </TouchableOpacity>
                      </View>
                    </View>
                  )}
                </View>
              );
            })()}

            {/* Legacy Phase 2 remark (for older procedures without phase2_data) */}
            {!procedure.phase2_data && procedure.phase2_remark && (
              <View style={styles.section} data-testid="phase2-remark-section">
                <Text accessibilityRole="header" style={styles.sectionTitle}>
                  Phase 2 - Post-Surgical Notes
                </Text>
                <Text style={styles.specText}>{procedure.phase2_remark}</Text>
              </View>
            )}

            {/* ═══════════ PHASE 3: SECOND STAGE SURGICAL - Full Data Display ═══════════ */}
            {user?.role !== "nurse" &&
              (procedure.phase3_data ||
                procedure.stage2_surgical_remark ||
                procedure.phase3_student_notes) &&
              (() => {
                const badge3 = getPhaseBadge("p3", procedure.status);
                const isOpen3 = !collapsedPhases.p3;
                return (
                  <>
                    {/* Phase 3 Accordion Header */}
                    <TouchableOpacity accessibilityRole="button"
                      onPress={() => togglePhase("p3")}
                      activeOpacity={0.7}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        backgroundColor: THEME.colors.surface,
                        paddingVertical: 12,
                        paddingHorizontal: 16,
                        marginHorizontal: 12,
                        marginTop: 4,
                        marginBottom: isOpen3 ? 8 : 10,
                        borderRadius: 14,
                        borderWidth: 1,
                        borderColor: THEME.colors.border,
                        borderLeftWidth: 4,
                        borderLeftColor: THEME.colors.success,
                        shadowColor: THEME.colors.black,
                        shadowOffset: { width: 0, height: 1 },
                        shadowOpacity: 0.04,
                        shadowRadius: 3,
                        elevation: 1,
                      }}
                      testID="phase3-accordion-header"
                      data-testid="phase3-accordion-header"
                    >
                      <View
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: 8,
                          backgroundColor: THEME.colors.successLight,
                          alignItems: "center",
                          justifyContent: "center",
                          marginRight: 12,
                        }}
                      >
                        <Ionicons
                          name="git-branch-outline"
                          size={18}
                          color={THEME.colors.success}
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text
                          style={{
                            fontSize: 14.5,
                            fontWeight: "700",
                            color: THEME.colors.text,
                            letterSpacing: 0.2,
                          }}
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          minimumFontScale={0.8}
                        >
                          Phase 3 — Healing & Second Stage
                        </Text>
                        <Text
                          style={{
                            fontSize: 12,
                            color: THEME.colors.textMuted,
                            marginTop: 2,
                          }}
                          numberOfLines={1}
                        >
                          {procedure.phase3_data?.implants?.length > 0
                            ? `${procedure.phase3_data.implants.length} implant(s) evaluated`
                            : "Healing & Second Stage Surgery"}
                        </Text>
                      </View>
                      <View
                        style={{
                          backgroundColor: badge3.bg,
                          paddingHorizontal: 8,
                          paddingVertical: 3,
                          borderRadius: 6,
                          marginRight: 8,
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 12,
                            fontWeight: "700",
                            color: badge3.color,
                          }}
                        >
                          {badge3.label}
                        </Text>
                      </View>
                      <Ionicons
                        name={isOpen3 ? "chevron-up" : "chevron-down"}
                        size={18}
                        color={THEME.colors.textMuted}
                      />
                    </TouchableOpacity>

                    {/* Phase 3 Content */}
                    {isOpen3 && (
                      <View
                        style={[
                          styles.section,
                          {
                            borderLeftWidth: 4,
                            borderLeftColor: THEME.colors.success,
                            marginTop: 0,
                            marginBottom: 16,
                            padding: 18,
                            backgroundColor: THEME.colors.surface,
                          },
                        ]}
                        testID="phase3-full-data-section"
                        data-testid="phase3-full-data-section"
                        onLayout={(e) => {
                          phaseAnchors.current["p3"] = e.nativeEvent.layout.y;
                        }}
                      >
                        <View
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            gap: 8,
                            marginBottom: 8,
                          }}
                        >
                          <Ionicons
                            name="git-branch"
                            size={22}
                            color={THEME.colors.success}
                          />
                          <Text accessibilityRole="header"
                            style={[
                              styles.sectionTitle,
                              {
                                marginBottom: 0,
                                color: THEME.colors.success,
                                fontSize: 17,
                                flex: 1,
                              },
                            ]}
                          >
                            Phase 3 — Healing and Second Stage Surgery
                          </Text>
                        </View>
                          {/* iter-358: One-tap prosthodontist hand-off report — reads the
                        per-implant Phase-3 HA config + Phase-2 implant specs +
                        ISQs + IOPAs and generates a printable A4 summary. */}
                          {procedure.phase3_data && (
                            <View style={{ flexDirection: "row", gap: 8, marginBottom: 12, justifyContent: "flex-end" }} testID="phase3-handoff-actions">
                              <TouchableOpacity accessibilityRole="button"
                                onPress={async () => {
                                  try {
                                    await generatePhase3HandoffPDF(procedure);
                                  } catch {
                                    /* error already surfaced by helper */
                                  }
                                }}
                                style={{
                                  flexDirection: "row",
                                  alignItems: "center",
                                  gap: 4,
                                  backgroundColor: THEME.colors.teal,
                                  paddingHorizontal: 12,
                                  minHeight: 40,
                                  borderRadius: 8,
                                }}
                                testID="phase3-handoff-download"
                                data-testid="phase3-handoff-download"
                              >
                                <Ionicons
                                  name="download"
                                  size={13}
                                  color={THEME.colors.textInverse}
                                />
                                <Text
                                  style={{
                                    color: THEME.colors.textInverse,
                                    fontSize: 12,
                                    fontWeight: "700",
                                    letterSpacing: 0.3,
                                  }}
                                >
                                  Hand-off PDF
                                </Text>
                              </TouchableOpacity>
                              <TouchableOpacity accessibilityRole="button"
                                onPress={async () => {
                                  try {
                                    await printPhase3HandoffPDF(procedure);
                                  } catch {
                                    /* helper already logs */
                                  }
                                }}
                                style={{
                                  flexDirection: "row",
                                  alignItems: "center",
                                  gap: 4,
                                  backgroundColor: THEME.colors.surface,
                                  borderColor: THEME.colors.teal,
                                  borderWidth: 1,
                                  paddingHorizontal: 12,
                                  minHeight: 40,
                                  borderRadius: 8,
                                }}
                                testID="phase3-handoff-print"
                                data-testid="phase3-handoff-print"
                              >
                                <Ionicons
                                  name="print"
                                  size={13}
                                  color={THEME.colors.teal}
                                />
                                <Text
                                  style={{
                                    color: THEME.colors.teal,
                                    fontSize: 12,
                                    fontWeight: "700",
                                    letterSpacing: 0.3,
                                  }}
                                >
                                  Print
                                </Text>
                              </TouchableOpacity>
                            </View>
                          )}

                        {/* iter-Jun-2026 (v13, Chunk D, Ask 4): Immediate Prosthesis Done
                      summary — when Phase 2 recorded Immediate Loading for any implant,
                      surface both the Prosthesis Type (Fixed/Removable) AND the
                      Prosthetic Plan carried over from Phase 1 / Phase 2. */}
                        {(() => {
                          const plan = composePhase1Plan(procedure);
                          const prov = provisionalStages(procedure);
                          const done = immediateLoadingDone(procedure);
                          if (!plan && !prov.planned && !prov.delivered && !prov.reevaluated) return null;
                          const Row = ({ label, value, testID }: { label: string; value: string; testID: string }) => (
                            <Text style={{ marginTop: 3, fontSize: 12.5, color: THEME.colors.success }} testID={testID}>
                              <Text style={{ fontWeight: "700" }}>{label}:</Text> {value}
                            </Text>
                          );
                          return (
                            <View
                              style={{
                                marginBottom: 14,
                                padding: 10,
                                borderRadius: 8,
                                backgroundColor: THEME.colors.successLight,
                                borderLeftWidth: 3,
                                borderLeftColor: THEME.colors.success,
                              }}
                              testID="phase3-immediate-prosthesis-summary"
                              data-testid="phase3-immediate-prosthesis-summary"
                            >
                              <Text style={{ fontSize: 13, fontWeight: "800", color: THEME.colors.successDark, marginBottom: 2 }}>
                                {done ? "Immediate Prosthesis Done" : "Prosthetic Plan & Provisional"}
                              </Text>
                              <Row label="Final Prosthetic Plan (Phase 1)" value={plan || "— (not recorded)"} testID="p3-sum-final-plan" />
                              {!!(prov.planned || prov.delivered || prov.reevaluated) && (
                                <Text style={{ marginTop: 8, fontSize: 12, fontWeight: "800", color: THEME.colors.successDark, textTransform: "uppercase", letterSpacing: 0.4 }}>
                                  Provisional Prosthesis
                                </Text>
                              )}
                              {!!prov.planned && <Row label="Planned (Phase 1)" value={prov.planned} testID="p3-sum-prov-planned" />}
                              {!!prov.delivered && <Row label="Delivered (Phase 2)" value={prov.delivered} testID="p3-sum-prov-delivered" />}
                              {!!prov.reevaluated && <Row label="Phase 3 re-evaluation" value={prov.reevaluated} testID="p3-sum-prov-phase3" />}
                            </View>
                          );
                        })()}

                        {/* Phase 3 Checklist Items */}
                        {procedure.phase3_data?.checklist_items &&
                          Object.keys(procedure.phase3_data.checklist_items)
                            .length > 0 && (
                            <View style={{ marginBottom: 16 }}>
                              <Text
                                style={{
                                  fontSize: 14,
                                  fontWeight: "700",
                                  color: THEME.colors.success,
                                  marginBottom: 8,
                                }}
                              >
                                Checklist
                              </Text>
                              {Object.entries(
                                procedure.phase3_data.checklist_items,
                              ).map(([key, val]) => (
                                <View
                                  key={key}
                                  style={{
                                    flexDirection: "row",
                                    alignItems: "center",
                                    paddingVertical: 6,
                                    borderBottomWidth: 1,
                                    borderBottomColor: THEME.colors.borderLight,
                                  }}
                                >
                                  <Ionicons
                                    name={val ? "checkbox" : "square-outline"}
                                    size={20}
                                    color={val ? THEME.colors.success : THEME.colors.textMuted}
                                  />
                                  <Text
                                    style={{
                                      marginLeft: 10,
                                      fontSize: 13,
                                      color: THEME.colors.text,
                                      textTransform: "capitalize",
                                    }}
                                  >
                                    {key.replace(/_/g, " ")}
                                  </Text>
                                </View>
                              ))}
                            </View>
                          )}

                        {/* ISQ & Healing Abutment.
                iter-210: per user request, filter out blank entries from the
                ISQ + Healing-Abutment arrays so we don't render dangling "—"
                rows. If both arrays end up empty after filtering, render the
                Measurements section header with a single "NA" line so the
                section still appears in the readback (option (a) — keeps
                visual structure). */}
                        {(() => {
                          const isqRaw = procedure.phase3_data?.isq_value;
                          const haRaw =
                            procedure.phase3_data?.healing_abutment_height;
                          const haCfg =
                            procedure.phase3_data
                              ?.phase3_healing_abutment_config;
                          if (
                            !isqRaw &&
                            !haRaw &&
                            !(Array.isArray(haCfg) && haCfg.length > 0)
                          )
                            return null;

                          const nonEmpty = (v: any) =>
                            v !== undefined &&
                            v !== null &&
                            String(v).trim() !== "";

                          const isqArr: string[] = Array.isArray(isqRaw)
                            ? isqRaw.filter(nonEmpty)
                            : nonEmpty(isqRaw)
                              ? [isqRaw]
                              : [];
                          const haArr: string[] = Array.isArray(haRaw)
                            ? haRaw.filter(nonEmpty)
                            : nonEmpty(haRaw)
                              ? [haRaw]
                              : [];

                          const isArrISQ = Array.isArray(isqRaw);
                          const isArrHA = Array.isArray(haRaw);

                          const usePerImplantHa =
                            Array.isArray(haCfg) && haCfg.length > 0;
                          const hasAnything =
                            isqArr.length > 0 ||
                            haArr.length > 0 ||
                            usePerImplantHa;
                          const plans =
                            procedure.implant_plans || procedure.implants || [];
                          const _fdi = (i: number) => {
                            const p = plans[i] || {};
                            const t = p.tooth_number || p.tooth || p.position;
                            return t ? `Implant ${t}` : "Implant —";
                          };

                          return (
                            <View
                              style={{ marginBottom: 16 }}
                              testID="phase3-measurements-section"
                            >
                              <Text
                                style={{
                                  fontSize: 14,
                                  fontWeight: "700",
                                  color: THEME.colors.success,
                                  marginBottom: 8,
                                }}
                              >
                                Measurements
                              </Text>

                              {!hasAnything && (
                                <View
                                  style={{ paddingVertical: 8 }}
                                  testID="phase3-measurements-na"
                                >
                                  <Text
                                    style={{
                                      fontSize: 13,
                                      color: THEME.colors.textMuted,
                                      fontStyle: "italic",
                                    }}
                                  >
                                    NA
                                  </Text>
                                </View>
                              )}

                              {isqArr.length > 0 &&
                                (isArrISQ ? (
                                  <View
                                    style={{
                                      backgroundColor: THEME.colors.successLight,
                                      borderRadius: 8,
                                      padding: 10,
                                      marginBottom: 8,
                                      borderWidth: 1,
                                      borderColor: THEME.colors.successBorder,
                                    }}
                                  >
                                    <Text
                                      style={{
                                        fontSize: 13,
                                        fontWeight: "700",
                                        color: THEME.colors.success,
                                        marginBottom: 6,
                                      }}
                                    >
                                      ISQ Values
                                    </Text>
                                    {(isqRaw as any[]).map(
                                      (val: any, idx: number) => {
                                        if (!nonEmpty(val)) return null;
                                        return (
                                          <View
                                            key={idx}
                                            style={{
                                              flexDirection: "row",
                                              alignItems: "center",
                                              gap: 8,
                                              marginBottom: 4,
                                            }}
                                          >
                                            <Text
                                              style={{
                                                fontSize: 12,
                                                fontWeight: "600",
                                                color: THEME.colors.successDark,
                                                flex: 1,
                                              }}
                                            >
                                              {_fdi(idx)}
                                            </Text>
                                            <Text
                                              style={{
                                                fontSize: 16,
                                                fontWeight: "700",
                                                color: THEME.colors.success,
                                              }}
                                            >
                                              {val}
                                            </Text>
                                          </View>
                                        );
                                      },
                                    )}
                                  </View>
                                ) : (
                                  <InfoRow
                                    icon="speedometer"
                                    label="ISQ Value"
                                    value={String(isqRaw)}
                                  />
                                ))}

                              {/* iter-361: Per-implant Phase 3 Healing Abutment Configuration.
                            Reads `phase3_healing_abutment_config[]` when present (the
                            new iter-357 per-implant flow) so a Customised description
                            also appears here — not only the mm cuff height. */}
                              {usePerImplantHa ? (
                                <View
                                  style={{ marginBottom: 4 }}
                                  data-testid="phase3-per-implant-ha"
                                >
                                  <Text
                                    style={{
                                      fontSize: 13,
                                      fontWeight: "700",
                                      color: THEME.colors.textBody,
                                      marginBottom: 6,
                                    }}
                                  >
                                    Healing Abutment Configuration (per implant)
                                  </Text>
                                  {haCfg.map((cfg: any, idx: number) => {
                                    // iter-Jun-2026 (v13, Chunk D, Ask 5): skip Immediate-
                                    // Loaded implants — Healing Abutment n/a.
                                    if (
                                      cfg?.phase2_component ===
                                      "Immediate Loading Done"
                                    )
                                      return null;
                                    const changed =
                                      cfg.mode === "standard" &&
                                      cfg.phase2_cuff_height_mm &&
                                      cfg.cuff_height_mm &&
                                      String(cfg.phase2_cuff_height_mm) !==
                                        String(cfg.cuff_height_mm);
                                    const isCustom = cfg.mode === "customised";
                                    const chipBg = isCustom
                                      ? THEME.colors.purpleLight
                                      : THEME.colors.tealLight;
                                    const chipColor = isCustom
                                      ? THEME.colors.purple
                                      : THEME.colors.teal;
                                    return (
                                      <View
                                        key={idx}
                                        style={{
                                          borderWidth: 1,
                                          borderColor: THEME.colors.border,
                                          borderRadius: 8,
                                          backgroundColor: THEME.colors.surfaceSubtle,
                                          padding: 10,
                                          marginBottom: 8,
                                        }}
                                        data-testid={`phase3-ha-card-${idx}`}
                                      >
                                        <View
                                          style={{
                                            flexDirection: "row",
                                            alignItems: "center",
                                            flexWrap: "wrap",
                                            gap: 6,
                                          }}
                                        >
                                          <Text
                                            style={{
                                              fontSize: 13,
                                              fontWeight: "800",
                                              color: THEME.colors.text,
                                            }}
                                          >
                                            {_fdi(idx)}
                                          </Text>
                                          <View
                                            style={{
                                              backgroundColor: chipBg,
                                              borderColor: chipColor,
                                              borderWidth: 1,
                                              paddingHorizontal: 8,
                                              paddingVertical: 2,
                                              borderRadius: 999,
                                            }}
                                          >
                                            <Text
                                              style={{
                                                fontSize: 12,
                                                fontWeight: "700",
                                                color: chipColor,
                                                letterSpacing: 0.3,
                                                textTransform: "uppercase",
                                              }}
                                            >
                                              {isCustom
                                                ? "Customised"
                                                : "Standard cuff height"}
                                            </Text>
                                          </View>
                                          {cfg.phase2_component && (
                                            <Text
                                              style={{
                                                fontSize: 12,
                                                color: THEME.colors.textMuted,
                                                fontStyle: "italic",
                                              }}
                                            >
                                              Phase 2: {cfg.phase2_component}
                                            </Text>
                                          )}
                                        </View>
                                        {cfg.mode === "standard" &&
                                          cfg.cuff_height_mm && (
                                            <Text
                                              style={{
                                                marginTop: 4,
                                                fontSize: 12.5,
                                                color: THEME.colors.textBody,
                                              }}
                                            >
                                              Cuff height:{" "}
                                              <Text
                                                style={{
                                                  fontWeight: "700",
                                                  color: THEME.colors.teal,
                                                }}
                                              >
                                                {cfg.cuff_height_mm} mm
                                              </Text>
                                              {changed && (
                                                <Text
                                                  style={{
                                                    color: THEME.colors.warning,
                                                    fontStyle: "italic",
                                                  }}
                                                >
                                                  {"  "}(was{" "}
                                                  {cfg.phase2_cuff_height_mm} mm
                                                  in Phase 2)
                                                </Text>
                                              )}
                                            </Text>
                                          )}
                                        {isCustom && cfg.customised_details && (
                                          <View
                                            style={{
                                              marginTop: 6,
                                              backgroundColor: THEME.colors.surface,
                                              borderLeftWidth: 3,
                                              borderLeftColor: THEME.colors.purple,
                                              padding: 8,
                                              borderRadius: 4,
                                            }}
                                          >
                                            <Text
                                              style={{
                                                fontSize: 12,
                                                fontWeight: "700",
                                                color: THEME.colors.purple,
                                                marginBottom: 2,
                                                letterSpacing: 0.3,
                                                textTransform: "uppercase",
                                              }}
                                            >
                                              Customised healing abutment
                                            </Text>
                                            <Text
                                              style={{
                                                fontSize: 12.5,
                                                color: THEME.colors.text,
                                                lineHeight: 18,
                                              }}
                                            >
                                              {cfg.customised_details}
                                            </Text>
                                          </View>
                                        )}
                                      </View>
                                    );
                                  })}
                                </View>
                              ) : (
                                haArr.length > 0 &&
                                (isArrHA ? (
                                  (haRaw as any[]).map(
                                    (val: any, idx: number) => {
                                      if (!nonEmpty(val)) return null;
                                      return (
                                        <InfoRow
                                          key={idx}
                                          icon="resize"
                                          label={`Healing Abutment Height (Implant ${idx + 1})`}
                                          value={`${val} mm`}
                                        />
                                      );
                                    },
                                  )
                                ) : (
                                  <InfoRow
                                    icon="resize"
                                    label="Healing Abutment Height"
                                    value={`${haRaw} mm`}
                                  />
                                ))
                              )}
                            </View>
                          );
                        })()}

                        {/* Phase 3 IOPA Radiograph Thumbnails */}
                        {procedure.phase3_data?.iopa_files &&
                          procedure.phase3_data.iopa_files.length > 0 && (
                            <View
                              style={{ marginBottom: 16 }}
                              data-testid="phase3-iopa-section"
                            >
                              <Text
                                style={{
                                  fontSize: 14,
                                  fontWeight: "700",
                                  color: THEME.colors.primary,
                                  marginBottom: 10,
                                }}
                              >
                                IOPA Radiographs
                              </Text>
                              {procedure.phase3_data.iopa_files.map(
                                (f: any, idx: number) => {
                                  const baseUrl = api.defaults.baseURL || "";
                                  const fileUrl = `${baseUrl}/uploads/${f.filename}?token=${authToken}`;
                                  const isImage =
                                    f.filename?.match(/\.(png|jpg|jpeg)$/i);
                                  return (
                                    <View
                                      key={idx}
                                      style={{
                                        flexDirection: "row",
                                        alignItems: "center",
                                        marginBottom: 10,
                                        gap: 10,
                                        backgroundColor: THEME.colors.primaryLight,
                                        padding: 8,
                                        borderRadius: 10,
                                      }}
                                      data-testid={`p3-iopa-thumb-${idx}`}
                                    >
                                      {isImage ? (
                                        <Image
                                          source={{ uri: fileUrl }}
                                          style={{
                                            width: 60,
                                            height: 60,
                                            borderRadius: 8,
                                            borderWidth: 1,
                                            borderColor: THEME.colors.primaryMuted,
                                          }}
                                          resizeMode="cover"
                                        />
                                      ) : (
                                        <View
                                          style={{
                                            width: 60,
                                            height: 60,
                                            borderRadius: 8,
                                            backgroundColor: THEME.colors.primaryBorder,
                                            alignItems: "center",
                                            justifyContent: "center",
                                          }}
                                        >
                                          <Ionicons
                                            name="document-attach"
                                            size={28}
                                            color={THEME.colors.primary}
                                          />
                                        </View>
                                      )}
                                      <View style={{ flex: 1 }}>
                                        <Text
                                          style={{
                                            fontSize: 13,
                                            fontWeight: "700",
                                            color: THEME.colors.text,
                                          }}
                                        >
                                          {f.tooth_label
                                            ? f.tooth_label.startsWith(
                                                "Implant",
                                              )
                                              ? f.tooth_label
                                              : `Implant ${f.tooth_label}`
                                            : `Implant ${idx + 1}`}
                                        </Text>
                                        <Text
                                          style={{
                                            fontSize: 12,
                                            color: THEME.colors.textMuted,
                                          }}
                                          numberOfLines={1}
                                        >
                                          {f.original_name}
                                        </Text>
                                      </View>
                                      <TouchableOpacity accessibilityRole="button"
                                        style={{
                                          backgroundColor: THEME.colors.success,
                                          borderRadius: 8,
                                          paddingVertical: 6,
                                          paddingHorizontal: 12,
                                          flexDirection: "row",
                                          alignItems: "center",
                                          gap: 4,
                                        }}
                                        onPress={async () => {
                                          try {
                                            const freshUrl =
                                              await mintFileToken(f.filename);
                                            await openDocument(
                                              freshUrl,
                                              f.filename,
                                            );
                                          } catch {
                                            notify(
                                              "Error",
                                              "Could not open file",
                                            );
                                          }
                                        }}
                                        data-testid={`p3-view-iopa-detail-${idx}`}
                                      >
                                        <Ionicons
                                          name="open-outline"
                                          size={14}
                                          color={THEME.colors.textInverse}
                                        />
                                        <Text
                                          style={{
                                            color: THEME.colors.textInverse,
                                            fontSize: 12,
                                            fontWeight: "700",
                                          }}
                                        >
                                          View
                                        </Text>
                                      </TouchableOpacity>
                                    </View>
                                  );
                                },
                              )}
                            </View>
                          )}

                        {user?.role !== "nurse" && photoPhaseVisible(procedure.status, 3) && (
                          <Phase3TorqueCard procedureId={String(id)} style={{ marginHorizontal: 0, marginBottom: 8 }} onSaved={torqueSaved} />
                        )}
                        {user?.role !== "nurse" && photoPhaseVisible(procedure.status, 3) && (
                          <TorqueWarningsCard procedureId={String(id)} context="phase3_second_stage" refreshKey={torqueVersion} style={{ marginHorizontal: 0, marginBottom: 8 }} />
                        )}

                        {/* Notes & Remarks */}
                        {(procedure.phase3_student_notes ||
                          procedure.stage2_surgical_remark) && (
                          <View
                            style={{
                              marginBottom: 8,
                              backgroundColor: THEME.colors.successLight,
                              borderRadius: 8,
                              padding: 12,
                            }}
                          >
                            <Text
                              style={{
                                fontSize: 14,
                                fontWeight: "700",
                                color: THEME.colors.success,
                                marginBottom: 8,
                              }}
                            >
                              {appRole(procedure.created_by_role) === "student"
                                ? term("Student's Notes")
                                : "Operator's Notes"}
                            </Text>
                            <Text
                              style={{
                                fontSize: 14,
                                color: THEME.colors.text,
                                lineHeight: 20,
                              }}
                            >
                              {procedure.phase3_student_notes ||
                                procedure.stage2_surgical_remark}
                            </Text>
                          </View>
                        )}
                        {procedure.phase3_supervisor_notes && (
                          <View
                            style={{
                              marginBottom: 8,
                              backgroundColor: THEME.colors.purpleLight,
                              borderRadius: 8,
                              padding: 12,
                            }}
                          >
                            <Text
                              style={{
                                fontSize: 14,
                                fontWeight: "700",
                                color: THEME.colors.purple,
                                marginBottom: 8,
                              }}
                            >
                              {term("Remarks by Supervising Faculty")}
                            </Text>
                            <Text
                              style={{
                                fontSize: 14,
                                color: THEME.colors.text,
                                lineHeight: 20,
                              }}
                            >
                              {procedure.phase3_supervisor_notes}
                            </Text>
                          </View>
                        )}
                        {procedure.phase3_incharge_notes && (
                          <View
                            style={{
                              marginBottom: 8,
                              backgroundColor: THEME.colors.successLight,
                              borderRadius: 8,
                              padding: 12,
                            }}
                          >
                            <Text
                              style={{
                                fontSize: 14,
                                fontWeight: "700",
                                color: THEME.colors.success,
                                marginBottom: 8,
                              }}
                            >
                              {term("Remarks by Implant In-Charge")}
                            </Text>
                            <Text
                              style={{
                                fontSize: 14,
                                color: THEME.colors.text,
                                lineHeight: 20,
                              }}
                            >
                              {procedure.phase3_incharge_notes}
                            </Text>
                          </View>
                        )}
                        {/* Patient Photograph section — Phase 3, last as at the end of the Phase 3 form */}
                        {user?.role !== "nurse" && photoPhaseVisible(procedure.status, 3) && (
                          <PatientPhotographSection procedureId={String(id)} phase={3} embedded onChanged={() => loadProcedure()} />
                        )}
                      </View>
                    )}

                    {/* ═══════════ SMART PROSTHETIC PLANNER ═══════════ */}
                    {[
                      "stage2_surgical_approved",
                      "pending_stage2_prosthetic",
                      "completed",
                    ].includes(procedure.status) && (
                      <View
                        style={[
                          styles.section,
                          { borderLeftWidth: 4, borderLeftColor: THEME.colors.primary },
                        ]}
                        data-testid="smart-planner-section"
                      >
                        <TouchableOpacity accessibilityRole="button"
                          onPress={() => {
                            if (smartPlannerReport) {
                              setShowSmartPlanner(!showSmartPlanner);
                            } else {
                              generateSmartPlanner();
                            }
                          }}
                          disabled={smartPlannerLoading}
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            gap: 10,
                          }}
                          data-testid="smart-planner-toggle"
                        >
                          <View
                            style={{
                              width: 40,
                              height: 40,
                              borderRadius: 20,
                              backgroundColor: THEME.colors.primaryLight,
                              alignItems: "center",
                              justifyContent: "center",
                            }}
                          >
                            <Ionicons name="bulb" size={22} color={THEME.colors.primaryDark} />
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text
                              style={{
                                fontSize: 16,
                                fontWeight: "700",
                                color: THEME.colors.primaryDark,
                                letterSpacing: 0.3,
                              }}
                            >
                              Smart Prosthetic Planner
                            </Text>
                            <Text
                              style={{
                                fontSize: 12,
                                color: THEME.colors.primary,
                                marginTop: 2,
                              }}
                            >
                              Pre-Prosthetic Insights
                            </Text>
                          </View>
                          {smartPlannerLoading ? (
                            <ActivityIndicator size="small" color={THEME.colors.primary} />
                          ) : (
                            <Ionicons
                              name={
                                showSmartPlanner ? "chevron-up" : "chevron-down"
                              }
                              size={22}
                              color={THEME.colors.primary}
                            />
                          )}
                        </TouchableOpacity>

                        {showSmartPlanner && smartPlannerReport && (
                          <View style={{ marginTop: 16 }}>
                            {/* Case Type Badge */}
                            <View
                              style={{
                                flexDirection: "row",
                                alignItems: "center",
                                gap: 8,
                                marginBottom: 14,
                              }}
                            >
                              <View
                                style={{
                                  backgroundColor: THEME.colors.primaryLight,
                                  paddingHorizontal: 12,
                                  paddingVertical: 6,
                                  borderRadius: 16,
                                }}
                              >
                                <Text
                                  style={{
                                    fontSize: 12,
                                    fontWeight: "700",
                                    color: THEME.colors.primary,
                                  }}
                                >
                                  {smartPlannerReport.case_type === "full_arch"
                                    ? "Full Arch"
                                    : "Dentulous"}{" "}
                                  Case
                                </Text>
                              </View>
                              <Text style={{ fontSize: 12, color: THEME.colors.textMuted }}>
                                {new Date(
                                  smartPlannerReport.generated_at,
                                ).toLocaleDateString()}
                              </Text>
                            </View>

                            {/* Modules */}
                            {smartPlannerReport.modules?.map(
                              (mod: any, idx: number) => (
                                <View
                                  key={mod.id || idx}
                                  style={{
                                    marginBottom: 14,
                                    backgroundColor: THEME.colors.surfaceSubtle,
                                    borderRadius: 14,
                                    padding: 14,
                                    borderWidth: 1,
                                    borderColor: THEME.colors.border,
                                  }}
                                >
                                  <View
                                    style={{
                                      flexDirection: "row",
                                      alignItems: "center",
                                      gap: 8,
                                      marginBottom: 10,
                                    }}
                                  >
                                    <Ionicons
                                      name={mod.icon || "information-circle"}
                                      size={18}
                                      color={THEME.colors.primary}
                                    />
                                    <Text
                                      style={{
                                        fontSize: 14,
                                        fontWeight: "700",
                                        color: THEME.colors.primaryDark,
                                      }}
                                    >
                                      {mod.title}
                                    </Text>
                                  </View>

                                  {/* Space Analysis flags */}
                                  {mod.id === "space_analysis" &&
                                    mod.data?.flags?.map(
                                      (f: any, fi: number) => (
                                        <View
                                          key={fi}
                                          style={{
                                            flexDirection: "row",
                                            alignItems: "flex-start",
                                            gap: 8,
                                            marginBottom: 8,
                                            paddingLeft: 4,
                                          }}
                                        >
                                          <Ionicons
                                            name={
                                              f.status === "CRITICAL"
                                                ? "alert-circle"
                                                : f.status === "WARNING"
                                                  ? "warning"
                                                  : "checkmark-circle"
                                            }
                                            size={16}
                                            color={
                                              f.status === "CRITICAL"
                                                ? THEME.colors.danger
                                                : f.status === "WARNING"
                                                  ? THEME.colors.warning
                                                  : THEME.colors.success
                                            }
                                            style={{ marginTop: 2 }}
                                          />
                                          <View style={{ flex: 1 }}>
                                            <Text
                                              style={{
                                                fontSize: 13,
                                                fontWeight: "600",
                                                color: THEME.colors.text,
                                              }}
                                            >
                                              {f.param}: {f.value}
                                            </Text>
                                            <Text
                                              style={{
                                                fontSize: 12,
                                                color: THEME.colors.textSecondary,
                                                marginTop: 2,
                                                lineHeight: 18,
                                              }}
                                            >
                                              {f.note}
                                            </Text>
                                          </View>
                                        </View>
                                      ),
                                    )}

                                  {/* Interarch Space */}
                                  {mod.id === "interarch_space" && (
                                    <View>
                                      <View
                                        style={{
                                          flexDirection: "row",
                                          alignItems: "center",
                                          gap: 8,
                                          marginBottom: 6,
                                        }}
                                      >
                                        <Text
                                          style={{
                                            fontSize: 24,
                                            fontWeight: "700",
                                            color:
                                              mod.severity === "SEVERE"
                                                ? THEME.colors.danger
                                                : mod.severity === "MODERATE"
                                                  ? THEME.colors.warning
                                                  : THEME.colors.success,
                                          }}
                                        >
                                          {mod.data.space_mm} mm
                                        </Text>
                                        <View
                                          style={{
                                            backgroundColor:
                                              mod.severity === "SEVERE"
                                                ? THEME.colors.dangerLight
                                                : mod.severity === "MODERATE"
                                                  ? THEME.colors.warningLight
                                                  : THEME.colors.successLight,
                                            paddingHorizontal: 10,
                                            paddingVertical: 4,
                                            borderRadius: 12,
                                          }}
                                        >
                                          <Text
                                            style={{
                                              fontSize: 12,
                                              fontWeight: "700",
                                              color:
                                                mod.severity === "SEVERE"
                                                  ? THEME.colors.danger
                                                  : mod.severity === "MODERATE"
                                                    ? THEME.colors.warning
                                                    : THEME.colors.success,
                                            }}
                                          >
                                            {mod.severity}
                                          </Text>
                                        </View>
                                      </View>
                                      <Text
                                        style={{
                                          fontSize: 13,
                                          color: THEME.colors.textBody,
                                          marginBottom: 6,
                                        }}
                                      >
                                        {mod.data.interpretation}
                                      </Text>
                                      {mod.data.implications?.map(
                                        (imp: string, ii: number) => (
                                          <View
                                            key={ii}
                                            style={{
                                              flexDirection: "row",
                                              alignItems: "flex-start",
                                              gap: 6,
                                              marginBottom: 3,
                                            }}
                                          >
                                            <Text
                                              style={{
                                                fontSize: 12,
                                                color: THEME.colors.primary,
                                                marginTop: 1,
                                              }}
                                            >
                                              •
                                            </Text>
                                            <Text
                                              style={{
                                                fontSize: 12,
                                                color: THEME.colors.textBody,
                                                flex: 1,
                                                lineHeight: 18,
                                              }}
                                            >
                                              {imp}
                                            </Text>
                                          </View>
                                        ),
                                      )}
                                    </View>
                                  )}

                                  {/* Material Compatibility */}
                                  {mod.id === "material_compatibility" && (
                                    <View>
                                      {mod.data.suitable?.length > 0 && (
                                        <View style={{ marginBottom: 8 }}>
                                          <Text
                                            style={{
                                              fontSize: 12,
                                              fontWeight: "700",
                                              color: THEME.colors.success,
                                              marginBottom: 4,
                                            }}
                                          >
                                            Feasible
                                          </Text>
                                          {mod.data.suitable.map(
                                            (s: string, si: number) => (
                                              <View
                                                key={si}
                                                style={{
                                                  flexDirection: "row",
                                                  alignItems: "center",
                                                  gap: 6,
                                                  marginBottom: 2,
                                                }}
                                              >
                                                <Ionicons
                                                  name="checkmark-circle"
                                                  size={14}
                                                  color={THEME.colors.success}
                                                />
                                                <Text
                                                  style={{
                                                    fontSize: 12,
                                                    color: THEME.colors.textBody,
                                                  }}
                                                >
                                                  {s}
                                                </Text>
                                              </View>
                                            ),
                                          )}
                                        </View>
                                      )}
                                      {mod.data.limited?.length > 0 && (
                                        <View style={{ marginBottom: 8 }}>
                                          <Text
                                            style={{
                                              fontSize: 12,
                                              fontWeight: "700",
                                              color: THEME.colors.warning,
                                              marginBottom: 4,
                                            }}
                                          >
                                            Marginal
                                          </Text>
                                          {mod.data.limited.map(
                                            (l: string, li: number) => (
                                              <View
                                                key={li}
                                                style={{
                                                  flexDirection: "row",
                                                  alignItems: "center",
                                                  gap: 6,
                                                  marginBottom: 2,
                                                }}
                                              >
                                                <Ionicons
                                                  name="warning"
                                                  size={14}
                                                  color={THEME.colors.warning}
                                                />
                                                <Text
                                                  style={{
                                                    fontSize: 12,
                                                    color: THEME.colors.textBody,
                                                  }}
                                                >
                                                  {l}
                                                </Text>
                                              </View>
                                            ),
                                          )}
                                        </View>
                                      )}
                                      {mod.data.not_feasible?.length > 0 && (
                                        <View>
                                          <Text
                                            style={{
                                              fontSize: 12,
                                              fontWeight: "700",
                                              color: THEME.colors.danger,
                                              marginBottom: 4,
                                            }}
                                          >
                                            Not Feasible
                                          </Text>
                                          {mod.data.not_feasible.map(
                                            (n: string, ni: number) => (
                                              <View
                                                key={ni}
                                                style={{
                                                  flexDirection: "row",
                                                  alignItems: "center",
                                                  gap: 6,
                                                  marginBottom: 2,
                                                }}
                                              >
                                                <Ionicons
                                                  name="close-circle"
                                                  size={14}
                                                  color={THEME.colors.danger}
                                                />
                                                <Text
                                                  style={{
                                                    fontSize: 12,
                                                    color: THEME.colors.textBody,
                                                  }}
                                                >
                                                  {n}
                                                </Text>
                                              </View>
                                            ),
                                          )}
                                        </View>
                                      )}
                                    </View>
                                  )}

                                  {/* Esthetic Zone */}
                                  {mod.id === "esthetic_zone" && (
                                    <View>
                                      <Text
                                        style={{
                                          fontSize: 12,
                                          color: THEME.colors.primary,
                                          marginBottom: 6,
                                        }}
                                      >
                                        Teeth: {mod.data.teeth?.join(", ")}
                                      </Text>
                                      {mod.data.alerts?.map(
                                        (a: string, ai: number) => (
                                          <View
                                            key={ai}
                                            style={{
                                              flexDirection: "row",
                                              alignItems: "flex-start",
                                              gap: 6,
                                              marginBottom: 3,
                                            }}
                                          >
                                            <Ionicons
                                              name="flower"
                                              size={13}
                                              color={THEME.colors.pink}
                                              style={{ marginTop: 2 }}
                                            />
                                            <Text
                                              style={{
                                                fontSize: 12,
                                                color: THEME.colors.textBody,
                                                flex: 1,
                                                lineHeight: 18,
                                              }}
                                            >
                                              {a}
                                            </Text>
                                          </View>
                                        ),
                                      )}
                                    </View>
                                  )}

                                  {/* Retention Guidance */}
                                  {mod.id === "retention_guidance" && (
                                    <View>
                                      <View
                                        style={{
                                          backgroundColor: THEME.colors.successLight,
                                          borderRadius: 10,
                                          padding: 10,
                                          marginBottom: 8,
                                        }}
                                      >
                                        <Text
                                          style={{
                                            fontSize: 12,
                                            fontWeight: "700",
                                            color: THEME.colors.success,
                                            marginBottom: 2,
                                          }}
                                        >
                                          Preferred
                                        </Text>
                                        <Text
                                          style={{
                                            fontSize: 12,
                                            color: THEME.colors.textBody,
                                          }}
                                        >
                                          {mod.data.preferred}
                                        </Text>
                                      </View>
                                      <View
                                        style={{
                                          backgroundColor: THEME.colors.warningLight,
                                          borderRadius: 10,
                                          padding: 10,
                                          marginBottom: 8,
                                        }}
                                      >
                                        <Text
                                          style={{
                                            fontSize: 12,
                                            fontWeight: "700",
                                            color: THEME.colors.warning,
                                            marginBottom: 2,
                                          }}
                                        >
                                          Alternative
                                        </Text>
                                        <Text
                                          style={{
                                            fontSize: 12,
                                            color: THEME.colors.textBody,
                                          }}
                                        >
                                          {mod.data.alternative}
                                        </Text>
                                      </View>
                                      <View
                                        style={{
                                          flexDirection: "row",
                                          alignItems: "flex-start",
                                          gap: 6,
                                          backgroundColor: THEME.colors.goldLight,
                                          borderRadius: 10,
                                          padding: 10,
                                        }}
                                      >
                                        <Ionicons
                                          name="information-circle"
                                          size={16}
                                          color={THEME.colors.gold}
                                          style={{ marginTop: 1 }}
                                        />
                                        <Text
                                          style={{
                                            fontSize: 12,
                                            color: THEME.colors.textBody,
                                            flex: 1,
                                            lineHeight: 18,
                                          }}
                                        >
                                          {mod.data.advisory}
                                        </Text>
                                      </View>
                                    </View>
                                  )}

                                  {/* Generic notes/warnings/recommendations lists */}
                                  {(mod.id === "occlusion" ||
                                    mod.id === "biomechanics" ||
                                    mod.id === "hygiene") && (
                                    <View>
                                      {(
                                        mod.data.notes ||
                                        mod.data.warnings ||
                                        mod.data.recommendations
                                      )?.map((n: string, ni: number) => (
                                        <View
                                          key={ni}
                                          style={{
                                            flexDirection: "row",
                                            alignItems: "flex-start",
                                            gap: 6,
                                            marginBottom: 4,
                                          }}
                                        >
                                          <Text
                                            style={{
                                              fontSize: 12,
                                              color: THEME.colors.primary,
                                              marginTop: 1,
                                            }}
                                          >
                                            •
                                          </Text>
                                          <Text
                                            style={{
                                              fontSize: 12,
                                              color: THEME.colors.textBody,
                                              flex: 1,
                                              lineHeight: 18,
                                            }}
                                          >
                                            {n}
                                          </Text>
                                        </View>
                                      ))}
                                    </View>
                                  )}

                                  {/* Opposing Arch */}
                                  {mod.id === "opposing_arch" && (
                                    <View>
                                      <View
                                        style={{
                                          backgroundColor: THEME.colors.primaryLight,
                                          borderRadius: 10,
                                          padding: 10,
                                          marginBottom: 8,
                                        }}
                                      >
                                        <Text
                                          style={{
                                            fontSize: 13,
                                            fontWeight: "700",
                                            color: THEME.colors.primary,
                                          }}
                                        >
                                          {mod.data.opposing_type}
                                        </Text>
                                      </View>
                                      {mod.data.notes?.map(
                                        (n: string, ni: number) => (
                                          <View
                                            key={ni}
                                            style={{
                                              flexDirection: "row",
                                              alignItems: "flex-start",
                                              gap: 6,
                                              marginBottom: 3,
                                            }}
                                          >
                                            <Text
                                              style={{
                                                fontSize: 12,
                                                color: THEME.colors.primary,
                                                marginTop: 1,
                                              }}
                                            >
                                              •
                                            </Text>
                                            <Text
                                              style={{
                                                fontSize: 12,
                                                color: THEME.colors.textBody,
                                                flex: 1,
                                                lineHeight: 18,
                                              }}
                                            >
                                              {n}
                                            </Text>
                                          </View>
                                        ),
                                      )}
                                    </View>
                                  )}

                                  {/* Stability Alert */}
                                  {mod.id === "stability_alert" && (
                                    <View>
                                      {mod.data.low_isq_implants?.map(
                                        (imp: any, ii: number) => (
                                          <View
                                            key={ii}
                                            style={{
                                              flexDirection: "row",
                                              alignItems: "center",
                                              gap: 6,
                                              marginBottom: 4,
                                            }}
                                          >
                                            <Ionicons
                                              name="alert-circle"
                                              size={14}
                                              color={THEME.colors.danger}
                                            />
                                            <Text
                                              style={{
                                                fontSize: 12,
                                                color: THEME.colors.danger,
                                                fontWeight: "600",
                                              }}
                                            >
                                              Implant {imp.implant}: ISQ{" "}
                                              {imp.value}
                                            </Text>
                                          </View>
                                        ),
                                      )}
                                      <Text
                                        style={{
                                          fontSize: 12,
                                          color: THEME.colors.textBody,
                                          marginTop: 4,
                                          lineHeight: 18,
                                        }}
                                      >
                                        {mod.data.recommendation}
                                      </Text>
                                    </View>
                                  )}
                                </View>
                              ),
                            )}

                            {/* Alerts */}
                            {smartPlannerReport.alerts?.length > 0 && (
                              <View
                                style={{
                                  backgroundColor: THEME.colors.warningLight,
                                  borderRadius: 14,
                                  padding: 14,
                                  borderWidth: 1.5,
                                  borderColor: THEME.colors.goldBorder,
                                }}
                              >
                                <View
                                  style={{
                                    flexDirection: "row",
                                    alignItems: "center",
                                    gap: 6,
                                    marginBottom: 8,
                                  }}
                                >
                                  <Ionicons
                                    name="warning"
                                    size={16}
                                    color={THEME.colors.warning}
                                  />
                                  <Text
                                    style={{
                                      fontSize: 13,
                                      fontWeight: "700",
                                      color: THEME.colors.warning,
                                    }}
                                  >
                                    Clinical Alerts
                                  </Text>
                                </View>
                                {smartPlannerReport.alerts.map(
                                  (a: string, ai: number) => (
                                    <View
                                      key={ai}
                                      style={{
                                        flexDirection: "row",
                                        alignItems: "flex-start",
                                        gap: 6,
                                        marginBottom: 3,
                                      }}
                                    >
                                      <Text
                                        style={{
                                          fontSize: 12,
                                          color: THEME.colors.warning,
                                          marginTop: 1,
                                        }}
                                      >
                                        •
                                      </Text>
                                      <Text
                                        style={{
                                          fontSize: 12,
                                          color: THEME.colors.warning,
                                          flex: 1,
                                          lineHeight: 18,
                                        }}
                                      >
                                        {a}
                                      </Text>
                                    </View>
                                  ),
                                )}
                              </View>
                            )}

                            {/* Regenerate button */}
                            <TouchableOpacity accessibilityRole="button"
                              onPress={generateSmartPlanner}
                              disabled={smartPlannerLoading}
                              style={{
                                flexDirection: "row",
                                alignItems: "center",
                                justifyContent: "center",
                                gap: 6,
                                marginTop: 14,
                                paddingVertical: 10,
                                backgroundColor: THEME.colors.primaryLight,
                                borderRadius: 12,
                              }}
                              data-testid="smart-planner-regenerate"
                            >
                              <Ionicons
                                name="refresh"
                                size={16}
                                color={THEME.colors.primary}
                              />
                              <Text
                                style={{
                                  fontSize: 13,
                                  fontWeight: "600",
                                  color: THEME.colors.primary,
                                }}
                              >
                                Regenerate Report
                              </Text>
                            </TouchableOpacity>
                          </View>
                        )}
                      </View>
                    )}
                  </>
                );
              })()}

            {/* Phase 3 screw torque before any Phase 3 data exists, and the delayed temporary prosthesis */}
            {user?.role !== "nurse" && photoPhaseVisible(procedure.status, 3) && !(procedure.phase3_data || procedure.stage2_surgical_remark || procedure.phase3_student_notes) && (
              <Phase3TorqueCard procedureId={String(id)} onSaved={torqueSaved} />
            )}
            {user?.role !== "nurse" && photoPhaseVisible(procedure.status, 3) && !(procedure.phase3_data || procedure.stage2_surgical_remark || procedure.phase3_student_notes) && (
              <TorqueWarningsCard procedureId={String(id)} context="phase3_second_stage" refreshKey={torqueVersion} />
            )}
            {user?.role !== "nurse" && photoPhaseVisible(procedure.status, 3) && !photoPhaseVisible(procedure.status, 4) && (
              <LoadingDatesCard procedureId={String(id)} refreshKey={torqueVersion} />
            )}

            {/* ═══════════ PHASE 4: PROSTHETIC PROTOCOL & DELIVERY ═══════════ */}
            {user?.role !== "nurse" &&
              (procedure.phase4_step1_data ||
                procedure.stage2_prosthetic_remark ||
                procedure.phase4_step1_student_notes ||
                procedure.phase4_step2_data ||
                procedure.phase4_step2_student_notes) &&
              (() => {
                const badge4 = getPhaseBadge("p4", procedure.status);
                const isOpen4 = !collapsedPhases.p4;
                return (
                  <>
                    {/* Phase 4 Accordion Header */}
                    <TouchableOpacity accessibilityRole="button"
                      onPress={() => togglePhase("p4")}
                      activeOpacity={0.7}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        backgroundColor: THEME.colors.surface,
                        paddingVertical: 12,
                        paddingHorizontal: 16,
                        marginHorizontal: 12,
                        marginTop: 4,
                        marginBottom: isOpen4 ? 8 : 10,
                        borderRadius: 14,
                        borderWidth: 1,
                        borderColor: THEME.colors.border,
                        borderLeftWidth: 4,
                        borderLeftColor: THEME.colors.warning,
                        shadowColor: THEME.colors.black,
                        shadowOffset: { width: 0, height: 1 },
                        shadowOpacity: 0.04,
                        shadowRadius: 3,
                        elevation: 1,
                      }}
                      testID="phase4-accordion-header"
                      data-testid="phase4-accordion-header"
                      onLayout={(e) => {
                        phaseAnchors.current["p4"] = e.nativeEvent.layout.y;
                      }}
                    >
                      <View
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: 8,
                          backgroundColor: THEME.colors.warningLight,
                          alignItems: "center",
                          justifyContent: "center",
                          marginRight: 12,
                        }}
                      >
                        <Ionicons
                          name="construct-outline"
                          size={18}
                          color={THEME.colors.warning}
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text
                          style={{
                            fontSize: 14.5,
                            fontWeight: "700",
                            color: THEME.colors.text,
                            letterSpacing: 0.2,
                          }}
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          minimumFontScale={0.8}
                        >
                          Phase 4 — Prosthetic Protocol & Delivery
                        </Text>
                        <Text
                          style={{
                            fontSize: 12,
                            color: THEME.colors.textMuted,
                            marginTop: 2,
                          }}
                          numberOfLines={1}
                        >
                          {procedure.phase4_step2_data
                            ? "Step 1 & Step 2 recorded"
                            : "Step 1: Prosthetic Protocol"}
                        </Text>
                      </View>
                      <View
                        style={{
                          backgroundColor: badge4.bg,
                          paddingHorizontal: 8,
                          paddingVertical: 3,
                          borderRadius: 6,
                          marginRight: 8,
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 12,
                            fontWeight: "700",
                            color: badge4.color,
                          }}
                        >
                          {badge4.label}
                        </Text>
                      </View>
                      <Ionicons
                        name={isOpen4 ? "chevron-up" : "chevron-down"}
                        size={18}
                        color={THEME.colors.textMuted}
                      />
                    </TouchableOpacity>

                    {/* Phase 4 Content */}
                    {isOpen4 && (
                      <>
                        {/* Step 1 Section */}
                        {(procedure.phase4_step1_data ||
                          procedure.stage2_prosthetic_remark ||
                          procedure.phase4_step1_student_notes) && (
                          <View
                            style={[
                              styles.section,
                              {
                                borderLeftWidth: 4,
                                borderLeftColor: THEME.colors.warningBorder,
                              },
                            ]}
                            testID="phase4-step1-full-data-section"
                            data-testid="phase4-step1-full-data-section"
                            onLayout={(e) => {
                              phaseAnchors.current["p4"] =
                                e.nativeEvent.layout.y;
                            }}
                          >
                            <View
                              style={{
                                flexDirection: "row",
                                alignItems: "center",
                                gap: 8,
                                marginBottom: 12,
                              }}
                            >
                              <Ionicons
                                name="construct"
                                size={22}
                                color={THEME.colors.warning}
                              />
                              <Text accessibilityRole="header"
                                style={[
                                  styles.sectionTitle,
                                  {
                                    marginBottom: 0,
                                    color: THEME.colors.warning,
                                    fontSize: 17,
                                  },
                                ]}
                              >
                                Phase 4 — Prosthetic Rehabilitation (Step 1 —
                                Prosthetic Planning)
                              </Text>
                            </View>

                            {/* Prosthetic Plan Details */}
                            {procedure.phase4_step1_data && (
                              <View style={{ marginBottom: 16 }}>
                                <Text
                                  style={{
                                    fontSize: 14,
                                    fontWeight: "700",
                                    color: THEME.colors.warning,
                                    marginBottom: 8,
                                  }}
                                >
                                  Prosthetic Plan
                                </Text>
                                {procedure.phase4_step1_data
                                  .final_prosthetic_plan && (
                                  <InfoRow
                                    icon="build"
                                    label="Final Prosthetic Plan"
                                    value={
                                      procedure.phase4_step1_data
                                        .final_prosthetic_plan
                                    }
                                    fieldKey="phase4_step1_data.final_prosthetic_plan"
                                  />
                                )}
                                {procedure.phase4_step1_data
                                  .prosthetic_material && (
                                  <InfoRow
                                    icon="diamond"
                                    label="Prosthetic Material"
                                    value={
                                      procedure.phase4_step1_data
                                        .prosthetic_material
                                    }
                                    fieldKey="phase4_step1_data.prosthetic_material"
                                  />
                                )}
                                {procedure.phase4_step1_data
                                  .custom_abutment && (
                                  <InfoRow
                                    icon="settings"
                                    label="Custom Abutment"
                                    value={
                                      procedure.phase4_step1_data
                                        .custom_abutment
                                    }
                                    fieldKey="phase4_step1_data.custom_abutment"
                                  />
                                )}
                                {procedure.phase4_step1_data
                                  .overdenture_attachment && (
                                  <InfoRow
                                    icon="link"
                                    label="Overdenture Attachment"
                                    value={
                                      procedure.phase4_step1_data
                                        .overdenture_attachment
                                    }
                                    fieldKey="phase4_step1_data.overdenture_attachment"
                                  />
                                )}
                                {!!procedure.phase4_step1_data
                                  .impression_type &&
                                  impressionRows(
                                    procedure.phase4_step1_data,
                                  ).map((row) => (
                                    <InfoRow
                                      key={row.label}
                                      icon={row.icon as any}
                                      label={row.label}
                                      value={row.value}
                                      fieldKey={
                                        row.label === "Impression Type"
                                          ? "phase4_step1_data.impression_type"
                                          : undefined
                                      }
                                    />
                                  ))}
                                {procedure.phase4_step1_data
                                  .payment_complete !== undefined && (
                                  <InfoRow
                                    icon="card"
                                    label="Payment Complete"
                                    value={
                                      procedure.phase4_step1_data
                                        .payment_complete
                                        ? "Yes"
                                        : "No"
                                    }
                                    fieldKey="phase4_step1_data.payment_complete"
                                  />
                                )}
                                {procedure.phase4_step1_data
                                  .components_available !== undefined && (
                                  <InfoRow
                                    icon="cube"
                                    label="Components Available"
                                    value={
                                      procedure.phase4_step1_data
                                        .components_available
                                        ? "Yes"
                                        : "No"
                                    }
                                    fieldKey="phase4_step1_data.components_available"
                                  />
                                )}
                              </View>
                            )}

                            {/* Notes & Remarks */}
                            {(procedure.phase4_step1_student_notes ||
                              procedure.stage2_prosthetic_remark) && (
                              <View
                                style={{
                                  marginBottom: 8,
                                  backgroundColor: THEME.colors.goldLight,
                                  borderRadius: 8,
                                  padding: 12,
                                }}
                              >
                                <Text
                                  style={{
                                    fontSize: 14,
                                    fontWeight: "700",
                                    color: THEME.colors.warning,
                                    marginBottom: 8,
                                  }}
                                >
                                  {appRole(procedure.created_by_role) === "student"
                                    ? term("Student's Notes")
                                    : "Operator's Notes"}
                                </Text>
                                <Text
                                  style={{
                                    fontSize: 14,
                                    color: THEME.colors.text,
                                    lineHeight: 20,
                                  }}
                                >
                                  {procedure.phase4_step1_student_notes ||
                                    procedure.stage2_prosthetic_remark}
                                </Text>
                              </View>
                            )}
                            {(procedure.stage2_prosthetic_faculty_remark ||
                              procedure.phase4_step1_supervisor_notes) && (
                              <View
                                style={{
                                  marginBottom: 8,
                                  backgroundColor: THEME.colors.purpleLight,
                                  borderRadius: 8,
                                  padding: 12,
                                }}
                              >
                                <Text
                                  style={{
                                    fontSize: 14,
                                    fontWeight: "700",
                                    color: THEME.colors.purple,
                                    marginBottom: 8,
                                  }}
                                >
                                  {term("Supervisor Comment")}
                                </Text>
                                <Text
                                  style={{
                                    fontSize: 14,
                                    color: THEME.colors.text,
                                    lineHeight: 20,
                                  }}
                                >
                                  {procedure.phase4_step1_supervisor_notes ||
                                    procedure.stage2_prosthetic_faculty_remark}
                                </Text>
                              </View>
                            )}
                            {(procedure.stage2_prosthetic_incharge_remark ||
                              procedure.phase4_step1_incharge_notes) && (
                              <View
                                style={{
                                  marginBottom: 8,
                                  backgroundColor: THEME.colors.successLight,
                                  borderRadius: 8,
                                  padding: 12,
                                }}
                              >
                                <Text
                                  style={{
                                    fontSize: 14,
                                    fontWeight: "700",
                                    color: THEME.colors.success,
                                    marginBottom: 8,
                                  }}
                                >
                                  {term("Remarks by Implant In-Charge")}
                                </Text>
                                <Text
                                  style={{
                                    fontSize: 14,
                                    color: THEME.colors.text,
                                    lineHeight: 20,
                                  }}
                                >
                                  {procedure.stage2_prosthetic_incharge_remark}
                                </Text>
                              </View>
                            )}
                            {/* Step 1 records impression and shade only: the final torque belongs to Step 2, when the prosthesis is placed. */}
                            {user?.role !== "nurse" && !procedure.phase4_step2_data && photoPhaseVisible(procedure.status, 4) && !photoPhaseVisible(procedure.status, 5) && (
                              <View style={{ paddingVertical: 10 }} testID="final-torque-in-step2">
                                <Text style={{ fontSize: 14, fontWeight: "700", color: THEME.colors.purple }}>Final prosthesis screw torque</Text>
                                <Text style={{ fontSize: 13, color: THEME.colors.textSecondary, marginTop: 2 }}>Recorded in Step 2, when the prosthesis is placed.</Text>
                              </View>
                            )}
                            {/* Older completed cases without a Step 2 record keep access to their final torque here. */}
                            {user?.role !== "nurse" && !procedure.phase4_step2_data && !procedure.phase4_step2_student_notes && photoPhaseVisible(procedure.status, 5) && (
                              <TorqueSection lockable procedureId={String(id)} context="phase4_final" title="Final prosthesis screw torque" hideWhenEmpty style={{ marginHorizontal: 0 }} onSaved={torqueSaved} />
                            )}
                            {user?.role !== "nurse" && photoPhaseVisible(procedure.status, 4) && !photoPhaseVisible(procedure.status, 5) && (
                              <LoadingDatesCard procedureId={String(id)} refreshKey={torqueVersion} style={{ marginHorizontal: 0 }} />
                            )}
                            {/* Patient Photograph section — Phase 4 (with the Case album card) */}
                            {user?.role !== "nurse" && photoPhaseVisible(procedure.status, 4) && (
                              <PatientPhotographSection procedureId={String(id)} phase={4} showAlbumCard embedded onChanged={() => loadProcedure()} />
                            )}
                          </View>
                        )}

                        {/* iter-195: Lab Prescription — re-printable button at the end of
            Phase 4 Step 1 details once the prosthetic plan is approved
            (stage2_prosthetic_step1_approved) AND continues to be available
            through Phase 4 Step 2 / case completion so the student or lab
            can re-pull the slip on demand.
            Note: the *form-level* Generate Lab Slip (iter-194) handles the
            pre-approval draft path; this button is the post-approval reprint. */}
                        {user?.role !== "nurse" &&
                          procedure.phase4_step1_data &&
                          [
                            "stage2_prosthetic_step1_approved",
                            "pending_final_delivery",
                            "completed",
                          ].includes(procedure.status) && (
                            <View
                              style={[
                                styles.section,
                                {
                                  borderLeftWidth: 4,
                                  borderLeftColor: THEME.colors.purple,
                                  backgroundColor: THEME.colors.purpleLight,
                                },
                              ]}
                              testID="lab-slip-card"
                            >
                              <View
                                style={{
                                  flexDirection: "row",
                                  alignItems: "center",
                                  gap: 8,
                                  marginBottom: 12,
                                }}
                              >
                                <Ionicons
                                  name="document-text"
                                  size={20}
                                  color={THEME.colors.purple}
                                />
                                <Text accessibilityRole="header"
                                  style={[
                                    styles.sectionTitle,
                                    {
                                      marginBottom: 0,
                                      color: THEME.colors.purple,
                                      fontSize: 16,
                                    },
                                  ]}
                                >
                                  Lab Prescription
                                </Text>
                                {/* iter-209: replaced the always-on helper text with a tappable
                  i-circle that explains the slip in an Alert on demand —
                  keeps the card visually compact for repeat visits. */}
                                <TouchableOpacity accessibilityRole="button"
                                  onPress={() =>
                                    notify(
                                      "Lab Prescription",
                                      "Generate the lab slip anytime to share with the laboratory. Lab slip is auto built from the saved information.",
                                    )
                                  }
                                  hitSlop={{
                                    top: 8,
                                    bottom: 8,
                                    left: 8,
                                    right: 8,
                                  }}
                                  testID="lab-prescription-info-btn"
                                  accessibilityLabel="About Lab Prescription"
                                >
                                  <Ionicons
                                    name="information-circle-outline"
                                    size={20}
                                    color={THEME.colors.purple}
                                  />
                                </TouchableOpacity>
                              </View>

                              {/* iter-196: optional Note to the Lab — up to 150 words. */}
                              {(() => {
                                const wordCount = labSlipNote.trim()
                                  ? labSlipNote.trim().split(/\s+/).length
                                  : 0;
                                const overLimit = wordCount > 150;
                                return (
                                  <View
                                    style={{ marginBottom: 12 }}
                                    testID="lab-slip-note-block"
                                  >
                                    <Text
                                      style={{
                                        fontSize: 13,
                                        fontWeight: "700",
                                        color: THEME.colors.purple,
                                        marginBottom: 4,
                                      }}
                                    >
                                      Note to the Lab{" "}
                                      <Text
                                        style={{
                                          fontStyle: "italic",
                                          fontWeight: "500",
                                          color: THEME.colors.purple,
                                        }}
                                      >
                                        (optional, up to 150 words)
                                      </Text>
                                    </Text>
                                    <TextInput accessibilityLabel="Note to the Lab"
                                      multiline
                                      numberOfLines={4}
                                      value={labSlipNote}
                                      onChangeText={(t) => {
                                        // allow free typing, but clamp at 150 words by trimming
                                        // any words past the limit on input; preserves trailing
                                        // whitespace so the cursor doesn't jump.
                                        const tokens = t.split(/(\s+)/);
                                        let words = 0;
                                        let out = "";
                                        for (const tok of tokens) {
                                          if (/\S/.test(tok)) {
                                            if (words >= 150) break;
                                            words += 1;
                                          }
                                          out += tok;
                                        }
                                        setLabSlipNote(out);
                                      }}
                                      placeholder="e.g. Try-in next Wednesday; emphasise palatal cusp for occlusal balance; deliver in a Glidewell case."
                                      placeholderTextColor={THEME.colors.placeholder}
                                      style={{
                                        borderWidth: 1,
                                        borderColor: overLimit
                                          ? THEME.colors.danger
                                          : THEME.colors.purpleBorder,
                                        borderRadius: 8,
                                        padding: 10,
                                        minHeight: 90,
                                        backgroundColor: THEME.colors.surface,
                                        color: THEME.colors.text,
                                        fontSize: 13,
                                        textAlignVertical: "top",
                                      }}
                                      testID="lab-slip-note-input"
                                    />
                                    <Text
                                      style={{
                                        fontSize: 12,
                                        color: overLimit
                                          ? THEME.colors.danger
                                          : THEME.colors.purple,
                                        marginTop: 4,
                                        textAlign: "right",
                                      }}
                                    >
                                      {wordCount}/150 words
                                      {overLimit
                                        ? " — trim to enable Generate"
                                        : ""}
                                    </Text>
                                  </View>
                                );
                              })()}
                              {procedure.phase4_step1_data?.impression_type ===
                                "intraoral_scans" && (
                                <ScanFilesSection
                                  procedureId={String(id)}
                                  canEdit={
                                    !procedure.viewer_is_assistant &&
                                    (user?.id === procedure.student_id ||
                                      user?.id === procedure.created_by_id ||
                                      [
                                        "implant_incharge",
                                        "administrator",
                                      ].includes(user?.role || ""))
                                  }
                                  onChanged={() => loadProcedure()}
                                />
                              )}

                              <TouchableOpacity accessibilityRole="button"
                                style={{
                                  backgroundColor: THEME.colors.purple,
                                  paddingVertical: 12,
                                  paddingHorizontal: 18,
                                  borderRadius: 8,
                                  flexDirection: "row",
                                  alignItems: "center",
                                  justifyContent: "center",
                                  gap: 8,
                                  opacity:
                                    labSlipNote
                                      .trim()
                                      .split(/\s+/)
                                      .filter(Boolean).length > 150
                                      ? 0.5
                                      : 1,
                                }}
                                testID="generate-lab-slip-btn"
                                disabled={
                                  labSlipNote
                                    .trim()
                                    .split(/\s+/)
                                    .filter(Boolean).length > 150
                                }
                                onPress={async () => {
                                  try {
                                    // iter-196: inject the user-typed note as a transient property
                                    // on a shallow copy of the procedure so the PDF builder can
                                    // render it without a backend round-trip.
                                    await generateLabSlipPDF({
                                      ...procedure,
                                      lab_slip_note: labSlipNote.trim() || null,
                                    });
                                  } catch (e) {
                                    // generator already alerts on failure
                                  }
                                }}
                              >
                                <Ionicons
                                  name="print-outline"
                                  size={18}
                                  color={THEME.colors.textInverse}
                                />
                                <Text
                                  style={{
                                    color: THEME.colors.textInverse,
                                    fontSize: 14,
                                    fontWeight: "700",
                                    letterSpacing: 0.4,
                                  }}
                                >
                                  Generate Lab Slip
                                </Text>
                              </TouchableOpacity>
                            </View>
                          )}

                        {/* ═══════════ PHASE 4 STEP 2: TRIAL & DELIVERY - Full Data Display ═══════════ */}
                        {(procedure.phase4_step2_data ||
                          procedure.phase4_step2_student_notes) && (
                          <View
                            style={[
                              styles.section,
                              {
                                borderLeftWidth: 4,
                                borderLeftColor: THEME.colors.pink,
                              },
                            ]}
                            data-testid="phase4-step2-full-data-section"
                          >
                            <View
                              style={{
                                flexDirection: "row",
                                alignItems: "center",
                                gap: 8,
                                marginBottom: 12,
                              }}
                            >
                              <Ionicons
                                name="ribbon"
                                size={22}
                                color={THEME.colors.pink}
                              />
                              <Text accessibilityRole="header"
                                style={[
                                  styles.sectionTitle,
                                  {
                                    marginBottom: 0,
                                    color: THEME.colors.pink,
                                    fontSize: 17,
                                  },
                                ]}
                              >
                                Phase 4 — Trial & Delivery (Step 2)
                              </Text>
                            </View>

                            {/* Final prosthesis screw torque, with the Phase 2 / 3 comparison as its second tab */}
                            {user?.role !== "nurse" && (
                              <TorqueSection lockable procedureId={String(id)} context="phase4_final" title="Final prosthesis screw torque" style={{ marginHorizontal: 0 }} onSaved={torqueSaved} />
                            )}
                            {user?.role !== "nurse" && (
                              <TorqueWarningsCard procedureId={String(id)} context="phase4_final" refreshKey={torqueVersion} style={{ marginHorizontal: 0, marginBottom: 8 }} />
                            )}

                            {/* Trial Checklist */}
                            {procedure.phase4_step2_data?.trial_checklist &&
                              Object.keys(
                                procedure.phase4_step2_data.trial_checklist,
                              ).length > 0 && (
                                <View style={{ marginBottom: 16 }}>
                                  <Text
                                    style={{
                                      fontSize: 14,
                                      fontWeight: "700",
                                      color: THEME.colors.pink,
                                      marginBottom: 8,
                                    }}
                                  >
                                    Trial Checklist
                                  </Text>
                                  {Object.entries(
                                    procedure.phase4_step2_data.trial_checklist,
                                  ).map(([key, val]) => (
                                    <View
                                      key={key}
                                      style={{
                                        flexDirection: "row",
                                        alignItems: "center",
                                        paddingVertical: 6,
                                        borderBottomWidth: 1,
                                        borderBottomColor: THEME.colors.borderLight,
                                      }}
                                    >
                                      <Ionicons
                                        name={
                                          val ? "checkbox" : "square-outline"
                                        }
                                        size={20}
                                        color={val ? THEME.colors.success : THEME.colors.textMuted}
                                      />
                                      <Text
                                        style={{
                                          marginLeft: 10,
                                          fontSize: 13,
                                          color: THEME.colors.text,
                                          textTransform: "capitalize",
                                        }}
                                      >
                                        {key.replace(/_/g, " ")}
                                      </Text>
                                    </View>
                                  ))}
                                </View>
                              )}

                            {/* Notes & Remarks */}
                            {procedure.phase4_step2_student_notes && (
                              <View
                                style={{
                                  marginBottom: 8,
                                  backgroundColor: THEME.colors.pinkLight,
                                  borderRadius: 8,
                                  padding: 12,
                                }}
                              >
                                <Text
                                  style={{
                                    fontSize: 14,
                                    fontWeight: "700",
                                    color: THEME.colors.pink,
                                    marginBottom: 8,
                                  }}
                                >
                                  {appRole(procedure.created_by_role) === "student"
                                    ? term("Student's Notes")
                                    : "Operator's Notes"}
                                </Text>
                                <Text
                                  style={{
                                    fontSize: 14,
                                    color: THEME.colors.text,
                                    lineHeight: 20,
                                  }}
                                >
                                  {procedure.phase4_step2_student_notes}
                                </Text>
                              </View>
                            )}
                            {procedure.phase4_step2_supervisor_notes && (
                              <View
                                style={{
                                  marginBottom: 8,
                                  backgroundColor: THEME.colors.purpleLight,
                                  borderRadius: 8,
                                  padding: 12,
                                }}
                              >
                                <Text
                                  style={{
                                    fontSize: 14,
                                    fontWeight: "700",
                                    color: THEME.colors.purple,
                                    marginBottom: 8,
                                  }}
                                >
                                  {term("Supervisor Comment")}
                                </Text>
                                <Text
                                  style={{
                                    fontSize: 14,
                                    color: THEME.colors.text,
                                    lineHeight: 20,
                                  }}
                                >
                                  {procedure.phase4_step2_supervisor_notes}
                                </Text>
                              </View>
                            )}
                            {procedure.phase4_step2_incharge_notes && (
                              <View
                                style={{
                                  marginBottom: 8,
                                  backgroundColor: THEME.colors.successLight,
                                  borderRadius: 8,
                                  padding: 12,
                                }}
                              >
                                <Text
                                  style={{
                                    fontSize: 14,
                                    fontWeight: "700",
                                    color: THEME.colors.success,
                                    marginBottom: 8,
                                  }}
                                >
                                  {term("In-Charge Comment")}
                                </Text>
                                <Text
                                  style={{
                                    fontSize: 14,
                                    color: THEME.colors.text,
                                    lineHeight: 20,
                                  }}
                                >
                                  {procedure.phase4_step2_incharge_notes}
                                </Text>
                              </View>
                            )}

                            {/* Confirmation Statement */}
                            {procedure.phase4_step2_data
                              ?.confirmation_statement !== undefined && (
                              <View
                                style={{
                                  flexDirection: "row",
                                  alignItems: "center",
                                  marginBottom: 12,
                                  padding: 10,
                                  backgroundColor: procedure.phase4_step2_data
                                    .confirmation_statement
                                    ? THEME.colors.successLight
                                    : THEME.colors.dangerLight,
                                  borderRadius: 8,
                                  flexWrap: "wrap",
                                }}
                              >
                                <Ionicons
                                  name={
                                    procedure.phase4_step2_data
                                      .confirmation_statement
                                      ? "checkmark-circle"
                                      : "close-circle"
                                  }
                                  size={22}
                                  color={
                                    procedure.phase4_step2_data
                                      .confirmation_statement
                                      ? THEME.colors.success
                                      : THEME.colors.danger
                                  }
                                />
                                <Text
                                  style={{
                                    marginLeft: 10,
                                    fontSize: 14,
                                    fontWeight: "600",
                                    color: THEME.colors.text,
                                    flexShrink: 1,
                                  }}
                                >
                                  Confirmation:{" "}
                                  {procedure.phase4_step2_data
                                    .confirmation_statement
                                    ? "Treatment Confirmed Complete"
                                    : "Not Confirmed"}
                                </Text>
                              </View>
                            )}
                          </View>
                        )}

                        {/* Dec 2026: Case Presentation — the whole case, available once Phase 4 is complete */}
                        {(["completed", "pending_end_treatment_supervisor", "pending_end_treatment_incharge"].includes(procedure.status) ||
                          !!procedure.treatment_completed_at) && (
                          <CasePresentationSection procedureId={String(id)} kind="case" accent={THEME.colors.warning} />
                        )}
                      </>
                    )}
                  </>
                );
              })()}

            {procedure.stage2_surgical_remark && !procedure.phase3_data && (
              <View style={styles.section}>
                <Text accessibilityRole="header" style={styles.sectionTitle}>
                  Phase 3 Surgical Remarks
                </Text>
                <Text style={styles.specText}>
                  {procedure.stage2_surgical_remark}
                </Text>
              </View>
            )}

            {procedure.stage2_prosthetic_remark &&
              !procedure.phase4_step1_data && (
                <View style={styles.section}>
                  <Text accessibilityRole="header" style={styles.sectionTitle}>
                    Phase 4 Prosthetic Remarks
                  </Text>
                  <Text style={styles.specText}>
                    {procedure.stage2_prosthetic_remark}
                  </Text>
                </View>
              )}

            {procedure.rejection_reason && (
              <View style={[styles.section, styles.rejectionSection]}>
                <Text accessibilityRole="header" style={styles.sectionTitle}>Rejection Reason</Text>
                <Text style={styles.rejectionText}>
                  {procedure.rejection_reason}
                </Text>
              </View>
            )}

            {procedure.stage2_surgical_rejection_reason && (
              <View style={[styles.section, styles.rejectionSection]}>
                <Text accessibilityRole="header" style={styles.sectionTitle}>
                  Phase 3 - Rejection Reason
                </Text>
                <Text style={styles.rejectionText}>
                  {procedure.stage2_surgical_rejection_reason}
                </Text>
                {procedure.stage2_surgical_rejected_by && (
                  <Text
                    style={[
                      styles.rejectionText,
                      { marginTop: 4, fontStyle: "italic" },
                    ]}
                  >
                    Rejected by: {procedure.stage2_surgical_rejected_by}
                  </Text>
                )}
              </View>
            )}

            {procedure.stage2_prosthetic_rejection_reason && (
              <View style={[styles.section, styles.rejectionSection]}>
                <Text accessibilityRole="header" style={styles.sectionTitle}>
                  Phase 4 - Rejection Reason
                </Text>
                <Text style={styles.rejectionText}>
                  {procedure.stage2_prosthetic_rejection_reason}
                </Text>
                {procedure.stage2_prosthetic_rejected_by && (
                  <Text
                    style={[
                      styles.rejectionText,
                      { marginTop: 4, fontStyle: "italic" },
                    ]}
                  >
                    Rejected by: {procedure.stage2_prosthetic_rejected_by}
                  </Text>
                )}
              </View>
            )}

            {procedure.checklist && (
              <>
                {renderChecklistSection(
                  "surgical",
                  "Phase 2: Surgical Protocol",
                )}
                {renderChecklistSection(
                  "second_stage",
                  "Phase 3: Healing and Second Stage Surgery",
                )}
                {renderChecklistSection(
                  "prosthetic_phase",
                  "Phase 4: Prosthetic Rehabilitation",
                )}
              </>
            )}

            {/* iter-209: removed the bottom yellow Case Completed badge — its
            facts (case ID, operator, procedure, implant count, completion
            date) are now merged into the green Treatment Complete banner
            at the top of the page so the case summary lives in one place. */}

            {/* ── APPROVAL SECTION (Phase 2-4) ── */}
            {procedure.status !== "pending_phase1" && (
              <>
                <View ref={anchorRef("anchor-approve")} collapsable={false} testID="anchor-approve" data-testid="anchor-approve" />
                {renderApprovalActions()}
              </>
            )}

            {/* iter-385: Transfer Case approval card + Student Contribution
            Timeline — shown for every stakeholder (initiator, recipient,
            supervisor, in-charge) when a transfer is active or has ever
            happened on this case. Placed right after the phase
            approve/reject section so it reads as the next thing needing
            attention, matching the Phase 1-4 approval UX. */}
            <View
              onLayout={(e) => {
                transferAnchorY.current = e.nativeEvent.layout.y;
              }}
              data-testid="transfer-anchor"
              testID="transfer-anchor"
            >
              <TransferApprovalCard
                procedure={procedure}
                onChanged={() => loadProcedure()}
              />
            </View>
            <ContributionTimelineCard procedureId={id as string} />
            {/* iter-393: Pre-Implant Augmentation — round status, Step 1/2/3
                launch buttons, faculty approve/reject, and the Phase-2 review
                summary once Step 3 is approved and Phase 1 has resumed. */}
            <AugmentationSection
              procedure={procedure}
              onChanged={() => loadProcedure()}
            />
            <AugmentationPhase2Review procedure={procedure} />
            {/* iter-393 Fix #3: enforced gate — when an approved augmentation
                round exists, this is the ONLY entry point into Phase 2 (the
                standalone "PHASE 1 APPROVED" button above is suppressed via
                hasApprovedAugmentationGate()). Attached immediately below the
                review card so the summary can't be scrolled past. Same
                consent-form gating as the routine entry point. */}
            {canSubmitPhase2() && hasApprovedAugmentationGate() && (
              <View
                style={styles.phase2ButtonContainer}
                testID="aug-phase2-entry-cta"
              >
                {procedure.patient_consent_form ? (
                  <>
                    <TouchableOpacity accessibilityRole="button"
                      style={styles.phase2Button}
                      onPress={() =>
                        router.push(`/procedures/submit-phase2/${id}`)
                      }
                      data-testid="aug-phase2-submit-btn"
                    >
                      <Ionicons
                        name="checkmark-circle"
                        size={24}
                        color={THEME.colors.textInverse}
                      />
                      <View style={styles.phase2ButtonTextContainer}>
                        <Text style={styles.phase2ButtonTitle}>
                          PROCEED TO PHASE 2
                        </Text>
                        <Text style={styles.phase2ButtonSubtitle}>
                          Bone graft reviewed & approved — tap to complete Phase
                          2 - Implant Surgery
                        </Text>
                      </View>
                      <Ionicons name="chevron-forward" size={24} color={THEME.colors.textInverse} />
                    </TouchableOpacity>
                    {user?.role !== "nurse" &&
                      procedure.instruments_autoclaved?.marked && (
                        <View
                          style={styles.autoclaveBadge}
                          testID="aug-instruments-autoclaved-badge"
                        >
                          <View style={styles.autoclaveBadgeIcon}>
                            <Ionicons
                              name="shield-checkmark"
                              size={16}
                              color={THEME.colors.textInverse}
                            />
                          </View>
                          <View style={styles.autoclaveBadgeTextWrap}>
                            <Text style={styles.autoclaveBadgeTitle}>
                              {term("Nurse has prepped instruments")}
                            </Text>
                            <Text
                              style={styles.autoclaveBadgeSub}
                              numberOfLines={1}
                            >
                              Autoclaved
                              {procedure.instruments_autoclaved?.marked_by_name
                                ? ` by ${procedure.instruments_autoclaved.marked_by_name}`
                                : ""}
                              {procedure.instruments_autoclaved?.marked_at
                                ? ` · ${format(new Date(procedure.instruments_autoclaved.marked_at), "MMM dd · hh:mm a")}`
                                : ""}
                            </Text>
                          </View>
                        </View>
                      )}
                  </>
                ) : (
                  <TouchableOpacity accessibilityRole="button"
                    style={[
                      styles.phase2Button,
                      {
                        backgroundColor: uploadingConsent
                          ? THEME.colors.primaryMuted
                          : THEME.colors.primary,
                      },
                    ]}
                    onPress={uploadConsentForProcedure}
                    disabled={uploadingConsent}
                    data-testid="aug-upload-consent-phase2-btn"
                  >
                    {uploadingConsent ? (
                      <ActivityIndicator size="small" color={THEME.colors.textInverse} />
                    ) : (
                      <Ionicons name="cloud-upload" size={22} color={THEME.colors.textInverse} />
                    )}
                    <View style={styles.phase2ButtonTextContainer}>
                      <Text
                        style={[styles.phase2ButtonTitle, { fontSize: 15 }]}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                      >
                        UPLOAD CONSENT FORM
                      </Text>
                      <Text
                        style={styles.phase2ButtonSubtitle}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                      >
                        Phase 2 unlocks once the signed consent is uploaded
                      </Text>
                    </View>
                    {!uploadingConsent && (
                      <Ionicons name="chevron-forward" size={22} color={THEME.colors.textInverse} />
                    )}
                  </TouchableOpacity>
                )}
              </View>
            )}
            <View ref={anchorRef("anchor-followup")} collapsable={false} testID="anchor-followup" data-testid="anchor-followup" />
            {!procedure.viewer_is_assistant && (
              <FollowUpSection
                procedure={procedure}
                onChanged={() => loadProcedure()}
              />
            )}
            {user?.role !== "nurse" && photoPhaseVisible(procedure.status, 5) && (
              <LoadingDatesCard procedureId={String(id)} refreshKey={torqueVersion} />
            )}
            {!procedure.viewer_is_assistant && user?.role !== "nurse" && photoPhaseVisible(procedure.status, 5) && (
              <ScrewCheckSection procedureId={String(id)} visits={(procedure.followups || []).filter((f: any) => f.status !== "rejected")} />
            )}
            {user?.role !== "nurse" && photoPhaseVisible(procedure.status, 5) && (
              <TorqueComparisonCard procedureId={String(id)} refreshKey={torqueVersion} />
            )}
            {!procedure.viewer_is_assistant && user?.role !== "nurse" && photoPhaseVisible(procedure.status, 5) && (
              <View style={{ marginHorizontal: 12 }}>
                <PatientPhotographSection procedureId={String(id)} phase={5} embedded onChanged={() => loadProcedure()} />
              </View>
            )}
            {/* Implant Planning - Standalone Section.
            iter-223: hidden for existing-implant cases — those have the
            implants pre-captured in `procedure.existing_implants[]` and the
            implant-planning UI doesn't apply (no Add Implant / Pending).
            Also hidden while a Pre-Implant Augmentation round is in progress
            (status "augmentation_in_progress") — the implant type/site
            isn't chosen yet at that point, planning only becomes relevant
            once "Proceed to Phase 2" restarts the real Phase 1 workflow. */}
            {procedure.status !== "pending_phase1" &&
              procedure.status !== "augmentation_in_progress" &&
              procedure.case_origin !== "existing_implants" && (
                <CaseImplantPlanning
                  procedureId={id as string}
                  isOwner={user?.id === procedure.student_id}
                  userRole={user?.role || ""}
                  torqueValues={procedure.torque_values}
                  procedureStatus={procedure.status}
                  procedureType={procedure.implant_procedure_type}
                  patientName={procedure.patient_name}
                  patientId={procedure.patient_id}
                  procedureDate={procedure.procedure_date}
                  missingTeeth={procedure.missing_teeth}
                />
              )}

            {/* iter-277: Implant edit history audit trail — visible to everyone
            who can view the case. Only renders when there's at least one
            edit logged (which only happens after Phase 1 approval). */}
            {Array.isArray(procedure.implant_edit_history) &&
              procedure.implant_edit_history.length > 0 && (
                <View
                  style={resStyles.editHistoryWrap}
                  data-testid="implant-edit-history"
                >
                  <View style={resStyles.editHistoryHeader}>
                    <Ionicons
                      name="git-commit-outline"
                      size={16}
                      color={THEME.colors.primary}
                    />
                    <Text style={resStyles.editHistoryTitle}>
                      Implant edit history
                    </Text>
                    <View style={resStyles.editHistoryCountChip}>
                      <Text style={resStyles.editHistoryCountTxt}>
                        {procedure.implant_edit_history.length}
                      </Text>
                    </View>
                  </View>
                  {procedure.implant_edit_history
                    .slice()
                    .reverse()
                    .map((h: any, idx: number) => (
                      <View key={h.id || idx} style={resStyles.editHistoryItem}>
                        <View style={resStyles.editHistoryItemHeader}>
                          <Text style={resStyles.editHistoryPosition}>
                            Implant {h.position}
                          </Text>
                          <View
                            style={[
                              resStyles.editHistoryKindChip,
                              h.kind === "added"
                                ? resStyles.kindAdded
                                : h.kind === "removed"
                                  ? resStyles.kindRemoved
                                  : resStyles.kindEdited,
                            ]}
                          >
                            <Text style={resStyles.editHistoryKindTxt}>
                              {h.kind === "added"
                                ? "Added"
                                : h.kind === "removed"
                                  ? "Removed"
                                  : "Edited"}
                            </Text>
                          </View>
                        </View>
                        {h.kind === "edited" && h.changes ? (
                          <View style={resStyles.editChangesList}>
                            {Object.entries(h.changes).map(
                              ([field, diff]: [string, any]) => (
                                <Text
                                  key={field}
                                  style={resStyles.editChangeLine}
                                >
                                  <Text style={{ fontWeight: "700" }}>
                                    {field.replace(/_/g, " ")}:
                                  </Text>
                                  <Text style={resStyles.editChangeFrom}>
                                    {" "}
                                    {String(diff.from ?? "—")}
                                  </Text>
                                  <Text> → </Text>
                                  <Text style={resStyles.editChangeTo}>
                                    {String(diff.to ?? "—")}
                                  </Text>
                                </Text>
                              ),
                            )}
                          </View>
                        ) : null}
                        {(h.kind === "added" || h.kind === "removed") &&
                        h.snapshot ? (
                          <Text style={resStyles.editChangeLine}>
                            {h.snapshot.brand} {h.snapshot.system} · D{" "}
                            {h.snapshot.diameter}mm × L {h.snapshot.length}mm
                          </Text>
                        ) : null}
                        <Text
                          style={resStyles.editHistoryMeta}
                          numberOfLines={2}
                        >
                          by {h.by_user_name || "Unknown"}
                          {h.by_user_role
                            ? ` · ${String(h.by_user_role).replace(/_/g, " ")}`
                            : ""}
                          {h.at ? ` · ${new Date(h.at).toLocaleString()}` : ""}
                        </Text>
                      </View>
                    ))}
                </View>
              )}

            {/* AI Clinical Summary Card — persistent + editable + included in PDF */}
            {(procedure.ai_case_summary || aiSummary) && !editingAiClinical ? (
              <View
                style={{
                  marginHorizontal: 16,
                  marginBottom: 16,
                  backgroundColor: THEME.colors.primaryLight,
                  borderRadius: 14,
                  padding: 16,
                  borderLeftWidth: 4,
                  borderLeftColor: THEME.colors.primary,
                }}
                testID="ai-summary-card"
              >
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    marginBottom: 10,
                  }}
                >
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 8,
                    }}
                  >
                    <Ionicons name="sparkles" size={16} color={THEME.colors.primary} />
                    <Text
                      style={{
                        fontSize: 14,
                        fontWeight: "700",
                        color: THEME.colors.primary,
                      }}
                    >
                      AI Clinical Summary
                    </Text>
                  </View>
                  {user?.role !== "nurse" && procedure.ai_case_summary && (
                    <View style={{ flexDirection: "row", gap: 8 }}>
                      <TouchableOpacity accessibilityRole="button" accessibilityLabel="Edit"
                        onPress={() => {
                          setAiClinicalDraft(procedure.ai_case_summary || "");
                          setEditingAiClinical(true);
                        }}
                        style={{ padding: 4 }}
                        testID="ai-clinical-edit-btn"
                      >
                        <Ionicons name="pencil" size={18} color={THEME.colors.primary} />
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
                <Text
                  style={{ fontSize: 13, color: THEME.colors.textBody, lineHeight: 20 }}
                >
                  {procedure.ai_case_summary || aiSummary}
                </Text>
              </View>
            ) : null}

            {/* AI Clinical Summary — edit mode */}
            {editingAiClinical && (
              <View
                style={{
                  marginHorizontal: 16,
                  marginBottom: 16,
                  backgroundColor: THEME.colors.primaryLight,
                  borderRadius: 14,
                  padding: 16,
                  borderLeftWidth: 4,
                  borderLeftColor: THEME.colors.primary,
                }}
                testID="ai-summary-edit-card"
              >
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 8,
                    marginBottom: 10,
                  }}
                >
                  <Ionicons name="sparkles" size={16} color={THEME.colors.primary} />
                  <Text
                    style={{
                      fontSize: 14,
                      fontWeight: "700",
                      color: THEME.colors.primary,
                    }}
                  >
                    Edit AI Clinical Summary
                  </Text>
                </View>
                <TextInput
                  style={{
                    borderWidth: 1.5,
                    borderColor: THEME.colors.primaryBorder,
                    borderRadius: 10,
                    padding: 12,
                    fontSize: 13,
                    backgroundColor: THEME.colors.surface,
                    minHeight: 200,
                    textAlignVertical: "top",
                    color: THEME.colors.textBody,
                    lineHeight: 20,
                  }}
                  value={aiClinicalDraft}
                  onChangeText={setAiClinicalDraft}
                  multiline
                  testID="ai-clinical-edit-input"
                />
                <View
                  style={{
                    flexDirection: "row",
                    justifyContent: "flex-end",
                    gap: 10,
                    marginTop: 10,
                  }}
                >
                  <TouchableOpacity accessibilityRole="button"
                    onPress={() => {
                      setEditingAiClinical(false);
                      setAiClinicalDraft("");
                    }}
                    disabled={aiSavingClinical}
                    style={{
                      paddingVertical: 10,
                      paddingHorizontal: 16,
                      borderRadius: 8,
                      backgroundColor: THEME.colors.surfaceMuted,
                    }}
                    testID="ai-clinical-cancel-btn"
                  >
                    <Text
                      style={{
                        fontSize: 13,
                        fontWeight: "700",
                        color: THEME.colors.textSecondary,
                      }}
                    >
                      Cancel
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity accessibilityRole="button"
                    onPress={() =>
                      saveAiSummary("case_summary", aiClinicalDraft)
                    }
                    disabled={aiSavingClinical}
                    style={{
                      paddingVertical: 10,
                      paddingHorizontal: 16,
                      borderRadius: 8,
                      backgroundColor: THEME.colors.primary,
                      opacity: aiSavingClinical ? 0.6 : 1,
                    }}
                    testID="ai-clinical-save-btn"
                  >
                    {aiSavingClinical ? (
                      <ActivityIndicator color={THEME.colors.textInverse} size="small" />
                    ) : (
                      <Text
                        style={{
                          fontSize: 13,
                          fontWeight: "700",
                          color: THEME.colors.textInverse,
                        }}
                      >
                        Save
                      </Text>
                    )}
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {/* Edit History Footer — tappable, opens full timeline modal. Visible to all viewers including students. */}
            {procedure.last_edited_by && procedure.last_edited_at && (
              <TouchableOpacity accessibilityRole="button"
                style={styles.editHistoryFooter}
                onPress={() => setShowEditHistory(true)}
                activeOpacity={0.7}
                data-testid="edit-history-footer"
              >
                <Ionicons name="create-outline" size={14} color={THEME.colors.textMuted} />
                <Text style={styles.editHistoryText}>
                  Last edited by{" "}
                  <Text style={styles.editHistoryName}>
                    {procedure.last_edited_by}
                  </Text>
                  {" on "}
                  <Text style={styles.editHistoryDate}>
                    {format(
                      new Date(procedure.last_edited_at),
                      "MMM dd, yyyy • hh:mm a",
                    )}
                  </Text>
                </Text>
                {(procedure.edit_log?.length || 0) > 0 && (
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 4,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 12,
                        color: THEME.colors.primary,
                        fontWeight: "700",
                      }}
                    >
                      View history
                    </Text>
                    <Ionicons
                      name="chevron-forward"
                      size={12}
                      color={THEME.colors.primary}
                    />
                  </View>
                )}
              </TouchableOpacity>
            )}

            {/* Extra bottom spacing for the fixed buttons */}
            <View
              style={{ height: canExportPDF() || canViewAiSummary() ? 70 : 10 }}
            />
          </ScrollView>
        </KeyboardAvoidingView>

        {/* Implant In-Charge "Edit Patient Consent Form" bottom-sheet.
          Opens on non-owner cases so the In-Charge can override the consent
          without leaving the screen. Any replacement triggers an edit_log
          entry on the backend (same code path as the scheduler). */}
        <Modal
          visible={showInchargeConsentEdit}
          animationType="slide"
          transparent
          onRequestClose={() => setShowInchargeConsentEdit(false)}
        >
<ToastHost />
          <View
            style={{
              flex: 1,
              backgroundColor: "rgba(0,0,0,0.5)",
              justifyContent: "flex-end",
            }}
          >
            <View
              style={{
                backgroundColor: THEME.colors.surface,
                borderTopLeftRadius: 20,
                borderTopRightRadius: 20,
                paddingBottom: 24,
              }}
            >
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  paddingHorizontal: 20,
                  paddingVertical: 16,
                  borderBottomWidth: 1,
                  borderBottomColor: THEME.colors.borderLight,
                }}
              >
                <View
                  style={{ flexDirection: "row", alignItems: "center", gap: 8 }}
                >
                  <Ionicons name="create-outline" size={22} color={THEME.colors.primary} />
                  <Text
                    style={{
                      fontSize: 17,
                      fontWeight: "700",
                      color: THEME.colors.primaryDark,
                    }}
                  >
                    Edit Patient Consent Form
                  </Text>
                </View>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="Clear"
                  onPress={() => setShowInchargeConsentEdit(false)}
                  style={{ padding: 4 }}
                  testID="close-incharge-consent-edit"
                >
                  <Ionicons name="close-circle" size={28} color={THEME.colors.textMuted} />
                </TouchableOpacity>
              </View>
              <View style={{ padding: 16, gap: 10 }}>
                <TouchableOpacity accessibilityRole="button"
                  style={[
                    styles.consentActionBtn,
                    styles.consentActionBtnSecondary,
                  ]}
                  onPress={async () => {
                    setShowInchargeConsentEdit(false);
                    await downloadConsentTemplate(id as string);
                  }}
                  activeOpacity={0.85}
                  testID="incharge-reprint-consent-btn"
                >
                  <Ionicons name="print-outline" size={16} color={THEME.colors.textInverse} />
                  <Text style={styles.consentActionBtnTextSecondary}>
                    Reprint Consent Form
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity accessibilityRole="button"
                  style={[
                    styles.consentActionBtn,
                    styles.consentActionBtnPrimary,
                    uploadingConsent && styles.buttonDisabled,
                  ]}
                  disabled={uploadingConsent}
                  onPress={async () => {
                    setShowInchargeConsentEdit(false);
                    await uploadConsentForProcedure();
                  }}
                  activeOpacity={0.85}
                  testID="incharge-upload-consent-btn"
                >
                  {uploadingConsent ? (
                    <ActivityIndicator color={THEME.colors.textInverse} size="small" />
                  ) : (
                    <>
                      <Ionicons
                        name="cloud-upload-outline"
                        size={16}
                        color={THEME.colors.textInverse}
                      />
                      <Text style={styles.consentActionBtnText}>
                        Upload Consent Form
                      </Text>
                    </>
                  )}
                </TouchableOpacity>
                <Text
                  style={{
                    fontSize: 12,
                    color: THEME.colors.textMuted,
                    textAlign: "center",
                    marginTop: 4,
                    fontStyle: "italic",
                  }}
                >
                  Any replacement is logged in the case's edit history with your
                  name and timestamp.
                </Text>
              </View>
            </View>
          </View>
        </Modal>

        {/* Edit History Timeline Modal */}
        <Modal
          visible={showEditHistory}
          animationType="slide"
          transparent
          onRequestClose={() => setShowEditHistory(false)}
        >
<ToastHost />
          <View
            style={{
              flex: 1,
              backgroundColor: "rgba(0,0,0,0.5)",
              justifyContent: "flex-end",
            }}
          >
            <View
              style={{
                backgroundColor: THEME.colors.surface,
                borderTopLeftRadius: 20,
                borderTopRightRadius: 20,
                maxHeight: "85%",
                paddingBottom: 20,
              }}
            >
              {/* Header */}
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  paddingHorizontal: 20,
                  paddingVertical: 16,
                  borderBottomWidth: 1,
                  borderBottomColor: THEME.colors.borderLight,
                }}
              >
                <View
                  style={{ flexDirection: "row", alignItems: "center", gap: 8 }}
                >
                  <Ionicons name="time-outline" size={22} color={THEME.colors.primary} />
                  <Text
                    style={{
                      fontSize: 17,
                      fontWeight: "700",
                      color: THEME.colors.primaryDark,
                    }}
                  >
                    Edit History
                  </Text>
                </View>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="Clear"
                  onPress={() => setShowEditHistory(false)}
                  style={{ padding: 4 }}
                  data-testid="close-edit-history"
                >
                  <Ionicons name="close-circle" size={28} color={THEME.colors.textMuted} />
                </TouchableOpacity>
              </View>
              {/* Timeline */}
              <ScrollView contentContainerStyle={{ padding: 16 }}>
                {(procedure.edit_log?.length || 0) === 0 ? (
                  <View style={{ alignItems: "center", padding: 30 }}>
                    <Ionicons
                      name="document-outline"
                      size={40}
                      color={THEME.colors.iconMuted}
                    />
                    <Text
                      style={{
                        fontSize: 14,
                        color: THEME.colors.textMuted,
                        marginTop: 10,
                        textAlign: "center",
                      }}
                    >
                      No detailed edit history yet. Future edits will be logged
                      here.
                    </Text>
                  </View>
                ) : (
                  [...procedure.edit_log]
                    .reverse()
                    .map((entry: any, idx: number) => {
                      const fmt = (v: any): string => {
                        if (v === null || v === undefined || v === "")
                          return "—";
                        if (typeof v === "boolean") return v ? "Yes" : "No";
                        if (Array.isArray(v)) return v.join(", ") || "—";
                        if (typeof v === "object") return JSON.stringify(v);
                        return String(v);
                      };
                      const fieldLabel = entry.field
                        .replace(/^phase2_data\./, "Phase 2 · ")
                        .replace(/^phase3_data\./, "Phase 3 · ")
                        .replace(/^phase4_step1_data\./, "Phase 4 · ")
                        .replace(/^medical_assessment\./, "Medical · ")
                        .replace(/_/g, " ")
                        .replace(/\b\w/g, (c: string) => c.toUpperCase());
                      const roleLabel =
                        entry.edited_by_role === "implant_incharge"
                          ? term("Implant In-Charge")
                          : entry.edited_by_role === "supervisor"
                            ? term("Supervisor")
                            : entry.edited_by_role === "student"
                              ? term("Student")
                              : "";
                      return (
                        <View
                          key={idx}
                          style={{ flexDirection: "row", marginBottom: 14 }}
                          data-testid={`edit-log-entry-${idx}`}
                        >
                          {/* Timeline dot + line */}
                          <View
                            style={{ alignItems: "center", marginRight: 12 }}
                          >
                            <View
                              style={{
                                width: 10,
                                height: 10,
                                borderRadius: 5,
                                backgroundColor: THEME.colors.primary,
                                marginTop: 6,
                              }}
                            />
                            {idx < procedure.edit_log.length - 1 && (
                              <View
                                style={{
                                  width: 2,
                                  flex: 1,
                                  backgroundColor: THEME.colors.borderStrong,
                                  marginTop: 2,
                                }}
                              />
                            )}
                          </View>
                          {/* Entry card */}
                          <View
                            style={{
                              flex: 1,
                              backgroundColor: THEME.colors.surfaceSubtle,
                              borderRadius: 10,
                              padding: 12,
                              borderLeftWidth: 3,
                              borderLeftColor: THEME.colors.primary,
                            }}
                          >
                            <Text
                              style={{
                                fontSize: 13,
                                fontWeight: "700",
                                color: THEME.colors.primaryDark,
                                marginBottom: 4,
                              }}
                            >
                              {fieldLabel}
                            </Text>
                            <View
                              style={{
                                flexDirection: "row",
                                alignItems: "center",
                                flexWrap: "wrap",
                                gap: 4,
                                marginBottom: 6,
                              }}
                            >
                              <Text
                                style={{
                                  fontSize: 12,
                                  color: THEME.colors.textMuted,
                                  textDecorationLine: "line-through",
                                  maxWidth: "45%",
                                }}
                                numberOfLines={2}
                              >
                                {fmt(entry.old_value)}
                              </Text>
                              <Ionicons
                                name="arrow-forward"
                                size={12}
                                color={THEME.colors.textSecondary}
                              />
                              <Text
                                style={{
                                  fontSize: 12,
                                  color: THEME.colors.success,
                                  fontWeight: "600",
                                  maxWidth: "45%",
                                }}
                                numberOfLines={2}
                              >
                                {fmt(entry.new_value)}
                              </Text>
                            </View>
                            <View
                              style={{
                                flexDirection: "row",
                                alignItems: "center",
                                gap: 6,
                              }}
                            >
                              <Ionicons
                                name="person-circle-outline"
                                size={13}
                                color={THEME.colors.textMuted}
                              />
                              <Text style={{ fontSize: 12, color: THEME.colors.textSecondary }}>
                                {entry.edited_by}
                                {roleLabel ? ` · ${roleLabel}` : ""}
                              </Text>
                              <Text style={{ fontSize: 12, color: THEME.colors.textMuted }}>
                                ·
                              </Text>
                              <Text style={{ fontSize: 12, color: THEME.colors.textMuted }}>
                                {entry.edited_at
                                  ? format(
                                      new Date(entry.edited_at),
                                      "MMM dd, hh:mm a",
                                    )
                                  : ""}
                              </Text>
                            </View>
                          </View>
                        </View>
                      );
                    })
                )}
              </ScrollView>
              {/* Close button */}
              <TouchableOpacity accessibilityRole="button"
                onPress={() => setShowEditHistory(false)}
                style={{
                  marginHorizontal: 20,
                  marginTop: 8,
                  backgroundColor: THEME.colors.primary,
                  borderRadius: 10,
                  paddingVertical: 12,
                  alignItems: "center",
                }}
                data-testid="close-edit-history-btn"
              >
                <Text
                  style={{ color: THEME.colors.textInverse, fontSize: 14, fontWeight: "700" }}
                >
                  Close
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>

        {/* Fixed bottom bar — compact centered action buttons */}
        {(canExportPDF() || canViewAiSummary()) && (
          <View style={styles.bottomBar}>
            <View
              style={{
                flexDirection: "row",
                justifyContent: "center",
                gap: 10,
                paddingHorizontal: 30,
              }}
            >
              {canExportPDF() && (
                <ExportPrintMenu
                  label="EXPORT / PRINT"
                  buttonStyle={[
                    styles.barButtonCompact,
                    { backgroundColor: THEME.colors.primary, flex: 1 },
                  ]}
                  textStyle={styles.barButtonTextCompact}
                  triggerIconSize={14}
                  loading={pdfLoading}
                  disabled={pdfLoading}
                  testID="case-report-export-print-btn"
                  popoverTitle="Case Report"
                  printLabel="Print Case Report"
                  exportLabel="Export Case Report PDF"
                  onPrint={async () => {
                    setPdfLoading(true);
                    try {
                      await printProcedurePDF(procedure);
                    } finally {
                      setPdfLoading(false);
                    }
                  }}
                  onExport={handleExportPDF}
                />
              )}
              {canViewAiSummary() && (
                <TouchableOpacity accessibilityRole="button"
                  style={[
                    styles.barButtonCompact,
                    { backgroundColor: THEME.colors.primaryDark },
                    aiSummaryLoading && styles.buttonDisabled,
                  ]}
                  onPress={async () => {
                    setAiSummaryLoading(true);
                    try {
                      await api.post("/ai/case-summary", {
                        procedure_id: procedure.id || procedure._id,
                      });
                      await loadProcedure();
                    } catch (e: any) {
                      notify(
                        "Error",
                        e.response?.data?.detail ||
                          "Failed to generate summary",
                      );
                    } finally {
                      setAiSummaryLoading(false);
                    }
                  }}
                  disabled={aiSummaryLoading}
                  data-testid="ai-summary-btn"
                >
                  {aiSummaryLoading ? (
                    <ActivityIndicator color={THEME.colors.textInverse} size="small" />
                  ) : (
                    <>
                      <Ionicons name="sparkles" size={14} color={THEME.colors.textInverse} />
                      <Text style={styles.barButtonTextCompact}>
                        {procedure.ai_case_summary ? "REGEN AI" : "AI SUMMARY"}
                      </Text>
                    </>
                  )}
                </TouchableOpacity>
              )}
            </View>
          </View>
        )}

        {/* iter-255 / iter-276: Floating AI Chat FAB — visually identical to the Home
          Screen "Ask Implanr AI" bubble (sparkles icon, #1565C0). Pulse
          removed in iter-276 — bubble stays stable for a calmer UX.
          Hidden for nurses (they don't use AI clinical tooling). */}
        {/* Implanr Tutor — opens this case's tutor (students, faculty in college accounts). */}
        {canUseTutor(user) && (procedure.implant_plans || []).length > 0 && (
          <View style={{ position: "absolute", bottom: 160, right: 18, zIndex: 9999 }} pointerEvents="box-none">
            <TouchableOpacity
              style={{
                width: 56, height: 56, borderRadius: 28, backgroundColor: THEME.colors.teal,
                justifyContent: "center", alignItems: "center",
                shadowColor: THEME.colors.black, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.25, shadowRadius: 8, elevation: 6,
              }}
              onPress={() => router.push(`/tutor/${id}` as any)}
              testID="tutor-fab"
              accessibilityRole="button"
              accessibilityLabel="Open Implanr Tutor for this case"
            >
              <Ionicons name="school" size={24} color={THEME.colors.textInverse} />
            </TouchableOpacity>
          </View>
        )}

        {procedure.status !== "draft" && user?.role !== "nurse" && (
          <View
            style={{
              position: "absolute",
              bottom: 92,
              right: 18,
              zIndex: 9999,
            }}
            pointerEvents="box-none"
          >
            <TouchableOpacity
              style={{
                width: 56,
                height: 56,
                borderRadius: 28,
                backgroundColor: THEME.colors.primary,
                justifyContent: "center",
                alignItems: "center",
                shadowColor: THEME.colors.black,
                shadowOffset: { width: 0, height: 4 },
                shadowOpacity: 0.25,
                shadowRadius: 8,
                elevation: 6,
              }}
              onPress={() => setAiChatVisible(true)}
              testID="ai-chat-fab"
              data-testid="ai-chat-fab"
              accessibilityRole="button"
              accessibilityLabel="Ask Implanr AI"
            >
              <Ionicons name="sparkles" size={24} color={THEME.colors.textInverse} />
            </TouchableOpacity>
          </View>
        )}

        {/* AI Chat Modal */}
        <Modal visible={aiChatVisible} animationType="slide" transparent>
<ToastHost />
          <View
            style={{
              flex: 1,
              backgroundColor: "rgba(0,0,0,0.5)",
              justifyContent: "flex-end",
            }}
          >
            <KeyboardAvoidingView
              behavior={Platform.OS === "ios" ? "padding" : "height"}
              keyboardVerticalOffset={Platform.OS === "ios" ? 0 : 0}
              style={{
                maxHeight: "85%",
                minHeight: "60%",
                backgroundColor: THEME.colors.surface,
                borderTopLeftRadius: 20,
                borderTopRightRadius: 20,
                overflow: "hidden",
              }}
            >
              {/* Chat Header */}
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  paddingHorizontal: 16,
                  paddingVertical: 14,
                  backgroundColor: THEME.colors.primaryDark,
                }}
              >
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 10,
                  }}
                >
                  <Ionicons name="sparkles" size={20} color={THEME.colors.textInverse} />
                  <Text
                    style={{ fontSize: 16, fontWeight: "700", color: THEME.colors.textInverse }}
                  >
                    Ask Implanr AI
                  </Text>
                </View>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close"
                  onPress={() => setAiChatVisible(false)}
                  data-testid="ai-chat-close"
                >
                  <Ionicons name="close" size={24} color={THEME.colors.textInverse} />
                </TouchableOpacity>
              </View>

              {/* Chat Messages */}
              <ScrollView
                ref={aiChatScrollRef}
                style={{ flex: 1, paddingHorizontal: 16, paddingTop: 12 }}
                contentContainerStyle={{ paddingBottom: 24, flexGrow: 1 }}
                keyboardShouldPersistTaps="handled"
                onContentSizeChange={() =>
                  aiChatScrollRef.current?.scrollToEnd({ animated: true })
                }
              >
                {aiChatHistory.length === 0 && (
                  <View style={{ alignItems: "center", paddingVertical: 30 }}>
                    <Ionicons
                      name="chatbubble-ellipses-outline"
                      size={40}
                      color={THEME.colors.iconMuted}
                    />
                    <Text
                      style={{
                        fontSize: 14,
                        color: THEME.colors.textMuted,
                        marginTop: 10,
                        textAlign: "center",
                      }}
                    >
                      Ask me anything about this case.{"\n"}e.g. "Can I
                      immediately load?" or "Is grafting needed?"
                    </Text>
                  </View>
                )}
                {aiChatHistory.map((msg: any, idx: number) => (
                  <View
                    key={idx}
                    style={{
                      alignItems:
                        msg.role === "user" ? "flex-end" : "flex-start",
                      marginBottom: 10,
                    }}
                  >
                    <View
                      style={{
                        maxWidth: "85%",
                        backgroundColor:
                          msg.role === "user" ? THEME.colors.primary : THEME.colors.primaryLight,
                        borderRadius: 14,
                        paddingHorizontal: 14,
                        paddingVertical: 10,
                        borderBottomRightRadius: msg.role === "user" ? 4 : 14,
                        borderBottomLeftRadius: msg.role === "user" ? 14 : 4,
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 13,
                          color: msg.role === "user" ? THEME.colors.textInverse : THEME.colors.textBody,
                          lineHeight: 19,
                        }}
                      >
                        {msg.content}
                      </Text>
                    </View>
                  </View>
                ))}
                {aiChatSending && (
                  <View style={{ alignItems: "flex-start", marginBottom: 10 }}>
                    <View
                      style={{
                        backgroundColor: THEME.colors.primaryLight,
                        borderRadius: 14,
                        paddingHorizontal: 14,
                        paddingVertical: 10,
                      }}
                    >
                      <ActivityIndicator color={THEME.colors.primary} size="small" />
                    </View>
                  </View>
                )}
              </ScrollView>

              {/* Chat Input */}
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  paddingHorizontal: 12,
                  paddingVertical: 10,
                  paddingBottom: Platform.OS === "ios" ? 28 : 10,
                  borderTopWidth: 1,
                  borderTopColor: THEME.colors.border,
                  backgroundColor: THEME.colors.surfaceSubtle,
                }}
              >
                <TextInput accessibilityLabel="Ask about this case"
                  style={{
                    flex: 1,
                    backgroundColor: THEME.colors.surface,
                    borderRadius: 20,
                    paddingHorizontal: 16,
                    paddingVertical: 10,
                    fontSize: 14,
                    borderWidth: 1,
                    borderColor: THEME.colors.border,
                    maxHeight: 80,
                  }}
                  value={aiChatInput}
                  onChangeText={setAiChatInput}
                  placeholder="Ask about this case..."
                  placeholderTextColor={THEME.colors.placeholder}
                  multiline
                  data-testid="ai-chat-input"
                />
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="Send"
                  style={{
                    marginLeft: 8,
                    width: 42,
                    height: 42,
                    borderRadius: 21,
                    backgroundColor:
                      aiChatSending || !aiChatInput.trim()
                        ? THEME.colors.iconMuted
                        : THEME.colors.primaryDark,
                    justifyContent: "center",
                    alignItems: "center",
                  }}
                  disabled={aiChatSending || !aiChatInput.trim()}
                  onPress={async () => {
                    const msg = aiChatInput.trim();
                    if (!msg) return;
                    setAiChatSending(true);
                    setAiChatInput("");
                    setAiChatHistory((prev) => [
                      ...prev,
                      { role: "user", content: msg },
                    ]);
                    try {
                      const res = await api.post("/ai/chat", {
                        procedure_id: procedure.id || procedure._id,
                        message: msg,
                      });
                      setAiChatHistory(res.data.history);
                    } catch (e: any) {
                      setAiChatHistory((prev) => [
                        ...prev,
                        {
                          role: "assistant",
                          content:
                            "Sorry, I encountered an error. Please try again.",
                        },
                      ]);
                    } finally {
                      setAiChatSending(false);
                    }
                  }}
                  data-testid="ai-chat-send"
                >
                  <Ionicons name="send" size={18} color={THEME.colors.textInverse} />
                </TouchableOpacity>
              </View>
            </KeyboardAvoidingView>
          </View>
        </Modal>

        {/* Phase 2 edit modal (supervisor/in-charge resolves student's request) */}
        {procedure && (
          <Phase2EditModal
            visible={showPhase2EditModal}
            onClose={() => setShowPhase2EditModal(false)}
            procedureId={String(id)}
            procedure={procedure}
            request={
              Array.isArray(procedure.phase2_edit_requests)
                ? procedure.phase2_edit_requests.find(
                    (r: any) => r?.status === "pending",
                  )
                : null
            }
            onSaved={(updated) => setProcedure(updated)}
          />
        )}

        {/* iter-269: Reschedule surgery date/time modal */}
        {procedure && (
          <RescheduleModal
            visible={showReschedule}
            procedureId={String(id)}
            patientName={procedure.patient_name}
            currentDate={procedure.procedure_date}
            currentTime={procedure.procedure_time}
            onClose={() => setShowReschedule(false)}
            onRescheduled={() => {
              setShowReschedule(false);
              loadProcedure();
            }}
          />
        )}
      </SafeAreaView>
    </EditContext.Provider>
  );
}

// Patient Intra-oral Photograph card — the Phase 1 display, shared so Phase 2,
// Phase 3 and Phase 4 render their photos with exactly the same UI.

function InfoRow({
  icon,
  label,
  value,
  fieldKey,
  onEdit,
  isEditing: isEditingProp,
  editValue: editValueProp,
  onEditChange: onEditChangeProp,
  onSave: onSaveProp,
  onCancel: onCancelProp,
  saving: savingProp,
  readOnly,
}: {
  icon: string;
  label: string;
  value: string;
  fieldKey?: string;
  onEdit?: (key: string, val: string) => void;
  isEditing?: boolean;
  editValue?: string;
  onEditChange?: (v: string) => void;
  onSave?: () => void;
  onCancel?: () => void;
  saving?: boolean;
  readOnly?: boolean;
}) {
  const editCtx = useReactContext(EditContext);

  // Auto-derive fieldKey from label if not provided
  const key =
    fieldKey ||
    label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_|_$/g, "");

  // Use context-based editing if available and no explicit props passed
  const useCtx = editCtx && !onEdit;
  const isEditing = isEditingProp || (useCtx && editCtx.editingField === key);
  const editValue =
    editValueProp ?? (useCtx ? (editCtx.editValues[key] ?? "") : "");
  const saving = savingProp || (useCtx && editCtx.saving);

  const handleStartEdit = () => {
    if (onEdit && fieldKey) {
      onEdit(fieldKey, value);
      return;
    }
    if (useCtx) {
      // Seed edit value from the raw procedure field (not the formatted display text),
      // so dropdown pickers match the stored value correctly.
      const cfg = resolveFieldOptions(key, editCtx.procedure);
      let seed: any;
      if (cfg) {
        if (key.includes(".")) {
          seed = key
            .split(".")
            .reduce(
              (acc: any, part: string) => (acc == null ? undefined : acc[part]),
              editCtx.procedure,
            );
        } else {
          seed = editCtx.procedure?.[key];
        }
        if (cfg.bool) seed = seed === true ? "Yes" : seed === false ? "No" : "";
        else if (cfg.multi) seed = Array.isArray(seed) ? seed : [];
        else seed = seed == null ? "" : String(seed);
        if (cfg.otherKey) {
          const otherSeed = editCtx.procedure?.[cfg.otherKey] ?? "";
          editCtx.setEditValues((prev) => ({
            ...prev,
            [`${key}::other`]: otherSeed,
          }));
        }
      } else {
        seed = value || "";
      }
      editCtx.startEdit(key, seed);
    }
  };
  const handleSave = () => {
    if (onSaveProp) {
      onSaveProp();
      return;
    }
    if (useCtx) editCtx.saveField(key);
  };
  const handleCancel = () => {
    if (onCancelProp) {
      onCancelProp();
      return;
    }
    if (useCtx) editCtx.cancelEdit();
  };
  const handleChange = (v: any) => {
    if (onEditChangeProp) {
      onEditChangeProp(v);
      return;
    }
    if (useCtx) editCtx.setEditValues((prev) => ({ ...prev, [key]: v }));
  };

  const showPencil =
    !readOnly && (editCtx?.isEditMode || !!onEdit) && !isEditing;

  // Resolve picker config if the field has predefined options. Configs without
  // an options list (e.g. numeric free-text like healing_abutment_cuff_height)
  // must fall through to the plain TextInput — feeding them to the picker
  // branch crashes on `undefined.map` and the edit silently dies.
  const rawCfg =
    useCtx && isEditing ? resolveFieldOptions(key, editCtx.procedure) : null;
  const pickerCfg = rawCfg && Array.isArray(rawCfg.options) ? rawCfg : null;
  const isNumericField = !!(rawCfg as any)?.numeric;

  // Normalize options to {value, label}[]
  const normOptions = pickerCfg
    ? (pickerCfg.options as any[]).map((o) =>
        typeof o === "string" ? { value: o, label: o } : o,
      )
    : [];

  return (
    <View style={styles.infoRow}>
      <Ionicons name={icon as any} size={20} color={THEME.colors.textSecondary} />
      <View
        style={[
          styles.infoContent,
          { flexDirection: "row", alignItems: "center", gap: 6 },
        ]}
      >
        {isEditing ? (
          <View style={{ flex: 1 }}>
            <Text style={styles.infoLabel}>{label}</Text>
            {pickerCfg ? (
              // ── Dropdown / Chip Picker ────────────────────────
              <View style={{ marginTop: 6 }}>
                <View
                  style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}
                >
                  {normOptions.map((opt) => {
                    const selected = pickerCfg.multi
                      ? Array.isArray(editValue) &&
                        editValue.includes(opt.value)
                      : editValue === opt.value;
                    return (
                      <TouchableOpacity accessibilityRole="button"
                        key={opt.value}
                        onPress={() => {
                          if (pickerCfg.multi) {
                            const curr = Array.isArray(editValue)
                              ? editValue
                              : [];
                            const next = curr.includes(opt.value)
                              ? curr.filter((v: string) => v !== opt.value)
                              : [...curr, opt.value];
                            handleChange(next);
                          } else {
                            handleChange(opt.value);
                          }
                        }}
                        style={{
                          paddingHorizontal: 12,
                          paddingVertical: 6,
                          borderRadius: 16,
                          borderWidth: 1,
                          borderColor: selected ? THEME.colors.primary : THEME.colors.borderStrong,
                          backgroundColor: selected ? THEME.colors.primary : THEME.colors.surface,
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 12,
                            fontWeight: "600",
                            color: selected ? THEME.colors.textInverse : THEME.colors.textBody,
                          }}
                        >
                          {opt.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
                {pickerCfg.otherKey && editValue === "Other" && (
                  <TextInput accessibilityLabel="Describe the option"
                    style={{
                      marginTop: 8,
                      borderWidth: 1,
                      borderColor: THEME.colors.primary,
                      borderRadius: 8,
                      paddingHorizontal: 10,
                      paddingVertical: 6,
                      fontSize: 13,
                      backgroundColor: THEME.colors.primarySubtle,
                    }}
                    value={String(editCtx?.editValues?.[`${key}::other`] ?? "")}
                    onChangeText={(t) =>
                      editCtx?.setEditValues((prev) => ({
                        ...prev,
                        [`${key}::other`]: t,
                      }))
                    }
                    placeholder="Describe the option"
                    placeholderTextColor={THEME.colors.placeholder}
                    multiline
                    testID={`edit-${key}-other-input`}
                  />
                )}
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 6,
                    marginTop: 8,
                  }}
                >
                  <TouchableOpacity accessibilityRole="button"
                    onPress={handleSave}
                    style={{
                      backgroundColor: THEME.colors.success,
                      borderRadius: 6,
                      paddingHorizontal: 10,
                      paddingVertical: 6,
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 4,
                    }}
                    disabled={!!saving}
                  >
                    {saving ? (
                      <ActivityIndicator size="small" color={THEME.colors.textInverse} />
                    ) : (
                      <Ionicons name="checkmark" size={14} color={THEME.colors.textInverse} />
                    )}
                    <Text
                      style={{ color: THEME.colors.textInverse, fontSize: 12, fontWeight: "700" }}
                    >
                      Save
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity accessibilityRole="button"
                    onPress={handleCancel}
                    style={{
                      backgroundColor: THEME.colors.danger,
                      borderRadius: 6,
                      paddingHorizontal: 10,
                      paddingVertical: 6,
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 4,
                    }}
                  >
                    <Ionicons name="close" size={14} color={THEME.colors.textInverse} />
                    <Text
                      style={{ color: THEME.colors.textInverse, fontSize: 12, fontWeight: "700" }}
                    >
                      Cancel
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : (
              // ── Plain Text Input ─────────────────────────────
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 6,
                  marginTop: 4,
                }}
              >
                <TextInput
                  style={{
                    flex: 1,
                    borderWidth: 1,
                    borderColor: THEME.colors.primary,
                    borderRadius: 8,
                    paddingHorizontal: 10,
                    paddingVertical: 6,
                    fontSize: 13,
                    backgroundColor: THEME.colors.primarySubtle,
                  }}
                  value={String(editValue ?? "")}
                  onChangeText={handleChange}
                  keyboardType={isNumericField ? "decimal-pad" : "default"}
                  autoFocus
                />
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="Save"
                  onPress={handleSave}
                  style={{
                    backgroundColor: THEME.colors.success,
                    borderRadius: 6,
                    padding: 6,
                  }}
                  disabled={!!saving}
                >
                  {saving ? (
                    <ActivityIndicator size="small" color={THEME.colors.textInverse} />
                  ) : (
                    <Ionicons name="checkmark" size={16} color={THEME.colors.textInverse} />
                  )}
                </TouchableOpacity>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close"
                  onPress={handleCancel}
                  style={{
                    backgroundColor: THEME.colors.danger,
                    borderRadius: 6,
                    padding: 6,
                  }}
                >
                  <Ionicons name="close" size={16} color={THEME.colors.textInverse} />
                </TouchableOpacity>
              </View>
            )}
          </View>
        ) : (
          <View style={{ flex: 1 }}>
            <Text style={styles.infoLabel}>{label}</Text>
            <Text style={styles.infoValue}>{value}</Text>
          </View>
        )}
        {showPencil && (
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Edit"
            onPress={handleStartEdit}
            style={{ padding: 4 }}
            data-testid={`edit-field-${key}`}
          >
            <Ionicons name="pencil" size={14} color={THEME.colors.primary} />
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}

// iter-269: reschedule UI styles kept local to avoid bloating the global styles.
const resStyles = StyleSheet.create({
  sectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 6,
  },
  rescheduleBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: THEME.colors.primaryBorder,
    backgroundColor: THEME.colors.primaryLight,
  },
  rescheduleTxt: {
    fontSize: 12,
    fontWeight: "700",
    color: THEME.colors.primary,
    letterSpacing: 0.2,
  },
  historyWrap: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: THEME.colors.borderLight,
    gap: 8,
  },
  historyTitle: {
    fontSize: 12,
    fontWeight: "700",
    color: THEME.colors.textSecondary,
    letterSpacing: 0.4,
    textTransform: "uppercase",
    marginBottom: 4,
  },
  historyItem: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  historyLine: { fontSize: 13, color: THEME.colors.textBody },
  historyMeta: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 1 },
  historyReason: {
    fontSize: 12,
    color: THEME.colors.textBody,
    marginTop: 3,
    fontStyle: "italic",
  },
  // iter-277: implant edit history audit-trail block
  editHistoryWrap: {
    marginHorizontal: 16,
    marginBottom: 16,
    backgroundColor: THEME.colors.surface,
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: THEME.colors.border,
    shadowColor: THEME.colors.black,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  editHistoryHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 10,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.borderLight,
  },
  editHistoryTitle: {
    fontSize: 14,
    fontWeight: "700",
    color: THEME.colors.primary,
    flex: 1,
  },
  editHistoryCountChip: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    backgroundColor: THEME.colors.primaryLight,
    borderRadius: 10,
  },
  editHistoryCountTxt: { fontSize: 11, fontWeight: "700", color: THEME.colors.primary },
  editHistoryItem: {
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: THEME.colors.borderLight,
  },
  editHistoryItemHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 4,
  },
  editHistoryPosition: {
    fontSize: 13,
    fontWeight: "700",
    color: THEME.colors.textBody,
    flex: 1,
  },
  editHistoryKindChip: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
  },
  kindAdded: { backgroundColor: THEME.colors.successLight },
  kindRemoved: { backgroundColor: THEME.colors.dangerLight },
  kindEdited: { backgroundColor: THEME.colors.warningLight },
  editHistoryKindTxt: {
    fontSize: 12,
    fontWeight: "700",
    color: THEME.colors.textBody,
    letterSpacing: 0.4,
  },
  editChangesList: { marginTop: 2, gap: 2 },
  editChangeLine: { fontSize: 12, color: THEME.colors.textBody },
  editChangeFrom: { color: THEME.colors.textMuted, textDecorationLine: "line-through" },
  editChangeTo: { color: THEME.colors.primary, fontWeight: "700" },
  editHistoryMeta: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 4 },
});

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: THEME.colors.background,
  },
  pageHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: THEME.colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.borderLight,
  },
  pageHeaderTitle: {
    flex: 1,
    textAlign: "center",
    fontSize: 16,
    fontWeight: "800",
    color: THEME.colors.primaryDark,
  },
  scrollContent: {
    paddingBottom: 120,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  errorContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  errorText: {
    fontSize: 16,
    color: THEME.colors.textMuted,
  },
  statusCard: {
    paddingHorizontal: 16,
    paddingTop: 4,
    paddingBottom: 12,
    alignItems: "center",
  },
  progressInline: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
    backgroundColor: THEME.colors.primaryLight,
    borderRadius: 999,
  },
  progressCurrent: {
    fontSize: 12,
    fontWeight: "800",
    color: THEME.colors.primaryDark,
    letterSpacing: 0.4,
  },
  progressNext: {
    fontSize: 12,
    fontWeight: "600",
    color: THEME.colors.textSecondary,
    letterSpacing: 0.3,
  },
  progressChip: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: "transparent",
    borderWidth: 1,
    borderColor: "transparent",
  },
  progressChipCompleted: {
    backgroundColor: "rgba(46, 125, 50, 0.10)",
    borderColor: "rgba(46, 125, 50, 0.25)",
  },
  progressChipCurrent: {
    backgroundColor: THEME.colors.surface,
    borderColor: THEME.colors.primary,
    shadowColor: THEME.colors.primary,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.55,
    shadowRadius: 7,
    elevation: 4,
  },
  progressChipText: {
    fontSize: 11,
    fontWeight: "600",
    color: THEME.colors.textSecondary,
    letterSpacing: 0.3,
  },
  progressChipTextCompleted: { color: THEME.colors.successDark, fontWeight: "700" },
  progressChipTextCurrent: {
    color: THEME.colors.primaryDark,
    fontWeight: "800",
    letterSpacing: 0.4,
  },
  statusBadge: {
    paddingHorizontal: 24,
    paddingVertical: 10,
    borderRadius: 24,
    shadowColor: THEME.colors.black,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  statusText: {
    color: THEME.colors.textInverse,
    fontSize: 14,
    fontWeight: "700",
    letterSpacing: 0.5,
  },
  section: {
    backgroundColor: THEME.colors.surface,
    padding: 18,
    marginHorizontal: 12,
    marginBottom: 12,
    borderRadius: 16,
    shadowColor: THEME.colors.primary,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 3,
    borderWidth: 1,
    borderColor: THEME.colors.border,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: THEME.colors.primary,
    marginBottom: 12,
    letterSpacing: 0.3,
  },
  infoRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.borderLight,
  },
  infoContent: {
    marginLeft: 12,
    flex: 1,
  },
  infoLabel: {
    fontSize: 12,
    color: THEME.colors.primary,
    marginBottom: 4,
    fontWeight: "500",
    letterSpacing: 0.2,
  },
  infoValue: {
    fontSize: 14,
    color: THEME.colors.text,
    fontWeight: "500",
  },
  specText: {
    fontSize: 14,
    color: THEME.colors.text,
    lineHeight: 20,
  },
  cbctFileRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: THEME.colors.primaryLight,
    borderRadius: 12,
    padding: 12,
    gap: 10,
    borderWidth: 1.5,
    borderColor: THEME.colors.primaryBorder,
  },
  cbctFileName: {
    flex: 1,
    fontSize: 14,
    color: THEME.colors.primary,
    fontWeight: "600",
  },
  detailRow: {
    flexDirection: "row",
    marginBottom: 6,
  },
  detailLabel: {
    fontSize: 14,
    fontWeight: "600",
    color: THEME.colors.primary,
    width: 80,
  },
  rejectionSection: {
    backgroundColor: THEME.colors.dangerLight,
  },
  rejectionText: {
    fontSize: 14,
    color: THEME.colors.danger,
    lineHeight: 20,
  },
  checklistItem: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 8,
    gap: 8,
  },
  checklistLabel: {
    fontSize: 14,
    color: THEME.colors.text,
    flex: 1,
  },
  additionalFields: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: THEME.colors.borderLight,
  },
  additionalField: {
    marginBottom: 8,
  },
  additionalFieldLabel: {
    fontSize: 12,
    fontWeight: "600",
    color: THEME.colors.primary,
    marginBottom: 4,
  },
  additionalFieldValue: {
    fontSize: 14,
    color: THEME.colors.text,
  },
  approvalSection: {
    backgroundColor: THEME.colors.surface,
    margin: 16,
    padding: 18,
    borderRadius: 16,
    shadowColor: THEME.colors.primary,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 3,
    borderWidth: 1,
    borderColor: THEME.colors.border,
  },
  approvalTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: THEME.colors.primary,
    marginBottom: 12,
    letterSpacing: 0.3,
  },
  approvalRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 8,
    gap: 12,
  },
  approvalText: {
    fontSize: 14,
    color: THEME.colors.text,
    flex: 1,
  },
  phase2ButtonContainer: {
    padding: 16,
    paddingTop: 8,
  },
  phase2Button: {
    flexDirection: "row",
    backgroundColor: THEME.colors.success,
    borderRadius: 16,
    padding: 18,
    alignItems: "center",
    gap: 12,
    shadowColor: THEME.colors.success,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 6,
  },
  phase2ButtonTextContainer: {
    flex: 1,
  },
  phase2ButtonTitle: {
    color: THEME.colors.textInverse,
    fontSize: 16,
    fontWeight: "700",
    letterSpacing: 0.5,
  },
  phase2ButtonSubtitle: {
    color: "rgba(255,255,255,0.9)",
    fontSize: 12,
    marginTop: 2,
  },
  bottomBar: {
    flexDirection: "column",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 8,
    backgroundColor: THEME.colors.surface,
    borderTopWidth: 1,
    borderTopColor: THEME.colors.border,
    gap: 6,
  },
  editHistoryFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 10,
    marginHorizontal: 16,
    marginTop: 8,
    backgroundColor: THEME.colors.surfaceMuted,
    borderRadius: 8,
    borderLeftWidth: 3,
    borderLeftColor: THEME.colors.textMuted,
  },
  editHistoryText: {
    fontSize: 12,
    color: THEME.colors.textSecondary,
    fontStyle: "italic",
    flexShrink: 1,
    textAlign: "center",
  },
  editHistoryName: {
    fontWeight: "700",
    color: THEME.colors.textBody,
    fontStyle: "normal",
  },
  editHistoryDate: {
    fontWeight: "600",
    color: THEME.colors.textBody,
    fontStyle: "normal",
  },
  bottomBarRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  barButton: {
    flexDirection: "row",
    borderRadius: 22,
    paddingVertical: 10,
    paddingHorizontal: 20,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    shadowColor: THEME.colors.black,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 4,
    elevation: 2,
    minWidth: 140,
  },
  barButtonText: {
    color: THEME.colors.textInverse,
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.3,
  },
  barButtonCompact: {
    flexDirection: "row",
    borderRadius: 20,
    paddingVertical: 8,
    paddingHorizontal: 16,
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    shadowColor: THEME.colors.black,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 4,
    elevation: 2,
  },
  barButtonTextCompact: {
    color: THEME.colors.textInverse,
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.3,
  },
  pdfButton: {
    flexDirection: "row",
    backgroundColor: THEME.colors.danger,
    borderRadius: 24,
    paddingVertical: 10,
    paddingHorizontal: 14,
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    shadowColor: THEME.colors.danger,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
    elevation: 2,
  },
  deleteButton: {
    flexDirection: "row",
    backgroundColor: THEME.colors.danger,
    borderRadius: 20,
    paddingVertical: 8,
    paddingHorizontal: 12,
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  pdfButtonText: {
    color: THEME.colors.textInverse,
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.3,
  },
  actionButtons: {
    flexDirection: "row",
    padding: 16,
    gap: 12,
  },
  approveButton: {
    flex: 1,
    flexDirection: "row",
    backgroundColor: THEME.colors.success,
    borderRadius: 14,
    paddingVertical: 15,
    paddingHorizontal: 14,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    shadowColor: THEME.colors.success,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
    elevation: 2,
  },
  rejectButton: {
    flex: 1,
    flexDirection: "row",
    backgroundColor: THEME.colors.danger,
    borderRadius: 14,
    paddingVertical: 15,
    paddingHorizontal: 14,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    shadowColor: THEME.colors.danger,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
    elevation: 2,
  },
  approvalActionPrimaryButton: {
    minHeight: 54,
  },
  approvalActionSecondaryButton: {
    minHeight: 54,
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  buttonText: {
    color: THEME.colors.textInverse,
    fontSize: 16,
    fontWeight: "600",
  },
  rejectDialog: {
    margin: 16,
    padding: 16,
    backgroundColor: THEME.colors.surface,
    borderRadius: 12,
    shadowColor: THEME.colors.black,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 4,
  },
  dialogTitle: {
    fontSize: 16,
    fontWeight: "600",
    color: THEME.colors.text,
    marginBottom: 12,
  },
  dialogInput: {
    borderWidth: 1,
    borderColor: THEME.colors.borderStrong,
    borderRadius: 8,
    padding: 12,
    fontSize: 14,
    minHeight: 100,
    textAlignVertical: "top",
  },
  dialogButtons: {
    flexDirection: "row",
    marginTop: 16,
    gap: 12,
  },
  dialogCancelButton: {
    flex: 1,
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: THEME.colors.borderStrong,
    alignItems: "center",
  },
  dialogCancelText: {
    color: THEME.colors.textSecondary,
    fontSize: 14,
    fontWeight: "600",
  },
  dialogConfirmButton: {
    flex: 1,
    padding: 12,
    borderRadius: 8,
    backgroundColor: THEME.colors.danger,
    alignItems: "center",
  },
  dialogReconsiderConfirmBtn: {
    flex: 1,
    padding: 12,
    borderRadius: 8,
    backgroundColor: THEME.colors.warning,
    alignItems: "center",
  },
  rejectPermanentBtn: {
    backgroundColor: THEME.colors.danger,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    borderRadius: 10,
    marginBottom: 10,
  },
  rejectReconsiderBtn: {
    backgroundColor: THEME.colors.warning,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    borderRadius: 10,
    marginBottom: 12,
  },
  rejectTypeBtnText: {
    color: THEME.colors.textInverse,
    fontSize: 15,
    fontWeight: "700",
  },
  rejectTypeDesc: {
    color: "rgba(255,255,255,0.8)",
    fontSize: 12,
    marginTop: 2,
  },
  dialogConfirmText: {
    color: THEME.colors.textInverse,
    fontSize: 14,
    fontWeight: "600",
  },
  terminationBanner: {
    marginHorizontal: 16,
    marginTop: 8,
    marginBottom: 16,
    padding: 16,
    backgroundColor: THEME.colors.dangerLight,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: THEME.colors.danger,
    gap: 12,
  },
  terminationTopRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  terminationIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: THEME.colors.danger,
    alignItems: "center",
    justifyContent: "center",
  },
  terminationTitle: {
    fontSize: 16,
    fontWeight: "800",
    color: THEME.colors.dangerDark,
    letterSpacing: 0.3,
  },
  terminationSubtitle: { fontSize: 12, color: THEME.colors.dangerDark, marginTop: 2 },
  terminationReasonBox: {
    backgroundColor: THEME.colors.surface,
    borderLeftWidth: 3,
    borderLeftColor: THEME.colors.danger,
    padding: 10,
    borderRadius: 6,
    gap: 4,
  },
  terminationReasonLabel: {
    fontSize: 12,
    color: THEME.colors.dangerDark,
    fontWeight: "800",
    letterSpacing: 0.5,
    textTransform: "uppercase",
  },
  terminationReasonText: {
    fontSize: 13,
    color: THEME.colors.textBody,
    fontStyle: "italic",
    lineHeight: 18,
  },
  terminationActions: { flexDirection: "row", gap: 10 },
  terminationBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 12,
    borderRadius: 10,
  },
  terminationBtnPrimary: { backgroundColor: THEME.colors.danger },
  terminationBtnGhost: {
    backgroundColor: THEME.colors.surface,
    borderWidth: 1.5,
    borderColor: THEME.colors.danger,
  },
  terminationBtnText: {
    color: THEME.colors.textInverse,
    fontSize: 13,
    fontWeight: "800",
    letterSpacing: 0.4,
  },
  terminationFoot: {
    fontSize: 12,
    color: THEME.colors.dangerDark,
    fontStyle: "italic",
    textAlign: "center",
  },
  // AI Exit Summary card (embedded in the termination banner)
  exitSummaryCard: {
    marginTop: 12,
    backgroundColor: THEME.colors.background,
    borderWidth: 1,
    borderColor: THEME.colors.dangerBorder,
    borderRadius: 10,
    padding: 12,
    gap: 8,
  },
  exitSummaryHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  exitSummaryTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flex: 1,
  },
  exitSummaryTitle: {
    fontSize: 12,
    fontWeight: "800",
    color: THEME.colors.dangerDark,
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  exitSummaryEditedPill: {
    backgroundColor: THEME.colors.surface,
    borderColor: THEME.colors.pinkBorder,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  exitSummaryEditedText: {
    fontSize: 12,
    fontWeight: "700",
    color: THEME.colors.pink,
    letterSpacing: 0.3,
    textTransform: "uppercase",
  },
  exitSummaryBody: { fontSize: 12.5, lineHeight: 19, color: THEME.colors.textBody },
  exitSummaryLoading: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 6,
  },
  exitSummaryLoadingText: {
    fontSize: 12,
    color: THEME.colors.dangerDark,
    fontStyle: "italic",
  },
  exitSummaryEmpty: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    flexWrap: "wrap",
  },
  exitSummaryEmptyText: {
    fontSize: 12,
    color: THEME.colors.textMuted,
    fontStyle: "italic",
    flex: 1,
  },
  exitSummaryInput: {
    backgroundColor: THEME.colors.surface,
    borderColor: THEME.colors.pinkBorder,
    borderWidth: 1,
    borderRadius: 8,
    padding: 10,
    fontSize: 12.5,
    color: THEME.colors.text,
    minHeight: 120,
    textAlignVertical: "top",
  },
  exitSummaryEditActions: {
    flexDirection: "row",
    gap: 8,
    justifyContent: "flex-end",
    marginTop: 8,
  },
  exitSummaryActionBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: THEME.colors.surface,
    borderWidth: 1,
    borderColor: THEME.colors.pinkBorder,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
  },
  exitSummaryActionBtnPrimary: {
    backgroundColor: THEME.colors.danger,
    borderColor: THEME.colors.danger,
  },
  exitSummaryActionText: {
    fontSize: 12,
    fontWeight: "700",
    color: THEME.colors.dangerDark,
    letterSpacing: 0.2,
  },
  exitSummaryDisclaimer: {
    fontSize: 12,
    color: THEME.colors.dangerDark,
    fontStyle: "italic",
    opacity: 0.75,
  },
  // End treatment rejected banner (last-rejection surfaced to the initiator)
  rejectedBanner: {
    marginHorizontal: 16,
    marginTop: 8,
    marginBottom: 8,
    padding: 12,
    borderRadius: 12,
    backgroundColor: THEME.colors.dangerLight,
    borderLeftWidth: 4,
    borderLeftColor: THEME.colors.danger,
    gap: 4,
  },
  rejectedTitle: {
    fontSize: 13,
    fontWeight: "800",
    color: THEME.colors.dangerDark,
    letterSpacing: 0.3,
  },
  rejectedBody: { fontSize: 12, color: THEME.colors.dangerDark, fontWeight: "600" },
  rejectedReason: {
    fontSize: 12.5,
    color: THEME.colors.text,
    fontStyle: "italic",
    marginTop: 2,
  },
  completedBanner: {
    margin: 16,
    padding: 20,
    backgroundColor: THEME.colors.successLight,
    borderRadius: 16,
    alignItems: "center",
    gap: 8,
    borderWidth: 2,
    borderColor: THEME.colors.success,
  },
  completedText: {
    fontSize: 20,
    fontWeight: "700",
    color: THEME.colors.success,
  },
  completedSubtext: {
    fontSize: 14,
    color: THEME.colors.success,
    textAlign: "center",
  },
  // iter-209: case summary facts merged into the green Treatment Complete banner.
  completedCaseId: {
    fontSize: 18,
    fontWeight: "800",
    color: THEME.colors.successDark,
    marginTop: 4,
    letterSpacing: 0.4,
  },
  completedFactsGrid: {
    alignSelf: "stretch",
    marginTop: 10,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: THEME.colors.successBorder,
    gap: 6,
  },
  completedFactRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  completedFactLabel: {
    fontSize: 12,
    color: THEME.colors.success,
    fontWeight: "600",
    width: 100,
  },
  completedFactValue: {
    fontSize: 13,
    color: THEME.colors.successDark,
    fontWeight: "700",
    flex: 1,
  },
  autoclaveBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    alignSelf: "center",
    marginTop: 8,
    marginBottom: 10,
    paddingVertical: 8,
    paddingHorizontal: 12,
    backgroundColor: THEME.colors.successLight,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: THEME.colors.successBorder,
  },
  autoclaveBadgeTextWrap: {
    flexShrink: 1,
  },
  autoclaveBadgeIcon: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: THEME.colors.success,
    alignItems: "center",
    justifyContent: "center",
  },
  autoclaveBadgeTitle: {
    fontSize: 13,
    fontWeight: "700",
    color: THEME.colors.successDark,
  },
  autoclaveBadgeSub: {
    fontSize: 11,
    color: THEME.colors.success,
    marginTop: 1,
  },
  consentActionRow: {
    flexDirection: "column",
    gap: 10,
    marginHorizontal: 16,
    marginTop: 4,
    marginBottom: 14,
    alignSelf: "center",
    width: "92%",
    maxWidth: 360,
  },
  consentActionBtn: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 11,
    borderRadius: 10,
    minHeight: 44,
  },
  consentActionBtnPrimary: { backgroundColor: THEME.colors.primary },
  consentActionBtnSecondary: { backgroundColor: THEME.colors.textBody },
  consentActionBtnEsign: { backgroundColor: THEME.colors.teal },
  consentActionBtnText: {
    color: THEME.colors.textInverse,
    fontSize: 13,
    fontWeight: "700",
    letterSpacing: 0.3,
  },
  consentActionBtnTextSecondary: {
    color: THEME.colors.textInverse,
    fontSize: 13,
    fontWeight: "700",
    letterSpacing: 0.3,
  },
  consentActionHint: {
    fontSize: 12,
    color: THEME.colors.textMuted,
    textAlign: "center",
    marginTop: 4,
    fontStyle: "italic",
  },
  awaitingRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    alignSelf: "center",
    marginHorizontal: 16,
    marginTop: 2,
    marginBottom: 8,
    paddingVertical: 6,
    paddingHorizontal: 12,
    backgroundColor: THEME.colors.surfaceMuted,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: THEME.colors.borderStrong,
  },
  awaitingText: {
    fontSize: 12,
    color: THEME.colors.textSecondary,
    fontWeight: "600",
    flexShrink: 1,
  },
  phase2EditBanner: {
    marginHorizontal: 16,
    marginTop: 2,
    marginBottom: 10,
    padding: 12,
    backgroundColor: THEME.colors.warningLight,
    borderRadius: 12,
    borderLeftWidth: 4,
    borderLeftColor: THEME.colors.goldBorder,
    borderWidth: 1,
    borderColor: THEME.colors.warningBorder,
  },
  phase2EditBannerTitle: {
    fontSize: 13.5,
    color: THEME.colors.warning,
    fontWeight: "800",
    flex: 1,
  },
  phase2EditBannerNote: {
    fontSize: 12.5,
    color: THEME.colors.brown,
    fontStyle: "italic",
    marginBottom: 8,
    lineHeight: 17,
  },
  phase2EditResolveBtn: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: THEME.colors.warning,
  },
  phase2EditResolveText: {
    fontSize: 13,
    fontWeight: "700",
    color: THEME.colors.textInverse,
    letterSpacing: 0.2,
  },

  timelineContainer: {
    margin: 16,
    marginTop: 0,
    backgroundColor: THEME.colors.surface,
    borderRadius: 16,
    padding: 16,
    shadowColor: THEME.colors.black,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 2,
  },
  timelineTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: THEME.colors.text,
    marginBottom: 16,
  },
  timelineSteps: {},
  timelineStep: {
    flexDirection: "row",
    minHeight: 56,
  },
  timelineNodeCol: {
    width: 32,
    alignItems: "center",
  },
  timelineNode: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: THEME.colors.borderStrong,
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 2,
    borderColor: THEME.colors.border,
  },
  timelineNodeDone: {
    backgroundColor: THEME.colors.success,
    borderColor: THEME.colors.success,
  },
  timelineNodeActive: {
    backgroundColor: THEME.colors.surface,
    borderColor: THEME.colors.primary,
    borderWidth: 3,
  },
  timelinePulse: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: THEME.colors.primary,
  },
  timelineDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: THEME.colors.borderStrong,
  },
  timelineLine: {
    width: 2,
    flex: 1,
    backgroundColor: THEME.colors.borderStrong,
    marginVertical: 2,
  },
  timelineLineDone: {
    backgroundColor: THEME.colors.success,
  },
  timelineLabelCol: {
    flex: 1,
    marginLeft: 12,
    paddingBottom: 16,
  },
  timelineLabel: {
    fontSize: 14,
    fontWeight: "600",
    color: THEME.colors.textMuted,
  },
  timelineLabelDone: {
    color: THEME.colors.success,
  },
  timelineLabelActive: {
    color: THEME.colors.primary,
  },
  timelineSubtitle: {
    fontSize: 12,
    color: THEME.colors.textMuted,
    marginTop: 1,
  },
  timelineTimestamp: {
    fontSize: 12,
    color: THEME.colors.success,
    marginTop: 2,
    fontWeight: "500",
  },
  timelineApprover: {
    fontSize: 12,
    color: THEME.colors.primary,
    marginTop: 3,
    fontWeight: "600",
    letterSpacing: 0.1,
  },
  durationPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: THEME.colors.primaryLight,
    borderWidth: 1,
    borderColor: THEME.colors.primaryMuted,
  },
  durationPillText: {
    fontSize: 11,
    fontWeight: "700",
    color: THEME.colors.primaryDark,
    letterSpacing: 0.2,
  },
});
