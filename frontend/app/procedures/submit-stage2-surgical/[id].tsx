import { appRole, term } from '@/utils/clinic';
import { THEME } from '@/constants/theme';
import React, { useState, useEffect, useRef } from "react";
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
  Modal,
} from "react-native";
import { TouchableOpacity } from "@/components/Touchable";
import ScrollView from "@/components/KeyboardAwareScrollView";
import { IntraoralPhotoSlots, emptyIntraoralSlots, slotsFromSaved, photosPayload } from '@/components/IntraoralPhotosSection';
import PatientPhotographSection from '@/components/photos/PatientPhotographSection';
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import api, { getAuthFileUrl, getToken } from "../../../utils/api";
import { goBackOrHome } from "../../../utils/safeNav";
import { showUploadPicker } from "../../../utils/uploadPicker";
import { useAuth } from "../../../contexts/AuthContext";
import BackToDashboard from "../../../components/BackToDashboard";
import { PhaseHeader } from "../../../components/PhaseHeader";
import SaveDraftButton from "../../../components/SaveDraftButton";
import { draftStorageKey, loadDraft, clearDraft, useDraftAutosave, useUnsavedChangesGuard } from "../../../utils/draftAutosave";
import { isOnlineNow, isNetworkError, OFFLINE_SUBMIT_TITLE, OFFLINE_SUBMIT_MESSAGE } from '../../../utils/connectivity';

import { Ionicons } from "@expo/vector-icons";
import { CHECKLIST_DATA } from "../../../constants/checklist";
import DoneDatePicker, { todayIso } from "../../../components/DoneDatePicker";
import ProvisionalProsthesisPicker from "../../../components/ProvisionalProsthesisPicker";
import DelayedTemporarySection from "../../../components/torque/DelayedTemporarySection";
import TorqueSection, { type TorqueHandle } from "../../../components/torque/TorqueSection";
import { composePhase1Plan } from "../../../utils/prostheticPlan";
import { notify } from '../../../utils/toast';
import ToastHost from '../../../components/ToastHost';
import MissingItemsPanel from "../../../components/MissingItemsPanel";
// iter-Jun-2026 (v13, Chunk D, Ask 1): PhaseTabbedAutoFetch removed from Phase 3.

const CHECKLIST_ITEMS = CHECKLIST_DATA.second_stage.items;

export default function Stage2SurgicalSubmissionScreen() {
  const { id } = useLocalSearchParams();
  const router = useRouter();
  const { user } = useAuth();
  const isFaculty =
    user?.role === "supervisor" || user?.role === "implant_incharge";
  const notesLabel = isFaculty ? "Operator's Notes" : term("Student Notes");
  const [loading, setLoading] = useState(false);
  // iter-332: actual date Phase 3 was performed (defaults to today; editable to back-date)
  const [doneDate, setDoneDate] = useState<string>(todayIso());

  // ── Phase 2 context (drives the Phase 3 simplified checklist + banner per product spec) ──
  // If Phase 2 selected "Immediate Loading Done" or "Healing Abutment Placed",
  // we show a summary banner at the top and trim the checklist to 4 items
  // (no All-Components-Available, no Healing-Abutment-Placed rows).
  const [phase2Component, setPhase2Component] = useState<string>("");
  const [phase2ProsthesisType, setPhase2ProsthesisType] = useState<string>("");
  // iter-Jun-2026 (v13, Chunk D, Ask 4): Phase-1 Prosthetic Plan surfaced
  // inside the Phase 3 "Immediate Prosthesis Done" banner so surgeons see
  // the plan (not just the Fixed/Removable classifier) at Phase 3.
  const [prostheticPlan, setProstheticPlan] = useState<string>('');
  const [prostheticPlanOther, setProstheticPlanOther] = useState<string>('');
  // iter-Feb-2026-D — Phase-1 Prosthetic Plan composition for the
  // Phase 3 "Immediate Prosthesis Done" banner. In the new SC/A/B/C
  // workflows the legacy `prosthetic_plan` string is empty; the plan
  // lives on structured fields (sc_*, ma_*, fa_*, zp_*) instead. We
  // hydrate all of them and let `composedPhase1Plan` collapse them
  // into a single readable string.
  const [phase1PlanSummary, setPhase1PlanSummary] = useState<string>('');
  const [phase2ProsthesisOther, setPhase2ProsthesisOther] = useState<string>('');
  const [phase2HealingCuffs, setPhase2HealingCuffs] = useState<string[]>([]);
  // Phase 3 re-evaluation of the Phase 2 provisional (immediate loading): saved as new Phase 3 values.
  const [provType, setProvType] = useState('');
  const [provOther, setProvOther] = useState('');
  const [procType, setProcType] = useState('');
  const [numImplantsP1, setNumImplantsP1] = useState('');
  const [teethCountP1, setTeethCountP1] = useState(0);
  const torqueRef = useRef<TorqueHandle>(null);
  const [createdById, setCreatedById] = useState<string | null>(null);
  const [supervisorId, setSupervisorId] = useState<string | null>(null);
  const [createdByRole, setCreatedByRole] = useState<string | null>(null);
  const [doneCompleted, setDoneCompleted] = useState(false);
  const [phase2Components, setPhase2Components] = useState<string[]>([]);

  // ─── iter-357: Per-implant Phase 3 healing-abutment configuration ───
  // In multi-implant per-implant cases (Phase 2 stored `prosthetic_components[]`),
  // Phase 3 shows ALL implants (Cover Screw / Healing Abutment / Immediate
  // Loading) — the surgeon must pick "Standard cuff height" (with a mm value)
  // OR "Customised healing abutment" (with free-text details up to 100 words).
  // Prefilled with Phase 2's cuff height when available.
  type HAConfig = {
    mode: "" | "standard" | "customised";
    cuff_height_mm: string;
    customised_details: string;
    phase2_component: string; // read-only banner label
    phase2_cuff_height_mm: string; // shown for Healing-Abutment implants
  };
  const [haConfig, setHaConfig] = useState<HAConfig[]>([]);
  const WORDS_MAX = 100;
  const countWords = (t: string) => (t.trim() ? t.trim().split(/\s+/).length : 0);

  // Always drop the Healing-Abutment-Placed checklist row — by product spec, Phase 3 never
  // re-captures it. When Phase 2 had Immediate Loading / Healing Abutment, also drop the
  // All-Components-Available row so only the 4 spec'd items remain.
  const anyCoverScrewInMixed =
    phase2Components.length > 0 &&
    phase2Components.some((v) => v === "Cover Screw Placed");
  const simplifyChecklist =
    !anyCoverScrewInMixed &&
    (phase2Component === "Immediate Loading Done" ||
      phase2Component === "Healing Abutment Placed");
  const CHECKLIST_ITEMS_FILTERED = React.useMemo(
    () =>
      CHECKLIST_DATA.second_stage.items.filter((i) => {
        if (i.id === "healing_abutment") return false; // never surface in Phase 3 per spec
        if (simplifyChecklist && i.id === "components_available") return false;
        return true;
      }),
    [simplifyChecklist],
  );

  // Checklist state
  const [checklistState, setChecklistState] = useState<Record<string, boolean>>(
    {},
  );
  // Text fields embedded in checklist
  const [isqValues, setIsqValues] = useState<string[]>([""]);
  const [healingAbutmentHeight, setHealingAbutmentHeight] = useState<string[]>([
    "",
  ]);
  const [implantPositions, setImplantPositions] = useState<string[]>([]);
  // IOPA uploads
  const [iopaFiles, setIopaFiles] = useState<
    (null | { filename: string; original_name: string; tooth_label: string })[]
  >([]);
  const [uploadingIdx, setUploadingIdx] = useState<number | null>(null);
  const [authToken, setAuthToken] = useState("");

  useEffect(() => {
    getToken("access_token").then((t) => setAuthToken(t || ""));
  }, []);
  // Notes
  const [studentNotes, setStudentNotes] = useState("");
  // Patient intra-oral photographs for this phase (same UI as Phase 1).
  const [intraoralPhotos, setIntraoralPhotos] = useState<IntraoralPhotoSlots>(emptyIntraoralSlots());

  // ── Local draft autosave (survives backgrounding / navigating away before
  // final Submit) — see utils/draftAutosave.ts. Only user-edited fields are
  // captured; server-sourced reference data (Phase 2 readback, implant
  // positions) is re-fetched fresh every time via loadImplantPlan().
  const [screenLoaded, setScreenLoaded] = useState(false);
  const draftKey = draftStorageKey("stage2surgical", String(id), user?.id);
  const getDraftSnapshot = () => ({
    intraoralPhotos,
    doneDate, checklistState, isqValues, healingAbutmentHeight,
    iopaFiles, studentNotes, haConfig,
  });
  const applyDraftSnapshot = (d: Record<string, any>) => {
    if (d.doneDate !== undefined) setDoneDate(d.doneDate);
    if (d.checklistState !== undefined) setChecklistState(d.checklistState);
    if (d.isqValues !== undefined) setIsqValues(d.isqValues);
    if (d.healingAbutmentHeight !== undefined) setHealingAbutmentHeight(d.healingAbutmentHeight);
    if (d.iopaFiles !== undefined) setIopaFiles(d.iopaFiles);
    if (d.studentNotes !== undefined) setStudentNotes(d.studentNotes);
    if (d.intraoralPhotos !== undefined) setIntraoralPhotos(d.intraoralPhotos);
    if (d.haConfig !== undefined) setHaConfig(d.haConfig);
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

  // ── Phase 2 edit-request workflow ──
  // Student can flag wrong prosthesis/cuff data locked in Phase 2.
  // Non-blocking: student can still submit Phase 3, sees a pending-banner
  // until Supervisor/In-Charge resolves (via Phase2EditModal on case-detail).
  const [pendingEditRequest, setPendingEditRequest] = useState<any>(null);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editFieldsSel, setEditFieldsSel] = useState<Record<string, boolean>>(
    {},
  );
  const [editNote, setEditNote] = useState("");
  const [editSubmitting, setEditSubmitting] = useState(false);
  const isOwner = !!user && user.role === "student";
  // Immediately loaded implants as the server resolves them (same list as the Phase 2 torque section).
  const [immediateFdis, setImmediateFdis] = useState<string[]>([]);

  useEffect(() => {
    loadImplantPlan();
  }, []);

  const loadImplantPlan = async () => {
    try {
      const res = await api.get(`/procedures/${id}/implant-plan`);
      // iter-341: filter to active implants (survivors + revisions). Backend
      // returns every Phase 2 implant when no survival review has been submitted,
      // so this call is safe for legacy cases and never over-filters.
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
      const rawPlans = res.data.implant_plans || [];
      const filteredPlans = activeTeeth
        ? rawPlans.filter((p: any) =>
            activeTeeth!.has(String(p.position || "").trim()),
          )
        : rawPlans;
      const count = filteredPlans.length || res.data.number_of_implants || 1;
      const positions = filteredPlans.map((p: any) => p.position);
      setImplantPositions(positions);
      setHealingAbutmentHeight(new Array(count).fill(""));
      setIsqValues(new Array(count).fill(""));
      setIopaFiles(new Array(count).fill(null));
    } catch {
      setHealingAbutmentHeight([""]);
      setIsqValues([""]);
      setIopaFiles([null]);
    }
    // Pull Phase 2 fields so we can render the Phase 3 banner and decide checklist shape.
    // Phase 2 surgical fields are nested under `phase2_data` by the backend.
    try {
      const p = await api.get(`/procedures/${id}`);
      const d = p.data || {};
      if (Array.isArray(d.phase3_data?.intraoral_photos) && d.phase3_data.intraoral_photos.length) setIntraoralPhotos(slotsFromSaved(d.phase3_data.intraoral_photos));
      const p2 = d.phase2_data || {};
      // iter-356: hydrate per-implant Prosthetic Components (falls back to [] if
      // Phase 2 used the single global dropdown).
      setPhase2Components(
        Array.isArray(p2.prosthetic_components) ? p2.prosthetic_components : [],
      );
      setPhase2Component(p2.prosthetic_component || "");
      setPhase2ProsthesisType(p2.prosthesis_type || "");
      setPhase2ProsthesisOther(p2.prosthesis_type_other || "");
      const p3 = d.phase3_data || {};
      if ([p2.prosthetic_component, ...(p2.prosthetic_components || [])].includes('Immediate Loading Done')) {
        try {
          const t = await api.get(`/procedures/${id}/screw-torque`, { params: { context: 'phase2_temporary' } });
          setImmediateFdis((t.data.implants || []).map((c: any) => String(c.fdi)));
        } catch {}
      }
      setProvType(p3.provisional_prosthesis_type || p2.prosthesis_type || '');
      setProvOther(p3.provisional_prosthesis_type_other || p2.prosthesis_type_other || '');
      setProcType(d.implant_procedure_type || '');
      setNumImplantsP1(d.num_implants || '');
      setTeethCountP1(Array.isArray(d.teeth_present) ? d.teeth_present.length : 0);
      // iter-Jun-2026 (v13, Chunk D, Ask 4): Prosthetic Plan (from Phase 1,
      // possibly overridden in Phase 2 via iter-419) surfaced in Phase 3.
      setProstheticPlan(d.prosthetic_plan || '');
      setProstheticPlanOther(d.prosthetic_plan_other || '');
      setPhase1PlanSummary(composePhase1Plan(d));
      setCreatedById(d.created_by_id || null);
      setSupervisorId(d.supervisor_id || null);
      setCreatedByRole(appRole(d.created_by_role) || null);
      if (Array.isArray(p2.healing_abutment_cuff_height))
        setPhase2HealingCuffs(p2.healing_abutment_cuff_height);
      // iter-357: seed per-implant Phase 3 healing-abutment config from Phase 2.
      // Only for the multi-implant per-implant flow (Phase 2 has
      // `prosthetic_components[]`). For single/full-arch cases we leave
      // haConfig empty — the legacy `healing_abutment_height` array is used.
      const p2Components: string[] = Array.isArray(p2.prosthetic_components)
        ? p2.prosthetic_components
        : [];
      const p2Cuffs: string[] = Array.isArray(p2.healing_abutment_cuff_height)
        ? p2.healing_abutment_cuff_height
        : [];
      const p3Existing =
        d.phase3_data && Array.isArray(d.phase3_data.phase3_healing_abutment_config)
          ? d.phase3_data.phase3_healing_abutment_config
          : [];
      if (p2Components.length > 0) {
        const seeded: HAConfig[] = p2Components.map((pc, i) => {
          const saved = p3Existing[i] || {};
          const phase2Cuff = pc === "Healing Abutment Placed" ? p2Cuffs[i] || "" : "";
          return {
            mode: (saved.mode as any) || "",
            // Prefill: Healing-Abutment implants get Phase 2 cuff; others start blank
            cuff_height_mm:
              saved.cuff_height_mm != null ? String(saved.cuff_height_mm) : phase2Cuff,
            customised_details: saved.customised_details || "",
            phase2_component: pc || "",
            phase2_cuff_height_mm: phase2Cuff,
          };
        });
        setHaConfig(seeded);
      } else {
        setHaConfig([]);
      }
      // Latest pending edit request (backend blocks more than one at a time).
      const reqs: any[] = Array.isArray(d.phase2_edit_requests)
        ? d.phase2_edit_requests
        : [];
      setPendingEditRequest(reqs.find((r) => r?.status === "pending") || null);
    } catch {}

    // Overlay any locally-saved draft on top of the server prefill.
    const draft = await loadDraft(draftKey);
    if (draft) applyDraftSnapshot(draft);
    setScreenLoaded(true);
  };

  // ── Phase 2 edit-request handlers (student only) ──
  const openEditRequestModal = () => {
    setEditFieldsSel({});
    setEditNote("");
    setEditModalOpen(true);
  };
  const submitEditRequest = async () => {
    const chosen = Object.keys(editFieldsSel).filter((k) => editFieldsSel[k]);
    if (chosen.length === 0 && !editNote.trim()) {
      notify(
        "Nothing to send",
        "Please select at least one field or add a note.",
      );
      return;
    }
    setEditSubmitting(true);
    try {
      const res = await api.post(`/procedures/${id}/phase2-edit-request`, {
        fields: chosen,
        note: editNote.trim() || null,
      });
      setPendingEditRequest(res.data);
      setEditModalOpen(false);
      notify(
        "Request sent",
        term("Your Supervisor and Implant In-Charge have been notified. You can still submit Phase 3 — a pending-edit indicator will stay visible until they update the data."),
      );
    } catch (err: any) {
      notify(
        "Could not send",
        err?.response?.data?.detail || "Failed to send edit request",
      );
    } finally {
      setEditSubmitting(false);
    }
  };
  const cancelEditRequest = async () => {
    if (!pendingEditRequest?.id) return;
    try {
      await api.post(
        `/procedures/${id}/phase2-edit-request/${pendingEditRequest.id}/cancel`,
      );
      setPendingEditRequest(null);
    } catch (err: any) {
      notify(
        "Could not cancel",
        err?.response?.data?.detail || "Failed to cancel request",
      );
    }
  };

  const toggleChecklist = (itemId: string) => {
    setChecklistState((prev) => ({ ...prev, [itemId]: !prev[itemId] }));
  };

  // ── IOPA Upload helpers ──
  const getIopaLabel = (idx: number): string => {
    return implantPositions[idx] ? `Implant ${implantPositions[idx]}` : 'Implant —';
  };

  const pickIopaFile = async (idx: number) => {
    try {
      const picked = await showUploadPicker([
        "image/png",
        "image/jpeg",
        "image/heic",
        "image/heif",
        "application/pdf",
      ]);
      if (!picked) return;
      setUploadingIdx(idx);
      // iter-317: RN-Web FormData rejects the `{uri,name,type}` shape mobile
      // recognises — convert URI → Blob on web before appending.
      const formPayload = new FormData();
      const filename = picked.name || "iopa.jpg";
      const mime = picked.type || "image/jpeg";
      if (Platform.OS === "web") {
        const blob = await fetch(picked.uri).then((r) => r.blob());
        formPayload.append("file", blob, filename);
      } else {
        formPayload.append("file", {
          uri: picked.uri,
          name: filename,
          type: mime,
        } as any);
      }
      const res = await api.post("/uploads/cbct-temp", formPayload, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      // Functional update — a concurrent upload for another slot (started
      // while this one was still in flight) may have set newer state in the
      // meantime; reading off `prev` instead of the stale `iopaFiles`
      // closure avoids clobbering it.
      setIopaFiles((prev) => {
        const updated = [...prev];
        updated[idx] = {
          filename: res.data.cbct_file,
          original_name: res.data.cbct_original_name,
          tooth_label: getIopaLabel(idx),
        };
        return updated;
      });
    } catch (err: any) {
      notify(
        "Upload Failed",
        err.response?.data?.detail || "Could not upload IOPA",
      );
    } finally {
      setUploadingIdx(null);
    }
  };

  // iter-262 holistic pre-flight, as a function so the "Before you can
  // submit" panel (UI/UX plan item 9) and Submit use the same checks.
  const getPhase3Missing = () => {
      const missing: string[] = [];
      const unanswered = CHECKLIST_ITEMS_FILTERED.filter(
        (i) => i.id !== "isq_checked" && checklistState[i.id] === undefined,
      );
      if (unanswered.length > 0)
        missing.push(
          `Checklist (${unanswered.length} item${unanswered.length > 1 ? "s" : ""} unanswered)`,
        );
      const missingIopaCount = iopaFiles.filter((f) => f === null).length;
      if (missingIopaCount > 0)
        missing.push(`IOPA Radiographs (${missingIopaCount} pending)`);
      // iter-357: per-implant Phase 3 healing abutment configuration (Q3-a).
      // Every implant must have a completed selection.
      // iter-Jun-2026 (v13, Chunk D, Ask 5): Skip validation for implants that
      // received Immediate Loading in Phase 2 — those implants have no healing
      // abutment concept in Phase 3.
      const haMissingIdxs: number[] = [];
      const haOverWordsIdxs: number[] = [];
      haConfig.forEach((cfg, i) => {
        if (cfg.phase2_component === 'Immediate Loading Done') return;
        if (!cfg.mode) haMissingIdxs.push(i);
        else if (cfg.mode === "standard" && !cfg.cuff_height_mm.trim())
          haMissingIdxs.push(i);
        else if (cfg.mode === "customised") {
          if (!cfg.customised_details.trim()) haMissingIdxs.push(i);
          else if (countWords(cfg.customised_details) > WORDS_MAX)
            haOverWordsIdxs.push(i);
        }
      });
      if (haMissingIdxs.length > 0) {
        missing.push(
          `Healing Abutment Configuration (${haMissingIdxs.length} implant${haMissingIdxs.length > 1 ? "s" : ""} incomplete)`,
        );
      }
      if (haOverWordsIdxs.length > 0) {
        missing.push(
          `Customised description exceeds ${WORDS_MAX} words on ${haOverWordsIdxs.length} implant${haOverWordsIdxs.length > 1 ? "s" : ""}`,
        );
      }
    return { missing, unanswered, haMissingIdxs, haOverWordsIdxs };
  };

  const handleSubmit = async () => {
    // UI/UX plan item 4: never lose a submission to a dropped connection.
    if (!(await isOnlineNow())) {
      await saveNow();
      notify(OFFLINE_SUBMIT_TITLE, OFFLINE_SUBMIT_MESSAGE);
      return;
    }
    // iter-262: holistic pre-flight — list all missing sections at once.
    const { missing, unanswered, haMissingIdxs, haOverWordsIdxs } = getPhase3Missing();
    if (missing.length > 1) {
      Alert.alert(
        "Incomplete sections",
        `Please complete the following before submitting Phase 3:\n\n${missing.map((l) => `• ${l}`).join("\n")}`,
        [{ text: "OK" }],
      );
      return;
    }
    // Single-section misses fall through to specific Alerts below.

    // Validate all visible checklist items answered — ISQ item is optional per product spec
    // (user can tick Yes + enter a value, or skip entirely).
    if (unanswered.length > 0) {
      notify(
        "Checklist Incomplete",
        `Please answer: ${unanswered[0].label}`,
      );
      return;
    }

    // Validate mandatory IOPA uploads
    const missingIopa = iopaFiles.filter((f) => f === null);
    if (missingIopa.length > 0) {
      notify(
        "Missing IOPA",
        `Please upload all ${iopaFiles.length} IOPA Radiographs before submitting.`,
      );
      return;
    }

    // iter-357: single-section validation for the per-implant HA config.
    if (haMissingIdxs.length > 0) {
      notify(
        "Healing Abutment Configuration Incomplete",
        `Please complete each implant: pick "Standard cuff height" (with mm value) OR "Customised healing abutment" (with details).\n\nMissing: ${haMissingIdxs.map((i) => (implantPositions[i] ? `Implant ${implantPositions[i]}` : "Implant —")).join(", ")}`,
      );
      return;
    }
    if (haOverWordsIdxs.length > 0) {
      notify(
        "Customised description too long",
        `Customised healing abutment description exceeds ${WORDS_MAX} words on ${haOverWordsIdxs.map((i) => (implantPositions[i] ? `Implant ${implantPositions[i]}` : "Implant —")).join(", ")}. Please shorten before submitting.`,
      );
      return;
    }

    const torqueBody = immediateFdis.length > 0 ? torqueRef.current?.collect() : null;
    if (torqueBody === false) return;

    setLoading(true);
    try {
      // iter-357: When haConfig is populated, we send both the legacy
      // `healing_abutment_height` (from Standard-mode entries) so downstream
      // PDF/analytics still render correctly, plus the rich
      // `phase3_healing_abutment_config` for exact per-implant hand-off.
      const legacyCuffs =
        haConfig.length > 0
          ? haConfig.map((c) => (c.mode === "standard" ? c.cuff_height_mm : ""))
          : healingAbutmentHeight;
      const perImplantPayload =
        haConfig.length > 0
          ? haConfig.map((c, i) => ({
              implant_idx: i,
              mode: c.mode,
              cuff_height_mm: c.mode === "standard" ? c.cuff_height_mm : "",
              customised_details:
                c.mode === "customised" ? c.customised_details.trim() : "",
              phase2_component: c.phase2_component,
              phase2_cuff_height_mm: c.phase2_cuff_height_mm,
            }))
          : null;
      await api.post(`/procedures/${id}/stage2/surgical`, {
        checklist_items: checklistState,
        isq_value: isqValues.length === 1 ? isqValues[0] || null : isqValues,
        healing_abutment_height: legacyCuffs || null,
        phase3_healing_abutment_config: perImplantPayload,
        iopa_files: iopaFiles
          .filter((f) => f !== null)
          .map((f) => ({
            filename: f!.filename,
            original_name: f!.original_name,
            tooth_label: f!.tooth_label,
          })),
        intraoral_photos: photosPayload(intraoralPhotos),
        student_notes: studentNotes || null,
        done_date: doneDate || null,
        provisional_prosthesis_type: immediateFdis.length > 0 ? (provType || null) : null,
        provisional_prosthesis_type_other: immediateFdis.length > 0 && provType === 'Other' ? (provOther.trim() || null) : null,
      });
      await clearDraft(draftKey);
      let torqueNote = '';
      if (torqueBody) {
        try { await api.post(`/procedures/${id}/screw-torque`, torqueBody); }
        catch (e: any) { torqueNote = `\n\nScrew torque could not be saved (${e?.response?.data?.detail || 'network error'}). Please record it from the case page.`; }
      }
      const isInchargeSelfCreated =
        user?.role === "implant_incharge" &&
        createdByRole === "implant_incharge" &&
        user?.id === createdById &&
        // Only when no DIFFERENT supervisor is assigned — otherwise the
        // supervisor must approve separately (backend enforces the same rule).
        (!supervisorId || supervisorId === user?.id);
      if (isInchargeSelfCreated) {
        try {
          await api.post(`/procedures/${id}/stage2/surgical/approve`, {
            action: "approve",
            comment: "",
          });
        } catch {}
        if (torqueNote) notify('Phase 3 submitted', torqueNote.trim());
        setDoneCompleted(true);
      } else {
        Alert.alert(
          "Success",
          `Phase 3 submitted successfully! Awaiting approval.${torqueNote}`,
          [{ text: "OK", onPress: () => goBackOrHome() }],
        );
      }
    } catch (error: any) {
      if (isNetworkError(error)) {
        await saveNow();
        notify(OFFLINE_SUBMIT_TITLE, OFFLINE_SUBMIT_MESSAGE);
      } else {
        notify(
          "Error",
          error.response?.data?.detail || "Failed to submit Phase 3",
        );
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={s.container} edges={["top", "bottom"]}>
      <PhaseHeader
        title="Phase 3 - Healing and Second Stage Surgery"
        testID="phase3-submit-header"
      />
      <SaveDraftButton onSave={saveNow} lastSavedAt={lastSavedAt} />
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={{ flex: 1 }}
      >
        <ScrollView contentContainerStyle={s.scroll} nestedScrollEnabled>
           {/* iter-Jun-2026 (v13, Chunk D, Ask 1): Removed the Zygoma / Pterygoid / Conventional 3-tab per-implant sub-view from Phase 3 — the equivalent per-implant data is captured via the Healing Abutment Configuration and Checklist sections below. */}
          <View style={s.infoBox}>
            <Ionicons name="information-circle" size={22} color={THEME.colors.primary} />
            <Text style={s.infoText}>
              Stage 1 Implant Placement is complete. Please complete the second
              stage surgical checklist for healing and exposure phase
              assessment.
            </Text>
          </View>

          {/* ── Phase 2 summary banner (per product spec) ── */}
          {(phase2Component === "Immediate Loading Done" || phase2Components.includes("Immediate Loading Done")) && (
            <View
              style={[
                s.section,
                {
                  borderLeftWidth: 4,
                  borderLeftColor: THEME.colors.success,
                  backgroundColor: THEME.colors.successLight,
                },
              ]}
              testID="phase3-immediate-prosthesis-banner"
            >
              <Text
                style={{ fontSize: 15, fontWeight: "800", color: THEME.colors.successDark }}
              >
                Immediate Prosthesis Done
              </Text>
              {/* iter-Feb-2026-D — Phase 3 banner rows.
                    Prosthesis Type  ← the immediate provisional picked at
                                        surgery in Phase 2 Step 2.
                    Prosthetic Plan  ← what was planned in Phase 1 Step 1
                                        (composed from SC/A/B/C fields, or
                                        the legacy prosthetic_plan). */}
              <Text style={{ marginTop: 6, fontSize: 13, color: THEME.colors.success }} testID="phase3-banner-prosthesis-type">
                <Text style={{ fontWeight: '700' }}>Prosthesis Type:</Text>{' '}
                {phase2ProsthesisType
                  ? (phase2ProsthesisType === 'Other'
                      ? (phase2ProsthesisOther ? `Other — ${phase2ProsthesisOther}` : 'Other')
                      : phase2ProsthesisType)
                  : '—'}
              </Text>
              <Text style={{ marginTop: 4, fontSize: 13, color: THEME.colors.success }} testID="phase3-banner-prosthetic-plan">
                <Text style={{ fontWeight: '700' }}>Prosthetic Plan:</Text>{' '}
                {phase1PlanSummary || '—'}
              </Text>
              {isOwner && !pendingEditRequest && (
                <TouchableOpacity accessibilityRole="button"
                  style={s.requestEditBtn}
                  onPress={openEditRequestModal}
                  data-testid="phase3-request-edit-btn"
                >
                  <Ionicons
                    name="alert-circle-outline"
                    size={16}
                    color={THEME.colors.warning}
                  />
                  <Text style={s.requestEditBtnText}>
                    Need Changes — Request Edit
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          )}

          {/* iter-356: Mixed Prosthetic Components banner — Phase 2 used
              per-implant selection with more than one distinct value.
              We surface a per-implant map so the operator knows exactly
              which implants require second-stage uncovering and which
              are healing-abutment / immediate-loading (no second-stage). */}
          {phase2Components.length > 0 &&
            new Set(phase2Components.filter(Boolean)).size > 1 && (
              <View
                style={[
                  s.section,
                  {
                    borderLeftWidth: 4,
                    borderLeftColor: THEME.colors.purple,
                    backgroundColor: THEME.colors.purpleLight,
                  },
                ]}
                testID="phase3-mixed-prosthetic-banner"
                data-testid="phase3-mixed-prosthetic-banner"
              >
                <Text
                  style={{ fontSize: 15, fontWeight: "800", color: THEME.colors.purple }}
                >
                  Mixed Prosthetic Components
                </Text>
                <Text
                  style={{
                    marginTop: 4,
                    fontSize: 12,
                    color: THEME.colors.purple,
                    fontStyle: "italic",
                  }}
                >
                  Second-stage uncovering applies only to implants marked "Cover
                  Screw Placed".
                </Text>
                {phase2Components.map((pc, i) => (
                  <Text
                    key={i}
                    style={{ marginTop: 4, fontSize: 13, color: THEME.colors.purple }}
                  >
                    {implantPositions[i]
                      ? `Implant ${implantPositions[i]}`
                      : "Implant —"}
                    : <Text style={{ fontWeight: "700" }}>{pc || "—"}</Text>
                  </Text>
                ))}
              </View>
            )}

          {phase2Component === "Healing Abutment Placed" && (
            <View
              style={[
                s.section,
                {
                  borderLeftWidth: 4,
                  borderLeftColor: THEME.colors.primary,
                  backgroundColor: THEME.colors.primaryLight,
                },
              ]}
              testID="phase3-healing-abutment-banner"
            >
              <Text
                style={{ fontSize: 15, fontWeight: "800", color: THEME.colors.primaryDark }}
              >
                Healing Abutment Placed
              </Text>
              {phase2HealingCuffs.length > 0 ? (
                phase2HealingCuffs.map((h, i) => (
                  <Text
                    key={i}
                    style={{ marginTop: 4, fontSize: 13, color: THEME.colors.primaryDark }}
                  >
                    {implantPositions[i]
                      ? `Implant ${implantPositions[i]}`
                      : "Implant —"}
                    : {h || "—"} mm
                  </Text>
                ))
              ) : (
                <Text style={{ marginTop: 4, fontSize: 13, color: THEME.colors.primaryDark }}>
                  No cuff heights recorded
                </Text>
              )}
              {isOwner && !pendingEditRequest && (
                <TouchableOpacity accessibilityRole="button"
                  style={s.requestEditBtn}
                  onPress={openEditRequestModal}
                  data-testid="phase3-request-edit-btn"
                >
                  <Ionicons
                    name="alert-circle-outline"
                    size={16}
                    color={THEME.colors.warning}
                  />
                  <Text style={s.requestEditBtnText}>
                    Need Changes — Request Edit
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          )}

          {immediateFdis.length > 0 && (
            <View style={[s.section, { borderLeftWidth: 4, borderLeftColor: THEME.colors.warning }]} testID="phase3-provisional-reeval">
              <Text style={{ fontSize: 15, fontWeight: '800', color: THEME.colors.warning }}>Provisional Prosthesis – Re-Evaluation</Text>
              <Text style={{ marginTop: 4, marginBottom: 8, fontSize: 12, color: THEME.colors.brown }}>
                Phase 2: {phase2ProsthesisType ? (phase2ProsthesisType === 'Other' ? (phase2ProsthesisOther || 'Other') : phase2ProsthesisType) : '—'}. Change it below if the provisional was modified or replaced.
              </Text>
              <ProvisionalProsthesisPicker procedureType={procType} numImplants={numImplantsP1} teethCount={teethCountP1}
                value={provType} other={provOther} onChange={setProvType} onOtherChange={setProvOther} testID="phase3-provisional-dropdown" />
              <TorqueSection ref={torqueRef} deferred procedureId={String(id)} context="phase3_second_stage" style={{ marginHorizontal: 0, marginTop: 12 }}
                title="Provisional prosthesis screw torque" fdis={immediateFdis} prosthesis={provType === 'Other' ? provOther : provType} />
            </View>
          )}

          {/* Implants not loaded in Phase 2 can receive a delayed provisional; it saves on its own. */}
          <DelayedTemporarySection procedureId={String(id)} />

          {/* ── Pending edit-request banner ── */}
          {pendingEditRequest && (
            <View
              style={[
                s.section,
                {
                  borderLeftWidth: 4,
                  borderLeftColor: THEME.colors.goldBorder,
                  backgroundColor: THEME.colors.goldLight,
                },
              ]}
              testID="phase3-pending-edit-banner"
            >
              <View
                style={{ flexDirection: "row", alignItems: "center", gap: 8 }}
              >
                <Ionicons name="time-outline" size={18} color={THEME.colors.warning} />
                <Text
                  style={{
                    fontSize: 14,
                    fontWeight: "700",
                    color: THEME.colors.warning,
                    flex: 1,
                  }}
                >
                  {term("Edit requested — waiting for Supervisor / In-Charge")}
                </Text>
              </View>
              {!!pendingEditRequest.note && (
                <Text
                  style={{
                    marginTop: 6,
                    fontSize: 12,
                    color: THEME.colors.brown,
                    fontStyle: "italic",
                  }}
                >
                  “{pendingEditRequest.note}”
                </Text>
              )}
              {isOwner && (
                <TouchableOpacity accessibilityRole="button"
                  style={s.cancelRequestBtn}
                  onPress={cancelEditRequest}
                  data-testid="phase3-cancel-edit-request-btn"
                >
                  <Text style={s.cancelRequestText}>Cancel request</Text>
                </TouchableOpacity>
              )}
            </View>
          )}

          {/* ─── iter-357: Per-implant Phase 3 Healing Abutment Configuration ───
              Renders when Phase 2 used per-implant Prosthetic Components (multi-
              implant non-full-arch, non-single flow). For EACH implant (Cover
              Screw, Healing Abutment or Immediate Loading), the surgeon must
              pick one of:
                a. Standard cuff height (mm — pre-filled from Phase 2 when
                   Healing Abutment was already placed).
                b. Customised healing abutment (free-text, ≤ 100 words, hard block).
              Every implant must have a selection before submit. */}
          {/* iter-Jun-2026 (v13, Chunk D, Ask 5): only show the section if
              at least one implant NEEDS healing abutment (i.e. not all
              implants were Immediate-Loaded in Phase 2). */}
          {haConfig.length > 0 && haConfig.some(c => c.phase2_component !== 'Immediate Loading Done') && (
            <View style={s.section} data-testid="phase3-per-implant-ha-section">
              <View style={s.sectionHeader}>
                <Ionicons name="options-outline" size={20} color={THEME.colors.teal} />
                <Text accessibilityRole="header" style={s.sectionTitle}>
                  Healing Abutment Configuration{" "}
                  <Text style={{ color: THEME.colors.danger }}>*</Text>
                </Text>
              </View>
              <Text
                style={{
                  fontSize: 12,
                  color: THEME.colors.textSecondary,
                  fontStyle: "italic",
                  marginBottom: 12,
                }}
              >
                Per implant — pick Standard cuff height OR Customised healing
                abutment.
              </Text>
              {haConfig.map((cfg, idx) => {
                // iter-Jun-2026 (v13, Chunk D, Ask 5): skip cards for implants
                // that were Immediate-Loaded in Phase 2 — Healing Abutment is
                // not applicable to those implants.
                if (cfg.phase2_component === 'Immediate Loading Done') return null;
                const wc = countWords(cfg.customised_details);
                const overWords = wc > WORDS_MAX;
                const pos = implantPositions[idx];
                const setMode = (mode: HAConfig["mode"]) => {
                  setHaConfig((prev) =>
                    prev.map((x, i) => (i === idx ? { ...x, mode } : x)),
                  );
                };
                const setCuff = (v: string) => {
                  setHaConfig((prev) =>
                    prev.map((x, i) =>
                      i === idx ? { ...x, cuff_height_mm: v } : x,
                    ),
                  );
                };
                const setDetails = (v: string) => {
                  // iter-357 Q2-a: hard block — never let the user store more than
                  // 100 words. We accept keystrokes up to the boundary but visually
                  // flag anything longer via the counter + red border.
                  setHaConfig((prev) =>
                    prev.map((x, i) =>
                      i === idx ? { ...x, customised_details: v } : x,
                    ),
                  );
                };
                return (
                  <View
                    key={idx}
                    style={{
                      borderWidth: 1,
                      borderColor: THEME.colors.tealBorder,
                      borderRadius: 10,
                      backgroundColor: THEME.colors.tealLight,
                      padding: 12,
                      marginBottom: 12,
                    }}
                    data-testid={`phase3-ha-card-${idx}`}
                  >
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        flexWrap: "wrap",
                        gap: 6,
                        marginBottom: 6,
                      }}
                    >
                      <Text
                        style={{ fontSize: 14, fontWeight: "800", color: THEME.colors.teal }}
                      >
                        Implant {idx + 1}{pos ? ` (#${pos})` : ''}
                      </Text>
                      <View
                        style={{
                          paddingHorizontal: 8,
                          paddingVertical: 2,
                          borderRadius: 999,
                          backgroundColor: THEME.colors.tealLight,
                          borderColor: THEME.colors.tealBorder,
                          borderWidth: 1,
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 12,
                            fontWeight: "700",
                            color: THEME.colors.teal,
                            letterSpacing: 0.3,
                          }}
                        >
                          Phase 2: {cfg.phase2_component || "—"}
                          {cfg.phase2_cuff_height_mm
                            ? ` · ${cfg.phase2_cuff_height_mm} mm`
                            : ""}
                        </Text>
                      </View>
                    </View>

                    {/* Mode selector */}
                    <View
                      style={{
                        flexDirection: "row",
                        gap: 8,
                        marginTop: 6,
                        marginBottom: 8,
                        flexWrap: "wrap",
                      }}
                    >
                      {(["standard", "customised"] as const).map((m) => (
                        <TouchableOpacity accessibilityRole="button"
                          key={m}
                          onPress={() => setMode(m)}
                          style={{
                            paddingHorizontal: 12,
                            paddingVertical: 8,
                            borderRadius: 8,
                            borderWidth: 1.5,
                            borderColor: cfg.mode === m ? THEME.colors.teal : THEME.colors.tealBorder,
                            backgroundColor: cfg.mode === m ? THEME.colors.teal : THEME.colors.surface,
                          }}
                          data-testid={`phase3-ha-mode-${idx}-${m}`}
                        >
                          <Text
                            style={{
                              fontSize: 12,
                              fontWeight: "700",
                              color: cfg.mode === m ? THEME.colors.textInverse : THEME.colors.teal,
                            }}
                          >
                            {m === "standard"
                              ? "Standard cuff height"
                              : "Customised healing abutment"}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>

                    {cfg.mode === "standard" && (
                      <View
                        style={{ flexDirection: "row", alignItems: "center", gap: 8 }}
                      >
                        <Text
                          style={{ fontSize: 13, color: THEME.colors.textBody, fontWeight: "600" }}
                        >
                          Cuff height
                        </Text>
                        <TextInput accessibilityLabel="Cuff height"
                          style={[s.smallInput, { minWidth: 90 }]}
                          value={cfg.cuff_height_mm}
                          onChangeText={setCuff}
                          placeholder="mm"
                          keyboardType="decimal-pad"
                          maxLength={5}
                          data-testid={`phase3-ha-cuff-${idx}`}
                        />
                        <Text style={{ fontSize: 13, color: THEME.colors.textMuted }}>mm</Text>
                        {cfg.phase2_cuff_height_mm &&
                          cfg.cuff_height_mm !== cfg.phase2_cuff_height_mm && (
                            <Text
                              style={{
                                fontSize: 12,
                                color: THEME.colors.warning,
                                fontStyle: "italic",
                              }}
                            >
                              (was {cfg.phase2_cuff_height_mm} mm in Phase 2)
                            </Text>
                          )}
                      </View>
                    )}

                    {cfg.mode === "customised" && (
                      <View>
                        <TextInput accessibilityLabel="Describe the customised healing abutment (design, brand, dimensions, occlusal considerations)"
                          style={{
                            borderWidth: 1,
                            borderColor: overWords ? THEME.colors.danger : THEME.colors.tealBorder,
                            borderRadius: 8,
                            backgroundColor: THEME.colors.surface,
                            padding: 10,
                            fontSize: 13,
                            minHeight: 80,
                            textAlignVertical: "top",
                            color: THEME.colors.text,
                          }}
                          value={cfg.customised_details}
                          onChangeText={setDetails}
                          multiline
                          placeholder="Describe the customised healing abutment (design, brand, dimensions, occlusal considerations)…"
                          placeholderTextColor={THEME.colors.placeholder}
                          data-testid={`phase3-ha-custom-${idx}`}
                        />
                        <Text
                          style={{
                            textAlign: "right",
                            marginTop: 4,
                            fontSize: 12,
                            fontWeight: "600",
                            color: overWords
                              ? THEME.colors.danger
                              : wc >= WORDS_MAX - 10
                                ? THEME.colors.warning
                                : THEME.colors.textMuted,
                          }}
                          data-testid={`phase3-ha-words-${idx}`}
                        >
                          {wc} / {WORDS_MAX} words{overWords ? " — over limit" : ""}
                        </Text>
                      </View>
                    )}
                  </View>
                );
              })}
            </View>
          )}

          {/* ── Checklist ── */}
          <View style={s.section}>
            <View style={s.sectionHeader}>
              <Ionicons name="clipboard-outline" size={20} color={THEME.colors.primary} />
              <Text accessibilityRole="header" style={s.sectionTitle}>
                Second Stage Checklist{" "}
                <Text style={{ color: THEME.colors.danger }}>*</Text>
              </Text>
            </View>

            {CHECKLIST_ITEMS_FILTERED.map((item) => (
              <View key={item.id}>
                <View style={s.checkRow}>
                  <Text style={[s.checkLabel, { flex: 1 }]}>{item.label}</Text>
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
                          checklistState[item.id] === true &&
                            opt === "Yes" && {
                              borderColor: THEME.colors.success,
                              backgroundColor: THEME.colors.success,
                            },
                          checklistState[item.id] === false &&
                            opt === "No" && {
                              borderColor: THEME.colors.danger,
                              backgroundColor: THEME.colors.danger,
                            },
                        ]}
                        onPress={() =>
                          setChecklistState((prev) => ({
                            ...prev,
                            [item.id]: opt === "Yes",
                          }))
                        }
                      >
                        <Text
                          style={[
                            {
                              fontSize: 13,
                              color: THEME.colors.textSecondary,
                              fontWeight: "600" as const,
                            },
                            (checklistState[item.id] === true &&
                              opt === "Yes") ||
                            (checklistState[item.id] === false && opt === "No")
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

                {/* Upload IOPA Radiographs below Radiograph Made */}
                {item.id === "radiograph_made" && checklistState[item.id] && (
                  <View
                    style={{
                      paddingLeft: 0,
                      paddingVertical: 8,
                      backgroundColor: THEME.colors.primaryLight,
                      borderRadius: 8,
                      marginBottom: 4,
                      padding: 12,
                      borderWidth: 1,
                      borderColor: THEME.colors.primaryMuted,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 14,
                        fontWeight: "700",
                        color: THEME.colors.primary,
                        marginBottom: 10,
                      }}
                    >
                      Upload IOPA Radiograph
                    </Text>
                    {iopaFiles.map((file, idx) => {
                      const label = implantPositions[idx]
                        ? `Implant ${implantPositions[idx]}`
                        : "Implant —";
                      const baseUrl = api.defaults.baseURL || "";
                      return (
                        <View
                          key={idx}
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            gap: 8,
                            marginBottom: 8,
                          }}
                          data-testid={`p3-iopa-slot-${idx}`}
                        >
                          <View
                            style={{
                              flex: 1,
                              backgroundColor: THEME.colors.primaryBorder,
                              padding: 8,
                              borderRadius: 8,
                            }}
                          >
                            <Text
                              style={{
                                fontSize: 13,
                                fontWeight: "600",
                                color: THEME.colors.primaryDark,
                              }}
                            >
                              {label}
                            </Text>
                          </View>
                          <View
                            style={{
                              flex: 1.5,
                              flexDirection: "row",
                              alignItems: "center",
                              gap: 6,
                            }}
                          >
                            {file ? (
                              <>
                                {file.filename.match(/\.(png|jpg|jpeg)$/i) ? (
                                  <Image
                                    source={{
                                      uri: `${baseUrl}/uploads/${file.filename}?token=${authToken}`,
                                    }}
                                    style={{
                                      width: 36,
                                      height: 36,
                                      borderRadius: 6,
                                    }}
                                    resizeMode="cover"
                                  />
                                ) : (
                                  <Ionicons
                                    name="document-attach"
                                    size={22}
                                    color={THEME.colors.success}
                                  />
                                )}
                                <TouchableOpacity accessibilityRole="button"
                                  style={{
                                    backgroundColor: THEME.colors.success,
                                    borderRadius: 8,
                                    paddingVertical: 6,
                                    paddingHorizontal: 10,
                                    flexDirection: "row",
                                    alignItems: "center",
                                    gap: 4,
                                    flex: 1,
                                  }}
                                  onPress={() =>
                                    Linking.openURL(
                                      `${baseUrl}/uploads/${file.filename}?token=${authToken}`,
                                    ).catch(() =>
                                      notify(
                                        "Error",
                                        "Could not open file",
                                      ),
                                    )
                                  }
                                  data-testid={`p3-view-iopa-${idx}`}
                                >
                                  <Text
                                    style={{
                                      color: THEME.colors.textInverse,
                                      fontSize: 12,
                                      fontWeight: "700",
                                    }}
                                    numberOfLines={1}
                                  >
                                    View
                                  </Text>
                                </TouchableOpacity>
                                <TouchableOpacity accessibilityRole="button" accessibilityLabel="Clear"
                                  onPress={() => {
                                    const u = [...iopaFiles];
                                    u[idx] = null;
                                    setIopaFiles(u);
                                  }}
                                  data-testid={`p3-remove-iopa-${idx}`}
                                >
                                  <Ionicons
                                    name="close-circle"
                                    size={22}
                                    color={THEME.colors.danger}
                                  />
                                </TouchableOpacity>
                              </>
                            ) : (
                              <TouchableOpacity accessibilityRole="button"
                                style={{
                                  backgroundColor: THEME.colors.primary,
                                  borderRadius: 8,
                                  paddingVertical: 8,
                                  paddingHorizontal: 12,
                                  flexDirection: "row",
                                  alignItems: "center",
                                  gap: 4,
                                  flex: 1,
                                  justifyContent: "center",
                                }}
                                onPress={() => pickIopaFile(idx)}
                                disabled={uploadingIdx === idx}
                                data-testid={`p3-upload-iopa-${idx}`}
                              >
                                {uploadingIdx === idx ? (
                                  <ActivityIndicator
                                    color={THEME.colors.textInverse}
                                    size="small"
                                  />
                                ) : (
                                  <>
                                    <Ionicons
                                      name="cloud-upload"
                                      size={16}
                                      color={THEME.colors.textInverse}
                                    />
                                    <Text
                                      style={{
                                        color: THEME.colors.textInverse,
                                        fontSize: 12,
                                        fontWeight: "600",
                                      }}
                                    >
                                      Upload IOPA
                                    </Text>
                                  </>
                                )}
                              </TouchableOpacity>
                            )}
                          </View>
                        </View>
                      );
                    })}
                  </View>
                )}

                {/* ISQ Value per implant - green theme */}
                {item.id === "isq_checked" && checklistState[item.id] && (
                  <View
                    style={{
                      backgroundColor: THEME.colors.successLight,
                      borderRadius: 8,
                      padding: 12,
                      marginBottom: 4,
                      borderWidth: 1,
                      borderColor: THEME.colors.successBorder,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 14,
                        fontWeight: "700",
                        color: THEME.colors.success,
                        marginBottom: 10,
                      }}
                    >
                      ISQ Values
                    </Text>
                    {isqValues.map((val, idx) => {
                      const label = implantPositions[idx]
                        ? `Implant ${implantPositions[idx]}`
                        : "Implant —";
                      return (
                        <View
                          key={idx}
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            gap: 8,
                            marginBottom: 8,
                          }}
                          data-testid={`isq-slot-${idx}`}
                        >
                          <View
                            style={{
                              flex: 1,
                              backgroundColor: THEME.colors.successBorder,
                              padding: 8,
                              borderRadius: 8,
                            }}
                          >
                            <Text
                              style={{
                                fontSize: 13,
                                fontWeight: "600",
                                color: THEME.colors.successDark,
                              }}
                            >
                              {label}
                            </Text>
                          </View>
                          <TextInput
                            style={{
                              flex: 1,
                              borderWidth: 1.5,
                              borderColor: THEME.colors.success,
                              borderRadius: 8,
                              padding: 8,
                              fontSize: 16,
                              fontWeight: "700",
                              textAlign: "center",
                              backgroundColor: THEME.colors.surface,
                            }}
                            value={val}
                            onChangeText={(text) => {
                              const updated = [...isqValues];
                              updated[idx] = text;
                              setIsqValues(updated);
                            }}
                            placeholder="e.g. 72"
                            keyboardType="decimal-pad"
                            maxLength={5}
                            data-testid={`isq-input-${idx}`}
                          />
                        </View>
                      );
                    })}
                  </View>
                )}

                {/* Healing Abutment cuff height - per implant
                    iter-357: hidden when the new per-implant HA config is
                    active (haConfig covers this per-implant). */}
                {item.id === "healing_abutment" &&
                  checklistState[item.id] &&
                  haConfig.length === 0 && (
                  <View
                    style={{
                      paddingLeft: 16,
                      paddingVertical: 8,
                      backgroundColor: THEME.colors.goldLight,
                      borderRadius: 8,
                      marginBottom: 4,
                      padding: 12,
                      borderWidth: 1,
                      borderColor: THEME.colors.goldBorder,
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
                      Cuff Height (mm)
                    </Text>
                    {healingAbutmentHeight.map((val, idx) => (
                      <View
                        key={idx}
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 10,
                          marginBottom: 8,
                        }}
                      >
                        <View
                          style={{
                            flex: 1,
                            backgroundColor: THEME.colors.warningLight,
                            padding: 8,
                            borderRadius: 8,
                          }}
                        >
                          <Text
                            style={{
                              fontSize: 13,
                              fontWeight: "600",
                              color: THEME.colors.warning,
                            }}
                          >
                            Implant {idx + 1}{implantPositions[idx] ? ` (#${implantPositions[idx]})` : ''}
                          </Text>
                        </View>
                        <TextInput
                          style={s.smallInput}
                          value={val}
                          onChangeText={(v) => {
                            const u = [...healingAbutmentHeight];
                            u[idx] = v;
                            setHealingAbutmentHeight(u);
                          }}
                          placeholder="mm"
                          keyboardType="decimal-pad"
                          maxLength={5}
                          data-testid={`healing-abutment-height-${idx}`}
                        />
                        <Text
                          style={{
                            fontSize: 13,
                            fontWeight: "600",
                            color: THEME.colors.textMuted,
                          }}
                        >
                          mm
                        </Text>
                      </View>
                    ))}
                  </View>
                )}
              </View>
            ))}
          </View>

          {/* ── Clinical / Radiographical Assessment Notes ── */}
          <View style={s.section}>
            <View style={s.sectionHeader}>
              <Ionicons
                name="document-text-outline"
                size={20}
                color={THEME.colors.teal}
              />
              <Text accessibilityRole="header" style={s.sectionTitle}>
                Clinical / Radiographical Assessment
              </Text>
            </View>

            <View style={s.field}>
              <Text style={s.label}>{notesLabel}</Text>
              <TextInput accessibilityLabel="Clinical findings, healing assessment, implant stability observations, soft tissue status"
                style={[s.input, s.textArea]}
                value={studentNotes}
                onChangeText={setStudentNotes}
                placeholder="Clinical findings, healing assessment, implant stability observations, soft tissue status..."
                multiline
                numberOfLines={4}
                data-testid="phase3-student-notes"
              />
            </View>

            {user?.role !== "implant_incharge" && (
              <Text style={s.helperText} testID="phase3-approval-helper">
                {user?.role === "supervisor"
                  ? term("Implant In-Charge remark will be added during approval.")
                  : term("Supervisor and In-Charge remarks will be added during approval.")}
              </Text>
            )}
          </View>

          {/* ── Submit ── */}
          {doneCompleted ? (
            <View
              style={{ padding: 16, paddingBottom: 32, alignItems: "center" }}
              testID="phase3-done-success"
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
                testID="phase3-view-case-link"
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
            <View style={{ padding: 16, paddingBottom: 32 }}>
              {/* Patient Photograph section — end of the phase form, just above the date. */}
              <PatientPhotographSection procedureId={String(id)} phase={3} embedded initiallyOpen />
              {/* iter-332: actual date this Phase 3 work was performed.
                  Defaults to today; up to 30 days back. */}
              <DoneDatePicker
                label="Done On (Phase 3 — Second-Stage Surgery / Healing Abutment)"
                value={doneDate}
                onChange={setDoneDate}
                testID="phase3-done-date"
                helperText="Pick the date you actually performed this step. Defaults to today; can back-date up to 30 days; future dates not allowed."
              />
              {/* iter-262: visually disabled when checklist or IOPA uploads incomplete. */}
              {(() => {
                const unansweredCount = CHECKLIST_ITEMS_FILTERED.filter(
                  (i) =>
                    i.id !== "isq_checked" &&
                    checklistState[i.id] === undefined,
                ).length;
                const pendingIopa = iopaFiles.filter((f) => f === null).length;
                const canSubmit = unansweredCount === 0 && pendingIopa === 0;
                const isInchargeSelf =
                  user?.role === "implant_incharge" &&
                  createdByRole === "implant_incharge" &&
                  user?.id === createdById;
                const p3 = getPhase3Missing();
                return (
                  <>
                    {/* UI/UX plan item 9: what is still missing, by section */}
                    <MissingItemsPanel
                      groups={[
                        { section: "Checklist", items: p3.unanswered.map((i) => i.label) },
                        { section: "IOPA radiographs", items: pendingIopa > 0 ? [`${pendingIopa} radiograph${pendingIopa > 1 ? "s" : ""} still to upload`] : [] },
                        { section: "Healing abutment", items: [
                          ...p3.haMissingIdxs.map((i: number) => `Implant ${i + 1}: configuration not complete`),
                          ...p3.haOverWordsIdxs.map((i: number) => `Implant ${i + 1}: description over ${WORDS_MAX} words`),
                        ] },
                      ]}
                    />
                    <TouchableOpacity accessibilityRole="button"
                      style={[
                        s.submitBtn,
                        loading && { opacity: 0.6 },
                        !canSubmit && {
                          backgroundColor: THEME.colors.iconMuted,
                          shadowOpacity: 0,
                        },
                      ]}
                      onPress={handleSubmit}
                      disabled={loading}
                      data-testid="phase3-submit-btn"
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
                              : "Submit Phase 3 for Approval"}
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
                        {unansweredCount > 0 && pendingIopa > 0
                          ? "Checklist + IOPA uploads incomplete — tap to see what's missing"
                          : unansweredCount > 0
                            ? `${unansweredCount} checklist item${unansweredCount > 1 ? "s" : ""} unanswered — tap to see what's missing`
                            : `${pendingIopa} IOPA upload${pendingIopa > 1 ? "s" : ""} pending — tap to see what's missing`}
                      </Text>
                    )}
                  </>
                );
              })()}
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>

      {/* ── Phase 2 Edit Request Modal ── */}
      <Modal
        visible={editModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setEditModalOpen(false)}
      >
<ToastHost />
        <View style={s.modalBackdrop}>
          <View style={s.modalSheet}>
            <View style={s.modalHeader}>
              <Text accessibilityRole="header" style={s.modalTitle}>Request Phase 2 Edit</Text>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close"
                onPress={() => setEditModalOpen(false)}
                data-testid="phase3-edit-modal-close"
              >
                <Ionicons name="close" size={22} color={THEME.colors.textMuted} />
              </TouchableOpacity>
            </View>
            <Text style={s.modalHint}>
              {term("Select what needs changing. Your Supervisor and Implant In-Charge will be notified.")}
            </Text>
            {phase2Component === "Immediate Loading Done" && (
              <TouchableOpacity accessibilityRole="checkbox" accessibilityState={{ checked: !!(editFieldsSel.prosthesis_type) }}
                style={[
                  s.modalChoice,
                  editFieldsSel.prosthesis_type && s.modalChoiceActive,
                ]}
                onPress={() =>
                  setEditFieldsSel((v) => ({
                    ...v,
                    prosthesis_type: !v.prosthesis_type,
                  }))
                }
                data-testid="phase3-edit-choice-prosthesis-type"
              >
                <Ionicons
                  name={
                    editFieldsSel.prosthesis_type
                      ? "checkbox"
                      : "square-outline"
                  }
                  size={20}
                  color={editFieldsSel.prosthesis_type ? THEME.colors.primary : THEME.colors.iconMuted}
                />
                <Text style={s.modalChoiceText}>Prosthesis Type</Text>
              </TouchableOpacity>
            )}
            {phase2Component === "Healing Abutment Placed" && (
              <TouchableOpacity accessibilityRole="checkbox" accessibilityState={{ checked: !!(editFieldsSel.healing_abutment_cuff_height) }}
                style={[
                  s.modalChoice,
                  editFieldsSel.healing_abutment_cuff_height &&
                    s.modalChoiceActive,
                ]}
                onPress={() =>
                  setEditFieldsSel((v) => ({
                    ...v,
                    healing_abutment_cuff_height:
                      !v.healing_abutment_cuff_height,
                  }))
                }
                data-testid="phase3-edit-choice-cuff-height"
              >
                <Ionicons
                  name={
                    editFieldsSel.healing_abutment_cuff_height
                      ? "checkbox"
                      : "square-outline"
                  }
                  size={20}
                  color={
                    editFieldsSel.healing_abutment_cuff_height
                      ? THEME.colors.primary
                      : THEME.colors.iconMuted
                  }
                />
                <Text style={s.modalChoiceText}>
                  Healing Abutment Cuff Height
                </Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity accessibilityRole="checkbox" accessibilityState={{ checked: !!(editFieldsSel.other) }}
              style={[
                s.modalChoice,
                editFieldsSel.other && s.modalChoiceActive,
              ]}
              onPress={() =>
                setEditFieldsSel((v) => ({ ...v, other: !v.other }))
              }
              data-testid="phase3-edit-choice-other"
            >
              <Ionicons
                name={editFieldsSel.other ? "checkbox" : "square-outline"}
                size={20}
                color={editFieldsSel.other ? THEME.colors.primary : THEME.colors.iconMuted}
              />
              <Text style={s.modalChoiceText}>Other</Text>
            </TouchableOpacity>
            <Text style={[s.label, { marginTop: 12 }]}>
              Note to reviewer (optional)
            </Text>
            <TextInput accessibilityLabel="Note to reviewer (optional)"
              style={[s.input, s.textArea]}
              value={editNote}
              onChangeText={setEditNote}
              placeholder="Briefly describe what's wrong and what should change..."
              multiline
              maxLength={500}
              data-testid="phase3-edit-note-input"
            />
            <View style={{ flexDirection: "row", gap: 10, marginTop: 14 }}>
              <TouchableOpacity accessibilityRole="button"
                style={[s.modalBtn, s.modalCancel]}
                onPress={() => setEditModalOpen(false)}
                disabled={editSubmitting}
              >
                <Text style={s.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity accessibilityRole="button"
                style={[
                  s.modalBtn,
                  s.modalSubmit,
                  editSubmitting && { opacity: 0.6 },
                ]}
                onPress={submitEditRequest}
                disabled={editSubmitting}
                data-testid="phase3-edit-submit-btn"
              >
                {editSubmitting ? (
                  <ActivityIndicator color={THEME.colors.textInverse} />
                ) : (
                  <Text style={s.modalSubmitText}>Send Request</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: THEME.colors.background },
  scroll: { paddingBottom: 32 },
  pageTitle: {
    fontSize: 20,
    fontWeight: "700",
    color: THEME.colors.primaryDark,
    textAlign: "center",
    paddingVertical: 16,
    letterSpacing: 0.3,
  },
  infoBox: {
    flexDirection: "row",
    backgroundColor: THEME.colors.primaryLight,
    margin: 16,
    padding: 16,
    borderRadius: 14,
    gap: 10,
    borderWidth: 1.5,
    borderColor: THEME.colors.primaryBorder,
    shadowColor: THEME.colors.primary,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 4,
    elevation: 2,
  },
  infoText: { flex: 1, fontSize: 13, color: THEME.colors.primary, lineHeight: 20 },
  section: {
    backgroundColor: THEME.colors.surface,
    marginHorizontal: 16,
    marginBottom: 16,
    borderRadius: 16,
    padding: 18,
    borderWidth: 1,
    borderColor: THEME.colors.border,
    shadowColor: THEME.colors.primary,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 3,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 14,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: THEME.colors.primary,
    letterSpacing: 0.3,
  },
  checkRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.borderLight,
  },
  checkLabel: { flex: 1, fontSize: 14, color: THEME.colors.text, lineHeight: 20 },
  inlineInput: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingLeft: 32,
    paddingVertical: 8,
    backgroundColor: THEME.colors.background,
    borderRadius: 10,
    marginBottom: 4,
  },
  inlineLabel: { fontSize: 13, fontWeight: "600", color: THEME.colors.primary },
  smallInput: {
    width: 90,
    borderWidth: 1.5,
    borderColor: THEME.colors.primary,
    borderRadius: 10,
    padding: 8,
    fontSize: 16,
    fontWeight: "700",
    textAlign: "center",
    backgroundColor: THEME.colors.surface,
  },
  field: { marginBottom: 14 },
  label: {
    fontSize: 13,
    fontWeight: "600",
    color: THEME.colors.primary,
    marginBottom: 6,
    letterSpacing: 0.2,
  },
  input: {
    borderWidth: 1.5,
    borderColor: THEME.colors.borderStrong,
    borderRadius: 10,
    padding: 12,
    fontSize: 14,
    backgroundColor: THEME.colors.surfaceSubtle,
    minHeight: 44,
  },
  textArea: { minHeight: 100, textAlignVertical: "top" },
  helperText: {
    fontSize: 12,
    color: THEME.colors.textMuted,
    fontStyle: "italic",
    marginTop: 4,
  },
  submitBtn: {
    flexDirection: "row",
    backgroundColor: THEME.colors.primary,
    borderRadius: 14,
    padding: 16,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    shadowColor: THEME.colors.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 10,
    elevation: 5,
  },
  submitText: {
    color: THEME.colors.textInverse,
    fontSize: 16,
    fontWeight: "700",
    letterSpacing: 0.5,
  },
  requestEditBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    alignSelf: "flex-start",
    marginTop: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: THEME.colors.warningBorder,
    backgroundColor: THEME.colors.warningLight,
  },
  requestEditBtnText: {
    fontSize: 12.5,
    fontWeight: "700",
    color: THEME.colors.warning,
    letterSpacing: 0.2,
  },
  cancelRequestBtn: {
    alignSelf: "flex-start",
    marginTop: 10,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: THEME.colors.borderStrong,
    backgroundColor: THEME.colors.surface,
  },
  cancelRequestText: { fontSize: 12, fontWeight: "600", color: THEME.colors.textMuted },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(13,71,161,0.35)",
    justifyContent: "flex-end",
  },
  modalSheet: {
    backgroundColor: THEME.colors.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
    maxHeight: "85%",
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  modalTitle: { fontSize: 17, fontWeight: "800", color: THEME.colors.primaryDark },
  modalHint: {
    fontSize: 13,
    color: THEME.colors.textSecondary,
    marginBottom: 14,
    lineHeight: 19,
  },
  modalChoice: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: THEME.colors.border,
    marginBottom: 8,
  },
  modalChoiceActive: { borderColor: THEME.colors.primary, backgroundColor: THEME.colors.primaryLight },
  modalChoiceText: { fontSize: 14, fontWeight: "600", color: THEME.colors.textBody },
  modalBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: "center",
  },
  modalCancel: { backgroundColor: THEME.colors.surfaceMuted },
  modalCancelText: { fontSize: 14, fontWeight: "700", color: THEME.colors.textSecondary },
  modalSubmit: { backgroundColor: THEME.colors.primary },
  modalSubmitText: { fontSize: 14, fontWeight: "700", color: THEME.colors.textInverse },
});
