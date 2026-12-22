/**
 * "Before you can submit" checklist (UI/UX plan item 9). Sits above a phase
 * form's Submit button and lists what is still missing, grouped by section,
 * using the same checks the form runs when Submit is pressed. Each section
 * with an `onGo` handler has a "Go" link that takes the student there.
 */
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { Ionicons } from '@expo/vector-icons';
import { THEME } from '../constants/theme';

export type MissingGroup = { section: string; items: string[]; onGo?: () => void };

export function countMissing(groups: MissingGroup[]): number {
  return groups.reduce((n, g) => n + g.items.length, 0);
}

export default function MissingItemsPanel({ groups, title, nextOnly = false, testID = 'missing-items-panel' }: {
  groups: MissingGroup[];
  title?: string;
  /** The form only knows its next problem (it checks one at a time). */
  nextOnly?: boolean;
  testID?: string;
}) {
  const live = groups.filter((g) => g.items.length > 0);
  const n = countMissing(live);
  if (n === 0) {
    return (
      <View style={[s.box, s.ok]} testID={testID} accessibilityLiveRegion="polite"
        // @ts-ignore RNW passes through
        data-testid={testID}>
        <Ionicons name="checkmark-circle" size={20} color={THEME.colors.success} />
        <Text style={s.okText}>Everything required is filled in. You can submit.</Text>
      </View>
    );
  }
  return (
    <View style={s.box} testID={testID} accessibilityLiveRegion="polite"
      // @ts-ignore RNW passes through
      data-testid={testID}>
      <View style={s.head}>
        <Ionicons name="list-outline" size={20} color={THEME.colors.warning} />
        <Text style={s.title} accessibilityRole="header">
          {title || (nextOnly ? 'Next item to complete before you can submit' : `Before you can submit: ${n} ${n === 1 ? 'item' : 'items'} missing`)}
        </Text>
      </View>
      {live.map((g) => (
        <View key={g.section} style={s.group}>
          <View style={s.groupHead}>
            <Text style={s.section}>{g.section}</Text>
            {g.onGo && (
              <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Go to ${g.section}`} onPress={g.onGo} style={s.go}
                testID={`missing-go-${g.section.replace(/\W+/g, '-').toLowerCase()}`}>
                <Text style={s.goText}>Go</Text>
                <Ionicons name="arrow-forward" size={14} color={THEME.colors.primary} />
              </TouchableOpacity>
            )}
          </View>
          {g.items.slice(0, 6).map((it, i) => (
            <View key={i} style={s.itemRow}>
              <View style={s.dot} />
              <Text style={s.item}>{it}</Text>
            </View>
          ))}
          {g.items.length > 6 && <Text style={s.more}>…and {g.items.length - 6} more</Text>}
        </View>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  box: { backgroundColor: THEME.colors.warningLight, borderColor: THEME.colors.warning, borderWidth: 1, borderRadius: THEME.radii.md, padding: 12, marginBottom: 14, gap: 8 },
  ok: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: THEME.colors.successLight, borderColor: THEME.colors.successBorder },
  okText: { flex: 1, fontSize: 14, fontWeight: '600', color: THEME.colors.teal },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { flex: 1, fontSize: 15, fontWeight: '700', color: THEME.colors.warning },
  group: { backgroundColor: THEME.colors.surface, borderRadius: THEME.radii.sm, padding: 10, borderWidth: 1, borderColor: THEME.colors.goldBorder },
  groupHead: { flexDirection: 'row', alignItems: 'center' },
  section: { flex: 1, fontSize: 14, fontWeight: '700', color: THEME.colors.text },
  go: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 36, paddingHorizontal: 10 },
  goText: { fontSize: 14, fontWeight: '700', color: THEME.colors.primary },
  itemRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginTop: 4 },
  dot: { width: 5, height: 5, borderRadius: 3, backgroundColor: THEME.colors.warning, marginTop: 7 },
  item: { flex: 1, fontSize: 13, color: THEME.colors.textSecondary, lineHeight: 18 },
  more: { fontSize: 13, color: THEME.colors.textSecondary, marginTop: 4, fontStyle: 'italic' },
});
