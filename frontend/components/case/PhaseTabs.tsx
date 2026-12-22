/**
 * Phase tabs under the case-screen header (UI/UX plan item 3): one tab per
 * phase. Done phases show a tick, the current phase is highlighted, and later
 * phases are disabled. Tapping a tab opens that phase's section and scrolls to it.
 */
import React from 'react';
import { ScrollView, Text, View, StyleSheet } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { Ionicons } from '@expo/vector-icons';
import { THEME } from '../../constants/theme';

const TABS: { n: number; label: string }[] = [
  { n: 1, label: 'Planning' },
  { n: 2, label: 'Surgery' },
  { n: 3, label: 'Healing' },
  { n: 4, label: 'Prosthetic' },
  { n: 5, label: 'Follow-up' },
];

export default function PhaseTabs({
  current,
  completed,
  onSelect,
}: {
  current: number | null; // phase the case is in now
  completed: boolean; // whole treatment completed
  onSelect: (phase: number) => void;
}) {
  const cur = completed ? 5 : current ?? 0;
  return (
    <View style={s.bar} testID="phase-tabs" accessibilityRole="tablist">
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.row}>
        {TABS.map(({ n, label }) => {
          const done = n < cur || (completed && n < 5);
          const isCur = n === cur;
          const disabled = n > cur;
          return (
            <TouchableOpacity
              key={n}
              accessibilityRole="tab"
              accessibilityLabel={`Phase ${n}, ${label}${done ? ', done' : isCur ? ', current' : ', not started'}`}
              accessibilityState={{ selected: isCur, disabled }}
              aria-selected={isCur}
              disabled={disabled}
              onPress={() => onSelect(n)}
              style={[s.tab, isCur && s.tabCur, done && s.tabDone, disabled && s.tabOff]}
              testID={`phase-tab-${n}`}
              // @ts-ignore RNW passes through
              data-testid={`phase-tab-${n}`}
            >
              {done ? (
                <Ionicons name="checkmark-circle" size={16} color={THEME.colors.success} />
              ) : (
                <Text style={[s.num, isCur && s.numCur, disabled && s.textOff]}>{n}</Text>
              )}
              <Text style={[s.label, isCur && s.labelCur, disabled && s.textOff]}>{label}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  bar: { backgroundColor: THEME.colors.surface, borderBottomWidth: 1, borderBottomColor: THEME.colors.border },
  row: { paddingHorizontal: 10, paddingVertical: 6, gap: 6 },
  tab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    minHeight: 36,
    borderRadius: THEME.radii.full,
    borderWidth: 1,
    borderColor: THEME.colors.border,
    backgroundColor: THEME.colors.surface,
  },
  tabCur: { backgroundColor: THEME.colors.primary, borderColor: THEME.colors.primary },
  tabDone: { backgroundColor: THEME.colors.successLight, borderColor: THEME.colors.successBorder },
  tabOff: { backgroundColor: THEME.colors.surfaceSubtle },
  num: { fontSize: 13, fontWeight: '800', color: THEME.colors.textSecondary },
  numCur: { color: THEME.colors.textInverse },
  label: { fontSize: 13, fontWeight: '600', color: THEME.colors.text },
  labelCur: { color: THEME.colors.textInverse },
  textOff: { color: THEME.colors.textMuted },
});
