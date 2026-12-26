import { THEME } from '@/constants/theme';
import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { View, Text, StyleSheet, TextInput, ActivityIndicator, Modal, ScrollView, Switch, KeyboardAvoidingView, Platform } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import api from '../../utils/api';

import TorqueHistoryModal from './TorqueHistoryModal';
import TorqueComparisonCard from './TorqueComparisonCard';
import { notify } from '../../utils/toast';
import ToastHost from '../ToastHost';

export type Ctx = 'phase2_temporary' | 'phase3_second_stage' | 'phase3_delayed_temporary' | 'phase4_final';
interface Rec { min: number | null; max: number | null; source: string; text: string; source_line?: string }
interface Joint { level: string; kind: string; label: string; recommended: Rec; record: any; carry_forward: any; pending: any; new_screw_offered: boolean; phase2_reference?: { applied_ncm: number | null; method: string; visit_date?: string } | null }
interface Card { fdi: string; brand?: string; system?: string; diameter?: number; length?: number; insertion_torque_ncm?: number; retention: string;
  mua_angled?: boolean | null; mua_changed?: boolean; healing_abutment_placed?: boolean | null; cement?: any; joints: Joint[]; w3_applies: boolean }
interface JState { method: string; applied: string; reason_code?: string | null; reason_note?: string; pending_final_torque?: boolean; retorqued_10min?: boolean | null; new_screw?: boolean | null; retightened_today?: boolean; later?: boolean }
interface Meta { retentions: { key: string; label: string }[]; reasons: { code: string; label: string; for: string[] }[]; cements: string[]; wrench_types: { key: string; label: string }[] }

const MATRIX: Record<string, [string, string][]> = {
  screw_direct: [['implant_level', 'prosthetic_screw_direct']], cement: [['implant_level', 'abutment_screw']],
  mua_screw: [['implant_level', 'multi_unit_abutment'], ['abutment_level', 'prosthetic_screw_on_mua']],
  stud_attachment: [['implant_level', 'attachment_abutment']], bar_on_mua: [['implant_level', 'multi_unit_abutment'], ['abutment_level', 'bar_screw']],
  bar_direct: [['implant_level', 'bar_screw']], no_screw: [],
};
const LABEL: Record<string, string> = { abutment_screw: 'Abutment screw', prosthetic_screw_direct: 'Prosthetic screw', multi_unit_abutment: 'Multi-unit abutment',
  attachment_abutment: 'Attachment abutment', bar_screw: 'Bar screw', prosthetic_screw_on_mua: 'Prosthetic screw' };
const METHODS = [['torque_wrench', 'Torque wrench'], ['hand_tightened', 'Hand-tightened'], ['not_recorded', 'Not recorded']] as const;
const CTX_SHORT: Record<string, string> = { phase2_temporary: 'Phase 2', phase3_second_stage: 'Phase 3', phase3_delayed_temporary: 'Phase 3', phase4_final: 'Phase 4' };
const SITE_TYPE: Record<string, string> = { screw_direct: 'Screw', cement: 'Cement', stud_attachment: 'Stud', bar_direct: 'Bar', no_screw: 'No screw' };
const HEAD: Record<string, string> = { multi_unit_abutment: 'Multi-unit', prosthetic_screw_on_mua: 'Prosthetic', prosthetic_screw_direct: 'Prosthetic screw', abutment_screw: 'Abutment screw',
  attachment_abutment: 'Attachment', bar_screw: 'Bar screw' };
export const CTX_LABEL: Record<string, string> = { phase2_temporary: 'Phase 2 provisional', phase3_second_stage: 'Phase 3 second stage',
  phase3_delayed_temporary: 'Phase 3 delayed provisional', phase4_final: 'Phase 4 final delivery', phase5_recall: 'Phase 5 recall' };

/** Warnings for one joint (§6.3). Returns the codes that need a reason. */
export function jointWarnings(applied: number | null, method: string, rec: Rec, insertion: number | null | undefined, w3: boolean) {
  const out: { code: string; msg: string }[] = [];
  if (method !== 'torque_wrench') out.push({ code: 'W4', msg: 'Torque not recorded with a torque wrench' });
  else if (applied != null && rec.min != null) {
    if (applied < rec.min) out.push({ code: 'W1', msg: `Below the manufacturer's recommended ${rec.text.replace('Recommended ', '')}` });
    if (applied > (rec.max ?? rec.min)) out.push({ code: 'W2', msg: `Above the manufacturer's recommended ${rec.text.replace('Recommended ', '')}` });
  }
  if (w3 && method === 'torque_wrench' && applied != null && insertion != null && applied > insertion)
    out.push({ code: 'W3', msg: `Exceeds this implant's insertion torque (${insertion} Ncm). The implant may rotate — use counter-torque or reduce the torque` });
  return out;
}

/** Simple tap-to-open dropdown (one choice). */
function Dropdown({ value, options, placeholder, onChange, disabled, testID }: { value: string | null; options: { key: string; label: string }[]; placeholder: string; onChange: (k: string) => void; disabled?: boolean; testID: string }) {
  const [open, setOpen] = useState(false);
  const sel = options.find((o) => o.key === value);
  return (
    <View>
      <TouchableOpacity accessibilityRole="button" disabled={disabled} style={styles.dd} onPress={() => setOpen(!open)} testID={testID}>
        <Text style={[styles.ddText, !sel && { color: THEME.colors.textMuted }]} numberOfLines={2}>{sel ? sel.label : placeholder}</Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={THEME.colors.textSecondary} />
      </TouchableOpacity>
      {open && (
        <View style={styles.ddList}>
          {options.map((o) => (
            <TouchableOpacity accessibilityRole="button" key={o.key} style={[styles.ddItem, o.key === value && styles.ddItemOn]} onPress={() => { onChange(o.key); setOpen(false); }} testID={`${testID}-${o.key}`}>
              <Text style={[styles.ddText, o.key === value && { color: THEME.colors.purple, fontWeight: '700' }]}>{o.label}</Text>
            </TouchableOpacity>))}
        </View>)}
    </View>
  );
}

export function WrenchBlock({ value, onChange }: { value: any; onChange: (w: any) => void }) {
  const router = useRouter();
  const [list, setList] = useState<any[]>([]);
  const [types, setTypes] = useState<{ key: string; label: string }[]>([]);
  useEffect(() => {
    api.get('/torque-wrenches').then((r) => setList(r.data.wrenches.filter((w: any) => w.active))).catch(() => {});
    api.get('/screw-torque/meta').then((r) => setTypes(r.data.wrench_types)).catch(() => {});
  }, []);
  const sel = value?.id ? list.find((w) => w.id === value.id) : null;
  return (
    <View style={styles.wrench} testID="torque-wrench-block">
      <View style={styles.wrenchHead}><Text style={styles.small}>Torque wrench (optional)</Text>
        <TouchableOpacity accessibilityRole="button" onPress={() => router.push('/torque-wrenches' as any)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} testID="wrench-register-link"><Text style={[styles.quickText]}>Wrench list</Text></TouchableOpacity></View>
      <Dropdown testID="wrench-dropdown" placeholder="Select torque wrench"
        value={value?.id || (value?.other ? '__other' : null)}
        options={[{ key: '__none', label: 'No wrench selected' }, ...list.map((w) => ({ key: w.id, label: w.label })), { key: '__other', label: 'Other wrench' }]}
        onChange={(k2) => onChange(k2 === '__none' ? null : k2 === '__other' ? (value?.other ? value : { other: true, type: 'toggle', last_calibrated_on: '' }) : { id: k2 })} />
      {sel && <Text style={styles.small}>{types.find((t) => t.key === sel.type)?.label || sel.type} · last calibrated {sel.last_calibrated_on || '—'}</Text>}
      {sel?.calibration_hint && <Text style={styles.hint7} testID="w7-hint">{sel.calibration_hint}</Text>}
      {value?.other && (
        <View style={{ gap: 6, marginTop: 6 }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {types.map((t) => <TouchableOpacity accessibilityRole="button" key={t.key} style={[styles.chip, value.type === t.key && styles.chipOn]} onPress={() => onChange({ ...value, type: t.key })}><Text style={[styles.chipText, value.type === t.key && styles.chipTextOn]}>{t.label}</Text></TouchableOpacity>)}
          </View>
          <TextInput accessibilityLabel="Last calibration date (YYYY-MM-DD)" style={styles.input} placeholder="Last calibration date (YYYY-MM-DD)" value={value.last_calibrated_on} onChangeText={(x) => onChange({ ...value, last_calibrated_on: x })} testID="wrench-other-date" />
          {!value.last_calibrated_on && <Text style={styles.hint7}>Calibration date not recorded</Text>}
        </View>
      )}
    </View>
  );
}

interface Props { procedureId: string; context: Ctx; title: string; delayedTemporaryId?: string; showHealingToggle?: boolean; onSaved?: () => void;
  /** Phase 2 form: no Save button — the parent collects the body via ref and posts it after its own submit. */
  deferred?: boolean; fdis?: string[]; insertionTorques?: Record<string, number | null>; style?: any;
  /** Saved values show read-only until the user taps Edit (Phase 2 review). */
  lockable?: boolean;
  /** Render nothing once loaded if no implant qualifies (e.g. Phase 3 with no provisional prosthesis). */
  hideWhenEmpty?: boolean;
  /** Provisional picked on the parent form: sets the starting retention before anything is typed. */
  prosthesis?: string | null }
/** collect(): false = validation failed (alert / reason sheet shown), null = nothing loaded, otherwise the POST body. */
export interface TorqueHandle { collect: () => any }

/** T1 / T2 / T3 / T8 — tightening torque per implant (FDI) and screw joint. The app records what the clinician reads off the wrench. */
const TorqueSection = forwardRef<TorqueHandle, Props>(function TorqueSection({ procedureId, context, title, delayedTemporaryId, showHealingToggle, onSaved, deferred, fdis, insertionTorques, style, lockable, hideWhenEmpty, prosthesis }, ref) {
  const [open, setOpen] = useState(!!deferred || !!lockable);
  const [locked, setLocked] = useState(true);
  const [data, setData] = useState<any>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [cards, setCards] = useState<Card[]>([]);
  const [js, setJs] = useState<Record<string, JState>>({});
  const [wrench, setWrench] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const [site, setSite] = useState<string | null>(null);     // ⋮ sheet: everything about one site
  const [blanks, setBlanks] = useState<{ key: string; name: string }[] | null>(null); // one reason for all blank torques
  const [blankReason, setBlankReason] = useState<{ code: string; note: string }>({ code: '', note: '' });
  const [focus, setFocus] = useState<string | null>(null);
  const [tab, setTab] = useState<'record' | 'compare'>('record');
  const [saves, setSaves] = useState(0);
  const inputs = useRef<Record<string, TextInput | null>>({});
  const [hist, setHist] = useState(false);
  const [err, setErr] = useState(false);
  const k = (fdi: string, kind: string) => `${fdi}|${kind}`;

  const apply = useCallback((d: any) => {
    setData(d); setCards(d.implants); setWrench((w: any) => w ?? d.wrench_default ?? null);
    const s: Record<string, JState> = {};
    d.implants.forEach((c: Card) => c.joints.forEach((j) => {
      const r = j.record;
      s[k(c.fdi, j.kind)] = r ? { method: r.method, applied: r.applied_ncm != null ? String(r.applied_ncm) : '', reason_code: r.reason_code, reason_note: r.reason_note || '',
        pending_final_torque: r.pending_final_torque, retorqued_10min: r.retorqued_10min, new_screw: r.new_screw, retightened_today: !r.carried_forward }
        : { method: 'torque_wrench', applied: '', retightened_today: !j.carry_forward };
    }));
    setJs(s);
  }, []);
  const load = useCallback(async () => {
    const r = await api.get(`/procedures/${procedureId}/screw-torque`, { params: { context, delayed_temporary_id: delayedTemporaryId, all_implants: deferred || undefined, prosthesis: prosthesis || undefined } });
    apply(r.data);
  }, [procedureId, context, delayedTemporaryId, deferred, prosthesis, apply]);
  const shown = fdis ? cards.filter((c) => fdis.includes(c.fdi)) : cards;
  const insertionOf = (c: Card) => (insertionTorques && insertionTorques[c.fdi] != null ? insertionTorques[c.fdi] : c.insertion_torque_ncm);
  useEffect(() => { if (open && !data && !err) { load().catch(() => setErr(true)); api.get('/screw-torque/meta').then((r) => setMeta(r.data)).catch(() => {}); } }, [open, data, err, load]);
  // The provisional was changed on the form: start again from its retention, but never over something already typed or saved.
  const lastProsthesis = useRef(prosthesis);
  useEffect(() => {
    if (!data || lastProsthesis.current === prosthesis) return;
    lastProsthesis.current = prosthesis;
    const touched = Object.values(js).some((x) => x.applied || x.reason_code || x.method !== 'torque_wrench') || cards.some((c) => c.joints.some((j) => j.record));
    if (!touched) load().catch(() => {});
  }, [prosthesis, data, js, cards, load]);

  const setCard = (fdi: string, patch: Partial<Card>) => setCards((cs) => cs.map((c) => {
    if (c.fdi !== fdi) return c;
    const n = { ...c, ...patch };
    if (patch.retention) n.joints = (MATRIX[patch.retention] || []).map(([level, kind]) => c.joints.find((j) => j.kind === kind) || data?.implants.find((o: Card) => o.fdi === fdi)?.joints.find((j: Joint) => j.kind === kind) || { level, kind, label: LABEL[kind], recommended: { min: null, max: null, source: 'none', text: 'Save to look up the manufacturer value' }, record: null, carry_forward: null, pending: null, new_screw_offered: false });
    return n;
  }));
  // Fetch the manufacturer value for one joint (retention or straight/angled changed on screen).
  const fetchRec = (fdi: string, kind: string, angled?: boolean | null) =>
    api.get(`/procedures/${procedureId}/screw-torque/recommendation`, { params: { context, fdi, kind, mua_angled: kind === 'multi_unit_abutment' ? (angled ?? undefined) : undefined } })
      .then((r) => setCards((cs) => cs.map((x) => (x.fdi !== fdi ? x : { ...x, joints: x.joints.map((j) => (j.kind === kind ? { ...j, recommended: r.data } : j)) }))))
      .catch(() => notify('Manufacturer value unavailable', `Could not look up the recommended torque for FDI ${fdi}. Check your connection and pick the option again.`));
  const changeRetention = (c: Card, retention: string) => {
    setCard(c.fdi, { retention });
    (MATRIX[retention] || []).forEach(([, kind]) => {
      const known = c.joints.find((j) => j.kind === kind) || data?.implants.find((o: Card) => o.fdi === c.fdi)?.joints.find((j: Joint) => j.kind === kind);
      if (!known) fetchRec(c.fdi, kind, c.mua_angled);
    });
  };
  const changeAngled = (c: Card, v: boolean) => {
    setCard(c.fdi, { mua_angled: v });
    if (c.joints.some((j) => j.kind === 'multi_unit_abutment')) fetchRec(c.fdi, 'multi_unit_abutment', v);
  };
  const setJ = (key: string, patch: Partial<JState>) => setJs((s) => ({ ...s, [key]: { method: 'torque_wrench', applied: '', retightened_today: true, ...(s[key] as Partial<JState> | undefined), ...patch } }));

  const warnsFor = (c: Card, j: Joint) => {
    const st = js[k(c.fdi, j.kind)];
    if (!st || (j.carry_forward && !st.retightened_today)) return [];
    if (st.method === 'torque_wrench' && !st.applied) return [];
    return jointWarnings(st.applied ? parseInt(st.applied, 10) : null, st.method, j.recommended, insertionOf(c), context === 'phase2_temporary' && (deferred ? insertionOf(c) != null : c.w3_applies));
  };

  const isBlank = (c: Card, j: Joint) => {
    const st = js[k(c.fdi, j.kind)];
    if (showHealingToggle && c.healing_abutment_placed) return false;
    return editable(c, j) && !j.record && (!st || st.method === 'not_recorded' || (st.method === 'torque_wrench' && !st.applied));
  };
  const buildBody = () => {
    const missing: { key: string; name: string }[] = [];
    for (const c of shown) for (const j of c.joints) {
      const st = js[k(c.fdi, j.kind)];
      if (st?.method === 'torque_wrench' && st.applied && !(/^\d+$/.test(st.applied) && Number(st.applied) >= 1 && Number(st.applied) <= 80)) { notify('Check the value', `Site ${c.fdi}: torque must be a whole number from 1 to 80 Ncm`); return false; }
      if (isBlank(c, j)) {
        if (!st?.reason_code && !st?.later) missing.push({ key: k(c.fdi, j.kind), name: `${c.fdi} ${j.label}` });
        continue;
      }
      if (warnsFor(c, j).length && (!st?.reason_code || (st.reason_code === 'other' && !(st.reason_note || '').trim()))) {
        setSite(c.fdi);
        return false;
      }
    }
    // Blank torques never block: one reason covers all of them, or they can be recorded later.
    if (missing.length) { setBlankReason({ code: '', note: '' }); setBlanks(missing); return false; }
    return { context, delayed_temporary_id: delayedTemporaryId, wrench, implants: shown.map((c) => ({
        fdi: c.fdi, retention: c.retention, mua_angled: c.mua_angled ?? null, mua_changed: !!c.mua_changed, healing_abutment_placed: c.healing_abutment_placed ?? null, cement: c.cement || null,
        joints: c.joints.map((j) => {
          const st = js[k(c.fdi, j.kind)] || { method: 'torque_wrench', applied: '' };
          const carried = !!j.carry_forward && !st.retightened_today;
          const blankWithReason = !carried && st.method === 'torque_wrench' && !st.applied && !!st.reason_code;
          // "Not recorded" left for later is sent as a plain blank, so nothing is stored for it yet.
          const leaveBlank = !carried && st.method === 'not_recorded' && !st.reason_code;
          return { kind: j.kind, method: carried ? 'torque_wrench' : blankWithReason ? 'not_recorded' : leaveBlank ? 'torque_wrench' : st.method, applied_ncm: carried ? j.carry_forward.applied_ncm : (st.applied ? parseInt(st.applied, 10) : null),
            reason_code: st.reason_code || (st.method === 'hand_tightened' ? 'hand_tightened' : null), reason_note: st.reason_note || null, pending_final_torque: !!st.pending_final_torque, retorqued_10min: st.retorqued_10min ?? null,
            new_screw: st.new_screw ?? null, carried_forward: carried };
        }) })) };
  };
  useImperativeHandle(ref, () => ({ collect: () => (data ? buildBody() : null) }));

  const save = async () => {
    const body = buildBody();
    if (!body) return;
    setSaving(true);
    try {
      const r = await api.post(`/procedures/${procedureId}/screw-torque`, body);
      apply(r.data);
      if (lockable) setLocked(true);
      setFocus(null); setSaves((n) => n + 1);
      const left = (await api.get(`/procedures/${procedureId}/screw-torque/warnings`, { params: { context } })).data.not_recorded;
      notify('Torque saved', left.length ? `${left.length} still to record. You can add ${left.length === 1 ? 'it' : 'them'} later.` : 'All screw joints recorded.');
      onSaved?.();
    } catch (e: any) {
      const detail = String(e?.response?.data?.detail || '');
      const hit = /choose a reason/.test(detail) && shown.flatMap((c) => c.joints.map((j) => ({ c, j }))).find(({ c, j }) => detail.startsWith(`FDI ${c.fdi} – ${j.label}`));
      if (hit) setSite(hit.c.fdi);
      else notify('Could not save', detail || 'Try again');
    }
    finally { setSaving(false); }
  };

  /** Empty boxes of the same component (straight copies to straight, angled to angled). */
  const peersOf = (c: Card, j: Joint) => shown.flatMap((o) => o.joints.filter((oj) => o.fdi !== c.fdi && oj.kind === j.kind && oj.recommended.text === j.recommended.text
    && (j.kind !== 'multi_unit_abutment' || (o.mua_angled ?? null) === (c.mua_angled ?? null)) && !(showHealingToggle && o.healing_abutment_placed) && editable(o, oj)
    && js[k(o.fdi, oj.kind)]?.method !== 'hand_tightened' && !js[k(o.fdi, oj.kind)]?.applied).map((oj) => k(o.fdi, oj.kind)));
  const copySame = (c: Card, j: Joint) => {
    const applied = js[k(c.fdi, j.kind)]?.applied || '';
    peersOf(c, j).forEach((key) => setJ(key, { method: 'torque_wrench', applied, reason_code: null, later: false }));
  };
  const editable = (c: Card, j: Joint) => !j.carry_forward || js[k(c.fdi, j.kind)]?.retightened_today;
  const live = shown.filter((c) => !(showHealingToggle && c.healing_abutment_placed)).flatMap((c) => c.joints.map((j) => ({ c, j, key: k(c.fdi, j.kind) })));
  const open10 = live.filter((x) => editable(x.c, x.j) && (js[x.key]?.method ?? 'torque_wrench') === 'torque_wrench');
  const openNew = live.filter((x) => editable(x.c, x.j) && x.j.new_screw_offered);
  const allRetorqued = open10.length > 0 && open10.every((x) => js[x.key]?.retorqued_10min);
  const allNew = openNew.length > 0 && openNew.every((x) => js[x.key]?.new_screw === true);
  const doneCount = live.filter((x) => { const st = js[x.key]; return (x.j.carry_forward && !st?.retightened_today) || !!st?.applied || (!!st && st.method !== 'torque_wrench') || !!x.j.record; }).length;
  const focusNext = (key: string) => {
    const cols = [...live.filter((x) => x.j.level === 'implant_level'), ...live.filter((x) => x.j.level !== 'implant_level')];
    const nx = cols.slice(cols.findIndex((x) => x.key === key) + 1).find((x) => editable(x.c, x.j) && !js[x.key]?.applied && (js[x.key]?.method ?? 'torque_wrench') === 'torque_wrench');
    if (nx) { setFocus(nx.key); inputs.current[nx.key]?.focus(); } else { inputs.current[key]?.blur(); setFocus(null); }
  };
  const hasRecords = shown.some((c) => c.joints.some((j) => j.record));
  const isLocked = !!lockable && locked && hasRecords;
  const canEdit = !!data?.can_edit && !isLocked;
  const reasonsFor = (codes: string[]) => (meta?.reasons || []).filter((r) => r.for.some((f) => codes.includes(f)));

  if (hideWhenEmpty && data && shown.length === 0) return null;

  const isMua = (c: Card) => c.retention === 'mua_screw' || c.retention === 'bar_on_mua';
  const jointAt = (c: Card, col: number) => c.joints.find((j) => (j.level === 'implant_level' ? 0 : 1) === col);
  const two = shown.some((c) => c.joints.some((j) => j.level !== 'implant_level'));
  const mixed = new Set(shown.map((c) => c.retention)).size > 1;
  const headFor = (col: number) => {
    if (mixed) return col === 0 ? 'At implant, Ncm' : 'On multi-unit, Ncm';
    const j = shown[0] && jointAt(shown[0], col);
    return j ? `${HEAD[j.kind] || j.label}, Ncm` : 'Ncm';
  };
  const recShort = (rec: Rec) => (rec.min == null ? (rec.text.startsWith('Choose') ? 'Set angle' : 'No value') : `Rec. ${rec.text.replace('Recommended ', '').replace(' Ncm', '')}`);
  const subLine = (c: Card) => {
    if (context === 'phase2_temporary') return insertionOf(c) != null ? `Insertion ${insertionOf(c)}` : '';
    const refs = c.joints.map((j) => j.phase2_reference).filter(Boolean) as NonNullable<Joint['phase2_reference']>[];
    return refs.length ? `Ph 2: ${refs.map((x) => (x.applied_ncm != null ? x.applied_ncm : x.method === 'hand_tightened' ? 'hand' : '–')).join(' / ')}` : '';
  };
  const needReason = live.filter((x) => { const st = js[x.key]; return warnsFor(x.c, x.j).length > 0 && !st?.reason_code && st?.method !== 'not_recorded'; });
  const devSites = Array.from(new Set(needReason.map((x) => x.c.fdi)));
  const pendings = shown.flatMap((c) => c.joints.filter((j) => j.pending).map((j) => ({ fdi: c.fdi, message: j.pending.message })));
  const chooseMethod = (key: string, m: string) => setJ(key, { method: m, applied: m === 'torque_wrench' ? js[key]?.applied || '' : '', reason_code: m === 'hand_tightened' ? 'hand_tightened' : null, later: false });

  const renderCell = (c: Card, col: number) => {
    const j = jointAt(c, col);
    if (!j) return <View key={col} style={[styles.gCell, { alignItems: 'center' }]}><Text style={styles.gType}>Not used</Text></View>;
    const key = k(c.fdi, j.kind);
    const st = js[key] || { method: 'torque_wrench', applied: '' };
    const label = `Site ${c.fdi}, ${j.label}`;
    if (!editable(c, j)) return (
      <View key={col} style={styles.gCell}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={`${label}, ${j.carry_forward.applied_ncm ?? 'not measured'} from ${CTX_SHORT[j.carry_forward.context]}. Open to re-tighten`} style={[styles.box, styles.boxEmpty]} onPress={() => setSite(c.fdi)} testID={`carried-${c.fdi}-${j.kind}`}>
          <Text style={styles.boxVal}>{j.carry_forward.applied_ncm ?? '–'}</Text><Text style={styles.boxSide}>{CTX_SHORT[j.carry_forward.context] || 'Earlier'}</Text>
        </TouchableOpacity>
      </View>);
    if (st.method !== 'torque_wrench') return (
      <View key={col} style={styles.gCell}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={`${label}, ${st.method === 'hand_tightened' ? 'hand-tightened' : 'not recorded'}`} style={styles.box} onPress={() => setSite(c.fdi)} testID={`method-${c.fdi}-${j.kind}`}>
          <Text style={[styles.boxVal, { fontSize: 12 }]}>{st.method === 'hand_tightened' ? 'Hand-tight' : 'Not recorded'}</Text>
        </TouchableOpacity>
      </View>);
    const w = warnsFor(c, j);
    const dev = w.length > 0;
    const side = !st.applied ? (canEdit ? recShort(j.recommended) : '–')
      : dev ? (st.reason_code ? 'Reason' : w.some((x) => x.code === 'W3') ? 'Above ins.' : recShort(j.recommended))
      : j.recommended.min != null ? 'As rec.' : '';
    return (
      <View key={col} style={styles.gCell}>
        <View style={[styles.box, !st.applied && styles.boxEmpty, dev && styles.boxDev, focus === key && canEdit && styles.boxFocus]}>
          {canEdit
            ? <TextInput ref={(el) => { inputs.current[key] = el; }} accessibilityLabel={`${label}, tightening torque in Ncm`} style={styles.boxInput} keyboardType="number-pad" value={st.applied} maxLength={2} selectTextOnFocus
                onFocus={() => setFocus(key)} onSubmitEditing={() => focusNext(key)} onChangeText={(x) => setJ(key, { applied: x.replace(/[^0-9]/g, '').slice(0, 2), reason_code: null, later: false })} testID={`torque-input-${c.fdi}-${j.kind}`} />
            : <Text style={styles.boxVal}>{st.applied || ''}</Text>}
          {!!side && <Text style={[styles.boxSide, dev ? { color: THEME.colors.brown, fontWeight: '700' } : side === 'As rec.' ? { color: THEME.colors.successDark } : null]} numberOfLines={1} testID={`rec-${c.fdi}-${j.kind}`}>{side}</Text>}
        </View>
      </View>);
  };

  const renderQuick = (c: Card) => {
    const j = canEdit && focus ? c.joints.find((x) => k(c.fdi, x.kind) === focus) : undefined;
    if (!j || !editable(c, j)) return null;
    const key = k(c.fdi, j.kind);
    const st = js[key];
    const peers = st?.applied ? peersOf(c, j).length : 0;
    const single = j.recommended.min != null && (j.recommended.max == null || j.recommended.max === j.recommended.min) && Number.isInteger(j.recommended.min) ? String(j.recommended.min) : null;
    const kind = j.kind === 'multi_unit_abutment' && c.mua_angled != null ? (c.mua_angled ? ' angled' : ' straight') : ' more';
    const btn = (label: string, onPress: () => void, id: string) => <TouchableOpacity accessibilityRole="button" style={styles.quickBtn} onPress={onPress} testID={`quick-${id}`}><Text style={styles.quickText}>{label}</Text></TouchableOpacity>;
    return (
      <View style={styles.quick} testID={`quick-${c.fdi}`}>
        {single != null && st?.applied !== single && btn(`Enter ${single}`, () => setJ(key, { applied: single, reason_code: null, later: false }), 'rec')}
        {peers > 0 && btn(`Copy to ${peers}${kind}`, () => copySame(c, j), 'copy')}
        {btn('Hand-tightened', () => { chooseMethod(key, 'hand_tightened'); focusNext(key); }, 'hand')}
        {btn('Next', () => focusNext(key), 'next')}
      </View>);
  };

  const sc = site ? shown.find((c) => c.fdi === site) : undefined;
  const renderReasons = (key: string, codes: string[]) => {
    const st = js[key];
    return (
      <View testID="reason-sheet">
        <Text style={styles.label}>Reason</Text>
        {reasonsFor(codes).map((x) => (
          <TouchableOpacity accessibilityRole="button" key={x.code} style={[styles.reason, st?.reason_code === x.code && styles.chipOn]} onPress={() => setJ(key, { reason_code: x.code, pending_final_torque: x.code === 'low_primary_stability' && codes.includes('W1') })} testID={`reason-${x.code}`}>
            <Text style={[styles.chipText, st?.reason_code === x.code && styles.chipTextOn]}>{x.label}</Text></TouchableOpacity>))}
        {st?.reason_code === 'other' && <TextInput accessibilityLabel="Note (required)" style={styles.input} placeholder="Note (required)" value={st?.reason_note || ''} onChangeText={(x) => setJ(key, { reason_note: x.slice(0, 300) })} testID="reason-note" />}
        {codes.includes('W1') && <View style={styles.rowBetween}><Text style={styles.small}>Bring to full torque later</Text><Switch value={!!st?.pending_final_torque} onValueChange={(v) => setJ(key, { pending_final_torque: v })} testID="pending-switch" /></View>}
      </View>);
  };

  const renderSite = (c: Card) => (
    <View>
      <Text accessibilityRole="header" style={styles.cardTitle}>Site {c.fdi}</Text>
      <Text style={styles.small}>{[[c.brand, c.system].filter(Boolean).join(' '), c.diameter ? `${c.diameter} × ${c.length} mm` : '', insertionOf(c) != null ? `insertion torque ${insertionOf(c)} Ncm` : ''].filter(Boolean).join(', ')}</Text>
      {!!data?.loading?.[c.fdi]?.label && <Text style={styles.loadText}>{data.loading[c.fdi].label}{data.loading[c.fdi].loading_date ? `, ${data.loading[c.fdi].loading_date}` : ''}{data.loading[c.fdi].final_loading_date ? `\nFinal loading, ${data.loading[c.fdi].final_loading_date}` : ''}</Text>}
      {showHealingToggle && (<>
        <Text style={styles.label}>Placed on this implant in Phase 3</Text>
        <View style={styles.chips}>{([[false, 'Provisional prosthesis'], [true, 'Healing abutment']] as const).map(([v, l]) => (
          <TouchableOpacity accessibilityRole="button" key={l} disabled={!canEdit} style={[styles.chip, !!c.healing_abutment_placed === v && styles.chipOn]} onPress={() => setCard(c.fdi, { healing_abutment_placed: v })} testID={`ha-placed-${c.fdi}-${v ? 'ha' : 'prov'}`}>
            <Text style={[styles.chipText, !!c.healing_abutment_placed === v && styles.chipTextOn]}>{l}</Text></TouchableOpacity>))}</View>
      </>)}
      {!(showHealingToggle && c.healing_abutment_placed) && (<>
        <Text style={styles.label}>Retention</Text>
        <Dropdown testID={`ret-dropdown-${c.fdi}`} disabled={!canEdit} placeholder="Select retention" value={c.retention} options={meta?.retentions || data?.retentions || []} onChange={(k2) => changeRetention(c, k2)} />
        {isMua(c) && (<>
          <Text style={styles.label}>Multi-unit abutment</Text>
          <View style={styles.chips}>
            {([[false, 'Straight'], [true, 'Angled']] as const).map(([v, l]) => (
              <TouchableOpacity accessibilityRole="button" key={l} disabled={!canEdit} style={[styles.chip, c.mua_angled === v && styles.chipOn]} onPress={() => changeAngled(c, v)} testID={`angled-${c.fdi}-${v}`}><Text style={[styles.chipText, c.mua_angled === v && styles.chipTextOn]}>{l}</Text></TouchableOpacity>))}
            {(c.mua_changed || c.joints.some((j) => j.carry_forward)) && <TouchableOpacity accessibilityRole="button" disabled={!canEdit} style={[styles.chip, c.mua_changed && styles.chipOn]} testID={`mua-changed-${c.fdi}`}
              onPress={() => { const v = !c.mua_changed; setCard(c.fdi, { mua_changed: v }); setJ(k(c.fdi, 'multi_unit_abutment'), { retightened_today: v, applied: '' }); }}><Text style={[styles.chipText, c.mua_changed && styles.chipTextOn]}>Abutment changed</Text></TouchableOpacity>}
          </View>
        </>)}
        {c.joints.length === 0 && <Text style={styles.small}>No screw joint, so there is no torque to record.</Text>}
        {c.joints.map((j) => {
          const key = k(c.fdi, j.kind); const st = js[key] || { method: 'torque_wrench', applied: '' }; const w = warnsFor(c, j); const rec = j.record;
          return (
            <View key={j.kind} style={[styles.joint, w.length > 0 && styles.dev]} testID={`joint-${c.fdi}-${j.kind}`}>
              <View style={styles.rowBetween}><Text style={styles.jointLabel}>{j.label}{st.applied ? `: ${st.applied} Ncm` : ''}</Text><Text style={[styles.recText, j.recommended.source === 'none' && { color: THEME.colors.textSecondary, fontWeight: '600' }]}>{j.recommended.text}</Text></View>
              {!!j.recommended.source_line && <Text style={styles.tiny}>{j.recommended.source_line}</Text>}
              {!!j.pending && <Text style={styles.w5} testID={`w5-${c.fdi}`}>{j.pending.message}</Text>}
              {j.carry_forward && (<>
                <Text style={styles.small}>{j.carry_forward.applied_ncm ?? '–'} Ncm, {j.carry_forward.visit_date}, {CTX_LABEL[j.carry_forward.context] || 'earlier phase'}</Text>
                <View style={styles.rowBetween}><Text style={styles.small}>Re-tightened today</Text>
                  <Switch value={!!st.retightened_today} disabled={!canEdit} onValueChange={(v) => setJ(key, { retightened_today: v, applied: v ? st.applied : '' })} testID={`retightened-${c.fdi}`} /></View>
              </>)}
              {editable(c, j) && (<>
                <View style={styles.chips}>{METHODS.map(([m, l]) => <TouchableOpacity accessibilityRole="button" key={m} disabled={!canEdit} style={[styles.chip, st.method === m && styles.chipOn]} onPress={() => chooseMethod(key, m)} testID={`method-${m}-${c.fdi}-${j.kind}`}><Text style={[styles.chipText, st.method === m && styles.chipTextOn]}>{l}</Text></TouchableOpacity>)}</View>
                {st.method === 'torque_wrench' && (
                  <TouchableOpacity accessibilityRole="checkbox" accessibilityState={{ checked: !!st.retorqued_10min }} disabled={!canEdit} style={styles.footTick} onPress={() => setJ(key, { retorqued_10min: !st.retorqued_10min })} testID={`retorque-${c.fdi}-${j.kind}`}>
                    <Ionicons name={st.retorqued_10min ? 'checkbox' : 'square-outline'} size={20} color={THEME.colors.purple} /><Text style={styles.footText}>Re-tightened after 10 minutes</Text></TouchableOpacity>)}
                {j.new_screw_offered && (
                  <View style={styles.rowBetween}><Text style={styles.footText}>New screw used</Text>
                    <View style={styles.chips}>{([[true, 'Yes'], [false, 'No']] as const).map(([v, l]) => <TouchableOpacity accessibilityRole="button" key={l} disabled={!canEdit} style={[styles.chip, st.new_screw === v && styles.chipOn]} onPress={() => setJ(key, { new_screw: st.new_screw === v ? null : v })} testID={`newscrew-${c.fdi}-${l}`}><Text style={[styles.chipText, st.new_screw === v && styles.chipTextOn]}>{l}</Text></TouchableOpacity>)}</View></View>)}
                {st.method !== 'not_recorded' && w.filter((x) => x.code !== 'W4').map((x) => <Text key={x.code} style={styles.warn} testID={`warn-${x.code}-${c.fdi}`}>{x.msg}</Text>)}
                {canEdit && w.length > 0 && st.method !== 'hand_tightened' && renderReasons(key, w.map((x) => x.code))}
                {!canEdit && !!st.reason_code && <Text style={styles.small}>Reason: {meta?.reasons.find((x) => x.code === st.reason_code)?.label}{st.reason_note ? ` (${st.reason_note})` : ''}</Text>}
              </>)}
              {!!rec && <Text style={styles.tiny}>Recorded {rec.visit_date}{rec.recorded_by_name ? ` by ${rec.recorded_by_name}` : ''}{rec.wrench_label_at_save ? `, ${rec.wrench_label_at_save}` : ''}</Text>}
            </View>);
        })}
        {c.retention === 'cement' && (
          <View style={styles.cement} testID={`cement-${c.fdi}`}>
            <Text style={styles.label}>Cement (optional)</Text>
            <Dropdown testID={`cement-dropdown-${c.fdi}`} disabled={!canEdit} placeholder="Select cement" value={c.cement?.type || null} options={[{ key: '__none', label: 'Not selected' }, ...(meta?.cements || []).map((t) => ({ key: t, label: t }))]}
              onChange={(t) => setCard(c.fdi, { cement: { ...(c.cement || {}), type: t === '__none' ? null : t } })} />
            {c.cement?.type === 'Other' && <TextInput accessibilityLabel="Cement name" style={styles.input} placeholder="Cement name" value={c.cement?.other || ''} editable={canEdit} onChangeText={(x) => setCard(c.fdi, { cement: { ...c.cement, other: x } })} />}
            <TextInput accessibilityLabel="Product name (optional)" style={styles.input} placeholder="Product name (optional)" value={c.cement?.product || ''} editable={canEdit} onChangeText={(x) => setCard(c.fdi, { cement: { ...(c.cement || {}), product: x } })} />
          </View>)}
      </>)}
    </View>);

  const siteOk = !sc || !canEdit || sc.joints.every((j) => { const st = js[k(sc.fdi, j.kind)]; return !(st?.reason_code === 'other' && !(st.reason_note || '').trim()); });
  const applyBlank = (later: boolean) => {
    (blanks || []).forEach((b) => setJ(b.key, later ? { later: true, reason_code: null } : { reason_code: blankReason.code, reason_note: blankReason.note, later: false }));
    setBlanks(null);
  };

  return (
    <View style={[styles.wrap, style]} testID={`torque-section-${context}`}>
      <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded: open }} style={styles.head} onPress={() => setOpen(!open)} testID={`torque-toggle-${context}`}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>{title}</Text>
          {!!data && !open && <Text style={styles.small}>{doneCount === live.length ? 'All recorded' : `${live.length - doneCount} still to record`}</Text>}
        </View>
        {!!data && live.length > 0 && <Text style={[styles.count, doneCount === live.length && styles.countDone]} testID={`torque-count-${context}`}>{doneCount} / {live.length}</Text>}
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={20} color={THEME.colors.textSecondary} />
      </TouchableOpacity>
      {open && !data && !err && <ActivityIndicator color={THEME.colors.purple} style={{ margin: 12 }} />}
      {open && err && <TouchableOpacity accessibilityRole="button" onPress={() => setErr(false)} testID="torque-retry"><Text style={styles.warn}>Could not load torque details. Tap to retry.</Text></TouchableOpacity>}
      {open && data && (
        <View>
          {!!data.prosthesis_changed_note && <Text style={styles.warn} testID="torque-prosthesis-changed">{data.prosthesis_changed_note}</Text>}
          {context === 'phase4_final' && (
            <View style={styles.tabs}>{([['record', 'Record'], ['compare', 'Compare']] as const).map(([v, l]) => (
              <TouchableOpacity accessibilityRole="button" accessibilityState={{ selected: tab === v }} key={v} style={[styles.tab, tab === v && styles.tabOn]} onPress={() => setTab(v)} testID={`torque-tab-${v}`}><Text style={[styles.tabText, tab === v && styles.tabTextOn]}>{l}</Text></TouchableOpacity>))}</View>)}
          {context === 'phase4_final' && tab === 'compare' ? <TorqueComparisonCard procedureId={procedureId} refreshKey={saves} embedded /> : (<>
            {shown.length === 0 && <Text style={styles.small}>No implants for this section.</Text>}
            {shown.length > 0 && (
              <View style={[styles.gRow, { marginTop: 6 }]}>
                <View style={[styles.gSite, { minHeight: 0 }]}><Text style={styles.gHead}>Site</Text></View>
                <View style={styles.gCell}><Text style={styles.gHead}>{headFor(0)}</Text></View>
                {two && <View style={styles.gCell}><Text style={styles.gHead}>{headFor(1)}</Text></View>}
              </View>)}
            {shown.map((c) => {
              const healed = !!(showHealingToggle && c.healing_abutment_placed);
              const sub = subLine(c);
              return (
                <View key={c.fdi} testID={`torque-card-${c.fdi}`}>
                  <View style={styles.gRow}>
                    <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Details for site ${c.fdi}`} style={styles.gSite} onPress={() => setSite(c.fdi)} testID={`site-${c.fdi}`}>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text numberOfLines={1}><Text style={styles.gFdi}>{c.fdi} </Text><Text style={[styles.gType, isMua(c) && c.mua_angled == null && { color: THEME.colors.warning, fontWeight: '700' }]}>{healed ? '' : isMua(c) ? (c.mua_angled == null ? 'Set angle' : c.mua_angled ? 'Angled' : 'Straight') : SITE_TYPE[c.retention] || ''}</Text></Text>
                        {!!sub && !healed && <Text style={styles.gType} numberOfLines={1}>{sub}</Text>}
                      </View>
                      <Ionicons name="ellipsis-vertical" size={16} color={THEME.colors.textSecondary} />
                    </TouchableOpacity>
                    {healed ? <View style={{ flex: two ? 2 : 1 }}><Text style={styles.small}>Healing abutment, no torque</Text></View>
                      : c.joints.length === 0 ? <View style={{ flex: two ? 2 : 1 }}><Text style={styles.small}>No screw joint</Text></View>
                      : <>{renderCell(c, 0)}{two && renderCell(c, 1)}</>}
                  </View>
                  {renderQuick(c)}
                </View>);
            })}
            {pendings.map((x, i) => <Text key={i} style={styles.w5} testID={`w5-${x.fdi}`}>{x.message}</Text>)}
            {canEdit && devSites.length > 0 && <TouchableOpacity accessibilityRole="button" style={styles.devBar} onPress={() => setSite(devSites[0])} testID="torque-add-reason"><Text style={styles.devText}>Add a reason: {devSites.join(', ')}</Text></TouchableOpacity>}
            {canEdit && live.length > 0 && (
              <View style={styles.foot}>
                {open10.length > 0 && (
                  <TouchableOpacity accessibilityRole="checkbox" accessibilityState={{ checked: allRetorqued }} style={styles.footTick} onPress={() => open10.forEach((x) => setJ(x.key, { retorqued_10min: allRetorqued ? null : true }))} testID="tick-all-retorque">
                    <Ionicons name={allRetorqued ? 'checkbox' : 'square-outline'} size={22} color={THEME.colors.purple} /><Text style={styles.footText}>{live.length > 1 ? 'All re-tightened after 10 minutes' : 'Re-tightened after 10 minutes'}</Text></TouchableOpacity>)}
                {openNew.length > 0 && (
                  <TouchableOpacity accessibilityRole="checkbox" accessibilityState={{ checked: allNew }} style={styles.footTick} onPress={() => openNew.forEach((x) => setJ(x.key, { new_screw: allNew ? null : true }))} testID="tick-all-newscrew">
                    <Ionicons name={allNew ? 'checkbox' : 'square-outline'} size={22} color={THEME.colors.purple} /><Text style={styles.footText}>{openNew.length > 1 ? 'New screws used on all' : 'New screw used'}</Text></TouchableOpacity>)}
                {open10.length > 0 && <WrenchBlock value={wrench} onChange={setWrench} />}
              </View>)}
            {!!lockable && !!data.can_edit && hasRecords && <TouchableOpacity accessibilityRole="button" style={styles.editBtn} onPress={() => { if (locked) setLocked(false); else { setLocked(true); setFocus(null); load().catch(() => {}); } }} testID={locked ? `torque-edit-${context}` : `torque-cancel-edit-${context}`}><Text style={styles.linkText}>{locked ? 'Edit' : 'Cancel editing'}</Text></TouchableOpacity>}
            {deferred && canEdit && live.length > 0 && <Text style={styles.small}>Saved when you submit this form.</Text>}
          </>)}
          <View style={styles.rowBetween}>
            <TouchableOpacity accessibilityRole="button" onPress={() => setHist(true)} testID="torque-history-btn"><Text style={styles.linkText}>Torque history</Text></TouchableOpacity>
            {canEdit && !deferred && tab === 'record' && shown.length > 0 && <TouchableOpacity accessibilityRole="button" style={[styles.saveBtn, saving && { opacity: 0.5 }]} disabled={saving} onPress={save} testID={`torque-save-${context}`}>
              {saving ? <ActivityIndicator color={THEME.colors.textInverse} /> : <Text style={styles.saveText}>Save torque</Text>}</TouchableOpacity>}
          </View>
        </View>
      )}
      <Modal visible={!!sc} transparent animationType="slide" onRequestClose={() => setSite(null)}>
        <ToastHost />
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.backdrop}><View style={styles.sheet} testID="site-sheet">
          <ScrollView keyboardShouldPersistTaps="handled">{sc && renderSite(sc)}</ScrollView>
          <TouchableOpacity accessibilityRole="button" style={[styles.saveBtn, !siteOk && { opacity: 0.5 }]} disabled={!siteOk} onPress={() => setSite(null)} testID="reason-done"><Text style={styles.saveText}>Done</Text></TouchableOpacity>
        </View></KeyboardAvoidingView>
      </Modal>
      <Modal visible={!!blanks} transparent animationType="slide" onRequestClose={() => setBlanks(null)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.backdrop}><View style={styles.sheet} testID="blank-sheet">
          <ScrollView keyboardShouldPersistTaps="handled">
            <Text accessibilityRole="header" style={styles.cardTitle}>{blanks?.length === 1 ? '1 torque not recorded' : `${blanks?.length || 0} torques not recorded`}</Text>
            <Text style={styles.small}>{blanks?.map((b) => b.name).join(', ')}</Text>
            <Text style={styles.label}>{blanks?.length === 1 ? 'Reason' : 'One reason for all of them'}</Text>
            {reasonsFor(['W4']).map((x) => (
              <TouchableOpacity accessibilityRole="button" key={x.code} style={[styles.reason, blankReason.code === x.code && styles.chipOn]} onPress={() => setBlankReason({ ...blankReason, code: x.code })} testID={`blank-reason-${x.code}`}>
                <Text style={[styles.chipText, blankReason.code === x.code && styles.chipTextOn]}>{x.label}</Text></TouchableOpacity>))}
            {blankReason.code === 'other' && <TextInput accessibilityLabel="Note (required)" style={styles.input} placeholder="Note (required)" value={blankReason.note} onChangeText={(x) => setBlankReason({ ...blankReason, note: x.slice(0, 300) })} testID="blank-note" />}
          </ScrollView>
          <TouchableOpacity accessibilityRole="button" style={[styles.saveBtn, (!blankReason.code || (blankReason.code === 'other' && !blankReason.note.trim())) && { opacity: 0.5 }]} disabled={!blankReason.code || (blankReason.code === 'other' && !blankReason.note.trim())} onPress={() => applyBlank(false)} testID="blank-done"><Text style={styles.saveText}>Use this reason</Text></TouchableOpacity>
          <TouchableOpacity accessibilityRole="button" style={[styles.editBtn, { alignSelf: 'center' }]} onPress={() => applyBlank(true)} testID="reason-later"><Text style={styles.linkText}>Record later</Text></TouchableOpacity>
          <Text style={[styles.small, { textAlign: 'center' }]}>{deferred ? 'Then tap Submit again.' : 'Then tap Save again.'}</Text>
        </View></KeyboardAvoidingView>
      </Modal>
      <TorqueHistoryModal visible={hist} procedureId={procedureId} onClose={() => setHist(false)} />
    </View>
  );
});
export default TorqueSection;

export const styles = StyleSheet.create({
  wrap: { backgroundColor: THEME.colors.surface, borderRadius: 14, marginHorizontal: 16, marginBottom: 16, padding: 14, paddingBottom: 20, borderLeftWidth: 4, borderLeftColor: THEME.colors.purple },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 },
  title: { flex: 1, fontSize: 15, fontWeight: '700', color: THEME.colors.text },
  small: { fontSize: 12, color: THEME.colors.textSecondary, marginVertical: 2 },
  tiny: { fontSize: 12, color: THEME.colors.textMuted },
  label: { fontSize: 13, fontWeight: '600', color: THEME.colors.textBody, marginTop: 8, marginBottom: 4 },
  card: { borderWidth: 1, borderColor: THEME.colors.border, borderRadius: 12, padding: 12, marginTop: 10 },
  cardTitle: { fontSize: 14, fontWeight: '700', color: THEME.colors.text },
  loadText: { fontSize: 12, color: THEME.colors.success, fontWeight: '600', marginTop: 2 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginVertical: 4 },
  chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16, borderWidth: 1, borderColor: THEME.colors.borderStrong, minHeight: 36, justifyContent: 'center', maxWidth: '100%' },
  chipS: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14, borderWidth: 1, borderColor: THEME.colors.borderStrong, minHeight: 32, justifyContent: 'center' },
  chipOn: { backgroundColor: THEME.colors.purple, borderColor: THEME.colors.purple },
  chipText: { fontSize: 12, color: THEME.colors.textBody, fontWeight: '600', flexShrink: 1 },
  chipTextOn: { color: THEME.colors.textInverse },
  joint: { marginTop: 10, padding: 10, borderRadius: 10, backgroundColor: THEME.colors.background },
  pending: { borderWidth: 1, borderColor: THEME.colors.goldBorder, backgroundColor: THEME.colors.goldLight },
  dev: { borderWidth: 1, borderColor: THEME.colors.goldBorder },
  jointLabel: { fontSize: 13, fontWeight: '700', color: THEME.colors.primaryDark },
  recText: { fontSize: 12, fontWeight: '700', color: THEME.colors.success, flexShrink: 1, textAlign: 'right' },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 6 },
  rowInput: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 6 },
  input: { borderWidth: 1, borderColor: THEME.colors.borderStrong, borderRadius: 8, paddingHorizontal: 10, minHeight: 44, fontSize: 14, backgroundColor: THEME.colors.surface, marginTop: 4 },
  unit: { fontSize: 13, fontWeight: '700', color: THEME.colors.textSecondary },
  warn: { fontSize: 12, color: THEME.colors.warning, fontWeight: '600', marginTop: 4 },
  w5: { fontSize: 12, color: THEME.colors.gold, fontWeight: '700', marginTop: 4 },
  hint7: { fontSize: 12, color: THEME.colors.warning, marginTop: 2 },
  linkText: { fontSize: 12, fontWeight: '700', color: THEME.colors.purple, paddingVertical: 12, minHeight: 44, textAlignVertical: 'center' },
  tick: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36 },
  tickAll: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40 },
  wrench: { backgroundColor: THEME.colors.surfaceMuted, borderRadius: 10, padding: 10, marginTop: 8, gap: 4 },
  cement: { marginTop: 8 },
  saveBtn: { backgroundColor: THEME.colors.purple, borderRadius: 10, paddingHorizontal: 20, minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: 10 },
  saveText: { color: THEME.colors.textInverse, fontWeight: '700', fontSize: 14 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: THEME.colors.surface, borderTopLeftRadius: 18, borderTopRightRadius: 18, padding: 18, maxHeight: '80%' },
  dd: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, borderWidth: 1, borderColor: THEME.colors.borderStrong, borderRadius: 8, paddingHorizontal: 12, minHeight: 44, backgroundColor: THEME.colors.surface, marginTop: 4 },
  ddText: { flex: 1, fontSize: 13, color: THEME.colors.text },
  ddList: { borderWidth: 1, borderColor: THEME.colors.borderStrong, borderRadius: 8, marginTop: 4, backgroundColor: THEME.colors.surface, overflow: 'hidden' },
  ddItem: { paddingHorizontal: 12, paddingVertical: 12, minHeight: 44, justifyContent: 'center', borderBottomWidth: 1, borderBottomColor: THEME.colors.borderLight },
  ddItemOn: { backgroundColor: THEME.colors.purpleLight },
  sumCard: { borderWidth: 1, borderColor: THEME.colors.borderLight, borderRadius: 8, padding: 10, marginTop: 8, backgroundColor: THEME.colors.surfaceSubtle },
  sumLine: { fontSize: 13, color: THEME.colors.text, marginTop: 2, lineHeight: 19 },
  editBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44, paddingHorizontal: 8 },
  refText: { fontSize: 12, color: THEME.colors.purple, fontWeight: '600', marginTop: 4 },
  count: { fontSize: 13, fontWeight: '700', color: THEME.colors.purple, backgroundColor: THEME.colors.purpleLight, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 4, overflow: 'hidden' },
  countDone: { color: THEME.colors.successDark, backgroundColor: THEME.colors.successLight },
  tabs: { flexDirection: 'row', backgroundColor: THEME.colors.surfaceMuted, borderRadius: 10, padding: 3, marginTop: 6 },
  tab: { flex: 1, minHeight: 40, borderRadius: 8, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  tabOn: { backgroundColor: THEME.colors.surface },
  tabText: { fontSize: 13, fontWeight: '700', color: THEME.colors.textSecondary, textAlign: 'center' },
  tabTextOn: { color: THEME.colors.purple },
  gRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 3 },
  gHead: { fontSize: 12, fontWeight: '600', color: THEME.colors.textSecondary },
  gSite: { flex: 0.95, flexDirection: 'row', alignItems: 'center', minHeight: 44, minWidth: 0 },
  gCell: { flex: 1, minWidth: 0 },
  gFdi: { fontSize: 15, fontWeight: '800', color: THEME.colors.text },
  gType: { fontSize: 12, fontWeight: '400', color: THEME.colors.textSecondary },
  box: { flexDirection: 'row', alignItems: 'center', minHeight: 44, borderWidth: 1, borderColor: THEME.colors.borderStrong, borderRadius: 9, paddingHorizontal: 8, backgroundColor: THEME.colors.surface },
  boxEmpty: { backgroundColor: THEME.colors.surfaceMuted },
  boxDev: { backgroundColor: THEME.colors.goldLight, borderColor: THEME.colors.goldBorder },
  boxFocus: { borderColor: THEME.colors.purple, borderWidth: 2, paddingHorizontal: 7 },
  boxInput: { flex: 1, minWidth: 26, minHeight: 42, padding: 0, fontSize: 16, fontWeight: '700', color: THEME.colors.text, ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : null) },
  wrenchHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  boxVal: { flex: 1, fontSize: 16, fontWeight: '700', color: THEME.colors.text },
  boxSide: { fontSize: 11, color: THEME.colors.textSecondary, flexShrink: 0 },
  quick: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingBottom: 6 },
  quickBtn: { borderWidth: 1, borderColor: THEME.colors.purple, borderRadius: 18, minHeight: 36, paddingHorizontal: 12, justifyContent: 'center' },
  quickText: { fontSize: 12, fontWeight: '700', color: THEME.colors.purple },
  foot: { borderTopWidth: 1, borderTopColor: THEME.colors.borderLight, marginTop: 6, paddingTop: 4 },
  footTick: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 },
  footText: { flex: 1, fontSize: 14, color: THEME.colors.text },
  devBar: { borderWidth: 1, borderColor: THEME.colors.goldBorder, backgroundColor: THEME.colors.goldLight, borderRadius: 9, minHeight: 44, paddingHorizontal: 12, justifyContent: 'center', marginTop: 8 },
  devText: { fontSize: 13, fontWeight: '700', color: THEME.colors.brown },
  reason: { borderWidth: 1, borderColor: THEME.colors.borderStrong, borderRadius: 10, padding: 12, marginTop: 6, minHeight: 44 },
});
