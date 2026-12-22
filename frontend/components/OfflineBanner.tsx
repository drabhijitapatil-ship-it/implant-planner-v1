/**
 * App-wide connection banner (UI/UX plan item 4): a red strip while offline,
 * then a green "Back online" strip for a few seconds after the connection
 * returns. Announced to screen readers when it changes.
 */
import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, AccessibilityInfo } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useOnline } from '../utils/connectivity';
import { THEME } from '../constants/theme';

export default function OfflineBanner() {
  const online = useOnline();
  const insets = useSafeAreaInsets();
  const [backOnline, setBackOnline] = useState(false);
  const wasOffline = useRef(false);

  useEffect(() => {
    if (!online) {
      wasOffline.current = true;
      setBackOnline(false);
      AccessibilityInfo.announceForAccessibility?.("You're offline. Entries are kept on this device.");
      return;
    }
    if (wasOffline.current) {
      wasOffline.current = false;
      setBackOnline(true);
      AccessibilityInfo.announceForAccessibility?.('Back online.');
      const t = setTimeout(() => setBackOnline(false), 3500);
      return () => clearTimeout(t);
    }
  }, [online]);

  if (online && !backOnline) return null;
  return (
    <View
      pointerEvents="none"
      style={[s.bar, { paddingTop: insets.top + 4, backgroundColor: online ? THEME.colors.success : THEME.colors.dangerDark }]}
      accessibilityLiveRegion="polite"
      testID="offline-banner"
      // @ts-ignore RNW passes through
      data-testid="offline-banner"
    >
      <Ionicons name={online ? 'cloud-done-outline' : 'cloud-offline-outline'} size={16} color={THEME.colors.textInverse} />
      <Text style={s.text}>
        {online ? 'Back online' : "You're offline. Entries are kept on this device; submit when you're back online."}
      </Text>
    </View>
  );
}

const s = StyleSheet.create({
  bar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 9999,
    elevation: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingBottom: 6,
  },
  text: { flex: 1, color: THEME.colors.textInverse, fontSize: 13, fontWeight: '600' },
});
