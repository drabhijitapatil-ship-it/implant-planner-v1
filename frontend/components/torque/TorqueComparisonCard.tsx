/** Phase 2 / 3 / 4 screw torque side by side per implant, with changes highlighted. */
import { THEME } from '@/constants/theme';
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { Ionicons } from '@expo/vector-icons';
import api from '../../utils/api';

interface Cell { applied_ncm: number | null; method: string; visit_date?: string; deviation?: string; delta?: number | null; carried_forward?: boolean; recommendation_text?: string }
interface Row { fdi: string; kind: string; label: string; system?: string; phase2?: Cell; phase3?: Cell; phase4?: Cell }
interface Data { rows: Row[]; prosthesis: { final?: string | null; provisional_phase2?: string | null; provisional_phase3?: string | null } }

const COLS: [keyof Row, string][] = [['phase2', 'Ph 2\nProvisional'], ['phase3', 'Ph 3\nRe-check'], ['phase4', 'Ph 4\nFinal']];
const METHOD: Record<string, string> = { hand_tightened: 'Hand-tightened', not_recorded: 'Not recorded' };

function CellView({ c, testID }: { c?: Cell; testID: string }) {
  if (!c) return <View style={styles.cell} testID={testID}><Text style={styles.empty}>—</Text></View>;
  const off = c.deviation === 'below' || c.deviation === 'above';
  const changed = !!c.delta;
  return (
    <View style={[styles.cell, off ? styles.cellOff : changed ? styles.cellChanged : null]} testID={testID}>
      <Text style={[styles.val, off ? { color: THEME.colors.danger } : changed ? { color: THEME.colors.warning } : null]}>
        {c.applied_ncm != null ? `${c.applied_ncm} Ncm` : METHOD[c.method] || c.method}
      </Text>
      {changed && <Text style={[styles.delta, off && { color: THEME.colors.danger }]}>{c.delta! > 0 ? '+' : ''}{c.delta} Ncm</Text>}
      {!!c.visit_date && <Text style={styles.date}>{c.visit_date}</Text>}
      {c.carried_forward && <Text style={styles.date}>carried forward</Text>}
    </View>
  );
}

export default function TorqueComparisonCard({ procedureId, refreshKey = 0 }: { procedureId: string; refreshKey?: number }) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState(false);
  const load = useCallback(async () => {
    setErr(false);
    try { setData((await api.get(`/procedures/${procedureId}/screw-torque/comparison`)).data); } catch { setErr(true); }
  }, [procedureId]);
  // Refetch when opened, and again whenever a torque section saves (refreshKey bumps) while the card is open.
  useEffect(() => { if (open) load(); }, [open, load, refreshKey]);

  const fdis = data ? Array.from(new Set(data.rows.map((r) => r.fdi))) : [];
  const p = data?.prosthesis;
  return (
    <View style={styles.wrap} testID="torque-comparison">
      <TouchableOpacity accessibilityRole="button" style={styles.head} onPress={() => setOpen(!open)} testID="torque-comparison-toggle">
        <Ionicons name="git-compare-outline" size={20} color={THEME.colors.purple} />
        <Text style={styles.title}>Prosthetic Screw Torque Comparison</Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={20} color={THEME.colors.textSecondary} />
      </TouchableOpacity>
      {open && !!data && <TouchableOpacity accessibilityRole="button" onPress={load} style={styles.refresh} testID="torque-comparison-refresh"><Ionicons name="refresh" size={14} color={THEME.colors.purple} /><Text style={styles.refreshText}>Refresh</Text></TouchableOpacity>}
      {open && !data && !err && <ActivityIndicator color={THEME.colors.purple} style={{ margin: 12 }} />}
      {open && err && <TouchableOpacity accessibilityRole="button" onPress={load} testID="torque-comparison-retry"><Text style={styles.err}>Could not load — tap to retry</Text></TouchableOpacity>}
      {open && data && (
        <View>
          <View style={styles.pros}>
            <Text style={styles.prosLine}><Text style={styles.bold}>Final prosthesis: </Text>{p?.final || '—'}</Text>
            {!!p?.provisional_phase2 && <Text style={styles.prosLine}><Text style={styles.bold}>Provisional (Phase 2): </Text>{p.provisional_phase2}</Text>}
            {!!p?.provisional_phase3 && p.provisional_phase3 !== p.provisional_phase2 && (
              <Text style={[styles.prosLine, { color: THEME.colors.warning }]}><Text style={styles.bold}>Provisional (Phase 3): </Text>{p.provisional_phase3}</Text>)}
          </View>
          {data.rows.length === 0 && <Text style={styles.small}>No screw torque has been recorded yet.</Text>}
          {fdis.map((fdi) => {
            const rows = data.rows.filter((r) => r.fdi === fdi);
            return (
              <View key={fdi} style={styles.card} testID={`cmp-card-${fdi}`}>
                <Text accessibilityRole="header" style={styles.cardTitle}>FDI {fdi}{rows[0]?.system ? ` · ${rows[0].system}` : ''}</Text>
                <View>
                    <View style={styles.row}>
                      <View style={styles.jointCol}><Text style={styles.colHead}>Screw joint</Text></View>
                      {COLS.map(([k, l]) => <View key={k} style={styles.cell}><Text style={styles.colHead}>{l}</Text></View>)}
                    </View>
                    {rows.map((r) => (
                      <View key={r.kind} style={styles.row}>
                        <View style={styles.jointCol}><Text style={styles.joint}>{r.label}</Text></View>
                        {COLS.map(([k]) => <CellView key={k} c={r[k] as Cell | undefined} testID={`cmp-${fdi}-${r.kind}-${k}`} />)}
                      </View>
                    ))}
                </View>
              </View>
            );
          })}
          {data.rows.length > 0 && <Text style={styles.small}>{"Amber = changed from the previous phase. Red = outside the manufacturer's recommended torque."}</Text>}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { backgroundColor: THEME.colors.surface, borderRadius: 14, marginHorizontal: 16, marginBottom: 16, padding: 14, borderLeftWidth: 4, borderLeftColor: THEME.colors.purple },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 },
  title: { flex: 1, fontSize: 15, fontWeight: '700', color: THEME.colors.primaryDark },
  err: { color: THEME.colors.danger, fontSize: 13, marginTop: 8 },
  pros: { backgroundColor: THEME.colors.goldLight, borderRadius: 8, padding: 10, marginTop: 8, borderWidth: 1, borderColor: THEME.colors.goldBorder, gap: 4 },
  prosLine: { fontSize: 13, color: THEME.colors.text },
  bold: { fontWeight: '700' },
  small: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 8 },
  card: { borderWidth: 1, borderColor: THEME.colors.borderLight, borderRadius: 10, padding: 10, marginTop: 10, backgroundColor: THEME.colors.surfaceSubtle },
  cardTitle: { fontSize: 14, fontWeight: '800', color: THEME.colors.text, marginBottom: 6 },
  row: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: THEME.colors.borderLight },
  jointCol: { width: 78, paddingVertical: 8, paddingRight: 6, justifyContent: 'center' },
  joint: { fontSize: 12, fontWeight: '600', color: THEME.colors.textBody },
  colHead: { fontSize: 12, fontWeight: '700', color: THEME.colors.textSecondary, textAlign: 'center' },
  cell: { flex: 1, minWidth: 0, paddingVertical: 8, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center', borderRadius: 6 },
  cellChanged: { backgroundColor: THEME.colors.warningLight },
  cellOff: { backgroundColor: THEME.colors.dangerLight },
  refresh: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-end', minHeight: 44, paddingHorizontal: 8 },
  refreshText: { fontSize: 12, color: THEME.colors.purple, fontWeight: '600' },
  val: { fontSize: 13, fontWeight: '700', color: THEME.colors.text },
  delta: { fontSize: 12, fontWeight: '700', color: THEME.colors.warning },
  date: { fontSize: 12, color: THEME.colors.textMuted },
  empty: { fontSize: 13, color: THEME.colors.textMuted },
});
