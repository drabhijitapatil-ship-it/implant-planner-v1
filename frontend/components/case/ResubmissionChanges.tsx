/**
 * "Changed since the last submission" (UI/UX plan item 8). Shown on the
 * approval card when a phase comes back after it was returned. Lists each
 * changed field with its previous and new value.
 */
import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { Ionicons } from '@expo/vector-icons';
import api from '../../utils/api';
import { THEME } from '../../constants/theme';

type Change = { field: string; label: string; before: string; after: string };

export default function ResubmissionChanges({ procedureId, status }: { procedureId: string; status: string }) {
  const [data, setData] = useState<{ has_previous: boolean; changes: Change[]; previous_at?: string; truncated?: boolean } | null>(null);
  const [open, setOpen] = useState(true);
  const [all, setAll] = useState(false);

  useEffect(() => {
    let alive = true;
    setData(null);
    api.get(`/procedures/${procedureId}/submission-changes`)
      .then((r) => { if (alive) setData(r.data); })
      .catch(() => { if (alive) setData(null); });
    return () => { alive = false; };
  }, [procedureId, status]);

  if (!data || !data.has_previous) return null;
  const n = data.changes.length;
  const shown = all ? data.changes : data.changes.slice(0, 8);
  const when = data.previous_at ? new Date(data.previous_at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '';

  return (
    <View style={s.box} testID="resubmission-changes"
      // @ts-ignore RNW passes through
      data-testid="resubmission-changes">
      <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={s.head}>
        <Ionicons name="git-compare-outline" size={18} color={THEME.colors.primaryDark} />
        <Text style={s.title} accessibilityRole="header">
          {n === 0 ? 'Resubmitted with no changes' : `${n}${data.truncated ? '+' : ''} ${n === 1 ? 'change' : 'changes'} since the last submission${when ? ` (${when})` : ''}`}
        </Text>
        {n > 0 && <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={THEME.colors.textSecondary} />}
      </TouchableOpacity>
      {open && n > 0 && (
        <View style={{ marginTop: 8, gap: 8 }}>
          {shown.map((c) => (
            <View key={c.field} style={s.row} accessible accessibilityLabel={`${c.label}: was ${c.before}, now ${c.after}`}>
              <Text style={s.label}>{c.label}</Text>
              <View style={s.vals}>
                <Text style={s.before} numberOfLines={3}>{c.before}</Text>
                <Ionicons name="arrow-forward" size={14} color={THEME.colors.textMuted} />
                <Text style={s.after} numberOfLines={3}>{c.after}</Text>
              </View>
            </View>
          ))}
          {n > 8 && (
            <TouchableOpacity accessibilityRole="button" onPress={() => setAll(!all)} style={{ minHeight: 36, justifyContent: 'center' }}>
              <Text style={s.more}>{all ? 'Show fewer' : `Show all ${n} changes`}</Text>
            </TouchableOpacity>
          )}
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  box: { backgroundColor: THEME.colors.primarySubtle, borderRadius: THEME.radii.md, padding: 12, marginBottom: 14, borderWidth: 1, borderColor: THEME.colors.primaryMuted },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 32 },
  title: { flex: 1, fontSize: 14, fontWeight: '700', color: THEME.colors.primaryDark },
  row: { backgroundColor: THEME.colors.surface, borderRadius: THEME.radii.sm, padding: 10, borderWidth: 1, borderColor: THEME.colors.border },
  label: { fontSize: 13, fontWeight: '700', color: THEME.colors.text },
  vals: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  before: { flex: 1, fontSize: 13, color: THEME.colors.danger, textDecorationLine: 'line-through' },
  after: { flex: 1, fontSize: 13, color: THEME.colors.teal, fontWeight: '600' },
  more: { fontSize: 14, fontWeight: '700', color: THEME.colors.primary },
});
