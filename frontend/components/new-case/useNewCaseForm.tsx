/**
 * New Case, part 2: draft restore and autosave, scheduling, uploads, consent and
 * the haematology fields.
 */
import { THEME } from '@/constants/theme';
import React, { useCallback, useEffect, useState, useRef } from 'react';
import { AppState, Animated, View, Text, TextInput } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from 'expo-router';
import api, { getToken } from '../../utils/api';
import { showUploadPicker } from '../../utils/uploadPicker';
import { LEGACY_GUIDED_SURGERY, normalizeProcedureType, SitePlan, syncSitePlan } from '../../constants/sitePlan';
import { ZygomaPterygoidPhase1Data } from '../ZygomaPterygoidPhase1Form';
import { AdditionalFindings } from '../AdditionalFindingsCard';
import { calculateMedicalRisk } from '../../constants/checklist';
import { notify } from '../../utils/toast';
import type { NewCaseSetup } from './useNewCaseSetup';

export function useNewCaseForm(c: NewCaseSetup) {
  const {
    FORM_STORAGE_KEY, appState, checklistItems, existingImplantDraft, formData, params,
    setAugResumeId, setAugmentationRequired, setChecklistItems, setCreatedProcedureId,
    setExistingImplantDraft, setFormData, setIncharges, setIsDraftResume, setPhase1Diagnosis,
    setStep, setSupervisors, styles, user,
  } = c;

  // ── Reset form when tab gains focus (prevents stale data) ──
  // If draftId param is present, load that draft and jump to Step 2
  useFocusEffect(
    useCallback(() => {
      if (params.draftId) {
        // Resuming a draft — load ALL data and jump to implant selection
        const loadDraft = async () => {
          try {
            const res = await api.get(`/procedures/${params.draftId}`);
            const proc = res.data;
            if (proc.status === "draft") {
              setCreatedProcedureId(params.draftId!);
              setPhase1Diagnosis(proc.phase1_diagnosis?.text ? proc.phase1_diagnosis : null);
              setIsDraftResume(true);
              setFormData((prev) => ({
                ...prev,
                patient_name: proc.patient_name || "",
                age: proc.age || "",
                sex: proc.sex || "",
                profession: proc.profession || "",
                mobile_number: proc.mobile_number || "",
                patient_email: proc.patient_email || "",
                registration_number: proc.registration_number || "",
                chief_complaint: proc.chief_complaint || "",
                student_name: proc.student_name || prev.student_name,
                supervisor_id: proc.supervisor_id || prev.supervisor_id,
                supervisor_name: proc.supervisor_name || prev.supervisor_name,
                implant_incharge_id:
                  proc.implant_incharge_id || prev.implant_incharge_id,
                implant_incharge_name:
                  proc.implant_incharge_name || prev.implant_incharge_name,
                receipt_number: proc.receipt_number || "",
                amount_paid:
                  proc.amount_paid != null ? String(proc.amount_paid) : "",
                procedure_date: proc.procedure_date || "",
                procedure_time: proc.procedure_time || "",
                assistant_id: proc.assistant_id || "",
                assistant_name: proc.assistant_name || "",
                // Dec 2026: legacy "Multiple Conventional Implants" → "Multiple
                // Implants"; the retired "Guided Surgery" type must be re-picked.
                implant_procedure_type:
                  proc.implant_procedure_type === LEGACY_GUIDED_SURGERY
                    ? ""
                    : normalizeProcedureType(proc.implant_procedure_type),
                site_plan:
                  proc.site_plan && typeof proc.site_plan === "object"
                    ? proc.site_plan
                    : {},
                num_implants: proc.num_implants || "",
                sinus_lift_type: proc.sinus_lift_type || "",
                bone_graft_material_details:
                  proc.bone_graft_material_details || "",
                overdenture_type: proc.overdenture_type || "",
                procedure_surgery_type: proc.procedure_surgery_type || "",
                guided_surgery_type: proc.guided_surgery_type || "",
                static_guide_type: proc.static_guide_type || "",
                sleeve_type: proc.sleeve_type || "",
                dynamic_nav_system: proc.dynamic_nav_system || "",
                teeth_present: Array.isArray(proc.teeth_present)
                  ? proc.teeth_present
                  : [],
                missing_teeth: Array.isArray(proc.missing_teeth)
                  ? proc.missing_teeth
                  : [],
                edentulous_site_measurements:
                  proc.edentulous_site_measurements || {},
                socket_types:
                  proc.socket_types && typeof proc.socket_types === "object"
                    ? proc.socket_types
                    : {},
                preop_prescription_required: !!proc.preop_prescription_required,
                preop_prescription: proc.preop_prescription || null,
                arch: proc.arch || "",
                loading_type: Array.isArray(proc.loading_type)
                  ? proc.loading_type
                  : [],
                prosthetic_plan: proc.prosthetic_plan || "",
                prosthetic_plan_other: proc.prosthetic_plan_other || "",
                attachment_type: proc.attachment_type || "",
                attachment_type_other: proc.attachment_type_other || "",
                // iter-Feb-2026: Single-Conventional-Implant workflow fields
                type_of_provisional: proc.type_of_provisional || "",
                type_of_provisional_other: proc.type_of_provisional_other || "",
                sc_abutment_type: proc.sc_abutment_type || "",
                sc_abutment_type_other: proc.sc_abutment_type_other || "",
                sc_retention_type: proc.sc_retention_type || "",
                sc_retention_type_other: proc.sc_retention_type_other || "",
                sc_crown_material: proc.sc_crown_material || "",
                sc_crown_material_other: proc.sc_crown_material_other || "",
                ma_prosthesis_type: proc.ma_prosthesis_type || "",
                ma_prosthesis_type_other: proc.ma_prosthesis_type_other || "",
                ma_abutment_type: proc.ma_abutment_type || "",
                ma_abutment_type_other: proc.ma_abutment_type_other || "",
                ma_retention_type: proc.ma_retention_type || "",
                ma_retention_type_other: proc.ma_retention_type_other || "",
                ma_crown_material: proc.ma_crown_material || "",
                ma_crown_material_other: proc.ma_crown_material_other || "",
                fa_prosthetic_plan: proc.fa_prosthetic_plan || "",
                fa_prosthetic_plan_other: proc.fa_prosthetic_plan_other || "",
                zp_prosthetic_plan: proc.zp_prosthetic_plan || "",
                zp_prosthetic_plan_other: proc.zp_prosthetic_plan_other || "",
                bone_graft_specifications: proc.bone_graft_specifications || "",
                // Clinical Examination
                occlusocervical_height: proc.occlusocervical_height || "",
                mesiodistal_space: proc.mesiodistal_space || "",
                arch_condition: proc.arch_condition || "",
                ridge_contour: proc.ridge_contour || "",
                soft_tissue_thickness: proc.soft_tissue_thickness || "",
                keratinized_mucosa: proc.keratinized_mucosa || "",
                clinical_exam_per_site:
                  proc.clinical_exam_per_site &&
                  typeof proc.clinical_exam_per_site === "object"
                    ? proc.clinical_exam_per_site
                    : {},
                periodontal_status: proc.periodontal_status || "",
                additional_findings: (proc.additional_findings && typeof proc.additional_findings === "object") ? proc.additional_findings : {},
                // Occlusal Analysis (non-full-arch)
                occlusal_scheme: proc.occlusal_scheme || "",
                parafunction_habit: proc.parafunction_habit || "",
                vertical_dimension: proc.vertical_dimension || "",
                opposing_dentition: proc.opposing_dentition || "",
                // Occlusal Analysis (full-arch)
                vertical_dimension_mm: proc.vertical_dimension_mm || "",
                available_interarch_space: proc.available_interarch_space || "",
                opposing_arch: proc.opposing_arch || "",
                tmj: proc.tmj || "",
                // Aesthetic Risk Assessment
                smile_line: proc.smile_line || "",
                gingival_biotype: proc.gingival_biotype || "",
                aesthetic_risk:
                  proc.aesthetic_risk && typeof proc.aesthetic_risk === "object"
                    ? proc.aesthetic_risk
                    : {},
                // Medical Assessment
                medical_assessment:
                  proc.medical_assessment || prev.medical_assessment,
                medical_risk_level: proc.medical_risk_level || "",
                // iter-Feb-2026: Zygoma & Pterygoid workflow data
                zygoma_pterygoid_data: (proc.zygoma_pterygoid_data?.phase1 ||
                  proc.zygoma_pterygoid_data ||
                  {}) as ZygomaPterygoidPhase1Data,
                zygoma_pterygoid_configuration:
                  proc.zygoma_pterygoid_configuration || "",
                conventional_implant_locations: Array.isArray(
                  proc.conventional_implant_locations,
                )
                  ? proc.conventional_implant_locations
                  : [],
              }));
              // Restore checklist items if saved
              // iter-296b: restore items with EITHER true OR false values. The
              // previous logic (`if (item.id && item.value)`) silently dropped
              // every "No" answer, leaving its `checklistItems[id]` undefined.
              // That made the iter-296 strict validation reject draft resumes
              // and locked the Continue button even though Phase 1 was complete.
              if (proc.checklist?.pre_surgical?.items) {
                const restored: Record<string, boolean> = {};
                proc.checklist.pre_surgical.items.forEach((item: any) => {
                  if (item.id && typeof item.value === "boolean")
                    restored[item.id] = item.value;
                });
                setChecklistItems(restored);
              }
              // iter-296b: restore CBCT file slots from the backend so the
              // validation in `missMedicalOrChecklist` recognises the saved
              // uploads (otherwise `cbctFiles` was perpetually `[null, null]`
              // on draft resume and the "Both CBCT Reports" guard would
              // wrongly block the user when navigating Step 2 → Step 1).
              if (
                Array.isArray(proc.cbct_files) &&
                proc.cbct_files.length > 0
              ) {
                const restoredCbct: (null | {
                  filename: string;
                  original_name: string;
                  content_type: string;
                })[] = [null, null];
                // All of them: saving the draft again writes this list back.
                proc.cbct_files.forEach((f: any, i: number) => {
                  if (f?.filename)
                    restoredCbct[i] = {
                      filename: f.filename,
                      original_name: f.original_name || f.filename,
                      content_type: f.content_type || "",
                    };
                });
                // If only `cbct_file` (legacy single-file) was stored, lift
                // it into slot 0 so at least one slot is populated.
                if (!restoredCbct[0] && proc.cbct_file) {
                  restoredCbct[0] = {
                    filename: proc.cbct_file,
                    original_name: proc.cbct_original_name || proc.cbct_file,
                    content_type: proc.cbct_content_type || "",
                  };
                }
                setCbctFiles(restoredCbct);
                if (proc.cbct_files.length > 2)
                  setExtraCbctCount(proc.cbct_files.length - 2);
              } else if (proc.cbct_file) {
                // Legacy drafts only stored `cbct_file` (singular) — hydrate slot 0.
                setCbctFiles([
                  {
                    filename: proc.cbct_file,
                    original_name: proc.cbct_original_name || proc.cbct_file,
                    content_type: proc.cbct_content_type || "",
                  },
                  null,
                ]);
              }
              // Hydrate intra-oral photographs on draft resume.
              if (
                Array.isArray(proc.intraoral_photos) &&
                proc.intraoral_photos.length > 0
              ) {
                const restored: (null | {
                  filename: string;
                  original_name: string;
                  content_type: string;
                  label: string;
                })[] = [null, null];
                proc.intraoral_photos.forEach((f: any, i: number) => {
                  const rec = {
                    filename: f.filename,
                    original_name: f.original_name || f.filename,
                    content_type: f.content_type || "",
                    label:
                      f.label ||
                      (i < INTRAORAL_LABELS.length
                        ? INTRAORAL_LABELS[i]
                        : `Photo ${i + 1}`),
                  };
                  if (i < 2) restored[i] = rec;
                  else restored.push(rec);
                });
                setIntraoralPhotos(restored);
                if (proc.intraoral_photos.length > 2)
                  setExtraIntraoralCount(proc.intraoral_photos.length - 2);
              }
              // iter-222/224: For existing-implant drafts, the backend stored
              // `implant_procedure_type` as the underlying procedure label
              // ("Single Conventional Implant" etc.) so legacy widgets keep
              // working. On resume we need the ExistingImplant branch to
              // render, so override the type back to 'Existing Implant' and
              // stash the full proc object as the hydration source.
              //
              // iter-224: detect via three signals so legacy drafts (created
              // before `case_origin` was added) also resume correctly:
              //   1. proc.case_origin === 'existing_implants' (canonical)
              //   2. proc.existing_implants is a non-empty array
              //   3. proc.original_procedure_type is set (only this endpoint sets it)
              const isExistingImplantDraft =
                proc.case_origin === "existing_implants" ||
                (Array.isArray(proc.existing_implants) &&
                  proc.existing_implants.length > 0) ||
                !!proc.original_procedure_type;
              if (isExistingImplantDraft) {
                setExistingImplantDraft(proc);
                setFormData((prev) => ({
                  ...prev,
                  implant_procedure_type: "Existing Implant",
                }));
                setStep("details");
              } else {
                setStep("implants");
              }
            }
          } catch {
            /* ignore — draft may have been deleted */
          }
        };
        loadDraft();
      } else if (params.augResumeId) {
        // iter-393: resume Phase 1 after approved augmentation Step 3 Review.
        const loadAugResume = async () => {
          try {
            const res = await api.get(`/procedures/${params.augResumeId}`);
            const proc = res.data;
            if (proc.augmentation_outcome !== "proceed_phase2") return;
            setAugResumeId(params.augResumeId!);
            setAugmentationRequired("No");
            setCreatedProcedureId(null);
            setFormData((prev) => ({
              ...prev,
              patient_name: proc.patient_name || "",
              age: proc.age || "",
              sex: proc.sex || "",
              profession: proc.profession || "",
              mobile_number: proc.mobile_number || "",
              patient_email: proc.patient_email || "",
              registration_number: proc.registration_number || "",
              chief_complaint: proc.chief_complaint || "",
              student_name: proc.student_name || prev.student_name || "",
              supervisor_id: proc.supervisor_id || "",
              supervisor_name: proc.supervisor_name || "",
              implant_incharge_id: proc.implant_incharge_id || "",
              implant_incharge_name: proc.implant_incharge_name || "",
              receipt_number: "",
              amount_paid: "",
              procedure_date: "",
              procedure_time: "",
              assistant_id: "",
              assistant_name: "",
            }));
            setStep("details");
          } catch {
            /* ignore */
          }
        };
        loadAugResume();
      } else {
        // iter-229: No draftId in route → start a fresh case. (Previously this
        // branch was gated on `!createdProcedureId` and `createdProcedureId`
        // sat in the dep array which caused useFocusEffect to re-fire the
        // moment loadDraft set the id — racing against `setExistingImplantDraft`
        // and clearing it before ExistingImplantSection saw the data.)
        setExistingImplantDraft(null);
        setFormData({
          patient_name: "",
          age: "",
          sex: "",
          profession: "",
          mobile_number: "",
          patient_email: "",
          registration_number: "",
          linked_parent_case_id: "",
          chief_complaint: "",
          student_name: user?.name || "",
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
          assistant_id: "",
          assistant_name: "",
          implant_procedure_type: "",
          overdenture_type: "",
          num_implants: "",
          sinus_lift_type: "",
          bone_graft_material_details: "",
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
          site_plan: {} as SitePlan,
          preop_prescription_required: false,
          preop_prescription: null as any,
          arch: "",
          loading_type: [] as string[],
          type_of_provisional: "",
          type_of_provisional_other: "",
          prosthetic_plan: "",
          prosthetic_plan_other: "",
          attachment_type: "",
          attachment_type_other: "",
          bone_graft_specifications: "",
          sc_abutment_type: "",
          sc_abutment_type_other: "",
          sc_retention_type: "",
          sc_retention_type_other: "",
          sc_crown_material: "",
          sc_crown_material_other: "",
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
          zygoma_pterygoid_data: null,
          zygoma_pterygoid_configuration: undefined,
          conventional_implant_locations: [] as string[],
          edentulous_sites: [] as string[],
          occlusocervical_height: "",
          mesiodistal_space: "",
          arch_condition: "",
          ridge_contour: "",
          soft_tissue_thickness: "",
          keratinized_mucosa: "",
          periodontal_status: "",
          additional_findings: {} as AdditionalFindings,
          occlusal_scheme: "",
          parafunction_habit: "",
          vertical_dimension: "",
          opposing_dentition: "",
          vertical_dimension_mm: "",
          available_interarch_space: "",
          opposing_arch: "",
          tmj: "",
          smile_line: "",
          gingival_biotype: "",
          aesthetic_risk: {} as Record<string, string>,
          clinical_exam_per_site: {} as Record<
            string,
            {
              ridge_contour?: string;
              soft_tissue_thickness?: string;
              keratinized_mucosa?: string;
            }
          >,
          atrophy_max_ant_h: "",
          atrophy_max_post_h: "",
          atrophy_max_ant_w: "",
          atrophy_max_post_w: "",
          atrophy_man_ant_h: "",
          atrophy_man_post_h: "",
          atrophy_man_ant_w: "",
          atrophy_man_post_w: "",
          medical_assessment: {} as Record<string, string>,
          medical_risk_level: "",
        });
        setChecklistItems({});
        setCbctFiles([null, null]);
        setExtraCbctCount(0);
        setIntraoralPhotos([null, null]);
        setExtraIntraoralCount(0);
        setCreatedProcedureId(null);
        setIsDraftResume(false);
        setAugResumeId(null);
        setAugmentationRequired("");
        setStep("details");
        AsyncStorage.removeItem(FORM_STORAGE_KEY).catch(() => {});
      }
    }, [params.draftId, params.augResumeId, user?.name]),
  );

  // iter-223: defensive — whenever an existing-implant draft is hydrated,
  // ensure we never accidentally render the Step 2 (implant selection) UI.
  // Belt-and-suspenders for issue (a) where users reported the draft resume
  // still routing to routine Phase 1 Step 2 / risk assessment.
  useEffect(() => {
    if (existingImplantDraft) {
      setStep("details");
      setFormData((prev) =>
        prev.implant_procedure_type === "Existing Implant"
          ? prev
          : { ...prev, implant_procedure_type: "Existing Implant" },
      );
    }
  }, [existingImplantDraft]);

  // ── Restore form ONLY when app returns from background, NOT on mount/focus ──
  useEffect(() => {
    const sub = AppState.addEventListener("change", async (nextState) => {
      if (
        appState.current.match(/inactive|background/) &&
        nextState === "active"
      ) {
        // App came back from background — restore saved form data
        try {
          const saved = await AsyncStorage.getItem(FORM_STORAGE_KEY);
          if (saved) {
            const parsed = JSON.parse(saved);
            if (parsed.formData) setFormData(parsed.formData);
            if (parsed.checklistItems) setChecklistItems(parsed.checklistItems);
          }
        } catch {
          /* ignore */
        }
      }
      appState.current = nextState;
    });
    return () => sub.remove();
  }, []);

  // ── Save form to AsyncStorage when app goes to background ──
  useEffect(() => {
    const sub = AppState.addEventListener("change", async (nextState) => {
      if (
        appState.current === "active" &&
        nextState.match(/inactive|background/)
      ) {
        try {
          await AsyncStorage.setItem(
            FORM_STORAGE_KEY,
            JSON.stringify({ formData, checklistItems }),
          );
        } catch {
          /* ignore */
        }
      }
      appState.current = nextState;
    });
    return () => sub.remove();
  }, [formData, checklistItems]);
  // ── Clear persisted form after successful submission ──
  const clearPersistedForm = async () => {
    try {
      await AsyncStorage.removeItem(FORM_STORAGE_KEY);
    } catch {
      /* ignore */
    }
  };

  // ── Load faculty data ──
  const [bookedSlots, setBookedSlots] = useState<
    Record<string, { patient_name: string; scheduled_by: string }>
  >({});
  // Org scheduling mode (default/custom/open) + mode-specific config, both
  // returned alongside booked_slots by GET /procedures/slots/{date} — see
  // the fetch effect below. "default" reproduces the original fixed-slot
  // behaviour exactly, so orgs that never touch Scheduling Settings see zero
  // change.
  const [schedMode, setSchedMode] = useState<"default" | "custom" | "open">(
    "default",
  );
  const [daySlots, setDaySlots] = useState<
    { time: string; label: string; days: string[] }[]
  >([]);
  const [openWindowHours, setOpenWindowHours] = useState<number>(2);
  // Department chairs: a slot is locked only when all its seats are booked.
  const [seatsPerSlot, setSeatsPerSlot] = useState<number>(1);
  const [slotCounts, setSlotCounts] = useState<Record<string, number>>({});
  // Open-mode manual time entry (hour 1-12 + minute + AM/PM), composed into
  // formData.procedure_time as 24h "HH:MM" on change.
  const [openHour, setOpenHour] = useState<number | null>(null);
  const [openMinute, setOpenMinute] = useState<number>(0);
  const [openMeridiem, setOpenMeridiem] = useState<"AM" | "PM">("AM");
  const [showOpenTimePicker, setShowOpenTimePicker] = useState(false);
  const [tempHour, setTempHour] = useState("07");
  const [tempMinute, setTempMinute] = useState("00");
  const [tempMeridiem, setTempMeridiem] = useState<"AM" | "PM">("AM");
  const [activeInput, setActiveInput] = useState<"hour" | "minute">("hour");
  const [showDialMode, setShowDialMode] = useState(true);
  const [cbctFiles, setCbctFiles] = useState<
    (null | { filename: string; original_name: string; content_type: string })[]
  >([null, null]);
  const [cbctUploadingIdx, setCbctUploadingIdx] = useState<number | null>(null);
  const [extraCbctCount, setExtraCbctCount] = useState(0);
  // Patient Intra-oral Photograph section — same UI/interaction as CBCT,
  // but 2 fixed labelled slots ("Occlusal View", "Lateral view/Frontal
  // view") and extras get a free-text label input. Skipped for Existing
  // Implant cases (consistent with CBCT).
  const INTRAORAL_LABELS = ["Occlusal View Photo", "Lateral/Frontal View"];
  const [intraoralPhotos, setIntraoralPhotos] = useState<
    (null | {
      filename: string;
      original_name: string;
      content_type: string;
      label: string;
    })[]
  >([null, null]);
  const [intraoralUploadingIdx, setIntraoralUploadingIdx] = useState<
    number | null
  >(null);
  const [extraIntraoralCount, setExtraIntraoralCount] = useState(0);
  const [authToken, setAuthToken] = useState("");
  const [consentFile, setConsentFile] = useState<null | {
    filename: string;
    original_name: string;
    content_type: string;
  }>(null);
  const [consentUploading, setConsentUploading] = useState(false);

  const pickConsentForm = async () => {
    try {
      const picked = await showUploadPicker([
        "application/pdf",
        "image/png",
        "image/jpeg",
        "image/heic",
        "image/heif",
      ]);
      if (!picked) return;
      setConsentUploading(true);
      const payload = new FormData();
      payload.append("file", {
        uri: picked.uri,
        name: picked.name || "consent_form.pdf",
        type: picked.type || "application/pdf",
      } as any);
      const res = await api.post("/uploads/consent-temp", payload, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      setConsentFile({
        filename: res.data.filename,
        original_name: res.data.original_name,
        content_type: res.data.content_type,
      });
    } catch (err: any) {
      notify(
        "Upload Failed",
        err.response?.data?.detail || "Could not upload consent form",
      );
    } finally {
      setConsentUploading(false);
    }
  };

  useEffect(() => {
    getToken("access_token").then((t) => setAuthToken(t || ""));
  }, []);

  useEffect(() => {
    const loadFaculty = async () => {
      try {
        const res = await api.get("/users");
        const users = res.data || [];
        // Clinic orgs store their own role names (dentist / chief_dentist).
        const roleOf = (u: any) =>
          ({ chief_dentist: "implant_incharge", dentist: "supervisor" } as Record<string, string>)[u.role] || u.role;
        const active = users.filter((u: any) => !u.disabled);
        setSupervisors(
          active.filter((u: any) =>
            ["supervisor", "implant_incharge"].includes(roleOf(u)),
          ),
        );
        setIncharges(active.filter((u: any) => roleOf(u) === "implant_incharge"));
      } catch (e) {
        /* ignore */
      }
    };
    loadFaculty();
  }, []);

  // Fetch booked slots when procedure_date changes
  useEffect(() => {
    if (!formData.procedure_date) {
      setBookedSlots({});
      return;
    }
    setOpenHour(null);
    setOpenMinute(0);
    setOpenMeridiem("AM"); // reset open-mode picker on date change
    const fetchSlots = async () => {
      try {
        const res = await api.get(
          `/procedures/slots/${formData.procedure_date}`,
        );
        setBookedSlots(res.data?.booked_slots || {});
        setSchedMode(res.data?.mode || "default");
        setDaySlots(res.data?.day_slots || []);
        setSeatsPerSlot(res.data?.seats_per_slot || 1);
        setSlotCounts(res.data?.slot_counts || {});
        if (res.data?.open_window_hours)
          setOpenWindowHours(res.data.open_window_hours);
      } catch {
        setBookedSlots({});
      }
    };
    fetchSlots();
  }, [formData.procedure_date]);

  // Re-fetch booked slots on screen focus too — not just when the date
  // changes — so a slot freed elsewhere (cancellation/deletion by another
  // user) shows up without needing to restart the app.
  useFocusEffect(
    useCallback(() => {
      if (!formData.procedure_date) return;
      api
        .get(`/procedures/slots/${formData.procedure_date}`)
        .then((res) => {
          setBookedSlots(res.data?.booked_slots || {});
          setSchedMode(res.data?.mode || "default");
          setDaySlots(res.data?.day_slots || []);
          setSeatsPerSlot(res.data?.seats_per_slot || 1);
          setSlotCounts(res.data?.slot_counts || {});
          if (res.data?.open_window_hours)
            setOpenWindowHours(res.data.open_window_hours);
        })
        .catch(() => {});
    }, [formData.procedure_date]),
  );

  // Update medical risk and auto-mark checklist when factors change
  useEffect(() => {
    if (Object.keys(formData.medical_assessment).length > 0) {
      const risk = calculateMedicalRisk(formData.medical_assessment);
      setFormData((prev) => ({ ...prev, medical_risk_level: risk.level }));
      setChecklistItems((prev) => ({ ...prev, medical_assessment: true }));
    }
  }, [formData.medical_assessment]);

  const updateForm = useCallback((field: string, value: any) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  }, []);

  // Dec 2026: keep the per-site plan in step with the FDI chart and the
  // procedure type (adds newly marked teeth, drops unmarked ones, clears
  // options the type no longer allows).
  useEffect(() => {
    setFormData((prev) => {
      const next = syncSitePlan(
        prev.site_plan,
        prev.implant_procedure_type,
        prev.missing_teeth || [],
      );
      if (JSON.stringify(next) === JSON.stringify(prev.site_plan || {}))
        return prev;
      return { ...prev, site_plan: next };
    });
  }, [formData.implant_procedure_type, formData.missing_teeth]);

  // iter-242 / iter-296-fix: gentle auto-pulse on the "Case Details" pill
  // until the user types the very first field. MOVED here from below the
  // step-2 early return — the previous position caused a "Rendered fewer
  // hooks than expected" crash whenever the user advanced to step==='implants'
  // (the early return at line ~963 skipped these hooks, so the next render
  // ran fewer hooks and React aborted with a white screen).
  const isCompletelyBlank =
    !formData.patient_name &&
    !formData.registration_number &&
    !formData.chief_complaint;
  const pillPulse = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!isCompletelyBlank) {
      pillPulse.setValue(1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pillPulse, {
          toValue: 1.08,
          duration: 700,
          useNativeDriver: true,
        }),
        Animated.timing(pillPulse, {
          toValue: 1,
          duration: 700,
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [isCompletelyBlank, pillPulse]);

  const toggleLoading = (val: string) => {
    setFormData((prev) => {
      const types = prev.loading_type.includes(val)
        ? prev.loading_type.filter((t) => t !== val)
        : [...prev.loading_type, val];
      return { ...prev, loading_type: types };
    });
  };

  const updateMedical = (key: string, val: string) => {
    setFormData((prev) => ({
      ...prev,
      medical_assessment: { ...prev.medical_assessment, [key]: val },
    }));
  };

  // ── Haematology Examination fields ─────────────────────────────────
  // Optional pre-surgical lab values captured in Phase 1. Stored flat
  // under `medical_assessment.{hb,tlc,bleeding_time,clotting_time,
  // prothrombin_time,inr}` so they live alongside other Medical
  // Assessment keys and don't disturb `calculateMedicalRisk`.
  const HAEMATOLOGY_FIELDS: {
    id: string;
    label: string;
    placeholder: string;
    hint?: string;
  }[] = [
    {
      id: "hb",
      label: "Haemoglobin (Hb)",
      placeholder: "e.g. 13.5",
      hint: "g/dL",
    },
    {
      id: "tlc",
      label: "Total Leucocyte Count",
      placeholder: "e.g. 7500",
      hint: "Normal 4,000 – 10,000 /cumm",
    },
    {
      id: "bleeding_time",
      label: "Bleeding Time",
      placeholder: "e.g. 2.5",
      hint: "minutes",
    },
    {
      id: "clotting_time",
      label: "Clotting Time",
      placeholder: "e.g. 5.0",
      hint: "minutes",
    },
    {
      id: "prothrombin_time",
      label: "Prothrombin Time",
      placeholder: "e.g. 13",
      hint: "Normal 11 – 16 seconds",
    },
    {
      id: "inr",
      label: "International Normalised Ratio (INR)",
      placeholder: "e.g. 1.1",
      hint: "ratio",
    },
  ];

  const renderHaematologySection = (testidSuffix: string) => (
    <View
      style={styles.haematologyWrap}
      testID={`haematology-${testidSuffix}`}
      data-testid={`haematology-${testidSuffix}`}
    >
      <Text style={styles.haematologyHeading}>
        Haematology Examination{" "}
        <Text style={styles.haematologyOptional}>(all optional)</Text>
      </Text>
      {HAEMATOLOGY_FIELDS.map((f) => (
        <View key={f.id} style={styles.haematologyRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.haematologyLabel}>{f.label}</Text>
            {f.hint ? (
              <Text style={styles.haematologyHint}>{f.hint}</Text>
            ) : null}
          </View>
          <TextInput accessibilityLabel={String(f.placeholder ?? "")}
            style={styles.haematologyInput}
            value={formData.medical_assessment[f.id] || ""}
            onChangeText={(t) => updateMedical(f.id, t)}
            placeholder={f.placeholder}
            placeholderTextColor={THEME.colors.placeholder}
            keyboardType="decimal-pad"
            inputMode="decimal"
            testID={`haematology-input-${f.id}-${testidSuffix}`}
            data-testid={`haematology-input-${f.id}-${testidSuffix}`}
          />
        </View>
      ))}
    </View>
  );

  // ── CBCT File Picker & Upload (Multiple) ──
  const totalCbctSlots = 2 + extraCbctCount;

  const pickCbctFileAtIndex = async (idx: number) => {
    try {
      const picked = await showUploadPicker([
        "application/pdf",
        "image/png",
        "image/jpeg",
        "image/heic",
        "image/heif",
      ]);
      if (!picked) return;
      setCbctUploadingIdx(idx);
      const formPayload = new FormData();
      formPayload.append("file", {
        uri: picked.uri,
        name: picked.name || "cbct_report.pdf",
        type: picked.type || "application/pdf",
      } as any);
      const res = await api.post("/uploads/cbct-temp", formPayload, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      // Functional update — a concurrent upload for another slot (started
      // while this one was still in flight) may have set newer state in the
      // meantime; reading off `prev` instead of the stale `cbctFiles` closure
      // avoids clobbering it.
      setCbctFiles((prev) => {
        const updated = [...prev];
        while (updated.length <= idx) updated.push(null);
        updated[idx] = {
          filename: res.data.cbct_file,
          original_name: res.data.cbct_original_name,
          content_type: res.data.cbct_content_type,
        };
        return updated;
      });
    } catch (err: any) {
      notify(
        "Upload Failed",
        err.response?.data?.detail || "Could not upload CBCT file",
      );
    } finally {
      setCbctUploadingIdx(null);
    }
  };

  const addExtraCbct = () => {
    setExtraCbctCount((prev) => prev + 1);
    setCbctFiles((prev) => [...prev, null]);
  };
  const removeExtraCbct = (idx: number) => {
    const updated = [...cbctFiles];
    updated.splice(idx, 1);
    setCbctFiles(updated);
    setExtraCbctCount((prev) => Math.max(0, prev - 1));
  };

  // ── Patient Intra-oral Photograph helpers ──
  // Slots 0 + 1 use the fixed labels above (mandatory). Extras (idx >= 2)
  // start with an empty custom label input.
  const pickIntraoralAtIndex = async (idx: number) => {
    try {
      const picked = await showUploadPicker([
        "image/png",
        "image/jpeg",
        "image/heic",
        "image/heif",
      ]);
      if (!picked) return;
      setIntraoralUploadingIdx(idx);
      const formPayload = new FormData();
      formPayload.append("file", {
        uri: picked.uri,
        name: picked.name || "intraoral.jpg",
        type: picked.type || "image/jpeg",
      } as any);
      const res = await api.post("/uploads/cbct-temp", formPayload, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      // Functional update — see pickCbctFileAtIndex for why.
      setIntraoralPhotos((prev) => {
        const updated = [...prev];
        while (updated.length <= idx) updated.push(null);
        const priorLabel =
          updated[idx]?.label ||
          (idx < INTRAORAL_LABELS.length ? INTRAORAL_LABELS[idx] : "");
        updated[idx] = {
          filename: res.data.cbct_file,
          original_name: res.data.cbct_original_name,
          content_type: res.data.cbct_content_type,
          label: priorLabel,
        };
        return updated;
      });
    } catch (err: any) {
      notify(
        "Upload Failed",
        err.response?.data?.detail || "Could not upload intra-oral photograph",
      );
    } finally {
      setIntraoralUploadingIdx(null);
    }
  };

  const addExtraIntraoral = () => {
    setExtraIntraoralCount((prev) => prev + 1);
    setIntraoralPhotos((prev) => [...prev, null]);
  };
  const removeExtraIntraoral = (idx: number) => {
    const updated = [...intraoralPhotos];
    updated.splice(idx, 1);
    setIntraoralPhotos(updated);
    setExtraIntraoralCount((prev) => Math.max(0, prev - 1));
  };
  const updateIntraoralLabel = (idx: number, next: string) => {
    setIntraoralPhotos((prev) => {
      const u = [...prev];
      if (u[idx]) u[idx] = { ...u[idx]!, label: next };
      return u;
    });
  };

  return {
    clearPersistedForm, bookedSlots, setBookedSlots, schedMode, setSchedMode, daySlots, setDaySlots,
    openWindowHours, setOpenWindowHours, seatsPerSlot, setSeatsPerSlot, slotCounts, setSlotCounts,
    openHour, setOpenHour, openMinute, setOpenMinute, openMeridiem, setOpenMeridiem,
    showOpenTimePicker, setShowOpenTimePicker, tempHour, setTempHour, tempMinute, setTempMinute,
    tempMeridiem, setTempMeridiem, activeInput, setActiveInput, showDialMode, setShowDialMode,
    cbctFiles, setCbctFiles, cbctUploadingIdx, setCbctUploadingIdx, extraCbctCount,
    setExtraCbctCount, INTRAORAL_LABELS, intraoralPhotos, setIntraoralPhotos, intraoralUploadingIdx,
    setIntraoralUploadingIdx, extraIntraoralCount, setExtraIntraoralCount, authToken, setAuthToken,
    consentFile, setConsentFile, consentUploading, setConsentUploading, pickConsentForm, updateForm,
    isCompletelyBlank, pillPulse, toggleLoading, updateMedical, HAEMATOLOGY_FIELDS,
    renderHaematologySection, totalCbctSlots, pickCbctFileAtIndex, addExtraCbct, removeExtraCbct,
    pickIntraoralAtIndex, addExtraIntraoral, removeExtraIntraoral, updateIntraoralLabel,
  };
}

export type NewCaseForm = ReturnType<typeof useNewCaseForm>;
