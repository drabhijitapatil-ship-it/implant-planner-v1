/**
 * "What's next" card at the top of the case screen (UI/UX plan item 3).
 * Shows the current phase, the next step, who it is waiting on and, when the
 * viewer can act, a button that takes them to the control on this screen.
 */
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { Ionicons } from '@expo/vector-icons';
import { THEME } from '../../constants/theme';
import type { NextAction } from '../../utils/caseNextAction';

const TONE = {
  action: { bg: THEME.colors.primarySubtle, border: THEME.colors.primary, fg: THEME.colors.primaryDark, icon: 'arrow-forward-circle' },
  waiting: { bg: THEME.colors.warningLight, border: THEME.colors.warning, fg: THEME.colors.warning, icon: 'time-outline' },
  done: { bg: THEME.colors.successLight, border: THEME.colors.success, fg: THEME.colors.teal, icon: 'checkmark-circle' },
  blocked: { bg: THEME.colors.surfaceMuted, border: THEME.colors.textMuted, fg: THEME.colors.textBody, icon: 'close-circle-outline' },
} as const;

export default function NextActionCard({ action, onGo }: { action: NextAction; onGo?: () => void }) {
  const t = TONE[action.tone];
  const showCta = !!onGo && !!action.target && !!action.ctaLabel && (action.mine || action.target === 'revision');
  return (
    <View
      style={[s.card, { backgroundColor: t.bg, borderLeftColor: t.border }]}
      testID="next-action-card"
      // @ts-ignore RNW passes through
      data-testid="next-action-card"
    >
      <View style={s.row}>
        <Ionicons name={t.icon as any} size={22} color={t.fg} style={{ marginTop: 1 }} />
        <View style={{ flex: 1 }}>
          <Text style={[s.eyebrow, { color: t.fg }]}>{action.mine ? 'YOUR NEXT STEP' : "WHAT'S NEXT"} · {action.phaseLabel}</Text>
          <Text style={s.title} accessibilityRole="header" testID="next-action-title">{action.title}</Text>
          {!!action.detail && <Text style={s.detail} numberOfLines={3}>{action.detail}</Text>}
        </View>
      </View>
      {showCta && (
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={action.ctaLabel}
          onPress={onGo}
          style={[s.cta, { backgroundColor: action.tone === 'action' ? THEME.colors.primary : THEME.colors.surface, borderColor: t.border }]}
          testID="next-action-go"
          // @ts-ignore RNW passes through
          data-testid="next-action-go"
        >
          <Text style={[s.ctaText, { color: action.tone === 'action' ? THEME.colors.textInverse : t.fg }]}>{action.ctaLabel}</Text>
          <Ionicons name="arrow-down" size={16} color={action.tone === 'action' ? THEME.colors.textInverse : t.fg} />
        </TouchableOpacity>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    marginHorizontal: 12,
    marginTop: 4,
    marginBottom: 12,
    padding: 14,
    borderRadius: THEME.radii.lg,
    borderLeftWidth: 5,
    ...THEME.shadows.sm,
  },
  row: { flexDirection: 'row', gap: 10 },
  eyebrow: { fontSize: 12, fontWeight: '700', letterSpacing: 0.3 },
  title: { fontSize: 17, fontWeight: '700', color: THEME.colors.text, marginTop: 3 },
  detail: { fontSize: 14, color: THEME.colors.textSecondary, marginTop: 4, lineHeight: 20 },
  cta: {
    marginTop: 12,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    minHeight: 44,
    borderRadius: THEME.radii.full,
    borderWidth: 1,
  },
  ctaText: { fontSize: 15, fontWeight: '700' },
});
