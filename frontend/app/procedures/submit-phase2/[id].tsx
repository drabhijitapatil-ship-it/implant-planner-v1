import { term } from '@/utils/clinic';
import { THEME } from '@/constants/theme';
import React, { useState, useEffect, useRef, useMemo } from 'react';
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
  Image,
  Linking,
  Animated,
  Modal,
} from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import ScrollView from '@/components/KeyboardAwareScrollView';
import { IntraoralPhotoSlots, emptyIntraoralSlots, slotsFromSaved, photosPayload } from '@/components/IntraoralPhotosSection';
import PatientPhotographSection from '@/components/photos/PatientPhotographSection';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import api, { getAuthFileUrl, getToken } from '../../../utils/api';
import { goBackOrHome } from '../../../utils/safeNav';
import { showUploadPicker } from '../../../utils/uploadPicker';
import { useAuth } from '../../../contexts/AuthContext';
import BackToDashboard from '../../../components/BackToDashboard';
import ImplantScanSheet, { type ImplantTraceability } from '../../../components/ImplantScanSheet';
import { PhaseHeader } from '../../../components/PhaseHeader';
import SaveDraftButton from '../../../components/SaveDraftButton';
import { draftStorageKey, loadDraft, clearDraft, useDraftAutosave, useUnsavedChangesGuard } from '../../../utils/draftAutosave';
import { isOnlineNow, isNetworkError, OFFLINE_SUBMIT_TITLE, OFFLINE_SUBMIT_MESSAGE } from '../../../utils/connectivity';

import DoneDatePicker, { todayIso } from '../../../components/DoneDatePicker';
import { Ionicons } from '@expo/vector-icons';
import {
  CHECKLIST_DATA,
  FLAP_DESIGN_OPTIONS,
  DRILLING_TYPE_OPTIONS,
  PROSTHETIC_COMPONENT_OPTIONS,
  GUIDED_SURGERY_TYPES, STATIC_GUIDE_TYPES, SLEEVE_TYPES, DYNAMIC_NAV_SYSTEMS,
  normalizeSurgeryApproach, isGuidedApproach,
  getProstheticOptions, PROCEDURES_WITH_NUM_IMPLANTS_QUESTION,
} from '../../../constants/checklist';
import { getCuffHeightsFor } from '../../../constants/attachmentCuffCatalogue';
import AugStep2Form, { emptyAugStep2 } from '../../../components/AugStep2Form';
import { ImplantSiteOutcomes, GraftSitesPicker, buildSiteOutcomesPayload, isFdi } from '../../../components/Phase2SiteSections';
import { SitePlan, SiteOutcomes, siteOutcomesMissing, usesSitePlan } from '../../../constants/sitePlan';
import PhaseStep2TabbedView from '@/components/PhaseStep2TabbedView';
import PrescriptionEditor from '@/components/PrescriptionEditor';
import GroupedDescDropdown from '../../../components/GroupedDescDropdown';
import TorqueSection, { type TorqueHandle } from '../../../components/torque/TorqueSection';
import { PROVISIONAL_GROUPED_OPTIONS } from '../../../constants/singleConventional';
import { composePhase1Plan } from '../../../utils/prostheticPlan';
import {
  GROUP_A_PROVISIONAL_OPTIONS,
  GROUP_B_PROVISIONAL_OPTIONS,
  GROUP_C_PROVISIONAL_OPTIONS,
  getEffectiveWorkflow,
} from '../../../constants/prosthesisWorkflows';
import { notify } from '../../../utils/toast';
import ToastHost from '../../../components/ToastHost';
import MissingItemsPanel from '../../../components/MissingItemsPanel';

export default function Phase2SubmissionScreen() {
  const { id } = useLocalSearchParams();
  const router = useRouter();
  const { user } = useAuth();
  const isFaculty = user?.role === 'supervisor' || user?.role === 'implant_incharge';
  const notesLabel = isFaculty ? "Operator's Notes" : term("Student Notes");
  const [loading, setLoading] = useState(false);
  // iter-332: actual surgery date (may differ from planned procedure_date)
  const [phase2ActualDoneDate, setPhase2ActualDoneDate] = useState<string>(todayIso());

  // Pre-Surgery Checklist
  const [preSurgeryChecklist, setPreSurgeryChecklist] = useState<Record<string, boolean>>({});
  // iter-189: Pre-Op completion stamp (from server). When set, the surgical
  // block is unlocked and the checklist collapses into a green attestation.
  const [preopCompletedAt, setPreopCompletedAt] = useState<string | null>(null);
  const [preopCompletedByName, setPreopCompletedByName] = useState<string>('');
  const [preopSaving, setPreopSaving] = useState(false);
  const [preopExpanded, setPreopExpanded] = useState(true);
  const [preopNotes, setPreopNotes] = useState('');

  // Surgical Procedure
  const [anesthesiaAdequate, setAnesthesiaAdequate] = useState('Yes');
  const [anesthesiaDetails, setAnesthesiaDetails] = useState('');
  const [flapDesign, setFlapDesign] = useState('');
  const [flapOpen, setFlapOpen] = useState(false);
  const [drillingType, setDrillingType] = useState('');
  const [drillingOpen, setDrillingOpen] = useState(false);
  // iter-391: Drilling Type cascade (mirrors Phase 1 Procedure Type cascade)
  const [guidedSurgeryType, setGuidedSurgeryType] = useState('');
  const [guidedOpen, setGuidedOpen] = useState(false);
  const [staticGuideType, setStaticGuideType] = useState('');
  const [staticOpen, setStaticOpen] = useState(false);
  const [sleeveType, setSleeveType] = useState('');
  const [sleeveOpen, setSleeveOpen] = useState(false);
  const [dynamicNavSystem, setDynamicNavSystem] = useState('');
  const [navOpen, setNavOpen] = useState(false);
  // Phase 1 plan snapshot for the plan-vs-actual comparison banner.
  const [drillingPlan, setDrillingPlan] = useState<{ approach: string; guided: string; static_guide: string; sleeve: string; nav: string }>({ approach: '', guided: '', static_guide: '', sleeve: '', nav: '' });
  const [implantSeated, setImplantSeated] = useState(true);
  const [implantSeatedComment, setImplantSeatedComment] = useState('');
  const [torqueValues, setTorqueValues] = useState<string[]>([]);
  const [implantPositions, setImplantPositions] = useState<string[]>([]);
  const [boneGraftUsed, setBoneGraftUsed] = useState(false);
  const [boneGraftDetails, setBoneGraftDetails] = useState('');
  const [augData, setAugData] = useState<any>(emptyAugStep2());
  // Dec 2026: per-site Phase 2 — Phase 1 site plan, per-implant "done as
  // planned" + extraction details, and grafting recorded per site.
  const [sitePlan, setSitePlan] = useState<SitePlan>({});
  const [siteOutcomes, setSiteOutcomes] = useState<SiteOutcomes>({});
  const [augBySite, setAugBySite] = useState<Record<string, any>>({});
  const [implantOtherNotes, setImplantOtherNotes] = useState('');
  const [prostheticComponent, setProstheticComponent] = useState('');
  const [prostheticOpen, setProstheticOpen] = useState(false);
  // iter-356: Per-implant Prosthetic Component (multi-implant, non-full-arch,
  // non-single cases). Length is kept in sync with implantPositions.length in
  // loadImplantPlan().
  const [prostheticComponents, setProstheticComponents] = useState<string[]>([]);
  const [perImplantProstheticOpen, setPerImplantProstheticOpen] = useState<number | null>(null);
  // Immediate Loading prosthesis type (visible only when Prosthetic Component === 'Immediate Loading Done').
  // Option set depends on Phase 1 procedure_type + teeth count per user spec.
  const [prosthesisType, setProsthesisType] = useState('');
  const [prosthesisTypeOpen, setProsthesisTypeOpen] = useState(false);
  const [prosthesisTypeOther, setProsthesisTypeOther] = useState('');
  const [teethCount, setTeethCount] = useState(0);
  const [healingAbutmentCuffHeight, setHealingAbutmentCuffHeight] = useState<string[]>(['']);
  const [accessChannelOpenings, setAccessChannelOpenings] = useState<string[]>([]);
  const [suturesPlaced, setSuturesPlaced] = useState(true);
  const [hemostasisAchieved, setHemostasisAchieved] = useState(true);

  // Post-Operative Checklist
  const [postOpChecklist, setPostOpChecklist] = useState<Record<string, boolean>>({});

  // Post Surgical Radiograph uploads
  const [procedureType, setProcedureType] = useState('');
  const [createdById, setCreatedById] = useState<string | null>(null);
  const [createdByRole, setCreatedByRole] = useState<string | null>(null);
  const [procedure, setProcedure] = useState<any>(null);
  const [rxState, setRxState] = useState<{ hasDrugs: boolean; creatorSigned: boolean }>({ hasDrugs: false, creatorSigned: false });
  const [doneCompleted, setDoneCompleted] = useState(false);
  // iter-138: Phase-1 "Type of Attachment" (if any) so Phase 2 can auto-suggest
  // the manufacturer-recommended cuff-height variants instead of free text.
  const [attachmentType, setAttachmentType] = useState('');
  const [openCuffPicker, setOpenCuffPicker] = useState<number | null>(null);
  // iter-139: Phase-1 loading_type so Phase 2 can show the Multi-unit Abutment
  // flow only for full-arch Immediate Loading cases.
  // Phase-1 stores loading_type as a multi-select string[] (e.g. ['Immediate Loading']).
  // We keep the state as an array and gate the MUA UI via Array.includes below.
  const [loadingType, setLoadingType] = useState<string[]>([]);
  // iter-Jun-2026 (v13, Chunk C): Phase-1 Prosthetic Plan surfaced in the
  // purple reference banner + editable in Phase 2. Overrides Phase 1 with an
  // audit-logged PATCH so downstream views stay in sync.
  const [phase1ProstheticPlan, setPhase1ProstheticPlan] = useState<string>('');
  // Structured Phase 1 plan (SC / Group A / B / C fields) — read-only here; the legacy dropdown plan stays editable.
  const [phase1StructuredPlan, setPhase1StructuredPlan] = useState<string>('');
  const [phase1ProstheticPlanOther, setPhase1ProstheticPlanOther] = useState<string>('');
  // iter-Feb-2026-D — Phase 1 Type of Provisional shown as a read-only
  // reference above the Phase 2 Step 2 Prosthesis Type dropdown, so
  // the surgeon can see what was planned before choosing the actual
  // immediate provisional at surgery.
  const [phase1TypeOfProvisional, setPhase1TypeOfProvisional] = useState<string>('');
  const [phase1TypeOfProvisionalOther, setPhase1TypeOfProvisionalOther] = useState<string>('');
  const [phase1NumImplants, setPhase1NumImplants] = useState<string>('');
  const [prosthPlanPickerOpen, setProsthPlanPickerOpen] = useState<boolean>(false);
  const [prosthPlanSaving, setProsthPlanSaving] = useState<boolean>(false);
  // '' = not yet chosen (forces explicit pick), 'yes' | 'no' once user picks.
  const [multiUnitPlaced, setMultiUnitPlaced] = useState<'' | 'yes' | 'no'>('');
  // Per-implant angulation (°) and cuff-height (mm) — same length as
  // implantPositions. Populated only when multiUnitPlaced === 'yes'.
  const [muaAngulation, setMuaAngulation] = useState<string[]>([]);
  const [muaCuffHeight, setMuaCuffHeight] = useState<string[]>([]);
  const [iopaFiles, setIopaFiles] = useState<(null | { filename: string; original_name: string; tooth_label: string })[]>([]);
  const [opgFile, setOpgFile] = useState<null | { filename: string; original_name: string }>(null);
  const [extraIopaCount, setExtraIopaCount] = useState(0);
  const [uploadingIdx, setUploadingIdx] = useState<number | null>(null);
  const [opgUploading, setOpgUploading] = useState(false);
  const [authToken, setAuthToken] = useState('');
  const [implantPlans, setImplantPlans] = useState<any[]>([]);
  const [traceability, setTraceability] = useState<Record<string, ImplantTraceability>>({});
  const [scanIdx, setScanIdx] = useState<number | null>(null);
  const traceKey = (idx: number) => implantPositions[idx] || `idx${idx}`;
  const [initialPerImplant, setInitialPerImplant] = useState<Record<string, any>>({});
  const [initialAdvanced, setInitialAdvanced] = useState<Record<string, any>>({});
  // iter-Jun-2026 (v11): Multiunit Abutment (MUA) placement — universal
  // Phase 2 section, applies to every implant procedure type.
  const [muaPlaced, setMuaPlaced] = useState<boolean | null>(null);
  const [muaDetails, setMuaDetails] = useState<Record<string, { cuff_height: string; angulation: string; placed?: boolean }>>({});
  // iter-413 fix: prevent loadImplantPlan re-runs (triggered by tabbed-view
  // onSaved) from overwriting user's Yes/No toggle. Ref-guarded so hydration
  // only happens once per component lifetime.
  const muaHydratedRef = useRef(false);

  useEffect(() => { getToken('access_token').then(t => setAuthToken(t || '')); }, []);

  const FULL_ARCH_SET = new Set(['All on 4', 'All on 6', 'All on X', 'Implant Overdenture']);
  const isFullArch = FULL_ARCH_SET.has(procedureType);
  // Dec 2026: FDI implant sites (zygoma / pterygoid codes excluded) and
  // whether this case type records per-site placement (Site Plan types).
  const fdiImplantPositions = implantPositions.filter((p) => isFdi(String(p)));
  const usesSiteRecords = usesSitePlan(procedureType) && fdiImplantPositions.length > 0;
  const isSingleImplant = procedureType === 'Single Conventional Implant';
  // iter-356: per-implant Prosthetic Component applies to multi-implant
  // cases except Single-Conventional and full-arch (All-on-4/6/X). Those
  // three cases keep the single global dropdown (unchanged UX).
  const usePerImplantProsthetic = !isFullArch && !isSingleImplant && implantPositions.length > 1;
  // Derived: the effective per-implant selection (falls back to the global
  // `prostheticComponent` for single/full-arch cases so downstream gated
  // sections keep working with a single source of truth).
  const effectivePcAt = (idx: number): string =>
    (usePerImplantProsthetic ? (prostheticComponents[idx] || '') : (prostheticComponent || ''));
  const anyImplantHas = (target: string): boolean =>
    (usePerImplantProsthetic
      ? prostheticComponents.some(v => v === target)
      : prostheticComponent === target);
  const allImplantsHave = (target: string): boolean =>
    (usePerImplantProsthetic
      ? prostheticComponents.length > 0 && prostheticComponents.every(v => v === target)
      : prostheticComponent === target);

  // Notes
  const [studentNotes, setStudentNotes] = useState('');
  // Patient intra-oral photographs for this phase (same UI as Phase 1).
  const [intraoralPhotos, setIntraoralPhotos] = useState<IntraoralPhotoSlots>(emptyIntraoralSlots());

  // ── Local draft autosave (survives backgrounding / navigating away before
  // final Submit) — see utils/draftAutosave.ts. Only user-edited fields are
  // captured; server-sourced reference data (implant positions, procedure
  // type, etc.) is re-fetched fresh every time via loadImplantPlan().
  const [screenLoaded, setScreenLoaded] = useState(false);
  const draftKey = draftStorageKey('phase2', String(id), user?.id);
  const getDraftSnapshot = () => ({
    intraoralPhotos,
    phase2ActualDoneDate, preSurgeryChecklist, preopNotes,
    anesthesiaAdequate, anesthesiaDetails, flapDesign, drillingType,
    implantSeated, implantSeatedComment, torqueValues,
    boneGraftUsed, boneGraftDetails, augData, implantOtherNotes, siteOutcomes, augBySite,
    prostheticComponent, prostheticComponents, prosthesisType, prosthesisTypeOther,
    healingAbutmentCuffHeight, accessChannelOpenings,
    suturesPlaced, hemostasisAchieved, postOpChecklist,
    iopaFiles, opgFile, extraIopaCount, studentNotes,
    multiUnitPlaced, muaAngulation, muaCuffHeight,
    muaPlaced, muaDetails,
  });
  const applyDraftSnapshot = (d: Record<string, any>) => {
    if (d.phase2ActualDoneDate !== undefined) setPhase2ActualDoneDate(d.phase2ActualDoneDate);
    if (d.preSurgeryChecklist !== undefined) setPreSurgeryChecklist(d.preSurgeryChecklist);
    if (d.preopNotes !== undefined) setPreopNotes(d.preopNotes);
    if (d.anesthesiaAdequate !== undefined) setAnesthesiaAdequate(d.anesthesiaAdequate);
    if (d.anesthesiaDetails !== undefined) setAnesthesiaDetails(d.anesthesiaDetails);
    if (d.flapDesign !== undefined) setFlapDesign(d.flapDesign);
    if (d.drillingType !== undefined) setDrillingType(d.drillingType);
    if (d.implantSeated !== undefined) setImplantSeated(d.implantSeated);
    if (d.implantSeatedComment !== undefined) setImplantSeatedComment(d.implantSeatedComment);
    if (d.torqueValues !== undefined) setTorqueValues(d.torqueValues);
    if (d.boneGraftUsed !== undefined) setBoneGraftUsed(d.boneGraftUsed);
    if (d.boneGraftDetails !== undefined) setBoneGraftDetails(d.boneGraftDetails);
    if (d.augData !== undefined) setAugData(d.augData);
    if (d.siteOutcomes && typeof d.siteOutcomes === 'object') setSiteOutcomes(d.siteOutcomes);
    if (d.augBySite && typeof d.augBySite === 'object') setAugBySite(d.augBySite);
    if (d.implantOtherNotes !== undefined) setImplantOtherNotes(d.implantOtherNotes);
    if (d.prostheticComponent !== undefined) setProstheticComponent(d.prostheticComponent);
    if (d.prostheticComponents !== undefined) setProstheticComponents(d.prostheticComponents);
    if (d.prosthesisType !== undefined) setProsthesisType(d.prosthesisType);
    if (d.prosthesisTypeOther !== undefined) setProsthesisTypeOther(d.prosthesisTypeOther);
    if (d.healingAbutmentCuffHeight !== undefined) setHealingAbutmentCuffHeight(d.healingAbutmentCuffHeight);
    if (d.accessChannelOpenings !== undefined) setAccessChannelOpenings(d.accessChannelOpenings);
    if (d.suturesPlaced !== undefined) setSuturesPlaced(d.suturesPlaced);
    if (d.hemostasisAchieved !== undefined) setHemostasisAchieved(d.hemostasisAchieved);
    if (d.postOpChecklist !== undefined) setPostOpChecklist(d.postOpChecklist);
    if (d.iopaFiles !== undefined) setIopaFiles(d.iopaFiles);
    if (d.opgFile !== undefined) setOpgFile(d.opgFile);
    if (d.extraIopaCount !== undefined) setExtraIopaCount(d.extraIopaCount);
    if (d.studentNotes !== undefined) setStudentNotes(d.studentNotes);
    if (d.intraoralPhotos !== undefined) setIntraoralPhotos(d.intraoralPhotos);
    if (d.multiUnitPlaced !== undefined) setMultiUnitPlaced(d.multiUnitPlaced);
    if (d.muaAngulation !== undefined) setMuaAngulation(d.muaAngulation);
    if (d.muaCuffHeight !== undefined) setMuaCuffHeight(d.muaCuffHeight);
    if (d.muaPlaced !== undefined) setMuaPlaced(d.muaPlaced);
    if (d.muaDetails && typeof d.muaDetails === 'object') setMuaDetails(d.muaDetails);
  };
  const { saveNow, lastSavedAt } = useDraftAutosave({
    enabled: screenLoaded,
    storageKey: draftKey,
    getSnapshot: getDraftSnapshot,
  });
  // User asked for the "Save?" prompt on every exit from this screen (not
  // just when a heuristic thinks something changed) — simplest and most
  // reliable given how many independent fields this form has.
  useUnsavedChangesGuard({
    enabled: screenLoaded,
    hasUnsavedChanges: true,
    onSave: saveNow,
  });

  // Provisional prosthesis screw torque (only implants with Immediate Loading Done); posted after submit-phase2.
  const torqueRef = useRef<TorqueHandle>(null);
  const immediateIdxs = implantPositions.map((_, i) => i).filter(i => effectivePcAt(i) === 'Immediate Loading Done');
  const immediateFdis = immediateIdxs.map(i => String(implantPositions[i]));
  const insertionByFdi = Object.fromEntries(implantPositions.map((p, i) => {
    const v = parseFloat(torqueValues[i]);
    return [String(p), isNaN(v) ? null : v];
  }));
  // Pre-fill the provisional with the Phase 1 Type of Provisional once Immediate Loading is picked (still editable).
  const provPrefilled = useRef(false);
  const anyImmediate = anyImplantHas('Immediate Loading Done');
  useEffect(() => {
    if (!anyImmediate || provPrefilled.current || !phase1TypeOfProvisional) return;
    provPrefilled.current = true;
    if (!prosthesisType) {
      setProsthesisType(phase1TypeOfProvisional);
      setProsthesisTypeOther(phase1TypeOfProvisionalOther);
    }
  }, [anyImmediate, phase1TypeOfProvisional, phase1TypeOfProvisionalOther, prosthesisType]);

  useEffect(() => { loadImplantPlan(); }, []);

 const loadImplantPlan = async () => {
    try {
      // Fetch implant plan and procedure data in parallel
      const [planRes, procRes] = await Promise.all([
        api.get(`/procedures/${id}/implant-plan`),
        api.get(`/procedures/${id}`),
      ]);
      const count = planRes.data.number_of_implants || 1;
      const positions = (planRes.data.implant_plans || []).map((p: any) => p.position);
      setImplantPositions(positions);
      // iter-Jun-2026 (v10, Chunk 3): keep full plan objects for the tabbed view.
      setImplantPlans(planRes.data.implant_plans || []);
      const p2 = (procRes.data.phase2_data || {}) as any;
      setInitialPerImplant(p2.per_implant || {});
      if (p2.implant_traceability && Object.keys(p2.implant_traceability).length) setTraceability(p2.implant_traceability);
      setInitialAdvanced(p2.advanced_clinical || {});
      // iter-Jun-2026 (v11): hydrate MUA state from prior submission —
      // ONCE only. Subsequent loadImplantPlan() calls (triggered when the
      // tabbed view saves) must NOT override the user's local toggle.
      if (!muaHydratedRef.current) {
        muaHydratedRef.current = true;
        if (typeof p2.mua_placed === 'boolean') setMuaPlaced(p2.mua_placed);
        if (p2.mua_details && typeof p2.mua_details === 'object') setMuaDetails(p2.mua_details);
      }
      // Size the per-implant arrays to the implant count, KEEPING what the user already
      // entered — this also runs again when the prescription editor reports a change,
      // and a reset there wiped the cuff height / torque before submission.
      const fit = (prev: string[]) => {
        const out = (Array.isArray(prev) ? prev : []).slice(0, count);
        while (out.length < count) out.push('');
        return out;
      };
      setTorqueValues(fit);
      setHealingAbutmentCuffHeight(fit);
      setAccessChannelOpenings(fit);
      // iter-356: per-implant prosthetic components (empty selections on first load).
      setProstheticComponents(fit);
      // iter-139: MUA arrays match the implant count.
      setMuaAngulation(fit);
      setMuaCuffHeight(fit);

      const pType = procRes.data.implant_procedure_type || '';
      setProcedureType(pType);
      // Dec 2026: Phase 1 site plan (server returns the implied plan for
      // older cases) + any earlier Phase 2 per-site record (resubmission).
      setSitePlan(procRes.data.site_plan || {});
      {
        const prevP2 = (procRes.data.phase2_data || {}) as any;
        if (prevP2.site_outcomes && typeof prevP2.site_outcomes === 'object') setSiteOutcomes(prevP2.site_outcomes);
        if (prevP2.augmentation_by_site && typeof prevP2.augmentation_by_site === 'object') setAugBySite(prevP2.augmentation_by_site);
      }
      // iter-391: pre-fill the Drilling Type cascade from the Phase-1 surgical
      // plan — the student only edits it when the protocol changed intra-op.
      const p1Plan = {
        approach: normalizeSurgeryApproach(procRes.data.procedure_surgery_type),
        guided: procRes.data.guided_surgery_type || '',
        static_guide: procRes.data.static_guide_type || '',
        sleeve: procRes.data.sleeve_type || '',
        nav: procRes.data.dynamic_nav_system || '',
      };
      setDrillingPlan(p1Plan);
      if (p1Plan.approach) {
        setDrillingType(p1Plan.approach);
        setGuidedSurgeryType(p1Plan.guided);
        setStaticGuideType(p1Plan.static_guide);
        setSleeveType(p1Plan.sleeve);
        setDynamicNavSystem(p1Plan.nav);
      }
      setCreatedById(procRes.data.created_by_id || null);
      setCreatedByRole(procRes.data.created_by_role || null);
      setProcedure(procRes.data);
      {
        const saved = procRes.data?.phase2_data?.intraoral_photos;
        if (Array.isArray(saved) && saved.length) setIntraoralPhotos(slotsFromSaved(saved));
      }
      // Load the Phase-1 attachment choice so the cuff-height field below can
      // render a catalogue-constrained dropdown instead of free text.
      setAttachmentType(procRes.data.attachment_type || '');
      setLoadingType(Array.isArray(procRes.data.loading_type) ? procRes.data.loading_type : (procRes.data.loading_type ? [procRes.data.loading_type] : []));
      // iter-Jun-2026 (v13, Chunk C): Phase-1 Prosthetic Plan hydration.
      setPhase1ProstheticPlan(procRes.data.prosthetic_plan || '');
      setPhase1ProstheticPlanOther(procRes.data.prosthetic_plan_other || '');
      setPhase1StructuredPlan(composePhase1Plan({ ...procRes.data, prosthetic_plan: '', prosthetic_plan_other: '' }));
      // iter-Feb-2026-D — Phase 1 Type of Provisional for Step 2 reference.
      setPhase1TypeOfProvisional(procRes.data.type_of_provisional || '');
      setPhase1TypeOfProvisionalOther(procRes.data.type_of_provisional_other || '');
      setPhase1NumImplants(procRes.data.num_implants || '');
      // teeth_present drives the Group A (single) vs Group B (multiple) split
      // for Prosthesis Type options when one of the 4 overlapping procedure
      // types (Immediate Implant, PET, GBR, Guided Surgery) is chosen.
      const teeth = Array.isArray(procRes.data.teeth_present) ? procRes.data.teeth_present : [];
      setTeethCount(teeth.length);

      // Determine IOPA slot count.
      // iter-Jun-2026 (v13, Chunk F, Ask 2): Only Conventional implants
      // get IOPA slots. Zygoma / Pterygoid implants are captured on the
      // OPG instead. `positions` are already loaded from implant_plans;
      // filter out ZR/ZL/PR/PL codes to get the Conventional set.
      const _isZygPtr = (p: string) => p.startsWith('ZR') || p.startsWith('ZL') || p.startsWith('PR') || p.startsWith('PL');
      const convPositions: string[] = positions.filter((p: string) => !_isZygPtr(String(p || '')));
      let iopaCount: number;
      if (pType === 'All on 4') iopaCount = 4;
      else if (pType === 'All on 6') iopaCount = 6;
      else if (pType === 'All on X') iopaCount = 5;
      else if (pType === 'Implant Overdenture') iopaCount = Math.max(convPositions.length, 2);
      else iopaCount = convPositions.length; // 0 for pure Zygoma/Pterygoid cases
      setIopaFiles(new Array(iopaCount).fill(null));

      // iter-189: hydrate Pre-Op state if it was already completed.
      const preopAt = procRes.data.phase2_preop_completed_at || null;
      setPreopCompletedAt(preopAt);
      setPreopCompletedByName(procRes.data.phase2_preop_completed_by_name || '');
      setPreopNotes(procRes.data.phase2_preop_notes || '');
      if (procRes.data.phase2_preop_checklist) {
        setPreSurgeryChecklist(procRes.data.phase2_preop_checklist);
      }
      // Auto-collapse the checklist once it's signed off (saves real-estate
      // for the much-longer Surgical Procedure section).
      if (preopAt) setPreopExpanded(false);

      // Overlay any locally-saved draft on top of the server prefill — the
      // draft represents edits the user made after the last thing that
      // actually reached the server (e.g. typed notes, uploaded IOPAs)
      // before the app was backgrounded or they navigated away.
      // (Restored Dec 2026: this block and setScreenLoaded were dropped in
      // 699e249, which left Phase 2 autosave and Save Draft switched off.)
      const draft = await loadDraft(draftKey);
      if (draft) applyDraftSnapshot(draft);
    } catch {
      setTorqueValues(['']);
      setHealingAbutmentCuffHeight(['']);
      setIopaFiles([null]);
    } finally {
      setScreenLoaded(true);
    }
  };


  // iter-189: list of every mandatory item id, derived from the constants file.
  const PREOP_MANDATORY_IDS = (CHECKLIST_DATA.surgical.sections || [])
    .flatMap((sec: any) => (sec.items || []).filter((i: any) => i.mandatory).map((i: any) => i.id));

  const isPreopUnlocked = !!preopCompletedAt;

  const savePreopChecklist = async () => {
    const missing = PREOP_MANDATORY_IDS.filter(id => !preSurgeryChecklist[id]);
    if (missing.length > 0) {
      const firstMissing = (CHECKLIST_DATA.surgical.sections || [])
        .flatMap((sec: any) => sec.items || [])
        .find((i: any) => i.id === missing[0]);
      notify(
        'Pre-Surgical Checklist',
        `Please confirm: ${firstMissing?.label || missing[0]}\n\n${missing.length} mandatory item(s) still need a tick.`
      );
      return;
    }
    setPreopSaving(true);
    try {
      const res = await api.post(`/procedures/${id}/phase2-preop`, {
        items: preSurgeryChecklist,
        notes: preopNotes || null,
      });
      setPreopCompletedAt(res.data?.phase2_preop_completed_at || new Date().toISOString());
      setPreopCompletedByName(res.data?.phase2_preop_completed_by_name || (user?.name || ''));
      setPreopExpanded(false);
      notify('Pre-Op Setup Complete', 'Surgical Procedure section is now unlocked.');
    } catch (err: any) {
      notify('Could not save', err.response?.data?.detail || 'Please try again.');
    } finally {
      setPreopSaving(false);
    }
  };

  const togglePreSurgery = (itemId: string) => {
    setPreSurgeryChecklist(prev => ({ ...prev, [itemId]: !prev[itemId] }));
  };

  const togglePostOp = (itemId: string, val?: boolean) => {
    setPostOpChecklist(prev => ({ ...prev, [itemId]: val !== undefined ? val : !prev[itemId] }));
  };

  // ── IOPA / OPG Upload helpers ──
  // iter-Jun-2026 (v12): Universal implant label — "Implant 15" for
  // conventional (FDI), "Zygoma R1" / "Pterygoid L1" for advanced.
  // Replaces earlier "Tooth #<n>" wording per user directive.
  const implantDisplayLabel = (pos: string | undefined | null): string => {
    if (!pos) return 'Implant —';
    const p = String(pos);
    if (p.startsWith('ZR') || p.startsWith('ZL')) return `Zygoma ${p.slice(1)}`;
    if (p.startsWith('PR') || p.startsWith('PL')) return `Pterygoid ${p.slice(1)}`;
    return `Implant ${p}`;
  };

  // iter-Jun-2026 (v13, Chunk F, Ask 2): Split Post Surgical Radiograph by
  // implant modality — Conventional implants use IOPA (per-tooth), Zygoma
  // and Pterygoid implants use a whole-arch OPG. When a case mixes both,
  // we render two separate sections: OPG (for Zygoma/Pterygoid) + IOPA
  // (only for Conventional implants, labelled by FDI).
  const isZygPtrPosition = (pos: string | undefined | null): boolean => {
    const p = String(pos || '');
    return p.startsWith('ZR') || p.startsWith('ZL') || p.startsWith('PR') || p.startsWith('PL');
  };
  const iopaImplantPositions = React.useMemo(
    () => implantPositions.filter(p => !isZygPtrPosition(p)),
    [implantPositions],
  );
  const zygPtrImplantPositions = React.useMemo(
    () => implantPositions.filter(p => isZygPtrPosition(p)),
    [implantPositions],
  );
  const needsOpg = isFullArch || zygPtrImplantPositions.length > 0;
  const needsIopa = iopaImplantPositions.length > 0;

  const getIopaLabel = (idx: number): string => {
    // With the Ask-2 split, iopaFiles indices align 1:1 with
    // iopaImplantPositions (Conventional-only). Fall back to legacy behaviour
    // if the split hasn't been re-seeded yet after a partial load.
    return implantDisplayLabel(iopaImplantPositions[idx] || implantPositions[idx]);
  };

  const totalIopaSlots = iopaFiles.length + extraIopaCount;

  const pickIopaFile = async (idx: number) => {
    try {
      const picked = await showUploadPicker(['image/png', 'image/jpeg', 'image/heic', 'image/heif', 'application/pdf']);
      if (!picked) return;
      setUploadingIdx(idx);
      const formPayload = new FormData();
      formPayload.append('file', {
        uri: picked.uri, name: picked.name || 'iopa.jpg', type: picked.type || 'image/jpeg',
      } as any);
      const res = await api.post('/uploads/cbct-temp', formPayload, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      // Functional update — a concurrent upload for another slot (started
      // while this one was still in flight) may have set newer state in the
      // meantime; reading off `prev` instead of the stale `iopaFiles`
      // closure avoids clobbering it.
      setIopaFiles(prev => {
        const allFiles = [...prev];
        while (allFiles.length <= idx) allFiles.push(null);
        allFiles[idx] = {
          filename: res.data.cbct_file,
          original_name: res.data.cbct_original_name,
          tooth_label: getIopaLabel(idx),
        };
        return allFiles;
      });
    } catch (err: any) {
      notify('Upload Failed', err.response?.data?.detail || 'Could not upload IOPA');
    } finally {
      setUploadingIdx(null);
    }
  };

  const pickOpgFile = async () => {
    try {
      const picked = await showUploadPicker(['image/png', 'image/jpeg', 'image/heic', 'image/heif', 'application/pdf']);
      if (!picked) return;
      setOpgUploading(true);
      const formPayload = new FormData();
      formPayload.append('file', {
        uri: picked.uri, name: picked.name || 'opg.jpg', type: picked.type || 'image/jpeg',
      } as any);
      const res = await api.post('/uploads/cbct-temp', formPayload, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setOpgFile({ filename: res.data.cbct_file, original_name: res.data.cbct_original_name });
    } catch (err: any) {
      notify('Upload Failed', err.response?.data?.detail || 'Could not upload OPG');
    } finally {
      setOpgUploading(false);
    }
  };

  const addExtraIopa = () => setExtraIopaCount(prev => prev + 1);
  const removeExtraIopa = (idx: number) => {
    // Remove the file at position idx (which is base + extra offset)
    const allFiles = [...iopaFiles];
    if (idx < allFiles.length) allFiles.splice(idx, 1);
    setIopaFiles(allFiles);
    setExtraIopaCount(prev => Math.max(0, prev - 1));
  };

  // iter-139: inline validators for Multi-unit Abutment. User chose
  // non-blocking submit with inline red warnings; ranges are 0-45° and
  // 0-10mm per latest product spec (range is NOT shown to the user).
  const muaAngleError = (v: string) => {
    if (!v || !v.trim()) return 'Required';
    const n = parseFloat(v);
    if (isNaN(n) || n < 0 || n > 45) return 'Invalid';
    return '';
  };
  const muaCuffError = (v: string) => {
    if (!v || !v.trim()) return 'Required';
    const n = parseFloat(v);
    if (isNaN(n) || n < 0 || n > 10) return 'Invalid';
    return '';
  };

  const handleSubmit = async () => {
    // UI/UX plan item 4: never lose a submission to a dropped connection.
    if (!(await isOnlineNow())) {
      await saveNow();
      notify(OFFLINE_SUBMIT_TITLE, OFFLINE_SUBMIT_MESSAGE);
      return;
    }
    // iter-258: holistic pre-flight guard using the per-step completion
    // logic that powers the sticky progress strip. The granular
    // field-level Alerts below still serve as the authoritative messages,
    // but this surfaces ALL missing sections at once so students don't
    // have to dismiss 4 popups in a row when the form is half-filled.
    // Notes (idx 4) is informational and not required for submission.
    const requiredIdx = [0, 1, 2, 3]; // Pre-Op, Surgery, Radiographs, Post-Op
    const incompleteLabels = requiredIdx
      .filter(i => !stepDone[i])
      .map(i => PHASE2_STEP_LABELS[i]);
    if (incompleteLabels.length > 0) {
      Alert.alert(
        'Incomplete sections',
        `Please complete the following before submitting Phase 2:\n\n${incompleteLabels.map(l => `• ${l}`).join('\n')}`,
        [{ text: 'OK' }]
      );
      return;
    }

    // iter-189: pre-op completion is now enforced server-side via
    // `phase2_preop_completed_at`. No inline checklist re-validation.
    if (!isPreopUnlocked) {
      notify('Pre-Op Required', 'Please complete the Pre-Surgical Checklist before submitting surgical findings.');
      return;
    }
    if (!flapDesign) { notify('Missing', 'Please select Flap Design'); return; }
    if (!drillingType) { notify('Missing', 'Please select Drilling Type'); return; }
    if (isGuidedApproach(drillingType)) {
      if (!guidedSurgeryType) { notify('Missing', 'Please select Type of Guided Surgery'); return; }
      if (guidedSurgeryType === 'Static Guide') {
        if (!staticGuideType) { notify('Missing', 'Please select Type of Static Guide'); return; }
        if (!sleeveType) { notify('Missing', 'Please select Type of Sleeve'); return; }
      }
      if (guidedSurgeryType === 'Dynamic Navigation' && !dynamicNavSystem) { notify('Missing', 'Please select Dynamic Navigation Surgery System'); return; }
    }
    for (let i = 0; i < torqueValues.length; i++) {
      const val = parseFloat(torqueValues[i]);
      if (isNaN(val) || val < 10 || val > 90) {
        notify('Validation', `Torque for implant ${i + 1} must be 10-90 Ncm`);
        return;
      }
    }
    // Dec 2026: per-implant placement record + grafting site(s).
    if (usesSiteRecords) {
      const miss = siteOutcomesMissing(siteOutcomes, implantPositions, sitePlan, procedureType);
      if (miss.length > 0) {
        notify('Implant Sites incomplete', `• ${miss.join('\n• ')}`);
        return;
      }
    }
    if (boneGraftUsed && fdiImplantPositions.length > 0) {
      const sites = Object.keys(augBySite);
      if (sites.length === 0) {
        notify('Bone and Soft Tissue Augmentation', 'Select the site(s) where the augmentation was done.');
        return;
      }
      const noProc = sites.filter((t) => !(augBySite[t]?.procedures_performed || []).length);
      if (noProc.length > 0) {
        notify('Bone and Soft Tissue Augmentation', `Choose the procedure performed at: ${noProc.join(', ')}.`);
        return;
      }
    }
    if (usePerImplantProsthetic) {
      // iter-356: every implant must have a Prosthetic Component selected.
      const missingIdxs: number[] = [];
      for (let i = 0; i < implantPositions.length; i++) {
        if (!prostheticComponents[i]) missingIdxs.push(i);
      }
      if (missingIdxs.length > 0) {
        notify(
          'Missing Prosthetic Component',
          `Please select a Prosthetic Component for: ${missingIdxs.map(i => implantDisplayLabel(implantPositions[i])).join(', ')}.`,
        );
        return;
      }
      // If any implant is Immediate Loading, prosthesis-type must be picked
      // when the full-arch validation still applies (unchanged).
      if (anyImplantHas('Immediate Loading Done')
          && isFullArch
          && !prosthesisType) {
        notify('Missing', 'Please select a Prosthesis Type');
        return;
      }
    } else {
      if (!prostheticComponent) { notify('Missing', 'Please select Prosthetic Component'); return; }
      if (prostheticComponent === 'Immediate Loading Done') {
        if (!prosthesisType) { notify('Missing', 'Please select a Prosthesis Type'); return; }
        if (prosthesisType === 'Other' && !prosthesisTypeOther.trim()) {
          notify('Missing', 'Please describe the prosthesis type in the text box'); return;
        }
      }
    }

    // Validate mandatory IOPA uploads (only for Conventional implants).
    // iter-Jun-2026 (v13, Chunk F, Ask 2): Pure Zygoma/Pterygoid cases have
    // no IOPA slots — skip this block entirely for them.
    if (needsIopa) {
      const allIopaSlots = [...iopaFiles, ...new Array(extraIopaCount).fill(null)];
      const baseIopaCount = iopaFiles.length;
      const missingIopa = allIopaSlots.slice(0, baseIopaCount).filter(f => f === null);
      if (missingIopa.length > 0) {
        notify('Missing IOPA', `Please upload all ${baseIopaCount} IOPA Radiographs before submitting.`);
        return;
      }
    }
    // iter-Jun-2026 (v13, Chunk F, Ask 2): OPG required for any case with
    // Zygoma/Pterygoid implants (whole-arch imaging) as well as full-arch
    // Conventional cases (existing behaviour).
    if (needsOpg && !opgFile) {
      notify(
        'Missing OPG',
        zygPtrImplantPositions.length > 0
          ? 'Please upload the OPG for Zygoma / Pterygoid implants before submitting.'
          : 'Please upload the OPG before submitting.',
      );
      return;
    }

    // Prescription (optional) — if the creator added drugs it must be signed.
    if (rxState.hasDrugs && !rxState.creatorSigned) {
      notify(
        'Sign the prescription',
        'You added medications to the prescription. Please sign it (Sign as Treating Clinician) before submitting Phase 2, or remove the medications.',
      );
      return;
    }

    const torqueBody = anyImplantHas('Immediate Loading Done') ? torqueRef.current?.collect() : null;
    if (torqueBody === false) return;

    setLoading(true);
    try {
      // iter-356: Compute payload for per-implant Prosthetic Component (Q4-b).
      // - When usePerImplantProsthetic AND all implants agree → set case-level
      //   `prosthetic_component` to that shared value (still one source of
      //   truth for legacy downstream code).
      // - When mixed → drop the case-level string entirely (send '') and rely
      //   on `prosthetic_components[]` for per-implant behavior.
      const distinctPcs = usePerImplantProsthetic
        ? Array.from(new Set(prostheticComponents.filter(v => !!v)))
        : [];
      const caseLevelPc = usePerImplantProsthetic
        ? (distinctPcs.length === 1 ? distinctPcs[0] : '')
        : prostheticComponent;
      const perImplantPcArr = usePerImplantProsthetic
        ? [...prostheticComponents]
        : null;
      // iter-356: Filter healing/access arrays to only implants that picked
      // the matching component (in per-implant mode). In single-mode this is
      // a no-op — we send the full array as before.
      const cuffHeightPayload = usePerImplantProsthetic
        ? (anyImplantHas('Healing Abutment Placed')
            ? healingAbutmentCuffHeight.map((v, i) => (prostheticComponents[i] === 'Healing Abutment Placed' ? v : ''))
            : null)
        : (prostheticComponent === 'Healing Abutment Placed' ? healingAbutmentCuffHeight : null);
      const accessChannelPayload = usePerImplantProsthetic
        ? (anyImplantHas('Immediate Loading Done')
            ? accessChannelOpenings.map((v, i) => (prostheticComponents[i] === 'Immediate Loading Done' ? v : ''))
            : null)
        : (prostheticComponent === 'Immediate Loading Done' ? accessChannelOpenings : null);

      await api.post(`/procedures/${id}/submit-phase2`, {
        pre_surgery_checklist: preSurgeryChecklist,
        // iter-332: actual surgery date (may differ from planned procedure_date)
        actual_done_date: phase2ActualDoneDate || null,
        anesthesia_adequate: anesthesiaAdequate,
        anesthesia_details: anesthesiaAdequate === 'No' ? anesthesiaDetails : null,
        flap_design: flapDesign,
        drilling_type: drillingType,
        drilling_guided_surgery_type: isGuidedApproach(drillingType) ? guidedSurgeryType || null : null,
        drilling_static_guide_type: isGuidedApproach(drillingType) && guidedSurgeryType === 'Static Guide' ? staticGuideType || null : null,
        drilling_sleeve_type: isGuidedApproach(drillingType) && guidedSurgeryType === 'Static Guide' ? sleeveType || null : null,
        drilling_dynamic_nav_system: isGuidedApproach(drillingType) && guidedSurgeryType === 'Dynamic Navigation' ? dynamicNavSystem || null : null,
        implant_seated_correctly: implantSeated,
        implant_seated_comment: implantSeatedComment || null,
        torque_values: torqueValues.map(v => parseFloat(v)),
        implant_traceability: Object.keys(traceability).length ? traceability : null,
        // iter-Jun-2026 (v11): Multiunit Abutment (MUA) placement — universal
        // Phase 2 field. `mua_placed` is nullable; if user hasn't chosen
        // Yes/No we send null. Details only sent when Yes.
        mua_placed: muaPlaced,
        mua_details: muaPlaced ? muaDetails : null,
        bone_graft_used: boneGraftUsed,
        bone_graft_details: null,
        // Dec 2026: grafting per site when the case has FDI implant sites;
        // zygoma / pterygoid-only cases keep the single case-level form.
        augmentation: boneGraftUsed && fdiImplantPositions.length === 0 ? augData : null,
        augmentation_by_site: fdiImplantPositions.length > 0 ? (boneGraftUsed ? augBySite : {}) : null,
        site_outcomes: usesSiteRecords
          ? buildSiteOutcomesPayload(implantPositions, sitePlan, procedureType, siteOutcomes)
          : null,
        implant_other_notes: implantOtherNotes || null,
        prosthetic_component: caseLevelPc,
        // iter-356: per-implant array. null when single/full-arch (unchanged flow).
        prosthetic_components: perImplantPcArr,
        prosthesis_type: anyImplantHas('Immediate Loading Done') ? prosthesisType : null,
        prosthesis_type_other: (anyImplantHas('Immediate Loading Done') && prosthesisType === 'Other')
          ? prosthesisTypeOther.trim() : null,
        healing_abutment_cuff_height: cuffHeightPayload,
        access_channel_openings: accessChannelPayload,
        sutures_placed: suturesPlaced,
        hemostasis_achieved: hemostasisAchieved,
        iopa_files: [...iopaFiles, ...new Array(extraIopaCount).fill(null)]
          .filter(f => f !== null)
          .map((f, idx) => ({ filename: f.filename, original_name: f.original_name, tooth_label: f.tooth_label || `Extra ${idx + 1}` })),
        opg_file: opgFile ? { filename: opgFile.filename, original_name: opgFile.original_name } : null,
        post_op_checklist: postOpChecklist,
        intraoral_photos: photosPayload(intraoralPhotos),
        student_notes: studentNotes || null,
        // iter-139: Multi-unit Abutment capture (full-arch Immediate Loading only).
        // Sent regardless of validity — user opted for non-blocking submit so
        // partial data is persisted; warnings are shown inline in the UI.
        multi_unit_abutment_placed:
          (prostheticComponent === 'Immediate Loading Done'
            && ['All on 4','All on 6','All on X','Implant Overdenture'].includes(procedureType)
            && (Array.isArray(loadingType) ? loadingType.includes('Immediate Loading') : loadingType === 'Immediate Loading'))
            ? (multiUnitPlaced || null)
            : null,
        multi_unit_abutment_details:
          (prostheticComponent === 'Immediate Loading Done'
            && ['All on 4','All on 6','All on X','Implant Overdenture'].includes(procedureType)
            && (Array.isArray(loadingType) ? loadingType.includes('Immediate Loading') : loadingType === 'Immediate Loading')
            && multiUnitPlaced === 'yes')
            ? implantPositions.map((pos, idx) => ({
                tooth: pos,
                angulation: muaAngulation[idx] || '',
                cuff_height: muaCuffHeight[idx] || '',
              }))
            : null,
      });
      await clearDraft(draftKey);
      let torqueNote = '';
      if (torqueBody) {
        try {
          await api.post(`/procedures/${id}/screw-torque`, torqueBody);
          const blanks = (await api.get(`/procedures/${id}/screw-torque/warnings`, { params: { context: 'phase2_temporary' } })).data.not_recorded || [];
          if (blanks.length) torqueNote = `\n\nScrew torque reminder:\n${blanks.map((b: any) => b.message).join('\n')}\nYou can add these later from the case page.`;
        } catch (e: any) {
          torqueNote = `\n\nScrew torque could not be saved (${e?.response?.data?.detail || 'network error'}). Please record it from the case page.`;
        }
      }
      // Only when no DIFFERENT supervisor is assigned — otherwise the supervisor
      // must approve separately (backend enforces the same rule).
      const isInchargeSelfCreated = user?.role === 'implant_incharge' && createdByRole === 'implant_incharge' && user?.id === createdById
        && (!procedure?.supervisor_id || procedure?.supervisor_id === user?.id);
      if (isInchargeSelfCreated) {
        try { await api.post(`/procedures/${id}/approve`, { action: 'approve', comment: '' }); } catch {}
        if (torqueNote) notify('Phase 2 submitted', torqueNote.trim());
        setDoneCompleted(true);
      } else {
        Alert.alert('Success', `Phase 2 submitted successfully! Awaiting approval.${torqueNote}`,
          [{ text: 'OK', onPress: () => goBackOrHome() }]);
      }
    } catch (error: any) {
      if (isNetworkError(error)) {
        await saveNow();
        notify(OFFLINE_SUBMIT_TITLE, OFFLINE_SUBMIT_MESSAGE);
      } else {
        notify('Error', error.response?.data?.detail || 'Failed to submit Phase 2');
      }
    } finally {
      setLoading(false);
    }
  };

  // iter-391: live plan-vs-actual drilling protocol comparison.
  const protocolChanges = useMemo<{ field: string; planned: string; actual: string }[]>(() => {
    if (!drillingPlan.approach) return [];
    const diffs: { field: string; planned: string; actual: string }[] = [];
    if (drillingType && drillingType !== drillingPlan.approach) {
      diffs.push({ field: 'Drilling Type', planned: drillingPlan.approach, actual: drillingType });
    }
    if (isGuidedApproach(drillingType)) {
      if (guidedSurgeryType && guidedSurgeryType !== drillingPlan.guided) {
        diffs.push({ field: 'Type of Guided Surgery', planned: drillingPlan.guided || '—', actual: guidedSurgeryType });
      }
      if (guidedSurgeryType === 'Static Guide') {
        if (staticGuideType && staticGuideType !== drillingPlan.static_guide) {
          diffs.push({ field: 'Type of Static Guide', planned: drillingPlan.static_guide || '—', actual: staticGuideType });
        }
        if (sleeveType && sleeveType !== drillingPlan.sleeve) {
          diffs.push({ field: 'Type of Sleeve', planned: drillingPlan.sleeve || '—', actual: sleeveType });
        }
      }
      if (guidedSurgeryType === 'Dynamic Navigation' && dynamicNavSystem && dynamicNavSystem !== drillingPlan.nav) {
        diffs.push({ field: 'Dynamic Navigation System', planned: drillingPlan.nav || '—', actual: dynamicNavSystem });
      }
    }
    return diffs;
  }, [drillingPlan, drillingType, guidedSurgeryType, staticGuideType, sleeveType, dynamicNavSystem]);

  const renderDropdown = (label: string, value: string, options: string[],
    open: boolean, setOpen: (v: boolean) => void, onSelect: (v: string) => void) => (
    <View style={s.field}>
      <Text style={s.label}>{label} <Text style={{ color: THEME.colors.danger }}>*</Text></Text>
      <TouchableOpacity accessibilityRole="button" style={s.dropdown} onPress={() => setOpen(!open)}>
        <Text style={[s.dropdownText, !value && { color: THEME.colors.textMuted }]}>{value || `Select ${label}`}</Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={THEME.colors.textSecondary} />
      </TouchableOpacity>
      {open && (
        <ScrollView style={s.ddList} nestedScrollEnabled>
          {options.map(opt => (
            <TouchableOpacity accessibilityRole="button" key={opt} style={[s.ddItem, value === opt && s.ddItemActive]}
              onPress={() => { onSelect(opt); setOpen(false); }}>
              <Text style={[s.ddItemText, value === opt && { color: THEME.colors.primary, fontWeight: '700' }]}>{opt}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      )}
    </View>
  );

  // ─── iter-247: sticky 5-step progress strip ───
  // The same tappable-pill pattern users love in Phase 1, ported to Phase 2.
  // Section Y positions are captured via onLayout on each milestone <View>
  // and used to bump `currentStep` on scroll + animate jumpToStep.
  const PHASE2_STEP_LABELS = ['Pre-Op', 'Surgery', 'Radiographs', 'Post-Op', 'Notes'];
  const scrollRef = useRef<ScrollView | null>(null);
  const stepYs = useRef<number[]>([0, 0, 0, 0, 0]);
  const [currentStep, setCurrentStep] = useState(0);
  // iter-252: Phase 2 Pre-Op checklist info-popover — mirrors Phase 1.
  const [activeTooltip, setActiveTooltip] = useState<{ label: string; tooltip: string } | null>(null);
  const onStepLayout = (idx: number) => (e: any) => {
    const y = e?.nativeEvent?.layout?.y ?? 0;
    stepYs.current[idx] = y;
  };
  const onScrollPhase2 = (e: any) => {
    const y = e?.nativeEvent?.contentOffset?.y ?? 0;
    let idx = 0;
    for (let i = 0; i < stepYs.current.length; i++) {
      if (stepYs.current[i] && stepYs.current[i] <= y + 140) idx = i;
    }
    if (idx !== currentStep) setCurrentStep(idx);
  };
  const jumpToStep = (idx: number) => {
    const y = stepYs.current[idx] || 0;
    scrollRef.current?.scrollTo({ y: Math.max(0, y - 24), animated: true });
    setCurrentStep(idx);
  };

  // Compute per-step missing-field arrays so the pills can show green ticks
  // and the validation popup has accurate "what's missing" lists.
  const stepMissing = useMemo<string[][]>(() => {
    const missPreop: string[] = isPreopUnlocked ? [] : ['Save the Pre-Surgical Checklist'];

    const missSurgery: string[] = [];
    if (!flapDesign) missSurgery.push('Flap Design');
    if (!drillingType) missSurgery.push('Drilling Type');
     if (isGuidedApproach(drillingType)) {
      if (!guidedSurgeryType) missSurgery.push('Type of Guided Surgery');
      else if (guidedSurgeryType === 'Static Guide') {
        if (!staticGuideType) missSurgery.push('Type of Static Guide');
        else if (!sleeveType) missSurgery.push('Type of Sleeve');
      } else if (guidedSurgeryType === 'Dynamic Navigation' && !dynamicNavSystem) {
        missSurgery.push('Dynamic Navigation Surgery System');
      }
    }
    for (let i = 0; i < torqueValues.length; i++) {
      const v = parseFloat(torqueValues[i]);
      if (isNaN(v) || v < 10 || v > 90) missSurgery.push(`Torque for implant ${i + 1} (10-90 Ncm)`);
    }
    if (usesSiteRecords) missSurgery.push(...siteOutcomesMissing(siteOutcomes, implantPositions, sitePlan, procedureType));
    if (boneGraftUsed && fdiImplantPositions.length > 0) {
      const sites = Object.keys(augBySite);
      if (sites.length === 0) missSurgery.push('Augmentation site(s)');
      sites.filter((t) => !(augBySite[t]?.procedures_performed || []).length)
        .forEach((t) => missSurgery.push(`Augmentation procedure at ${t}`));
    }
    if (usePerImplantProsthetic) {
      // iter-356: per-implant validation for the progress pill.
      const missIdxs: number[] = [];
      for (let i = 0; i < implantPositions.length; i++) {
        if (!prostheticComponents[i]) missIdxs.push(i);
      }
      if (missIdxs.length > 0) {
        missSurgery.push(`Prosthetic Component (${missIdxs.length} implant${missIdxs.length > 1 ? 's' : ''} unset)`);
      }
      if (anyImplantHas('Immediate Loading Done') && isFullArch) {
        if (!prosthesisType) missSurgery.push('Prosthesis Type');
        if (prosthesisType === 'Other' && !prosthesisTypeOther.trim()) missSurgery.push('Prosthesis Type description');
      }
    } else {
      if (!prostheticComponent) missSurgery.push('Prosthetic Component');
      if (prostheticComponent === 'Immediate Loading Done') {
        if (!prosthesisType) missSurgery.push('Prosthesis Type');
        if (prosthesisType === 'Other' && !prosthesisTypeOther.trim()) missSurgery.push('Prosthesis Type description');
      }
    }

    const missRadiographs: string[] = [];
    const baseIopaCount = iopaFiles.length;
    const missingIopa = iopaFiles.slice(0, baseIopaCount).filter(f => f === null).length;
    // iter-Jun-2026 (v13, Chunk F, Ask 2): IOPA missing only counts against
    // cases that HAVE Conventional implants. Zygoma/Pterygoid-only cases skip
    // this rung entirely. OPG becomes mandatory whenever any Zygoma/Pterygoid
    // implant is present OR the case is a Conventional full-arch.
    if (needsIopa) {
      if (baseIopaCount === 0) missRadiographs.push('At least one IOPA Radiograph (Conventional implants)');
      if (missingIopa > 0) missRadiographs.push(`${missingIopa} IOPA upload${missingIopa > 1 ? 's' : ''} pending`);
    }
    if (needsOpg && !opgFile) {
      missRadiographs.push(
        zygPtrImplantPositions.length > 0
          ? 'Post Surgical Radiograph - OPG (Zygoma/Pterygoid implants)'
          : 'OPG Radiograph (full-arch case)',
      );
    }

    const missPostOp: string[] = [];
    ['post_op_radiograph', 'post_op_instructions', 'medications_prescribed'].forEach(k => {
      if (typeof postOpChecklist[k] !== 'boolean') {
        const labels: Record<string, string> = {
          post_op_radiograph: 'Post-operative Radiograph Made (Yes/No)',
          post_op_instructions: 'Post-operative Instructions Given (Yes/No)',
          medications_prescribed: 'Medications Prescribed (Yes/No)',
        };
        missPostOp.push(labels[k]);
      }
    });

    // Notes pill is informational — never "missing" (notes are optional).
return [missPreop, missSurgery, missRadiographs, missPostOp, []];
  }, [isPreopUnlocked, flapDesign, drillingType, guidedSurgeryType, staticGuideType, sleeveType, dynamicNavSystem, torqueValues, prostheticComponent, prostheticComponents, usePerImplantProsthetic, implantPositions,
      prosthesisType, prosthesisTypeOther, iopaFiles, isFullArch, opgFile, postOpChecklist,
      needsOpg, needsIopa, zygPtrImplantPositions, siteOutcomes, augBySite, boneGraftUsed, sitePlan, procedureType,
      usesSiteRecords, fdiImplantPositions.length]);
  const stepDone = stepMissing.map(arr => arr.length === 0);

  return (
    <>
    <SafeAreaView style={s.container} edges={['top', 'bottom']}>
      <PhaseHeader
        title="Phase 2 - Implant Surgery"
        subtitle="Surgical Checklist"
        testID="phase2-submit-header"
      />
      <SaveDraftButton onSave={saveNow} lastSavedAt={lastSavedAt} />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
        <ScrollView ref={scrollRef} contentContainerStyle={s.scroll} nestedScrollEnabled
          stickyHeaderIndices={[0]} onScroll={onScrollPhase2} scrollEventThrottle={64}>

          {/* iter-247: sticky 5-step progress strip — mirrors the Phase 1
              tappable pill design. Steps 1-4 (Surgery / Radiographs /
              Post-Op / Notes) stay greyed out & non-tappable until the
              Pre-Op checklist is saved. Tapping an unlocked but
              incomplete pill shows the list of missing fields, then
              scrolls on confirm. */}
          <View style={s.progressBar} testID="phase2-progress-strip">
            {/* iter-256: percentage and fill width driven by COMPLETED
                steps (stepDone), not the current scroll index. A fresh
                Phase 2 form starts at 0% and each completed section
                bumps the bar by 20%. */}
            {(() => {
              const doneCount = stepDone.filter(Boolean).length;
              const pct = Math.round((doneCount / PHASE2_STEP_LABELS.length) * 100);
              return (
                <>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Text style={s.progressLabel} numberOfLines={1}>
                      Step {currentStep + 1} of {PHASE2_STEP_LABELS.length} — {PHASE2_STEP_LABELS[currentStep]}
                    </Text>
                    <Text style={s.progressCount}>{pct}%</Text>
                  </View>
                  <View style={s.progressTrack}>
                    <View style={[s.progressFill, { width: `${pct}%` }]} />
                  </View>
                </>
              );
            })()}
            <View style={s.stepPillRow}>
              {PHASE2_STEP_LABELS.map((label, idx) => {
                const active = idx === currentStep;
                const done = stepDone[idx];
                // idx 0 (Pre-Op) is always tappable. idx 1-4 are locked
                // until Pre-Op is saved (per user choice b in iter-247).
                const locked = idx > 0 && !isPreopUnlocked;
                return (
                  <TouchableOpacity
                    key={label}
                    onPress={() => {
                      if (locked) return;
                      const missing = stepMissing[idx] || [];
                      if (missing.length === 0) { jumpToStep(idx); return; }
                      const list = missing.slice(0, 8).map(m => `• ${m}`).join('\n');
                      const more = missing.length > 8 ? `\n…and ${missing.length - 8} more` : '';
                      const body = `Please complete the following before this section is marked done:\n\n${list}${more}`;
                      if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof window.confirm === 'function') {
                        if (window.confirm(`Missing: ${label}\n\n${body}\n\nTap OK to jump there, Cancel to stay here.`)) {
                          jumpToStep(idx);
                        }
                        return;
                      }
                      Alert.alert(
                        `Missing: ${label}`,
                        body,
                        [
                          { text: 'Stay here', style: 'cancel' },
                          { text: 'Take me there', onPress: () => jumpToStep(idx) },
                        ]
                      );
                    }}
                    style={[
                      s.stepPill,
                      active && s.stepPillActive,
                      done && !active && s.stepPillDone,
                      locked && s.stepPillLocked,
                    ]}
                    disabled={locked}
                    testID={`phase2-step-pill-${idx}`}
                    accessibilityRole="button"
                    accessibilityLabel={`${locked ? 'Locked — complete Pre-Op first. ' : 'Jump to '}${label}${done ? ', complete' : ''}`}
                  >
                    {locked ? (
                      <Ionicons name="lock-closed" size={11} color={THEME.colors.iconMuted} style={{ marginRight: 3 }} />
                    ) : done ? (
                      <Ionicons name="checkmark-circle" size={12} color={active ? THEME.colors.textInverse : THEME.colors.success} style={{ marginRight: 3 }} />
                    ) : (
                      <Text style={[s.stepPillNum, active && s.stepPillTextActive]}>{idx + 1}.</Text>
                    )}
                    <Text style={[
                      s.stepPillText,
                      active && s.stepPillTextActive,
                      done && !active && s.stepPillTextDone,
                      locked && s.stepPillTextLocked,
                    ]} numberOfLines={1}>
                      {label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          {/* iter-Jun-2026 (v13, Chunk A, Ask 2): PhaseStep2TabbedView was
              removed from Phase 2 — the same per-implant data (torque,
              insertion date, timing, complications, notes) is already
              captured in the Surgical Procedure section below. Kept in
              Phase 3/4/5 screens for continuity. Advanced Clinical (Zygoma)
              will be re-added in Chunk B with the new approval workflow. */}

          {/* ── Pre-Surgical Checklist (iter-189) ── */}
          <View style={s.section} testID="phase2-preop-checklist" onLayout={onStepLayout(0)}>
            <TouchableOpacity accessibilityRole="button"
              style={s.sectionHeader}
              onPress={() => isPreopUnlocked && setPreopExpanded(v => !v)}
              activeOpacity={isPreopUnlocked ? 0.6 : 1}
              testID="preop-section-toggle"
            >
              <Ionicons name={isPreopUnlocked ? 'shield-checkmark' : 'clipboard-outline'} size={20} color={isPreopUnlocked ? THEME.colors.success : THEME.colors.primary} />
              <Text accessibilityRole="header" style={s.sectionTitle}>
                Pre-Surgical Checklist {!isPreopUnlocked && <Text style={{ color: THEME.colors.danger }}>*</Text>}
              </Text>
              {isPreopUnlocked && (
                <View style={{ marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <View style={{ backgroundColor: THEME.colors.successLight, borderColor: THEME.colors.successBorder, borderWidth: 1, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10 }}>
                    <Text style={{ color: THEME.colors.success, fontSize: 12, fontWeight: '700' }}>COMPLETED</Text>
                  </View>
                  <Ionicons name={preopExpanded ? 'chevron-up' : 'chevron-down'} size={16} color={THEME.colors.textMuted} />
                </View>
              )}
            </TouchableOpacity>

            {/* Stamp banner once complete */}
            {isPreopUnlocked && (
              <View style={{ backgroundColor: THEME.colors.successLight, borderRadius: 8, padding: 10, marginBottom: 8, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Ionicons name="checkmark-circle" size={18} color={THEME.colors.success} />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: THEME.colors.success, fontSize: 13, fontWeight: '700' }}>
                    Signed off by {preopCompletedByName || 'you'}
                  </Text>
                  <Text style={{ color: THEME.colors.success, fontSize: 12, marginTop: 2 }}>
                    {preopCompletedAt ? new Date(preopCompletedAt).toLocaleString() : ''}
                  </Text>
                </View>
              </View>
            )}

            {/* Sectioned items */}
            {(preopExpanded || !isPreopUnlocked) && (CHECKLIST_DATA.surgical.sections || []).map((sec: any) => (
              <View key={sec.title} style={{ marginBottom: 14 }}>
                <Text style={{ fontSize: 13, fontWeight: '700', color: THEME.colors.textBody, marginTop: 6, marginBottom: 6, textTransform: 'uppercase', letterSpacing: 0.4 }}>
                  {sec.title}
                </Text>
                {sec.items.map((item: any) => {
                  const checked = !!preSurgeryChecklist[item.id];
                  return (
                    <View key={item.id} style={[s.checkRow, { paddingVertical: 8 }]}>
                      <TouchableOpacity accessibilityRole="button"
                        style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}
                        activeOpacity={0.7}
                        disabled={isPreopUnlocked}
                        onPress={() => setPreSurgeryChecklist(prev => ({ ...prev, [item.id]: !prev[item.id] }))}
                        testID={`preop-item-${item.id}`}
                      >
                        <View style={{ width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: checked ? THEME.colors.success : THEME.colors.borderStrong, backgroundColor: checked ? THEME.colors.success : THEME.colors.surface, alignItems: 'center', justifyContent: 'center', marginRight: 10 }}>
                          {checked && <Ionicons name="checkmark" size={14} color={THEME.colors.textInverse} />}
                        </View>
                        <Text style={[s.checkLabel, { flex: 1, color: isPreopUnlocked ? THEME.colors.textMuted : THEME.colors.text }]}>
                          {item.label}{item.mandatory ? <Text style={{ color: THEME.colors.danger, fontWeight: '700' }}> *</Text> : null}
                        </Text>
                      </TouchableOpacity>
                      {/* iter-252: ℹ️ tooltip — clinical protocol reminder */}
                      {item.tooltip && (
                        <TouchableOpacity
                          onPress={() => setActiveTooltip({ label: item.label, tooltip: item.tooltip })}
                          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                          testID={`preop-info-${item.id}`}
                          accessibilityLabel={`More information about ${item.label}`}
                          accessibilityRole="button"
                          style={{ paddingLeft: 8 }}
                        >
                          <Ionicons name="information-circle-outline" size={18} color={THEME.colors.primary} />
                        </TouchableOpacity>
                      )}
                    </View>
                  );
                })}
              </View>
            ))}

            {!isPreopUnlocked && (
              <>
                <Text style={{ fontSize: 12, color: THEME.colors.textMuted, marginTop: 4, marginBottom: 8 }}>
                  Tick all applicable items. Items marked <Text style={{ color: THEME.colors.danger, fontWeight: '700' }}>*</Text> are mandatory before unlocking the Surgical Procedure section.
                </Text>
                <TouchableOpacity accessibilityRole="button"
                  style={[s.submitBtn, { backgroundColor: THEME.colors.success, marginTop: 4 }, preopSaving && { opacity: 0.6 }]}
                  onPress={savePreopChecklist}
                  disabled={preopSaving}
                  testID="preop-save-btn"
                >
                  {preopSaving ? (
                    <ActivityIndicator color={THEME.colors.textInverse} />
                  ) : (
                    <>
                      <Ionicons name="lock-open-outline" size={18} color={THEME.colors.textInverse} />
                      <Text style={s.submitText}>Save Pre-Op &amp; Unlock Surgery</Text>
                    </>
                  )}
                </TouchableOpacity>
              </>
            )}
          </View>

          {/* ── Surgical Procedure (soft-locked until Pre-Op) ── */}
          <View style={[s.section, !isPreopUnlocked && { opacity: 0.55 }]} pointerEvents={isPreopUnlocked ? 'auto' : 'none'} onLayout={onStepLayout(1)}>
            {!isPreopUnlocked && (
              <View style={{ backgroundColor: THEME.colors.warningLight, borderLeftWidth: 4, borderLeftColor: THEME.colors.warningBorder, borderRadius: 6, padding: 10, marginBottom: 10, flexDirection: 'row', gap: 8 }} testID="preop-locked-banner">
                <Ionicons name="lock-closed-outline" size={18} color={THEME.colors.warning} />
                <Text style={{ color: THEME.colors.warning, fontSize: 12, flex: 1 }}>
                  Complete the Pre-Surgical Checklist above before recording the surgical findings.
                </Text>
              </View>
            )}
            <View style={s.sectionHeader}>
              <Ionicons name="medkit-outline" size={20} color={THEME.colors.warning} />
              <Text accessibilityRole="header" style={s.sectionTitle}>Surgical Procedure</Text>
            </View>

            {/* Anesthesia */}
            <View style={s.field}>
              <Text style={s.label}>Adequate Anesthesia Achieved</Text>
              <View style={{ flexDirection: 'row', gap: 12 }}>
                {['Yes', 'No'].map(opt => (
                  <TouchableOpacity accessibilityRole="button" key={opt}
                    style={[s.chip, anesthesiaAdequate === opt && s.chipActive]}
                    onPress={() => setAnesthesiaAdequate(opt)}>
                    <Text style={[s.chipText, anesthesiaAdequate === opt && s.chipTextActive]}>{opt}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              {anesthesiaAdequate === 'No' && (
                <TextInput accessibilityLabel="Describe anesthesia issue" style={[s.input, { marginTop: 8 }]} value={anesthesiaDetails}
                  onChangeText={setAnesthesiaDetails} placeholder="Describe anesthesia issue..."
                  multiline data-testid="anesthesia-details" />
              )}
            </View>

            {/* Flap Design */}
            {renderDropdown('Incision - Flap Design', flapDesign, FLAP_DESIGN_OPTIONS,
              flapOpen, setFlapOpen, setFlapDesign)}

            {/* Drilling Type */}
            {/* Drilling Type — iter-391: cascade mirrors Phase 1 Procedure Type */}
            {renderDropdown('Drilling Type', drillingType, DRILLING_TYPE_OPTIONS,
              drillingOpen, setDrillingOpen, (v: string) => {
                setDrillingType(v);
                if (v === drillingPlan.approach) {
                  // Back on plan — restore the planned sub-selections.
                  setGuidedSurgeryType(drillingPlan.guided);
                  setStaticGuideType(drillingPlan.static_guide);
                  setSleeveType(drillingPlan.sleeve);
                  setDynamicNavSystem(drillingPlan.nav);
                } else {
                  setGuidedSurgeryType(''); setStaticGuideType(''); setSleeveType(''); setDynamicNavSystem('');
                }
              })}
            {isGuidedApproach(drillingType) && renderDropdown('Type of Guided Surgery', guidedSurgeryType, GUIDED_SURGERY_TYPES,
              guidedOpen, setGuidedOpen, (v: string) => {
                setGuidedSurgeryType(v); setStaticGuideType(''); setSleeveType(''); setDynamicNavSystem('');
              })}
            {isGuidedApproach(drillingType) && guidedSurgeryType === 'Static Guide' && renderDropdown('Type of Static Guide', staticGuideType,
              isFullArch ? STATIC_GUIDE_TYPES.filter(o => o !== 'Tooth Supported Guide') : STATIC_GUIDE_TYPES,
              staticOpen, setStaticOpen, (v: string) => { setStaticGuideType(v); setSleeveType(''); })}
            {isGuidedApproach(drillingType) && guidedSurgeryType === 'Static Guide' && !!staticGuideType && renderDropdown('Type of Sleeve', sleeveType, SLEEVE_TYPES,
              sleeveOpen, setSleeveOpen, setSleeveType)}
            {isGuidedApproach(drillingType) && guidedSurgeryType === 'Dynamic Navigation' && renderDropdown('Dynamic Navigation Surgery System', dynamicNavSystem, DYNAMIC_NAV_SYSTEMS,
              navOpen, setNavOpen, setDynamicNavSystem)}

            {/* iter-391: live plan-vs-actual deviation banner */}
            {protocolChanges.length > 0 && (
              <View style={{ backgroundColor: THEME.colors.warningLight, borderWidth: 1, borderColor: THEME.colors.warningBorder, borderRadius: 10, padding: 12, marginBottom: 14 }} testID="protocol-change-banner" /* @ts-ignore */ data-testid="protocol-change-banner">
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                  <Ionicons name="warning" size={16} color={THEME.colors.warning} />
                  <Text style={{ fontSize: 13, fontWeight: '800', color: THEME.colors.warning }}>Protocol changed vs Phase 1 plan</Text>
                </View>
                {protocolChanges.map((c, i) => (
                  <Text key={i} style={{ fontSize: 12, color: THEME.colors.brown, marginTop: 2 }}>
                    {c.field}: <Text style={{ fontWeight: '700' }}>{c.planned}</Text> {'→'} <Text style={{ fontWeight: '700', color: THEME.colors.warning }}>{c.actual}</Text>
                  </Text>
                ))}
                <Text style={{ fontSize: 12, color: THEME.colors.brown, fontStyle: 'italic', marginTop: 6 }}>
                  {term("This deviation will be visible to the reviewing faculty on the case record.")}
                </Text>
              </View>
            )}

            {/* Implant Insertion */}
            <View style={s.field}>
              <Text style={[s.label, { fontSize: 15, fontWeight: '700', color: THEME.colors.text }]}>Implant Insertion</Text>
              <View style={s.switchRow}>
                <Text style={s.switchLabel}>Implant Seated Correctly</Text>
                <Switch value={implantSeated} onValueChange={setImplantSeated}
                  trackColor={{ false: THEME.colors.borderStrong, true: THEME.colors.success }} thumbColor={implantSeated ? THEME.colors.success : THEME.colors.background} />
              </View>
              {!implantSeated && (
                <TextInput accessibilityLabel="Comment on seating issue" style={s.input} value={implantSeatedComment}
                  onChangeText={setImplantSeatedComment} placeholder="Comment on seating issue..." data-testid="seated-comment" />
              )}
            </View>

            {/* Torque Values */}
            <View style={s.torqueSection}>
              <Text style={s.torqueTitle}>Torque Achieved (Ncm)</Text>
              {torqueValues.map((val, idx) => (
                <View key={idx} style={s.torqueRow}>
                  <View style={s.torqueLabel}>
                    <Text style={s.torqueLabelText}>
                      Implant {idx + 1}{implantPositions[idx] ? ` — ${implantDisplayLabel(implantPositions[idx])}` : ''}
                    </Text>
                  </View>
                  <TextInput accessibilityLabel="Ncm" style={s.torqueInput} value={val}
                    onChangeText={v => { const u = [...torqueValues]; u[idx] = v; setTorqueValues(u); }}
                    keyboardType="decimal-pad" placeholder="Ncm" maxLength={4} data-testid={`torque-${idx}`} />
                  <Text style={s.torqueUnit}>Ncm</Text>
                </View>
              ))}
            </View>

            {/* Dec 2026: per-implant placement record (Phase 1 Site Plan vs surgery) */}
            {usesSiteRecords && (
              <ImplantSiteOutcomes
                positions={implantPositions}
                sitePlan={sitePlan}
                procedureType={procedureType}
                value={siteOutcomes}
                onChange={setSiteOutcomes}
              />
            )}

            {/* iter-Jun-2026: Implant Traceability — scan the GS1 DataMatrix on
                each implant box (GTIN / Lot / Serial / Expiry) or enter manually. */}
            <View style={s.traceSection} testID="implant-traceability-section">
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                <Ionicons name="qr-code-outline" size={18} color={THEME.colors.teal} />
                <Text style={s.traceTitle}>Implant Traceability (box code)</Text>
              </View>
              <Text style={s.traceHint}>Scan the DataMatrix on each implant box to record model, lot and serial number.</Text>
              {torqueValues.map((_, idx) => {
                const t = traceability[traceKey(idx)];
                return (
                  <View key={`trace-${idx}`} style={s.traceRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={s.traceLabel}>
                        Implant {idx + 1}{implantPositions[idx] ? ` — ${implantDisplayLabel(implantPositions[idx])}` : ''}
                      </Text>
                      {t ? (
                        <Text style={s.traceMeta} numberOfLines={2}>
                          {t.model_label || 'Model not set'}{t.lot ? ` · Lot ${t.lot}` : ''}{t.serial ? ` · SN ${t.serial}` : ''}{t.expiry ? ` · Exp ${t.expiry}` : ''}
                        </Text>
                      ) : <Text style={s.traceMissing}>Not recorded</Text>}
                    </View>
                    <TouchableOpacity accessibilityRole="button" style={[s.traceBtn, t && s.traceBtnDone]} onPress={() => setScanIdx(idx)} testID={`trace-scan-${idx}`}>
                      <Ionicons name={t ? 'checkmark-circle' : 'scan-outline'} size={16} color={t ? THEME.colors.success : THEME.colors.textInverse} />
                      <Text style={[s.traceBtnText, t && s.traceBtnTextDone]}>{t ? 'Edit' : 'Scan box'}</Text>
                    </TouchableOpacity>
                  </View>
                );
              })}
            </View>
            <ImplantScanSheet
              visible={scanIdx !== null}
              onClose={() => setScanIdx(null)}
              positionLabel={scanIdx !== null ? `Implant ${scanIdx + 1}${implantPositions[scanIdx] ? ` — ${implantDisplayLabel(implantPositions[scanIdx])}` : ''}` : ''}
              initial={scanIdx !== null ? traceability[traceKey(scanIdx)] : null}
              suggestedBrand={scanIdx !== null ? implantPlans[scanIdx]?.brand : undefined}
              suggestedSystem={scanIdx !== null ? implantPlans[scanIdx]?.system : undefined}
              onSave={t => { if (scanIdx !== null) setTraceability(prev => ({ ...prev, [traceKey(scanIdx)]: t })); }}
            />

            {/* iter-Jun-2026 (v11): Multiunit Abutments (MUA) Placed — universal
                Phase 2 section, applies to every implant procedure type.
                Yes/No toggle; when Yes, reveals a cyan-themed per-implant
                block for Cuff Height + Angulation, mirroring the Torque
                Achieved layout. */}
            <View style={s.field}>
              <Text style={[s.label, { fontSize: 15, fontWeight: '700', color: THEME.colors.text }]}>Multiunit Abutments (MUA) Placed</Text>
              <View style={{ flexDirection: 'row', gap: 12, marginTop: 8 }}>
                <TouchableOpacity accessibilityRole="button"
                  style={[s.toggleBtn, muaPlaced === true && s.toggleBtnActive]}
                  onPress={() => setMuaPlaced(true)}
                  testID="mua-placed-yes"
                >
                  <Text style={[s.toggleBtnText, muaPlaced === true && s.toggleBtnTextActive]}>Yes</Text>
                </TouchableOpacity>
                <TouchableOpacity accessibilityRole="button"
                  style={[s.toggleBtn, muaPlaced === false && s.toggleBtnActive]}
                  onPress={() => { setMuaPlaced(false); setMuaDetails({}); }}
                  testID="mua-placed-no"
                >
                  <Text style={[s.toggleBtnText, muaPlaced === false && s.toggleBtnTextActive]}>No</Text>
                </TouchableOpacity>
              </View>
              {muaPlaced === true ? (
                <View style={muaStyles.section} testID="mua-details-section">
                  <Text style={muaStyles.title}>Multiunit Abutment (MUA) Details</Text>
                  {/* iter-Jun-2026 (v12): 4-column responsive table — Implant |
                      Placed | Cuff (mm) | Angulation (°). Per-implant Yes/No
                      toggle; when Yes, Cuff + Angulation inputs are enabled. */}
                  <View style={muaStyles.tableHeader}>
                    <Text style={[muaStyles.thText, muaStyles.colImplant]}>Implant</Text>
                    <Text style={[muaStyles.thText, muaStyles.colYesNo]}>Placed</Text>
                    <Text style={[muaStyles.thText, muaStyles.colCuff]}>Cuff (mm)</Text>
                    <Text style={[muaStyles.thText, muaStyles.colAng]}>Angulation (°)</Text>
                  </View>
                  {(implantPositions.length ? implantPositions : ['—']).map((pos, idx) => {
                    const key = pos || `idx${idx}`;
                    const val = muaDetails[key] || { cuff_height: '', angulation: '', placed: false } as any;
                    const isPlaced = val.placed === true;
                    return (
                      <View key={key} style={muaStyles.tableRow}>
                        <View style={muaStyles.colImplant}>
                          <Text style={muaStyles.rowLabel} numberOfLines={2}>{implantDisplayLabel(pos)}</Text>
                        </View>
                        <View style={muaStyles.colYesNo}>
                          <View style={muaStyles.yesNoRow}>
                            <TouchableOpacity accessibilityRole="button"
                              style={[muaStyles.miniChip, isPlaced && muaStyles.miniChipOn]}
                              onPress={() => setMuaDetails(prev => ({ ...prev, [key]: { ...val, placed: true } }))}
                              testID={`mua-row-yes-${key}`}
                            >
                              <Text style={[muaStyles.miniChipText, isPlaced && muaStyles.miniChipTextOn]}>Yes</Text>
                            </TouchableOpacity>
                            <TouchableOpacity accessibilityRole="button"
                              style={[muaStyles.miniChip, val.placed === false && muaStyles.miniChipOn]}
                              onPress={() => setMuaDetails(prev => ({ ...prev, [key]: { placed: false, cuff_height: '', angulation: '' } }))}
                              testID={`mua-row-no-${key}`}
                            >
                              <Text style={[muaStyles.miniChipText, val.placed === false && muaStyles.miniChipTextOn]}>No</Text>
                            </TouchableOpacity>
                          </View>
                        </View>
                        <View style={muaStyles.colCuff}>
                          <TextInput
                            style={[muaStyles.cellInput, !isPlaced && muaStyles.cellDisabled]}
                            value={isPlaced ? val.cuff_height : ''}
                            editable={isPlaced}
                            onChangeText={v => setMuaDetails(prev => ({ ...prev, [key]: { ...val, cuff_height: v } }))}
                            keyboardType="decimal-pad"
                            maxLength={5}
                            placeholder={isPlaced ? 'mm' : '—'}
                            placeholderTextColor={THEME.colors.placeholder}
                            testID={`mua-cuff-${key}`}
                          />
                        </View>
                        <View style={muaStyles.colAng}>
                          <View style={muaStyles.angInputWrap}>
                            <TextInput
                              style={[muaStyles.cellInput, muaStyles.angInput, !isPlaced && muaStyles.cellDisabled]}
                              value={isPlaced ? String(val.angulation ?? '') : ''}
                              editable={isPlaced}
                              onChangeText={v => {
                                // Accept numeric with decimal (e.g. 17.5); allow empty.
                                const cleaned = v.replace(/[^0-9.]/g, '');
                                setMuaDetails(prev => ({ ...prev, [key]: { ...val, angulation: cleaned } }));
                              }}
                              keyboardType="decimal-pad"
                              maxLength={5}
                              placeholder={isPlaced ? '' : '—'}
                              placeholderTextColor={THEME.colors.placeholder}
                              testID={`mua-angulation-${key}`}
                            />
                            <Text style={[muaStyles.angSuffix, !isPlaced && { color: THEME.colors.textMuted }]}>°</Text>
                          </View>
                        </View>
                      </View>
                    );
                  })}
                </View>
              ) : null}
            </View>

            {/* Bone and Soft Tissue Augmentation (iter-395; legacy label:
                Bone Graft and Membrane) — same structured form used by the
                Pre-Implant Augmentation Stage's Step 2, for grafting done
                during the implant surgery itself rather than staged before it. */}
            <View style={s.field}>
              <Text style={s.label}>Bone and Soft Tissue Augmentation</Text>
              <View style={{ flexDirection: 'row', gap: 12, marginTop: 4 }}>
                <TouchableOpacity accessibilityRole="button"
                  style={[s.toggleBtn, boneGraftUsed && s.toggleBtnActive]}
                  onPress={() => setBoneGraftUsed(true)}
                  data-testid="bone-graft-yes"
                >
                  <Text style={[s.toggleBtnText, boneGraftUsed && s.toggleBtnTextActive]}>Yes</Text>
                </TouchableOpacity>
                <TouchableOpacity accessibilityRole="button"
                  style={[s.toggleBtn, !boneGraftUsed && s.toggleBtnActive]}
                  onPress={() => { setBoneGraftUsed(false); setBoneGraftDetails(''); setAugData(emptyAugStep2()); setAugBySite({}); }}
                  data-testid="bone-graft-no"
                >
                  <Text style={[s.toggleBtnText, !boneGraftUsed && s.toggleBtnTextActive]}>No</Text>
                </TouchableOpacity>
              </View>
              {boneGraftUsed && (fdiImplantPositions.length > 0 ? (
                <GraftSitesPicker implantPositions={implantPositions} value={augBySite} onChange={setAugBySite} />
              ) : (
                <AugStep2Form value={augData} onChange={setAugData} testPrefix="p2aug" />
              ))}
            </View>

            {/* Other Notes */}
            <View style={s.field}>
              <Text style={s.label}>Other Notes (optional)</Text>
              <TextInput accessibilityLabel="Other Notes (optional)" style={s.input} value={implantOtherNotes} onChangeText={setImplantOtherNotes}
                placeholder="Additional surgical observations..." multiline data-testid="implant-other-notes" />
            </View>

            {/* iter-Jun-2026 (v13, Chunk B, Ask 5 + Chunk C): Read-only reference banner
                showing Phase 1 Prosthetic Treatment Plan / Loading Type selections
                so the operator has the plan context when picking Phase 2's
                Prosthetic Component with the same option set.
                Chunk C: The Prosthetic Plan row is now EDITABLE — clicking the pencil
                opens a modal with all options valid for the Phase-1 procedure type
                and loading, and PATCHes the case with an audit-log entry. */}
            {!!((loadingType && loadingType.length > 0) || phase1ProstheticPlan || phase1StructuredPlan) && (
              <View style={{
                marginBottom: 10, padding: 10, borderRadius: 8,
                backgroundColor: THEME.colors.purpleLight, borderWidth: 1, borderColor: THEME.colors.purpleBorder,
              }} testID="phase1-treatment-plan-ref">
                <Text style={{ fontSize: 12, fontWeight: '800', color: THEME.colors.purple, letterSpacing: 0.4, marginBottom: 4 }}>
                  PHASE 1 PROSTHETIC TREATMENT PLAN (REFERENCE)
                </Text>
                {loadingType && loadingType.length > 0 && (
                  <>
                    <Text style={{ fontSize: 12, color: THEME.colors.purple, fontWeight: '700', marginTop: 4, marginBottom: 4 }}>Type of Loading</Text>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
                      {loadingType.map((lt: string) => (
                        <View key={lt} style={{
                          paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10,
                          backgroundColor: THEME.colors.purple,
                        }}>
                          <Text style={{ color: THEME.colors.textInverse, fontSize: 12, fontWeight: '700' }}>{lt}</Text>
                        </View>
                      ))}
                    </View>
                  </>
                )}

                {/* Prosthetic Plan row (editable) */}
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8, gap: 6 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 12, color: THEME.colors.purple, fontWeight: '700', marginBottom: 4 }}>Prosthetic Plan</Text>
                    {phase1StructuredPlan ? (
                      <View style={{ alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 10, backgroundColor: THEME.colors.purple }} testID="phase1-prosthetic-plan-chip">
                        <Text style={{ color: THEME.colors.textInverse, fontSize: 12, fontWeight: '700' }}>{phase1StructuredPlan}</Text>
                      </View>
                    ) : phase1ProstheticPlan ? (
                      <View style={{ alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 10, backgroundColor: THEME.colors.purple }} testID="phase1-prosthetic-plan-chip">
                        <Text style={{ color: THEME.colors.textInverse, fontSize: 12, fontWeight: '700' }}>
                          {phase1ProstheticPlan}
                          {phase1ProstheticPlan === 'Other' && phase1ProstheticPlanOther ? ` — ${phase1ProstheticPlanOther}` : ''}
                        </Text>
                      </View>
                    ) : (
                      <Text style={{ fontSize: 12, color: THEME.colors.textMuted, fontStyle: 'italic' }}>Not selected in Phase 1</Text>
                    )}
                  </View>
                  {!phase1StructuredPlan && ['student', 'supervisor', 'implant_incharge', 'administrator'].includes(String(user?.role || '').toLowerCase()) && (
                    <TouchableOpacity accessibilityRole="button"
                      onPress={() => setProsthPlanPickerOpen(true)}
                      testID="phase2-edit-prosthetic-plan"
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12, minHeight: 44, borderRadius: 8, backgroundColor: THEME.colors.purple }}
                    >
                      <Ionicons name="pencil" size={12} color={THEME.colors.textInverse} />
                      <Text style={{ color: THEME.colors.textInverse, fontSize: 12, fontWeight: '700' }}>Edit</Text>
                    </TouchableOpacity>
                  )}
                </View>

                <Text style={{ fontSize: 12, color: THEME.colors.purple, fontStyle: 'italic', marginTop: 6 }}>
                  {phase1StructuredPlan
                    ? 'Pick your Phase 2 Prosthetic Component below. The plan above was set in Phase 1 and is corrected from the Phase 1 form.'
                    : 'Pick your Phase 2 Prosthetic Component below against the same option set. You can also change the Prosthetic Plan above if it needs correcting; the change will be audit-logged.'}
                </Text>
              </View>
            )}

            {/* Prosthetic Component
                iter-310: if Phase 1 declared "Immediate Loading" in
                loading_type but the operator now picks Cover Screw or
                Healing Abutment Placed (both non-loading paths), show a
                confirmation Alert so the picker doesn't silently
                contradict the Phase-1 plan.
                iter-356: For multi-implant, non-full-arch, non-single cases
                we render ONE dropdown PER implant (so a case can have
                Implant 1 = Cover Screw, Implant 2 = Healing Abutment, etc.).
                Full-arch / single cases keep the legacy single dropdown. */}
            {!usePerImplantProsthetic ? (
              renderDropdown('Prosthetic Component', prostheticComponent, PROSTHETIC_COMPONENT_OPTIONS,
                prostheticOpen, setProstheticOpen, (next: string) => {
                  const phase1ImmediateLoading = Array.isArray(loadingType)
                    ? loadingType.includes('Immediate Loading')
                    : loadingType === 'Immediate Loading';
                  const conflicting = next === 'Cover Screw Placed' || next === 'Healing Abutment Placed';
                  if (phase1ImmediateLoading && conflicting) {
                    Alert.alert(
                      'Immediate Loading selected in Phase 1, Please check',
                      `You picked "${next}" in Phase 2, but Phase 1 plans for Immediate Loading. Confirm if this is intentional.`,
                      [
                        { text: 'Cancel', style: 'cancel' },
                        {
                          text: 'Confirm',
                          onPress: () => setProstheticComponent(next),
                          style: 'destructive',
                        },
                      ],
                    );
                    return;
                  }
                  setProstheticComponent(next);
                })
            ) : (
              <View style={{ marginTop: 8, marginBottom: 4 }} testID="per-implant-prosthetic-block">
                <Text style={{ fontSize: 14, fontWeight: '700', color: THEME.colors.text, marginBottom: 8, letterSpacing: 0.2 }}>
                  Prosthetic Component <Text style={{ color: THEME.colors.danger }}>*</Text>
                </Text>
                <Text style={{ fontSize: 12, color: THEME.colors.textMuted, fontStyle: 'italic', marginBottom: 10 }}>
                  Select per implant — a case can mix Cover Screw, Healing Abutment and Immediate Loading across sites.
                </Text>
                {implantPositions.map((pos, idx) => {
                  const val = prostheticComponents[idx] || '';
                  const isOpen = perImplantProstheticOpen === idx;
                  const setVal = (next: string) => {
                    setProstheticComponents(prev => {
                      const u = [...prev];
                      while (u.length <= idx) u.push('');
                      u[idx] = next;
                      return u;
                    });
                  };
                  const handleSelect = (next: string) => {
                    const phase1ImmediateLoading = Array.isArray(loadingType)
                      ? loadingType.includes('Immediate Loading')
                      : loadingType === 'Immediate Loading';
                    const conflicting = next === 'Cover Screw Placed' || next === 'Healing Abutment Placed';
                    setPerImplantProstheticOpen(null);
                    if (phase1ImmediateLoading && conflicting) {
                      Alert.alert(
                        'Immediate Loading selected in Phase 1, Please check',
                        `${implantDisplayLabel(implantPositions[idx])}: you picked "${next}" in Phase 2, but Phase 1 plans for Immediate Loading. Confirm if this is intentional.`,
                        [
                          { text: 'Cancel', style: 'cancel' },
                          { text: 'Confirm', onPress: () => setVal(next), style: 'destructive' },
                        ],
                      );
                      return;
                    }
                    setVal(next);
                  };
                  return (
                    <View key={idx} style={{ marginBottom: 10 }} testID={`per-implant-prosthetic-row-${idx}`}>
                      <Text style={{ fontSize: 13, fontWeight: '700', color: THEME.colors.textBody, marginBottom: 6 }}>
                        Implant {idx + 1}{pos ? ` (#${pos})` : ''}
                      </Text>
                      <TouchableOpacity accessibilityRole="button"
                        style={{
                          borderWidth: 1, borderColor: THEME.colors.primaryBorder, borderRadius: 8, paddingVertical: 12, paddingHorizontal: 12,
                          backgroundColor: THEME.colors.surface, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
                        }}
                        onPress={() => setPerImplantProstheticOpen(isOpen ? null : idx)}
                        testID={`per-implant-prosthetic-picker-${idx}`}
                        /* @ts-ignore */ data-testid={`per-implant-prosthetic-picker-${idx}`}
                      >
                        <Text style={{ color: val ? THEME.colors.text : THEME.colors.textMuted, fontSize: 14 }}>
                          {val || 'Select Prosthetic Component'}
                        </Text>
                        <Ionicons name={isOpen ? 'chevron-up' : 'chevron-down'} size={18} color={THEME.colors.textSecondary} />
                      </TouchableOpacity>
                      {isOpen && (
                        <View style={{ borderWidth: 1, borderColor: THEME.colors.primaryBorder, borderRadius: 8, marginTop: 6, backgroundColor: THEME.colors.surface, overflow: 'hidden' }}>
                          {PROSTHETIC_COMPONENT_OPTIONS.map(opt => (
                            <TouchableOpacity accessibilityRole="button"
                              key={opt}
                              style={{
                                paddingVertical: 12, paddingHorizontal: 14,
                                borderBottomWidth: 1, borderBottomColor: THEME.colors.borderLight,
                                backgroundColor: val === opt ? THEME.colors.primaryLight : THEME.colors.surface,
                              }}
                              onPress={() => handleSelect(opt)}
                              testID={`per-implant-prosthetic-${idx}-option-${opt.replace(/\s+/g, '-')}`}
                              /* @ts-ignore */ data-testid={`per-implant-prosthetic-${idx}-option-${opt.replace(/\s+/g, '-')}`}
                            >
                              <Text style={{ fontWeight: val === opt ? '700' : '500', color: THEME.colors.text, fontSize: 14 }}>{opt}</Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      )}
                    </View>
                  );
                })}
              </View>
            )}

            {/* Healing Abutment Cuff Height - per implant
                iter-138: when the Phase-1 attachment has a known manufacturer
                catalogue (e.g. Locator R-Tx ships 1-6 mm), we swap the free
                TextInput for a dropdown constrained to stocked SKUs. When no
                catalogue applies (bar-type, Other, missing), we fall back to
                the legacy numeric TextInput so bespoke cases still work.
                iter-356: In per-implant mode, only render cuff-height inputs
                for implants that selected "Healing Abutment Placed". */}
            {anyImplantHas('Healing Abutment Placed') && (() => {
              const catalogue = getCuffHeightsFor(attachmentType);
              return (
              <View style={s.torqueSection}>
                <Text style={s.torqueTitle}>Healing Abutment Cuff Height (mm)</Text>
                {catalogue && (
                  <Text style={[s.torqueTitle, { fontSize: 12, fontWeight: '600', color: THEME.colors.primary, marginTop: -4, marginBottom: 8 }]}>
                    Catalogue: {attachmentType} · {catalogue.length} SKU{catalogue.length === 1 ? '' : 's'}
                  </Text>
                )}
                {healingAbutmentCuffHeight.map((val, idx) => {
                  // iter-356: in per-implant mode, only render rows for
                  // implants that selected "Healing Abutment Placed".
                  if (usePerImplantProsthetic && effectivePcAt(idx) !== 'Healing Abutment Placed') {
                    return null;
                  }
                  return (
                  <View key={idx} style={[s.torqueRow, { flexWrap: 'wrap' }]}>
                    <View style={s.torqueLabel}>
                      <Text style={s.torqueLabelText}>
                        Implant {idx + 1}{implantPositions[idx] ? ` (#${implantPositions[idx]})` : ''}
                      </Text>
                    </View>
                    {catalogue ? (
                      <View style={{ flex: 1, minWidth: 160 }}>
                        <TouchableOpacity accessibilityRole="button"
                          style={[s.torqueInput, { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 10 }]}
                          onPress={() => setOpenCuffPicker(openCuffPicker === idx ? null : idx)}
                          testID={`healing-abutment-cuff-picker-${idx}`}
                          /* @ts-ignore */ data-testid={`healing-abutment-cuff-picker-${idx}`}
                        >
                          <Text style={{ color: val ? THEME.colors.text : THEME.colors.textMuted }}>{val || 'Select mm'}</Text>
                          <Ionicons name={openCuffPicker === idx ? 'chevron-up' : 'chevron-down'} size={16} color={THEME.colors.textSecondary} />
                        </TouchableOpacity>
                        {openCuffPicker === idx && (
                          <View style={{ borderWidth: 1, borderColor: THEME.colors.primaryBorder, borderRadius: 6, marginTop: 4, backgroundColor: THEME.colors.surface, maxHeight: 220 }}>
                            <ScrollView nestedScrollEnabled>
                              {catalogue.map(opt => (
                                <TouchableOpacity accessibilityRole="button"
                                  key={opt}
                                  style={{ paddingVertical: 10, paddingHorizontal: 12, borderBottomWidth: 1, borderBottomColor: THEME.colors.borderLight, backgroundColor: val === opt ? THEME.colors.primaryLight : THEME.colors.surface }}
                                  onPress={() => {
                                    const u = [...healingAbutmentCuffHeight]; u[idx] = opt; setHealingAbutmentCuffHeight(u);
                                    setOpenCuffPicker(null);
                                  }}
                                  testID={`healing-abutment-cuff-${idx}-option-${opt}`}
                                  /* @ts-ignore */ data-testid={`healing-abutment-cuff-${idx}-option-${opt}`}
                                >
                                  <Text style={{ fontWeight: val === opt ? '700' : '500', color: THEME.colors.text }}>{opt} mm</Text>
                                </TouchableOpacity>
                              ))}
                            </ScrollView>
                          </View>
                        )}
                      </View>
                    ) : (
                      <TextInput style={s.torqueInput} value={val}
                        onChangeText={v => { const u = [...healingAbutmentCuffHeight]; u[idx] = v; setHealingAbutmentCuffHeight(u); }}
                        keyboardType="decimal-pad" placeholder="mm" maxLength={5}
                        data-testid={`healing-abutment-cuff-${idx}`} />
                    )}
                    <Text style={s.torqueUnit}>mm</Text>
                  </View>
                  );
                })}
              </View>
            );})()}

            {/* ─── iter-139: Multi-unit Abutment question + details ───────
                Only for full-arch + Immediate Loading Phase-1 cases, when
                Prosthetic Component = Immediate Loading Done. Yes/No is unset
                by default (user must pick) and, when Yes, renders a blue-themed
                per-implant details section with Angulation (°) + Cuff Ht (mm)
                inputs. Prosthesis Type below renders after this section. */}
            {prostheticComponent === 'Immediate Loading Done'
             && (['All on 4','All on 6','All on X','Implant Overdenture'].includes(procedureType))
             && (Array.isArray(loadingType) ? loadingType.includes('Immediate Loading') : loadingType === 'Immediate Loading') && (
              <View style={s.muaSection}>
                <Text style={s.muaTitle}>Multi-unit Abutment Placed</Text>
                <View style={s.muaPillRow}>
                  <TouchableOpacity accessibilityRole="button"
                    style={[s.muaPill, multiUnitPlaced === 'yes' && s.muaPillActive]}
                    onPress={() => setMultiUnitPlaced('yes')}
                    testID="mua-placed-yes-legacy"
                    /* @ts-ignore */ data-testid="mua-placed-yes-legacy"
                  >
                    <Text style={[s.muaPillText, multiUnitPlaced === 'yes' && s.muaPillTextActive]}>Yes</Text>
                  </TouchableOpacity>
                  <TouchableOpacity accessibilityRole="button"
                    style={[s.muaPill, multiUnitPlaced === 'no' && s.muaPillActive]}
                    onPress={() => {
                      setMultiUnitPlaced('no');
                      // clear any data the user entered before flipping to No
                      setMuaAngulation(new Array(implantPositions.length || 1).fill(''));
                      setMuaCuffHeight(new Array(implantPositions.length || 1).fill(''));
                    }}
                    testID="mua-placed-no-legacy"
                    /* @ts-ignore */ data-testid="mua-placed-no-legacy"
                  >
                    <Text style={[s.muaPillText, multiUnitPlaced === 'no' && s.muaPillTextActive]}>No</Text>
                  </TouchableOpacity>
                </View>
                {multiUnitPlaced === 'yes' && (
                  <View style={{ marginTop: 12 }}>
                    <Text style={s.muaSubTitle}>Multi-unit Abutment Details</Text>
                    {implantPositions.map((pos, idx) => (
                      <View key={idx} style={s.muaToothCard}>
                        <Text style={s.muaToothHeader}>Implant {idx + 1} (#{pos})</Text>
                        <View style={s.muaParamRow}>
                          <View style={s.muaParamLabelPill}>
                            <Text style={s.muaParamLabelText}>Angulation</Text>
                          </View>
                          <TextInput
                            style={s.muaInput}
                            value={muaAngulation[idx] || ''}
                            onChangeText={v => { const u = [...muaAngulation]; u[idx] = v; setMuaAngulation(u); }}
                            keyboardType="decimal-pad" placeholder="°" maxLength={2}
                            testID={`mua-angulation-${idx}-legacy`}
                            /* @ts-ignore */ data-testid={`mua-angulation-${idx}-legacy`}
                          />
                          <Text style={s.muaUnit}>°</Text>
                        </View>
                        <View style={s.muaParamRow}>
                          <View style={s.muaParamLabelPill}>
                            <Text style={s.muaParamLabelText}>Cuff Height</Text>
                          </View>
                          <TextInput
                            style={s.muaInput}
                            value={muaCuffHeight[idx] || ''}
                            onChangeText={v => { const u = [...muaCuffHeight]; u[idx] = v; setMuaCuffHeight(u); }}
                            keyboardType="decimal-pad" placeholder="mm" maxLength={2}
                            testID={`mua-cuff-${idx}-legacy`}
                            /* @ts-ignore */ data-testid={`mua-cuff-${idx}-legacy`}
                          />
                          <Text style={s.muaUnit}>mm</Text>
                        </View>
                      </View>
                    ))}
                  </View>
                )}
              </View>
            )}

            {/* Prosthesis Type — only when Prosthetic Component === Immediate Loading Done.
                iter-Feb-2026: For pure Single Conventional Implant cases, use the
                new grouped Provisional catalogue (matches Phase 1 Type of Provisional).
                Options depend on Phase 1 procedure_type + teeth count per product spec. */}
            {anyImplantHas('Immediate Loading Done') && (() => {
              // iter-Feb-2026 / -B / -C — Group-aware provisional dropdown.
              // Uses `getEffectiveWorkflow` so overlap procedure types
              // (Immediate Implant / Sinus Lift / PET / GBR / Guided Surgery)
              // pick SC or Group A based on Phase 1's num_implants answer.
              const g = getEffectiveWorkflow(procedureType, phase1NumImplants);
              // iter-Feb-2026-D — Amber reference banner showing what was
              // planned as Type of Provisional in Phase 1. Rendered above
              // the actual "Prosthesis Type" dropdown so the surgeon can
              // easily compare intent vs what is actually delivered.
              const phase1ProvisionalRef = phase1TypeOfProvisional
                ? (phase1TypeOfProvisional === 'Other' && phase1TypeOfProvisionalOther
                    ? `Other — ${phase1TypeOfProvisionalOther}`
                    : phase1TypeOfProvisional)
                : '';
              const referenceBanner = phase1ProvisionalRef ? (
                <View
                  testID="phase2-phase1-provisional-ref"
                  style={{
                    backgroundColor: THEME.colors.goldLight,
                    borderRadius: 10,
                    padding: 12,
                    marginBottom: 12,
                    borderWidth: 1,
                    borderColor: THEME.colors.goldBorder,
                  }}>
                  <Text style={{ fontSize: 12, color: THEME.colors.brown, fontWeight: '800', letterSpacing: 0.5, marginBottom: 4 }}>
                    PHASE 1 TYPE OF PROVISIONAL (REFERENCE)
                  </Text>
                  <Text style={{ fontSize: 13, color: THEME.colors.text }}>{phase1ProvisionalRef}</Text>
                  <Text style={{ fontSize: 12, color: THEME.colors.brown, marginTop: 6, fontStyle: 'italic' }}>
                    Pre-filled below from Phase 1 — change it if a different provisional was delivered at surgery.
                  </Text>
                </View>
              ) : null;
              if (g === 'SC') {
                return (
                  <View style={s.section}>
                    {referenceBanner}
                    <Text style={s.torqueTitle}>Prosthesis Type</Text>
                    <GroupedDescDropdown
                      value={prosthesisType}
                      onChange={setProsthesisType}
                      groups={PROVISIONAL_GROUPED_OPTIONS}
                      placeholder="Select a provisional…"
                      testID="phase2-sc-provisional-dropdown"
                    />
                    {prosthesisType === 'Other' && (
                      <TextInput accessibilityLabel="Describe the prosthesis type"
                        style={[s.textArea, { marginTop: 8 }]}
                        value={prosthesisTypeOther}
                        onChangeText={setProsthesisTypeOther}
                        placeholder="Describe the prosthesis type..."
                        multiline
                        data-testid="prosthesis-type-other-input"
                      />
                    )}
                  </View>
                );
              }
              if (g === 'A' || g === 'B' || g === 'C') {
                const groups =
                  g === 'A' ? GROUP_A_PROVISIONAL_OPTIONS
                  : g === 'B' ? GROUP_B_PROVISIONAL_OPTIONS
                  : GROUP_C_PROVISIONAL_OPTIONS;
                return (
                  <View style={s.section}>
                    {referenceBanner}
                    <Text style={s.torqueTitle}>Prosthesis Type</Text>
                    <GroupedDescDropdown
                      value={prosthesisType}
                      onChange={setProsthesisType}
                      groups={groups}
                      placeholder="Select a provisional…"
                      testID={`phase2-group-${g.toLowerCase()}-provisional-dropdown`}
                    />
                    {prosthesisType === 'Other' && (
                      <TextInput accessibilityLabel="Describe the prosthesis type"
                        style={[s.textArea, { marginTop: 8 }]}
                        value={prosthesisTypeOther}
                        onChangeText={setProsthesisTypeOther}
                        placeholder="Describe the prosthesis type..."
                        multiline
                        data-testid="prosthesis-type-other-input"
                      />
                    )}
                  </View>
                );
              }
              // Overlapping modifier procedure types — Group A/B decided by teeth count.
              const OVERLAP = new Set(['Immediate Implant','Partial Extraction Therapy','Implant Placement with Guided Bone Regeneration','Guided Surgery']);
              const FULL_ARCH = new Set(['All on 4','All on 6','All on X','Implant Overdenture']);
              let options: string[] = [];
              if (FULL_ARCH.has(procedureType)) {
                options = [
                  'Full Arch Temporary Prosthesis with Multiunit Abutments and Temporary Cylinders',
                  'Temporary PMMA CAD Prosthesis with Multiunit Abutments and Temporary Cylinders',
                  'Temporary PMMA CAD Prosthesis on Ti-Base',
                ];
              } else {
                // single vs multi driven by procedureType OR teethCount for overlaps
                const isSingle = procedureType === 'Single Conventional Implant'
                  || (OVERLAP.has(procedureType) && teethCount <= 1);
                if (isSingle) {
                  options = ['PMMA Crown with Temporary Abutment', 'PMMA Crown with Ti-Base', 'Other'];
                } else {
                  options = ['PMMA Crowns with Temporary Abutment', 'PMMA Crowns with Ti-Base', 'PMMA Bridge with Temporary Abutment', 'Other'];
                }
              }
              return (
                <View style={s.section}>
                  {referenceBanner}
                  <Text style={s.torqueTitle}>Prosthesis Type</Text>
                  {renderDropdown('Select prosthesis type', prosthesisType, options,
                    prosthesisTypeOpen, setProsthesisTypeOpen, setProsthesisType)}
                  {prosthesisType === 'Other' && (
                    <TextInput accessibilityLabel="Describe the prosthesis type"
                      style={[s.textArea, { marginTop: 8 }]}
                      value={prosthesisTypeOther}
                      onChangeText={setProsthesisTypeOther}
                      placeholder="Describe the prosthesis type..."
                      multiline
                      data-testid="prosthesis-type-other-input"
                    />
                  )}
                </View>
              );
            })()}

            {anyImplantHas('Immediate Loading Done') && immediateFdis.length > 0 && (
              <TorqueSection ref={torqueRef} deferred procedureId={String(id)} context="phase2_temporary" style={{ marginHorizontal: 0, marginTop: 8 }}
                title="Provisional prosthesis screw torque" fdis={immediateFdis} insertionTorques={insertionByFdi}
                prosthesis={prosthesisType === 'Other' ? prosthesisTypeOther : prosthesisType} />
            )}

            {/* Access Channel Opening - shown when Immediate Loading Done
                iter-356: in per-implant mode, only render rows for implants
                that selected "Immediate Loading Done". */}
            {anyImplantHas('Immediate Loading Done') && implantPositions.length > 0 && (
              <View style={s.torqueSection}>
                <Text style={s.torqueTitle}>Access Channel Opening</Text>
                {implantPositions.map((pos, idx) => {
                  if (usePerImplantProsthetic && effectivePcAt(idx) !== 'Immediate Loading Done') {
                    return null;
                  }
                  const toothNum = parseInt(pos, 10) || 0;
                  const anteriorTeeth = new Set([11,12,13,21,22,23,31,32,33,41,42,43]);
                  const upperPosterior = new Set([14,15,16,17,24,25,26,27]);
                  const lowerPosterior = new Set([34,35,36,37,44,45,46,47]);
                  // iter-Jun-2026 (v13, Chunk A): Zygoma/Pterygoid Access
                  // Channel options — Buccal / Occlusal / Palatal.
                  const isZygPter = /^(ZR|ZL|PR|PL)/i.test(String(pos || ''));
                  let options: string[];
                  if (isZygPter) {
                    options = ['Buccal', 'Occlusal', 'Palatal'];
                  } else {
                    options = ['Facial'];
                    if (upperPosterior.has(toothNum) || lowerPosterior.has(toothNum)) options.push('Occlusal');
                    if (anteriorTeeth.has(toothNum)) options.push('Incisal/Cingulum');
                    if (lowerPosterior.has(toothNum)) options.push('Lingual');
                    if (upperPosterior.has(toothNum)) options.push('Palatal');
                  }
                  const selected = accessChannelOpenings[idx] || '';
                  return (
                    <View key={idx} style={{ marginBottom: 12 }}>
                      <Text style={{ fontSize: 13, fontWeight: '600', color: THEME.colors.warning, marginBottom: 6 }}>
                        {implantDisplayLabel(pos)} <Text style={{ color: THEME.colors.danger }}>*</Text>
                      </Text>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                        {options.map(opt => (
                          <TouchableOpacity accessibilityRole="button" key={opt}
                            style={[s.chip, selected === opt && s.chipActive]}
                            onPress={() => {
                              const updated = [...accessChannelOpenings];
                              updated[idx] = opt;
                              setAccessChannelOpenings(updated);
                            }}>
                            <Text style={[s.chipText, selected === opt && s.chipTextActive]}>{opt}</Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    </View>
                  );
                })}
              </View>
            )}

            {/* Suturing */}
            <View style={s.field}>
              <Text style={[s.label, { fontSize: 15, fontWeight: '700', color: THEME.colors.text }]}>Suturing</Text>
              <View style={s.switchRow}>
                <Text style={s.switchLabel}>Sutures Placed</Text>
                <Switch value={suturesPlaced} onValueChange={setSuturesPlaced}
                  trackColor={{ false: THEME.colors.borderStrong, true: THEME.colors.success }} thumbColor={suturesPlaced ? THEME.colors.success : THEME.colors.background} />
              </View>
              <View style={[s.switchRow, { marginTop: 8 }]}>
                <Text style={s.switchLabel}>Hemostasis Achieved</Text>
                <Switch value={hemostasisAchieved} onValueChange={setHemostasisAchieved}
                  trackColor={{ false: THEME.colors.borderStrong, true: THEME.colors.success }} thumbColor={hemostasisAchieved ? THEME.colors.success : THEME.colors.background} />
              </View>
            </View>
          </View>

          {/* ── Post Surgical Radiograph(s) ── */}
          {/* iter-Jun-2026 (v13, Chunk F, Ask 2): section title reflects
              which modalities are required. Pure Zygoma/Pterygoid cases
              show only "Post Surgical Radiographs - OPG"; mixed cases
              show OPG (for Zygoma/Pterygoid implants) + IOPA (only for
              Conventional implants, labelled by FDI tooth number). */}
          <View style={s.section} onLayout={onStepLayout(2)}>
            <View style={s.sectionHeader}>
              <Ionicons name="images-outline" size={20} color={THEME.colors.primary} />
              <Text accessibilityRole="header" style={s.sectionTitle}>
                {needsOpg && !needsIopa
                  ? 'Post Surgical Radiographs - OPG'
                  : !needsOpg && needsIopa
                    ? (isSingleImplant ? 'Post Surgical Radiograph - IOPA' : 'Post Surgical Radiographs - IOPA')
                    : (isSingleImplant ? 'Post Surgical Radiograph' : 'Post Surgical Radiographs')}
              </Text>
            </View>

            {/* IOPA upload slots — Conventional implants only */}
            {needsIopa && (
              <View style={s.uploadSection}>
                <Text style={s.uploadTitle}>
                  {needsOpg ? 'Post Surgical Radiograph - IOPA (Conventional Implants)' : 'Upload IOPA Radiograph'}
                </Text>
                {Array.from({ length: totalIopaSlots }).map((_, idx) => {
                const baseCount = iopaFiles.length;
                const isExtra = idx >= baseCount;
                const file = isExtra ? null : iopaFiles[idx];
                const label = getIopaLabel(idx);
                const baseUrl = api.defaults.baseURL || '';
                return (
                  <View key={idx} style={s.torqueRow} data-testid={`iopa-slot-${idx}`}>
                    <View style={[s.uploadLabel, { flex: 1.5 }]}>
                      <Text style={s.uploadLabelText}>{label}</Text>
                    </View>
                    <View style={{ flex: 2, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      {file ? (
                        <>
                          {file.filename.match(/\.(png|jpg|jpeg)$/i) ? (
                            <Image
                              source={{ uri: `${baseUrl}/uploads/${file.filename}?token=${authToken}` }}
                              style={{ width: 40, height: 40, borderRadius: 6 }}
                              resizeMode="cover"
                            />
                          ) : (
                            <Ionicons name="document-attach" size={24} color={THEME.colors.success} />
                          )}
                          <TouchableOpacity accessibilityRole="button"
                            style={{ backgroundColor: THEME.colors.success, borderRadius: 8, paddingVertical: 6, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 4, flex: 1 }}
                            onPress={() => Linking.openURL(`${baseUrl}/uploads/${file.filename}?token=${authToken}`).catch(() => notify('Error', 'Could not open file'))}
                            data-testid={`view-iopa-${idx}`}
                          >
                            <Text style={{ color: THEME.colors.textInverse, fontSize: 12, fontWeight: '700' }} numberOfLines={1}>View IOPA</Text>
                          </TouchableOpacity>
                          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Clear" onPress={() => { const u = [...iopaFiles]; u[idx] = null; setIopaFiles(u); }} data-testid={`remove-iopa-${idx}`}>
                            <Ionicons name="close-circle" size={22} color={THEME.colors.danger} />
                          </TouchableOpacity>
                        </>
                      ) : (
                        <TouchableOpacity accessibilityRole="button"
                          style={{ backgroundColor: THEME.colors.primary, borderRadius: 8, paddingVertical: 8, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 4, flex: 1, justifyContent: 'center' }}
                          onPress={() => pickIopaFile(idx)} disabled={uploadingIdx === idx}
                          data-testid={`upload-iopa-${idx}`}
                        >
                          {uploadingIdx === idx ? (
                            <ActivityIndicator color={THEME.colors.textInverse} size="small" />
                          ) : (
                            <>
                              <Ionicons name="cloud-upload" size={16} color={THEME.colors.textInverse} />
                              <Text style={{ color: THEME.colors.textInverse, fontSize: 12, fontWeight: '600' }}>Upload IOPA</Text>
                            </>
                          )}
                        </TouchableOpacity>
                      )}
                      {/* +/- buttons for extra rows (All on X) */}
                      {isExtra && (
                        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Remove" onPress={() => removeExtraIopa(idx)} data-testid={`remove-extra-iopa-${idx}`}>
                          <Ionicons name="remove-circle" size={26} color={THEME.colors.danger} />
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>
                );
              })}
              {/* Add extra IOPA button for All on X */}
              {(procedureType === 'All on X' || procedureType === 'Implant Overdenture') && (
                <TouchableOpacity accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 10 }}
                  onPress={addExtraIopa} data-testid="add-extra-iopa-btn">
                  <Ionicons name="add-circle" size={26} color={THEME.colors.success} />
                  <Text style={{ color: THEME.colors.success, fontWeight: '700', fontSize: 14 }}>Add IOPA Radiograph</Text>
                </TouchableOpacity>
              )}
              </View>
            )}

            {/* OPG upload — full-arch OR any Zygoma/Pterygoid case (Ask 2). */}
            {needsOpg && (
              <View style={[s.uploadSection, { marginTop: 12 }]}>
                <Text style={s.uploadTitle}>
                  {needsIopa
                    ? 'Post Surgical Radiographs - OPG (Zygoma / Pterygoid Implants)'
                    : 'Upload OPG'}
                </Text>
                <View style={{ paddingHorizontal: 12, paddingBottom: 12 }}>
                  {opgFile ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      {opgFile.filename.match(/\.(png|jpg|jpeg)$/i) ? (
                        <Image
                          source={{ uri: `${(api.defaults.baseURL || '')}/uploads/${opgFile.filename}?token=${authToken}` }}
                          style={{ width: 50, height: 50, borderRadius: 8 }}
                          resizeMode="cover"
                        />
                      ) : (
                        <Ionicons name="document-attach" size={28} color={THEME.colors.success} />
                      )}
                      <TouchableOpacity accessibilityRole="button"
                        style={{ backgroundColor: THEME.colors.success, borderRadius: 8, paddingVertical: 10, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1, justifyContent: 'center' }}
                        onPress={() => Linking.openURL(`${(api.defaults.baseURL || '')}/uploads/${opgFile.filename}?token=${authToken}`).catch(() => notify('Error', 'Could not open file'))}
                        data-testid="view-opg-btn"
                      >
                        <Ionicons name="document-attach" size={18} color={THEME.colors.textInverse} />
                        <Text style={{ color: THEME.colors.textInverse, fontSize: 14, fontWeight: '700' }}>View OPG</Text>
                      </TouchableOpacity>
                      <TouchableOpacity accessibilityRole="button" accessibilityLabel="Clear" onPress={() => setOpgFile(null)} data-testid="remove-opg-btn">
                        <Ionicons name="close-circle" size={24} color={THEME.colors.danger} />
                      </TouchableOpacity>
                    </View>
                  ) : (
                    <TouchableOpacity accessibilityRole="button"
                      style={{ backgroundColor: THEME.colors.primary, borderRadius: 10, paddingVertical: 12, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}
                      onPress={pickOpgFile} disabled={opgUploading}
                      data-testid="upload-opg-btn"
                    >
                      {opgUploading ? (
                        <ActivityIndicator color={THEME.colors.textInverse} size="small" />
                      ) : (
                        <>
                          <Ionicons name="cloud-upload" size={18} color={THEME.colors.textInverse} />
                          <Text style={{ color: THEME.colors.textInverse, fontSize: 14, fontWeight: '700' }}>Upload OPG</Text>
                        </>
                      )}
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            )}
          </View>

          {/* ── Post-Operative Checklist ── */}
          <View style={s.section} onLayout={onStepLayout(3)}>
            <View style={s.sectionHeader}>
              <Ionicons name="bandage-outline" size={20} color={THEME.colors.purple} />
              <Text accessibilityRole="header" style={s.sectionTitle}>Post-Operative Checklist <Text style={{ color: THEME.colors.danger }}>*</Text></Text>
            </View>
            {[
              { id: 'post_op_radiograph', label: 'Post-operative Radiograph Made' },
              { id: 'post_op_instructions', label: 'Post-operative Instructions Given to Patient' },
              { id: 'medications_prescribed', label: 'Medications Prescribed' },
            ].map(item => (
              <View key={item.id} style={s.checkRow}>
                <Text style={[s.checkLabel, { flex: 1 }]}>{item.label}</Text>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  {['Yes', 'No'].map(opt => (
                    <TouchableOpacity accessibilityRole="button" key={opt}
                      style={[s.ynBtn, postOpChecklist[item.id] === true && opt === 'Yes' && s.ynYes, postOpChecklist[item.id] === false && opt === 'No' && s.ynNo]}
                      onPress={() => togglePostOp(item.id, opt === 'Yes')}>
                      <Text style={[s.ynText, (postOpChecklist[item.id] === true && opt === 'Yes') || (postOpChecklist[item.id] === false && opt === 'No') ? s.ynTextActive : {}]}>{opt}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            ))}
          </View>

          {/* ── Prescription (Rx) — optional, submitted & approved with Phase 2 ── */}
          {procedure && (
            <View style={{ paddingHorizontal: 16 }}>
              <PrescriptionEditor procedure={procedure} onChanged={loadImplantPlan} onStateChange={setRxState} />
            </View>
          )}

          {/* ── Notes ── */}
          <View style={s.section} onLayout={onStepLayout(4)}>
            <View style={s.sectionHeader}>
              <Ionicons name="document-text-outline" size={20} color={THEME.colors.teal} />
              <Text accessibilityRole="header" style={s.sectionTitle}>Notes</Text>
            </View>
            <View style={s.field}>
              <Text style={s.label}>Post-surgical Notes by {notesLabel}</Text>
              <TextInput accessibilityLabel="Observations, complications, post-surgical notes" style={[s.input, s.textArea]} value={studentNotes} onChangeText={setStudentNotes}
                placeholder="Observations, complications, post-surgical notes..." multiline numberOfLines={4}
                data-testid="phase2-student-notes" />
            </View>
            {user?.role !== 'implant_incharge' && (
              <Text style={s.helperText} testID="phase2-approval-helper">
                {user?.role === 'supervisor'
                  ? term('Implant In-Charge remark will be added during approval.')
                  : term('Supervisor and In-Charge remarks will be added during approval.')}
              </Text>
            )}
          </View>

          {/* ── Submit Button ── */}
          {doneCompleted ? (
            <View style={{ padding: 16, paddingBottom: 32, alignItems: 'center' }} testID="phase2-done-success">
              <View style={{ paddingHorizontal: 28, paddingVertical: 12, borderRadius: 999, backgroundColor: THEME.colors.successLight, borderWidth: 1.5, borderColor: THEME.colors.success, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Ionicons name="checkmark-circle" size={20} color={THEME.colors.successDark} />
                <Text style={{ fontSize: 15, fontWeight: '800', color: THEME.colors.successDark, letterSpacing: 0.5 }}>Approved</Text>
              </View>
              <TouchableOpacity accessibilityRole="button" onPress={() => router.replace(`/procedures/${id}`)} style={{ marginTop: 14 }} testID="phase2-view-case-link">
                <Text style={{ color: THEME.colors.primary, fontWeight: '600', fontSize: 14, textDecorationLine: 'underline' }}>View Case</Text>
              </TouchableOpacity>
            </View>
          ) : (
          <View style={{ padding: 16, paddingBottom: 32 }}>
            {/* iter-259: visually disable the submit button until all 4
                required sections are complete (Pre-Op, Surgery,
                Radiographs, Post-Op). Notes is optional. Button stays
                tappable so the user gets the explanatory Alert listing
                what's still missing — never silently inert. */}
            {(() => {
              const canSubmit = [0, 1, 2, 3].every(i => stepDone[i]);
              const incompleteCount = [0, 1, 2, 3].filter(i => !stepDone[i]).length;
              const isInchargeSelf = (user?.role === 'implant_incharge' && createdByRole === 'implant_incharge' && user?.id === createdById);
              return (
                <>
                  {/* Patient Photograph section — end of the phase form, just above the date. */}
                  <PatientPhotographSection procedureId={String(id)} phase={2} embedded initiallyOpen />
                  {/* iter-332: actual surgery date — defaults to today,
                      editable to back-date if it slipped from the planned
                      procedure_date. */}
                  <DoneDatePicker
                    label="Actual Surgery Date (Phase 2)"
                    value={phase2ActualDoneDate}
                    onChange={setPhase2ActualDoneDate}
                    testID="phase2-actual-done-date"
                    helperText="When did the surgery actually happen? Defaults to today; back-date up to 30 days if it slipped from the planned date."
                  />
                  {/* UI/UX plan item 9: what is still missing, by section */}
                  <MissingItemsPanel
                    groups={[0, 1, 2, 3].map((i) => ({
                      section: PHASE2_STEP_LABELS[i],
                      items: stepMissing[i] || [],
                      onGo: i === 0 || isPreopUnlocked ? () => jumpToStep(i) : undefined,
                    }))}
                  />
                  <TouchableOpacity accessibilityRole="button"
                    style={[s.submitBtn, loading && { opacity: 0.6 }, !canSubmit && { backgroundColor: THEME.colors.iconMuted }]}
                    onPress={handleSubmit}
                    disabled={loading}
                    data-testid="phase2-submit-btn"
                  >
                    {loading ? <ActivityIndicator color={THEME.colors.textInverse} /> : (
                      <>
                        <Ionicons name={canSubmit ? 'checkmark-circle' : 'lock-closed'} size={22} color={THEME.colors.textInverse} />
                        <Text style={s.submitText}>{isInchargeSelf ? 'Done' : 'Submit Phase 2 for Approval'}</Text>
                      </>
                    )}
                  </TouchableOpacity>
                  {!canSubmit && !loading && (
                    <Text style={{ marginTop: 8, textAlign: 'center', color: THEME.colors.textMuted, fontSize: 12, fontWeight: '600' }}>
                      {incompleteCount} section{incompleteCount > 1 ? 's' : ''} still incomplete — tap to see what's missing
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
    {/* iter-252: clinical-protocol info popover for Phase 2 Pre-Op Checklist */}
    <Modal
      visible={!!activeTooltip}
      transparent
      animationType="fade"
      onRequestClose={() => setActiveTooltip(null)}
    >
<ToastHost />
      <TouchableOpacity accessible={false}
        activeOpacity={1}
        style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center', padding: 24 }}
        onPress={() => setActiveTooltip(null)}
      >
        <TouchableOpacity accessible={false} activeOpacity={1} onPress={() => { /* swallow taps */ }}
          style={{ backgroundColor: THEME.colors.surface, borderRadius: 16, padding: 20, maxWidth: 480, width: '100%' }}
          testID="phase2-info-modal"
        >
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 12 }}>
            <Ionicons name="information-circle" size={22} color={THEME.colors.primary} style={{ marginTop: 2 }} />
            <Text style={{ flex: 1, fontSize: 16, fontWeight: '700', color: THEME.colors.primaryDark, lineHeight: 22 }}>
              {activeTooltip?.label}
            </Text>
          </View>
          <Text style={{ fontSize: 14, color: THEME.colors.textBody, lineHeight: 21 }}>
            {activeTooltip?.tooltip}
          </Text>
          <TouchableOpacity accessibilityRole="button"
            onPress={() => setActiveTooltip(null)}
            style={{ marginTop: 16, alignSelf: 'flex-end', paddingHorizontal: 18, paddingVertical: 9, backgroundColor: THEME.colors.primary, borderRadius: 8 }}
            testID="phase2-info-close"
          >
            <Text style={{ color: THEME.colors.textInverse, fontSize: 14, fontWeight: '700' }}>Got it</Text>
          </TouchableOpacity>
        </TouchableOpacity>
      </TouchableOpacity>
    </Modal>

    {/* iter-Jun-2026 (v13, Chunk C): Phase-2 Prosthetic Plan editor modal.
        Options are derived from Phase 1 procedure type + loading + num_implants
        via getProstheticOptions(). Selection triggers a confirm dialog then
        PATCHes the case with an audit-log entry (see backend endpoint
        PATCH /api/procedures/{id}/prosthetic-plan). */}
    <Modal
      visible={prosthPlanPickerOpen}
      transparent
      animationType="fade"
      onRequestClose={() => setProsthPlanPickerOpen(false)}
    >
<ToastHost />
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center', padding: 20 }}>
        <View style={{ backgroundColor: THEME.colors.surface, borderRadius: 14, padding: 16, maxHeight: '85%' }} testID="phase2-prosthetic-plan-modal">
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 }}>
            <Ionicons name="build" size={18} color={THEME.colors.purple} />
            <Text style={{ fontSize: 15, fontWeight: '800', color: THEME.colors.purple, flex: 1 }}>Change Prosthetic Plan</Text>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close" onPress={() => setProsthPlanPickerOpen(false)} testID="phase2-prosthetic-plan-close">
              <Ionicons name="close" size={22} color={THEME.colors.textMuted} />
            </TouchableOpacity>
          </View>
          <Text style={{ fontSize: 12, color: THEME.colors.purple, fontStyle: 'italic', marginBottom: 10 }}>
            Options auto-derived from the Phase 1 Procedure Type
            {procedureType ? ` (${procedureType})` : ''}
            {loadingType && loadingType.length ? ` + Loading (${loadingType.join(', ')})` : ''}
            {PROCEDURES_WITH_NUM_IMPLANTS_QUESTION.has(procedureType) && phase1NumImplants ? ` + Number of Implants (${phase1NumImplants})` : ''}
            . Change will overwrite Phase 1 and be audit-logged.
          </Text>
          <ScrollView style={{ maxHeight: 380 }}>
            {(() => {
              const opts: string[] = getProstheticOptions(procedureType, loadingType || [], phase1NumImplants || '') || [];
              if (opts.length === 0) {
                return <Text style={{ fontSize: 12, color: THEME.colors.textMuted, fontStyle: 'italic', padding: 12 }}>No options available for the current Phase 1 selections. Please set Procedure Type / Number of Implants in Phase 1 first.</Text>;
              }
              return opts.map((opt) => {
                const isSelected = opt === phase1ProstheticPlan;
                return (
                  <TouchableOpacity accessibilityRole="radio" accessibilityState={{ checked: !!(isSelected) }}
                    key={opt}
                    style={{
                      paddingHorizontal: 12, paddingVertical: 10, borderRadius: 8,
                      borderWidth: 1, borderColor: isSelected ? THEME.colors.purple : THEME.colors.purpleBorder,
                      backgroundColor: isSelected ? THEME.colors.purpleLight : THEME.colors.surface,
                      marginBottom: 6, flexDirection: 'row', alignItems: 'center', gap: 8,
                    }}
                    testID={`phase2-prosthetic-plan-option-${opt.replace(/\s+/g, '-').toLowerCase()}`}
                    disabled={prosthPlanSaving}
                    onPress={async () => {
                      if (opt === phase1ProstheticPlan) { setProsthPlanPickerOpen(false); return; }
                      const proceed = async () => {
                        setProsthPlanSaving(true);
                        try {
                          const res = await api.patch(`/procedures/${id}/prosthetic-plan`, {
                            prosthetic_plan: opt,
                            prosthetic_plan_other: opt === 'Other' ? phase1ProstheticPlanOther : '',
                          });
                          setPhase1ProstheticPlan(res.data?.prosthetic_plan || opt);
                          if (opt !== 'Other') setPhase1ProstheticPlanOther('');
                          setProsthPlanPickerOpen(false);
                          notify('Updated', 'Prosthetic Plan updated. Change has been logged.');
                        } catch (e: any) {
                          notify('Failed', e?.response?.data?.detail || e?.message || 'Unable to update Prosthetic Plan');
                        } finally {
                          setProsthPlanSaving(false);
                        }
                      };
                      Alert.alert(
                        'Change Prosthetic Plan?',
                        `Replace “${phase1ProstheticPlan || '—'}” with “${opt}”? This overrides Phase 1 and is logged in the audit trail.`,
                        [
                          { text: 'Cancel', style: 'cancel' },
                          { text: 'Change', onPress: proceed, style: 'destructive' },
                        ],
                      );
                    }}
                  >
                    <Ionicons name={isSelected ? 'radio-button-on' : 'radio-button-off'} size={16} color={isSelected ? THEME.colors.purple : THEME.colors.purple} />
                    <Text style={{ flex: 1, fontSize: 13, color: THEME.colors.textBody, fontWeight: isSelected ? '700' : '500' }}>{opt}</Text>
                  </TouchableOpacity>
                );
              });
            })()}
          </ScrollView>
          {prosthPlanSaving && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 }}>
              <ActivityIndicator size="small" color={THEME.colors.purple} />
              <Text style={{ fontSize: 12, color: THEME.colors.purple }}>Saving…</Text>
            </View>
          )}
        </View>
      </View>
    </Modal>
    </>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: THEME.colors.background },
  scroll: { paddingBottom: 32 },
  pageTitle: { fontSize: 20, fontWeight: '700', color: THEME.colors.primaryDark, textAlign: 'center', paddingVertical: 16, letterSpacing: 0.3 },
  section: { backgroundColor: THEME.colors.surface, marginHorizontal: 16, marginBottom: 16, borderRadius: 16, padding: 18, borderWidth: 1, borderColor: THEME.colors.border, shadowColor: THEME.colors.primary, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.06, shadowRadius: 8, elevation: 3 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 14 },
  sectionTitle: { fontSize: 16, fontWeight: '700', color: THEME.colors.primary, letterSpacing: 0.3 },
  field: { marginBottom: 14 },
  label: { fontSize: 13, fontWeight: '600', color: THEME.colors.primary, marginBottom: 6, letterSpacing: 0.2 },
  input: { borderWidth: 1.5, borderColor: THEME.colors.borderStrong, borderRadius: 10, padding: 12, fontSize: 14, backgroundColor: THEME.colors.surfaceSubtle, minHeight: 44 },
  textArea: { minHeight: 100, textAlignVertical: 'top' },
  helperText: { fontSize: 12, color: THEME.colors.textMuted, fontStyle: 'italic', marginTop: 4 },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: THEME.colors.borderLight },
  checkLabel: { flex: 1, fontSize: 14, color: THEME.colors.text, lineHeight: 20 },
  switchRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 4 },
  switchLabel: { fontSize: 14, color: THEME.colors.text },
  chip: { paddingHorizontal: 20, paddingVertical: 10, borderRadius: 12, borderWidth: 1.5, borderColor: THEME.colors.borderStrong, backgroundColor: THEME.colors.surfaceSubtle },
  chipActive: { borderColor: THEME.colors.primary, backgroundColor: THEME.colors.primaryLight },
  chipText: { fontSize: 14, color: THEME.colors.textSecondary, fontWeight: '600' },
  chipTextActive: { color: THEME.colors.primary },
  dropdown: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderWidth: 1.5, borderColor: THEME.colors.borderStrong, borderRadius: 10, padding: 12, backgroundColor: THEME.colors.surfaceSubtle },
  dropdownText: { fontSize: 14, color: THEME.colors.text, flex: 1 },
  ddList: { maxHeight: 200, borderWidth: 1.5, borderColor: THEME.colors.borderStrong, borderRadius: 10, marginTop: 4, backgroundColor: THEME.colors.surface, shadowColor: THEME.colors.black, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.08, shadowRadius: 6, elevation: 3 },
  ddItem: { padding: 12, borderBottomWidth: 1, borderBottomColor: THEME.colors.borderLight },
  ddItemActive: { backgroundColor: THEME.colors.primaryLight },
  ddItemText: { fontSize: 14, color: THEME.colors.text },
  torqueSection: { backgroundColor: THEME.colors.goldLight, borderRadius: 14, padding: 16, marginBottom: 14, borderWidth: 1.5, borderColor: THEME.colors.goldBorder, shadowColor: THEME.colors.warning, shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.08, shadowRadius: 4, elevation: 2 },
  torqueTitle: { fontSize: 15, fontWeight: '700', color: THEME.colors.warning, marginBottom: 12, letterSpacing: 0.3 },
  torqueRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 },
  traceSection: { backgroundColor: THEME.colors.tealLight, borderRadius: 14, padding: 14, marginBottom: 16 },
  traceTitle: { fontSize: 15, fontWeight: '700', color: THEME.colors.teal },
  traceHint: { fontSize: 12, color: THEME.colors.textSecondary, marginBottom: 10 },
  traceRow: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: THEME.colors.surface, borderRadius: 10, padding: 10, marginBottom: 8 },
  traceLabel: { fontSize: 13, fontWeight: '600', color: THEME.colors.text },
  traceMeta: { fontSize: 12, color: THEME.colors.textBody, marginTop: 2 },
  traceMissing: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 2, fontStyle: 'italic' },
  traceBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: THEME.colors.teal, borderRadius: 10, paddingHorizontal: 12, minHeight: 40, justifyContent: 'center' },
  traceBtnDone: { backgroundColor: THEME.colors.successLight, borderWidth: 1, borderColor: THEME.colors.successBorder },
  traceBtnText: { color: THEME.colors.textInverse, fontWeight: '700', fontSize: 13 },
  traceBtnTextDone: { color: THEME.colors.success },
  torqueLabel: { flex: 1, backgroundColor: THEME.colors.warningLight, padding: 10, borderRadius: 10 },
  torqueLabelText: { fontSize: 13, fontWeight: '600', color: THEME.colors.warning },
  torqueInput: { width: 80, borderWidth: 2, borderColor: THEME.colors.warning, borderRadius: 12, padding: 10, fontSize: 18, fontWeight: '700', textAlign: 'center', backgroundColor: THEME.colors.surface },
  torqueUnit: { fontSize: 13, fontWeight: '600', color: THEME.colors.textMuted },
  uploadSection: { backgroundColor: THEME.colors.primaryLight, borderRadius: 14, padding: 16, marginBottom: 14, borderWidth: 1.5, borderColor: THEME.colors.primaryMuted, shadowColor: THEME.colors.primary, shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.08, shadowRadius: 4, elevation: 2 },
  uploadTitle: { fontSize: 15, fontWeight: '700', color: THEME.colors.primary, marginBottom: 12, letterSpacing: 0.3 },
  uploadLabel: { flex: 1, backgroundColor: THEME.colors.primaryBorder, padding: 10, borderRadius: 10 },
  uploadLabelText: { fontSize: 13, fontWeight: '600', color: THEME.colors.primaryDark },
  submitBtn: { flexDirection: 'row', backgroundColor: THEME.colors.success, borderRadius: 14, padding: 16, alignItems: 'center', justifyContent: 'center', gap: 8, shadowColor: THEME.colors.success, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.25, shadowRadius: 10, elevation: 5 },
  submitText: { color: THEME.colors.textInverse, fontSize: 16, fontWeight: '700', letterSpacing: 0.5 },
  toggleBtn: { paddingHorizontal: 24, paddingVertical: 10, borderRadius: 12, borderWidth: 1.5, borderColor: THEME.colors.borderStrong, backgroundColor: THEME.colors.surfaceSubtle },
  toggleBtnActive: { borderColor: THEME.colors.primary, backgroundColor: THEME.colors.primaryLight },
  toggleBtnText: { fontSize: 14, color: THEME.colors.textSecondary, fontWeight: '600' },
  toggleBtnTextActive: { color: THEME.colors.primary },
  ynBtn: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 8, borderWidth: 1.5, borderColor: THEME.colors.borderStrong, backgroundColor: THEME.colors.surfaceSubtle, minWidth: 50, alignItems: 'center' },
  ynYes: { borderColor: THEME.colors.success, backgroundColor: THEME.colors.success },
  ynNo: { borderColor: THEME.colors.danger, backgroundColor: THEME.colors.danger },
  ynText: { fontSize: 13, color: THEME.colors.textSecondary, fontWeight: '600' },
  ynTextActive: { color: THEME.colors.textInverse },
  // iter-141: Multi-unit Abutment (blue theme — redesigned for clean alignment)
  muaSection: { backgroundColor: THEME.colors.primaryLight, borderColor: THEME.colors.primaryBorder, borderWidth: 1.5, borderRadius: 14, padding: 16, marginBottom: 14, shadowColor: THEME.colors.primary, shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.08, shadowRadius: 4, elevation: 2 },
  muaTitle: { fontSize: 15, fontWeight: '700', color: THEME.colors.primary, marginBottom: 12, letterSpacing: 0.3 },
  muaSubTitle: { fontSize: 13, fontWeight: '700', color: THEME.colors.primaryDark, marginBottom: 10, letterSpacing: 0.2 },
  muaPillRow: { flexDirection: 'row', gap: 10 },
  muaPill: { flex: 1, paddingVertical: 10, paddingHorizontal: 18, borderRadius: 999, borderWidth: 1.5, borderColor: THEME.colors.primaryBorder, backgroundColor: THEME.colors.surface, alignItems: 'center' },
  muaPillActive: { borderColor: THEME.colors.primary, backgroundColor: THEME.colors.primary },
  muaPillText: { fontSize: 14, fontWeight: '700', color: THEME.colors.primary, letterSpacing: 0.3 },
  muaPillTextActive: { color: THEME.colors.textInverse },
  // Per-tooth card: white card holding "Implant N (#pos)" header + 2 stacked
  // param rows. Mirrors the Torque section structure (label-pill left, input right).
  muaToothCard: { backgroundColor: THEME.colors.surface, borderColor: THEME.colors.primaryBorder, borderWidth: 1, borderRadius: 10, paddingVertical: 10, paddingHorizontal: 12, marginBottom: 10 },
  muaToothHeader: { fontSize: 14, fontWeight: '700', color: THEME.colors.primaryDark, marginBottom: 8, letterSpacing: 0.3 },
  muaParamRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 },
  muaParamLabelPill: { flex: 1, backgroundColor: THEME.colors.primaryLight, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 10 },
  muaParamLabelText: { fontSize: 13, fontWeight: '600', color: THEME.colors.primaryDark },
  muaInput: { width: 80, borderWidth: 2, borderColor: THEME.colors.primary, borderRadius: 12, padding: 10, fontSize: 18, fontWeight: '700', textAlign: 'center', backgroundColor: THEME.colors.surface, color: THEME.colors.primaryDark },
  muaUnit: { fontSize: 13, fontWeight: '600', color: THEME.colors.textMuted, minWidth: 30 },
  // iter-247: sticky 5-step progress strip styles — mirror the existing
  // Phase 1 strip in (tabs)/new-procedure.tsx for visual consistency.
  progressBar: { backgroundColor: THEME.colors.surface, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: THEME.colors.borderLight, shadowColor: THEME.colors.black, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.04, shadowRadius: 6, elevation: 2 },
  progressLabel: { fontSize: 12, fontWeight: '700', color: THEME.colors.primary, letterSpacing: 0.3, flex: 1, marginRight: 8 },
  progressCount: { fontSize: 12, fontWeight: '700', color: THEME.colors.primary },
  progressTrack: { height: 4, backgroundColor: THEME.colors.primaryLight, borderRadius: 2, marginTop: 6, overflow: 'hidden' },
  progressFill: { height: 4, backgroundColor: THEME.colors.primary, borderRadius: 2 },
  stepPillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 10 },
  stepPill: { flexGrow: 1, flexBasis: 0, minWidth: 64, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: THEME.colors.borderStrong, backgroundColor: THEME.colors.surfaceSubtle },
  stepPillActive: { backgroundColor: THEME.colors.primary, borderColor: THEME.colors.primary },
  stepPillDone: { backgroundColor: THEME.colors.successLight, borderColor: THEME.colors.successBorder },
  stepPillLocked: { backgroundColor: THEME.colors.surfaceMuted, borderColor: THEME.colors.borderStrong, opacity: 0.55 },
  stepPillNum: { fontSize: 11, fontWeight: '700', color: THEME.colors.textBody, marginRight: 4, lineHeight: 13 },
  stepPillText: { fontSize: 11, fontWeight: '600', color: THEME.colors.textBody, letterSpacing: 0.1, lineHeight: 13, flexShrink: 1 },
  stepPillTextActive: { color: THEME.colors.textInverse },
  stepPillTextDone: { color: THEME.colors.success },
  stepPillTextLocked: { color: THEME.colors.textMuted },
});

// iter-Jun-2026 (v11): Multiunit Abutment (MUA) Details — cyan/light-blue
// palette, distinct from Torque Achieved (blue). Applies to every
// implant procedure type in Phase 2 Step 2 → Surgical Procedure.
const muaStyles = StyleSheet.create({
  section: {
    marginTop: 10,
    padding: 10,
    borderRadius: 10,
    backgroundColor: THEME.colors.primaryLight,
    borderWidth: 1,
    borderColor: THEME.colors.primary,
  },
  title: {
    fontSize: 13,
    fontWeight: '800',
    color: THEME.colors.primaryDark,
    marginBottom: 8,
    letterSpacing: 0.3,
  },
  // iter-Jun-2026 (v12): 4-column responsive table layout for MUA details.
  tableHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    paddingHorizontal: 4,
    borderBottomWidth: 2,
    borderBottomColor: THEME.colors.primary,
    marginBottom: 4,
  },
  thText: {
    fontSize: 12,
    fontWeight: '800',
    color: THEME.colors.primaryDark,
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    paddingHorizontal: 4,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.primaryBorder,
    minHeight: 44,
  },
  colImplant: { flex: 1.9, paddingRight: 4, minWidth: 0, overflow: 'hidden' },
  colYesNo:   { flex: 1.6, paddingHorizontal: 2, minWidth: 0 },
  colCuff:    { flex: 1.2, paddingHorizontal: 2, minWidth: 0 },
  colAng:     { flex: 1.4, paddingLeft: 2, minWidth: 0 },
  rowLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: THEME.colors.primaryDark,
  },
  yesNoRow: { flexDirection: 'row', gap: 3 },
  miniChip: {
    paddingHorizontal: 6,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: THEME.colors.primary,
    backgroundColor: THEME.colors.surface,
    minWidth: 26,
    alignItems: 'center',
  },
  miniChipOn: { backgroundColor: THEME.colors.primary, borderColor: THEME.colors.primary },
  miniChipText: { fontSize: 11, fontWeight: '700', color: THEME.colors.primaryDark },
  miniChipTextOn: { color: THEME.colors.textInverse },
  cellInput: {
    backgroundColor: THEME.colors.surface,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: THEME.colors.primary,
    paddingHorizontal: 4,
    paddingVertical: 6,
    fontSize: 12,
    color: THEME.colors.primaryDark,
    textAlign: 'center',
    flex: 1,
    minWidth: 0,
    width: '100%',
  },
  cellDisabled: {
    backgroundColor: THEME.colors.surfaceMuted,
    borderColor: THEME.colors.borderStrong,
  },
  angInputWrap: { flexDirection: 'row', alignItems: 'center', flex: 1, minWidth: 0 },
  angInput: { flex: 1, minWidth: 0 },
  angSuffix: { fontSize: 12, fontWeight: '700', color: THEME.colors.primaryDark, marginLeft: 2 },
});
