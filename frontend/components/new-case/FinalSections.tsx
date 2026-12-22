/**
 * New Case: Bone graft details and the Continue button.
 */
import { THEME } from '@/constants/theme';
import React from 'react';
import { View, Text, TextInput, ActivityIndicator } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { Ionicons } from '@expo/vector-icons';
import type { NewCase } from './types';

export default function FinalSections({ c }: { c: NewCase }) {
  const {
    existingStepDone, formData, handleContinueToImplants, isAugCase, isExistingImplantCase, loading,
    onExistingStepLayout, showFlowStrip, styles, updateForm,
  } = c;

  return (
    <>
        {/* iter-233: resume the routine-only block for Bone Graft + Continue.
          iter-393: also skipped for Pre-Implant Augmentation cases — they
          submit via the dedicated "Create Case — Pre-Implant Augmentation"
          button above, not the routine Continue-to-Implant-Selection flow. */}
        {!isExistingImplantCase && !isAugCase && (
          <>
            {/* ─── Bone Graft (if applicable) ─── */}
            {formData.implant_procedure_type.includes("Bone") && (
              <View style={styles.section}>
                <Text accessibilityRole="header" style={styles.sectionTitle}>
                  Bone Graft Specifications
                </Text>
                <TextInput accessibilityLabel="Bone Graft Specifications"
                  style={[styles.input, { minHeight: 60 }]}
                  value={formData.bone_graft_specifications}
                  onChangeText={(v) =>
                    updateForm("bone_graft_specifications", v)
                  }
                  placeholder="Enter bone graft details"
                  multiline
                />
              </View>
            )}

            {/* ─── Continue Button ─── */}
            {/* iter-231: hide for Existing Implant — that flow has its own
          "Submit for Approval and Move to …" buttons inside
          ExistingImplantSection.
          iter-260: visually disabled (greyed + lock icon + helper text)
          until all 4 sections are complete. Tap still works to surface
          the holistic Alert listing what's missing. */}
            {!isExistingImplantCase &&
              (() => {
                const canContinue = [0, 1, 2, 3].every(
                  (i) => existingStepDone[i],
                );
                const incompleteCount = [0, 1, 2, 3].filter(
                  (i) => !existingStepDone[i],
                ).length;
                return (
                  <View
                    onLayout={
                      showFlowStrip ? onExistingStepLayout(4) : undefined
                    }
                  >
                    <TouchableOpacity accessibilityRole="button"
                      style={[
                        styles.continueBtn,
                        !canContinue && { backgroundColor: THEME.colors.iconMuted },
                      ]}
                      onPress={handleContinueToImplants}
                      disabled={loading}
                      data-testid="continue-to-implants"
                    >
                      {loading ? (
                        <ActivityIndicator color={THEME.colors.textInverse} />
                      ) : (
                        <>
                          {!canContinue && (
                            <Ionicons
                              name="lock-closed"
                              size={18}
                              color={THEME.colors.textInverse}
                            />
                          )}
                          <Text style={styles.continueBtnText}>
                            Continue to Implant Selection
                          </Text>
                          {canContinue && (
                            <Ionicons
                              name="arrow-forward"
                              size={20}
                              color={THEME.colors.textInverse}
                            />
                          )}
                        </>
                      )}
                    </TouchableOpacity>
                    {!canContinue && !loading && (
                      <Text
                        style={{
                          marginTop: 8,
                          textAlign: "center",
                          color: THEME.colors.textMuted,
                          fontSize: 12,
                          fontWeight: "600",
                        }}
                      >
                        {incompleteCount} section
                        {incompleteCount > 1 ? "s" : ""} still incomplete —
                        press Continue to see the full list
                      </Text>
                    )}
                  </View>
                );
              })()}
          </>
        )}
    </>
  );
}
