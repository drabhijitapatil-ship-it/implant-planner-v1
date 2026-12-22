/**
 * New Case: Explains one checklist item.
 */
import { THEME } from '@/constants/theme';
import React from 'react';
import { Modal, View, Text } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { Ionicons } from '@expo/vector-icons';
import ToastHost from '../ToastHost';
import type { NewCase } from './types';

export default function ChecklistTooltip({ c }: { c: NewCase }) {
  const {
    activeTooltip, setActiveTooltip,
  } = c;

  return (
    <>
      <Modal
        visible={!!activeTooltip}
        transparent
        animationType="fade"
        onRequestClose={() => setActiveTooltip(null)}
      >
<ToastHost />
        <TouchableOpacity accessible={false}
          activeOpacity={1}
          style={{
            flex: 1,
            backgroundColor: "rgba(0,0,0,0.5)",
            justifyContent: "center",
            alignItems: "center",
            padding: 24,
          }}
          onPress={() => setActiveTooltip(null)}
        >
          <TouchableOpacity accessible={false}
            activeOpacity={1}
            onPress={() => {
              /* swallow taps on card */
            }}
            style={{
              backgroundColor: THEME.colors.surface,
              borderRadius: 16,
              padding: 20,
              maxWidth: 480,
              width: "100%",
              shadowColor: THEME.colors.black,
              shadowOffset: { width: 0, height: 8 },
              shadowOpacity: 0.18,
              shadowRadius: 20,
              elevation: 12,
            }}
            testID="checklist-info-modal"
          >
            <View
              style={{
                flexDirection: "row",
                alignItems: "flex-start",
                gap: 10,
                marginBottom: 12,
              }}
            >
              <Ionicons
                name="information-circle"
                size={22}
                color={THEME.colors.primary}
                style={{ marginTop: 2 }}
              />
              <Text
                style={{
                  flex: 1,
                  fontSize: 16,
                  fontWeight: "700",
                  color: THEME.colors.primaryDark,
                  lineHeight: 22,
                }}
              >
                {activeTooltip?.label}
              </Text>
            </View>
            <Text style={{ fontSize: 14, color: THEME.colors.textBody, lineHeight: 21 }}>
              {activeTooltip?.tooltip}
            </Text>
            <TouchableOpacity accessibilityRole="button"
              onPress={() => setActiveTooltip(null)}
              style={{
                marginTop: 16,
                alignSelf: "flex-end",
                paddingHorizontal: 18,
                paddingVertical: 9,
                backgroundColor: THEME.colors.primary,
                borderRadius: 8,
              }}
              testID="checklist-info-close"
            >
              <Text
                style={{ color: THEME.colors.textInverse, fontSize: 14, fontWeight: "700" }}
              >
                Got it
              </Text>
            </TouchableOpacity>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    </>
  );
}
