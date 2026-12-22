/**
 * The three things a list shows when it has no rows (UI/UX plan item 13):
 *   ListSkeleton - still loading
 *   ErrorState   - the load failed, with a way to retry
 *   EmptyState   - it loaded and there is nothing, with the next step
 */
import React, { useEffect, useRef } from 'react';
import { AccessibilityInfo, Animated, StyleSheet, Text, View } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { Ionicons } from '@expo/vector-icons';
import { THEME } from '../constants/theme';

const C = THEME.colors;
type IconName = keyof typeof Ionicons.glyphMap;

function Body({ icon, title, hint, actionLabel, onAction, testID }: {
  icon: IconName; title: string; hint?: string; actionLabel?: string; onAction?: () => void; testID?: string;
}) {
  return (
    <View style={st.box} testID={testID}>
      <Ionicons name={icon} size={44} color={C.textMuted} />
      <Text style={st.title}>{title}</Text>
      {!!hint && <Text style={st.hint}>{hint}</Text>}
      {!!actionLabel && !!onAction && (
        <TouchableOpacity accessibilityRole="button" style={st.btn} onPress={onAction} testID={testID ? `${testID}-action` : undefined}>
          <Text style={st.btnText}>{actionLabel}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

export function EmptyState(p: { icon: IconName; title: string; hint?: string; actionLabel?: string; onAction?: () => void; testID?: string }) {
  return <Body {...p} testID={p.testID || 'list-empty'} />;
}

export function ErrorState({ message, onRetry, testID = 'list-error' }: { message: string; onRetry: () => void; testID?: string }) {
  useEffect(() => { AccessibilityInfo.announceForAccessibility?.(message); }, [message]);
  return <Body icon="cloud-offline-outline" title="Could not load" hint={message} actionLabel="Try again" onAction={onRetry} testID={testID} />;
}

export function ListSkeleton({ rows = 6 }: { rows?: number }) {
  const pulse = useRef(new Animated.Value(0.5)).current;
  useEffect(() => {
    let loop: Animated.CompositeAnimation | null = null;
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled().catch(() => false).then((reduce) => {
      if (reduce || !alive) return;
      loop = Animated.loop(Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: false }),
        Animated.timing(pulse, { toValue: 0.5, duration: 700, useNativeDriver: false }),
      ]));
      loop.start();
    });
    return () => { alive = false; loop?.stop(); };
  }, [pulse]);
  return (
    <View style={st.skeleton} accessible accessibilityRole="progressbar" accessibilityLabel="Loading" testID="list-skeleton">
      {Array.from({ length: rows }, (_, i) => (
        <Animated.View key={i} style={[st.row, { opacity: pulse }]}>
          <View style={st.avatar} />
          <View style={{ flex: 1, gap: 8 }}>
            <View style={[st.bar, { width: '55%' }]} />
            <View style={[st.bar, { width: '80%', height: 10 }]} />
          </View>
        </Animated.View>
      ))}
    </View>
  );
}

const st = StyleSheet.create({
  box: { alignItems: 'center', paddingHorizontal: 32, paddingVertical: 48, gap: 8 },
  title: { fontSize: 16, fontWeight: '700', color: C.text, textAlign: 'center', marginTop: 4 },
  hint: { fontSize: 14, color: C.textSecondary, textAlign: 'center', lineHeight: 20, maxWidth: 420 },
  btn: { marginTop: 8, minHeight: 44, paddingHorizontal: 22, borderRadius: THEME.radii.md, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center' },
  btnText: { fontSize: 14, fontWeight: '700', color: C.textInverse },
  skeleton: { padding: 16, gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: THEME.radii.md, backgroundColor: C.surface, borderWidth: 1, borderColor: C.border },
  avatar: { width: 36, height: 36, borderRadius: 18, backgroundColor: C.border },
  bar: { height: 13, borderRadius: 6, backgroundColor: C.border },
});
