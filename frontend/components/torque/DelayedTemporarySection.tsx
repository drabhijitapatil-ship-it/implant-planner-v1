import { THEME } from '@/constants/theme';
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, TextInput, ActivityIndicator } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { Ionicons } from '@expo/vector-icons';
import api from '../../utils/api';
import { showConfirm } from '../../utils/showAlert';
import TorqueSection, { styles } from './TorqueSection';
import ProvisionalProsthesisPicker from '../ProvisionalProsthesisPicker';
import { notify } from '../../utils/toast';

const STATUS: Record<string, string> = { draft: 'Draft (released with Phase 3)', submitted: 'Awaiting approval', approved: 'Approved', returned: 'Returned' };

/** T8 — Phase 3 "Delayed temporary prosthesis": always available (also after Phase 3 approval) until the final delivery is recorded. */
export default function DelayedTemporarySection({ procedureId, onTorqueSaved, style }: { procedureId: string; onTorqueSaved?: () => void; style?: any }) {
  const [data, setData] = useState<any>(null);
  const [form, setForm] = useState<{ id?: string; approved?: boolean; reason?: string; type: string; other?: string; fdis: string[]; date: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [err, setErr] = useState(false);
  const load = useCallback(async () => setData((await api.get(`/procedures/${procedureId}/delayed-temporaries`)).data), [procedureId]);
  useEffect(() => { load().catch(() => setErr(true)); }, [load]);

  const add = async () => {
    if (!form?.type || !form.fdis.length) return notify('Delayed provisional', 'Choose the provisional prosthesis and at least one implant');
    if (form.type === 'Other' && !(form.other || '').trim()) return notify('Delayed provisional', 'Describe the provisional prosthesis');
    const temporaryType = form.type === 'Other' ? `Other: ${(form.other || '').trim()}` : form.type;
    setBusy(true);
    try {
      const body = { temporary_type: temporaryType, implant_fdis: form.fdis, delivered_on: form.date, correction_reason: form.reason || null };
      if (form.id) await api.put(`/procedures/${procedureId}/delayed-temporaries/${form.id}`, body);
      else await api.post(`/procedures/${procedureId}/delayed-temporaries`, body);
      setForm(null); await load(); onTorqueSaved?.();
    }
    catch (e: any) { notify('Could not save', e?.response?.data?.detail || 'Try again'); } finally { setBusy(false); }
  };
  const review = async (id: string, action: string) => {
    try { await api.post(`/procedures/${procedureId}/delayed-temporaries/${id}/review`, { action, note }); setNote(''); await load(); onTorqueSaved?.(); }
    catch (e: any) { notify('Could not update', e?.response?.data?.detail || 'Try again'); }
  };
  const remove = (id: string) => showConfirm('Delete this delayed provisional?', 'Its torque records and the loading date it set will be removed.', async () => {
    try { await api.delete(`/procedures/${procedureId}/delayed-temporaries/${id}`); await load(); onTorqueSaved?.(); } catch (e: any) { notify('Could not delete', e?.response?.data?.detail || 'Try again'); }
  });

  if (err && !data) return <TouchableOpacity accessibilityRole="button" style={styles.wrap} testID="dt-retry" onPress={() => { setErr(false); load().catch(() => setErr(true)); }}><Text style={styles.warn}>Could not load the delayed provisional. Tap to retry.</Text></TouchableOpacity>;
  if (!data) return <ActivityIndicator style={{ margin: 12 }} />;
  // Not offered when every implant was immediately loaded in Phase 2 (and nothing was recorded before).
  if (!data.implants.length && !data.items.length) return null;
  return (
    <View style={[styles.wrap, style]} testID="delayed-temporary-section">
      <View style={styles.head}>
        <Ionicons name="time-outline" size={20} color={THEME.colors.purple} />
        <Text style={styles.title}>Delayed provisional prosthesis</Text>
        {data.can_edit && data.open && !form && data.implants.length > 0 && <TouchableOpacity accessibilityRole="button" onPress={() => setForm({ type: '', fdis: data.implants.map((i: any) => i.fdi), date: new Date().toISOString().slice(0, 10) })} testID="dt-add"><Text style={styles.linkText}>{data.items.length ? 'Add another' : 'Add'}</Text></TouchableOpacity>}
      </View>
      {!data.open && <Text style={styles.small}>Closed — the final prosthesis has been delivered.</Text>}
      {data.open && !form && !data.items.length && <Text style={styles.small}>No torque to record unless a delayed provisional is placed on {data.implants.map((i: any) => i.fdi).join(', ')}.</Text>}
      {data.phase3_approved && data.open && <Text style={styles.small}>{data.clinic ? 'Phase 3 is approved — a new entry is saved as an addendum.' : 'Phase 3 is approved — a new entry is saved as an addendum with its own approval.'}</Text>}
      {form && (
        <View style={styles.card} testID="dt-form">
          <Text style={styles.label}>Provisional prosthesis</Text>
          {/* Same procedure-driven list as the Phase 2 / Phase 3 provisional (AC-36). */}
          <ProvisionalProsthesisPicker procedureType={data.procedure_type || ''} numImplants={data.num_implants || ''} teethCount={data.teeth_count || 0}
            value={form.type} other={form.other || ''} onChange={(v) => setForm({ ...form, type: v })} onOtherChange={(v) => setForm({ ...form, other: v })} testID="dt-type" />
          <Text style={styles.label}>Implants carrying it</Text>
          <View style={styles.chips}>{data.implants.map((i: any) => { const on = form.fdis.includes(i.fdi); return (
            <TouchableOpacity accessibilityRole="button" key={i.fdi} style={[styles.chip, on && styles.chipOn]} onPress={() => setForm({ ...form, fdis: on ? form.fdis.filter((f) => f !== i.fdi) : [...form.fdis, i.fdi] })}><Text style={[styles.chipText, on && styles.chipTextOn]}>FDI {i.fdi}</Text></TouchableOpacity>); })}</View>
          <Text style={styles.label}>Delivered on</Text>
          <TextInput accessibilityLabel="Delivered on" style={styles.input} value={form.date} onChangeText={(x) => setForm({ ...form, date: x })} placeholder="YYYY-MM-DD" testID="dt-date" />
          {form.approved && <TextInput accessibilityLabel="Reason for correction (required)" style={styles.input} value={form.reason || ''} onChangeText={(x) => setForm({ ...form, reason: x })} placeholder="Reason for correction (required)" testID="dt-correction-reason" />}
          <View style={styles.rowBetween}>
            <TouchableOpacity accessibilityRole="button" onPress={() => setForm(null)} testID="dt-cancel"><Text style={styles.linkText}>Cancel</Text></TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" style={[styles.saveBtn, busy && { opacity: 0.5 }]} disabled={busy} onPress={add} testID="dt-save"><Text style={styles.saveText}>{form.id ? 'Save changes' : 'Save and record torque'}</Text></TouchableOpacity>
          </View>
        </View>)}
      {data.items.map((d: any) => (
        <View key={d.id} style={styles.card} testID={`dt-item-${d.id}`}>
          <Text accessibilityRole="header" style={styles.cardTitle}>{d.temporary_type}</Text>
          <Text style={styles.small}>{d.delivered_on} · FDI {d.implant_fdis.join(', ')} · {STATUS[d.status]}{d.added_after_phase3_approval ? ' · addendum' : ''} · by {d.recorded_by_name}</Text>
          {d.implant_fdis.map((f: string) => data.loading?.[f]?.label && <Text key={f} style={styles.loadText}>FDI {f}: {data.loading[f].label} · {data.loading[f].loading_date}</Text>)}
          {d.status === 'returned' && <Text style={styles.warn}>Returned: {d.return_note}</Text>}
          <TorqueSection procedureId={procedureId} context="phase3_delayed_temporary" delayedTemporaryId={d.id} lockable title="Screw torque" onSaved={onTorqueSaved}
            style={{ marginHorizontal: 0, marginBottom: 0, marginTop: 8, padding: 0, paddingBottom: 0, borderLeftWidth: 0 }} />
          {data.can_approve && d.status === 'submitted' && (
            <View>
              <TextInput accessibilityLabel="Note (required to return)" style={styles.input} placeholder="Note (required to return)" value={note} onChangeText={setNote} />
              <View style={styles.rowBetween}>
                <TouchableOpacity accessibilityRole="button" onPress={() => review(d.id, 'return')} testID={`dt-return-${d.id}`}><Text style={styles.linkText}>Return</Text></TouchableOpacity>
                <TouchableOpacity accessibilityRole="button" style={styles.saveBtn} onPress={() => review(d.id, 'approve')} testID={`dt-approve-${d.id}`}><Text style={styles.saveText}>Approve</Text></TouchableOpacity>
              </View>
            </View>)}
          {data.can_edit && data.open && !form && <TouchableOpacity accessibilityRole="button" onPress={() => setForm({ id: d.id, approved: d.status === 'approved', ...(String(d.temporary_type).startsWith('Other: ') ? { type: 'Other', other: String(d.temporary_type).slice(7) } : { type: d.temporary_type }), fdis: d.implant_fdis, date: d.delivered_on })} testID={`dt-edit-${d.id}`}><Text style={styles.linkText}>{d.status === 'returned' ? 'Correct and resubmit' : 'Edit entry'}</Text></TouchableOpacity>}
          {data.can_edit && data.open && d.status !== 'approved' && <TouchableOpacity accessibilityRole="button" onPress={() => remove(d.id)} testID={`dt-delete-${d.id}`}><Text style={[styles.linkText, { color: THEME.colors.danger }]}>Delete entry</Text></TouchableOpacity>}
        </View>))}
    </View>
  );
}
