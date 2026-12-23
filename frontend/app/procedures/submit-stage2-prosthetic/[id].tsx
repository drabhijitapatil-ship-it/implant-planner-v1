import { appRole, term } from '@/utils/clinic';
import { THEME } from '@/constants/theme';
import React, { useState, useEffect } from "react";
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  Alert,
  ActivityIndicator,
  Switch,
} from "react-native";
import { TouchableOpacity } from "@/components/Touchable";
import ScrollView from "@/components/KeyboardAwareScrollView";
import { IntraoralPhotoSlots, emptyIntraoralSlots, slotsFromSaved, photosPayload } from '@/components/IntraoralPhotosSection';
import PatientPhotographSection from '@/components/photos/PatientPhotographSection';
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import api from "../../../utils/api";
import { goBackOrHome } from "../../../utils/safeNav";
import { generateLabSlipPDF } from "../../../utils/pdfGenerator";
import { getImplantSite } from "../../../utils/implantPlan";
import { useAuth } from "../../../contexts/AuthContext";
import BackToDashboard from "../../../components/BackToDashboard";
import { PhaseHeader } from "../../../components/PhaseHeader";
import ScannerPicker, { ScannerValue } from "../../../components/ScannerPicker";
import ScanFilesSection from '../../../components/ScanFilesSection';
import {
  IMPRESSION_TECHNIQUES,
  IMPRESSION_MATERIAL_GROUPS,
  SCAN_BODY_MATERIALS,
  SCAN_BODY_TYPES,
  SCAN_LEVELS,
} from "../../../utils/impressionOptions";
import SaveDraftButton from "../../../components/SaveDraftButton";
import {
  draftStorageKey,
  loadDraft,
  clearDraft,
  useDraftAutosave,
  useUnsavedChangesGuard,
} from "../../../utils/draftAutosave";
import { isOnlineNow, isNetworkError, OFFLINE_SUBMIT_TITLE, OFFLINE_SUBMIT_MESSAGE } from '../../../utils/connectivity';

// iter-Jun-2026 (v13, Chunk D, Ask 1): PhaseTabbedAutoFetch removed from Phase 4 Step 1.
import DoneDatePicker, { todayIso } from "../../../components/DoneDatePicker";
import { Ionicons } from "@expo/vector-icons";
import {
  PHASE4_SINGLE_MULTIPLE_OPTIONS,
  PHASE4_FULL_ARCH_OPTIONS,
  CUSTOM_ABUTMENT_OPTIONS,
  FP_MATERIAL_OPTIONS,
  OVERDENTURE_ATTACHMENT_OPTIONS,
  FULL_ARCH_GROUP,
  SINGLE_GROUP,
  MULTIPLE_GROUP,
} from "../../../constants/checklist";
import GroupedDescDropdown from "../../../components/GroupedDescDropdown";
import {
  SC_ABUTMENT_TYPE_OPTIONS,
  SC_RETENTION_TYPE_OPTIONS,
  SC_CROWN_MATERIAL_OPTIONS,
} from "../../../constants/singleConventional";
import {
  GROUP_A_PROSTHESIS_TYPE_OPTIONS,
  GROUP_A_ABUTMENT_TYPE_OPTIONS,
  GROUP_A_RETENTION_OPTIONS,
  GROUP_A_CROWN_MATERIAL_OPTIONS,
  getGroupBPlanOptions,
  GROUP_B_PROSTHETIC_PLAN_OPTIONS,
  GROUP_C_PROSTHETIC_PLAN_OPTIONS,
  getEffectiveWorkflow,
} from "../../../constants/prosthesisWorkflows";
import { notify } from '../../../utils/toast';
import MissingItemsPanel from "../../../components/MissingItemsPanel";

export default function Phase4Step1Screen() {
  const { id } = useLocalSearchParams();
  const router = useRouter();
  const { user } = useAuth();
  const isFaculty =
    user?.role === "supervisor" || user?.role === "implant_incharge";
  const notesLabel = isFaculty ? "Operator's Notes" : term("Student Notes");
  const [loading, setLoading] = useState(false);
  // iter-332: actual date Phase 4 Step 1 was performed
  const [doneDate, setDoneDate] = useState<string>(todayIso());
  const [procedure, setProcedure] = useState<any>(null);
  const [doneCompleted, setDoneCompleted] = useState(false);

  // Form state
  const [finalProsthesis, setFinalProsthesis] = useState("");
  const [prosthesisOpen, setProsthesisOpen] = useState(false);
  const [prostheticMaterial, setProstheticMaterial] = useState("");
  const [materialOpen, setMaterialOpen] = useState(false);
  const [customAbutment, setCustomAbutment] = useState("");
  const [abutmentOpen, setAbutmentOpen] = useState(false);
  const [overdentureAttachment, setOverdentureAttachment] = useState("");
  const [attachmentOpen, setAttachmentOpen] = useState(false);
  const [paymentComplete, setPaymentComplete] = useState(false);
  const [componentsAvailable, setComponentsAvailable] = useState(false);
  const [impressionType, setImpressionType] = useState("");
  // iter-191: when impressionType === 'conventional', the user must pick
  // between an open-tray and a closed-tray technique.
  const [conventionalTrayType, setConventionalTrayType] = useState<
    "" | "open_tray" | "closed_tray"
  >("");
  // iter-Jun-2026: structured impression material (8 options + Other free text).
  const [impressionMaterial, setImpressionMaterial] = useState<string>("");
  const [impressionMaterialOther, setImpressionMaterialOther] = useState("");
  // iter-Jun-2026: Intraoral scan — scanner (company/model), scan body material,
  // type(s) of scan body (multi-select) and scan level. All mandatory when IOS.
  const [scanner, setScanner] = useState<ScannerValue>({
    company: "",
    companyOther: "",
    model: "",
    modelOther: "",
  });
  const [scanBodyMaterial, setScanBodyMaterial] = useState("");
  const [iosScanBodyTypes, setIosScanBodyTypes] = useState<string[]>([]);
  const [scanLevel, setScanLevel] = useState("");
  // iter-194: Shade selection
  // - For non-full-arch: one shade text per implant (positions[i] → shadeValues[i]).
  // - For full-arch: exactly two entries — index 0 = Anterior, 1 = Posterior.
  // Shade entries are mandatory; the note is optional.
  const [shadeValues, setShadeValues] = useState<string[]>([]);
  const [shadeNotes, setShadeNotes] = useState("");
  const [labSlipLoading, setLabSlipLoading] = useState(false);
  // iter-197: form-level Note to the Lab — same UX as the case-detail card.
  const [labSlipNote, setLabSlipNote] = useState("");
  const [studentNotes, setStudentNotes] = useState("");
  // Patient intra-oral photographs for this phase (same UI as Phase 1).
  const [intraoralPhotos, setIntraoralPhotos] = useState<IntraoralPhotoSlots>(emptyIntraoralSlots());

  // iter-210: Multi-Unit Abutment override editor for Phase 4 Step 1.
  // Phase 2 captures MUA at the time of immediate loading; the prosthodontist
  // may need to revise angulation / cuff height at delivery (e.g. soft tissue
  // remodelling, lab feedback). State seeded on mount from
  // phase4_step1_data.multi_unit_abutment_details when present (the live
  // override) and falls back to phase2_data on Copy.
  // iter-Jun-2026 (v13, Chunk G, Ask 1): each row now carries a
  // `confirmed` flag — Student must tick each row before Lab Slip PDF
  // export becomes available. Rows are always editable (cuff height +
  // angulation) so the prosthodontist can correct values first.
  type MuaRow = {
    tooth: string;
    angulation: string;
    cuff_height: string;
    confirmed?: boolean;
  };
  const [muaRows, setMuaRows] = useState<MuaRow[]>([]);
  const [muaTouched, setMuaTouched] = useState(false);

  // Per-implant prosthetic plan for multiple implants (non-bridge)
  const [perImplantPlans, setPerImplantPlans] = useState<
    {
      prosthesis: string;
      material: string;
      openProsthesis: boolean;
      openMaterial: boolean;
    }[]
  >([]);
  const [implantPositions, setImplantPositions] = useState<string[]>([]);

  // iter-Feb-2026 / -C — Single-Conventional-Implant Final Prosthetic Plan.
  const [scFinalAbutmentType, setScFinalAbutmentType] = useState("");
  const [scFinalAbutmentTypeOther, setScFinalAbutmentTypeOther] = useState("");
  const [scFinalRetentionType, setScFinalRetentionType] = useState("");
  const [scFinalRetentionTypeOther, setScFinalRetentionTypeOther] =
    useState("");
  const [scFinalCrownMaterial, setScFinalCrownMaterial] = useState("");
  const [scFinalCrownMaterialOther, setScFinalCrownMaterialOther] =
    useState("");
  // iter-Feb-2026-B — Multiple/Full-Arch/Zygoma Final Plan.
  const [maFinalProsthesisType, setMaFinalProsthesisType] = useState("");
  const [maFinalProsthesisTypeOther, setMaFinalProsthesisTypeOther] =
    useState("");
  const [maFinalAbutmentType, setMaFinalAbutmentType] = useState("");
  const [maFinalAbutmentTypeOther, setMaFinalAbutmentTypeOther] = useState("");
  const [maFinalRetentionType, setMaFinalRetentionType] = useState("");
  const [maFinalRetentionTypeOther, setMaFinalRetentionTypeOther] =
    useState("");
  const [maFinalCrownMaterial, setMaFinalCrownMaterial] = useState("");
  const [maFinalCrownMaterialOther, setMaFinalCrownMaterialOther] =
    useState("");
  const [faFinalProstheticPlan, setFaFinalProstheticPlan] = useState("");
  const [faFinalProstheticPlanOther, setFaFinalProstheticPlanOther] =
    useState("");
  const [zpFinalProstheticPlan, setZpFinalProstheticPlan] = useState("");
  const [zpFinalProstheticPlanOther, setZpFinalProstheticPlanOther] =
    useState("");

  // ── Local draft autosave (survives backgrounding / navigating away before
  // final Submit) — see utils/draftAutosave.ts. Only user-edited fields are
  // captured; server-sourced reference data (`procedure`, implant positions)
  // is re-fetched fresh every time via loadProcedure().
  const [screenLoaded, setScreenLoaded] = useState(false);
  const draftKey = draftStorageKey("phase4step1", String(id), user?.id);
  const getDraftSnapshot = () => ({
    intraoralPhotos,
    doneDate,
    finalProsthesis,
    prostheticMaterial,
    customAbutment,
    overdentureAttachment,
    paymentComplete,
    componentsAvailable,
    impressionType,
    conventionalTrayType,
    impressionMaterial,
    shadeValues,
    shadeNotes,
    labSlipNote,
    studentNotes,
    muaRows,
    muaTouched,
    perImplantPlans,
    scFinalAbutmentType,
    scFinalAbutmentTypeOther,
    scFinalRetentionType,
    scFinalRetentionTypeOther,
    scFinalCrownMaterial,
    scFinalCrownMaterialOther,
    maFinalProsthesisType,
    maFinalProsthesisTypeOther,
    maFinalAbutmentType,
    maFinalAbutmentTypeOther,
    maFinalRetentionType,
    maFinalRetentionTypeOther,
    maFinalCrownMaterial,
    maFinalCrownMaterialOther,
    faFinalProstheticPlan,
    faFinalProstheticPlanOther,
    zpFinalProstheticPlan,
    zpFinalProstheticPlanOther,
  });
  const applyDraftSnapshot = (d: Record<string, any>) => {
    if (d.doneDate !== undefined) setDoneDate(d.doneDate);
    if (d.finalProsthesis !== undefined) setFinalProsthesis(d.finalProsthesis);
    if (d.prostheticMaterial !== undefined)
      setProstheticMaterial(d.prostheticMaterial);
    if (d.customAbutment !== undefined) setCustomAbutment(d.customAbutment);
    if (d.overdentureAttachment !== undefined)
      setOverdentureAttachment(d.overdentureAttachment);
    if (d.paymentComplete !== undefined) setPaymentComplete(d.paymentComplete);
    if (d.componentsAvailable !== undefined)
      setComponentsAvailable(d.componentsAvailable);
    if (d.impressionType !== undefined) setImpressionType(d.impressionType);
    if (d.conventionalTrayType !== undefined)
      setConventionalTrayType(d.conventionalTrayType);
    if (d.impressionMaterial !== undefined)
      setImpressionMaterial(d.impressionMaterial);
    if (d.shadeValues !== undefined) setShadeValues(d.shadeValues);
    if (d.shadeNotes !== undefined) setShadeNotes(d.shadeNotes);
    if (d.labSlipNote !== undefined) setLabSlipNote(d.labSlipNote);
    if (d.studentNotes !== undefined) setStudentNotes(d.studentNotes);
    if (d.intraoralPhotos !== undefined) setIntraoralPhotos(d.intraoralPhotos);
    if (d.muaRows !== undefined) setMuaRows(d.muaRows);
    if (d.muaTouched !== undefined) setMuaTouched(d.muaTouched);
    if (d.perImplantPlans !== undefined) setPerImplantPlans(d.perImplantPlans);
    if (d.scFinalAbutmentType !== undefined)
      setScFinalAbutmentType(d.scFinalAbutmentType);
    if (d.scFinalAbutmentTypeOther !== undefined)
      setScFinalAbutmentTypeOther(d.scFinalAbutmentTypeOther);
    if (d.scFinalRetentionType !== undefined)
      setScFinalRetentionType(d.scFinalRetentionType);
    if (d.scFinalRetentionTypeOther !== undefined)
      setScFinalRetentionTypeOther(d.scFinalRetentionTypeOther);
    if (d.scFinalCrownMaterial !== undefined)
      setScFinalCrownMaterial(d.scFinalCrownMaterial);
    if (d.scFinalCrownMaterialOther !== undefined)
      setScFinalCrownMaterialOther(d.scFinalCrownMaterialOther);
    if (d.maFinalProsthesisType !== undefined)
      setMaFinalProsthesisType(d.maFinalProsthesisType);
    if (d.maFinalProsthesisTypeOther !== undefined)
      setMaFinalProsthesisTypeOther(d.maFinalProsthesisTypeOther);
    if (d.maFinalAbutmentType !== undefined)
      setMaFinalAbutmentType(d.maFinalAbutmentType);
    if (d.maFinalAbutmentTypeOther !== undefined)
      setMaFinalAbutmentTypeOther(d.maFinalAbutmentTypeOther);
    if (d.maFinalRetentionType !== undefined)
      setMaFinalRetentionType(d.maFinalRetentionType);
    if (d.maFinalRetentionTypeOther !== undefined)
      setMaFinalRetentionTypeOther(d.maFinalRetentionTypeOther);
    if (d.maFinalCrownMaterial !== undefined)
      setMaFinalCrownMaterial(d.maFinalCrownMaterial);
    if (d.maFinalCrownMaterialOther !== undefined)
      setMaFinalCrownMaterialOther(d.maFinalCrownMaterialOther);
    if (d.faFinalProstheticPlan !== undefined)
      setFaFinalProstheticPlan(d.faFinalProstheticPlan);
    if (d.faFinalProstheticPlanOther !== undefined)
      setFaFinalProstheticPlanOther(d.faFinalProstheticPlanOther);
    if (d.zpFinalProstheticPlan !== undefined)
      setZpFinalProstheticPlan(d.zpFinalProstheticPlan);
    if (d.zpFinalProstheticPlanOther !== undefined)
      setZpFinalProstheticPlanOther(d.zpFinalProstheticPlanOther);
  };
  const { saveNow, lastSavedAt } = useDraftAutosave({
    enabled: screenLoaded,
    storageKey: draftKey,
    getSnapshot: getDraftSnapshot,
  });
  useUnsavedChangesGuard({
    enabled: screenLoaded,
    hasUnsavedChanges: true,
    onSave: saveNow,
  });

  useEffect(() => {
    loadProcedure();
  }, []);

  const loadProcedure = async () => {
    try {
      const [procRes, planRes] = await Promise.all([
        api.get(`/procedures/${id}`),
        api.get(`/procedures/${id}/implant-plan`),
      ]);
      setProcedure(procRes.data);
      // iter-211: existing-implant cases (Path A) skip Phase 1 — `implant_plans`
      // is empty. Synthesize positions from `existing_implants` so the rest
      // of this form (per-implant prosthesis selectors, shade slots, MUA
      // editor) still has the implant count it needs.
      const livePlans: any[] = planRes.data?.implant_plans || [];
      const existingImplants: any[] = procRes.data?.existing_implants || [];
      const fromExisting =
        procRes.data?.case_origin === "existing_implants" &&
        livePlans.length === 0 &&
        existingImplants.length > 0;
      // iter-341: filter to active implants (survivors + revisions).
      let activeTeeth: Set<string> | null = null;
      try {
        const act = await api.get(`/procedures/${id}/active-implants`);
        const teeth = (act.data?.active || [])
          .map((im: any) =>
            String(im.tooth_number || im.tooth || im.position || "").trim(),
          )
          .filter(Boolean);
        if (teeth.length > 0) activeTeeth = new Set(teeth);
      } catch {}
      const rawPositions = fromExisting
        ? existingImplants.map((r: any) => String(r?.tooth || "").trim())
        : livePlans.map((p: any) => getImplantSite(p, ""));
      const positions = activeTeeth
        ? rawPositions.filter((pos: string) => activeTeeth!.has(pos))
        : rawPositions;
      setImplantPositions(positions);
      // Initialize per-implant plans if needed
      if (positions.length > 1) {
        setPerImplantPlans(
          positions.map(() => ({
            prosthesis: "",
            material: "",
            openProsthesis: false,
            openMaterial: false,
          })),
        );
      }
      // iter-194: hydrate shade state — full-arch always uses 2 slots, others
      // mirror the implant count.
      const procType = procRes.data?.implant_procedure_type || "";
      const isFullArch = FULL_ARCH_GROUP.has(procType);
      const slots = isFullArch ? 2 : Math.max(1, positions.length);
      const existing: string[] =
        procRes.data?.phase4_step1_data?.shade_values || [];
      setShadeValues(
        Array.from({ length: slots }, (_, i) => existing[i] || ""),
      );
      setShadeNotes(procRes.data?.phase4_step1_data?.shade_notes || "");

      // iter-210: hydrate MUA override from any saved phase4_step1_data.
      // This makes the form sticky across reloads and lets the user keep
      // editing instead of re-typing everything.
      // iter-Jun-2026 (v13, Chunk G, Ask 1): Auto-seed MUA rows from Phase 2
      // when Phase 4 has not been saved yet. Each row also carries a
      // `confirmed` flag — Student must tick each row before Lab Slip PDF
      // export becomes enabled. Cuff height / angulation stay editable.
      const savedMua: any[] | undefined =
        procRes.data?.phase4_step1_data?.multi_unit_abutment_details;
      if (Array.isArray(savedMua) && savedMua.length > 0) {
        setMuaRows(
          savedMua.map((r: any) => ({
            tooth: String(r?.tooth ?? ""),
            angulation: String(r?.angulation ?? ""),
            cuff_height: String(r?.cuff_height ?? ""),
            confirmed: !!r?.confirmed,
          })),
        );
        setMuaTouched(true);
      } else {
        const phase2Mua = procRes.data?.phase2_data?.multi_unit_abutment_placed;
        const phase2Details: any[] =
          procRes.data?.phase2_data?.multi_unit_abutment_details || [];
        if (phase2Mua === "yes" && phase2Details.length > 0) {
          setMuaRows(
            phase2Details.map((r: any) => ({
              tooth: String(r?.tooth ?? ""),
              angulation: String(r?.angulation ?? ""),
              cuff_height: String(r?.cuff_height ?? ""),
              confirmed: false,
            })),
          );
          setMuaTouched(true);
        }
      }

      // iter-Jun-2026 (v13, Chunk G, Ask 3): hydrate Intra-Oral Scan sub-fields.
      const p4 = procRes.data?.phase4_step1_data || {};
      if (Array.isArray(p4.intraoral_photos) && p4.intraoral_photos.length) setIntraoralPhotos(slotsFromSaved(p4.intraoral_photos));
      if (p4.impression_type) setImpressionType(p4.impression_type);
      if (p4.conventional_tray_type)
        setConventionalTrayType(p4.conventional_tray_type);
      if (p4.impression_material) setImpressionMaterial(p4.impression_material);
      setImpressionMaterialOther(p4.impression_material_other || "");
      setScanner({
        company: p4.ios_scanner_company || "",
        companyOther: p4.ios_scanner_company_other || "",
        model: p4.ios_scanner_model || "",
        modelOther: p4.ios_scanner_model_other || "",
      });
      setScanBodyMaterial(p4.ios_scan_body_material || "");
      setIosScanBodyTypes(
        Array.isArray(p4.ios_scan_body_types) ? p4.ios_scan_body_types : [],
      );
      setScanLevel(p4.ios_scan_level || "");

      // iter-Feb-2026 / -C — Hydrate Single-Conventional-Implant Final Plan.
      // Applies for pure SC AND overlap types with num_implants='Single Implant'.
      const effP4 = getEffectiveWorkflow(procType, procRes.data?.num_implants);
      if (effP4 === "SC") {
        setScFinalAbutmentType(
          p4.sc_final_abutment_type || procRes.data?.sc_abutment_type || "",
        );
        setScFinalAbutmentTypeOther(
          p4.sc_final_abutment_type_other ||
            procRes.data?.sc_abutment_type_other ||
            "",
        );
        setScFinalRetentionType(
          p4.sc_final_retention_type || procRes.data?.sc_retention_type || "",
        );
        setScFinalRetentionTypeOther(
          p4.sc_final_retention_type_other ||
            procRes.data?.sc_retention_type_other ||
            "",
        );
        setScFinalCrownMaterial(
          p4.sc_final_crown_material || procRes.data?.sc_crown_material || "",
        );
        setScFinalCrownMaterialOther(
          p4.sc_final_crown_material_other ||
            procRes.data?.sc_crown_material_other ||
            "",
        );
      }
      // iter-Feb-2026-B / -C — Hydrate Multiple/Full-Arch/Zygoma Final Plan.
      if (effP4 === "A") {
        setMaFinalProsthesisType(
          p4.ma_final_prosthesis_type || procRes.data?.ma_prosthesis_type || "",
        );
        setMaFinalProsthesisTypeOther(
          p4.ma_final_prosthesis_type_other ||
            procRes.data?.ma_prosthesis_type_other ||
            "",
        );
        setMaFinalAbutmentType(
          p4.ma_final_abutment_type || procRes.data?.ma_abutment_type || "",
        );
        setMaFinalAbutmentTypeOther(
          p4.ma_final_abutment_type_other ||
            procRes.data?.ma_abutment_type_other ||
            "",
        );
        setMaFinalRetentionType(
          p4.ma_final_retention_type || procRes.data?.ma_retention_type || "",
        );
        setMaFinalRetentionTypeOther(
          p4.ma_final_retention_type_other ||
            procRes.data?.ma_retention_type_other ||
            "",
        );
        setMaFinalCrownMaterial(
          p4.ma_final_crown_material || procRes.data?.ma_crown_material || "",
        );
        setMaFinalCrownMaterialOther(
          p4.ma_final_crown_material_other ||
            procRes.data?.ma_crown_material_other ||
            "",
        );
      } else if (effP4 === "B") {
        setFaFinalProstheticPlan(
          p4.fa_final_prosthetic_plan || procRes.data?.fa_prosthetic_plan || "",
        );
        setFaFinalProstheticPlanOther(
          p4.fa_final_prosthetic_plan_other ||
            procRes.data?.fa_prosthetic_plan_other ||
            "",
        );
      } else if (effP4 === "C") {
        setZpFinalProstheticPlan(
          p4.zp_final_prosthetic_plan || procRes.data?.zp_prosthetic_plan || "",
        );
        setZpFinalProstheticPlanOther(
          p4.zp_final_prosthetic_plan_other ||
            procRes.data?.zp_prosthetic_plan_other ||
            "",
        );
      }
    } catch {}

    // Overlay any locally-saved draft on top of the server prefill.
    const draft = await loadDraft(draftKey);
    if (draft) applyDraftSnapshot(draft);
    setScreenLoaded(true);
  };

  // iter-194: helpers
  const isFullArch = (() => {
    if (!procedure) return false;
    return FULL_ARCH_GROUP.has(procedure.implant_procedure_type || "");
  })();

  // iter-Feb-2026 / -C — Effective workflow. Accounts for pure SC, pure
  // Group A/B/C AND the 5 overlap procedure types where num_implants
  // decides SC vs A. Drives every Phase 4 Step 1 branch below.
  const effectiveWorkflow = getEffectiveWorkflow(
    procedure?.implant_procedure_type,
    procedure?.num_implants,
  );
  const isSCImplant = effectiveWorkflow === "SC";
  const workflowGroup: "A" | "B" | "C" | null =
    effectiveWorkflow === "A"
      ? "A"
      : effectiveWorkflow === "B"
        ? "B"
        : effectiveWorkflow === "C"
          ? "C"
          : null;

  // Determine if per-implant mode: Multiple implants + no bridge in Phase 1 prosthetic plan
  const isPerImplantMode = (() => {
    if (!procedure) return false;
    const procType = procedure.implant_procedure_type || "";
    if (!MULTIPLE_GROUP.has(procType)) return false;
    const plan = (procedure.prosthetic_plan || "").toLowerCase();
    const hasBridge = plan.includes("bridge");
    return !hasBridge && implantPositions.length > 1;
  })();

  // Crown-only options for per-implant mode (no bridge options)
  const perImplantOptions = [
    "Cement Retained Crown FP1",
    "Cement Retained Crown FP2",
    "Cement Retained Crown FP3",
    "Screw Retained Crown FP1",
    "Screw Retained Crown FP2",
    "Screw Retained Crown FP3",
  ];

  const getOptions = () => {
    if (!procedure) return [];
    const procType = procedure.implant_procedure_type || "";
    if (SINGLE_GROUP.has(procType) || MULTIPLE_GROUP.has(procType))
      return PHASE4_SINGLE_MULTIPLE_OPTIONS;
    if (FULL_ARCH_GROUP.has(procType)) return PHASE4_FULL_ARCH_OPTIONS;
    return [...PHASE4_SINGLE_MULTIPLE_OPTIONS, ...PHASE4_FULL_ARCH_OPTIONS];
  };

  const showMaterial =
    finalProsthesis &&
    (finalProsthesis.includes("FP1") ||
      finalProsthesis.includes("FP2") ||
      finalProsthesis.includes("FP3"));
  const showOverdenture =
    finalProsthesis && finalProsthesis.includes("Overdenture");

  // iter-194: validate shape required for both Submit and Generate-Lab-Slip paths.
  // Returns null when valid, else a user-facing message.
  const validateForm = (): string | null => {
    const otherFilled = (v: string, o: string) =>
      v !== "Other" || (!!o && o.trim().length > 0);
    // iter-Feb-2026 / -C — Single-Conventional-Implant validation takes priority.
    if (isSCImplant) {
      if (!scFinalAbutmentType) return "Please select the Abutment Type";
      if (!otherFilled(scFinalAbutmentType, scFinalAbutmentTypeOther))
        return "Please describe the custom Abutment Type";
      if (!scFinalRetentionType) return "Please select the Type of Retention";
      if (!otherFilled(scFinalRetentionType, scFinalRetentionTypeOther))
        return "Please describe the custom Type of Retention";
      if (!scFinalCrownMaterial) return "Please select the Crown Material";
      if (!otherFilled(scFinalCrownMaterial, scFinalCrownMaterialOther))
        return "Please describe the custom Crown Material";
    } else if (workflowGroup === "A") {
      if (!maFinalProsthesisType) return "Please select the Prosthesis Type";
      if (!otherFilled(maFinalProsthesisType, maFinalProsthesisTypeOther))
        return "Please describe the custom Prosthesis Type";
      if (!maFinalAbutmentType) return "Please select the Abutment Type";
      if (!otherFilled(maFinalAbutmentType, maFinalAbutmentTypeOther))
        return "Please describe the custom Abutment Type";
      if (!maFinalRetentionType) return "Please select the Type of Retention";
      if (!otherFilled(maFinalRetentionType, maFinalRetentionTypeOther))
        return "Please describe the custom Retention Type";
      if (!maFinalCrownMaterial)
        return "Please select the Crown/Bridge Material";
      if (!otherFilled(maFinalCrownMaterial, maFinalCrownMaterialOther))
        return "Please describe the custom Crown/Bridge Material";
    } else if (workflowGroup === "B") {
      if (!faFinalProstheticPlan) return "Please select the Prosthetic Plan";
      if (!otherFilled(faFinalProstheticPlan, faFinalProstheticPlanOther))
        return "Please describe the custom Prosthetic Plan";
    } else if (workflowGroup === "C") {
      if (!zpFinalProstheticPlan) return "Please select the Prosthetic Plan";
      if (!otherFilled(zpFinalProstheticPlan, zpFinalProstheticPlanOther))
        return "Please describe the custom Prosthetic Plan";
    } else if (isPerImplantMode) {
      for (let i = 0; i < perImplantPlans.length; i++) {
        if (!perImplantPlans[i].prosthesis) {
          const _lbl = implantPositions[i]
            ? `Implant ${implantPositions[i]}`
            : `Implant ${i + 1}`;
          return `Please select prosthesis for ${_lbl}`;
        }
        const showMat =
          perImplantPlans[i].prosthesis.includes("FP1") ||
          perImplantPlans[i].prosthesis.includes("FP2") ||
          perImplantPlans[i].prosthesis.includes("FP3");
        if (showMat && !perImplantPlans[i].material) {
          const _lbl = implantPositions[i]
            ? `Implant ${implantPositions[i]}`
            : `Implant ${i + 1}`;
          return `Please select material for ${_lbl}`;
        }
      }
    } else {
      if (!finalProsthesis) return "Please select Final Prosthesis";
    }
    if (!impressionType) return "Please select impression type";
    if (impressionType === "conventional" && !conventionalTrayType)
      return "Please choose the impression technique (Open Tray / Direct or Closed Tray / Indirect).";
    if (impressionType === "conventional" && !impressionMaterial)
      return "Please choose the impression material used.";
    if (
      impressionType === "conventional" &&
      impressionMaterial === "Other" &&
      !impressionMaterialOther.trim()
    )
      return "Please describe the impression material under 'Other'.";
    if (impressionType === "intraoral_scans") {
      if (!scanner.company)
        return "Please select the intraoral scanner company.";
      if (scanner.company === "Other" && !scanner.companyOther.trim())
        return "Please enter the scanner company under 'Other'.";
      if (!scanner.model) return "Please select the intraoral scanner model.";
      if (scanner.model === "Other" && !scanner.modelOther.trim())
        return "Please enter the scanner model under 'Other'.";
      if (!scanBodyMaterial)
        return "Please select the scan body material (PEEK, Metal or Hybrid).";
      if (iosScanBodyTypes.length === 0)
        return "Please select at least one type of scan body.";
      if (!scanLevel) return "Please select the scan level.";
    }
    // iter-194: shade is mandatory for every implant slot (or for both A/P in full arch).
    if (isFullArch) {
      if (!shadeValues[0]?.trim()) return "Please enter the Anterior shade";
      if (!shadeValues[1]?.trim()) return "Please enter the Posterior shade";
    } else {
      const slots = Math.max(1, implantPositions.length || 1);
      for (let i = 0; i < slots; i++) {
        if (!shadeValues[i]?.trim()) {
          const _lbl = implantPositions[i]
            ? `Implant ${implantPositions[i]}`
            : `Implant ${i + 1}`;
          return `Please enter the shade for ${_lbl}`;
        }
      }
    }
    return null;
  };

  // iter-194: assemble the POST body. Used by both Submit and Generate-Lab-Slip.
  const buildPayload = () => {
    const payload: any = {
      // iter-332: actual date Phase 4 Step 1 (impression / try-in) was done
      done_date: doneDate || null,
      custom_abutment: customAbutment || null,
      overdenture_attachment: overdentureAttachment || null,
      payment_complete: paymentComplete,
      components_available: componentsAvailable,
      impression_type: impressionType,
      conventional_tray_type:
        impressionType === "conventional" ? conventionalTrayType : null,
      impression_material:
        impressionType === "conventional" ? impressionMaterial : null,
      impression_material_other:
        impressionType === "conventional" && impressionMaterial === "Other"
          ? impressionMaterialOther.trim()
          : null,
      // iter-Jun-2026: structured intraoral-scan fields, persisted only when IOS is picked.
      ios_scanner_company:
        impressionType === "intraoral_scans" ? scanner.company : null,
      ios_scanner_company_other:
        impressionType === "intraoral_scans" && scanner.company === "Other"
          ? scanner.companyOther.trim()
          : null,
      ios_scanner_model:
        impressionType === "intraoral_scans" ? scanner.model : null,
      ios_scanner_model_other:
        impressionType === "intraoral_scans" && scanner.model === "Other"
          ? scanner.modelOther.trim()
          : null,
      ios_scan_body_material:
        impressionType === "intraoral_scans" ? scanBodyMaterial : null,
      ios_scan_body_types:
        impressionType === "intraoral_scans" ? iosScanBodyTypes : null,
      ios_scan_level: impressionType === "intraoral_scans" ? scanLevel : null,
      // iter-194: shade
      shade_values: (isFullArch
        ? shadeValues.slice(0, 2)
        : shadeValues.slice(0, Math.max(1, implantPositions.length || 1))
      ).map((v) => (v || "").trim()),
      shade_notes: shadeNotes ? shadeNotes.trim() : null,
      shade_layout: isFullArch ? "full_arch" : "per_implant",
      intraoral_photos: photosPayload(intraoralPhotos),
      student_notes: studentNotes || null,
    };
    if (isPerImplantMode) {
      payload.per_implant_plans = perImplantPlans.map((p, idx) => ({
        position: implantPositions[idx] || "",
        prosthesis: p.prosthesis,
        material: p.material || null,
      }));
      payload.final_prosthetic_plan = perImplantPlans
        .map(
          (p, idx) =>
            `#${implantPositions[idx] || idx + 1}: ${p.prosthesis}${p.material ? " - " + p.material : ""}`,
        )
        .join("; ");
      payload.prosthetic_material =
        perImplantPlans
          .map((p) => p.material)
          .filter(Boolean)
          .join(", ") || null;
    } else if (isSCImplant) {
      payload.sc_final_abutment_type = scFinalAbutmentType;
      payload.sc_final_abutment_type_other =
        scFinalAbutmentType === "Other" ? scFinalAbutmentTypeOther : "";
      payload.sc_final_retention_type = scFinalRetentionType;
      payload.sc_final_retention_type_other =
        scFinalRetentionType === "Other" ? scFinalRetentionTypeOther : "";
      payload.sc_final_crown_material = scFinalCrownMaterial;
      payload.sc_final_crown_material_other =
        scFinalCrownMaterial === "Other" ? scFinalCrownMaterialOther : "";
      const abtx =
        scFinalAbutmentType === "Other"
          ? scFinalAbutmentTypeOther
          : scFinalAbutmentType;
      const retx =
        scFinalRetentionType === "Other"
          ? scFinalRetentionTypeOther
          : scFinalRetentionType;
      const mtx =
        scFinalCrownMaterial === "Other"
          ? scFinalCrownMaterialOther
          : scFinalCrownMaterial;
      payload.final_prosthetic_plan =
        `${retx} — ${mtx}` + (abtx ? ` (Abutment: ${abtx})` : "");
      payload.prosthetic_material = mtx || null;
    } else if (workflowGroup === "A") {
      // iter-Feb-2026-B — Group A: Multiple Conv / Pterygoid+Conv 4-part.
      payload.ma_final_prosthesis_type = maFinalProsthesisType;
      payload.ma_final_prosthesis_type_other =
        maFinalProsthesisType === "Other" ? maFinalProsthesisTypeOther : "";
      payload.ma_final_abutment_type = maFinalAbutmentType;
      payload.ma_final_abutment_type_other =
        maFinalAbutmentType === "Other" ? maFinalAbutmentTypeOther : "";
      payload.ma_final_retention_type = maFinalRetentionType;
      payload.ma_final_retention_type_other =
        maFinalRetentionType === "Other" ? maFinalRetentionTypeOther : "";
      payload.ma_final_crown_material = maFinalCrownMaterial;
      payload.ma_final_crown_material_other =
        maFinalCrownMaterial === "Other" ? maFinalCrownMaterialOther : "";
      const ptx =
        maFinalProsthesisType === "Other"
          ? maFinalProsthesisTypeOther
          : maFinalProsthesisType;
      const abtx =
        maFinalAbutmentType === "Other"
          ? maFinalAbutmentTypeOther
          : maFinalAbutmentType;
      const retx =
        maFinalRetentionType === "Other"
          ? maFinalRetentionTypeOther
          : maFinalRetentionType;
      const mtx =
        maFinalCrownMaterial === "Other"
          ? maFinalCrownMaterialOther
          : maFinalCrownMaterial;
      payload.final_prosthetic_plan =
        `${ptx} — ${retx} — ${mtx}` + (abtx ? ` (Abutment: ${abtx})` : "");
      payload.prosthetic_material = mtx || null;
    } else if (workflowGroup === "B") {
      // iter-Feb-2026-B — Group B: All-on-X single plan.
      payload.fa_final_prosthetic_plan = faFinalProstheticPlan;
      payload.fa_final_prosthetic_plan_other =
        faFinalProstheticPlan === "Other" ? faFinalProstheticPlanOther : "";
      payload.final_prosthetic_plan =
        faFinalProstheticPlan === "Other"
          ? faFinalProstheticPlanOther
          : faFinalProstheticPlan;
      payload.prosthetic_material = null;
    } else if (workflowGroup === "C") {
      // iter-Feb-2026-B — Group C: Zygoma-specific single plan.
      payload.zp_final_prosthetic_plan = zpFinalProstheticPlan;
      payload.zp_final_prosthetic_plan_other =
        zpFinalProstheticPlan === "Other" ? zpFinalProstheticPlanOther : "";
      payload.final_prosthetic_plan =
        zpFinalProstheticPlan === "Other"
          ? zpFinalProstheticPlanOther
          : zpFinalProstheticPlan;
      payload.prosthetic_material = null;
    } else {
      payload.final_prosthetic_plan =
        finalProsthesis +
        (prostheticMaterial ? ` - ${prostheticMaterial}` : "");
      payload.prosthetic_material = prostheticMaterial || null;
    }
    // iter-210: include the MUA override if the user touched the editor or
    // we hydrated saved rows from a previous session. Sending null when the
    // user explicitly cleared all rows lets the backend / Lab Slip fall
    // back to phase2_data.
    if (muaTouched) {
      const cleaned = muaRows
        .map((r) => ({
          tooth: (r.tooth ?? "").trim(),
          angulation: (r.angulation ?? "").trim(),
          cuff_height: (r.cuff_height ?? "").trim(),
          // iter-Jun-2026 (v13, Chunk G, Ask 1): confirmed flag persisted so
          // the Lab Slip button can guard on it and re-hydration remembers.
          confirmed: !!r.confirmed,
        }))
        .filter((r) => r.tooth || r.angulation || r.cuff_height);
      payload.multi_unit_abutment_details = cleaned.length > 0 ? cleaned : null;
    }
    return payload;
  };

  const handleSubmit = async () => {
    // UI/UX plan item 4: never lose a submission to a dropped connection.
    if (!(await isOnlineNow())) {
      await saveNow();
      notify(OFFLINE_SUBMIT_TITLE, OFFLINE_SUBMIT_MESSAGE);
      return;
    }
    const err = validateForm();
    if (err) {
      notify("Missing", err);
      return;
    }
    setLoading(true);
    try {
      const payload = buildPayload();
      await api.post(`/procedures/${id}/stage2/prosthetic`, payload);
      await clearDraft(draftKey);
      const isInchargeSelfCreated =
        user?.role === "implant_incharge" &&
        appRole(procedure?.created_by_role) === "implant_incharge" &&
        user?.id === procedure?.created_by_id &&
        // Only when no DIFFERENT supervisor is assigned — otherwise the
        // supervisor must approve separately (backend enforces the same rule).
        (!procedure?.supervisor_id || procedure?.supervisor_id === user?.id);
      if (isInchargeSelfCreated) {
        try {
          await api.post(`/procedures/${id}/stage2/prosthetic/approve`, {
            action: "approve",
            comment: "",
          });
        } catch {}
        setDoneCompleted(true);
      } else {
        Alert.alert("Success", "Phase 4 Step 1 submitted! Awaiting approval.", [
          { text: "OK", onPress: () => goBackOrHome() },
        ]);
      }
    } catch (error: any) {
      if (isNetworkError(error)) {
        await saveNow();
        notify(OFFLINE_SUBMIT_TITLE, OFFLINE_SUBMIT_MESSAGE);
      } else {
        notify("Error", error.response?.data?.detail || "Failed to submit");
      }
    } finally {
      setLoading(false);
    }
  };

  // iter-194: Generate Lab Slip directly from the form. Soft-saves the
  // Phase 4 Step 1 data without changing case status, then opens the slip
  // populated with the just-saved values + earlier-phase data.
  const handleGenerateLabSlip = async () => {
    const err = validateForm();
    if (err) {
      notify("Missing", err);
      return;
    }
    // iter-Jun-2026 (v13, Chunk G, Ask 1): block Lab Slip export until every
    // MUA row has been confirmed (cuff height / angulation reviewed).
    if (muaRows.length > 0) {
      const unconfirmed = muaRows.filter((r) => !r.confirmed).length;
      if (unconfirmed > 0) {
        notify(
          "Confirm MUA details",
          `Please confirm all Multi-Unit Abutment rows before generating the Lab Slip. ${unconfirmed} row${unconfirmed > 1 ? "s are" : " is"} still awaiting confirmation.`,
        );
        return;
      }
    }
    setLabSlipLoading(true);
    try {
      const payload = buildPayload();
      // ?save_only=true tells the backend to persist phase4_step1_data
      // without flipping the workflow status.
      await api.post(
        `/procedures/${id}/stage2/prosthetic?save_only=true`,
        payload,
      );
      // Re-fetch the procedure so the slip has the freshly-persisted shade
      // and impression details alongside the earlier-phase fields.
      const fresh = await api.get(`/procedures/${id}`);
      // iter-197: pass the form-level Note to the Lab as a transient property.
      await generateLabSlipPDF({
        ...fresh.data,
        lab_slip_note: labSlipNote.trim() || null,
      });
    } catch (error: any) {
      notify(
        "Error",
        error.response?.data?.detail || "Failed to generate the lab slip.",
      );
    } finally {
      setLabSlipLoading(false);
    }
  };

  const renderDropdown = (
    label: string,
    value: string,
    options: string[],
    open: boolean,
    setOpen: (v: boolean) => void,
    onSelect: (v: string) => void,
    required = true,
  ) => (
    <View style={s.field}>
      <Text style={s.label}>
        {label} {required && <Text style={{ color: THEME.colors.danger }}>*</Text>}
      </Text>
      <TouchableOpacity accessibilityRole="button" style={s.dropdown} onPress={() => setOpen(!open)}>
        <Text style={[s.dropdownText, !value && { color: THEME.colors.textMuted }]}>
          {value || `Select...`}
        </Text>
        <Ionicons
          name={open ? "chevron-up" : "chevron-down"}
          size={18}
          color={THEME.colors.textSecondary}
        />
      </TouchableOpacity>
      {open && (
        <ScrollView style={s.ddList} nestedScrollEnabled>
          {options.map((opt) => (
            <TouchableOpacity accessibilityRole="button"
              key={opt}
              style={[s.ddItem, value === opt && s.ddItemActive]}
              onPress={() => {
                onSelect(opt);
                setOpen(false);
              }}
            >
              <Text
                style={[
                  s.ddItemText,
                  value === opt && { color: THEME.colors.primary, fontWeight: "700" },
                ]}
              >
                {opt}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      )}
    </View>
  );

  return (
    <SafeAreaView style={s.container} edges={["top", "bottom"]}>
      <SaveDraftButton onSave={saveNow} lastSavedAt={lastSavedAt} />
      <PhaseHeader
        title="Phase 4 - Prosthetic Rehabilitation"
        subtitle="Step 1 of 2: Prosthetic Planning"
        testID="phase4-step1-submit-header"
      />
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={{ flex: 1 }}
      >
        <ScrollView contentContainerStyle={s.scroll} nestedScrollEnabled>
          {/* iter-Jun-2026 (v13, Chunk D, Ask 1): 3-tab sub-view removed. */}
          {/* ── Final Prosthesis Selection ── */}
          <View style={s.section}>
            <View style={s.sectionHeader}>
              <Ionicons name="construct-outline" size={20} color={THEME.colors.purple} />
              <Text accessibilityRole="header" style={s.sectionTitle}>Final Prosthesis Selection</Text>
            </View>
            {procedure && (
              <View
                style={{
                  alignItems: "center",
                  backgroundColor: THEME.colors.primaryLight,
                  borderRadius: 10,
                  paddingVertical: 10,
                  paddingHorizontal: 14,
                  marginVertical: 10,
                  borderWidth: 1.5,
                  borderColor: THEME.colors.primaryMuted,
                }}
              >
                <Text
                  style={{
                    fontSize: 12,
                    color: THEME.colors.primary,
                    fontWeight: "600",
                    letterSpacing: 0.5,
                    marginBottom: 2,
                  }}
                >
                  PROCEDURE TYPE
                </Text>
                <Text
                  style={{
                    fontSize: 15,
                    color: THEME.colors.primaryDark,
                    fontWeight: "800",
                    textAlign: "center",
                  }}
                >
                  {procedure.case_origin === "existing_implants" &&
                  procedure.original_procedure_type
                    ? procedure.original_procedure_type
                    : procedure.implant_procedure_type}
                </Text>
              </View>
            )}

            {isPerImplantMode ? (
              <>
                <Text
                  style={[
                    s.helperText,
                    {
                      color: THEME.colors.primary,
                      fontWeight: "600",
                      fontStyle: "normal",
                      marginBottom: 8,
                    },
                  ]}
                >
                  Each implant requires a separate prosthesis selection
                </Text>
                {perImplantPlans.map((plan, idx) => {
                  const showMat =
                    plan.prosthesis.includes("FP1") ||
                    plan.prosthesis.includes("FP2") ||
                    plan.prosthesis.includes("FP3");
                  return (
                    <View
                      key={idx}
                      style={{
                        backgroundColor: THEME.colors.surfaceSubtle,
                        borderRadius: 10,
                        padding: 12,
                        marginBottom: 12,
                        borderWidth: 1,
                        borderColor: THEME.colors.border,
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
                        {implantPositions[idx]
                          ? `Implant ${implantPositions[idx]}`
                          : `Implant ${idx + 1}`}
                      </Text>

                      {/* Prosthesis Type */}
                      <View style={s.field}>
                        <Text style={s.label}>
                          Prosthesis Type{" "}
                          <Text style={{ color: THEME.colors.danger }}>*</Text>
                        </Text>
                        <TouchableOpacity accessibilityRole="button"
                          style={s.dropdown}
                          onPress={() => {
                            setPerImplantPlans((prev) =>
                              prev.map((p, i) =>
                                i === idx
                                  ? {
                                      ...p,
                                      openProsthesis: !p.openProsthesis,
                                      openMaterial: false,
                                    }
                                  : {
                                      ...p,
                                      openProsthesis: false,
                                      openMaterial: false,
                                    },
                              ),
                            );
                          }}
                        >
                          <Text
                            style={[
                              s.dropdownText,
                              !plan.prosthesis && { color: THEME.colors.textMuted },
                            ]}
                          >
                            {plan.prosthesis || "Select..."}
                          </Text>
                          <Ionicons
                            name={
                              plan.openProsthesis
                                ? "chevron-up"
                                : "chevron-down"
                            }
                            size={18}
                            color={THEME.colors.textSecondary}
                          />
                        </TouchableOpacity>
                        {plan.openProsthesis && (
                          <ScrollView style={s.ddList} nestedScrollEnabled>
                            {perImplantOptions.map((opt) => (
                              <TouchableOpacity accessibilityRole="button"
                                key={opt}
                                style={[
                                  s.ddItem,
                                  plan.prosthesis === opt && s.ddItemActive,
                                ]}
                                onPress={() => {
                                  setPerImplantPlans((prev) =>
                                    prev.map((p, i) =>
                                      i === idx
                                        ? {
                                            ...p,
                                            prosthesis: opt,
                                            material: "",
                                            openProsthesis: false,
                                          }
                                        : p,
                                    ),
                                  );
                                }}
                              >
                                <Text
                                  style={[
                                    s.ddItemText,
                                    plan.prosthesis === opt && {
                                      color: THEME.colors.primary,
                                      fontWeight: "700",
                                    },
                                  ]}
                                >
                                  {opt}
                                </Text>
                              </TouchableOpacity>
                            ))}
                          </ScrollView>
                        )}
                      </View>

                      {/* Material */}
                      {showMat && (
                        <View style={s.field}>
                          <Text style={s.label}>
                            Prosthetic Material{" "}
                            <Text style={{ color: THEME.colors.danger }}>*</Text>
                          </Text>
                          <TouchableOpacity accessibilityRole="button"
                            style={s.dropdown}
                            onPress={() => {
                              setPerImplantPlans((prev) =>
                                prev.map((p, i) =>
                                  i === idx
                                    ? {
                                        ...p,
                                        openMaterial: !p.openMaterial,
                                        openProsthesis: false,
                                      }
                                    : {
                                        ...p,
                                        openProsthesis: false,
                                        openMaterial: false,
                                      },
                                ),
                              );
                            }}
                          >
                            <Text
                              style={[
                                s.dropdownText,
                                !plan.material && { color: THEME.colors.textMuted },
                              ]}
                            >
                              {plan.material || "Select..."}
                            </Text>
                            <Ionicons
                              name={
                                plan.openMaterial
                                  ? "chevron-up"
                                  : "chevron-down"
                              }
                              size={18}
                              color={THEME.colors.textSecondary}
                            />
                          </TouchableOpacity>
                          {plan.openMaterial && (
                            <ScrollView style={s.ddList} nestedScrollEnabled>
                              {FP_MATERIAL_OPTIONS.map((opt) => (
                                <TouchableOpacity accessibilityRole="button"
                                  key={opt}
                                  style={[
                                    s.ddItem,
                                    plan.material === opt && s.ddItemActive,
                                  ]}
                                  onPress={() => {
                                    setPerImplantPlans((prev) =>
                                      prev.map((p, i) =>
                                        i === idx
                                          ? {
                                              ...p,
                                              material: opt,
                                              openMaterial: false,
                                            }
                                          : p,
                                      ),
                                    );
                                  }}
                                >
                                  <Text
                                    style={[
                                      s.ddItemText,
                                      plan.material === opt && {
                                        color: THEME.colors.primary,
                                        fontWeight: "700",
                                      },
                                    ]}
                                  >
                                    {opt}
                                  </Text>
                                </TouchableOpacity>
                              ))}
                            </ScrollView>
                          )}
                        </View>
                      )}
                    </View>
                  );
                })}
              </>
            ) : (
              <>
                {isSCImplant ? (
                  <>
                    {/* iter-Feb-2026 / -C — Single-Conventional-Implant Final Plan. */}
                    {(procedure?.sc_abutment_type ||
                      procedure?.sc_retention_type ||
                      procedure?.sc_crown_material) && (
                      <Phase1PlanReferenceBanner
                        rows={[
                          [
                            "Abutment",
                            procedure?.sc_abutment_type_other ||
                              procedure?.sc_abutment_type,
                          ],
                          [
                            "Retention",
                            procedure?.sc_retention_type_other ||
                              procedure?.sc_retention_type,
                          ],
                          [
                            "Crown Material",
                            procedure?.sc_crown_material_other ||
                              procedure?.sc_crown_material,
                          ],
                        ]}
                      />
                    )}
                    <SCPickerRow
                      label="1. Abutment Type"
                      value={scFinalAbutmentType}
                      other={scFinalAbutmentTypeOther}
                      setV={setScFinalAbutmentType}
                      setO={setScFinalAbutmentTypeOther}
                      options={SC_ABUTMENT_TYPE_OPTIONS}
                      testID="sc-final-abutment-type"
                    />
                    <SCPickerRow
                      label="2. Type of Retention"
                      value={scFinalRetentionType}
                      other={scFinalRetentionTypeOther}
                      setV={setScFinalRetentionType}
                      setO={setScFinalRetentionTypeOther}
                      options={SC_RETENTION_TYPE_OPTIONS}
                      testID="sc-final-retention-type"
                    />
                    <SCPickerRow
                      label="3. Crown Material"
                      value={scFinalCrownMaterial}
                      other={scFinalCrownMaterialOther}
                      setV={setScFinalCrownMaterial}
                      setO={setScFinalCrownMaterialOther}
                      options={SC_CROWN_MATERIAL_OPTIONS}
                      testID="sc-final-crown-material"
                    />
                  </>
                ) : workflowGroup === "A" ? (
                  <>
                    {/* iter-Feb-2026-B — Group A: Multiple Conv / Pterygoid+Conv 4-part flow. */}
                    {(procedure?.ma_prosthesis_type ||
                      procedure?.ma_abutment_type ||
                      procedure?.ma_retention_type ||
                      procedure?.ma_crown_material) && (
                      <Phase1PlanReferenceBanner
                        rows={[
                          [
                            "Prosthesis Type",
                            procedure?.ma_prosthesis_type_other ||
                              procedure?.ma_prosthesis_type,
                          ],
                          [
                            "Abutment Type",
                            procedure?.ma_abutment_type_other ||
                              procedure?.ma_abutment_type,
                          ],
                          [
                            "Retention",
                            procedure?.ma_retention_type_other ||
                              procedure?.ma_retention_type,
                          ],
                          [
                            "Crown/Bridge Material",
                            procedure?.ma_crown_material_other ||
                              procedure?.ma_crown_material,
                          ],
                        ]}
                      />
                    )}
                    <SCPickerRow
                      label="1. Prosthesis Type"
                      value={maFinalProsthesisType}
                      other={maFinalProsthesisTypeOther}
                      setV={setMaFinalProsthesisType}
                      setO={setMaFinalProsthesisTypeOther}
                      options={GROUP_A_PROSTHESIS_TYPE_OPTIONS}
                      testID="ma-final-prosthesis-type"
                    />
                    <SCPickerRow
                      label="2. Abutment Type"
                      value={maFinalAbutmentType}
                      other={maFinalAbutmentTypeOther}
                      setV={setMaFinalAbutmentType}
                      setO={setMaFinalAbutmentTypeOther}
                      options={GROUP_A_ABUTMENT_TYPE_OPTIONS}
                      testID="ma-final-abutment-type"
                    />
                    <SCPickerRow
                      label="3. Type of Retention"
                      value={maFinalRetentionType}
                      other={maFinalRetentionTypeOther}
                      setV={setMaFinalRetentionType}
                      setO={setMaFinalRetentionTypeOther}
                      options={GROUP_A_RETENTION_OPTIONS}
                      testID="ma-final-retention-type"
                    />
                    <SCPickerRow
                      label="4. Crown/Bridge Material"
                      value={maFinalCrownMaterial}
                      other={maFinalCrownMaterialOther}
                      setV={setMaFinalCrownMaterial}
                      setO={setMaFinalCrownMaterialOther}
                      options={GROUP_A_CROWN_MATERIAL_OPTIONS}
                      testID="ma-final-crown-material"
                    />
                  </>
                ) : workflowGroup === "B" ? (
                  <>
                    {/* iter-Feb-2026-B — Group B: All-on-X single grouped plan. */}
                    {procedure?.fa_prosthetic_plan && (
                      <Phase1PlanReferenceBanner
                        rows={[
                          [
                            "Prosthetic Plan",
                            procedure.fa_prosthetic_plan_other ||
                              procedure.fa_prosthetic_plan,
                          ],
                        ]}
                      />
                    )}
                    <GroupedDescDropdown
                      label="Prosthetic Plan"
                      required
                      value={faFinalProstheticPlan}
                      onChange={(v) => {
                        setFaFinalProstheticPlan(v);
                        if (v !== "Other") setFaFinalProstheticPlanOther("");
                      }}
                      groups={getGroupBPlanOptions(
                        procedure?.implant_procedure_type,
                      )}
                      testID="fa-final-prosthetic-plan"
                    />
                    {faFinalProstheticPlan === "Other" && (
                      <TextInput accessibilityLabel="Describe the prosthetic plan"
                        style={s.textArea}
                        value={faFinalProstheticPlanOther}
                        onChangeText={setFaFinalProstheticPlanOther}
                        placeholder="Describe the prosthetic plan…"
                        multiline
                        data-testid="fa-final-prosthetic-plan-other-input"
                      />
                    )}
                  </>
                ) : workflowGroup === "C" ? (
                  <>
                    {/* iter-Feb-2026-B — Group C: Zygoma-specific single plan. */}
                    {procedure?.zp_prosthetic_plan && (
                      <Phase1PlanReferenceBanner
                        rows={[
                          [
                            "Prosthetic Plan",
                            procedure.zp_prosthetic_plan_other ||
                              procedure.zp_prosthetic_plan,
                          ],
                        ]}
                      />
                    )}
                    <GroupedDescDropdown
                      label="Prosthetic Plan"
                      required
                      value={zpFinalProstheticPlan}
                      onChange={(v) => {
                        setZpFinalProstheticPlan(v);
                        if (v !== "Other") setZpFinalProstheticPlanOther("");
                      }}
                      options={GROUP_C_PROSTHETIC_PLAN_OPTIONS}
                      testID="zp-final-prosthetic-plan"
                    />
                    {zpFinalProstheticPlan === "Other" && (
                      <TextInput accessibilityLabel="Describe the prosthetic plan"
                        style={s.textArea}
                        value={zpFinalProstheticPlanOther}
                        onChangeText={setZpFinalProstheticPlanOther}
                        placeholder="Describe the prosthetic plan…"
                        multiline
                        data-testid="zp-final-prosthetic-plan-other-input"
                      />
                    )}
                  </>
                ) : (
                  <>
                    {renderDropdown(
                      "Final Prosthesis Type",
                      finalProsthesis,
                      getOptions(),
                      prosthesisOpen,
                      setProsthesisOpen,
                      (v) => {
                        setFinalProsthesis(v);
                        setProstheticMaterial("");
                        setOverdentureAttachment("");
                      },
                    )}

                    {showMaterial &&
                      renderDropdown(
                        "Prosthetic Material",
                        prostheticMaterial,
                        FP_MATERIAL_OPTIONS,
                        materialOpen,
                        setMaterialOpen,
                        setProstheticMaterial,
                      )}

                    {showOverdenture &&
                      renderDropdown(
                        "Overdenture Attachment",
                        overdentureAttachment,
                        OVERDENTURE_ATTACHMENT_OPTIONS,
                        attachmentOpen,
                        setAttachmentOpen,
                        setOverdentureAttachment,
                      )}
                  </>
                )}
              </>
            )}

            {!isSCImplant &&
              !workflowGroup &&
              renderDropdown(
                "Custom Abutment (optional)",
                customAbutment,
                CUSTOM_ABUTMENT_OPTIONS,
                abutmentOpen,
                setAbutmentOpen,
                setCustomAbutment,
                false,
              )}
          </View>

          {/* ── Payment & Components ── */}
          <View style={s.section}>
            <View style={s.sectionHeader}>
              <Ionicons name="card-outline" size={20} color={THEME.colors.primary} />
              <Text accessibilityRole="header" style={s.sectionTitle}>
                Payment & Components <Text style={{ color: THEME.colors.danger }}>*</Text>
              </Text>
            </View>
            <View style={s.checkRow}>
              <Text style={[s.checkLabel, { flex: 1 }]}>
                Complete Payment Done
              </Text>
              <View style={{ flexDirection: "row", gap: 6 }}>
                {["Yes", "No"].map((opt) => (
                  <TouchableOpacity accessibilityRole="button"
                    key={opt}
                    style={[
                      {
                        paddingHorizontal: 16,
                        paddingVertical: 8,
                        borderRadius: 8,
                        borderWidth: 1.5,
                        borderColor: THEME.colors.borderStrong,
                        backgroundColor: THEME.colors.surfaceSubtle,
                        minWidth: 50,
                        alignItems: "center" as const,
                      },
                      paymentComplete === true &&
                        opt === "Yes" && {
                          borderColor: THEME.colors.success,
                          backgroundColor: THEME.colors.success,
                        },
                      paymentComplete === false &&
                        opt === "No" && {
                          borderColor: THEME.colors.danger,
                          backgroundColor: THEME.colors.danger,
                        },
                    ]}
                    onPress={() => setPaymentComplete(opt === "Yes")}
                  >
                    <Text
                      style={[
                        {
                          fontSize: 13,
                          color: THEME.colors.textSecondary,
                          fontWeight: "600" as const,
                        },
                        (paymentComplete === true && opt === "Yes") ||
                        (paymentComplete === false && opt === "No")
                          ? { color: THEME.colors.textInverse }
                          : {},
                      ]}
                    >
                      {opt}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
            <View style={s.checkRow}>
              <Text style={[s.checkLabel, { flex: 1 }]}>
                All Prosthetic Components Available
              </Text>
              <View style={{ flexDirection: "row", gap: 6 }}>
                {["Yes", "No"].map((opt) => (
                  <TouchableOpacity accessibilityRole="button"
                    key={opt}
                    style={[
                      {
                        paddingHorizontal: 16,
                        paddingVertical: 8,
                        borderRadius: 8,
                        borderWidth: 1.5,
                        borderColor: THEME.colors.borderStrong,
                        backgroundColor: THEME.colors.surfaceSubtle,
                        minWidth: 50,
                        alignItems: "center" as const,
                      },
                      componentsAvailable === true &&
                        opt === "Yes" && {
                          borderColor: THEME.colors.success,
                          backgroundColor: THEME.colors.success,
                        },
                      componentsAvailable === false &&
                        opt === "No" && {
                          borderColor: THEME.colors.danger,
                          backgroundColor: THEME.colors.danger,
                        },
                    ]}
                    onPress={() => setComponentsAvailable(opt === "Yes")}
                  >
                    <Text
                      style={[
                        {
                          fontSize: 13,
                          color: THEME.colors.textSecondary,
                          fontWeight: "600" as const,
                        },
                        (componentsAvailable === true && opt === "Yes") ||
                        (componentsAvailable === false && opt === "No")
                          ? { color: THEME.colors.textInverse }
                          : {},
                      ]}
                    >
                      {opt}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          </View>

          {/* ── Impressions ── */}
          <View style={s.section}>
            <View style={s.sectionHeader}>
              <Ionicons name="scan-outline" size={20} color={THEME.colors.warning} />
              <Text accessibilityRole="header" style={s.sectionTitle}>Impressions</Text>
            </View>
            <Text style={s.label}>
              Select Impression Type <Text style={{ color: THEME.colors.danger }}>*</Text>
            </Text>
            <View style={{ gap: 10 }}>
              {[
                {
                  id: "intraoral_scans",
                  label: "Intra-Oral Scans Made",
                  icon: "phone-portrait-outline",
                },
                {
                  id: "conventional",
                  label: "Conventional Impressions Made",
                  icon: "hand-left-outline",
                },
              ].map((opt) => (
                <TouchableOpacity accessibilityRole="button"
                  key={opt.id}
                  style={[
                    s.impressionCard,
                    impressionType === opt.id && s.impressionCardActive,
                  ]}
                  onPress={() => {
                    setImpressionType(opt.id);
                    // Clear the other modality's sub-fields so nothing stale is persisted.
                    if (opt.id !== "conventional") {
                      setConventionalTrayType("");
                      setImpressionMaterial("");
                      setImpressionMaterialOther("");
                    }
                    if (opt.id !== "intraoral_scans") {
                      setScanner({
                        company: "",
                        companyOther: "",
                        model: "",
                        modelOther: "",
                      });
                      setScanBodyMaterial("");
                      setIosScanBodyTypes([]);
                      setScanLevel("");
                    }
                  }}
                  testID={`impression-${opt.id}`}
                >
                  <Ionicons
                    name={opt.icon as any}
                    size={24}
                    color={impressionType === opt.id ? THEME.colors.primary : THEME.colors.textMuted}
                  />
                  <Text
                    style={[
                      s.impressionLabel,
                      impressionType === opt.id && {
                        color: THEME.colors.primary,
                        fontWeight: "700",
                      },
                    ]}
                  >
                    {opt.label}
                  </Text>
                  {impressionType === opt.id && (
                    <Ionicons
                      name="checkmark-circle"
                      size={22}
                      color={THEME.colors.primary}
                    />
                  )}
                </TouchableOpacity>
              ))}

              {/* iter-191: Tray-type sub-choice — required when conventional is selected. */}
              {impressionType === "conventional" && (
                <View
                  style={{
                    marginTop: 4,
                    paddingLeft: 10,
                    borderLeftWidth: 3,
                    borderLeftColor: THEME.colors.warningBorder,
                  }}
                  testID="conventional-tray-options"
                >
                  <Text style={[s.label, { marginTop: 8 }]}>
                    Tray Technique <Text style={{ color: THEME.colors.danger }}>*</Text>
                  </Text>
                  {[
                    {
                      id: "open_tray",
                      label: "Open Tray Impression",
                      sub: "Direct technique — copings unscrewed through the tray",
                    },
                    {
                      id: "closed_tray",
                      label: "Closed Tray Impression",
                      sub: "Indirect technique — transfer copings reseated after pickup",
                    },
                  ].map((opt) => {
                    const active = conventionalTrayType === opt.id;
                    return (
                      <TouchableOpacity accessibilityRole="button"
                        key={opt.id}
                        style={[
                          s.impressionCard,
                          active && s.impressionCardActive,
                          { marginTop: 6 },
                        ]}
                        onPress={() => setConventionalTrayType(opt.id as any)}
                        testID={`tray-${opt.id}`}
                      >
                        <Ionicons
                          name={
                            opt.id === "open_tray"
                              ? "open-outline"
                              : "lock-closed-outline"
                          }
                          size={22}
                          color={active ? THEME.colors.primary : THEME.colors.textMuted}
                        />
                        <View style={{ flex: 1, marginLeft: 10 }}>
                          <Text
                            style={[
                              s.impressionLabel,
                              active && { color: THEME.colors.primary, fontWeight: "700" },
                              { marginLeft: 0 },
                            ]}
                          >
                            {opt.label}
                          </Text>
                          <Text
                            style={{
                              fontSize: 12,
                              color: THEME.colors.textMuted,
                              marginTop: 2,
                            }}
                          >
                            {opt.sub}
                          </Text>
                        </View>
                        {active && (
                          <Ionicons
                            name="checkmark-circle"
                            size={20}
                            color={THEME.colors.primary}
                          />
                        )}
                      </TouchableOpacity>
                    );
                  })}

                  {/* iter-192: Impression material — only after tray is picked. */}
                  {!!conventionalTrayType && (
                    <View
                      style={{ marginTop: 12 }}
                      testID="impression-material-options"
                    >
                      <Text style={[s.label, { marginTop: 0 }]}>
                        Impression Material Used{" "}
                        <Text style={{ color: THEME.colors.danger }}>*</Text>
                      </Text>
                      {IMPRESSION_MATERIAL_GROUPS.map((group) => (
                        <View key={group.family} style={{ marginTop: 8 }}>
                          <Text
                            style={{
                              fontSize: 12,
                              fontWeight: "700",
                              color: THEME.colors.textMuted,
                              textTransform: "uppercase",
                              letterSpacing: 0.5,
                              marginBottom: 4,
                            }}
                          >
                            {group.family}
                          </Text>
                          {group.options.map((opt) => {
                            const active = impressionMaterial === opt;
                            return (
                              <TouchableOpacity accessibilityRole="button"
                                key={opt}
                                style={[
                                  s.impressionCard,
                                  active && s.impressionCardActive,
                                  { marginTop: 4, paddingVertical: 10 },
                                ]}
                                onPress={() => {
                                  setImpressionMaterial(opt);
                                  setImpressionMaterialOther("");
                                }}
                                testID={`impression-material-${opt.replace(/[^a-zA-Z0-9]/g, "-").toLowerCase()}`}
                              >
                                <Ionicons
                                  name="flask-outline"
                                  size={18}
                                  color={active ? THEME.colors.primary : THEME.colors.textMuted}
                                />
                                <Text
                                  style={[
                                    s.impressionLabel,
                                    { fontSize: 13 },
                                    active && {
                                      color: THEME.colors.primary,
                                      fontWeight: "700",
                                    },
                                  ]}
                                >
                                  {opt}
                                </Text>
                                {active && (
                                  <Ionicons
                                    name="checkmark-circle"
                                    size={18}
                                    color={THEME.colors.primary}
                                  />
                                )}
                              </TouchableOpacity>
                            );
                          })}
                        </View>
                      ))}
                      <TouchableOpacity accessibilityRole="button"
                        style={[
                          s.impressionCard,
                          impressionMaterial === "Other" &&
                            s.impressionCardActive,
                          { marginTop: 10, paddingVertical: 10 },
                        ]}
                        onPress={() => setImpressionMaterial("Other")}
                        testID="impression-material-other"
                      >
                        <Ionicons
                          name="create-outline"
                          size={18}
                          color={
                            impressionMaterial === "Other" ? THEME.colors.primary : THEME.colors.textMuted
                          }
                        />
                        <Text
                          style={[
                            s.impressionLabel,
                            { fontSize: 13 },
                            impressionMaterial === "Other" && {
                              color: THEME.colors.primary,
                              fontWeight: "700",
                            },
                          ]}
                        >
                          Other
                        </Text>
                        {impressionMaterial === "Other" && (
                          <Ionicons
                            name="checkmark-circle"
                            size={18}
                            color={THEME.colors.primary}
                          />
                        )}
                      </TouchableOpacity>
                      {impressionMaterial === "Other" && (
                        <TextInput accessibilityLabel="Describe the impression material"
                          style={[
                            s.input,
                            {
                              marginTop: 8,
                              borderColor: THEME.colors.warningBorder,
                              backgroundColor: THEME.colors.goldLight,
                            },
                          ]}
                          placeholder="Describe the impression material"
                          placeholderTextColor={THEME.colors.placeholder}
                          value={impressionMaterialOther}
                          onChangeText={setImpressionMaterialOther}
                          testID="impression-material-other-input"
                        />
                      )}
                    </View>
                  )}
                </View>
              )}

              {/* iter-Jun-2026: Intraoral scan — scanner, scan body material, type(s), level (all mandatory) */}
              {impressionType === "intraoral_scans" && (
                <View
                  style={{
                    marginTop: 4,
                    paddingLeft: 10,
                    borderLeftWidth: 3,
                    borderLeftColor: THEME.colors.success,
                  }}
                  testID="intraoral-scan-options"
                >
                  <Text style={[s.label, { marginTop: 8 }]}>
                    Intraoral Scanner Used{" "}
                    <Text style={{ color: THEME.colors.danger }}>*</Text>
                  </Text>
                  <ScannerPicker value={scanner} onChange={setScanner} />

                  {[
                    {
                      field: "scan_body_material",
                      label: "Scan Body Material",
                      multi: false,
                      options: SCAN_BODY_MATERIALS,
                      selected: scanBodyMaterial ? [scanBodyMaterial] : [],
                      onPick: (opt: string) => setScanBodyMaterial(opt),
                    },
                    {
                      field: "scan_body_types",
                      label: "Type of Scan Body",
                      multi: true,
                      options: SCAN_BODY_TYPES,
                      selected: iosScanBodyTypes,
                      onPick: (opt: string) =>
                        setIosScanBodyTypes((prev) =>
                          prev.includes(opt)
                            ? prev.filter((x) => x !== opt)
                            : [...prev, opt],
                        ),
                    },
                    {
                      field: "scan_level",
                      label: "Scan Level",
                      multi: false,
                      options: SCAN_LEVELS,
                      selected: scanLevel ? [scanLevel] : [],
                      onPick: (opt: string) => setScanLevel(opt),
                    },
                  ].map((group) => (
                    <View
                      key={group.field}
                      style={{ marginTop: 14 }}
                      testID={`intraoral-${group.field}`}
                    >
                      <Text style={[s.label, { marginTop: 0 }]}>
                        {group.label}{" "}
                        <Text style={{ color: THEME.colors.danger }}>*</Text>{" "}
                        <Text
                          style={{
                            fontSize: 12,
                            color: THEME.colors.textMuted,
                            fontWeight: "500",
                          }}
                        >
                          {group.multi
                            ? "(choose one or more)"
                            : "(choose one)"}
                        </Text>
                      </Text>
                      <View
                        style={{
                          flexDirection: "row",
                          flexWrap: "wrap",
                          gap: 8,
                          marginTop: 6,
                        }}
                      >
                        {group.options.map((opt) => {
                          const active = group.selected.includes(opt);
                          return (
                            <TouchableOpacity accessibilityRole="button"
                              key={opt}
                              onPress={() => group.onPick(opt)}
                              style={{
                                flexDirection: "row",
                                alignItems: "center",
                                gap: 6,
                                paddingHorizontal: 12,
                                paddingVertical: 9,
                                borderRadius: 20,
                                minHeight: 40,
                                borderWidth: 1.5,
                                borderColor: active ? THEME.colors.success : THEME.colors.borderStrong,
                                backgroundColor: active ? THEME.colors.successLight : THEME.colors.surface,
                              }}
                              testID={`intraoral-${group.field}-${opt.replace(/[^a-zA-Z0-9]/g, "-").toLowerCase()}`}
                            >
                              <Ionicons
                                name={
                                  active
                                    ? group.multi
                                      ? "checkbox"
                                      : "radio-button-on"
                                    : group.multi
                                      ? "square-outline"
                                      : "radio-button-off"
                                }
                                size={16}
                                color={active ? THEME.colors.success : THEME.colors.textMuted}
                              />
                              <Text
                                style={{
                                  fontSize: 13,
                                  color: active ? THEME.colors.successDark : THEME.colors.textBody,
                                  fontWeight: active ? "700" : "500",
                                }}
                              >
                                {opt}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    </View>
                  ))}
                  {/* iter-Jun-2026: attach STL/PLY exports + scanner portal link for the Lab Slip */}
                  <ScanFilesSection procedureId={String(id)} canEdit compact />
                </View>
              )}
            </View>
          </View>

          {/* ── iter-194: Shade Selection ── */}
          <View
            style={[
              s.section,
              { borderColor: THEME.colors.warningBorder, backgroundColor: THEME.colors.surfaceSubtle },
            ]}
            testID="shade-selection-section"
          >
            <View style={s.sectionHeader}>
              <Ionicons
                name="color-palette-outline"
                size={20}
                color={THEME.colors.warning}
              />
              <Text accessibilityRole="header" style={[s.sectionTitle, { color: THEME.colors.warning }]}>
                Shade Selection <Text style={{ color: THEME.colors.danger }}>*</Text>
              </Text>
            </View>
            <Text style={{ fontSize: 12, color: THEME.colors.brown, marginBottom: 12 }}>
              {isFullArch
                ? "Full-arch case — record one shade for the anterior segment and one for the posterior segment."
                : "Record one shade per implant. Use the natural standard (Vita Classic / Vita 3D-Master / chairside reference)."}
            </Text>
            {(isFullArch
              ? ["Anterior", "Posterior"]
              : implantPositions.map((p, i) =>
                  p ? `Implant ${p}` : `Implant ${i + 1}`,
                )
            ).map((label, idx) => (
              <View key={idx} style={s.field}>
                <Text style={[s.label, { color: THEME.colors.brown }]}>
                  {label} Shade <Text style={{ color: THEME.colors.danger }}>*</Text>
                </Text>
                <TextInput
                  style={[
                    s.input,
                    { borderColor: THEME.colors.warningBorder, backgroundColor: THEME.colors.surface },
                  ]}
                  value={shadeValues[idx] || ""}
                  onChangeText={(t) => {
                    const next = [...shadeValues];
                    next[idx] = t;
                    setShadeValues(next);
                  }}
                  placeholder="e.g. A2, B1, 2M2"
                  autoCapitalize="characters"
                  testID={`shade-input-${idx}`}
                />
              </View>
            ))}

            <View style={s.field}>
              <Text style={[s.label, { color: THEME.colors.brown }]}>
                Shade Selection Note{" "}
                <Text style={{ fontStyle: "italic", color: THEME.colors.warning }}>
                  (optional — for the lab)
                </Text>
              </Text>
              <TextInput accessibilityLabel="Shade Selection Note"
                style={[
                  s.input,
                  s.textArea,
                  { borderColor: THEME.colors.warningBorder, backgroundColor: THEME.colors.surface },
                ]}
                value={shadeNotes}
                onChangeText={setShadeNotes}
                placeholder="e.g. Cervical A3, body A2, incisal B1; characterise with mamelons; matches #11."
                multiline
                numberOfLines={3}
                testID="shade-notes-input"
              />
            </View>
          </View>

          {/* iter-210: Multi-Unit Abutment override editor — replaces the
              earlier plain-text "Copy MUA from Phase 2" affordance. The
              prosthodontist can adjust angulation / cuff height per tooth at
              delivery. The Lab Slip + case-detail readback prefer this
              override and fall back to phase2_data only when this section is
              empty. Hidden when Phase 2 didn't capture MUA AND the user has
              no rows yet — keeps the form minimal for non-immediate-loading cases. */}
          {(() => {
            const phase2Mua =
              procedure?.phase2_data?.multi_unit_abutment_placed;
            const phase2Details: any[] =
              procedure?.phase2_data?.multi_unit_abutment_details || [];
            const phase2HasMua =
              phase2Mua === "yes" && phase2Details.length > 0;
            // If neither Phase 2 captured MUA nor there are existing rows,
            // do not show the editor at all.
            if (!phase2HasMua && muaRows.length === 0) return null;

            const update = (idx: number, key: keyof MuaRow, val: string) => {
              setMuaTouched(true);
              setMuaRows((prev) =>
                prev.map((r, i) => (i === idx ? { ...r, [key]: val } : r)),
              );
            };
            const addRow = () => {
              setMuaTouched(true);
              setMuaRows((prev) => [
                ...prev,
                { tooth: "", angulation: "", cuff_height: "" },
              ]);
            };
            const removeRow = (idx: number) => {
              setMuaTouched(true);
              setMuaRows((prev) => prev.filter((_, i) => i !== idx));
            };
            const copyFromPhase2 = () => {
              if (!phase2HasMua) return;
              const seeded: MuaRow[] = phase2Details.map((r: any) => ({
                tooth: String(r?.tooth ?? ""),
                angulation: String(r?.angulation ?? ""),
                cuff_height: String(r?.cuff_height ?? ""),
              }));
              setMuaRows(seeded);
              setMuaTouched(true);
              notify(
                "Copied",
                `Multi-unit Abutment details (${seeded.length} ${seeded.length === 1 ? "tooth" : "teeth"}) copied from Phase 2. Edit any field below — the Lab Slip will use these values.`,
              );
            };

            return (
              <View style={s.section} testID="phase4-mua-section">
                <View style={s.sectionHeader}>
                  <Ionicons
                    name="git-compare-outline"
                    size={20}
                    color={THEME.colors.primary}
                  />
                  <Text accessibilityRole="header" style={s.sectionTitle}>Multi-Unit Abutments</Text>
                </View>
                <Text style={s.helperText}>
                  Override the angulation / cuff height per tooth if the
                  prosthetic plan has changed since Phase 2. The Lab Slip will
                  use these values.
                </Text>

                {phase2HasMua && (
                  <TouchableOpacity accessibilityRole="button"
                    style={s.copyMuaBtn}
                    onPress={copyFromPhase2}
                    testID="copy-mua-from-phase2-btn"
                    /* @ts-ignore */ data-testid="copy-mua-from-phase2-btn"
                  >
                    <Ionicons name="copy-outline" size={16} color={THEME.colors.primary} />
                    <Text style={s.copyMuaText}>
                      Copy MUA from Phase 2 ({phase2Details.length})
                    </Text>
                  </TouchableOpacity>
                )}

                {muaRows.length === 0 ? (
                  <View
                    style={{
                      padding: 12,
                      backgroundColor: THEME.colors.background,
                      borderRadius: 8,
                      alignItems: "center",
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 12,
                        color: THEME.colors.textSecondary,
                        fontStyle: "italic",
                      }}
                    >
                      No MUA rows yet — tap "Copy MUA from Phase 2" or "Add MUA"
                      below.
                    </Text>
                  </View>
                ) : (
                  muaRows.map((row, idx) => (
                    <View
                      key={idx}
                      style={[
                        s.muaRow,
                        row.confirmed && {
                          borderColor: THEME.colors.success,
                          borderWidth: 2,
                        },
                      ]}
                      testID={`mua-row-${idx}`}
                    >
                      <View style={s.muaRowHeader}>
                        <Text style={s.muaRowTitle}>
                          {row.tooth
                            ? `Implant ${row.tooth}`
                            : `Implant ${idx + 1}`}
                        </Text>
                        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Delete"
                          onPress={() => removeRow(idx)}
                          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                          testID={`mua-remove-${idx}`}
                        >
                          <Ionicons
                            name="trash-outline"
                            size={18}
                            color={THEME.colors.danger}
                          />
                        </TouchableOpacity>
                      </View>
                      <View style={s.muaInputsRow}>
                        <View style={s.muaInputCell}>
                          <Text style={s.muaInputLabel}>Implant Site</Text>
                          <TextInput accessibilityLabel="Implant Site"
                            style={s.muaInput}
                            value={row.tooth}
                            onChangeText={(t) => update(idx, "tooth", t)}
                            placeholder="e.g. 16"
                            placeholderTextColor={THEME.colors.placeholder}
                            testID={`mua-tooth-${idx}`}
                          />
                        </View>
                        <View style={s.muaInputCell}>
                          <Text style={s.muaInputLabel}>Angulation</Text>
                          <TextInput accessibilityLabel="Angulation"
                            style={s.muaInput}
                            value={row.angulation}
                            onChangeText={(t) => update(idx, "angulation", t)}
                            keyboardType="numeric"
                            placeholder="0 / 17 / 30°"
                            placeholderTextColor={THEME.colors.placeholder}
                            testID={`mua-angulation-${idx}`}
                          />
                        </View>
                        <View style={s.muaInputCell}>
                          <Text style={s.muaInputLabel}>Cuff Height (mm)</Text>
                          <TextInput accessibilityLabel="Cuff Height (mm)"
                            style={s.muaInput}
                            value={row.cuff_height}
                            onChangeText={(t) => update(idx, "cuff_height", t)}
                            keyboardType="numeric"
                            placeholder="e.g. 2.5"
                            placeholderTextColor={THEME.colors.placeholder}
                            testID={`mua-cuff-${idx}`}
                          />
                        </View>
                      </View>
                      {/* iter-Jun-2026 (v13, Chunk G, Ask 1): per-row Confirm
                          checkbox. Lab Slip PDF export is blocked until every
                          MUA row is ticked, ensuring the Cuff Height /
                          Angulation values have been reviewed by the
                          prosthodontist. */}
                      <TouchableOpacity accessibilityRole="checkbox" accessibilityState={{ checked: !!(row.confirmed) }}
                        style={s.muaConfirmRow}
                        onPress={() => {
                          setMuaTouched(true);
                          setMuaRows((prev) =>
                            prev.map((r, i) =>
                              i === idx ? { ...r, confirmed: !r.confirmed } : r,
                            ),
                          );
                        }}
                        testID={`mua-confirm-${idx}`}
                      >
                        <Ionicons
                          name={row.confirmed ? "checkbox" : "square-outline"}
                          size={20}
                          color={row.confirmed ? THEME.colors.success : THEME.colors.textMuted}
                        />
                        <Text
                          style={[
                            s.muaConfirmText,
                            row.confirmed && {
                              color: THEME.colors.success,
                              fontWeight: "700",
                            },
                          ]}
                        >
                          {row.confirmed
                            ? "Confirmed — values reviewed for lab"
                            : "Confirm cuff height & angulation for this implant"}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  ))
                )}

                <TouchableOpacity accessibilityRole="button"
                  style={s.muaAddBtn}
                  onPress={addRow}
                  testID="mua-add-row-btn"
                >
                  <Ionicons
                    name="add-circle-outline"
                    size={18}
                    color={THEME.colors.primary}
                  />
                  <Text style={s.muaAddText}>Add MUA</Text>
                </TouchableOpacity>
              </View>
            );
          })()}

          {/* ── Notes ── */}
          <View style={s.section}>
            <View style={s.sectionHeader}>
              <Ionicons
                name="document-text-outline"
                size={20}
                color={THEME.colors.teal}
              />
              <Text accessibilityRole="header" style={s.sectionTitle}>Notes</Text>
            </View>
            <View style={s.field}>
              <Text style={s.label}>{notesLabel}</Text>
              <TextInput accessibilityLabel="Treatment planning notes, special considerations"
                style={[s.input, s.textArea]}
                value={studentNotes}
                onChangeText={setStudentNotes}
                placeholder="Treatment planning notes, special considerations..."
                multiline
                numberOfLines={3}
                data-testid="phase4-step1-notes"
              />
            </View>
            {user?.role !== "implant_incharge" && (
              <Text style={s.helperText} testID="phase4-step1-approval-helper">
                {user?.role === "supervisor"
                  ? term("Implant In-Charge remark will be added during approval.")
                  : term("Supervisor and In-Charge remarks added during approval.")}
              </Text>
            )}
          </View>

          {/* ── Submit ── */}
          {doneCompleted ? (
            <View
              style={{ padding: 16, paddingBottom: 32, alignItems: "center" }}
              testID="phase4-step1-done-success"
            >
              <View
                style={{
                  paddingHorizontal: 28,
                  paddingVertical: 12,
                  borderRadius: 999,
                  backgroundColor: THEME.colors.successLight,
                  borderWidth: 1.5,
                  borderColor: THEME.colors.success,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                }}
              >
                <Ionicons name="checkmark-circle" size={20} color={THEME.colors.successDark} />
                <Text
                  style={{
                    fontSize: 15,
                    fontWeight: "800",
                    color: THEME.colors.successDark,
                    letterSpacing: 0.5,
                  }}
                >
                  Approved
                </Text>
              </View>
              <TouchableOpacity accessibilityRole="button"
                onPress={() => router.replace(`/procedures/${id}`)}
                style={{ marginTop: 14 }}
                testID="phase4-step1-view-case-link"
              >
                <Text
                  style={{
                    color: THEME.colors.primary,
                    fontWeight: "600",
                    fontSize: 14,
                    textDecorationLine: "underline",
                  }}
                >
                  View Case
                </Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={{ padding: 16, paddingBottom: 32, gap: 10 }}>
              {/* iter-197: form-level Note to the Lab — same UX as case-detail.
                Optional, capped at 150 words. Passed into the slip generator
                as `lab_slip_note` and rendered in the PDF's Special
                Instructions section. */}
              {(() => {
                const wordCount = labSlipNote.trim()
                  ? labSlipNote.trim().split(/\s+/).length
                  : 0;
                const overLimit = wordCount > 150;
                return (
                  <View testID="form-lab-slip-note-block">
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
                        (optional, up to 150 words — included in the lab slip)
                      </Text>
                    </Text>
                    <TextInput accessibilityLabel="Note to the Lab"
                      multiline
                      numberOfLines={4}
                      value={labSlipNote}
                      onChangeText={(t) => {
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
                      placeholder="e.g. Try-in next Wednesday; emphasise palatal cusp; deliver in a Glidewell case."
                      placeholderTextColor={THEME.colors.placeholder}
                      style={{
                        borderWidth: 1,
                        borderColor: overLimit ? THEME.colors.danger : THEME.colors.purpleBorder,
                        borderRadius: 8,
                        padding: 10,
                        minHeight: 90,
                        backgroundColor: THEME.colors.surface,
                        color: THEME.colors.text,
                        fontSize: 13,
                        textAlignVertical: "top",
                      }}
                      testID="form-lab-slip-note-input"
                    />
                    <Text
                      style={{
                        fontSize: 12,
                        color: overLimit ? THEME.colors.danger : THEME.colors.purple,
                        marginTop: 4,
                        textAlign: "right",
                      }}
                    >
                      {wordCount}/150 words
                      {overLimit ? " — trim to enable Generate" : ""}
                    </Text>
                  </View>
                );
              })()}

              {/* iter-194: Generate Lab Slip — soft-saves (?save_only=true) and
                opens the slip with the freshly-saved values + form Note. */}
              <TouchableOpacity accessibilityRole="button"
                style={[
                  s.labSlipBtn,
                  (labSlipLoading ||
                    labSlipNote.trim().split(/\s+/).filter(Boolean).length >
                      150) && { opacity: 0.6 },
                ]}
                onPress={handleGenerateLabSlip}
                disabled={
                  labSlipLoading ||
                  loading ||
                  labSlipNote.trim().split(/\s+/).filter(Boolean).length > 150
                }
                testID="phase4-step1-generate-lab-slip"
              >
                {labSlipLoading ? (
                  <ActivityIndicator color={THEME.colors.purple} />
                ) : (
                  <>
                    <Ionicons name="print-outline" size={20} color={THEME.colors.purple} />
                    <Text style={s.labSlipText}>Generate Lab Slip</Text>
                  </>
                )}
              </TouchableOpacity>
              {/* Patient Photograph section — end of the phase form, just above the date. */}
              <PatientPhotographSection procedureId={String(id)} phase={4} embedded initiallyOpen />
              {/* iter-332: actual date Phase 4 Step 1 (impression / try-in) was done. */}
              <DoneDatePicker
                label="Done On (Phase 4 Step 1 — Impressions / Try-In)"
                value={doneDate}
                onChange={setDoneDate}
                testID="phase4-step1-done-date"
                helperText="Pick the date you actually performed this step. Defaults to today; back-date up to 30 days; future dates not allowed."
              />
              {/* iter-262: visually disabled when validateForm() returns a message. */}
              {(() => {
                const validationError = validateForm();
                const canSubmit = validationError === null;
                const isInchargeSelf =
                  user?.role === "implant_incharge" &&
                  appRole(procedure?.created_by_role) === "implant_incharge" &&
                  user?.id === procedure?.created_by_id;
                return (
                  <>
                    {/* UI/UX plan item 9: this form checks one thing at a time,
                        so show the next thing to complete. */}
                    <MissingItemsPanel
                      nextOnly
                      groups={[{ section: "Phase 4 Step 1", items: validationError ? [validationError.replace(/^Please /, "").replace(/^./, (c) => c.toUpperCase())] : [] }]}
                    />
                    <TouchableOpacity accessibilityRole="button"
                      style={[
                        s.submitBtn,
                        loading && { opacity: 0.6 },
                        !canSubmit && { backgroundColor: THEME.colors.iconMuted },
                      ]}
                      onPress={handleSubmit}
                      disabled={loading || labSlipLoading}
                      data-testid="phase4-step1-submit"
                    >
                      {loading ? (
                        <ActivityIndicator color={THEME.colors.textInverse} />
                      ) : (
                        <>
                          <Ionicons
                            name={
                              canSubmit ? "checkmark-circle" : "lock-closed"
                            }
                            size={22}
                            color={THEME.colors.textInverse}
                          />
                          <Text style={s.submitText}>
                            {isInchargeSelf
                              ? "Done"
                              : "Submit Step 1 for Approval"}
                          </Text>
                        </>
                      )}
                    </TouchableOpacity>
                    {!canSubmit && !loading && (
                      <Text
                        style={{
                          marginTop: 8,
                          textAlign: "center",
                          color: THEME.colors.textMuted,
                          fontSize: 12,
                          fontWeight: "600",
                        }}
                      >
                        Required fields missing — tap to see what's missing
                      </Text>
                    )}
                  </>
                );
              })()}
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: THEME.colors.background },
  scroll: { paddingBottom: 32 },
  pageTitle: {
    fontSize: 18,
    fontWeight: "700",
    color: THEME.colors.text,
    textAlign: "center",
    paddingVertical: 16,
  },
  section: {
    backgroundColor: THEME.colors.surface,
    marginHorizontal: 16,
    marginBottom: 16,
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
    borderColor: THEME.colors.border,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 14,
  },
  sectionTitle: { fontSize: 16, fontWeight: "700", color: THEME.colors.text },
  field: { marginBottom: 14 },
  label: { fontSize: 13, fontWeight: "600", color: THEME.colors.textBody, marginBottom: 6 },
  input: {
    borderWidth: 1,
    borderColor: THEME.colors.borderStrong,
    borderRadius: 8,
    padding: 12,
    fontSize: 14,
    backgroundColor: THEME.colors.surfaceSubtle,
    minHeight: 44,
  },
  textArea: { minHeight: 80, textAlignVertical: "top" },
  helperText: {
    fontSize: 12,
    color: THEME.colors.textMuted,
    fontStyle: "italic",
    marginTop: 4,
  },
  dropdown: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    borderWidth: 1,
    borderColor: THEME.colors.borderStrong,
    borderRadius: 8,
    padding: 12,
    backgroundColor: THEME.colors.surfaceSubtle,
  },
  dropdownText: { fontSize: 14, color: THEME.colors.text, flex: 1 },
  ddList: {
    maxHeight: 250,
    borderWidth: 1,
    borderColor: THEME.colors.borderStrong,
    borderRadius: 8,
    marginTop: 4,
    backgroundColor: THEME.colors.surface,
  },
  ddItem: { padding: 12, borderBottomWidth: 1, borderBottomColor: THEME.colors.borderLight },
  ddItemActive: { backgroundColor: THEME.colors.primaryLight },
  ddItemText: { fontSize: 14, color: THEME.colors.text },
  checkRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.borderLight,
  },
  checkLabel: { flex: 1, fontSize: 14, color: THEME.colors.text },
  impressionCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    borderWidth: 1.5,
    borderColor: THEME.colors.borderStrong,
    borderRadius: 10,
    backgroundColor: THEME.colors.surfaceSubtle,
  },
  impressionCardActive: { borderColor: THEME.colors.primary, backgroundColor: THEME.colors.primaryLight },
  impressionLabel: { flex: 1, fontSize: 14, color: THEME.colors.textBody },
  submitBtn: {
    flexDirection: "row",
    backgroundColor: THEME.colors.purple,
    borderRadius: 12,
    padding: 16,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  submitText: { color: THEME.colors.textInverse, fontSize: 16, fontWeight: "700" },
  // iter-194: Lab-slip button — outlined version of the submit button so it
  // reads as a secondary action sitting above the primary Submit.
  labSlipBtn: {
    flexDirection: "row",
    backgroundColor: THEME.colors.surface,
    borderRadius: 12,
    padding: 14,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderWidth: 1.5,
    borderColor: THEME.colors.purple,
  },
  labSlipText: {
    color: THEME.colors.purple,
    fontSize: 15,
    fontWeight: "700",
    letterSpacing: 0.3,
  },
  // iter-140: Copy MUA from Phase 2 affordance (blue theme matches Phase 2 MUA card)
  copyMuaBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    alignSelf: "flex-start",
    backgroundColor: THEME.colors.primaryLight,
    borderColor: THEME.colors.primaryBorder,
    borderWidth: 1.5,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 10,
  },
  copyMuaText: {
    fontSize: 12,
    fontWeight: "700",
    color: THEME.colors.primary,
    letterSpacing: 0.2,
  },
  // iter-210: structured MUA editor cells.
  muaRow: {
    backgroundColor: THEME.colors.surfaceSubtle,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: THEME.colors.primaryBorder,
    padding: 10,
    marginBottom: 10,
  },
  muaRowHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  muaRowTitle: {
    fontSize: 13,
    fontWeight: "700",
    color: THEME.colors.primaryDark,
  },
  muaInputsRow: {
    flexDirection: "row",
    gap: 8,
    flexWrap: "wrap",
  },
  muaInputCell: {
    flex: 1,
    minWidth: 90,
  },
  muaInputLabel: {
    fontSize: 12,
    fontWeight: "600",
    color: THEME.colors.primary,
    marginBottom: 4,
  },
  muaInput: {
    borderWidth: 1,
    borderColor: THEME.colors.primaryBorder,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13,
    color: THEME.colors.text,
    backgroundColor: THEME.colors.surface,
  },
  muaAddBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    alignSelf: "flex-start",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: THEME.colors.primaryBorder,
    backgroundColor: THEME.colors.surface,
    marginTop: 6,
  },
  muaAddText: {
    fontSize: 12,
    fontWeight: "700",
    color: THEME.colors.primary,
    letterSpacing: 0.2,
  },
  // iter-Jun-2026 (v13, Chunk G, Ask 1): per-row Confirm checkbox.
  muaConfirmRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: THEME.colors.borderLight,
  },
  muaConfirmText: {
    fontSize: 12,
    color: THEME.colors.textSecondary,
    fontWeight: "600",
    flex: 1,
  },
});

// iter-Feb-2026-B — Reusable Phase-4 helpers.
//
// Phase1PlanReferenceBanner
//   Amber "reference" card summarising the Phase 1 plan so the operator
//   can see what was originally planned and change it here if needed.
//   Rows: [label, value][] — falsy values are skipped so callers can
//   pass the raw doc without pre-filtering.
function Phase1PlanReferenceBanner({
  rows,
}: {
  rows: [string, string | undefined | null][];
}) {
  const visible = rows.filter((r) => !!r[1]);
  if (visible.length === 0) return null;
  return (
    <View
      style={{
        backgroundColor: THEME.colors.goldLight,
        borderRadius: 10,
        padding: 12,
        marginBottom: 12,
        borderWidth: 1,
        borderColor: THEME.colors.goldBorder,
      }}
    >
      <Text
        style={{
          fontSize: 12,
          color: THEME.colors.brown,
          fontWeight: "800",
          letterSpacing: 0.5,
          marginBottom: 4,
        }}
      >
        PHASE 1 PLAN (REFERENCE)
      </Text>
      {visible.map(([label, val]) => (
        <Text
          key={label}
          style={{ fontSize: 13, color: THEME.colors.text, marginTop: 2 }}
        >
          <Text style={{ fontWeight: "700" }}>{label}: </Text>
          {val}
        </Text>
      ))}
      <Text
        style={{
          fontSize: 12,
          color: THEME.colors.brown,
          marginTop: 6,
          fontStyle: "italic",
        }}
      >
        You may keep or change the plan below. All changes are audited.
      </Text>
    </View>
  );
}

// SCPickerRow — a GroupedDescDropdown paired with an "Other" free-text
// input that only appears when the user picks "Other" from the dropdown.
// Extracted to keep the Group A 4-part flow readable.
function SCPickerRow({
  label,
  value,
  other,
  setV,
  setO,
  options,
  testID,
}: {
  label: string;
  value: string;
  other: string;
  setV: (v: string) => void;
  setO: (v: string) => void;
  options: import("../../../constants/singleConventional").OptionDesc[];
  testID: string;
}) {
  return (
    <>
      <GroupedDescDropdown
        label={label}
        required
        value={value}
        onChange={(v) => {
          setV(v);
          if (v !== "Other") setO("");
        }}
        options={options}
        testID={testID}
      />
      {value === "Other" && (
        <TextInput accessibilityLabel={`Describe the ${label.replace(/^\d+\.\s*/, "").toLowerCase()}…`}
          style={{
            borderWidth: 1,
            borderColor: THEME.colors.borderStrong,
            borderRadius: 10,
            padding: 12,
            fontSize: 14,
            minHeight: 68,
            textAlignVertical: "top",
            backgroundColor: THEME.colors.surface,
            marginBottom: 12,
          }}
          value={other}
          onChangeText={setO}
          placeholder={`Describe the ${label.replace(/^\d+\.\s*/, "").toLowerCase()}…`}
          multiline
          data-testid={`${testID}-other-input`}
        />
      )}
    </>
  );
}
