import { THEME } from '@/constants/theme';
import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { Ionicons } from '@expo/vector-icons';

type PhotoOptionsModalProps = {
  visible: boolean;
  onClose: () => void;
  onTakePhoto: () => void;
  onChooseLibrary: () => void;
};

// Plain absolutely-positioned View overlay instead of RN's <Modal>. RN Modal
// is a native presentation (window/view-controller) — dismissing it while
// launching a native ImagePicker intent in the same tick races and silently
// fails on Android. A JS-only overlay has no native modal to dismiss, so no race.
export default function PhotoOptionsModal({
  visible,
  onClose,
  onTakePhoto,
  onChooseLibrary,
}: PhotoOptionsModalProps) {
  if (!visible) return null;
  return (
    <View style={styles.overlay} pointerEvents="box-none">
      <Pressable accessibilityRole="button" accessibilityLabel="Dismiss" style={StyleSheet.absoluteFill} onPress={onClose} />
      <View style={styles.overlayCentering} pointerEvents="box-none">
        <View style={styles.card}>
          {/* Header Icon */}
          <View style={styles.iconContainer}>
            <Ionicons name="camera-outline" size={28} color={THEME.colors.primary} />
          </View>

          {/* Texts */}
          <Text style={styles.title}>Update Profile Photo</Text>
          <Text style={styles.subtitle}>Select how you want to upload your photo</Text>

          {/* Options */}
          <TouchableOpacity accessibilityRole="button"
            style={styles.optionBtn}
            onPress={() => {
              onClose();
              onTakePhoto();
            }}
            activeOpacity={0.7}
          >
            <View style={[styles.optionIconContainer, { backgroundColor: THEME.colors.primarySubtle }]}>
              <Ionicons name="camera" size={20} color={THEME.colors.primary} />
            </View>
            <Text style={styles.optionText}>Take Photo</Text>
            <Ionicons name="chevron-forward" size={16} color={THEME.colors.iconMuted} style={styles.chevron} />
          </TouchableOpacity>

          <TouchableOpacity accessibilityRole="button"
            style={styles.optionBtn}
            onPress={() => {
              onClose();
              onChooseLibrary();
            }}
            activeOpacity={0.7}
          >
            <View style={[styles.optionIconContainer, { backgroundColor: THEME.colors.tealLight }]}>
              <Ionicons name="image" size={20} color={THEME.colors.success} />
            </View>
            <Text style={styles.optionText}>Choose from Library</Text>
            <Ionicons name="chevron-forward" size={16} color={THEME.colors.iconMuted} style={styles.chevron} />
          </TouchableOpacity>

          {/* Cancel */}
          <TouchableOpacity accessibilityRole="button" style={styles.cancelBtn} onPress={onClose} activeOpacity={0.7}>
            <Text style={styles.cancelText}>Cancel</Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 9999,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
  },
  overlayCentering: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  card: {
    width: '85%',
    maxWidth: 340,
    backgroundColor: THEME.colors.surface,
    borderRadius: 24,
    padding: 24,
    alignItems: 'center',
    shadowColor: THEME.colors.black,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 16,
    elevation: 8,
  },
  iconContainer: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: THEME.colors.primarySubtle,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    color: THEME.colors.text,
    marginBottom: 6,
  },
  subtitle: {
    fontSize: 14,
    color: THEME.colors.textMuted,
    textAlign: 'center',
    marginBottom: 20,
  },
  optionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: THEME.colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: THEME.colors.border,
    borderRadius: 16,
    paddingVertical: 12,
    paddingHorizontal: 16,
    width: '100%',
    marginBottom: 10,
  },
  optionIconContainer: {
    width: 36,
    height: 36,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  optionText: {
    fontSize: 15,
    fontWeight: '600',
    color: THEME.colors.text,
    flex: 1,
  },
  chevron: {
    marginLeft: 4,
  },
  cancelBtn: {
    width: '100%',
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
  },
  cancelText: {
    fontSize: 15,
    fontWeight: '600',
    color: THEME.colors.textMuted,
  },
});
