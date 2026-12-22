/**
 * Manual "Save Draft" pill for Phase 2/3/4 submission screens — pairs with
 * the autosave in utils/draftAutosave.ts so users have an explicit action
 * before navigating away, not just the periodic/background autosave.
 *
 * UI/UX plan item 4: also shows when the draft was last saved on this device
 * and whether the device is online, so the user knows nothing is lost.
 */
import React, { useEffect, useState } from 'react';
import { Text, View, StyleSheet, ActivityIndicator } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { Ionicons } from '@expo/vector-icons';
import { useOnline } from '../utils/connectivity';
import { THEME } from '../constants/theme';
import { savedAgo } from '../utils/savedAgo';

export { savedAgo };

export default function SaveDraftButton({
  onSave,
  lastSavedAt,
}: {
  onSave: () => Promise<void> | void;
  lastSavedAt?: number | null;
}) {
  const [saving, setSaving] = useState(false);
  const [, tick] = useState(0);
  const online = useOnline();

  // Refresh the "x min ago" text.
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 15000);
    return () => clearInterval(id);
  }, []);

  const handlePress = async () => {
    setSaving(true);
    try {
      await onSave();
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={s.row}>
      <TouchableOpacity accessibilityRole="button"
        style={s.btn}
        onPress={handlePress}
        disabled={saving}
        testID="save-draft-btn"
        // @ts-ignore RN-Web passthrough
        data-testid="save-draft-btn"
      >
        {saving ? (
          <ActivityIndicator size="small" color={THEME.colors.primary} />
        ) : (
          <Ionicons name="save-outline" size={15} color={THEME.colors.primary} />
        )}
        <Text style={s.btnText}>{saving ? 'Saving…' : 'Save Draft'}</Text>
      </TouchableOpacity>
      <View style={{ flex: 1 }} accessibilityLiveRegion="polite">
        <Text style={[s.status, !lastSavedAt && { color: THEME.colors.textSecondary }]} testID="save-status" numberOfLines={2}
          // @ts-ignore RN-Web passthrough
          data-testid="save-status">
          {savedAgo(lastSavedAt)}
          {!online ? ' · Offline: submit when back online' : ''}
        </Text>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingTop: 2, paddingBottom: 10 },
  btn: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: THEME.colors.primaryLight, paddingVertical: 6, paddingHorizontal: 12, minHeight: 36,
    borderRadius: 20, borderWidth: 1, borderColor: THEME.colors.primaryMuted,
  },
  btnText: { color: THEME.colors.primary, fontWeight: '700', fontSize: 13 },
  status: { color: THEME.colors.success, fontWeight: '600', fontSize: 12 },
});
