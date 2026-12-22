import { THEME } from '@/constants/theme';
import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useState } from 'react';
import { View, Text, StyleSheet, TextInput, ActivityIndicator, Modal, ScrollView, Switch } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import api from '../../utils/api';

import TorqueHistoryModal from './TorqueHistoryModal';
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
export const CTX_LABEL: Record<string, string> = { phase2_temporary: 'Phase 2 temporary', phase3_second_stage: 'Phase 3 second stage',
  phase3_delayed_temporary: 'Phase 3 delayed temporary', phase4_final: 'Phase 4 final delivery', phase5_recall: 'Phase 5 recall' };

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
      <Text style={styles.small}>Torque wrench (optional)</Text>
      <Dropdown testID="wrench-dropdown" placeholder="Select torque wrench"
        value={value?.id || (value?.other ? '__other' : null)}
        options={[{ key: '__none', label: 'No wrench selected' }, ...list.map((w) => ({ key: w.id, label: w.label })), { key: '__other', label: 'Other wrench' }]}
        onChange={(k2) => onChange(k2 === '__none' ? null : k2 === '__other' ? (value?.other ? value : { other: true, type: 'toggle', last_calibrated_on: '' }) : { id: k2 })} />
      <TouchableOpacity accessibilityRole="button" onPress={() => router.push('/torque-wrenches' as any)} testID="wrench-register-link"><Text style={styles.linkText}>Wrench list</Text></TouchableOpacity>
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
  hideWhenEmpty?: boolean }
/** collect(): false = validation failed (alert / reason sheet shown), null = nothing loaded, otherwise the POST body. */
export interface TorqueHandle { collect: () => any }

/** T1 / T2 / T3 / T8 — tightening torque per implant (FDI) and screw joint. The app records what the clinician reads off the wrench. */
const TorqueSection = forwardRef<TorqueHandle, Props>(function TorqueSection({ procedureId, context, title, delayedTemporaryId, showHealingToggle, onSaved, deferred, fdis, insertionTorques, style, lockable, hideWhenEmpty }, ref) {
  const [open, setOpen] = useState(!!deferred || !!lockable);
  const [locked, setLocked] = useState(true);
  const [data, setData] = useState<any>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [cards, setCards] = useState<Card[]>([]);
  const [js, setJs] = useState<Record<string, JState>>({});
  const [wrench, setWrench] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const [sheet, setSheet] = useState<{ key: string; warns: { code: string; msg: string }[]; blank?: boolean } | null>(null);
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
    const r = await api.get(`/procedures/${procedureId}/screw-torque`, { params: { context, delayed_temporary_id: delayedTemporaryId, all_implants: deferred || undefined } });
    apply(r.data);
  }, [procedureId, context, delayedTemporaryId, deferred, apply]);
  const shown = fdis ? cards.filter((c) => fdis.includes(c.fdi)) : cards;
  const insertionOf = (c: Card) => (insertionTorques && insertionTorques[c.fdi] != null ? insertionTorques[c.fdi] : c.insertion_torque_ncm);
  useEffect(() => { if (open && !data && !err) { load().catch(() => setErr(true)); api.get('/screw-torque/meta').then((r) => setMeta(r.data)).catch(() => {}); } }, [open, data, err, load]);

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
    return jointWarnings(st.applied ? parseInt(st.applied, 10) : null, st.method, j.recommended, insertionOf(c), deferred ? insertionOf(c) != null : c.w3_applies);
  };

  const buildBody = () => {
    for (const c of shown) for (const j of c.joints) {
      const st = js[k(c.fdi, j.kind)];
      const w = warnsFor(c, j);
      if (st?.method === 'torque_wrench' && st.applied && !/^\d+$/.test(st.applied)) { notify('Check the value', `FDI ${c.fdi}: torque must be a whole number from 1 to 80 Ncm`); return false; }
      if (w.length && !st?.reason_code) { setSheet({ key: k(c.fdi, j.kind), warns: w }); return false; }
      // W4 / AC-11 — a joint left blank asks for a reason (or "Record later"); never blocks.
      const blank = (!st || (st.method === 'torque_wrench' && !st.applied)) && editable(c, j) && !j.record && !(showHealingToggle && c.healing_abutment_placed);
      if (blank && !st?.reason_code && !st?.later) {
        setSheet({ key: k(c.fdi, j.kind), warns: [{ code: 'W4', msg: `Torque not recorded for FDI ${c.fdi} – ${j.label}` }], blank: true });
        return false;
      }
    }
    return { context, delayed_temporary_id: delayedTemporaryId, wrench, implants: shown.map((c) => ({
        fdi: c.fdi, retention: c.retention, mua_angled: c.mua_angled ?? null, mua_changed: !!c.mua_changed, healing_abutment_placed: c.healing_abutment_placed ?? null, cement: c.cement || null,
        joints: c.joints.map((j) => {
          const st = js[k(c.fdi, j.kind)] || { method: 'torque_wrench', applied: '' };
          const carried = !!j.carry_forward && !st.retightened_today;
          const blankWithReason = !carried && st.method === 'torque_wrench' && !st.applied && !!st.reason_code;
          return { kind: j.kind, method: carried ? 'torque_wrench' : blankWithReason ? 'not_recorded' : st.method, applied_ncm: carried ? j.carry_forward.applied_ncm : (st.applied ? parseInt(st.applied, 10) : null),
            reason_code: st.reason_code || null, reason_note: st.reason_note || null, pending_final_torque: !!st.pending_final_torque, retorqued_10min: st.retorqued_10min ?? null,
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
      const blanks = (await api.get(`/procedures/${procedureId}/screw-torque/warnings`, { params: { context } })).data.not_recorded;
      notify('Torque saved', blanks.length ? `${blanks.map((b: any) => b.message).join('\n')}\n\nYou can still continue — add these later or record a reason.` : 'All screw joints recorded.');
      onSaved?.();
    } catch (e: any) {
      const detail = String(e?.response?.data?.detail || '');
      const hit = /choose a reason/.test(detail) && shown.flatMap((c) => c.joints.map((j) => ({ c, j }))).find(({ c, j }) => detail.startsWith(`FDI ${c.fdi} – ${j.label}`));
      if (hit) setSheet({ key: k(hit.c.fdi, hit.j.kind), warns: [{ code: 'W1', msg: `${detail.replace(': choose a reason', '')}: outside the manufacturer's recommended value` }, { code: 'W2', msg: '' }, { code: 'W3', msg: '' }] });
      else notify('Could not save', detail || 'Try again');
    }
    finally { setSaving(false); }
  };

  const copySame = (c: Card, j: Joint) => {
    const st = js[k(c.fdi, j.kind)];
    setJs((s) => { const n = { ...s }; shown.forEach((o) => o.joints.forEach((oj) => {
      if (o.fdi !== c.fdi && oj.kind === j.kind && oj.recommended.text === j.recommended.text && (!oj.carry_forward || n[k(o.fdi, oj.kind)]?.retightened_today))
        n[k(o.fdi, oj.kind)] = { ...n[k(o.fdi, oj.kind)], method: st.method, applied: st.applied, reason_code: null };
    })); return n; });
  };
  const editable = (c: Card, j: Joint) => !j.carry_forward || js[k(c.fdi, j.kind)]?.retightened_today;
  const tickAll = () => setJs((s) => { const n = { ...s }; Object.keys(n).forEach((key) => { if (n[key].method === 'torque_wrench' && (n[key].retightened_today ?? true)) n[key] = { ...n[key], retorqued_10min: true }; }); return n; });
  const hasRecords = shown.some((c) => c.joints.some((j) => j.record));
  const isLocked = !!lockable && locked && hasRecords;
  const canEdit = !!data?.can_edit && !isLocked;
  const reasonsFor = (codes: string[]) => (meta?.reasons || []).filter((r) => r.for.some((f) => codes.includes(f)));

  if (hideWhenEmpty && data && shown.length === 0) return null;
  // Phase 3: wrench / tick-all only when at least one implant carries a provisional prosthesis.
  const anyTorque = !showHealingToggle || shown.some((c) => !c.healing_abutment_placed);

  return (
    <View style={[styles.wrap, style]} testID={`torque-section-${context}`}>
      <TouchableOpacity accessibilityRole="button" style={styles.head} onPress={() => setOpen(!open)} testID={`torque-toggle-${context}`}>
        <Ionicons name="construct-outline" size={20} color={THEME.colors.purple} />
        <Text style={styles.title}>{title}</Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={20} color={THEME.colors.textSecondary} />
      </TouchableOpacity>
      {open && !data && !err && <ActivityIndicator color={THEME.colors.purple} style={{ margin: 12 }} />}
      {open && err && <TouchableOpacity accessibilityRole="button" onPress={() => setErr(false)} testID="torque-retry"><Text style={styles.warn}>Could not load torque details — tap to retry</Text></TouchableOpacity>}
      {open && data && (
        <View>
          {!!data.prosthesis_changed_note && <Text style={styles.warn} testID="torque-prosthesis-changed">{data.prosthesis_changed_note}</Text>}
          {isLocked ? (
            <View style={styles.rowBetween}>
              <Text style={[styles.small, { flex: 1 }]}>Recorded values (read-only).</Text>
              {!!data.can_edit && <TouchableOpacity accessibilityRole="button" style={styles.editBtn} onPress={() => setLocked(false)} testID={`torque-edit-${context}`}><Ionicons name="create-outline" size={16} color={THEME.colors.purple} /><Text style={styles.linkText}>Edit</Text></TouchableOpacity>}
            </View>
          ) : <Text style={styles.small}>{"Manufacturer's recommended torque is shown for reference. Enter the value read off your torque wrench."}</Text>}
          {!!lockable && !locked && hasRecords && <TouchableOpacity accessibilityRole="button" style={styles.editBtn} onPress={() => { setLocked(true); load(); }} testID={`torque-cancel-edit-${context}`}><Text style={styles.linkText}>Cancel editing</Text></TouchableOpacity>}
          {canEdit && anyTorque && <WrenchBlock value={wrench} onChange={setWrench} />}
          {canEdit && anyTorque && <TouchableOpacity accessibilityRole="button" onPress={tickAll} style={styles.tickAll} testID="tick-all-retorque"><Ionicons name="checkmark-done" size={16} color={THEME.colors.purple} /><Text style={styles.linkText}>Tick for all screws: re-tightened after 10 minutes</Text></TouchableOpacity>}
          {shown.length === 0 && <Text style={styles.small}>No implants for this section.</Text>}
          {isLocked && shown.map((c) => (
            <View key={c.fdi} style={styles.sumCard} testID={`torque-summary-${context}-${c.fdi}`}>
              <Text accessibilityRole="header" style={styles.cardTitle}>FDI {c.fdi}{[c.brand, c.system].filter(Boolean).length ? ` · ${[c.brand, c.system].filter(Boolean).join(' ')}` : ''}</Text>
              {c.healing_abutment_placed && showHealingToggle ? <Text style={styles.small}>Healing abutment placed — no torque</Text>
                : c.joints.filter((j) => j.record).length === 0 ? <Text style={styles.small}>Not recorded</Text>
                : c.joints.filter((j) => j.record).map((j) => (
                  <Text key={j.kind} style={styles.sumLine} testID={`torque-summary-${context}-${c.fdi}-${j.kind}`}>
                    <Text style={{ fontWeight: '700' }}>{j.label}: </Text>
                    {j.record.applied_ncm != null ? `${j.record.applied_ncm} Ncm` : (METHODS.find(([m]) => m === j.record.method)?.[1] || j.record.method)}
                    {j.record.applied_ncm != null && j.record.method === 'torque_wrench' ? ' · Torque wrench' : ''}
                    {j.record.visit_date ? ` · ${j.record.visit_date}` : ''}
                    {j.record.retorqued_10min ? ' · re-tightened after 10 min' : ''}
                    {j.record.reason_code ? ` · Reason: ${meta?.reasons.find((r) => r.code === j.record.reason_code)?.label || j.record.reason_code}` : ''}
                  </Text>))}
            </View>
          ))}
          {!isLocked && shown.map((c) => (
            <View key={c.fdi} style={styles.card} testID={`torque-card-${c.fdi}`}>
              <Text accessibilityRole="header" style={styles.cardTitle}>FDI {c.fdi} · {[c.brand, c.system].filter(Boolean).join(' ')}{c.diameter ? ` · ${c.diameter} × ${c.length} mm` : ''}</Text>
              {insertionOf(c) != null && <Text style={styles.small}>Insertion torque {insertionOf(c)} Ncm</Text>}
              {!!data.loading?.[c.fdi]?.label && <Text style={styles.loadText}>{data.loading[c.fdi].label}{data.loading[c.fdi].loading_date ? ` · ${data.loading[c.fdi].loading_date}` : ''}{data.loading[c.fdi].final_loading_date ? `\nFinal loading · ${data.loading[c.fdi].final_loading_date}` : ''}</Text>}
              {showHealingToggle && (<>
                <Text style={styles.label}>Placed on this implant in Phase 3</Text>
                <View style={styles.chips}>
                  {([[false, 'Provisional Prosthesis'], [true, 'Healing Abutment']] as const).map(([v, l]) => (
                    <TouchableOpacity accessibilityRole="button" key={l} disabled={!canEdit} style={[styles.chip, !!c.healing_abutment_placed === v && styles.chipOn]}
                      onPress={() => setCard(c.fdi, { healing_abutment_placed: v })} testID={`ha-placed-${c.fdi}-${v ? 'ha' : 'prov'}`}>
                      <Text style={[styles.chipText, !!c.healing_abutment_placed === v && styles.chipTextOn]}>{l}</Text>
                    </TouchableOpacity>))}
                </View>
              </>)}
              {showHealingToggle && c.healing_abutment_placed ? <Text style={styles.small}>Healing abutment placed — no screw torque recorded.</Text> : (<>
                <Text style={styles.label}>How is the prosthesis retained?</Text>
                <Dropdown testID={`ret-dropdown-${c.fdi}`} disabled={!canEdit} placeholder="Select retention" value={c.retention}
                  options={meta?.retentions || data.retentions} onChange={(k2) => changeRetention(c, k2)} />
                {(c.retention === 'mua_screw' || c.retention === 'bar_on_mua') && (
                  <View style={styles.chips}>
                    {([[false, 'Straight multi-unit'], [true, 'Angled multi-unit']] as const).map(([v, l]) => (
                      <TouchableOpacity accessibilityRole="button" key={l} disabled={!canEdit} style={[styles.chip, c.mua_angled === v && styles.chipOn]} onPress={() => changeAngled(c, v)}><Text style={[styles.chipText, c.mua_angled === v && styles.chipTextOn]}>{l}</Text></TouchableOpacity>))}
                    {c.joints.some((j) => j.carry_forward) && <TouchableOpacity accessibilityRole="button" disabled={!canEdit} style={[styles.chip, c.mua_changed && styles.chipOn]} onPress={() => setCard(c.fdi, { mua_changed: !c.mua_changed })}><Text style={[styles.chipText, c.mua_changed && styles.chipTextOn]}>Abutment changed</Text></TouchableOpacity>}
                  </View>)}
                {c.joints.length === 0 && <Text style={styles.small}>No screw joint</Text>}
                {c.joints.map((j) => {
                  const key = k(c.fdi, j.kind); const st = js[key] || { method: 'torque_wrench', applied: '' }; const w = warnsFor(c, j);
                  return (
                    <View key={j.kind} style={[styles.joint, !!j.pending && styles.pending, w.length > 0 && styles.dev]} testID={`joint-${c.fdi}-${j.kind}`}>
                      <View style={styles.rowBetween}><Text style={styles.jointLabel}>{j.label}</Text><Text style={[styles.recText, j.recommended.source === 'none' && { color: THEME.colors.textSecondary, fontWeight: '600' }]} testID={`rec-${c.fdi}-${j.kind}`}>{j.recommended.text}</Text></View>
                      {!!j.recommended.source_line && <Text style={styles.tiny}>{j.recommended.source_line}</Text>}
                      {!!j.phase2_reference && <Text style={styles.refText} testID={`p2ref-${c.fdi}-${j.kind}`}>Phase 2 (surgery day): {j.phase2_reference.applied_ncm != null ? `${j.phase2_reference.applied_ncm} Ncm` : (METHODS.find(([m]) => m === j.phase2_reference!.method)?.[1] || j.phase2_reference.method)}{j.phase2_reference.visit_date ? ` · ${j.phase2_reference.visit_date}` : ''}</Text>}
                      {!!j.pending && <Text style={styles.w5} testID={`w5-${c.fdi}`}>{j.pending.message}</Text>}
                      {j.carry_forward && (
                        <View style={styles.rowBetween}>
                          <Text style={styles.small}>{j.carry_forward.applied_ncm ?? '—'} Ncm · {j.carry_forward.visit_date} · {CTX_LABEL[j.carry_forward.context] || 'earlier phase'}</Text>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><Text style={styles.small}>Re-tightened today</Text>
                            <Switch value={!!st.retightened_today} disabled={!canEdit} onValueChange={(v) => setJ(key, { retightened_today: v, applied: v ? st.applied : '' })} testID={`retightened-${c.fdi}`} /></View>
                        </View>)}
                      {editable(c, j) && (<>
                        <View style={styles.rowInput}>
                          <TextInput accessibilityLabel="Tightening torque" style={[styles.input, { flex: 1 }]} keyboardType="number-pad" placeholder="Tightening torque" value={st.applied} editable={canEdit && st.method === 'torque_wrench'}
                            onChangeText={(x) => setJ(key, { applied: x.replace(/[^0-9]/g, '').slice(0, 2), reason_code: null })} testID={`torque-input-${c.fdi}-${j.kind}`} />
                          <Text style={styles.unit}>Ncm</Text>
                          {shown.length > 1 && canEdit && !!st.applied && <TouchableOpacity accessibilityRole="button" onPress={() => copySame(c, j)} testID={`copy-${c.fdi}-${j.kind}`}><Text style={styles.linkText}>Copy to same component</Text></TouchableOpacity>}
                        </View>
                        <View style={styles.chips}>{METHODS.map(([m, l]) => <TouchableOpacity accessibilityRole="button" key={m} disabled={!canEdit} style={[styles.chipS, st.method === m && styles.chipOn]} onPress={() => setJ(key, { method: m, applied: m === 'torque_wrench' ? st.applied : '', reason_code: null })}><Text style={[styles.chipText, st.method === m && styles.chipTextOn]}>{l}</Text></TouchableOpacity>)}</View>
                        {w.map((x) => <Text key={x.code} style={styles.warn} testID={`warn-${x.code}-${c.fdi}`}>{x.msg}</Text>)}
                        {!!st.reason_code && <Text style={styles.small}>Reason: {meta?.reasons.find((r) => r.code === st.reason_code)?.label}{st.pending_final_torque ? ' · bring to full torque later' : ''}</Text>}
                        {w.length > 0 && canEdit && <TouchableOpacity accessibilityRole="button" onPress={() => setSheet({ key, warns: w })}><Text style={styles.linkText}>{st.reason_code ? 'Change reason' : 'Choose reason'}</Text></TouchableOpacity>}
                        {st.method === 'torque_wrench' && (
                          <TouchableOpacity accessibilityRole="checkbox" accessibilityState={{ checked: !!(st.retorqued_10min) }} disabled={!canEdit} style={styles.tick} onPress={() => setJ(key, { retorqued_10min: !st.retorqued_10min })} testID={`retorque-${c.fdi}-${j.kind}`}>
                            <Ionicons name={st.retorqued_10min ? 'checkbox' : 'square-outline'} size={20} color={THEME.colors.purple} /><Text style={styles.small}>Re-tightened after 10 minutes</Text></TouchableOpacity>)}
                        {j.new_screw_offered && (
                          <View style={styles.rowBetween}><Text style={styles.small}>New screw used</Text>
                            <View style={styles.chips}>{([[true, 'Yes'], [false, 'No']] as const).map(([v, l]) => <TouchableOpacity accessibilityRole="button" key={l} disabled={!canEdit} style={[styles.chipS, st.new_screw === v && styles.chipOn]} onPress={() => setJ(key, { new_screw: v })} testID={`newscrew-${c.fdi}-${l}`}><Text style={[styles.chipText, st.new_screw === v && styles.chipTextOn]}>{l}</Text></TouchableOpacity>)}</View></View>)}
                      </>)}
                      {j.kind === 'abutment_screw' && <Text style={styles.tiny}>Crown cemented — no screw torque</Text>}
                    </View>);
                })}
                {c.retention === 'cement' && (
                  <View style={styles.cement} testID={`cement-${c.fdi}`}>
                    <Text style={styles.label}>Cement (optional)</Text>
                    <View style={styles.chips}>{(meta?.cements || []).map((t) => <TouchableOpacity accessibilityRole="button" key={t} disabled={!canEdit} style={[styles.chipS, c.cement?.type === t && styles.chipOn]} onPress={() => setCard(c.fdi, { cement: { ...(c.cement || {}), type: c.cement?.type === t ? null : t } })}><Text style={[styles.chipText, c.cement?.type === t && styles.chipTextOn]}>{t}</Text></TouchableOpacity>)}</View>
                    {c.cement?.type === 'Other' && <TextInput accessibilityLabel="Cement name" style={styles.input} placeholder="Cement name" value={c.cement?.other || ''} onChangeText={(x) => setCard(c.fdi, { cement: { ...c.cement, other: x } })} />}
                    <TextInput accessibilityLabel="Product name (optional)" style={styles.input} placeholder="Product name (optional)" value={c.cement?.product || ''} editable={canEdit} onChangeText={(x) => setCard(c.fdi, { cement: { ...(c.cement || {}), product: x } })} />
                  </View>)}
              </>)}
            </View>
          ))}
          <View style={styles.rowBetween}>
            <TouchableOpacity accessibilityRole="button" onPress={() => setHist(true)} testID="torque-history-btn"><Text style={styles.linkText}>Torque history</Text></TouchableOpacity>
            {canEdit && !deferred && shown.length > 0 && <TouchableOpacity accessibilityRole="button" style={[styles.saveBtn, saving && { opacity: 0.5 }]} disabled={saving} onPress={save} testID={`torque-save-${context}`}>
              {saving ? <ActivityIndicator color={THEME.colors.textInverse} /> : <Text style={styles.saveText}>Save torque</Text>}</TouchableOpacity>}
          </View>
        </View>
      )}
      <Modal visible={!!sheet} transparent animationType="slide" onRequestClose={() => setSheet(null)}>
<ToastHost />
        <View style={styles.backdrop}><View style={styles.sheet} testID="reason-sheet">
          <ScrollView>
            {sheet?.warns.filter((x) => x.msg).map((x) => <Text key={x.code} style={styles.warn}>{x.msg}</Text>)}
            <Text style={styles.label}>Reason</Text>
            {sheet && reasonsFor(sheet.warns.map((x) => x.code)).map((r) => (
              <TouchableOpacity accessibilityRole="button" key={r.code} style={[styles.reason, js[sheet.key]?.reason_code === r.code && styles.chipOn]} onPress={() => setJ(sheet.key, { reason_code: r.code })} testID={`reason-${r.code}`}>
                <Text style={[styles.chipText, js[sheet.key]?.reason_code === r.code && styles.chipTextOn]}>{r.label}</Text></TouchableOpacity>))}
            {sheet && js[sheet.key]?.reason_code === 'other' && <TextInput accessibilityLabel="Note (required)" style={styles.input} placeholder="Note (required)" value={js[sheet.key]?.reason_note || ''} onChangeText={(x) => setJ(sheet.key, { reason_note: x.slice(0, 300) })} testID="reason-note" />}
            {sheet?.warns.some((x) => x.code === 'W1') && (
              <View style={styles.rowBetween}><Text style={styles.small}>Bring to full torque later</Text>
                <Switch value={!!js[sheet.key]?.pending_final_torque || js[sheet.key]?.reason_code === 'low_primary_stability'} onValueChange={(v) => setJ(sheet.key, { pending_final_torque: v })} testID="pending-switch" /></View>)}
          </ScrollView>
          <TouchableOpacity accessibilityRole="button" style={[styles.saveBtn, !(sheet && js[sheet.key]?.reason_code) && { opacity: 0.5 }]} disabled={!(sheet && js[sheet.key]?.reason_code) || (js[sheet!.key]?.reason_code === 'other' && !js[sheet!.key]?.reason_note)}
            onPress={() => { if (sheet && js[sheet.key]?.reason_code === 'low_primary_stability') setJ(sheet.key, { pending_final_torque: true }); setSheet(null); }} testID="reason-done">
            <Text style={styles.saveText}>Done</Text></TouchableOpacity>
          {sheet?.blank && (
            <TouchableOpacity accessibilityRole="button" style={[styles.editBtn, { alignSelf: 'center', marginTop: 10 }]} onPress={() => { setJ(sheet.key, { later: true, reason_code: null }); setSheet(null); }} testID="reason-later">
              <Text style={styles.linkText}>Record later</Text></TouchableOpacity>)}
          {sheet?.blank && <Text style={[styles.small, { textAlign: 'center' }]}>{deferred ? 'Then tap Submit again.' : 'Then tap Save again.'}</Text>}
        </View></View>
      </Modal>
      {deferred && open && data && canEdit && <Text style={styles.small}>Torque is saved when you submit Phase 2.</Text>}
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
  reason: { borderWidth: 1, borderColor: THEME.colors.borderStrong, borderRadius: 10, padding: 12, marginTop: 6, minHeight: 44 },
});
