/**
 * Renders toasts from utils/toast.ts (UI/UX plan item 5). Mounted in the root
 * layout and again inside every <Modal>, because a native modal covers the
 * root layout; both read the same store. Toasts sit above the tab bar and can
 * be dismissed with a tap; the store announces them to screen readers once.
 */
import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, Animated } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { subscribeToasts, dismissToast, ToastItem } from '../utils/toast';
import { THEME } from '../constants/theme';

const STYLE = {
  success: { bg: THEME.colors.teal, icon: 'checkmark-circle' },
  error: { bg: THEME.colors.dangerDark, icon: 'alert-circle' },
  warning: { bg: THEME.colors.warning, icon: 'warning' },
  info: { bg: THEME.colors.surfaceDark, icon: 'information-circle' },
} as const;

function Toast({ item }: { item: ToastItem }) {
  const fade = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(fade, { toValue: 1, duration: 180, useNativeDriver: true }).start();
    const t = setTimeout(() => dismissToast(item.id), item.durationMs);
    return () => clearTimeout(t);
  }, [item.id]);
  const st = STYLE[item.kind];
  return (
    <Animated.View style={{ opacity: fade, transform: [{ translateY: fade.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }] }}>
      <TouchableOpacity
        accessibilityRole="alert"
        accessibilityLabel={[item.title, item.message].filter(Boolean).join('. ')}
        accessibilityHint="Tap to dismiss"
        onPress={() => dismissToast(item.id)}
        activeOpacity={0.9}
        style={[s.toast, { backgroundColor: st.bg }]}
        testID={`toast-${item.kind}`}
        // @ts-ignore RNW passes through
        data-testid={`toast-${item.kind}`}
      >
        <Ionicons name={st.icon as any} size={20} color={THEME.colors.textInverse} style={{ marginTop: 1 }} />
        <View style={{ flex: 1 }}>
          {!!item.title && <Text style={s.title}>{item.title}</Text>}
          {!!item.message && <Text style={s.message}>{item.message}</Text>}
        </View>
        <Ionicons name="close" size={18} color="rgba(255,255,255,0.8)" />
      </TouchableOpacity>
    </Animated.View>
  );
}

export default function ToastHost() {
  const [items, setItems] = useState<ToastItem[]>([]);
  const insets = useSafeAreaInsets();
  useEffect(() => subscribeToasts(setItems), []);
  if (!items.length) return null;
  return (
    <View pointerEvents="box-none" style={[s.host, { bottom: insets.bottom + 90 }]} testID="toast-host">
      {items.map((t) => <Toast key={t.id} item={t} />)}
    </View>
  );
}

const s = StyleSheet.create({
  host: { position: 'absolute', left: 12, right: 12, zIndex: 10000, elevation: 30, gap: 8, alignItems: 'stretch' },
  toast: {
    flexDirection: 'row', gap: 10, alignItems: 'flex-start',
    paddingHorizontal: 14, paddingVertical: 12, borderRadius: THEME.radii.md,
    maxWidth: 560, alignSelf: 'center', width: '100%',
    ...THEME.shadows.lg,
  },
  title: { color: THEME.colors.textInverse, fontSize: 15, fontWeight: '700' },
  message: { color: THEME.colors.borderStrong, fontSize: 14, marginTop: 2, lineHeight: 19 },
});
