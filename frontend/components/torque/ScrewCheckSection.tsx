import { THEME } from '@/constants/theme';
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, TextInput, ActivityIndicator } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { Ionicons } from '@expo/vector-icons';
import api from '../../utils/api';

import { styles, WrenchBlock } from './TorqueSection';
import { notify } from '../../utils/toast';

interface Visit { number: string; label?: string; date?: string }

/** T4 — Phase 5 screw check per recall visit, per implant & joint. Optional: untouched rows record nothing. */
export default function ScrewCheckSection({ procedureId, visits }: { procedureId: string; visits: Visit[] }) {
  const [open, setOpen] = useState(false);
  const [visit, setVisit] = useState<string | null>(visits.length ? String(visits[visits.length - 1].number) : null);
  const [data, setData] = useState<any>(null);
  const [ev, setEv] = useState<Record<string, any>>({});
  const [wrench, setWrench] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const apply = (d: any) => {
    setData(d); setWrench((w: any) => w ?? d.wrench_default ?? null);
    const s: Record<string, any> = {};
    d.implants.forEach((c: any) => c.joints.forEach((j: any) => { if (j.event) s[`${c.fdi}|${j.kind}`] = { finding: j.event.finding, applied: j.event.applied_ncm ? String(j.event.applied_ncm) : '', new_screw: j.event.new_screw, note: j.event.note || '' }; }));
    setEv(s);
  };
  const load = useCallback(async () => { if (visit) apply((await api.get(`/procedures/${procedureId}/screw-events`, { params: { visit_id: visit } })).data); }, [procedureId, visit]);
  useEffect(() => { if (open) load().catch(() => {}); }, [open, load]);

  const save = async () => {
    const events = Object.entries(ev).filter(([, v]) => v?.finding).map(([key, v]) => {
      const [fdi, kind] = key.split('|');
      return { fdi, joint_kind: kind, finding: v.finding, applied_ncm: v.applied ? parseInt(v.applied, 10) : null, new_screw: v.new_screw ?? null, note: v.note || null,
        reason_code: v.reason_code || null };
    });
    if (!events.length) return notify('Screw check', 'Nothing to save — the block is optional.');
    setBusy(true);
    try {
      const r = await api.post(`/procedures/${procedureId}/screw-events`, { visit_id: visit, wrench, events });
      apply(r.data);
      notify('Screw check saved', r.data.flags?.length ? r.data.flags.map((f: any) => f.message).join('\n') : 'Saved.');
    } catch (e: any) {
      const d = e?.response?.data?.detail || 'Try again';
      if (/choose a reason/i.test(d)) {
        setEv((s) => { const n = { ...s }; Object.keys(n).forEach((k) => { if (n[k]?.applied && !n[k].reason_code) n[k] = { ...n[k], reason_code: 'other', note: n[k].note || 'Retightened at recall' }; }); return n; });
        notify('Deviation from recommendation', `${d}. A reason "Other" with your note was added — tap Save again to confirm.`);
      } else notify('Could not save', d);
    } finally { setBusy(false); }
  };

  if (!visits.length) return null;
  return (
    <View style={styles.wrap} testID="screw-check-section">
      <TouchableOpacity accessibilityRole="button" style={styles.head} onPress={() => setOpen(!open)} testID="screw-check-toggle">
        <Ionicons name="build-outline" size={20} color={THEME.colors.purple} />
        <Text style={styles.title}>Screw check (recall)</Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={20} color={THEME.colors.textSecondary} />
      </TouchableOpacity>
      {open && (<>
        <View style={styles.chips}>{visits.map((v) => <TouchableOpacity accessibilityRole="button" key={v.number} style={[styles.chip, visit === String(v.number) && styles.chipOn]} onPress={() => setVisit(String(v.number))}><Text style={[styles.chipText, visit === String(v.number) && styles.chipTextOn]}>{v.label || `Follow-up ${v.number}`}</Text></TouchableOpacity>)}</View>
        {!data ? <ActivityIndicator style={{ margin: 12 }} /> : (<>
          {data.can_edit && <WrenchBlock value={wrench} onChange={setWrench} />}
          {data.implants.map((c: any) => (
            <View key={c.fdi} style={styles.card}>
              <Text accessibilityRole="header" style={styles.cardTitle}>FDI {c.fdi} · {[c.brand, c.system].filter(Boolean).join(' ')}</Text>
              {c.joints.length === 0 && <Text style={styles.small}>No screw joint</Text>}
              {c.joints.map((j: any) => {
                const key = `${c.fdi}|${j.kind}`; const v = ev[key] || {}; const f = data.findings.find((x: any) => x.key === v.finding);
                return (
                  <View key={j.kind} style={styles.joint} testID={`screw-${c.fdi}-${j.kind}`}>
                    <View style={styles.rowBetween}><Text style={styles.jointLabel}>{j.label}</Text><Text style={styles.recText}>{j.recommended.text}</Text></View>
                    <View style={styles.chips}>{data.findings.map((x: any) => (
                      <TouchableOpacity accessibilityRole="button" key={x.key} disabled={!data.can_edit} style={[styles.chipS, v.finding === x.key && styles.chipOn]} onPress={() => setEv((s) => ({ ...s, [key]: { ...v, finding: v.finding === x.key ? null : x.key } }))} testID={`finding-${c.fdi}-${x.key}`}>
                        <Text style={[styles.chipText, v.finding === x.key && styles.chipTextOn]}>{x.label}</Text></TouchableOpacity>))}</View>
                    {(f?.tightened || v.finding === 'screw_fractured') && (
                      <View style={styles.rowInput}>
                        <TextInput accessibilityLabel={f?.tightened ? 'Tightening torque (required)' : 'Replacement screw torque (optional)'} style={[styles.input, { flex: 1 }]} keyboardType="number-pad" placeholder={f?.tightened ? 'Tightening torque (required)' : 'Replacement screw torque (optional)'} value={v.applied || ''}
                          onChangeText={(x) => setEv((s) => ({ ...s, [key]: { ...v, applied: x.replace(/[^0-9]/g, '').slice(0, 2), reason_code: null } }))} testID={`screw-torque-${c.fdi}-${j.kind}`} />
                        <Text style={styles.unit}>Ncm</Text>
                      </View>)}
                    {f?.tightened && j.new_screw_offered && v.finding !== 'loose_screw_replaced' && (
                      <TouchableOpacity accessibilityRole="checkbox" accessibilityState={{ checked: !!(v.new_screw) }} style={styles.tick} onPress={() => setEv((s) => ({ ...s, [key]: { ...v, new_screw: !v.new_screw } }))}><Ionicons name={v.new_screw ? 'checkbox' : 'square-outline'} size={20} color={THEME.colors.purple} /><Text style={styles.small}>New screw used</Text></TouchableOpacity>)}
                    {!!v.finding && <TextInput accessibilityLabel="Note (optional)" style={styles.input} placeholder="Note (optional)" value={v.note || ''} onChangeText={(x) => setEv((s) => ({ ...s, [key]: { ...v, note: x.slice(0, 300) } }))} />}
                  </View>);
              })}
            </View>))}
          {data.can_edit && <TouchableOpacity accessibilityRole="button" style={[styles.saveBtn, busy && { opacity: 0.5 }]} disabled={busy} onPress={save} testID="screw-check-save"><Text style={styles.saveText}>Save screw check</Text></TouchableOpacity>}
        </>)}
      </>)}
    </View>
  );
}
