/**
 * New Case, part 1: who is filling in the form, which step they are on, the form
 * values, the Existing Implant branch and the returning-patient lookups.
 * 
 * New Case was one 9,414-line file. It is now three hooks called in a fixed order
 * (setup, form, submit), one plain function (progress) and one component per step.
 * Hooks must stay in these three files and must never be called after a return:
 * that caused the earlier "Rendered fewer hooks than expected" crash.
 */
import { term } from '@/utils/clinic';
import React, { useState, useRef, useMemo, useEffect } from 'react';
import { useWindowDimensions, AppState } from 'react-native';
import ScrollView from '@/components/KeyboardAwareScrollView';
import { useRouter, useLocalSearchParams } from 'expo-router';
import api from '../../utils/api';
import { useAuth } from '../../contexts/AuthContext';
import { SitePlan, isExtractionSite } from '../../constants/sitePlan';
import { ZygomaPterygoidPhase1Data } from '../ZygomaPterygoidPhase1Form';
import { AdditionalFindings } from '../AdditionalFindingsCard';
import { Phase1Diagnosis } from '../ClinicalDiagnosisCard';
import { FULL_ARCH_GROUP, NON_FULL_ARCH_TYPES, CLINICAL_EXAM_GROUP, getProstheticOptions, isZygomaFullArchProcedure } from '../../constants/checklist';
import { notify } from '../../utils/toast';
import { staticStyles } from './styles';

export function useNewCaseSetup() {
  const { width } = useWindowDimensions();
  const isTablet = width >= 768;
  const { user } = useAuth();
  const router = useRouter();
  const params = useLocalSearchParams<{
    draftId?: string;
    augResumeId?: string;
  }>();
  const [step, setStep] = useState<"details" | "implants" | "review">(
    "details",
  );
  // iter-348: Pre-submit Review screen — shown to Supervisor / Implant
  // In-Charge (the roles whose Phase 1 approval otherwise gets auto-stamped
  // without an explicit review) right before the final submit. Holds the
  // fetched implant plan so the review screen doesn't need to refetch it.
  const [reviewPlan, setReviewPlan] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [supervisors, setSupervisors] = useState<any[]>([]);
  const [incharges, setIncharges] = useState<any[]>([]);
  const [createdProcedureId, setCreatedProcedureId] = useState<string | null>(
    null,
  );
    const [phase1Diagnosis, setPhase1Diagnosis] = useState<Phase1Diagnosis | null>(null);
  const [phase1Done, setPhase1Done] = useState(false);
  const [isDraftResume, setIsDraftResume] = useState(false);
  // iter-222: full procedure record when resuming an existing-implant draft.
  // ExistingImplantSection hydrates its internal state from this snapshot.
  const [existingImplantDraft, setExistingImplantDraft] = useState<any | null>(
    null,
  );
  // iter-231: surfaced from ExistingImplantSection so the parent's Clinical
  // Examination + Medical Assessment gates can fire using the original
  // procedure type and the lifted implant tooth-positions.
  const [existingOrigProcedure, setExistingOrigProcedure] =
    useState<string>("");
  const [existingImplantTeeth, setExistingImplantTeeth] = useState<string[]>(
    [],
  );
  // iter-232: handle exposed by ExistingImplantSection so the parent can
  // render the action buttons at the very bottom of the form (after
  // Clinical Examination + Medical Assessment).
  const [existingSubmitApi, setExistingSubmitApi] = useState<null | {
    submit: (phase: "phase3" | "phase4_step1" | "draft") => Promise<void>;
    submitting: boolean;
    isDraftResume: boolean;
    canSubmit: boolean;
    needsApproval: boolean;
    labels: { phase3: string; phase4: string };
  }>(null);

  // iter-236: sticky progress indicator for the long Existing Implant form.
  // We track 5 milestone sections via onLayout-captured Y positions and bump
  // `currentExistingStep` on scroll. The 5 milestones map to the natural
  // sub-flows users tackle one after another:
  //   0 → Case Details (patient / chief complaint / faculty / procedure / payment)
  //   1 → Implant Details (Type of Implant Procedure Done + Arch + FDI + Implant Selection + Prosthetic History)
  //   2 → Clinical Examination
  //   3 → Medical Assessment
  //   4 → Submit
  // iter-238: renamed "Implant Inventory" → "Implant Details" per user request.
  const EXISTING_STEP_LABELS = [
    "Case Details",
    "Implant Details",
    "Clinical Examination",
    "Medical Assessment",
    "Submit",
  ];
  const existingStepYs = useRef<number[]>([0, 0, 0, 0, 0]);
  const [currentExistingStep, setCurrentExistingStep] = useState(0);
  // iter-238 hotfix: `scrollRef` MUST be declared before the early return at
  // `if (step === 'implants' && createdProcedureId)` further down — otherwise
  // the hook-count differs between the two render paths and React crashes
  // with "Rendered fewer hooks than expected" when a draft is resumed and
  // step transitions to 'implants'.
  const scrollRef = useRef<ScrollView | null>(null);
  const onExistingStepLayout = (idx: number) => (e: any) => {
    const y = e?.nativeEvent?.layout?.y ?? 0;
    existingStepYs.current[idx] = y;
  };
  const onScrollExisting = (e: any) => {
    const y = e?.nativeEvent?.contentOffset?.y ?? 0;
    // pick the largest index whose recorded Y is below current scroll + 120px peek
    let idx = 0;
    for (let i = 0; i < existingStepYs.current.length; i++) {
      if (existingStepYs.current[i] && existingStepYs.current[i] <= y + 120)
        idx = i;
    }
    if (idx !== currentExistingStep) setCurrentExistingStep(idx);
  };
  const jumpToExistingStep = (idx: number) => {
    const y = existingStepYs.current[idx] || 0;
    // small upward offset so the section title isn't hidden under the sticky strip
    scrollRef.current?.scrollTo({ y: Math.max(0, y - 24), animated: true });
    // iter-237: optimistically set the active pill so the strip gives
    // immediate feedback — the onScroll handler will reconcile if the
    // section's actual Y resolves differently.
    setCurrentExistingStep(idx);
  };

  // ── Form State ──
  const [formData, setFormData] = useState({
    patient_name: "",
    age: "",
    sex: "",
    profession: "",
    mobile_number: "",
    patient_email: "",
    registration_number: "",
    linked_parent_case_id: "",
    chief_complaint: "",
    student_name: user?.role === "student" ? user?.name || "" : "",
    supervisor_id:
      user?.role === "supervisor" || user?.role === "implant_incharge"
        ? user?.id || ""
        : "",
    supervisor_name:
      user?.role === "supervisor" || user?.role === "implant_incharge"
        ? user?.name || ""
        : "",
    implant_incharge_id:
      user?.role === "implant_incharge" ? user?.id || "" : "",
    implant_incharge_name:
      user?.role === "implant_incharge" ? user?.name || "" : "",
    receipt_number: "",
    amount_paid: "",
    procedure_date: "",
    procedure_time: "",
    // iter-Jun-2026: optional Postgraduate-student assistant (read-only reviewer)
    assistant_id: "",
    assistant_name: "",
    implant_procedure_type: "",
    // iter-307: New "Number of Implants" sub-question — only used for
    // Immediate / PET / GBR / Guided Surgery / Sinus Lift procedure
    // types.  Empty for every other type.
    num_implants: "",
    // iter-328: Sinus Lift specific sub-fields, only used when
    // implant_procedure_type === 'Sinus Lift'. The first two are
    // dropdowns; the third is a multiline note (≤150 char soft limit).
    sinus_lift_type: "",
    bone_graft_material_details: "",
    overdenture_type: "",
    procedure_surgery_type: "",
    guided_surgery_type: "",
    static_guide_type: "",
    sleeve_type: "",
    dynamic_nav_system: "",
    teeth_present: [] as string[],
    missing_teeth: [] as string[],
    edentulous_site_measurements: {} as Record<
      string,
      { oc?: string; md?: string }
    >,
    socket_types: {} as Record<string, string>,
    // Dec 2026: per-site plan (FDI → site type, socket findings, sinus lift).
    site_plan: {} as SitePlan,
    preop_prescription_required: false,
    preop_prescription: null as any,
    arch: "",
    loading_type: [] as string[],
    prosthetic_plan: "",
    prosthetic_plan_other: "",
    // iter-137: Type of Attachment — shown when Prosthetic Plan is
    // "Overdenture with Attachment". "Other" opens the free-text field below.
    attachment_type: "",
    attachment_type_other: "",
    // iter-Feb-2026: Single-Conventional-Implant workflow fields.
    // Only used when implant_procedure_type === 'Single Conventional Implant'.
    // • type_of_provisional — required when Immediate Loading is picked.
    // • sc_abutment_type / sc_retention_type / sc_crown_material — replace
    //   the legacy Prosthetic Plan dropdown for this procedure type.
    type_of_provisional: "",
    type_of_provisional_other: "",
    sc_abutment_type: "",
    sc_abutment_type_other: "",
    sc_retention_type: "",
    sc_retention_type_other: "",
    sc_crown_material: "",
    sc_crown_material_other: "",
    // iter-Feb-2026-B — Multiple / Full-Arch / Zygoma workflow.
    // Group A (Multi Conv + Pterygoid+Conv): 4 fields
    // Group B (All-on-X): fa_prosthetic_plan
    // Group C (Quad Zygoma + Zygo variants): zp_prosthetic_plan
    ma_prosthesis_type: "",
    ma_prosthesis_type_other: "",
    ma_abutment_type: "",
    ma_abutment_type_other: "",
    ma_retention_type: "",
    ma_retention_type_other: "",
    ma_crown_material: "",
    ma_crown_material_other: "",
    fa_prosthetic_plan: "",
    fa_prosthetic_plan_other: "",
    zp_prosthetic_plan: "",
    zp_prosthetic_plan_other: "",
    bone_graft_specifications: "",
    edentulous_sites: [] as string[],
    // Clinical Examination
    occlusocervical_height: "",
    mesiodistal_space: "",
    arch_condition: "",
    ridge_contour: "",
    soft_tissue_thickness: "",
    keratinized_mucosa: "",
    // Per-cluster intraoral findings (non-full-arch, ≥2 missing teeth, ≠ Single
    // Conventional Implant). Keyed by the leader-tooth of each missing run so
    // an adjacent cluster shares one set of values, while non-adjacent gaps
    // each get their own card. Falls back to the legacy single fields above
    // for older cases / single-tooth flows.
    clinical_exam_per_site: {} as Record<
      string,
      {
        ridge_contour?: string;
        soft_tissue_thickness?: string;
        keratinized_mucosa?: string;
      }
    >,
    periodontal_status: "",
    additional_findings: {} as AdditionalFindings,
    // Occlusal Analysis (non-full-arch)
    occlusal_scheme: "",
    parafunction_habit: "",
    vertical_dimension: "",
    opposing_dentition: "",
    // Occlusal Analysis (full-arch)
    vertical_dimension_mm: "",
    available_interarch_space: "",
    opposing_arch: "",
    tmj: "",
    // Aesthetic Risk Assessment
    smile_line: "",
    gingival_biotype: "",
    // iter-Jun-2026: ERA factors for anterior-maxilla cases (FDI 11–13 / 21–23)
    aesthetic_risk: {} as Record<string, string>,
    atrophy_max_ant_h: "",
    atrophy_max_post_h: "",
    atrophy_max_ant_w: "",
    atrophy_max_post_w: "",
    atrophy_man_ant_h: "",
    atrophy_man_post_h: "",
    atrophy_man_ant_w: "",
    atrophy_man_post_w: "",
    // Medical Assessment
    medical_assessment: {} as Record<string, string>,
    medical_risk_level: "",
    // iter-Feb-2026: Zygoma & Pterygoid workflow data.
    zygoma_pterygoid_data: null as ZygomaPterygoidPhase1Data | null,
    zygoma_pterygoid_configuration: undefined as string | undefined,
    // iter-Feb-2026 (v3): Conventional implant placement sites for mixed
    // advanced+conventional cases (Pterygoid+Conv, Zygoma+Conv, all-3).
    conventional_implant_locations: [] as string[],
  });

  // Checklist state
  const [checklistItems, setChecklistItems] = useState<Record<string, boolean>>(
    {},
  );
  // iter-251: Phase 1 Checklist info-popover — clinical protocol reminders
  // attached to each checklist item. Tap ℹ️ → modal shows the tooltip.
  const [activeTooltip, setActiveTooltip] = useState<{
    label: string;
    tooltip: string;
  } | null>(null);
  const [showSupervisorPicker, setShowSupervisorPicker] = useState(false);
  const [showInchargePicker, setShowInchargePicker] = useState(false);
  const [isPlanComplete, setIsPlanComplete] = useState(false);

  // Dynamic responsive styles to prevent stretching on iPad
  const styles = useMemo(
    () => ({
      ...staticStyles,
      headerBar: [
        staticStyles.headerBar,
        isTablet && {
          maxWidth: 800,
          alignSelf: "center" as const,
          width: "100%" as const,
        },
      ],
      existingProgressBar: [
        staticStyles.existingProgressBar,
        isTablet && {
          maxWidth: 800,
          alignSelf: "center" as const,
          width: "100%" as const,
        },
      ],
      section: [
        staticStyles.section,
        isTablet && {
          maxWidth: 800,
          alignSelf: "center" as const,
          width: "100%" as const,
        },
      ],
      continueBtn: [
        staticStyles.continueBtn,
        isTablet && {
          maxWidth: 800,
          alignSelf: "center" as const,
          width: "100%" as const,
        },
      ],
      stepHeader: [
        staticStyles.stepHeader,
        isTablet && {
          maxWidth: 800,
          alignSelf: "center" as const,
          width: "100%" as const,
        },
      ],
      submitContainer: [
        staticStyles.submitContainer,
        isTablet && {
          maxWidth: 800,
          alignSelf: "center" as const,
          width: "100%" as const,
        },
      ],
    }),
    [isTablet],
  );

  // iter-231: for Existing Implant cases use the *original* procedure type
  // captured inside ExistingImplantSection so the Clinical Examination + Medical
  // Assessment blocks fire with the same gates (cluster, non-cluster, full-arch,
  // overdenture-as-full-arch) as routine cases.
  const isExistingImplantCase =
    formData.implant_procedure_type === "Existing Implant";
  // iter-393: Pre-Implant Augmentation — when Yes, the implant-specific
  // sections are deferred and the case is created via a minimal endpoint.
  const [augmentationRequired, setAugmentationRequired] = useState<
    "" | "Yes" | "No"
  >("");
  const [submittingAug, setSubmittingAug] = useState(false);
  // iter-393: set when resuming Phase 1 after an approved augmentation
  // ("Proceed to Phase 2"). The augmentation question is hidden and the final
  // submit PUTs onto the existing case instead of creating a new one.
  const [augResumeId, setAugResumeId] = useState<string | null>(null);
  const isAugCase = augmentationRequired === "Yes" && !isExistingImplantCase;

  // iter-397: existing-patient detection by registration number (hybrid
  // multi-implant mechanism). Debounced lookup → banner + auto-fill + link.
  const [patientLookup, setPatientLookup] = useState<any | null>(null);
  const [lookupDismissed, setLookupDismissed] = useState(false);
  const [lookupAutofilled, setLookupAutofilled] = useState(false);
  const lookupTimer = useRef<any>(null);
  useEffect(() => {
    if (lookupTimer.current) clearTimeout(lookupTimer.current);
    const reg = formData.registration_number?.trim();
    // Skip while resuming a draft / augmentation case — the reg number there
    // belongs to the case being edited, not a new episode.
    if (
      !reg ||
      reg.length < 2 ||
      isDraftResume ||
      !!params.draftId ||
      !!augResumeId ||
      !!createdProcedureId
    ) {
      setPatientLookup(null);
      setLookupAutofilled(false);
      return;
    }
    lookupTimer.current = setTimeout(async () => {
      try {
        const res = await api.get(
          `/procedures/patient-lookup?registration_number=${encodeURIComponent(reg)}`,
        );
        if (res.data?.found) {
          setPatientLookup(res.data);
          setLookupDismissed(false);
          setFormData((prev) => ({
            ...prev,
            linked_parent_case_id: res.data.latest_case_id || "",
          }));
        } else {
          setPatientLookup(null);
          setLookupAutofilled(false);
          setFormData((prev) =>
            prev.linked_parent_case_id
              ? { ...prev, linked_parent_case_id: "" }
              : prev,
          );
        }
      } catch {
        setPatientLookup(null);
      }
    }, 600);
    return () => {
      if (lookupTimer.current) clearTimeout(lookupTimer.current);
    };
  }, [
    formData.registration_number,
    isDraftResume,
    params.draftId,
    augResumeId,
    createdProcedureId,
  ]);

  const applyPatientAutofill = () => {
    const p = patientLookup?.patient;
    if (!p) return;
    setFormData((prev) => ({
      ...prev,
      patient_name: p.patient_name || prev.patient_name,
      age: p.age || prev.age,
      sex: p.sex || prev.sex,
      profession: p.profession || prev.profession,
      mobile_number: p.mobile_number || prev.mobile_number,
      patient_email: p.patient_email || prev.patient_email,
      medical_assessment: (p.medical_assessment &&
      Object.keys(p.medical_assessment).length
        ? p.medical_assessment
        : prev.medical_assessment) as Record<string, string>,
      medical_risk_level: p.medical_risk_level || prev.medical_risk_level,
    }));
    setLookupAutofilled(true);
  };

  // iter-398: exact-name match detection ("same name → maybe same patient").
  // Never auto-links — the clinician confirms via auto-fill or hits Cancel.
  const [nameLookup, setNameLookup] = useState<any | null>(null);
  const [nameCancelledFor, setNameCancelledFor] = useState("");
  const nameTimer = useRef<any>(null);
  useEffect(() => {
    if (nameTimer.current) clearTimeout(nameTimer.current);
    const nm = formData.patient_name?.trim();
    if (
      !nm ||
      nm.length < 3 ||
      isDraftResume ||
      !!params.draftId ||
      !!augResumeId ||
      !!createdProcedureId ||
      !!patientLookup?.found ||
      nameCancelledFor.toLowerCase() === nm.toLowerCase()
    ) {
      setNameLookup(null);
      return;
    }
    nameTimer.current = setTimeout(async () => {
      try {
        const res = await api.get(
          `/procedures/patient-name-lookup?patient_name=${encodeURIComponent(nm)}`,
        );
        setNameLookup(res.data?.found ? res.data : null);
      } catch {
        setNameLookup(null);
      }
    }, 600);
    return () => {
      if (nameTimer.current) clearTimeout(nameTimer.current);
    };
  }, [
    formData.patient_name,
    isDraftResume,
    params.draftId,
    augResumeId,
    createdProcedureId,
    patientLookup?.found,
    nameCancelledFor,
  ]);

  const applyNameMatchAutofill = (entry: any) => {
    const p = entry?.patient;
    if (!p) return;
    setFormData((prev) => ({
      ...prev,
      patient_name: p.patient_name || prev.patient_name,
      age: p.age || prev.age,
      sex: p.sex || prev.sex,
      profession: p.profession || prev.profession,
      mobile_number: p.mobile_number || prev.mobile_number,
      patient_email: p.patient_email || prev.patient_email,
      registration_number:
        entry.registration_number || prev.registration_number,
      linked_parent_case_id: entry.latest_case_id || "",
      medical_assessment: (p.medical_assessment &&
      Object.keys(p.medical_assessment).length
        ? p.medical_assessment
        : prev.medical_assessment) as Record<string, string>,
      medical_risk_level: p.medical_risk_level || prev.medical_risk_level,
    }));
    // Filling registration_number hands over to the reg-number lookup, whose
    // banner now renders in the already-auto-filled state.
    setLookupAutofilled(true);
    setNameLookup(null);
  };

  const cancelNameMatch = () => {
    setNameCancelledFor(formData.patient_name?.trim() || "");
    setNameLookup(null);
    setFormData((prev) =>
      prev.linked_parent_case_id
        ? { ...prev, linked_parent_case_id: "" }
        : prev,
    );
  };

  const submitAugmentationCase = async () => {
    const missing: string[] = [];
    if (!formData.patient_name?.trim()) missing.push("Patient Name");
    if (!formData.registration_number?.trim())
      missing.push("Registration Number");
    if (!formData.supervisor_id) missing.push(term("Supervisor"));
    if (!formData.implant_incharge_id) missing.push(term("Implant In-Charge"));
    if (!formData.receipt_number?.trim()) missing.push("Receipt Number");
    if (!formData.amount_paid) missing.push("Amount Paid");
    if (!formData.procedure_date) missing.push("Augmentation Surgery Date");
    if (!formData.procedure_time) missing.push("Time Slot");
    if (missing.length) {
      notify("Incomplete", `Please complete:\n• ${missing.join("\n• ")}`);
      return;
    }
    setSubmittingAug(true);
    try {
      const res = await api.post("/procedures/augmentation-case", {
        student_name: (formData as any).student_name || user?.name || "",
        patient_name: formData.patient_name,
        age: formData.age,
        sex: formData.sex,
        profession: formData.profession,
        mobile_number: formData.mobile_number,
        patient_email: (formData as any).patient_email || "",
        registration_number: formData.registration_number,
        chief_complaint: formData.chief_complaint,
        supervisor_id: formData.supervisor_id,
        supervisor_name: formData.supervisor_name,
        implant_incharge_id: formData.implant_incharge_id,
        implant_incharge_name: formData.implant_incharge_name,
        receipt_number: formData.receipt_number,
        amount_paid: parseFloat(String(formData.amount_paid)) || 0,
        procedure_date: formData.procedure_date,
        procedure_time: formData.procedure_time,
        assistant_id: formData.assistant_id || "",
        assistant_name: formData.assistant_name || "",
        remark: (formData as any).remark || "",
      });
      const newId = res.data?.id;
      notify(
        "Case Created",
        "Pre-Implant Augmentation case created. Fill Step 1 — Pre-procedure Details from the case screen.",
      );
      router.replace(`/procedures/${newId}`);
    } catch (e: any) {
      notify(
        "Error",
        e?.response?.data?.detail || "Failed to create case",
      );
    } finally {
      setSubmittingAug(false);
    }
  };

  const effectiveProcType = isExistingImplantCase
    ? existingOrigProcedure
    : formData.implant_procedure_type;
  const isFullArch = FULL_ARCH_GROUP.has(effectiveProcType);
  const isNonFullArch = NON_FULL_ARCH_TYPES.has(effectiveProcType);
  const isClinicalExamGroup = CLINICAL_EXAM_GROUP.has(effectiveProcType);
  const prostheticOptions = getProstheticOptions(
    formData.implant_procedure_type,
    formData.loading_type,
    formData.num_implants,
  );
  // When a non-full-arch procedure is paired with an Overdenture-with-Attachment
  // prosthetic plan, the case is biomechanically full-arch (the attachment
  // splints the entire arch). We therefore SKIP the FDI missing-teeth chart and
  // render the Clinical Examination as a full-arch layout.
  // iter-232 fix: re-added (the iter-231 refactor accidentally removed this
  // declaration while keeping 4 usages → ReferenceError → blank screen).
  // EXCEPTION: Single/Multiple Conventional Implants still need the FDI chart
  // even with Overdenture — the user must pick the specific tooth/teeth for
  // implant placement. The overdenture sits on those implants, but the FDI
  // positions are still required for implant selection in Step 2.
  const CONVENTIONAL_IMPLANT_TYPES = new Set([
    "Single Conventional Implant",
    "Multiple Implants",
    "Multiple Conventional Implants",
  ]);
  const isConventionalImplant = CONVENTIONAL_IMPLANT_TYPES.has(
    formData.implant_procedure_type,
  );
  const isOverdentureNonFullArch =
    isNonFullArch &&
    !isConventionalImplant &&
    formData.prosthetic_plan === "Overdenture with Attachment";
  // Dec 2026: Clinical Examination — healed-ridge measurements apply only to
  // sites that are not extraction sockets (Immediate / PET in the Site Plan).
  const socketTeethCE = (formData.missing_teeth || []).filter((t) =>
    isExtractionSite(formData.site_plan?.[t]?.site_type),
  );
  const ridgeTeethCE = (formData.missing_teeth || []).filter(
    (t) => !isExtractionSite(formData.site_plan?.[t]?.site_type),
  );

  // iter-231: sync the lifted existing-implant tooth positions into the
  // form's `missing_teeth` so the Clinical Examination's cluster utilities
  // (findMissingRuns, clusterLeader, edentulous_site_measurements) work
  // identically to routine cases. Only runs while we're in Existing Implant
  // mode.
  useEffect(() => {
    if (!isExistingImplantCase) return;
    const fresh = existingImplantTeeth.filter(Boolean).sort();
    setFormData((prev) => {
      const cur = (prev.missing_teeth || []).slice().sort();
      if (cur.length === fresh.length && cur.every((t, i) => t === fresh[i]))
        return prev;
      return { ...prev, missing_teeth: fresh };
    });
  }, [isExistingImplantCase, existingImplantTeeth]);

  // iter-Feb-2026 (v3): Zygoma cases are anatomically maxillary-only. When
  // any of the 4 Zygoma procedure types is selected, auto-force the Arch
  // to "Maxillary" (both on initial selection and if the procedure type is
  // switched from a mandibular All-on-X to a Zygoma type).
  useEffect(() => {
    if (
      isZygomaFullArchProcedure(formData.implant_procedure_type) &&
      formData.arch !== "Maxillary"
    ) {
      setFormData((prev) => ({ ...prev, arch: "Maxillary" }));
    }
  }, [formData.implant_procedure_type]);

  const FORM_STORAGE_KEY = `new_procedure_form_${user?.id || "anon"}`;
  const appState = useRef(AppState.currentState);

  // ── Sanitise a string: trim + strip < > ; " ' ──
  const sanitizeString = (val: string) => val.trim().replace(/[<>"';]/g, "");

  return {
    width, isTablet, user, router, params, step, setStep, reviewPlan, setReviewPlan, loading,
    setLoading, supervisors, setSupervisors, incharges, setIncharges, createdProcedureId,
    setCreatedProcedureId, phase1Diagnosis, setPhase1Diagnosis, phase1Done, setPhase1Done,
    isDraftResume, setIsDraftResume, existingImplantDraft, setExistingImplantDraft,
    existingOrigProcedure, setExistingOrigProcedure, existingImplantTeeth, setExistingImplantTeeth,
    existingSubmitApi, setExistingSubmitApi, EXISTING_STEP_LABELS, existingStepYs,
    currentExistingStep, setCurrentExistingStep, scrollRef, onExistingStepLayout, onScrollExisting,
    jumpToExistingStep, formData, setFormData, checklistItems, setChecklistItems, activeTooltip,
    setActiveTooltip, showSupervisorPicker, setShowSupervisorPicker, showInchargePicker,
    setShowInchargePicker, isPlanComplete, setIsPlanComplete, styles, isExistingImplantCase,
    augmentationRequired, setAugmentationRequired, submittingAug, setSubmittingAug, augResumeId,
    setAugResumeId, isAugCase, patientLookup, setPatientLookup, lookupDismissed, setLookupDismissed,
    lookupAutofilled, setLookupAutofilled, lookupTimer, applyPatientAutofill, nameLookup,
    setNameLookup, nameCancelledFor, setNameCancelledFor, nameTimer, applyNameMatchAutofill,
    cancelNameMatch, submitAugmentationCase, effectiveProcType, isFullArch, isNonFullArch,
    isClinicalExamGroup, prostheticOptions, CONVENTIONAL_IMPLANT_TYPES, isConventionalImplant,
    isOverdentureNonFullArch, socketTeethCE, ridgeTeethCE, FORM_STORAGE_KEY, appState,
    sanitizeString,
  };
}

export type NewCaseSetup = ReturnType<typeof useNewCaseSetup>;
