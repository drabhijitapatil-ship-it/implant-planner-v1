/** §6.8 — supervisor release list: every torque warning in a phase with its reason. Faculty only; never blocks approval. */
import { THEME } from '@/constants/theme';
import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import api from '../../utils/api';
import { useAuth } from '../../contexts/AuthContext';

const FACULTY = ['supervisor', 'implant_incharge', 'administrator'];
const DEV: Record<string, string> = { below: 'below recommendation', above: 'above recommendation', not_assessed: 'no manufacturer value', none: 'within recommendation' };
const METHOD: Record<string, string> = { hand_tightened: 'Hand-tightened', not_recorded: 'Not recorded' };

export default function TorqueWarningsCard({ procedureId, context, refreshKey, style }: { procedureId: string; context: string; refreshKey?: number; style?: any }) {
  const { user } = useAuth();
  const faculty = !!user && (FACULTY.includes(String(user.role)) || !!(user as any).is_admin);
  const [data, setData] = useState<{ warnings: any[]; not_recorded: any[] } | null>(null);

  useEffect(() => {
    if (!faculty) return;
    let alive = true;
    api.get(`/procedures/${procedureId}/screw-torque/warnings`, { params: { context } })
      .then((r) => { if (alive) setData(r.data); })
      .catch(() => { if (alive) setData(null); });
    return () => { alive = false; };
  }, [procedureId, context, refreshKey, faculty]);

  if (!faculty || !data || (!data.warnings.length && !data.not_recorded.length)) return null;
  return (
    <View style={[s.wrap, style]} testID={`torque-warnings-${context}`}>
      <View style={s.head}>
        <Ionicons name="alert-circle-outline" size={18} color={THEME.colors.warning} />
        <Text style={s.title}>Screw torque warnings ({data.warnings.length + data.not_recorded.length})</Text>
      </View>
      <Text style={s.sub}>For your review before approval. These never block approval.</Text>
      {data.warnings.map((w, i) => (
        <View key={`w${i}`} style={s.row}>
          <Text style={s.main}>
            FDI {w.fdi} – {w.joint}: {w.applied_ncm != null ? `${w.applied_ncm} Ncm` : METHOD[w.method] || w.method}
            {w.deviation && w.deviation !== 'none' ? ` · ${DEV[w.deviation] || w.deviation}` : ''}
            {w.exceeds_insertion_torque ? ' · exceeds insertion torque' : ''}
          </Text>
          {!!w.reason && <Text style={s.reason}>Reason: {w.reason}{w.note ? ` — ${w.note}` : ''}{w.pending_final_torque ? ' · bring to full torque later' : ''}</Text>}
        </View>
      ))}
      {data.not_recorded.length > 0 && (
        <View style={s.row} testID="torque-not-recorded">
          <Text style={s.main}>{data.not_recorded.length === 1 ? '1 torque not recorded' : `${data.not_recorded.length} torques not recorded`}</Text>
          <Text style={s.reason}>{Array.from(new Set(data.not_recorded.map((b) => b.joint))).map((j) => `${j}: ${data.not_recorded.filter((b) => b.joint === j).map((b) => b.fdi).join(', ')}`).join('\n')}</Text>
        </View>)}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { backgroundColor: THEME.colors.goldLight, borderRadius: 12, borderWidth: 1, borderColor: THEME.colors.warningBorder, padding: 12, marginHorizontal: 12, marginTop: 8 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: { fontSize: 14, fontWeight: '700', color: THEME.colors.warning, flex: 1 },
  sub: { fontSize: 12, color: THEME.colors.brown, marginTop: 2, marginBottom: 4 },
  row: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: THEME.colors.warningBorder, paddingVertical: 6 },
  main: { fontSize: 13, color: THEME.colors.text, fontWeight: '600' },
  reason: { fontSize: 12, color: THEME.colors.brown, marginTop: 2 },
});
