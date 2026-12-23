import { term } from '@/utils/clinic';
import { THEME } from '@/constants/theme';
import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TextInput, StyleSheet, Alert, ActivityIndicator } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import ScrollView from '@/components/KeyboardAwareScrollView';
import { Ionicons } from '@expo/vector-icons';
import api from '../utils/api';
import { useAuth } from '../contexts/AuthContext';
import SignaturePad from './SignaturePad';
import { downloadPrescriptionPdf } from '../utils/prescriptionPdf';
import {
  Drug, DRUG_FORMS, FREQUENCY_OPTIONS, TIMING_OPTIONS, MAX_DRUGS, emptyDrug,
  STANDARD_TEMPLATE, DEFAULT_ADVICE, PREOP_TEMPLATE, PREOP_DEFAULT_ADVICE, prescriptionWarnings,
} from '../constants/prescription';
import { notify } from '../utils/toast';

type RxState = { hasDrugs: boolean; creatorSigned: boolean };
type RxKind = 'postop' | 'preop';
type RxFields = { prescribed_date?: string; diagnosis: string; allergies: string; advice: string; drugs: Drug[] };

// Today's date in IST as YYYY-MM-DD (default date of a pre-operative Rx).
const todayIST = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);

const STATUS_META: Record<string, { label: string; bg: string; fg: string }> = {
  draft: { label: 'Draft', bg: THEME.colors.surfaceMuted, fg: THEME.colors.textSecondary },
  pending: { label: 'Pending approval', bg: THEME.colors.warningLight, fg: THEME.colors.warning },
  approved: { label: 'Approved', bg: THEME.colors.successLight, fg: THEME.colors.success },
};

/**
 * kind="postop" (default): Phase 2 prescription, approved with Phase 2.
 * kind="preop": Phase 1 "Pre-operative Prescription" with its own date,
 *   approved with Phase 1.
 * `local`: edit an Rx that isn't saved on a case yet (New Case form) —
 *   changes go to local.onChange; save/sign/approve/PDF are hidden.
 */
export default function PrescriptionEditor({
  procedure, onChanged, onStateChange, kind = 'postop', local,
}: {
  procedure: any; onChanged?: () => void; onStateChange?: (s: RxState) => void;
  kind?: RxKind; local?: { value: Partial<RxFields> | null | undefined; onChange: (v: RxFields) => void };
}) {
  const { user } = useAuth();
  const preop = kind === 'preop';
  const kq = preop ? '?kind=preop' : '';
  const rx = (local ? local.value : procedure?.[preop ? 'preop_prescription' : 'prescription']) || {};
  const status: string | undefined = local ? undefined : rx.status;
  const caseStatus: string | undefined = procedure?.status;
  const uid = user?.id;
  const role = user?.role;
  const isCreator = procedure?.created_by_id === uid || procedure?.student_id === uid;
  const isFaculty = role === 'implant_incharge' || role === 'administrator'
    || (role === 'supervisor' && procedure?.supervisor_id === uid);
  const approved = status === 'approved';
  const creatorStates = preop ? ['draft', 'pending_phase1', 'rejected_phase1'] : ['phase1_approved'];
  const creatorCanEdit = isCreator && !approved && creatorStates.includes(caseStatus || '');
  const facultyCanEdit = isFaculty && !approved;
  const localLocked = !!local && (local.value as any)?.status === 'approved';
  const canEdit = (!!local && !localLocked) || (!local && (creatorCanEdit || facultyCanEdit));
  const signSlot: 'creator' | 'supervisor' | null = local ? null : (isFaculty && !isCreator) ? 'supervisor' : (isCreator ? 'creator' : null);
  const template = preop ? PREOP_TEMPLATE : STANDARD_TEMPLATE;
  const defaultAdvice = preop ? PREOP_DEFAULT_ADVICE : DEFAULT_ADVICE;

  const [drugs, setDrugs] = useState<Drug[]>(rx.drugs || []);
  const [diagnosis, setDiagnosis] = useState(rx.diagnosis || '');
  const [allergies, setAllergies] = useState(rx.allergies || '');
  const [advice, setAdvice] = useState(rx.advice || '');
  const [rxDate, setRxDate] = useState<string>(rx.prescribed_date || todayIST());
  // Collapsed on the case page (it's long); open while filling the New Case form.
  const [open, setOpen] = useState(!!local);
  const [saving, setSaving] = useState(false);
  const [showPad, setShowPad] = useState(false);
  const [sigStrokes, setSigStrokes] = useState<number[][][]>([]);
  const [padSize, setPadSize] = useState({ w: 300, h: 150 });
  const syncedRef = useRef<string>('');

  // Resync from the server only when the stored Rx actually changed (status,
  // signatures, template apply) — never mid-edit of the same version.
  useEffect(() => {
    const stamp = rx.updated_at || '';
    if (stamp && stamp !== syncedRef.current) {
      syncedRef.current = stamp;
      setDrugs(rx.drugs || []);
      setDiagnosis(rx.diagnosis || '');
      setAllergies(rx.allergies || '');
      setAdvice(rx.advice || '');
      setRxDate(rx.prescribed_date || todayIST());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rx.updated_at]);

  // Form (local) mode: every edit flows straight back to the parent form.
  useEffect(() => {
    if (!local) return;
    local.onChange({ ...(preop ? { prescribed_date: rxDate } : {}), diagnosis, allergies, advice, drugs });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drugs, diagnosis, allergies, advice, rxDate]);

  const hasNamedDrugs = drugs.some(d => (d.name || '').trim());
  const namedCount = drugs.filter(d => (d.name || '').trim()).length;
  useEffect(() => {
    onStateChange?.({ hasDrugs: hasNamedDrugs, creatorSigned: !!(rx.signatures?.creator) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasNamedDrugs, rx.signatures?.creator]);

  const warnings = prescriptionWarnings(drugs, allergies, procedure?.medical_assessment);

  const persist = async (): Promise<any | null> => {
    setSaving(true);
    try {
      const res = await api.put(`/procedures/${procedure.id}/prescription${kq}`, {
        diagnosis, allergies, advice, drugs, ...(preop ? { prescribed_date: rxDate } : {}),
      });
      syncedRef.current = res.data?.updated_at || syncedRef.current;
      onChanged?.();
      return res.data;
    } catch (e: any) {
      notify('Error', e.response?.data?.detail || 'Could not save the prescription');
      return null;
    } finally { setSaving(false); }
  };

  const applyTemplate = () => {
    setDrugs(prev => {
      const names = new Set(prev.map(d => (d.name || '').toLowerCase()));
      const add = template.filter(d => !names.has(d.name.toLowerCase()));
      return [...prev, ...add].slice(0, MAX_DRUGS);
    });
    if (!advice.trim()) setAdvice(defaultAdvice);
  };
  const addDrug = () => setDrugs(prev => (prev.length >= MAX_DRUGS ? prev : [...prev, emptyDrug()]));
  const removeDrug = (i: number) => setDrugs(prev => prev.filter((_, idx) => idx !== i));
  const updateDrug = (i: number, key: keyof Drug, val: string) =>
    setDrugs(prev => prev.map((d, idx) => (idx === i ? { ...d, [key]: val } : d)));

  const doSign = async () => {
    if (!hasNamedDrugs) { notify('Add a medication', 'Please add at least one drug before signing.'); return; }
    const total = sigStrokes.reduce((a, s) => a + s.length, 0);
    if (total < 8) { notify('Signature required', 'Please draw your signature in the box.'); return; }
    const saved = await persist();
    if (!saved) return;
    try {
      const res = await api.post(`/procedures/${procedure.id}/prescription/sign${kq}`, {
        strokes: sigStrokes, pad_width: padSize.w, pad_height: padSize.h,
      });
      syncedRef.current = res.data?.updated_at || syncedRef.current;
      setSigStrokes([]); setShowPad(false);
      onChanged?.();
      notify('Signed', `Prescription signed as ${signSlot === 'supervisor' ? term('Supervisor') : 'Treating Clinician'}.`);
    } catch (e: any) { notify('Error', e.response?.data?.detail || 'Could not record signature'); }
  };

  const doReopen = () => {
    Alert.alert('Reopen prescription', 'This unlocks the approved prescription for corrections. Continue?', [
      { text: 'Cancel' },
      { text: 'Reopen', style: 'destructive', onPress: async () => {
        try { await api.post(`/procedures/${procedure.id}/prescription/reopen${kq}`); onChanged?.(); }
        catch (e: any) { notify('Error', e.response?.data?.detail || 'Could not reopen'); }
      } },
    ]);
  };

  const doApprove = () => {
    Alert.alert('Approve prescription', 'Lock this prescription as approved?', [
      { text: 'Cancel' },
      { text: 'Approve', onPress: async () => {
        try { await api.post(`/procedures/${procedure.id}/prescription/approve${kq}`); onChanged?.(); }
        catch (e: any) { notify('Error', e.response?.data?.detail || 'Could not approve'); }
      } },
    ]);
  };

  const sm = STATUS_META[status || ''] || null;
  const creatorSig = rx.signatures?.creator;
  const supervisorSig = rx.signatures?.supervisor;

  // Nothing to show for a non-editor viewer with an empty Rx.
  if (!canEdit && !hasNamedDrugs && !status) return null;

  const Chip = ({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) => (
    <TouchableOpacity accessibilityRole="button" onPress={onPress} style={[s.chip, active && s.chipActive]} disabled={!canEdit}>
      <Text style={[s.chipTxt, active && s.chipTxtActive]}>{label}</Text>
    </TouchableOpacity>
  );

  return (
    <View style={s.card} testID={preop ? 'preop-prescription-section' : 'prescription-section'} data-testid={preop ? 'preop-prescription-section' : 'prescription-section'}>
      <TouchableOpacity accessibilityRole="button" style={s.header} onPress={() => setOpen(o => !o)} activeOpacity={0.7} testID="rx-toggle">
        <Ionicons name="medkit" size={20} color={THEME.colors.teal} />
        <Text style={s.title}>{preop ? 'Pre-operative Prescription' : 'Prescription (Rx)'}</Text>
        {sm && (
          <View style={[s.statusPill, { backgroundColor: sm.bg }]} testID="rx-status-pill">
            <Text style={[s.statusTxt, { color: sm.fg }]}>{sm.label}</Text>
          </View>
        )}
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={THEME.colors.textMuted} />
      </TouchableOpacity>

      {!open ? (
        <Text style={s.collapsedLine}>
          {namedCount ? `${namedCount} medicine${namedCount === 1 ? '' : 's'}` : 'No medicines added'} · tap to {canEdit ? 'view or edit' : 'view'}
        </Text>
      ) : (<>

      <Text style={s.patientLine}>
        {procedure?.patient_name || '—'} · {procedure?.age ? `${procedure.age} yrs` : 'age —'} · {procedure?.sex || '—'}
      </Text>

      {preop && (
        <View style={{ marginTop: 8 }}>
          <Text style={s.fieldLabel}>Date</Text>
          {canEdit ? (
            <TextInput style={s.input} value={rxDate} onChangeText={setRxDate} placeholder="YYYY-MM-DD"
              placeholderTextColor={THEME.colors.placeholder} maxLength={10} testID="rx-preop-date" />
          ) : <Text style={s.roView}>{rxDate}</Text>}
        </View>
      )}

      {/* Empty-state CTA */}
      {canEdit && drugs.length === 0 && (
        <View style={s.emptyCta}>
          <Text style={s.emptyHint}>{preop ? 'Add the medication the patient should take before surgery.' : 'Optional — add post-surgical medication for this case.'}</Text>
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            <TouchableOpacity accessibilityRole="button" style={s.primaryBtn} onPress={applyTemplate} testID="rx-use-template-btn">
              <Ionicons name="flash" size={14} color={THEME.colors.textInverse} />
              <Text style={s.primaryBtnTxt}>Use standard template</Text>
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" style={s.secondaryBtn} onPress={addDrug} testID="rx-add-drug-btn">
              <Ionicons name="add" size={16} color={THEME.colors.teal} />
              <Text style={s.secondaryBtnTxt}>Add drug</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* Diagnosis + allergies (editable) */}
      {(canEdit || diagnosis || allergies) && (drugs.length > 0 || canEdit) && (
        <View style={{ gap: 8, marginTop: 8 }}>
          <View>
            <Text style={s.fieldLabel}>Diagnosis</Text>
            {canEdit ? (
              <TextInput style={s.input} value={diagnosis} onChangeText={setDiagnosis}
                placeholder="e.g. Missing 11 — implant placed" placeholderTextColor={THEME.colors.placeholder} testID="rx-diagnosis" />
            ) : <Text style={s.roView}>{diagnosis || '—'}</Text>}
          </View>
          <View>
            <Text style={s.fieldLabel}>Known drug allergies</Text>
            {canEdit ? (
              <TextInput style={s.input} value={allergies} onChangeText={setAllergies}
                placeholder="e.g. Penicillin, Sulfa — or 'None known'" placeholderTextColor={THEME.colors.placeholder} testID="rx-allergies" />
            ) : <Text style={s.roView}>{allergies || '—'}</Text>}
          </View>
        </View>
      )}

      {/* Allergy / interaction warnings */}
      {warnings.length > 0 && (
        <View style={s.warnBox} testID="rx-warnings">
          {warnings.map((w, i) => <Text key={i} style={s.warnTxt}>{w}</Text>)}
        </View>
      )}

      {/* Drug list */}
      {drugs.map((d, i) => (
        <View key={i} style={s.drugCard} testID={`rx-drug-${i}`}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Text style={s.drugIdx}>{i + 1}</Text>
            {canEdit ? (
              <TextInput accessibilityLabel="Drug name" style={[s.input, { flex: 1 }]} value={d.name} onChangeText={v => updateDrug(i, 'name', v)}
                placeholder="Drug name" placeholderTextColor={THEME.colors.placeholder} testID={`rx-drug-name-${i}`} />
            ) : <Text style={[s.drugName, { flex: 1 }]}>{d.name}</Text>}
            {canEdit && (
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Delete" onPress={() => removeDrug(i)} style={{ padding: 4 }} testID={`rx-remove-drug-${i}`}>
                <Ionicons name="trash-outline" size={18} color={THEME.colors.danger} />
              </TouchableOpacity>
            )}
          </View>

          {canEdit ? (
            <>
              <View style={s.twoCol}>
                <View style={{ flex: 1 }}>
                  <Text style={s.miniLabel}>Strength</Text>
                  <TextInput accessibilityLabel="Strength" style={s.input} value={d.strength} onChangeText={v => updateDrug(i, 'strength', v)} placeholder="625 mg" placeholderTextColor={THEME.colors.placeholder} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.miniLabel}>Dose</Text>
                  <TextInput accessibilityLabel="Dose" style={s.input} value={d.dosage} onChangeText={v => updateDrug(i, 'dosage', v)} placeholder="1 tab" placeholderTextColor={THEME.colors.placeholder} />
                </View>
              </View>
              <Text style={s.miniLabel}>Form</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chipRow}>
                {DRUG_FORMS.map(f => <Chip key={f} label={f} active={d.form === f} onPress={() => updateDrug(i, 'form', f)} />)}
              </ScrollView>
              <Text style={s.miniLabel}>Frequency</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chipRow}>
                {FREQUENCY_OPTIONS.map(f => <Chip key={f} label={f} active={d.frequency === f} onPress={() => updateDrug(i, 'frequency', f)} />)}
              </ScrollView>
              <View style={s.twoCol}>
                <View style={{ flex: 1 }}>
                  <Text style={s.miniLabel}>Duration</Text>
                  <TextInput accessibilityLabel="Duration" style={s.input} value={d.duration} onChangeText={v => updateDrug(i, 'duration', v)} placeholder="5 days" placeholderTextColor={THEME.colors.placeholder} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.miniLabel}>Timing</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chipRow}>
                    {TIMING_OPTIONS.map(t => <Chip key={t} label={t} active={d.timing === t} onPress={() => updateDrug(i, 'timing', t)} />)}
                  </ScrollView>
                </View>
              </View>
              <Text style={s.miniLabel}>Notes</Text>
              <TextInput accessibilityLabel="Instructions" style={[s.input, { minHeight: 36 }]} value={d.notes} onChangeText={v => updateDrug(i, 'notes', v)} placeholder="Instructions" placeholderTextColor={THEME.colors.placeholder} multiline />
            </>
          ) : (
            <Text style={s.roDrugMeta}>
              {[d.strength, d.form, d.dosage, d.frequency, d.duration, d.timing].filter(Boolean).join(' · ')}
              {d.notes ? `\n${d.notes}` : ''}
            </Text>
          )}
        </View>
      ))}

      {canEdit && drugs.length > 0 && (
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
          <TouchableOpacity accessibilityRole="button" style={s.secondaryBtn} onPress={addDrug} testID="rx-add-drug-btn-2">
            <Ionicons name="add" size={16} color={THEME.colors.teal} />
            <Text style={s.secondaryBtnTxt}>Add drug</Text>
          </TouchableOpacity>
          {!local && <TouchableOpacity accessibilityRole="button" style={s.primaryBtn} onPress={persist} disabled={saving} testID="rx-save-btn">
            {saving ? <ActivityIndicator size="small" color={THEME.colors.textInverse} /> : <Ionicons name="save" size={14} color={THEME.colors.textInverse} />}
            <Text style={s.primaryBtnTxt}>Save prescription</Text>
          </TouchableOpacity>}
        </View>
      )}

      {/* Advice */}
      {(canEdit || advice) && drugs.length > 0 && (
        <View style={{ marginTop: 10 }}>
          <Text style={s.fieldLabel}>{preop ? 'Pre-operative instructions' : 'Post-operative advice'}</Text>
          {canEdit ? (
            <TextInput style={[s.input, { minHeight: 56 }]} value={advice} onChangeText={setAdvice} multiline
              placeholder={defaultAdvice} placeholderTextColor={THEME.colors.placeholder} testID="rx-advice" />
          ) : <Text style={s.roView}>{advice || defaultAdvice}</Text>}
        </View>
      )}

      {/* Signatures summary */}
      {(creatorSig || supervisorSig) && (
        <View style={s.sigSummary}>
          {creatorSig && (
            <View style={s.sigChip} testID="rx-creator-signed">
              <Ionicons name="checkmark-circle" size={14} color={THEME.colors.success} />
              <Text style={s.sigChipTxt}>Clinician: {creatorSig.signed_by_name}</Text>
            </View>
          )}
          {supervisorSig && (
            <View style={s.sigChip} testID="rx-supervisor-signed">
              <Ionicons name="checkmark-circle" size={14} color={THEME.colors.success} />
              <Text style={s.sigChipTxt}>{term("Supervisor: ")}{supervisorSig.signed_by_name}</Text>
            </View>
          )}
        </View>
      )}

      {/* Sign action */}
      {signSlot && !approved && hasNamedDrugs && (
        <View style={{ marginTop: 10 }}>
          {!showPad ? (
            <TouchableOpacity accessibilityRole="button" style={s.signBtn} onPress={() => setShowPad(true)} testID="rx-open-sign-btn">
              <Ionicons name="create" size={16} color={THEME.colors.textInverse} />
              <Text style={s.signBtnTxt}>
                {(signSlot === 'creator' ? creatorSig : supervisorSig) ? 'Re-sign' : 'Sign'} as {signSlot === 'supervisor' ? term('Supervisor') : 'Treating Clinician'}
              </Text>
            </TouchableOpacity>
          ) : (
            <View>
              <Text style={s.miniLabel}>Draw your signature below</Text>
              <View onLayout={e => setPadSize({ w: e.nativeEvent.layout.width, h: 150 })}>
                <SignaturePad strokes={sigStrokes} onChange={setSigStrokes} height={150} testID="rx-signature-pad" />
              </View>
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                <TouchableOpacity accessibilityRole="button" style={s.secondaryBtn} onPress={() => setSigStrokes([])} testID="rx-clear-sign">
                  <Text style={s.secondaryBtnTxt}>Clear</Text>
                </TouchableOpacity>
                <TouchableOpacity accessibilityRole="button" style={[s.secondaryBtn]} onPress={() => { setShowPad(false); setSigStrokes([]); }}>
                  <Text style={s.secondaryBtnTxt}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity accessibilityRole="button" style={[s.primaryBtn, { flex: 1 }]} onPress={doSign} disabled={saving} testID="rx-confirm-sign-btn">
                  <Ionicons name="checkmark" size={16} color={THEME.colors.textInverse} />
                  <Text style={s.primaryBtnTxt}>Confirm signature</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
        </View>
      )}

      {local && (
        <Text style={s.lockedNote}>Saved with the case. You can sign it from the case page; it is approved together with Phase 1.</Text>
      )}

      {/* Faculty approve (post-reopen) / reopen / download */}
      {!local && <View style={{ flexDirection: 'row', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
        {isFaculty && !approved && hasNamedDrugs && supervisorSig && (
          <TouchableOpacity accessibilityRole="button" style={s.approveBtn} onPress={doApprove} testID="rx-approve-btn">
            <Ionicons name="shield-checkmark" size={14} color={THEME.colors.textInverse} />
            <Text style={s.primaryBtnTxt}>Approve Rx</Text>
          </TouchableOpacity>
        )}
        {canReopenHelper(isFaculty, approved) && (
          <TouchableOpacity accessibilityRole="button" style={s.reopenBtn} onPress={doReopen} testID="rx-reopen-btn">
            <Ionicons name="lock-open" size={14} color={THEME.colors.warning} />
            <Text style={s.reopenTxt}>Reopen</Text>
          </TouchableOpacity>
        )}
        {hasNamedDrugs && (
          <TouchableOpacity accessibilityRole="button" style={s.downloadBtn} onPress={() => downloadPrescriptionPdf(procedure.id, kind)} testID="rx-download-btn">
            <Ionicons name="download" size={14} color={THEME.colors.primary} />
            <Text style={s.downloadTxt}>{approved ? 'Download PDF' : 'Preview PDF'}</Text>
          </TouchableOpacity>
        )}
      </View>}

      {approved && (
        <Text style={s.lockedNote}>Approved & locked with Phase {preop ? 1 : 2}{term(". Faculty can reopen to make corrections.")}</Text>
      )}
      </>)}
    </View>
  );
}

const canReopenHelper = (isFaculty: boolean, approved: boolean) => isFaculty && approved;

const s = StyleSheet.create({
  card: { backgroundColor: THEME.colors.surface, borderRadius: 14, padding: 16, marginBottom: 16, borderLeftWidth: 4, borderLeftColor: THEME.colors.teal, shadowColor: THEME.colors.black, shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.08, shadowRadius: 3, elevation: 2 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  collapsedLine: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 6 },
  title: { fontSize: 16, fontWeight: '700', color: THEME.colors.teal, flex: 1 },
  statusPill: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: 999 },
  statusTxt: { fontSize: 12, fontWeight: '700' },
  patientLine: { fontSize: 12, color: THEME.colors.textSecondary, marginTop: 4, fontWeight: '600' },
  emptyCta: { marginTop: 10, gap: 8 },
  emptyHint: { fontSize: 13, color: THEME.colors.textMuted },
  fieldLabel: { fontSize: 12, fontWeight: '700', color: THEME.colors.textBody, marginBottom: 4 },
  miniLabel: { fontSize: 12, fontWeight: '600', color: THEME.colors.textMuted, marginTop: 6, marginBottom: 3 },
  input: { borderWidth: 1, borderColor: THEME.colors.borderStrong, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, fontSize: 14, color: THEME.colors.text, backgroundColor: THEME.colors.surfaceSubtle },
  roView: { fontSize: 14, color: THEME.colors.text },
  twoCol: { flexDirection: 'row', gap: 10 },
  chipRow: { flexDirection: 'row', gap: 6, paddingVertical: 2 },
  chip: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, borderWidth: 1, borderColor: THEME.colors.tealBorder, backgroundColor: THEME.colors.background },
  chipActive: { backgroundColor: THEME.colors.teal, borderColor: THEME.colors.teal },
  chipTxt: { fontSize: 12, color: THEME.colors.teal, fontWeight: '600' },
  chipTxtActive: { color: THEME.colors.textInverse },
  drugCard: { borderWidth: 1, borderColor: THEME.colors.border, borderRadius: 10, padding: 10, marginTop: 8, backgroundColor: THEME.colors.surfaceSubtle },
  drugIdx: { width: 20, fontSize: 14, fontWeight: '700', color: THEME.colors.teal },
  drugName: { fontSize: 15, fontWeight: '700', color: THEME.colors.text },
  roDrugMeta: { fontSize: 13, color: THEME.colors.textSecondary, marginTop: 4, marginLeft: 20 },
  warnBox: { backgroundColor: THEME.colors.goldLight, borderWidth: 1, borderColor: THEME.colors.goldBorder, borderRadius: 10, padding: 10, marginTop: 10, gap: 6 },
  warnTxt: { fontSize: 12.5, color: THEME.colors.gold, fontWeight: '600' },
  primaryBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: THEME.colors.teal, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 10, justifyContent: 'center' },
  primaryBtnTxt: { color: THEME.colors.textInverse, fontSize: 13, fontWeight: '700' },
  secondaryBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: THEME.colors.tealLight, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 10, justifyContent: 'center' },
  secondaryBtnTxt: { color: THEME.colors.teal, fontSize: 13, fontWeight: '700' },
  signBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: THEME.colors.primary, borderRadius: 10, paddingVertical: 11, justifyContent: 'center' },
  signBtnTxt: { color: THEME.colors.textInverse, fontSize: 14, fontWeight: '700' },
  sigSummary: { flexDirection: 'row', gap: 8, marginTop: 10, flexWrap: 'wrap' },
  sigChip: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: THEME.colors.successLight, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  sigChipTxt: { fontSize: 11.5, color: THEME.colors.success, fontWeight: '700' },
  approveBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: THEME.colors.success, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 10 },
  reopenBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: THEME.colors.warningLight, borderWidth: 1, borderColor: THEME.colors.warningBorder, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 10 },
  reopenTxt: { color: THEME.colors.warning, fontSize: 13, fontWeight: '700' },
  downloadBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: THEME.colors.primaryLight, borderWidth: 1, borderColor: THEME.colors.primaryMuted, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 10 },
  downloadTxt: { color: THEME.colors.primary, fontSize: 13, fontWeight: '700' },
  lockedNote: { fontSize: 12, color: THEME.colors.textMuted, fontStyle: 'italic', marginTop: 8 },
});
