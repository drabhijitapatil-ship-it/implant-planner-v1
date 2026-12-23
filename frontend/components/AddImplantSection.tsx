/**
 * Mid-Treatment Implant Addition (iter-401, reworked Dec 2026).
 *
 * Available for every implant procedure with multiple implants (all types
 * except Single Conventional and Existing Implant) once Phase 2 is DONE —
 * the planned implants are placed and their Phase 2 is recorded and approved
 * — and up to final delivery.
 *
 * Only the NEW implant is captured here (site, system, size, date, torque,
 * ISQ, lot, radiograph, grafting, prosthetic component, healing-abutment cuff
 * / access channel, MUA). On final approval the server merges it into the
 * existing Phase 2 record, so nothing is asked again for the implants already
 * placed. Each addition carries its own patient consent — print/upload the
 * pre-filled addendum or e-sign it on the device — and the original consent
 * stays on file untouched.
 *
 * Full-arch cases change type automatically on final approval from the
 * number of ACTIVE implants (All on 4 + 1 → All on X, + 2 → All on 6,
 * 7+ → All on X). A soft warning is shown when the brand + system differs
 * from the implants already placed.
 */
import { term } from '@/utils/clinic';
import { THEME } from '@/constants/theme';
import React, { useMemo, useState } from 'react';
import { View, Text, StyleSheet, TextInput, Modal, Pressable, Platform, ActivityIndicator, Linking } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import ScrollView from '@/components/KeyboardAwareScrollView';
import { Ionicons } from '@expo/vector-icons';
import api, { mintFileToken } from '../utils/api';
import { useAuth } from '../contexts/AuthContext';
import AugStep2Form, { emptyAugStep2 } from './AugStep2Form';
import PlacementDatePicker from './PlacementDatePicker';
import SignaturePad, { Stroke } from './SignaturePad';
import { showUploadPicker } from '../utils/uploadPicker';
import { uploadConsentTemp, consentUploadError } from '../utils/consentUpload';
import { openAdditionConsentTemplate } from '../utils/consentPdf';
import { notify } from '../utils/toast';
import ToastHost from './ToastHost';

// Case types that always have more than one implant.
const MULTI_TYPES = [
  'Multiple Implants', 'Multiple Conventional Implants', 'All on 4', 'All on 6', 'All on X', 'Implant Overdenture',
  'Quad Zygoma Implants', 'Zygoma and Pterygoid Implants', 'Pterygoid and Conventional Implants',
  'Zygoma and Conventional Implants', 'Zygoma, Pterygoid and Conventional Implants',
];
// Types that ask "Number of Implants" in Phase 1.
const NUM_QUESTION_TYPES = [
  'Immediate Implant', 'Partial Extraction Therapy', 'Implant Placement with Guided Bone Regeneration',
  'Implant Placement with GBR', 'Guided Surgery', 'Sinus Lift',
];
const EXCLUDED_TYPES = ['Single Conventional Implant', 'Conventional Single Implant', 'Existing Implant'];
const ZYGOMA_TYPES = [
  'Quad Zygoma Implants', 'Zygoma and Pterygoid Implants', 'Pterygoid and Conventional Implants',
  'Zygoma and Conventional Implants', 'Zygoma, Pterygoid and Conventional Implants',
];
const ARCH_TYPES = ['All on 4', 'All on 6', 'All on X', 'Implant Overdenture'];
const FULL_ARCH_TYPES = ['All on 4', 'All on 6', 'All on X'];

// Phase 2 must be approved; additions stay open until final delivery.
// 2 = after Phase 2, 3 = Phase 3, 4 = Phase 4 (mirrors the server).
const STATUS_PHASE: Record<string, number> = {
  phase2_approved: 2,
  pending_stage2_surgical: 3, stage2_surgical_rejected: 3, stage2_surgical_approved: 4,
  pending_stage2_prosthetic: 4, stage2_prosthetic_rejected: 4,
  stage2_prosthetic_step1_approved: 4, stage2_prosthetic_approved: 4,
  pending_phase4_step1: 4, phase4_step1_approved: 4,
  pending_phase4_step2: 4, phase4_step2_approved: 4,
  pending_final_delivery: 4,
};
const FDI_CODES = ([1, 2, 3, 4] as const).flatMap(q => [1, 2, 3, 4, 5, 6, 7, 8].map(t => `${q}${t}`));
const ZYG_LABEL: Record<string, string> = { ZR: 'Zygoma Right', ZL: 'Zygoma Left', PR: 'Pterygoid Right', PL: 'Pterygoid Left' };
const PROSTHETIC_COMPONENTS = ['Cover Screw Placed', 'Healing Abutment Placed', 'Immediate Loading Done'];
const MUA_ANGULATIONS = ['0°', '17°', '30°', '45°'];
const LANGS = [
  { code: 'en', label: 'English' },
  { code: 'hi', label: 'हिन्दी' },
  { code: 'mr', label: 'मराठी' },
];

export function isAdditionEligible(procedure: any): boolean {
  const t = procedure?.implant_procedure_type || '';
  if (!t || EXCLUDED_TYPES.includes(t)) return false;
  if (MULTI_TYPES.includes(t)) return true;
  if (NUM_QUESTION_TYPES.includes(t) && procedure?.num_implants === 'Multiple Implants') return true;
  return (procedure?.implant_plans || []).filter((p: any) => p?.position).length >= 2;
}

/** Mirrors the server's rule — only used for the preview banner. */
function fullArchTypeForCount(current: string, count: number): string {
  if (!FULL_ARCH_TYPES.includes(current)) return current;
  if (count === 6) return 'All on 6';
  if (count > 6) return 'All on X';
  if (count === 5 && current === 'All on 4') return 'All on X';
  return current;
}

function accessChannelOptions(site: string): string[] {
  if (/^(ZR|ZL|PR|PL)/i.test(site)) return ['Buccal', 'Occlusal', 'Palatal'];
  const n = parseInt(site, 10) || 0;
  const anterior = new Set([11, 12, 13, 21, 22, 23, 31, 32, 33, 41, 42, 43]);
  const upperPost = new Set([14, 15, 16, 17, 24, 25, 26, 27]);
  const lowerPost = new Set([34, 35, 36, 37, 44, 45, 46, 47]);
  const out = ['Facial'];
  if (upperPost.has(n) || lowerPost.has(n)) out.push('Occlusal');
  if (anterior.has(n)) out.push('Incisal/Cingulum');
  if (lowerPost.has(n)) out.push('Lingual');
  if (upperPost.has(n)) out.push('Palatal');
  return out;
}

const norm = (v: any) => String(v || '').replace(/\s+/g, ' ').trim().toLowerCase();

type Consent = {
  filename: string;
  original_name?: string;
  content_type?: string;
  esigned?: boolean;
  signature_filename?: string;
  esign?: any;
};

async function openStoredFile(filename: string) {
  try {
    const url = await mintFileToken(filename);
    if (Platform.OS === 'web') {
      window.open(url, '_blank');
    } else {
      await Linking.openURL(url);
    }
  } catch {
    notify('Error', 'Could not open the file.');
  }
}

function Dropdown({ value, options, placeholder, onChange, testID }: {
  value: string; options: string[]; placeholder: string; onChange: (v: string) => void; testID?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <TouchableOpacity accessibilityRole="button" style={s.select} onPress={() => setOpen(true)} data-testid={testID} testID={testID}>
        <Text style={[s.selectT, !value && { color: THEME.colors.textMuted }]} numberOfLines={1}>{value || placeholder}</Text>
        <Ionicons name="chevron-down" size={16} color={THEME.colors.textSecondary} />
      </TouchableOpacity>
      <Modal transparent visible={open} animationType="fade" onRequestClose={() => setOpen(false)}>
<ToastHost />
        <Pressable accessible={false} style={s.mBackdrop} onPress={() => setOpen(false)}>
          <View style={s.mSheet}>
            <Text style={s.mTitle}>{placeholder}</Text>
            <ScrollView style={{ maxHeight: 380 }}>
              {options.map((opt, i) => (
                <TouchableOpacity accessibilityRole="button" key={`${opt}-${i}`} style={[s.mItem, value === opt && s.mItemOn]}
                  onPress={() => { onChange(opt); setOpen(false); }}
                  data-testid={testID ? `${testID}-opt-${opt.replace(/\s+/g, '-')}` : undefined}
                  testID={testID ? `${testID}-opt-${opt.replace(/\s+/g, '-')}` : undefined}>
                  <Text style={[s.mItemT, value === opt && { color: THEME.colors.primary, fontWeight: '800' }]}>{opt}</Text>
                  {value === opt && <Ionicons name="checkmark" size={16} color={THEME.colors.primary} />}
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </Pressable>
      </Modal>
    </>
  );
}

const STATUS_CHIP: Record<string, { bg: string; fg: string; label: string }> = {
  pending_supervisor: { bg: THEME.colors.warningLight, fg: THEME.colors.warning, get label() { return term('Awaiting supervisor'); } },
  pending_incharge: { bg: THEME.colors.warningLight, fg: THEME.colors.warning, get label() { return term('Awaiting in-charge'); } },
  approved: { bg: THEME.colors.successLight, fg: THEME.colors.success, label: 'Approved — added to case' },
  declined: { bg: THEME.colors.dangerLight, fg: THEME.colors.danger, label: 'Declined' },
};

const emptyForm = () => ({
  tooth_number: '', system: '', system_is_other: false, system_other_text: '',
  diameter: '', length: '', placement_date: '', insertion_torque_ncm: '', isq: '', lot_number: '',
  iopa_url: '', iopa_original_name: '', iopa_uploading: false, reason: '',
  aug_used: 'No' as 'Yes' | 'No', augmentation: emptyAugStep2(),
  prosthetic_component: '', healing_abutment_cuff_height: '', access_channel_opening: '',
  mua_placed: '' as '' | 'Yes' | 'No', mua_angulation: '', mua_cuff_height: '',
  consent: null as Consent | null, consent_uploading: false,
  system_mismatch_ack: false,
});

export default function AddImplantSection({ procedure, onChanged }: { procedure: any; onChanged: () => void }) {
  const { user } = useAuth();
  const [modalOpen, setModalOpen] = useState(false);
  const [catalog, setCatalog] = useState<any[]>([]);
  const [ctx, setCtx] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const [resolving, setResolving] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm());
  // e-sign panel
  const [esignOpen, setEsignOpen] = useState(false);
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [consentVersion, setConsentVersion] = useState('v2.1');
  const [lang, setLang] = useState<'en' | 'hi' | 'mr'>('en');
  const [confirmed, setConfirmed] = useState(false);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [padW, setPadW] = useState(0);
  const [signing, setSigning] = useState(false);
  const [esignSaving, setEsignSaving] = useState(false);

  const procedureId = procedure?._id || procedure?.id;
  const ptype: string = procedure?.implant_procedure_type || '';
  const isZygCase = ZYGOMA_TYPES.includes(ptype);

  // Changing the implant after the consent was captured would leave a consent
  // that names a different implant — clear it so it is captured again.
  const patch = (p: Partial<ReturnType<typeof emptyForm>>) => {
    const identityChanged = ['tooth_number', 'system', 'system_other_text', 'diameter', 'length']
      .some(k => k in p && (p as any)[k] !== (form as any)[k]);
    if (identityChanged && form.consent) {
      notify('Consent cleared', 'The implant details changed, so the consent addendum must be captured again for the new details.');
    }
    setForm(prev => {
      const next = { ...prev, ...p };
      if (identityChanged) next.consent = null;
      if ('system' in p || 'system_other_text' in p) next.system_mismatch_ack = false;
      if ('tooth_number' in p && p.tooth_number !== prev.tooth_number) next.access_channel_opening = '';
      return next;
    });
  };

  const phase = STATUS_PHASE[procedure?.status];
  const eligibleType = isAdditionEligible(procedure);
  const requests: any[] = useMemo(() => procedure?.implant_addition_requests || [], [procedure]);
  const role = user?.role;
  const canAdd = eligibleType && !!phase && (
    role === 'implant_incharge' || role === 'administrator'
    || (role === 'supervisor' && (procedure?.supervisor_id === user?.id || procedure?.created_by_id === user?.id))
    || (role === 'student' && procedure?.student_id === user?.id)
  );

  const usedSites = useMemo(() => {
    const set = new Set<string>();
    (procedure?.implants || procedure?.implant_plans || []).forEach((i: any) => {
      const t = String(i.tooth_number || i.tooth || i.position || '').toUpperCase();
      if (t && i._active_in_treatment !== false) set.add(t);
    });
    (procedure?.implant_plans || []).forEach((p: any) => { if (p?.position) set.add(String(p.position).toUpperCase()); });
    requests.forEach(r => { if (String(r.status || '').startsWith('pending')) set.add(String(r.tooth_number).toUpperCase()); });
    return set;
  }, [procedure, requests]);

  const toothOptions = useMemo(() => {
    let fdi = FDI_CODES.filter(c => !usedSites.has(c));
    if (ARCH_TYPES.includes(ptype)) {
      const arch = String(procedure?.arch || '').toLowerCase();
      if (arch.startsWith('max')) fdi = fdi.filter(c => c[0] === '1' || c[0] === '2');
      else if (arch.startsWith('man')) fdi = fdi.filter(c => c[0] === '3' || c[0] === '4');
    }
    if (!isZygCase) return fdi;
    const zyg = Object.keys(ZYG_LABEL).map(prefix => {
      let n = 1;
      while (usedSites.has(`${prefix}${n}`) && n < 9) n += 1;
      return `${prefix}${n} (${ZYG_LABEL[prefix]})`;
    });
    return [...zyg, ...fdi];
  }, [usedSites, ptype, procedure?.arch, isZygCase]);
  const site = form.tooth_number.split(' ')[0];

  const openModal = async () => {
    setModalOpen(true);
    try {
      const [libRes, ctxRes, textRes] = await Promise.all([
        // Same implant library as Phase 1 / Survival Review; Zygoma cases get
        // the full catalogue (advanced + conventional).
        api.get(`/implant-library/systems${isZygCase ? '?implant_type=all' : ''}`),
        api.get(`/procedures/${procedureId}/add-implant/context`),
        api.get('/consent-texts'),
      ]);
      setCatalog(Array.isArray(libRes.data) ? libRes.data : (libRes.data?.systems || []));
      setCtx(ctxRes.data);
      setTexts(textRes.data?.texts || {});
      setConsentVersion(textRes.data?.version || 'v2.1');
    } catch {}
  };
  const systemOptions = useMemo(
    () => [...Array.from(new Set(catalog.map((c: any) => `${c.brand} — ${c.system}`))).sort((a, b) => a.localeCompare(b)), 'Other'],
    [catalog]
  );
  const selectedCatalogSystem = useMemo(
    () => catalog.find((c: any) => `${c.brand} — ${c.system}` === form.system),
    [catalog, form.system]
  );
  const diameterOptions: number[] = selectedCatalogSystem?.diameters || [];
  const lengthOptions: number[] = selectedCatalogSystem?.lengths || [];
  const systemLabel = form.system_is_other ? form.system_other_text.trim() : form.system;

  // Soft warning: brand AND system must match an implant already in the case.
  const existingSystems: string[] = useMemo(() => ctx?.existing_systems || [], [ctx]);
  const systemMismatch = useMemo(() => {
    if (!systemLabel || existingSystems.length === 0) return false;
    const n = norm(systemLabel);
    return !existingSystems.some(e => norm(e) === n || norm(e.replace(' — ', ' ')) === n);
  }, [systemLabel, existingSystems]);

  const activeCount: number = ctx?.active_implants ?? 0;
  const typeAfter = ctx ? fullArchTypeForCount(ptype, activeCount + 1) : ptype;

  const consentParams = {
    tooth_number: site,
    system: systemLabel,
    diameter: form.diameter,
    length: form.length,
    reason: form.reason.trim(),
  };
  const consentReady = !!(site && systemLabel && form.diameter && form.length);

  const pickFile = async (types: string[]) => {
    // The global attach picker renders behind this Modal — hide the form while
    // picking, then restore it (same state).
    setModalOpen(false);
    await new Promise(r => setTimeout(r, 250));
    const picked = await showUploadPicker(types);
    setModalOpen(true);
    return picked;
  };

  const handleIopa = async () => {
    try {
      const picked = await pickFile(['application/pdf', 'image/png', 'image/jpeg', 'image/heic', 'image/heif']);
      if (!picked) return;
      patch({ iopa_uploading: true });
      const fd = new FormData();
      if (Platform.OS === 'web') {
        const resp = await fetch(picked.uri);
        const blob = await resp.blob();
        // @ts-ignore RN-web FormData accepts File.
        fd.append('file', new File([blob], picked.name || 'iopa', { type: picked.type || 'image/jpeg' }));
      } else {
        // @ts-ignore native FormData blob shape.
        fd.append('file', { uri: picked.uri, name: picked.name || 'iopa.jpg', type: picked.type || 'image/jpeg' });
      }
      const up = await api.post('/uploads/media-temp', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
      if (!up.data?.filename) throw new Error('Upload returned no filename');
      patch({ iopa_url: up.data.filename, iopa_original_name: picked.name || '', iopa_uploading: false });
    } catch (e: any) {
      setModalOpen(true);
      patch({ iopa_uploading: false });
      notify('Upload failed', e?.response?.data?.detail || e?.message || 'Could not upload the radiograph.');
    }
  };

  const handleConsentUpload = async () => {
    try {
      const picked = await pickFile(['application/pdf', 'image/png', 'image/jpeg', 'image/heic', 'image/heif']);
      if (!picked) return;
      patch({ consent_uploading: true });
      const up = await uploadConsentTemp(picked);
      setForm(prev => ({ ...prev, consent_uploading: false, consent: { ...up, esigned: false } }));
      setEsignOpen(false);
    } catch (e: any) {
      setModalOpen(true);
      patch({ consent_uploading: false });
      notify('Upload failed', consentUploadError(e));
    }
  };

  const saveEsign = async () => {
    const pts = strokes.reduce((a, st) => a + st.length, 0);
    if (!confirmed) { notify('Consent', 'Please confirm the additional implant was explained to the patient.'); return; }
    if (pts < 8) { notify('Consent', 'Patient signature is required — please sign inside the box.'); return; }
    setEsignSaving(true);
    try {
      const res = await api.post(`/procedures/${procedureId}/add-implant/consent/esign`, {
        strokes, pad_width: padW || 300, pad_height: 160,
        consent_version: consentVersion, language: lang, confirmed_explained: true,
        ...consentParams,
      });
      setForm(prev => ({ ...prev, consent: res.data?.consent_form || null }));
      setEsignOpen(false);
      setStrokes([]);
      setConfirmed(false);
    } catch (e: any) {
      notify('E-signature failed', e?.response?.data?.detail || 'Could not save the signature. Please try again.');
    } finally { setEsignSaving(false); }
  };

  const validate = (): string | null => {
    if (!site) return 'Select the implant site.';
    if (!systemLabel) return 'Select or enter the implant system.';
    if (!form.diameter || !form.length) return 'Enter diameter and length.';
    if (!form.placement_date) return 'Select the placement date.';
    if (form.insertion_torque_ncm === '' || isNaN(parseFloat(form.insertion_torque_ncm))) return 'Enter the insertion torque (Ncm).';
    if (!form.iopa_url) return 'The post-operative radiograph is mandatory.';
    if (!form.prosthetic_component) return 'Select the prosthetic component placed on the new implant.';
    if (form.prosthetic_component === 'Healing Abutment Placed' && !form.healing_abutment_cuff_height.trim()) return 'Enter the healing abutment cuff height.';
    if (form.prosthetic_component === 'Immediate Loading Done' && !form.access_channel_opening) return 'Select the access channel opening.';
    if (!form.mua_placed) return 'Answer whether a Multi-Unit Abutment was placed.';
    if (form.mua_placed === 'Yes') {
      const ang = parseFloat(form.mua_angulation.replace('°', ''));
      const cuff = parseFloat(form.mua_cuff_height);
      if (isNaN(ang) || ang < 0 || ang > 45) return 'Select the MUA angulation.';
      if (isNaN(cuff) || cuff < 0 || cuff > 10) return 'Enter the MUA cuff height (0–10 mm).';
    }
    if (form.reason.trim().length < 3) return 'Enter the reason for adding this implant.';
    if (!form.consent) return 'Attach the patient consent for this implant — upload the signed addendum or e-sign it.';
    if (systemMismatch && !form.system_mismatch_ack) return 'This implant system differs from the one already used in this case — tick the acknowledgement to continue.';
    return null;
  };

  const submit = async () => {
    const err = validate();
    if (err) { notify('Incomplete', err); return; }
    setSaving(true);
    try {
      const res = await api.post(`/procedures/${procedureId}/add-implant`, {
        tooth_number: site,
        system: systemLabel,
        diameter: parseFloat(form.diameter),
        length: parseFloat(form.length),
        placement_date: form.placement_date,
        insertion_torque_ncm: parseFloat(form.insertion_torque_ncm),
        isq: form.isq ? parseFloat(form.isq) : null,
        lot_number: form.lot_number.trim(),
        iopa_url: form.iopa_url,
        iopa_original_name: form.iopa_original_name,
        reason: form.reason.trim(),
        augmentation: form.aug_used === 'Yes' ? form.augmentation : null,
        prosthetic_component: form.prosthetic_component,
        healing_abutment_cuff_height: form.prosthetic_component === 'Healing Abutment Placed' ? form.healing_abutment_cuff_height.trim() : '',
        access_channel_opening: form.prosthetic_component === 'Immediate Loading Done' ? form.access_channel_opening : '',
        mua_placed: form.mua_placed === 'Yes',
        mua_angulation: form.mua_placed === 'Yes' ? form.mua_angulation : '',
        mua_cuff_height: form.mua_placed === 'Yes' ? form.mua_cuff_height : '',
        consent_form: form.consent,
        system_mismatch_acknowledged: systemMismatch ? form.system_mismatch_ack : false,
      });
      setModalOpen(false);
      setForm(emptyForm());
      const tc = res.data?.type_change;
      notify('Submitted', res.data?.request?.status === 'approved'
        ? `Implant added to this case.${tc ? ` Case type is now ${tc.to} (was ${tc.from}).` : ''}`
        : 'Implant addition submitted for approval.');
      onChanged();
    } catch (e: any) {
      notify('Failed', e?.response?.data?.detail || 'Could not submit the implant addition.');
    } finally { setSaving(false); }
  };

  const resolve = async (reqId: string, action: 'approve' | 'decline') => {
    setResolving(reqId);
    try {
      const res = await api.post(`/procedures/${procedureId}/add-implant/${reqId}/resolve`, { action });
      const tc = res.data?.type_change;
      if (tc) notify('Case type updated', `With ${tc.active_implants} active implants this case is now ${tc.to} (was ${tc.from}).`);
      onChanged();
    } catch (e: any) {
      notify('Failed', e?.response?.data?.detail || 'Could not resolve the request.');
    } finally { setResolving(null); }
  };

  const canActOn = (r: any) => {
    if (r.status === 'pending_supervisor') {
      return role === 'implant_incharge' || role === 'administrator'
        || (role === 'supervisor' && procedure?.supervisor_id === user?.id);
    }
    if (r.status === 'pending_incharge') return role === 'implant_incharge' || role === 'administrator';
    return false;
  };

  if (!canAdd && !requests.length) return null;

  const phaseText = phase === 2 ? 'after Phase 2' : `Phase ${phase}`;

  return (
    <View style={s.card} testID="add-implant-section" data-testid="add-implant-section">
      <View style={s.head}>
        <View style={s.iconBox}>
          <Ionicons name="add-circle-outline" size={18} color={THEME.colors.primary} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={s.title}>Mid-Treatment Implant Addition</Text>
          <Text style={s.sub}>
            For this {ptype || 'multiple implants'} case: add an implant that is part of the SAME treatment plan.
            Only the new implant&apos;s details are entered — they join the existing Phase 2 record.
          </Text>
          {!!procedure?.implant_procedure_type_original && procedure.implant_procedure_type_original !== ptype && (
            <Text style={[s.sub, { color: THEME.colors.primary, fontWeight: '700' }]} testID="add-implant-type-changed">
              Originally planned as {procedure.implant_procedure_type_original} — now {ptype} after implant addition.
            </Text>
          )}
        </View>
      </View>

      {requests.map(r => {
        const chip = STATUS_CHIP[r.status] || STATUS_CHIP.pending_supervisor;
        const p = r.phase_at_request;
        return (
          <View key={r.id} style={s.reqRow} testID={`implant-addition-req-${r.id}`} data-testid={`implant-addition-req-${r.id}`}>
            <View style={{ flex: 1 }}>
              <Text style={s.reqTitle}>Site {r.tooth_number} · {r.system} · Ø{r.diameter} × {r.length}mm</Text>
              <Text style={s.reqSub}>{p === 2 ? 'After Phase 2' : `Phase ${p}`} · by {r.requested_by_name} · {String(r.requested_at || '').slice(0, 10)}</Text>
              {r.insertion_torque_ncm != null && (
                <Text style={s.reqSub}>
                  Torque {r.insertion_torque_ncm} Ncm{r.isq != null ? ` · ISQ ${r.isq}` : ''}{r.prosthetic_component ? ` · ${r.prosthetic_component}` : ''}
                  {r.mua_placed ? ` · MUA ${r.mua_angulation || ''} / ${r.mua_cuff_height || ''} mm` : ''}
                </Text>
              )}
              {!!r.reason && <Text style={s.reqSub}>Reason: {r.reason}</Text>}
              {!!r.system_mismatch && (
                <View style={s.warnInline} testID={`implant-addition-mismatch-${r.id}`}>
                  <Ionicons name="warning-outline" size={13} color={THEME.colors.warning} />
                  <Text style={s.warnInlineT}>
                    Different implant system — case uses {(r.system_mismatch.existing_systems || []).join(', ')}
                  </Text>
                </View>
              )}
              {!!r.consent_form?.filename && (
                <TouchableOpacity accessibilityRole="button" onPress={() => openStoredFile(r.consent_form.filename)} style={s.linkRow}
                  testID={`implant-addition-consent-${r.id}`}>
                  <Ionicons name="document-text-outline" size={13} color={THEME.colors.primary} />
                  <Text style={s.linkT}>View consent{r.consent_form.esigned ? ' (e-signed)' : ''}</Text>
                </TouchableOpacity>
              )}
              {!!r.type_change && (
                <Text style={[s.reqSub, { color: THEME.colors.primary, fontWeight: '700' }]}>
                  Case type changed: {r.type_change.from} → {r.type_change.to}
                </Text>
              )}
              <View style={[s.chip, { backgroundColor: chip.bg }]}>
                <Text style={[s.chipT, { color: chip.fg }]}>{chip.label}</Text>
              </View>
            </View>
            {canActOn(r) && (
              <View style={{ gap: 6 }}>
                <TouchableOpacity accessibilityRole="button" style={s.approveBtn} disabled={resolving === r.id}
                  onPress={() => resolve(r.id, 'approve')}
                  testID={`implant-addition-approve-${r.id}`} data-testid={`implant-addition-approve-${r.id}`}>
                  <Text style={s.approveT}>{resolving === r.id ? '...' : 'Approve'}</Text>
                </TouchableOpacity>
                <TouchableOpacity accessibilityRole="button" style={s.declineBtn} disabled={resolving === r.id}
                  onPress={() => resolve(r.id, 'decline')}
                  testID={`implant-addition-decline-${r.id}`} data-testid={`implant-addition-decline-${r.id}`}>
                  <Text style={s.declineT}>Decline</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        );
      })}

      {canAdd && (
        <TouchableOpacity accessibilityRole="button" style={s.addBtn} onPress={openModal} testID="add-implant-btn" data-testid="add-implant-btn" activeOpacity={0.7}>
          <Ionicons name="add" size={16} color={THEME.colors.primary} />
          <Text style={s.addBtnT}>Add implant to this treatment</Text>
        </TouchableOpacity>
      )}

      <Modal transparent visible={modalOpen} animationType="slide" onRequestClose={() => setModalOpen(false)}>
<ToastHost />
        <View style={s.mBackdrop}>
          <View style={s.formSheet}>
            <View style={s.formHead}>
              <Text style={s.formTitle}>Add Implant — {phaseText}</Text>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close" onPress={() => setModalOpen(false)} testID="add-implant-close" data-testid="add-implant-close">
                <Ionicons name="close" size={22} color={THEME.colors.textSecondary} />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: 560 }} keyboardShouldPersistTaps="handled" scrollEnabled={!signing}>
              <View style={s.infoBox}>
                <Ionicons name="information-circle-outline" size={15} color={THEME.colors.primary} />
                <Text style={s.infoT}>
                  Enter details for the NEW implant only. The {activeCount || 'existing'} implant{activeCount === 1 ? '' : 's'} already placed keep their approved Phase 2 record.
                </Text>
              </View>

              <Text style={s.sectionH}>Implant</Text>
              <Text style={s.lbl}>{isZygCase ? 'Implant Site *' : 'FDI Tooth Site *'}</Text>
              <Dropdown value={form.tooth_number} options={toothOptions} placeholder={isZygCase ? 'Select site' : 'Select tooth (FDI)'}
                onChange={v => patch({ tooth_number: v })} testID="add-implant-tooth" />
              {ARCH_TYPES.includes(ptype) && !!procedure?.arch && (
                <Text style={s.hint}>Sites limited to the {procedure.arch} arch treated in this case.</Text>
              )}

              <Text style={s.lbl}>Implant System *</Text>
              <Dropdown value={form.system} options={systemOptions} placeholder="Select Implant System"
                onChange={v => patch({ system: v, system_is_other: v === 'Other', diameter: '', length: '' })} testID="add-implant-system" />
              {form.system_is_other && (
                <TextInput accessibilityLabel="Enter implant brand and system" style={s.input} placeholder="Enter implant brand and system" value={form.system_other_text}
                  onChangeText={v => patch({ system_other_text: v })} testID="add-implant-system-other" data-testid="add-implant-system-other" />
              )}
              {systemMismatch && (
                <View style={s.warnBox} testID="add-implant-system-warning" data-testid="add-implant-system-warning">
                  <View style={{ flexDirection: 'row', gap: 6, alignItems: 'flex-start' }}>
                    <Ionicons name="warning-outline" size={16} color={THEME.colors.warning} />
                    <Text style={s.warnT}>
                      Different implant system. This case already uses {existingSystems.join(', ')}. Check prosthetic
                      component, driver and MUA compatibility before continuing.
                    </Text>
                  </View>
                  <TouchableOpacity accessibilityRole="checkbox" accessibilityState={{ checked: !!(form.system_mismatch_ack) }} style={s.checkRow} onPress={() => patch({ system_mismatch_ack: !form.system_mismatch_ack })}
                    testID="add-implant-system-ack" data-testid="add-implant-system-ack">
                    <Ionicons name={form.system_mismatch_ack ? 'checkbox' : 'square-outline'} size={19}
                      color={form.system_mismatch_ack ? THEME.colors.warning : THEME.colors.warning} />
                    <Text style={s.checkT}>I understand — continue with a different system</Text>
                  </TouchableOpacity>
                </View>
              )}

              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Text style={s.lbl}>Diameter (mm) *</Text>
                  {diameterOptions.length > 0 ? (
                    <Dropdown value={form.diameter ? `${form.diameter} mm` : ''} options={diameterOptions.map(d => `${d} mm`)}
                      placeholder="Diameter (mm)" onChange={v => patch({ diameter: v.replace(' mm', '') })} testID="add-implant-diameter" />
                  ) : (
                    <TextInput style={s.input} placeholder="e.g. 4.3" keyboardType="decimal-pad" value={form.diameter}
                      onChangeText={v => patch({ diameter: v })} testID="add-implant-diameter" data-testid="add-implant-diameter" />
                  )}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.lbl}>Length (mm) *</Text>
                  {lengthOptions.length > 0 ? (
                    <Dropdown value={form.length ? `${form.length} mm` : ''} options={lengthOptions.map(l => `${l} mm`)}
                      placeholder="Length (mm)" onChange={v => patch({ length: v.replace(' mm', '') })} testID="add-implant-length" />
                  ) : (
                    <TextInput style={s.input} placeholder="e.g. 10" keyboardType="decimal-pad" value={form.length}
                      onChangeText={v => patch({ length: v })} testID="add-implant-length" data-testid="add-implant-length" />
                  )}
                </View>
              </View>

              <Text style={s.lbl}>Lot / Batch number</Text>
              <TextInput accessibilityLabel="Lot / Batch number" style={s.input} placeholder="From the implant label" value={form.lot_number}
                onChangeText={v => patch({ lot_number: v })} testID="add-implant-lot" data-testid="add-implant-lot" />

              <Text style={s.sectionH}>Surgery</Text>
              <Text style={s.lbl}>Placement date *</Text>
              <PlacementDatePicker value={form.placement_date} onChange={(iso: string) => patch({ placement_date: iso })}
                maxDate={new Date().toISOString().slice(0, 10)} placeholder="Tap to select placement date"
                invalid={!form.placement_date} testID="add-implant-date" />

              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Text style={s.lbl}>Insertion torque (Ncm) *</Text>
                  <TextInput accessibilityLabel="Insertion torque (Ncm)" style={s.input} placeholder="e.g. 35" keyboardType="decimal-pad" value={form.insertion_torque_ncm}
                    onChangeText={v => patch({ insertion_torque_ncm: v })} testID="add-implant-torque" data-testid="add-implant-torque" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.lbl}>ISQ (optional){phase === 4 ? ' — else flagged pending stage-2' : ''}</Text>
                  <TextInput style={s.input} placeholder="e.g. 72" keyboardType="decimal-pad" value={form.isq}
                    onChangeText={v => patch({ isq: v })} testID="add-implant-isq" data-testid="add-implant-isq" />
                </View>
              </View>

              <Text style={s.lbl}>Post-operative radiograph (IOPA / OPG) *</Text>
              <TouchableOpacity accessibilityRole="button" style={[s.iopaBtn, !!form.iopa_url && s.iopaBtnDone]} onPress={handleIopa}
                disabled={form.iopa_uploading} testID="add-implant-iopa-btn" data-testid="add-implant-iopa-btn">
                {form.iopa_uploading ? <ActivityIndicator size="small" color={THEME.colors.primary} /> : (
                  <>
                    <Ionicons name={form.iopa_url ? 'checkmark-circle' : 'cloud-upload-outline'} size={16}
                      color={form.iopa_url ? THEME.colors.success : THEME.colors.primary} />
                    <Text style={[s.iopaT, !!form.iopa_url && { color: THEME.colors.success }]}>
                      {form.iopa_url ? 'Radiograph uploaded' : 'Upload radiograph (mandatory)'}
                    </Text>
                  </>
                )}
              </TouchableOpacity>

              <Text style={s.lbl}>Bone and Soft Tissue Augmentation</Text>
              <View style={{ flexDirection: 'row', gap: 12, marginTop: 4 }}>
                <TouchableOpacity accessibilityRole="button" style={[s.pill, form.aug_used === 'Yes' && s.pillOn]}
                  onPress={() => patch({ aug_used: 'Yes' })} testID="add-implant-aug-yes" data-testid="add-implant-aug-yes">
                  <Text style={[s.pillT, form.aug_used === 'Yes' && s.pillTOn]}>Yes</Text>
                </TouchableOpacity>
                <TouchableOpacity accessibilityRole="button" style={[s.pill, form.aug_used !== 'Yes' && s.pillOn]}
                  onPress={() => patch({ aug_used: 'No', augmentation: emptyAugStep2() })} testID="add-implant-aug-no" data-testid="add-implant-aug-no">
                  <Text style={[s.pillT, form.aug_used !== 'Yes' && s.pillTOn]}>No</Text>
                </TouchableOpacity>
              </View>
              {form.aug_used === 'Yes' && (
                <AugStep2Form value={form.augmentation} onChange={(v: any) => patch({ augmentation: v })} testPrefix="add-implant-aug" />
              )}

              <Text style={s.sectionH}>Prosthetic</Text>
              <Text style={s.lbl}>Prosthetic component placed *</Text>
              <View style={s.chipWrap}>
                {PROSTHETIC_COMPONENTS.map(opt => (
                  <TouchableOpacity accessibilityRole="button" key={opt} style={[s.pill, form.prosthetic_component === opt && s.pillOn]}
                    onPress={() => patch({ prosthetic_component: opt })}
                    testID={`add-implant-pc-${opt.replace(/\s+/g, '-')}`} data-testid={`add-implant-pc-${opt.replace(/\s+/g, '-')}`}>
                    <Text style={[s.pillT, form.prosthetic_component === opt && s.pillTOn]}>{opt}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              {form.prosthetic_component === 'Healing Abutment Placed' && (
                <>
                  <Text style={s.lbl}>Healing abutment cuff height (mm) *</Text>
                  <TextInput style={s.input} placeholder="e.g. 3" keyboardType="decimal-pad" value={form.healing_abutment_cuff_height}
                    onChangeText={v => patch({ healing_abutment_cuff_height: v })} maxLength={5}
                    testID="add-implant-cuff" data-testid="add-implant-cuff" />
                </>
              )}
              {form.prosthetic_component === 'Immediate Loading Done' && (
                <>
                  <Text style={s.lbl}>Access channel opening *</Text>
                  {site ? (
                    <View style={s.chipWrap}>
                      {accessChannelOptions(site).map(opt => (
                        <TouchableOpacity accessibilityRole="button" key={opt} style={[s.pill, form.access_channel_opening === opt && s.pillOn]}
                          onPress={() => patch({ access_channel_opening: opt })}
                          testID={`add-implant-access-${opt}`} data-testid={`add-implant-access-${opt}`}>
                          <Text style={[s.pillT, form.access_channel_opening === opt && s.pillTOn]}>{opt}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  ) : <Text style={s.hint}>Select the implant site first.</Text>}
                </>
              )}

              <Text style={s.lbl}>Multi-Unit Abutment (MUA) placed? *</Text>
              <View style={{ flexDirection: 'row', gap: 12, marginTop: 4 }}>
                {(['Yes', 'No'] as const).map(v => (
                  <TouchableOpacity accessibilityRole="button" key={v} style={[s.pill, form.mua_placed === v && s.pillOn]}
                    onPress={() => patch({ mua_placed: v })} testID={`add-implant-mua-${v.toLowerCase()}`} data-testid={`add-implant-mua-${v.toLowerCase()}`}>
                    <Text style={[s.pillT, form.mua_placed === v && s.pillTOn]}>{v}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              {form.mua_placed === 'Yes' && (
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={s.lbl}>MUA angulation *</Text>
                    <Dropdown value={form.mua_angulation} options={MUA_ANGULATIONS} placeholder="Angulation"
                      onChange={v => patch({ mua_angulation: v })} testID="add-implant-mua-angulation" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.lbl}>MUA cuff height (mm) *</Text>
                    <TextInput accessibilityLabel="MUA cuff height (mm)" style={s.input} placeholder="0–10" keyboardType="decimal-pad" value={form.mua_cuff_height}
                      onChangeText={v => patch({ mua_cuff_height: v })} maxLength={4}
                      testID="add-implant-mua-cuff" data-testid="add-implant-mua-cuff" />
                  </View>
                </View>
              )}

              <Text style={s.lbl}>Reason for Addition *</Text>
              <TextInput accessibilityLabel="Reason for Addition" style={[s.input, { minHeight: 64, textAlignVertical: 'top' }]} multiline
                placeholder="e.g. Extra posterior implant added for AP spread / prosthesis support"
                value={form.reason} onChangeText={v => patch({ reason: v })}
                testID="add-implant-reason" data-testid="add-implant-reason" />

              {/* ── Patient consent for the added implant ── */}
              <Text style={s.sectionH}>Patient Consent for This Implant *</Text>
              <Text style={s.hint}>
                The original consent stays on file. This addendum covers the new implant only — print and upload it signed, or e-sign it here.
              </Text>
              {form.consent ? (
                <View style={s.consentDone} testID="add-implant-consent-attached" data-testid="add-implant-consent-attached">
                  <Ionicons name="checkmark-circle" size={17} color={THEME.colors.success} />
                  <TouchableOpacity accessibilityRole="button" style={{ flex: 1 }} onPress={() => openStoredFile(form.consent!.filename)}>
                    <Text style={s.consentDoneT} numberOfLines={1}>
                      {form.consent.esigned ? 'E-signed consent addendum' : (form.consent.original_name || 'Signed consent uploaded')}
                    </Text>
                    <Text style={s.linkT}>View</Text>
                  </TouchableOpacity>
                  <TouchableOpacity accessibilityRole="button" onPress={() => patch({ consent: null })} testID="add-implant-consent-remove">
                    <Text style={[s.linkT, { color: THEME.colors.danger }]}>Replace</Text>
                  </TouchableOpacity>
                </View>
              ) : !consentReady ? (
                <Text style={[s.hint, { color: THEME.colors.warning }]}>Select the site, system, diameter and length first — the addendum names the implant.</Text>
              ) : (
                <>
                  <View style={s.chipWrap}>
                    <TouchableOpacity accessibilityRole="button" style={s.consentBtn} onPress={() => openAdditionConsentTemplate(String(procedureId), consentParams, 'open')}
                      testID="add-implant-consent-view" data-testid="add-implant-consent-view">
                      <Ionicons name="document-text-outline" size={15} color={THEME.colors.primary} />
                      <Text style={s.consentBtnT}>View / Share addendum</Text>
                    </TouchableOpacity>
                    <TouchableOpacity accessibilityRole="button" style={s.consentBtn} onPress={() => openAdditionConsentTemplate(String(procedureId), consentParams, 'print')}
                      testID="add-implant-consent-print" data-testid="add-implant-consent-print">
                      <Ionicons name="print-outline" size={15} color={THEME.colors.primary} />
                      <Text style={s.consentBtnT}>Print</Text>
                    </TouchableOpacity>
                    <TouchableOpacity accessibilityRole="button" style={s.consentBtn} onPress={handleConsentUpload} disabled={form.consent_uploading}
                      testID="add-implant-consent-upload" data-testid="add-implant-consent-upload">
                      {form.consent_uploading ? <ActivityIndicator size="small" color={THEME.colors.primary} /> : (
                        <>
                          <Ionicons name="cloud-upload-outline" size={15} color={THEME.colors.primary} />
                          <Text style={s.consentBtnT}>Upload signed consent</Text>
                        </>
                      )}
                    </TouchableOpacity>
                    <TouchableOpacity accessibilityRole="button" style={[s.consentBtn, { borderColor: THEME.colors.teal }]} onPress={() => setEsignOpen(o => !o)}
                      testID="add-implant-consent-esign" data-testid="add-implant-consent-esign">
                      <Ionicons name="finger-print" size={15} color={THEME.colors.teal} />
                      <Text style={[s.consentBtnT, { color: THEME.colors.teal }]}>{esignOpen ? 'Close e-sign' : 'E-sign now'}</Text>
                    </TouchableOpacity>
                  </View>
                  {esignOpen && (
                    <View style={s.esignBox} testID="add-implant-esign-panel">
                      <Text style={s.esignH}>Consent addendum — Site {site} · {systemLabel} · Ø{form.diameter} × {form.length} mm</Text>
                      <View style={[s.chipWrap, { marginTop: 6 }]}>
                        {LANGS.map(l => (
                          <TouchableOpacity accessibilityRole="button" key={l.code} style={[s.pill, lang === l.code && s.pillOn]} onPress={() => setLang(l.code as any)}
                            testID={`add-implant-consent-lang-${l.code}`}>
                            <Text style={[s.pillT, lang === l.code && s.pillTOn]}>{l.label}</Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                      <Text style={s.esignText}>{texts[lang] || texts.en || ''}</Text>
                      {ctx && typeAfter !== ptype && (
                        <Text style={[s.esignText, { fontWeight: '700' }]}>With this implant the treatment changes from {ptype} to {typeAfter}.</Text>
                      )}
                      <TouchableOpacity accessibilityRole="checkbox" accessibilityState={{ checked: !!(confirmed) }} style={s.checkRow} onPress={() => setConfirmed(c => !c)} testID="add-implant-consent-confirm">
                        <Ionicons name={confirmed ? 'checkbox' : 'square-outline'} size={19} color={confirmed ? THEME.colors.primary : THEME.colors.iconMuted} />
                        <Text style={s.checkT}>The additional implant, its risks and alternatives were explained to the patient in the selected language, and the patient agreed to sign.</Text>
                      </TouchableOpacity>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 6 }}>
                        <Text style={s.lbl}>Patient signature</Text>
                        <TouchableOpacity accessibilityRole="button" onPress={() => setStrokes([])} disabled={!strokes.length}>
                          <Text style={[s.linkT, { color: THEME.colors.danger, opacity: strokes.length ? 1 : 0.4 }]}>Clear</Text>
                        </TouchableOpacity>
                      </View>
                      <View onLayout={e => setPadW(e.nativeEvent.layout.width)} style={{ marginTop: 4 }}>
                        <SignaturePad strokes={strokes} onChange={setStrokes} height={160}
                          testID="add-implant-signature-pad" onSigningChange={setSigning} />
                      </View>
                      <TouchableOpacity accessibilityRole="button" style={[s.submitBtn, { backgroundColor: THEME.colors.teal }, esignSaving && { opacity: 0.6 }]}
                        onPress={saveEsign} disabled={esignSaving} testID="add-implant-esign-save" data-testid="add-implant-esign-save">
                        <Text style={s.submitT}>{esignSaving ? 'Saving...' : 'Save e-signed consent'}</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </>
              )}

              {ctx && FULL_ARCH_TYPES.includes(ptype) && typeAfter !== ptype && (
                <View style={s.infoBox} testID="add-implant-type-preview" data-testid="add-implant-type-preview">
                  <Ionicons name="swap-horizontal" size={15} color={THEME.colors.primary} />
                  <Text style={s.infoT}>
                    On final approval this case changes from {ptype} to {typeAfter} ({activeCount + 1} active implants).
                  </Text>
                </View>
              )}

              <TouchableOpacity accessibilityRole="button" style={[s.submitBtn, saving && { opacity: 0.6 }]} onPress={submit} disabled={saving}
                testID="add-implant-submit" data-testid="add-implant-submit">
                <Text style={s.submitT}>{saving ? 'Submitting...' : (role === 'implant_incharge' || role === 'administrator' ? 'Add Implant to Case' : 'Submit for Approval')}</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: THEME.colors.surface,
    borderRadius: 16,
    padding: 16,
    marginHorizontal: 12,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: THEME.colors.border,
    shadowColor: THEME.colors.black,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1,
  },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  iconBox: {
    width: 34,
    height: 34,
    borderRadius: 8,
    backgroundColor: THEME.colors.primarySubtle,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  title: { fontSize: 15, fontWeight: '700', color: THEME.colors.text, letterSpacing: 0.2 },
  sub: { fontSize: 12.5, color: THEME.colors.textMuted, marginTop: 4, lineHeight: 18 },
  reqRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: THEME.colors.surfaceSubtle,
    borderRadius: 10,
    padding: 12,
    marginTop: 12,
    borderWidth: 1,
    borderColor: THEME.colors.border,
  },
  reqTitle: { fontSize: 13, fontWeight: '700', color: THEME.colors.text },
  reqSub: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 2 },
  chip: { alignSelf: 'flex-start', borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3, marginTop: 6 },
  chipT: { fontSize: 11, fontWeight: '700' },
  approveBtn: { backgroundColor: THEME.colors.success, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 7 },
  approveT: { color: THEME.colors.textInverse, fontSize: 12, fontWeight: '700' },
  declineBtn: {
    borderWidth: 1,
    borderColor: THEME.colors.dangerBorder,
    backgroundColor: THEME.colors.dangerLight,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  declineT: { color: THEME.colors.danger, fontSize: 12, fontWeight: '700' },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: THEME.colors.primarySubtle,
    borderWidth: 1,
    borderColor: THEME.colors.primaryBorder,
    borderRadius: 10,
    paddingVertical: 10,
    marginTop: 12,
  },
  addBtnT: { color: THEME.colors.primary, fontSize: 13.5, fontWeight: '600' },
  mBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 18 },
  mSheet: { backgroundColor: THEME.colors.surface, borderRadius: 14, padding: 14, maxHeight: 500 },
  mTitle: { fontSize: 14, fontWeight: '800', color: THEME.colors.textBody, marginBottom: 8 },
  mItem: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 10, paddingHorizontal: 8, borderBottomWidth: 1, borderBottomColor: THEME.colors.borderLight },
  mItemOn: { backgroundColor: THEME.colors.primaryLight, borderRadius: 8 },
  mItemT: { fontSize: 13.5, color: THEME.colors.textBody },
  formSheet: { backgroundColor: THEME.colors.surface, borderRadius: 14, padding: 16 },
  formHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  formTitle: { fontSize: 16, fontWeight: '800', color: THEME.colors.primary },
  lbl: { fontSize: 12.5, fontWeight: '700', color: THEME.colors.textSecondary, marginTop: 10 },
  input: { borderWidth: 1, borderColor: THEME.colors.borderStrong, borderRadius: 9, paddingHorizontal: 11, paddingVertical: 9, fontSize: 13.5, color: THEME.colors.textBody, marginTop: 5, backgroundColor: THEME.colors.surface },
  select: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderWidth: 1, borderColor: THEME.colors.borderStrong, borderRadius: 9, paddingHorizontal: 11, paddingVertical: 10, marginTop: 5, backgroundColor: THEME.colors.surface },
  selectT: { fontSize: 13.5, color: THEME.colors.textBody, flex: 1 },
  iopaBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderWidth: 1.5, borderColor: THEME.colors.primary, borderStyle: 'dashed', borderRadius: 9, paddingVertical: 11, marginTop: 5 },
  iopaBtnDone: { borderColor: THEME.colors.success, borderStyle: 'solid', backgroundColor: THEME.colors.successLight },
  iopaT: { fontSize: 12.5, fontWeight: '700', color: THEME.colors.primary },
  pill: { borderWidth: 1, borderColor: THEME.colors.borderStrong, borderRadius: 999, paddingHorizontal: 18, paddingVertical: 7 },
  pillOn: { backgroundColor: THEME.colors.primary, borderColor: THEME.colors.primary },
  pillT: { fontSize: 12.5, fontWeight: '700', color: THEME.colors.textSecondary },
  pillTOn: { color: THEME.colors.textInverse },
  submitBtn: { backgroundColor: THEME.colors.success, borderRadius: 999, paddingVertical: 12, alignItems: 'center', marginTop: 16, marginBottom: 6 },
  submitT: { color: THEME.colors.textInverse, fontSize: 14, fontWeight: '800' },
  sectionH: { fontSize: 13.5, fontWeight: '800', color: THEME.colors.text, marginTop: 18, borderTopWidth: 1, borderTopColor: THEME.colors.borderLight, paddingTop: 12 },
  hint: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 4, lineHeight: 16 },
  infoBox: { flexDirection: 'row', gap: 7, alignItems: 'flex-start', backgroundColor: THEME.colors.primaryLight, borderRadius: 9, padding: 10, marginTop: 10 },
  infoT: { flex: 1, fontSize: 12, color: THEME.colors.primaryDark, lineHeight: 17 },
  warnBox: { backgroundColor: THEME.colors.goldLight, borderWidth: 1, borderColor: THEME.colors.goldBorder, borderRadius: 9, padding: 10, marginTop: 8 },
  warnT: { flex: 1, fontSize: 12, color: THEME.colors.warning, lineHeight: 17 },
  warnInline: { flexDirection: 'row', gap: 5, alignItems: 'center', marginTop: 4 },
  warnInlineT: { flex: 1, fontSize: 12, color: THEME.colors.warning, fontWeight: '600' },
  checkRow: { flexDirection: 'row', gap: 8, alignItems: 'flex-start', marginTop: 8 },
  checkT: { flex: 1, fontSize: 12, color: THEME.colors.textBody, lineHeight: 17 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 },
  linkT: { fontSize: 12, fontWeight: '700', color: THEME.colors.primary },
  consentBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderColor: THEME.colors.primaryMuted, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 },
  consentBtnT: { fontSize: 12, fontWeight: '700', color: THEME.colors.primary },
  consentDone: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: THEME.colors.successLight, borderWidth: 1, borderColor: THEME.colors.successBorder, borderRadius: 9, padding: 10, marginTop: 8 },
  consentDoneT: { fontSize: 12.5, fontWeight: '700', color: THEME.colors.success },
  esignBox: { borderWidth: 1, borderColor: THEME.colors.tealBorder, backgroundColor: THEME.colors.surfaceSubtle, borderRadius: 10, padding: 10, marginTop: 10 },
  esignH: { fontSize: 12.5, fontWeight: '800', color: THEME.colors.teal },
  esignText: { fontSize: 12.5, color: THEME.colors.text, lineHeight: 19, marginTop: 8 },
});
