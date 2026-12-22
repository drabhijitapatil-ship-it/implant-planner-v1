/**
 * New Case: The five milestone pills. Always visible while the form scrolls.
 */
import { THEME } from '@/constants/theme';
import React from 'react';
import { View, Text, Animated, Platform, Alert } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { Ionicons } from '@expo/vector-icons';
import type { NewCase } from './types';

export default function ProgressStrip({ c }: { c: NewCase }) {
  const {
    FLOW_STEP_LABELS, currentExistingStep, existingStepDone, flowStepMissing, jumpToExistingStep,
    pillPulse, showFlowStrip, styles,
  } = c;

  return (
    <>
        {showFlowStrip ? (
          <View
            style={styles.existingProgressBar}
            testID="existing-progress-strip"
          >
            {/* iter-256: percentage and fill width are driven by how many
              steps are actually COMPLETE (existingStepDone), not by the
              current scroll index. A brand-new empty form starts at 0%,
              and each filled section bumps the bar by 20%. */}
            {(() => {
              const doneCount = existingStepDone.filter(Boolean).length;
              const pct = Math.round(
                (doneCount / FLOW_STEP_LABELS.length) * 100,
              );
              return (
                <>
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                    }}
                  >
                    <Text
                      style={styles.existingProgressLabel}
                      numberOfLines={1}
                    >
                      Step {currentExistingStep + 1} of{" "}
                      {FLOW_STEP_LABELS.length} —{" "}
                      {FLOW_STEP_LABELS[currentExistingStep]}
                    </Text>
                    <Text style={styles.existingProgressCount}>{pct}%</Text>
                  </View>
                  <View style={styles.existingProgressTrack}>
                    <View
                      style={[
                        styles.existingProgressFill,
                        { width: `${pct}%` },
                      ]}
                    />
                  </View>
                </>
              );
            })()}
            {/* iter-237/238/239: tappable step pills — uniform width, green ✓ when section is complete. */}
            <View style={styles.existingStepPillRow}>
              {FLOW_STEP_LABELS.map((label, idx) => {
                const active = idx === currentExistingStep;
                const done = existingStepDone[idx];
                const PillWrap: any = idx === 0 ? Animated.View : View;
                const pillWrapProps =
                  idx === 0
                    ? {
                        style: {
                          transform: [{ scale: pillPulse }],
                          flexGrow: 1,
                          flexBasis: 0,
                        },
                      }
                    : { style: { flexGrow: 1, flexBasis: 0 } };
                return (
                  <PillWrap key={label} {...pillWrapProps}>
                    <TouchableOpacity
                      key={label}
                      onPress={() => {
                        // iter-240: tap pill to validate & jump. Already-green
                        // pills just scroll; incomplete pills first show a brief
                        // popup listing the missing fields, then scroll on
                        // confirm. Submit pill rolls up upstream blockers.
                        const missing = flowStepMissing[idx] || [];
                        if (missing.length === 0) {
                          jumpToExistingStep(idx);
                          return;
                        }
                        const list = missing
                          .slice(0, 8)
                          .map((m) => `• ${m}`)
                          .join("\n");
                        const more =
                          missing.length > 8
                            ? `\n…and ${missing.length - 8} more`
                            : "";
                        const body = `Please complete the following before this section is marked done:\n\n${list}${more}`;
                        // React Native Web's Alert.alert only renders the message
                        // (buttons are no-ops). Fall back to window.confirm on web
                        // so users still get a Stay/Go choice.
                        if (
                          Platform.OS === "web" &&
                          typeof window !== "undefined" &&
                          typeof window.confirm === "function"
                        ) {
                          if (
                            window.confirm(
                              `Missing: ${label}\n\n${body}\n\nTap OK to jump there, Cancel to stay here.`,
                            )
                          ) {
                            jumpToExistingStep(idx);
                          }
                          return;
                        }
                        Alert.alert(`Missing: ${label}`, body, [
                          { text: "Stay here", style: "cancel" },
                          {
                            text: "Take me there",
                            onPress: () => jumpToExistingStep(idx),
                          },
                        ]);
                      }}
                      style={[
                        styles.existingStepPill,
                        active && styles.existingStepPillActive,
                        done && !active && styles.existingStepPillDone,
                      ]}
                      testID={`existing-step-pill-${idx}`}
                      accessibilityRole="button"
                      accessibilityLabel={`Jump to ${label}${done ? ", complete" : ""}`}
                    >
                      {done ? (
                        <Ionicons
                          name="checkmark-circle"
                          size={12}
                          color={active ? THEME.colors.textInverse : THEME.colors.success}
                          style={{ marginRight: 3 }}
                        />
                      ) : (
                        <Text
                          style={[
                            styles.existingStepPillNum,
                            active && styles.existingStepPillTextActive,
                          ]}
                        >
                          {idx + 1}.
                        </Text>
                      )}
                      <Text
                        style={[
                          styles.existingStepPillText,
                          active && styles.existingStepPillTextActive,
                          done && !active && styles.existingStepPillTextDone,
                        ]}
                        numberOfLines={1}
                      >
                        {label}
                      </Text>
                    </TouchableOpacity>
                  </PillWrap>
                );
              })}
            </View>
          </View>
        ) : (
          <View />
        )}
    </>
  );
}
