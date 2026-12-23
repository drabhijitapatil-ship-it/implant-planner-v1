/**
 * Three role tiles connected by pulsing double-chevron arrows. The active tile
 * (the user's own role) gets a soft pulsing glow ring. Reused inside the
 * help-workflow screen to keep onboarding and help in visual sync.
 */
import { isClinic } from '@/utils/clinic';
import { THEME } from '@/constants/theme';
import React, { useEffect } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Animated, {
  type SharedValue, useSharedValue, useAnimatedStyle, withDelay, withTiming, withRepeat, withSequence,
} from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import PulsingDoubleArrow from './PulsingDoubleArrow';

type Active = 'student' | 'supervisor' | 'incharge' | 'none';

const TILES: { key: Active; icon: keyof typeof Ionicons.glyphMap; label: string; tint: string }[] = [
  { key: 'student',    icon: 'person-outline',           label: 'Student',          tint: THEME.colors.primary },
  { key: 'supervisor', icon: 'people-outline',           label: 'Supervisor',       tint: THEME.colors.warning },
  { key: 'incharge',   icon: 'shield-checkmark-outline', label: 'Implant\nIn-Charge', tint: THEME.colors.success },
];

// In a clinic the treating dentist submits and the Chief Dentist approves.
const CLINIC_TILES: typeof TILES = [
  { ...TILES[1], label: 'Dentist' },
  { ...TILES[2], label: 'Chief\nDentist' },
];

// Its own component: colleges show three tiles and clinics two, and a hook may
// not run a different number of times when the account finishes loading.
function GlowRing({ glow, active, tint }: { glow: SharedValue<number>; active: boolean; tint: string }) {
  const ringStyle = useAnimatedStyle(() => ({
    opacity: active ? 0.35 + glow.value * 0.5 : 0,
    transform: [{ scale: 1 + glow.value * 0.08 }],
  }), [active]);
  return <Animated.View style={[styles.glowRing, { borderColor: tint }, ringStyle]} />;
}

export default function ApprovalGateDiagram({ active }: { active: Active }) {
  const tiles = isClinic() ? CLINIC_TILES : TILES;
  const glow = useSharedValue(0);

  useEffect(() => {
    glow.value = withDelay(
      400,
      withRepeat(
        withSequence(
          withTiming(1, { duration: 900 }),
          withTiming(0.4, { duration: 900 }),
        ),
        -1,
        true,
      ),
    );
  }, []);

  return (
    <View style={styles.wrap} testID="approval-gate-diagram">
      <View style={styles.row}>
        {tiles.map((t, i) => {
          const isActive = t.key === active;
          return (
            <React.Fragment key={t.key}>
              <View style={styles.tileCol}>
                <View style={styles.tileWrap}>
                  <GlowRing glow={glow} active={isActive} tint={t.tint} />
                  <View style={[styles.tile, { borderColor: t.tint }]}>
                    <Ionicons name={t.icon} size={28} color={t.tint} />
                  </View>
                </View>
                <Text style={[styles.tileLabel, isActive && { color: t.tint, fontWeight: '800' }]}>
                  {t.label}
                </Text>
                {isActive && <Text style={styles.youAre}>That's you</Text>}
              </View>
              {i < tiles.length - 1 && (
                <PulsingDoubleArrow
                  color={THEME.colors.textMuted}
                  size={16}
                  delayMs={300 + i * 220}
                  style={styles.arrowGap}
                />
              )}
            </React.Fragment>
          );
        })}
      </View>
      <View style={styles.checkLine}>
        <Ionicons name="checkmark-circle" size={18} color={THEME.colors.success} />
        <Text style={styles.checkText}>Phase approved</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingVertical: 24, alignItems: 'center', width: '100%' },
  row: {
    flexDirection: 'row', alignItems: 'flex-start',
    justifyContent: 'space-between', width: '100%', maxWidth: 480,
  },
  tileCol: { alignItems: 'center', width: 84 },
  tileWrap: { width: 72, height: 72, alignItems: 'center', justifyContent: 'center' },
  tile: {
    width: 64, height: 64, borderRadius: 18, borderWidth: 2, backgroundColor: THEME.colors.surface,
    alignItems: 'center', justifyContent: 'center',
  },
  glowRing: {
    position: 'absolute', width: 76, height: 76, borderRadius: 22, borderWidth: 3,
  },
  tileLabel: { marginTop: 10, fontSize: 12, color: THEME.colors.textBody, textAlign: 'center', lineHeight: 15, fontWeight: '600' },
  youAre: { marginTop: 2, fontSize: 12, color: THEME.colors.primary, fontWeight: '700' },
  arrowGap: {
    flex: 1,
    justifyContent: 'center',
    height: 72,                  // match tileWrap height for vertical alignment with icon centre
    paddingHorizontal: 2,
  },
  checkLine: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 22 },
  checkText: { fontSize: 13, color: THEME.colors.successDark, fontWeight: '700' },
});
