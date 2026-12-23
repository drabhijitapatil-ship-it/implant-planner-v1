import { term } from '@/utils/clinic';
import { THEME } from '@/constants/theme';
import React, { useEffect, useState, useCallback } from 'react';
import { View, Text, StyleSheet, ActivityIndicator } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { Ionicons } from '@expo/vector-icons';
import { formatDistanceToNow, format } from 'date-fns';
import api from '../utils/api';

type ActivityEntry = {
  procedure_id: string;
  patient_name?: string;
  patient_id?: string;
  implant_procedure_type?: string;
  field: string;
  old_value: any;
  new_value: any;
  edited_by: string;
  edited_by_role?: string;
  edited_at: string;
};

function fmt(v: any): string {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (Array.isArray(v)) return v.join(', ') || '—';
  if (typeof v === 'object') return '(updated)';
  return String(v);
}

function prettyField(field: string): string {
  return field
    .replace(/^phase2_data\./, 'Phase 2 · ')
    .replace(/^phase3_data\./, 'Phase 3 · ')
    .replace(/^phase4_step1_data\./, 'Phase 4 · ')
    .replace(/^medical_assessment\./, 'Medical · ')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

// "Recent" = the last 30 days, at most 20 rows; collapsed shows `limit`.
const MAX_ROWS = 20;
const WINDOW_DAYS = 30;

export function RecentActivityWidget({ router, limit = 5, studentId }: { router: any; limit?: number; studentId?: string }) {
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<ActivityEntry[]>([]);
  const [expanded, setExpanded] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setExpanded(false);
    try {
      const params = new URLSearchParams({ limit: String(MAX_ROWS), skip: '0' });
      if (studentId) params.set('student_id', studentId);
      const res = await api.get(`/procedures/recent-activity?${params.toString()}`);
      const since = Date.now() - WINDOW_DAYS * 24 * 60 * 60 * 1000;
      setItems((res.data.activities || []).filter((a: ActivityEntry) => {
        if (typeof a.new_value === 'object' && a.new_value !== null) return false;
        const t = new Date(a.edited_at).getTime();
        return !isNaN(t) && t >= since;
      }));
    } catch (e) {
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [studentId]);

  useEffect(() => { load(); }, [load]);

  const shown = expanded ? items : items.slice(0, limit);
  const canToggle = items.length > limit;

  return (
    <View style={styles.section} data-testid="recent-activity-widget">
      <View style={styles.header}>
        <Ionicons name="pulse" size={16} color={THEME.colors.primary} />
        <Text style={styles.title}>Recent Activity</Text>
        <View style={{ flex: 1 }} />
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Refresh" onPress={load} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} data-testid="recent-activity-refresh">
          <Ionicons name="refresh" size={16} color={THEME.colors.textMuted} />
        </TouchableOpacity>
      </View>

      <View style={styles.card}>
        {loading ? (
          <View style={styles.emptyState}>
            <ActivityIndicator size="small" color={THEME.colors.primary} />
          </View>
        ) : items.length === 0 ? (
          <View style={styles.emptyState}>
            <Ionicons name="time-outline" size={28} color={THEME.colors.borderStrong} />
            <Text style={styles.emptyText}>No edits in the last 30 days.</Text>
            <Text style={styles.emptySubtext}>When you or your team edit any case, recent changes will appear here.</Text>
          </View>
        ) : (
          shown.map((a, idx) => {
            const who = a.edited_by;
            const roleShort = a.edited_by_role === 'implant_incharge' ? term('In-Charge')
              : a.edited_by_role === 'supervisor' ? term('Supervisor')
              : a.edited_by_role === 'student' ? term('Student') : '';
            let when = '';
            try { when = formatDistanceToNow(new Date(a.edited_at), { addSuffix: true }); }
            catch { when = format(new Date(a.edited_at), 'MMM dd, hh:mm a'); }
            const patient = a.patient_name || a.patient_id || 'Case';
            return (
              <TouchableOpacity accessibilityRole="button"
                key={`${a.procedure_id}-${idx}`}
                style={[styles.row, idx === shown.length - 1 && { borderBottomWidth: 0 }]}
                onPress={() => router.push(`/procedures/${a.procedure_id}`)}
                activeOpacity={0.7}
                data-testid={`recent-activity-row-${idx}`}
              >
                <View style={styles.dot} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowTitle} numberOfLines={1}>
                    {prettyField(a.field)}
                    <Text style={styles.rowPatient}>  ·  {patient}</Text>
                  </Text>
                  <View style={styles.diffRow}>
                    <Text style={styles.oldVal} numberOfLines={1}>{fmt(a.old_value)}</Text>
                    <Ionicons name="arrow-forward" size={10} color={THEME.colors.textSecondary} />
                    <Text style={styles.newVal} numberOfLines={1}>{fmt(a.new_value)}</Text>
                  </View>
                  <Text style={styles.rowMeta} numberOfLines={1}>
                    {who}{roleShort ? ` · ${roleShort}` : ''}  ·  {when}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color={THEME.colors.iconMuted} />
              </TouchableOpacity>
            );
          })
        )}
        {!loading && canToggle && (
          <TouchableOpacity accessibilityRole="button"
            style={styles.showMoreBtn}
            onPress={() => setExpanded(e => !e)}
            data-testid={expanded ? 'recent-activity-collapse' : 'recent-activity-expand'}
          >
            <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={14} color={THEME.colors.primary} />
            <Text style={styles.showMoreText}>{expanded ? 'Collapse' : `Expand (${items.length})`}</Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { paddingHorizontal: 16, marginTop: 20 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 10 },
  title: { fontSize: 16, fontWeight: '700', color: THEME.colors.textBody },
  card: {
    backgroundColor: THEME.colors.surface,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 4,
    shadowColor: THEME.colors.black,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  emptyState: { alignItems: 'center', paddingVertical: 22, gap: 4 },
  emptyText: { fontSize: 13, color: THEME.colors.textMuted, fontWeight: '600', marginTop: 4 },
  emptySubtext: { fontSize: 12, color: THEME.colors.textMuted, textAlign: 'center', paddingHorizontal: 16 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.borderLight,
    gap: 10,
  },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: THEME.colors.primary, marginTop: 4 },
  rowTitle: { fontSize: 13, fontWeight: '700', color: THEME.colors.primaryDark },
  rowPatient: { fontSize: 12, fontWeight: '500', color: THEME.colors.textMuted },
  diffRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  oldVal: { fontSize: 12, color: THEME.colors.textMuted, textDecorationLine: 'line-through', maxWidth: '42%' },
  newVal: { fontSize: 12, color: THEME.colors.success, fontWeight: '600', maxWidth: '42%' },
  rowMeta: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 2 },
  showMoreBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: 6, paddingVertical: 10, marginTop: 6, marginBottom: 4,
    borderRadius: 10, backgroundColor: THEME.colors.primaryLight,
    borderWidth: 1, borderColor: THEME.colors.primaryBorder,
  },
  showMoreText: { fontSize: 12, fontWeight: '700', color: THEME.colors.primary, letterSpacing: 0.2 },
});
