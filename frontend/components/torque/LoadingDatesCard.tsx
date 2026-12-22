/** §6.11 / BR-32 — loading date per implant, always with what it was loaded with, plus the final loading date. */
import { THEME } from '@/constants/theme';
import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import api from '../../utils/api';

interface Row { fdi: string; loading_date: string | null; loaded_with: string | null; label: string | null; final_loading_date: string | null }

const fmt = (d?: string | null) => {
  if (!d) return '';
  const t = new Date(`${String(d).slice(0, 10)}T00:00:00`);
  return isNaN(t.getTime()) ? String(d) : t.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};

export default function LoadingDatesCard({ procedureId, refreshKey, style }: { procedureId: string; refreshKey?: number; style?: any }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  useEffect(() => {
    let alive = true;
    api.get(`/procedures/${procedureId}/loading-dates`)
      .then((r) => { if (alive) setRows(r.data.implants || []); })
      .catch(() => { if (alive) setRows(null); });
    return () => { alive = false; };
  }, [procedureId, refreshKey]);

  const shown = (rows || []).filter((r) => r.loading_date && r.label);
  if (!shown.length) return null;
  return (
    <View style={[s.wrap, style]} testID="loading-dates-card">
      <View style={s.head}>
        <Ionicons name="calendar-outline" size={18} color={THEME.colors.success} />
        <Text style={s.title}>Loading dates</Text>
      </View>
      {shown.map((r) => (
        <View key={r.fdi} style={s.row} testID={`loading-${r.fdi}`}>
          <Text style={s.fdi}>FDI {r.fdi}</Text>
          <View style={{ flex: 1 }}>
            <Text style={s.line}>{r.label} · {fmt(r.loading_date)}</Text>
            {!!r.final_loading_date && <Text style={s.line}>Final loading · {fmt(r.final_loading_date)}</Text>}
          </View>
        </View>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { backgroundColor: THEME.colors.successLight, borderRadius: 12, borderWidth: 1, borderColor: THEME.colors.successBorder, padding: 12, marginHorizontal: 12, marginTop: 8 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 },
  title: { fontSize: 14, fontWeight: '700', color: THEME.colors.successDark },
  row: { flexDirection: 'row', gap: 10, paddingVertical: 5, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: THEME.colors.successBorder },
  fdi: { fontSize: 13, fontWeight: '700', color: THEME.colors.success, width: 64 },
  line: { fontSize: 13, color: THEME.colors.text },
});
