// Super Admin → Screw torque values (spec v1.3 §6.2.7 / §6.8 / D11).
// 1) Missing-torque report: components used in cases with no manufacturer value on file.
// 2) Import: paste CSV rows to load recommended torque into the implant library (e.g. DIO)
//    without a code change. Saved torque records never change (BR-07).
import { THEME } from '@/constants/theme';
import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, TextInput } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import ScrollView from '@/components/KeyboardAwareScrollView';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import api from '../../utils/api';
import CenteredHeader from '../../components/CenteredHeader';

import { notify } from '../../utils/toast';

const HEADER = 'brand,system,component_type,subtype,min_ncm,max_ncm,ifu_version';
const EXAMPLE = `${HEADER}\nDIO,UF II,multi_unit_abutment,straight,30,,IFU 2025-03\nDIO,UF II,prosthetic_screw,multi,15,,IFU 2025-03`;

type Row = { brand: string; system: string; component_type: string; subtype?: string; min_ncm: number; max_ncm?: number; ifu_version?: string };

function parseCsv(text: string): { rows: Row[]; errors: string[] } {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const rows: Row[] = [];
  const errors: string[] = [];
  lines.forEach((line, i) => {
    if (i === 0 && line.toLowerCase().startsWith('brand,')) return;
    const c = line.split(',').map((x) => x.trim());
    const [brand, system, component_type, subtype, min, max, ifu] = c;
    const minN = Number(min);
    const maxN = max ? Number(max) : undefined;
    if (!brand || !system || !component_type || !min || !isFinite(minN) || (max && !isFinite(maxN as number))) {
      errors.push(`Line ${i + 1}: needs brand, system, component_type and a number for min_ncm`);
      return;
    }
    rows.push({ brand, system, component_type, subtype: subtype || undefined, min_ncm: minN, max_ncm: maxN, ifu_version: ifu || undefined });
  });
  return { rows, errors };
}

export default function TorqueLibrary() {
  const [report, setReport] = useState<any[] | null>(null);
  const [types, setTypes] = useState<string[]>([]);
  const [csv, setCsv] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<any>(null);

  const load = useCallback(async () => {
    try {
      const [r, t] = await Promise.all([api.get('/screw-torque/missing-report'), api.get('/screw-torque/library-types')]);
      setReport(r.data.rows || []);
      setTypes(t.data.component_types || []);
    } catch (e: any) {
      setReport([]);
      notify('Could not load', e?.response?.data?.detail || 'Try again');
    }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const run = async (dry: boolean) => {
    const { rows, errors } = parseCsv(csv);
    if (errors.length) return notify('Check the rows', errors.slice(0, 6).join('\n'));
    if (!rows.length) return notify('Nothing to import', 'Paste at least one row.');
    setBusy(true);
    try {
      const r = await api.post('/screw-torque/library-import', { rows, dry_run: dry });
      setResult(r.data);
      if (!dry) { notify('Imported', `${r.data.ok} row(s) applied${r.data.failed ? `, ${r.data.failed} not matched` : ''}.`); load(); }
    } catch (e: any) {
      notify('Import failed', e?.response?.data?.detail ? (typeof e.response.data.detail === 'string' ? e.response.data.detail : 'Check the rows') : 'Try again');
    } finally { setBusy(false); }
  };

  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      <CenteredHeader title="Screw Torque Values" subtitle="Manufacturer recommended torque" fallback="/super-admin-dashboard" />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 60 }}>
        <View style={s.card}>
          <View style={s.cardHead}><Ionicons name="alert-circle-outline" size={18} color={THEME.colors.warning} /><Text accessibilityRole="header" style={s.cardTitle}>Missing torque values</Text></View>
          <Text style={s.sub}>Components used in cases where the library has no manufacturer value. Those cases show “No manufacturer value on file”.</Text>
          {report === null ? <ActivityIndicator style={{ marginTop: 12 }} /> : report.length === 0 ? (
            <Text style={s.empty}>None — every component used so far has a value.</Text>
          ) : report.map((r, i) => (
            <View key={i} style={s.row}>
              <View style={{ flex: 1 }}>
                <Text style={s.rowMain}>{r.brand} · {r.system}</Text>
                <Text style={s.rowSub}>{r.component}</Text>
              </View>
              <Text style={s.count}>{r.cases} case{r.cases === 1 ? '' : 's'}</Text>
            </View>
          ))}
        </View>

        <View style={s.card}>
          <View style={s.cardHead}><Ionicons name="cloud-upload-outline" size={18} color={THEME.colors.primary} /><Text accessibilityRole="header" style={s.cardTitle}>Import torque values</Text></View>
          <Text style={s.sub}>Paste CSV rows (one per line). Brand and system must match the Implant Database names. Subtype is optional and narrows the match. Leave max_ncm blank for a single value. Values apply to new torque records only.</Text>
          <Text style={s.mono}>{HEADER}</Text>
          {!!types.length && <Text style={s.rowSub}>component_type: {types.join(', ')}</Text>}
          <TextInput style={s.input} multiline value={csv} onChangeText={(x) => { setCsv(x); setResult(null); }} placeholder={EXAMPLE}
            autoCapitalize="none" autoCorrect={false} testID="torque-import-csv" />
          <View style={s.actions}>
            <TouchableOpacity accessibilityRole="button" style={[s.btn, s.btnGhost]} disabled={busy} onPress={() => run(true)} testID="torque-import-check"><Text style={s.btnGhostText}>Check</Text></TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" style={s.btn} disabled={busy} onPress={() => run(false)} testID="torque-import-run">
              {busy ? <ActivityIndicator color={THEME.colors.textInverse} /> : <Text style={s.btnText}>Import</Text>}
            </TouchableOpacity>
          </View>
          {result && (
            <View style={{ marginTop: 10 }}>
              <Text style={s.rowMain}>{result.dry_run ? 'Check: ' : ''}{result.ok} ready · {result.failed} not matched</Text>
              {result.results.filter((x: any) => x.status !== 'ok').map((x: any) => (
                <Text key={x.row} style={s.err}>Row {x.row}: {x.message}</Text>
              ))}
            </View>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: THEME.colors.background },
  card: { backgroundColor: THEME.colors.surface, borderRadius: 14, padding: 14, marginBottom: 14, borderWidth: 1, borderColor: THEME.colors.border },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  cardTitle: { fontSize: 15, fontWeight: '700', color: THEME.colors.text },
  sub: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 4, marginBottom: 8, lineHeight: 17 },
  empty: { fontSize: 13, color: THEME.colors.success, marginTop: 4 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: THEME.colors.border },
  rowMain: { fontSize: 13, fontWeight: '600', color: THEME.colors.text },
  rowSub: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 2 },
  count: { fontSize: 12, fontWeight: '700', color: THEME.colors.warning },
  mono: { fontFamily: 'Courier', fontSize: 12, color: THEME.colors.textBody, backgroundColor: THEME.colors.background, padding: 6, borderRadius: 6 },
  input: { borderWidth: 1, borderColor: THEME.colors.borderStrong, borderRadius: 10, padding: 10, minHeight: 130, fontSize: 12, textAlignVertical: 'top', marginTop: 8, backgroundColor: THEME.colors.surface, fontFamily: 'Courier' },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 10 },
  btn: { backgroundColor: THEME.colors.primary, borderRadius: 10, minHeight: 44, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center' },
  btnText: { color: THEME.colors.textInverse, fontWeight: '700' },
  btnGhost: { backgroundColor: THEME.colors.primaryLight },
  btnGhostText: { color: THEME.colors.primary, fontWeight: '700' },
  err: { fontSize: 12, color: THEME.colors.danger, marginTop: 3 },
});
