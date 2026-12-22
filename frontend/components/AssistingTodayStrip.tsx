import { THEME } from '@/constants/theme';
import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { format } from 'date-fns';
import api from '../utils/api';

/**
 * iter-Jun-2026: Dashboard strip for Postgraduate Students — "Assisting soon".
 * Lists cases where the signed-in user is the named assistant and the
 * procedure is scheduled today or within the next 7 days. Auto-hides when
 * empty. Tapping a row opens the read-only case view.
 */
export default function AssistingTodayStrip() {
  const router = useRouter();
  const [items, setItems] = useState<any[]>([]);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      (async () => {
        try {
          const res = await api.get('/procedures', { params: { scope: 'assisted' } });
          const today = new Date(); today.setHours(0, 0, 0, 0);
          const horizon = new Date(today); horizon.setDate(horizon.getDate() + 7);
          const upcoming = (Array.isArray(res.data) ? res.data : [])
            .filter((p: any) => {
              if (!p.procedure_date || p.status === 'completed' || String(p.status).startsWith('rejected')) return false;
              const d = new Date(`${p.procedure_date}T00:00:00`);
              return !isNaN(d.getTime()) && d >= today && d <= horizon;
            })
            .sort((a: any, b: any) => String(a.procedure_date).localeCompare(String(b.procedure_date)));
          if (alive) setItems(upcoming);
        } catch {
          if (alive) setItems([]);
        }
      })();
      return () => { alive = false; };
    }, [])
  );

  if (items.length === 0) return null;
  const todayStr = format(new Date(), 'yyyy-MM-dd');

  return (
    <View style={styles.wrap} testID="assisting-strip" data-testid="assisting-strip">
      <View style={styles.header}>
        <Ionicons name="people" size={18} color={THEME.colors.purple} />
        <Text style={styles.title}>Assisting soon</Text>
        <TouchableOpacity accessibilityRole="button" onPress={() => router.push('/(tabs)/procedures?filter=assisted')} testID="assisting-see-all">
          <Text style={styles.link}>See all</Text>
        </TouchableOpacity>
      </View>
      {items.slice(0, 3).map((p) => {
        const isToday = p.procedure_date === todayStr;
        return (
          <TouchableOpacity accessibilityRole="button"
            key={p.id}
            style={styles.row}
            onPress={() => router.push(`/procedures/${p.id}`)}
            testID={`assisting-row-${p.id}`}
            data-testid={`assisting-row-${p.id}`}
          >
            <View style={[styles.dateChip, isToday && styles.dateChipToday]}>
              <Text style={[styles.dateTxt, isToday && { color: THEME.colors.textInverse }]}>
                {isToday ? 'Today' : format(new Date(`${p.procedure_date}T00:00:00`), 'EEE d MMM')}
              </Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.patient} numberOfLines={1}>{p.patient_name}</Text>
              <Text style={styles.meta} numberOfLines={1}>
                {p.procedure_time || '—'} · {p.implant_procedure_type || 'Implant case'} · with {p.student_name || p.created_by_name || 'colleague'}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={THEME.colors.iconMuted} />
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginHorizontal: 16, marginTop: 12, borderRadius: 14, padding: 14,
    backgroundColor: THEME.colors.purpleLight, borderWidth: 1, borderColor: THEME.colors.purpleBorder,
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  title: { flex: 1, fontSize: 15, fontWeight: '700', color: THEME.colors.purple },
  link: { fontSize: 13, fontWeight: '600', color: THEME.colors.purple },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    backgroundColor: THEME.colors.surface, borderRadius: 10, padding: 10, marginTop: 6, minHeight: 52,
  },
  dateChip: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, backgroundColor: THEME.colors.purpleLight, minWidth: 62, alignItems: 'center' },
  dateChipToday: { backgroundColor: THEME.colors.purple },
  dateTxt: { fontSize: 12, fontWeight: '700', color: THEME.colors.purple },
  patient: { fontSize: 14, fontWeight: '600', color: THEME.colors.text },
  meta: { fontSize: 12, color: THEME.colors.textSecondary, marginTop: 2 },
});
