import { appRole, term } from '@/utils/clinic';
import { THEME } from '@/constants/theme';
import React, { useState, useEffect, useRef } from 'react';
import { View, Text, TextInput, StyleSheet, KeyboardAvoidingView, Platform, ActivityIndicator } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import ScrollView from '@/components/KeyboardAwareScrollView';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import api, { getAuthFileUrl } from '../../../utils/api';
import { useAuth } from '../../../contexts/AuthContext';
import { PhaseHeader } from '../../../components/PhaseHeader';
import PatientPhotographSection from '@/components/photos/PatientPhotographSection';
import SaveDraftButton from '../../../components/SaveDraftButton';
import {
  draftStorageKey,
  loadDraft,
  clearDraft,
  useDraftAutosave,
  useUnsavedChangesGuard,
} from '../../../utils/draftAutosave';
import { isOnlineNow, isNetworkError, OFFLINE_SUBMIT_TITLE, OFFLINE_SUBMIT_MESSAGE } from '../../../utils/connectivity';

// iter-Jun-2026 (v13, Chunk D, Ask 1): PhaseTabbedAutoFetch removed from Phase 4 Step 2.
import { Ionicons } from '@expo/vector-icons';
import { CHECKLIST_DATA } from '../../../constants/checklist';
import { showUploadPicker } from '../../../utils/uploadPicker';
import RadiographCompare from '../../../components/RadiographCompare';
import DoneDatePicker, { todayIso } from '../../../components/DoneDatePicker';
import { notify } from '../../../utils/toast';
import TorqueSection, { type TorqueHandle } from '../../../components/torque/TorqueSection';
import MissingItemsPanel from '../../../components/MissingItemsPanel';

const TRIAL_ITEMS = CHECKLIST_DATA.prosthetic_phase.step2.items;
const FULL_ARCH_TYPES = new Set(['All on 4', 'All on 6', 'All on X', 'Implant Overdenture']);

type Upload = { filename: string; original_name: string; content_type: string };
type LabeledUpload = Upload & { label: string };

export default function Phase4Step2Screen() {
  const { id } = useLocalSearchParams();
  const router = useRouter();
  const { user } = useAuth();
  const isFaculty = user?.role === 'supervisor' || user?.role === 'implant_incharge';
  const notesLabel = isFaculty ? "Operator's Notes" : term("Student Notes");
  const [loading, setLoading] = useState(false);
  // Final prosthesis screw torque: the prosthesis is placed in this step, so it is recorded here and posted after the submit.
  const torqueRef = useRef<TorqueHandle>(null);
  const [completed, setCompleted] = useState(false);
  // iter-332: actual date Phase 4 Step 2 (trial / delivery) was performed
  const [doneDate, setDoneDate] = useState<string>(todayIso());

  // Procedure context
  const [procedure, setProcedure] = useState<any>(null);
  const [loadingProc, setLoadingProc] = useState(true);

  // Form state
  const [trialChecklist, setTrialChecklist] = useState<Record<string, boolean>>({});
  const [studentNotes, setStudentNotes] = useState('');
  const [confirmed, setConfirmed] = useState(false);

  // Imaging uploads
  const [iopaUploads, setIopaUploads] = useState<Record<string, Upload>>({});
  const [opgUpload, setOpgUpload] = useState<Upload | null>(null);
  const [iopaUploadingFor, setIopaUploadingFor] = useState<string | null>(null);
  const [opgUploading, setOpgUploading] = useState(false);

  // Prosthesis photos: 2 mandatory pre-labeled + dynamic extras
  const [prosthesisPhotos, setProsthesisPhotos] = useState<(LabeledUpload | null)[]>([
    null, null,
  ]);
  // iter-388: Baseline Probing Depth of Peri-implant Soft Tissue — per site
  const [baselineProbing, setBaselineProbing] = useState<Record<string, Record<string, string>>>({});
  const [photoLabels, setPhotoLabels] = useState<string[]>(['Frontal view', 'Occlusal view']);
  const [photoUploadingIdx, setPhotoUploadingIdx] = useState<number | null>(null);

  // iter-341: active-implants set — populated in parallel with the case load
  // so failed-non-replaced implants disappear from Phase 4 Step 2 questions.
  const [activeTeeth, setActiveTeeth] = useState<Set<string> | null>(null);

  // ── Local draft autosave (survives backgrounding / navigating away before
  // final Submit) — see utils/draftAutosave.ts. Only user-edited fields are
  // captured; server-sourced reference data (`procedure`, implant positions)
  // is re-fetched fresh every time via loadProcedure().
  const [screenLoaded, setScreenLoaded] = useState(false);
  const draftKey = draftStorageKey('phase4step2', String(id), user?.id);
  const getDraftSnapshot = () => ({
    doneDate,
    trialChecklist,
    studentNotes,
    confirmed,
    iopaUploads,
    opgUpload,
    prosthesisPhotos,
    baselineProbing,
    photoLabels,
  });
  const applyDraftSnapshot = (d: Record<string, any>) => {
    if (d.doneDate !== undefined) setDoneDate(d.doneDate);
    if (d.trialChecklist !== undefined) setTrialChecklist(d.trialChecklist);
    if (d.studentNotes !== undefined) setStudentNotes(d.studentNotes);
    if (d.confirmed !== undefined) setConfirmed(d.confirmed);
    if (d.iopaUploads !== undefined) setIopaUploads(d.iopaUploads);
    if (d.opgUpload !== undefined) setOpgUpload(d.opgUpload);
    if (d.prosthesisPhotos !== undefined) setProsthesisPhotos(d.prosthesisPhotos);
    if (d.baselineProbing !== undefined) setBaselineProbing(d.baselineProbing);
    if (d.photoLabels !== undefined) setPhotoLabels(d.photoLabels);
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
    (async () => {
      try {
        const res = await api.get(`/procedures/${id}`);
        setProcedure(res.data);
        // Fetch active implants; if the survival review hasn't been submitted
        // the backend returns every Phase 2 implant so behavior is unchanged.
        try {
          const act = await api.get(`/procedures/${id}/active-implants`);
          const teeth = (act.data?.active || [])
            .map((im: any) => String(im.tooth_number || im.tooth || im.position || '').trim())
            .filter(Boolean);
          if (teeth.length > 0) setActiveTeeth(new Set(teeth));
        } catch {/* non-fatal */}
      } catch (e: any) {
        notify('Error', e?.response?.data?.detail || 'Failed to load case');
      } finally {
        setLoadingProc(false);
      }

      // Overlay any locally-saved draft on top of the server prefill.
      const draft = await loadDraft(draftKey);
      if (draft) applyDraftSnapshot(draft);
      setScreenLoaded(true);
    })();
  }, [id]);

  // iter-225: For existing-implant cases the original procedure type lives
  // on `original_procedure_type` (the wizard maps it back to "Existing Implant"
  // for the form picker). Honour both fields when deciding full-arch.
  const effectiveProcType = procedure?.case_origin === 'existing_implants' && procedure?.original_procedure_type
    ? procedure.original_procedure_type
    : procedure?.implant_procedure_type;
  const isFullArch = procedure && FULL_ARCH_TYPES.has(effectiveProcType);
  // iter-Jun-2026 (v13, Chunk H, Asks 1 & 2): Split Post-Delivery imaging by
  // implant modality. Conventional implants use IOPA (per-tooth), Zygoma /
  // Pterygoid implants use whole-arch OPG. When a case mixes both, we
  // render two separate sections and require both. Baseline-radiograph
  // comparison is only meaningful for Conventional implants — Zygoma /
  // Pterygoid have no per-implant IOPA history to diff against.
  const isZygPtrPosition = (pos: string): boolean => {
    const p = String(pos || '');
    return p.startsWith('ZR') || p.startsWith('ZL') || p.startsWith('PR') || p.startsWith('PL');
  };
  // iter-225: implant positions fall back to existing_implants[].tooth when
  // the case originated as "Existing Implant" — implant_plans[] is empty
  // for those cases because the surgery was historical.
  // iter-341: filter to active implants (survivors + revisions).
  const implantPositions: string[] = (() => {
    const fromPlans = (procedure?.implant_plans || [])
      .map((p: any) => String(p.position || ''))
      .filter(Boolean);
    const raw = fromPlans.length > 0
      ? fromPlans
      : procedure?.case_origin === 'existing_implants'
        ? (procedure?.existing_implants || []).map((r: any) => String(r.tooth || '')).filter(Boolean)
        : [];
    return activeTeeth ? raw.filter((pos: string) => activeTeeth.has(pos)) : raw;
  })();
  // iter-Jun-2026 (v13, Chunk H): derived positions for the split imaging
  // sections. `iopaImplantPositions` are Conventional (per-tooth IOPA);
  // `zygPtrImplantPositions` are Zygoma / Pterygoid (whole-arch OPG).
  const iopaImplantPositions = implantPositions.filter(p => !isZygPtrPosition(p));
  const zygPtrImplantPositions = implantPositions.filter(p => isZygPtrPosition(p));
  const needsOpg = isFullArch || zygPtrImplantPositions.length > 0;
  // iter-Jun-2026 (v13, Chunk H, Ask 2 hotfix): Pure Conventional full-arch
  // (All on 4/6/X) uses OPG only — hide IOPA there too. IOPA remains for
  // pure non-full-arch Conventional cases AND for mixed cases (where the
  // Conventional implants still need per-tooth IOPA alongside the OPG).
  const needsIopa = iopaImplantPositions.length > 0 && (zygPtrImplantPositions.length > 0 || !isFullArch);
  // Baseline comparison is available whenever the case has at least one
  // Conventional implant (per-tooth IOPA history exists). Mixed Zyg+Ptr+Conv
  // cases still get the compare — only the Conventional implants are
  // included via `positionFilter` on the RadiographCompare component.
  const supportsBaselineCompare = iopaImplantPositions.length > 0;
  const isInchargeSelfCreated =
    user?.role === 'implant_incharge'
    && appRole(procedure?.created_by_role) === 'implant_incharge'
    && user?.id === procedure?.created_by_id
    // Only when no DIFFERENT supervisor is assigned — otherwise the
    // supervisor must approve separately (backend enforces the same rule).
    && (!procedure?.supervisor_id || procedure?.supervisor_id === user?.id);

  const submitLabel = isInchargeSelfCreated ? 'Done' : 'Submit for Final Approval';

  const uploadFile = async (mimeAccept: string[]): Promise<Upload | null> => {
    const picked = await showUploadPicker(mimeAccept);
    if (!picked) return null;
    // iter-317: RN-Web bug fix.  On web, FormData rejects the
    // `{ uri, name, type }` shape that mobile recognises — it just
    // string-coerces it to "[object Object]", so the backend never sees
    // a file and silently 422s.  Convert the picked URI to a real Blob
    // before appending (same pattern as `/forum/[threadId].tsx`).
    const fp = new FormData();
    const filename = picked.name || 'upload.jpg';
    const mime = picked.type || 'application/octet-stream';
    if (Platform.OS === 'web') {
      const blob = await fetch(picked.uri).then(r => r.blob());
      fp.append('file', blob, filename);
    } else {
      fp.append('file', { uri: picked.uri, name: filename, type: mime } as any);
    }
    const res = await api.post('/uploads/media-temp', fp, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return res.data as Upload;
  };

  const pickIopa = async (position: string) => {
    setIopaUploadingFor(position);
    try {
      const up = await uploadFile(['image/png', 'image/jpeg', 'image/heic', 'image/heif', 'application/pdf']);
      if (up) setIopaUploads(prev => ({ ...prev, [position]: up }));
    } catch (e: any) {
      notify('Upload Failed', e?.response?.data?.detail || 'Could not upload IOPA');
    } finally {
      setIopaUploadingFor(null);
    }
  };

  const pickOpg = async () => {
    setOpgUploading(true);
    try {
      const up = await uploadFile(['image/png', 'image/jpeg', 'image/heic', 'image/heif', 'application/pdf']);
      if (up) setOpgUpload(up);
    } catch (e: any) {
      notify('Upload Failed', e?.response?.data?.detail || 'Could not upload OPG');
    } finally {
      setOpgUploading(false);
    }
  };

  const pickPhoto = async (idx: number) => {
    setPhotoUploadingIdx(idx);
    try {
      const up = await uploadFile(['image/png', 'image/jpeg', 'image/heic', 'image/heif']);
      if (up) {
        setProsthesisPhotos(prev => {
          const next = [...prev];
          next[idx] = { ...up, label: photoLabels[idx] || `Photo ${idx + 1}` };
          return next;
        });
      }
    } catch (e: any) {
      notify('Upload Failed', e?.response?.data?.detail || 'Could not upload photo');
    } finally {
      setPhotoUploadingIdx(null);
    }
  };

  const addPhotoSlot = () => {
    setProsthesisPhotos(prev => [...prev, null]);
    setPhotoLabels(prev => [...prev, '']);
  };

  const removePhotoSlot = (idx: number) => {
    setProsthesisPhotos(prev => prev.filter((_, i) => i !== idx));
    setPhotoLabels(prev => prev.filter((_, i) => i !== idx));
  };

  const updatePhotoLabel = (idx: number, label: string) => {
    setPhotoLabels(prev => prev.map((l, i) => (i === idx ? label : l)));
    setProsthesisPhotos(prev => prev.map((p, i) => (p && i === idx ? { ...p, label } : p)));
  };

  const callApproveForSelfCreated = async () => {
    // After Phase 4 Step 2 submit, status becomes 'pending_final_delivery'.
    // Auto-approve via the Step 2 approve endpoint.
    try {
      await api.post(`/procedures/${id}/stage2/prosthetic/step2/approve`, {
        action: 'approve',
        comment: '',
      });
    } catch (e: any) {
      // Non-fatal: case still in pending state if approve fails; user gets normal flow
      notify('Auto-approve note', e?.response?.data?.detail || 'Submit succeeded, but auto-approval did not run. Please approve from the case page.');
    }
  };

  const handleSubmit = async () => {
    // UI/UX plan item 4: never lose a submission to a dropped connection.
    if (!(await isOnlineNow())) {
      await saveNow();
      notify(OFFLINE_SUBMIT_TITLE, OFFLINE_SUBMIT_MESSAGE);
      return;
    }
    const unchecked = TRIAL_ITEMS.filter(i => !trialChecklist[i.id]);
    if (unchecked.length > 0) {
      notify('Checklist Incomplete', `Please complete: ${unchecked[0].label}`);
      return;
    }
    if (!confirmed) {
      notify('Confirmation Required', 'Please confirm the prosthesis delivery statement.');
      return;
    }
    // iter-Jun-2026 (v13, Chunk H, Ask 2): Modality-aware imaging
    // validation. OPG required if the case has any Zygoma/Pterygoid
    // implants OR is a Conventional full-arch. IOPA required only for
    // Conventional implants — mixed cases must supply both.
    if (needsOpg && !opgUpload) {
      notify('OPG Required',
        zygPtrImplantPositions.length > 0
          ? 'Upload the Post-Delivery OPG for the Zygoma / Pterygoid implants.'
          : 'Upload the Post-Delivery OPG for this full-arch case.',
      );
      return;
    }
    if (needsIopa) {
      const missing = iopaImplantPositions.filter(pos => !iopaUploads[pos]);
      if (missing.length > 0) {
        notify('IOPA Required', `Upload IOPA for implant: ${missing.join(', ')}`);
        return;
      }
    }
    const validPhotos = prosthesisPhotos.filter((p): p is LabeledUpload => !!p);
    if (validPhotos.length < 2) {
      notify('Prosthesis Photos Required', 'Upload at least 2 final intraoral prosthesis photos.');
      return;
    }
    // Ensure every photo has a label
    if (validPhotos.some(p => !p.label || !p.label.trim())) {
      notify('Photo Label Required', 'Every uploaded prosthesis photo needs a descriptive label.');
      return;
    }

    const torqueBody = torqueRef.current?.collect();
    if (torqueBody === false) return;

    setLoading(true);
    try {
      await api.post(`/procedures/${id}/stage2/prosthetic/step2`, {
        trial_checklist: trialChecklist,
        student_notes: studentNotes || null,
        confirmation_statement: confirmed,
        // iter-Jun-2026 (v13, Chunk H, Ask 2): send whichever modalities
        // are applicable. Mixed cases send BOTH iopa_uploads (Conventional
        // implants only) AND opg_upload.
        iopa_uploads: needsIopa ? iopaUploads : null,
        opg_upload: needsOpg ? opgUpload : null,
        prosthesis_photos: validPhotos,
        baseline_probing_depths: Object.keys(baselineProbing).length > 0 ? baselineProbing : null,
        // iter-332: actual delivery date (defaults to today)
        done_date: doneDate || null,
      });

      if (torqueBody) {
        try {
          await api.post(`/procedures/${id}/screw-torque`, { ...torqueBody, visit_date: doneDate || undefined });
        } catch (e: any) {
          notify('Torque not saved', `${e?.response?.data?.detail || 'The final delivery was submitted, but the screw torque was not saved.'} Open the case and add it under Phase 4 Step 2.`);
        }
      }
      if (torqueBody === null && implantPositions.length > 0) notify('Torque not saved', 'The torque section had not loaded. Open the case and add it under Phase 4 Step 2.');
      await clearDraft(draftKey);
      if (isInchargeSelfCreated) {
        await callApproveForSelfCreated();
      }
      setCompleted(true);
    } catch (error: any) {
      if (isNetworkError(error)) {
        await saveNow();
        notify(OFFLINE_SUBMIT_TITLE, OFFLINE_SUBMIT_MESSAGE);
      } else {
        notify('Error', error.response?.data?.detail || 'Failed to submit');
      }
    } finally {
      setLoading(false);
    }
  };

  // ── Success / Done state ──
  if (completed) {
    return (
      <SafeAreaView style={s.container} edges={['top', 'bottom']}>
        <PhaseHeader title="Phase 4 - Prosthetic Rehabilitation" subtitle="Step 2 of 2: Final Restoration" />
        <View style={s.successWrap}>
          <View style={{ paddingHorizontal: 28, paddingVertical: 12, borderRadius: 999, backgroundColor: THEME.colors.successLight, borderWidth: 1.5, borderColor: THEME.colors.success, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Ionicons name="checkmark-circle" size={20} color={THEME.colors.successDark} />
            <Text style={{ fontSize: 15, fontWeight: '800', color: THEME.colors.successDark, letterSpacing: 0.5 }}>Approved</Text>
          </View>
          <TouchableOpacity accessibilityRole="button" onPress={() => router.replace(`/procedures/${id}`)} style={{ marginTop: 14 }} testID="phase4-step2-view-case-link">
            <Text style={{ color: THEME.colors.primary, fontWeight: '600', fontSize: 14, textDecorationLine: 'underline' }}>View Case</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  if (loadingProc) {
    return (
      <SafeAreaView style={s.container}>
        <PhaseHeader title="Phase 4 - Prosthetic Rehabilitation" subtitle="Step 2 of 2: Final Restoration" />
        <View style={s.successWrap}><ActivityIndicator size="large" color={THEME.colors.primary} /></View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={s.container} edges={['top', 'bottom']}>
      <SaveDraftButton onSave={saveNow} lastSavedAt={lastSavedAt} />
      <PhaseHeader title="Phase 4 - Prosthetic Rehabilitation" subtitle="Step 2 of 2: Final Restoration" testID="phase4-step2-submit-header" />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={s.scroll} nestedScrollEnabled>
          {/* iter-Jun-2026 (v13, Chunk D, Ask 1): Zygoma/Pterygoid/Conventional
              3-tab sub-view removed from Phase 4 Step 2. */}
          {/* iter-Jun-2026 (v13, Chunk I, Ask 1): Baseline compare now
              available whenever the case has ANY Conventional implants —
              mixed Zygoma/Pterygoid + Conventional cases too. The
              positionFilter restricts the compare view to only the
              Conventional implants (Zyg/Ptr have no per-tooth IOPA to
              diff against). */}
          {supportsBaselineCompare && (
            <RadiographCompare
              procedure={procedure}
              iopaUploads={iopaUploads}
              opgUpload={opgUpload}
              positionFilter={(pos: string) => !isZygPtrPosition(pos)}
            />
          )}

          <View style={s.infoBox}>
            <Ionicons name="star" size={22} color={THEME.colors.warning} />
            <Text style={s.infoText}>
              This is the final step. Complete the trial and delivery checklist, attach the post-delivery imaging and final prosthesis photos to finalize the treatment.
            </Text>
          </View>

          {/* ── Trial Checklist ── */}
          <View style={s.section}>
            <View style={s.sectionHeader}>
              <Ionicons name="flask-outline" size={20} color={THEME.colors.warning} />
              <Text accessibilityRole="header" style={s.sectionTitle}>Trial and Delivery Checklist <Text style={{ color: THEME.colors.danger }}>*</Text></Text>
            </View>
            {TRIAL_ITEMS.map(item => (
              <View key={item.id} style={s.checkRow}>
                <Text style={[s.checkLabel, { flex: 1 }]}>{item.label}</Text>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  {['Yes', 'No'].map(opt => (
                    <TouchableOpacity accessibilityRole="button" key={opt}
                      style={[{ paddingHorizontal: 16, paddingVertical: 8, borderRadius: 8, borderWidth: 1.5, borderColor: THEME.colors.borderStrong, backgroundColor: THEME.colors.surfaceSubtle, minWidth: 50, alignItems: 'center' as const },
                        trialChecklist[item.id] === true && opt === 'Yes' && { borderColor: THEME.colors.success, backgroundColor: THEME.colors.success },
                        trialChecklist[item.id] === false && opt === 'No' && { borderColor: THEME.colors.danger, backgroundColor: THEME.colors.danger }]}
                      onPress={() => setTrialChecklist(prev => ({ ...prev, [item.id]: opt === 'Yes' }))}>
                      <Text style={[{ fontSize: 13, color: THEME.colors.textSecondary, fontWeight: '600' as const },
                        (trialChecklist[item.id] === true && opt === 'Yes') || (trialChecklist[item.id] === false && opt === 'No') ? { color: THEME.colors.textInverse } : {}]}>{opt}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            ))}
          </View>

          {/* ── Imaging: OPG (Zyg/Ptr or full-arch) and/or IOPA (Conventional) ── */}
          {/* iter-Jun-2026 (v13, Chunk H, Ask 2): section splits by
              modality — pure Zygoma/Pterygoid → OPG only, pure Conventional
              → IOPA only (per implant), mixed → both blocks. */}
          {needsOpg && (
            <View style={s.section} testID="phase4-step2-opg-section">
              <View style={s.sectionHeader}>
                <Ionicons name="images-outline" size={20} color={THEME.colors.primaryDark} />
                <Text accessibilityRole="header" style={[s.sectionTitle, { flex: 1, flexShrink: 1, flexWrap: 'wrap' }]}>
                  Post-Delivery OPG{zygPtrImplantPositions.length > 0 ? ' (Zygoma / Pterygoid)' : ''}
                  <Text style={{ color: THEME.colors.danger }}> *</Text>
                </Text>
              </View>
              <View style={s.uploadRow}>
                {opgUpload ? (
                  <>
                    <TouchableOpacity accessibilityRole="button" style={s.viewBtn}
                      onPress={async () => {
                        const url = await getAuthFileUrl(`/uploads/${opgUpload.filename}`);
                        if (Platform.OS === 'web') window.open(url, '_blank');
                      }}
                      testID="opg-view-btn">
                      <Ionicons name="document-text" size={16} color={THEME.colors.primaryDark} />
                      <Text style={s.viewBtnText} numberOfLines={1}>{opgUpload.original_name}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity accessibilityRole="button" accessibilityLabel="Clear" onPress={() => setOpgUpload(null)} testID="opg-remove-btn">
                      <Ionicons name="close-circle" size={24} color={THEME.colors.danger} />
                    </TouchableOpacity>
                  </>
                ) : (
                  <TouchableOpacity accessibilityRole="button" style={s.uploadBtn} onPress={pickOpg} disabled={opgUploading} testID="opg-upload-btn">
                    {opgUploading ? <ActivityIndicator color={THEME.colors.primaryDark} /> : (
                      <>
                        <Ionicons name="cloud-upload-outline" size={18} color={THEME.colors.primaryDark} />
                        <Text style={s.uploadBtnText}>Upload OPG</Text>
                      </>
                    )}
                  </TouchableOpacity>
                )}
              </View>
            </View>
          )}

          {needsIopa && (
            <View style={s.section} testID="phase4-step2-iopa-section">
              <View style={s.sectionHeader}>
                <Ionicons name="images-outline" size={20} color={THEME.colors.primaryDark} />
                <Text accessibilityRole="header" style={[s.sectionTitle, { flex: 1, flexShrink: 1, flexWrap: 'wrap' }]}>
                  Post-Delivery IOPA (per implant){zygPtrImplantPositions.length > 0 ? ' — Conventional Implants' : ''}
                  <Text style={{ color: THEME.colors.danger }}> *</Text>
                </Text>
              </View>
              {iopaImplantPositions.length === 0 && (
                <Text style={s.helperText}>No Conventional implants on this case — IOPA upload is skipped.</Text>
              )}
              {/* iter-Jun-2026 (v13, Chunk I, Ask 2): Mirror the Phase 2 IOPA
                  row style — implant-label on the left ("Implant 12"), a
                  compact upload / view / remove control cluster on the
                  right. Uses the same visual language so students see a
                  consistent flow between phases. */}
              {iopaImplantPositions.map(pos => {
                const up = iopaUploads[pos];
                return (
                  <View key={pos} style={s.iopaRow} testID={`iopa-row-${pos}`}>
                    <View style={s.iopaLabelWrap}>
                      <Text style={s.iopaLabelText}>Implant {pos}</Text>
                    </View>
                    <View style={s.iopaActionWrap}>
                      {up ? (
                        <>
                          <TouchableOpacity accessibilityRole="button"
                            style={s.iopaViewBtn}
                            onPress={async () => {
                              const url = await getAuthFileUrl(`/uploads/${up.filename}`);
                              if (Platform.OS === 'web') window.open(url, '_blank');
                            }}
                            testID={`iopa-view-${pos}`}
                          >
                            <Ionicons name="document-attach" size={16} color={THEME.colors.textInverse} />
                            <Text style={s.iopaViewBtnText} numberOfLines={1}>View IOPA</Text>
                          </TouchableOpacity>
                          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Clear" onPress={() => setIopaUploads(prev => { const c = { ...prev }; delete c[pos]; return c; })} testID={`iopa-remove-${pos}`}>
                            <Ionicons name="close-circle" size={22} color={THEME.colors.danger} />
                          </TouchableOpacity>
                        </>
                      ) : (
                        <TouchableOpacity accessibilityRole="button"
                          style={s.iopaUploadBtn}
                          onPress={() => pickIopa(pos)}
                          disabled={iopaUploadingFor === pos}
                          testID={`iopa-upload-${pos}`}
                        >
                          {iopaUploadingFor === pos ? (
                            <ActivityIndicator color={THEME.colors.textInverse} size="small" />
                          ) : (
                            <>
                              <Ionicons name="cloud-upload" size={16} color={THEME.colors.textInverse} />
                              <Text style={s.iopaUploadBtnText}>Upload IOPA</Text>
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

          {/* ── Notes ── */}
          <View style={s.section}>
            <View style={s.sectionHeader}>
              <Ionicons name="document-text-outline" size={20} color={THEME.colors.teal} />
              <Text accessibilityRole="header" style={s.sectionTitle}>Notes</Text>
            </View>
            <View style={s.field}>
              <Text style={s.label}>{notesLabel}</Text>
              <TextInput accessibilityLabel="Final observations, occlusion notes, delivery notes" style={[s.input, s.textArea]} value={studentNotes} onChangeText={setStudentNotes}
                placeholder="Final observations, occlusion notes, delivery notes..."
                multiline numberOfLines={4} testID="phase4-step2-notes" />
            </View>
            {user?.role !== 'implant_incharge' && (
              <Text style={s.helperText} testID="phase4-step2-approval-helper">
                {user?.role === 'supervisor'
                  ? term('Implant In-Charge remark will be added during approval.')
                  : term('Supervisor and In-Charge remarks added during approval.')}
              </Text>
            )}
          </View>

          {/* ── Confirmation Statement ── */}
          <View style={s.section}>
            <View style={s.sectionHeader}>
              <Ionicons name="shield-checkmark-outline" size={20} color={THEME.colors.successDark} />
              <Text accessibilityRole="header" style={s.sectionTitle}>Confirmation</Text>
            </View>
            <Text style={[s.confirmText, { marginBottom: 12 }]}>
              I hereby confirm that the prosthesis has been delivered to the patient, all trial procedures have been completed satisfactorily, and the treatment is ready for final sign-off.
            </Text>
            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
              <Text style={{ fontSize: 14, fontWeight: '600', color: THEME.colors.text, flex: 1 }}>Treatment Confirmed Complete</Text>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                {['Yes', 'No'].map(opt => (
                  <TouchableOpacity accessibilityRole="button" key={opt}
                    style={[{ paddingHorizontal: 16, paddingVertical: 8, borderRadius: 8, borderWidth: 1.5, borderColor: THEME.colors.borderStrong, backgroundColor: THEME.colors.surfaceSubtle, minWidth: 50, alignItems: 'center' as const },
                      confirmed === true && opt === 'Yes' && { borderColor: THEME.colors.success, backgroundColor: THEME.colors.success },
                      confirmed === false && opt === 'No' && { borderColor: THEME.colors.danger, backgroundColor: THEME.colors.danger }]}
                    onPress={() => setConfirmed(opt === 'Yes')}>
                    <Text style={[{ fontSize: 13, color: THEME.colors.textSecondary, fontWeight: '600' as const },
                      (confirmed === true && opt === 'Yes') || (confirmed === false && opt === 'No') ? { color: THEME.colors.textInverse } : {}]}>{opt}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          </View>

          {/* ── iter-388: Baseline Probing Depth of Peri-implant Soft Tissue ── */}
          <View style={s.section} testID="baseline-probing-section">
            {/* iter-Jun-2026 (v13, Chunk H, Ask 3): title was overflowing the
                card because sectionHeader is a flex row without wrapping —
                the info button + long title exceeded the width. Wrap Title
                in a flexible container so it wraps to a second line and
                stays inside the card. */}
            <View style={[s.sectionHeader, { alignItems: 'flex-start' }]}>
              <Ionicons name="analytics-outline" size={20} color={THEME.colors.primaryDark} style={{ marginTop: 2 }} />
              <Text accessibilityRole="header" style={[s.sectionTitle, { flex: 1, flexShrink: 1, flexWrap: 'wrap' }]}>
                Baseline Probing Depth of Peri-implant Soft Tissue
              </Text>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="More information"
                onPress={() => notify(
                  'Baseline Probing Depth',
                  'Baseline probing depth is one of the most important criteria to evaluate the success of the treatment during follow up appointments. The baseline probing depth is measured after successful placement of the prosthesis and compared over follow up recall and maintenance appointments.'
                )}
                testID="baseline-probing-info-btn"
                style={{ marginTop: 2 }}
              >
                <Ionicons name="information-circle-outline" size={20} color={THEME.colors.primary} />
              </TouchableOpacity>
            </View>
            {(implantPositions.length > 0 ? implantPositions : ['']).map(pos => (
              <View key={pos || 'case'} style={{ marginBottom: 14 }}>
                {pos ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                    <View style={s.toothBadge}><Text style={s.toothBadgeText}>{pos}</Text></View>
                    <Text style={{ fontSize: 13, fontWeight: '700', color: THEME.colors.textBody }}>Implant site {pos}</Text>
                  </View>
                ) : null}
                {[
                  ['kgw', 'Keratinized gingiva width'],
                  ['vestibular', 'Vestibular probing depth'],
                  ['distal', 'Distal probing depth'],
                  ['mesial', 'Mesial probing depth'],
                  ['lingual', 'Lingual/Palatal probing depth'],
                ].map(([key, label]) => (
                  <View key={key} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                    <Text style={{ flex: 1, fontSize: 13, color: THEME.colors.textBody }}>{label}</Text>
                    <TextInput
                      style={[s.input, { width: 84, textAlign: 'center' }]}
                      value={baselineProbing[pos || 'case']?.[key] || ''}
                      onChangeText={v => setBaselineProbing(prev => ({
                        ...prev,
                        [pos || 'case']: { ...(prev[pos || 'case'] || {}), [key]: v.replace(/[^0-9.]/g, '') },
                      }))}
                      keyboardType="decimal-pad"
                      placeholder="mm"
                      testID={`baseline-probing-${pos || 'case'}-${key}`}
                    />
                    <Text style={{ fontSize: 12, color: THEME.colors.textMuted }}>mm</Text>
                  </View>
                ))}
              </View>
            ))}
          </View>

          <TorqueSection ref={torqueRef} deferred procedureId={String(id)} context="phase4_final" title="Final prosthesis screw torque" />

          {/* ── Submit ── */}
          {/* iter-262: visually disabled until all required sections complete. */}
          <View style={{ padding: 16, paddingBottom: 32 }}>
            {/* ── Prosthesis Photos — close the phase form, just above the date ── */}
            <View style={[s.section, { marginHorizontal: 0 }]} testID="phase4-step2-photos-section">
              <View style={s.sectionHeader}>
                <Ionicons name="camera-outline" size={20} color={THEME.colors.purple} />
                <Text accessibilityRole="header" style={s.sectionTitle}>Upload Prosthesis Photos <Text style={{ color: THEME.colors.danger }}>*</Text></Text>
              </View>
              <Text style={s.helperText}>Minimum 2 intraoral photos of the completed final prosthesis. Tap "+" to add more views.</Text>
              {prosthesisPhotos.map((p, idx) => (
                <View key={idx} style={s.photoRow} testID={`photo-row-${idx}`}>
                  <TextInput
                    style={[s.input, { flex: 1, marginRight: 8 }]}
                    value={photoLabels[idx] ?? ''}
                    onChangeText={(t) => updatePhotoLabel(idx, t)}
                    placeholder={idx === 0 ? 'Frontal view' : idx === 1 ? 'Occlusal view' : 'Label (e.g., Right buccal view)'}
                    testID={`photo-label-${idx}`}
                  />
                  {p ? (
                    <>
                      <TouchableOpacity accessibilityRole="button" style={[s.viewBtn, { maxWidth: 110 }]}
                        onPress={async () => {
                          const url = await getAuthFileUrl(`/uploads/${p.filename}`);
                          if (Platform.OS === 'web') window.open(url, '_blank');
                        }}
                        testID={`photo-view-${idx}`}>
                        <Ionicons name="image" size={14} color={THEME.colors.primaryDark} />
                        <Text style={s.viewBtnText} numberOfLines={1}>{p.original_name}</Text>
                      </TouchableOpacity>
                      <TouchableOpacity accessibilityRole="button" accessibilityLabel="Clear" onPress={() => setProsthesisPhotos(prev => prev.map((x, i) => (i === idx ? null : x)))} testID={`photo-clear-${idx}`}>
                        <Ionicons name="close-circle" size={20} color={THEME.colors.danger} />
                      </TouchableOpacity>
                    </>
                  ) : (
                    <TouchableOpacity accessibilityRole="button" style={s.uploadBtn} onPress={() => pickPhoto(idx)} disabled={photoUploadingIdx === idx} testID={`photo-upload-${idx}`}>
                      {photoUploadingIdx === idx ? <ActivityIndicator color={THEME.colors.primaryDark} size="small" /> : (
                        <>
                          <Ionicons name="cloud-upload-outline" size={14} color={THEME.colors.primaryDark} />
                          <Text style={s.uploadBtnText}>Upload</Text>
                        </>
                      )}
                    </TouchableOpacity>
                  )}
                  {idx >= 2 && (
                    <TouchableOpacity accessibilityRole="button" accessibilityLabel="Delete" onPress={() => removePhotoSlot(idx)} testID={`photo-remove-slot-${idx}`} style={{ marginLeft: 6 }}>
                      <Ionicons name="trash-outline" size={18} color={THEME.colors.danger} />
                    </TouchableOpacity>
                  )}
                </View>
              ))}
              <TouchableOpacity accessibilityRole="button" style={s.addPhotoBtn} onPress={addPhotoSlot} testID="photo-add-slot-btn">
                <Ionicons name="add-circle" size={18} color={THEME.colors.purple} />
                <Text style={{ color: THEME.colors.purple, fontWeight: '700' }}>Add another photo</Text>
              </TouchableOpacity>
            </View>
            <PatientPhotographSection procedureId={String(id)} phase={4} embedded initiallyOpen />
            {/* iter-332: actual delivery date — defaults to today, back-date up to 30 days. */}
            <DoneDatePicker
              label="Done On (Phase 4 — Final Delivery)"
              value={doneDate}
              onChange={setDoneDate}
              testID="phase4-step2-done-date"
              helperText="Pick the date the prosthesis was actually delivered. Defaults to today; back-date up to 30 days; future dates not allowed."
            />
            {(() => {
              const uncheckedCount = TRIAL_ITEMS.filter(i => !trialChecklist[i.id]).length;
              const validPhotos = prosthesisPhotos.filter((p): p is LabeledUpload => !!p);
              const photosMissing = validPhotos.length < 2 ? (2 - validPhotos.length) : 0;
              const photoLabelMissing = validPhotos.some(p => !p.label || !p.label.trim());
              // iter-Jun-2026 (v13, Chunk H, Ask 2): missing-hints panel
              // accounts for both OPG and IOPA independently.
              const opgMissing = needsOpg && !opgUpload;
              const iopaMissing = needsIopa
                ? iopaImplantPositions.filter(pos => !iopaUploads[pos]).length
                : 0;
              const canSubmit = uncheckedCount === 0 && confirmed && !opgMissing && iopaMissing === 0 && photosMissing === 0 && !photoLabelMissing;
              const missingHints: string[] = [];
              if (uncheckedCount > 0) missingHints.push(`${uncheckedCount} trial item${uncheckedCount > 1 ? 's' : ''}`);
              if (!confirmed) missingHints.push('delivery confirmation');
              if (opgMissing) missingHints.push('OPG upload');
              if (iopaMissing > 0) missingHints.push(`${iopaMissing} IOPA upload${iopaMissing > 1 ? 's' : ''}`);
              if (photosMissing > 0) missingHints.push(`${photosMissing} more prosthesis photo${photosMissing > 1 ? 's' : ''}`);
              if (photoLabelMissing) missingHints.push('photo labels');
              return (
                <>
                  {/* UI/UX plan item 9: what is still missing, by section */}
                  <MissingItemsPanel
                    groups={[
                      { section: 'Trial checklist', items: TRIAL_ITEMS.filter((i) => !trialChecklist[i.id]).map((i) => i.label) },
                      { section: 'Delivery confirmation', items: confirmed ? [] : ['Confirm the prosthesis delivery statement'] },
                      { section: 'Radiographs', items: [
                        ...(opgMissing ? ['Post-delivery OPG'] : []),
                        ...(iopaMissing > 0 ? [`IOPA for implant${iopaMissing > 1 ? 's' : ''}: ${iopaImplantPositions.filter((pos) => !iopaUploads[pos]).join(', ')}`] : []),
                      ] },
                      { section: 'Prosthesis photos', items: [
                        ...(photosMissing > 0 ? [`${photosMissing} more photo${photosMissing > 1 ? 's' : ''} (at least 2)`] : []),
                        ...(photoLabelMissing ? ['A label on every photo'] : []),
                      ] },
                    ]}
                  />
                  <TouchableOpacity accessibilityRole="button"
                    style={[s.submitBtn, loading && { opacity: 0.6 }, !canSubmit && { backgroundColor: THEME.colors.iconMuted }]}
                    onPress={handleSubmit}
                    disabled={loading}
                    testID="phase4-step2-submit"
                  >
                    {loading ? <ActivityIndicator color={THEME.colors.textInverse} /> : (
                      <><Ionicons name={!canSubmit ? 'lock-closed' : (isInchargeSelfCreated ? 'checkmark-circle' : 'trophy')} size={22} color={THEME.colors.textInverse} />
                      <Text style={s.submitText}>{submitLabel}</Text></>
                    )}
                  </TouchableOpacity>
                  {!canSubmit && !loading && (
                    <Text style={{ marginTop: 8, textAlign: 'center', color: THEME.colors.textMuted, fontSize: 12, fontWeight: '600' }}>
                      Missing: {missingHints.join(', ')} — tap to see what's missing
                    </Text>
                  )}
                </>
              );
            })()}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: THEME.colors.background },
  scroll: { paddingBottom: 32 },
  pageTitle: { fontSize: 18, fontWeight: '700', color: THEME.colors.text, textAlign: 'center', paddingVertical: 16 },
  infoBox: { flexDirection: 'row', backgroundColor: THEME.colors.warningLight, margin: 16, padding: 14, borderRadius: 12, gap: 10, borderWidth: 1, borderColor: THEME.colors.warningBorder },
  infoText: { flex: 1, fontSize: 13, color: THEME.colors.warning, lineHeight: 20 },
  section: { backgroundColor: THEME.colors.surface, marginHorizontal: 16, marginBottom: 16, borderRadius: 12, padding: 16, borderWidth: 1, borderColor: THEME.colors.border },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 14 },
  sectionTitle: { fontSize: 16, fontWeight: '700', color: THEME.colors.text },
  field: { marginBottom: 14 },
  label: { fontSize: 13, fontWeight: '600', color: THEME.colors.textBody, marginBottom: 6 },
  input: { borderWidth: 1, borderColor: THEME.colors.borderStrong, borderRadius: 8, padding: 10, fontSize: 13, backgroundColor: THEME.colors.surfaceSubtle, minHeight: 40 },
  textArea: { minHeight: 100, textAlignVertical: 'top' },
  helperText: { fontSize: 12, color: THEME.colors.textMuted, fontStyle: 'italic', marginTop: 4, marginBottom: 8 },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: THEME.colors.borderLight },
  checkLabel: { flex: 1, fontSize: 14, color: THEME.colors.text, lineHeight: 20 },
  confirmRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 8 },
  confirmText: { flex: 1, fontSize: 13, color: THEME.colors.text, lineHeight: 20 },
  submitBtn: { flexDirection: 'row', backgroundColor: THEME.colors.successDark, borderRadius: 12, padding: 16, alignItems: 'center', justifyContent: 'center', gap: 8 },
  submitText: { color: THEME.colors.textInverse, fontSize: 16, fontWeight: '700' },
  uploadRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  uploadBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: THEME.colors.primaryLight, borderRadius: 8, paddingVertical: 10, paddingHorizontal: 12, borderWidth: 1, borderColor: THEME.colors.primaryMuted },
  uploadBtnText: { fontSize: 12, fontWeight: '700', color: THEME.colors.primaryDark },
  viewBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: THEME.colors.surface, borderRadius: 8, paddingVertical: 10, paddingHorizontal: 12, borderWidth: 1, borderColor: THEME.colors.primaryMuted },
  viewBtnText: { fontSize: 12, fontWeight: '600', color: THEME.colors.primaryDark },
  toothBadge: { backgroundColor: THEME.colors.primaryDark, borderRadius: 6, width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  toothBadgeText: { color: THEME.colors.textInverse, fontWeight: '800', fontSize: 13 },
  // iter-Jun-2026 (v13, Chunk I, Ask 2): Phase-2 mirrored IOPA row style.
  iopaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 10,
    marginBottom: 8,
    borderRadius: 8,
    backgroundColor: THEME.colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: THEME.colors.borderLight,
    gap: 10,
  },
  iopaLabelWrap: { flex: 1.5, justifyContent: 'center' },
  iopaLabelText: { fontSize: 14, fontWeight: '700', color: THEME.colors.primaryDark },
  iopaActionWrap: { flex: 2, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 6 },
  iopaUploadBtn: {
    flex: 1,
    backgroundColor: THEME.colors.primary,
    borderRadius: 8,
    paddingVertical: 9,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  iopaUploadBtnText: { color: THEME.colors.textInverse, fontSize: 12, fontWeight: '700' },
  iopaViewBtn: {
    flex: 1,
    backgroundColor: THEME.colors.success,
    borderRadius: 8,
    paddingVertical: 9,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  iopaViewBtnText: { color: THEME.colors.textInverse, fontSize: 12, fontWeight: '700' },
  photoRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 },
  addPhotoBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, justifyContent: 'center', paddingVertical: 10, borderRadius: 8, backgroundColor: THEME.colors.purpleLight, borderWidth: 1, borderColor: THEME.colors.purpleBorder, marginTop: 4 },
  successWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  successIcon: { width: 120, height: 120, borderRadius: 60, backgroundColor: THEME.colors.successLight, alignItems: 'center', justifyContent: 'center', marginBottom: 18 },
  successTitle: { fontSize: 22, fontWeight: '800', color: THEME.colors.successDark, textAlign: 'center', marginBottom: 12 },
  successMsg: { fontSize: 14, color: THEME.colors.textBody, textAlign: 'center', lineHeight: 22 },
});
