/**
 * New Case: Medical assessment and submit buttons for an Existing Implant case.
 */
import { THEME } from '@/constants/theme';
import React from 'react';
import { View, Text, TextInput, Alert, ActivityIndicator } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { Ionicons } from '@expo/vector-icons';
import AsaClassificationSection from '../AsaClassificationSection';
import { MEDICAL_RISK_FACTORS, calculateMedicalRisk } from '../../constants/checklist';
import type { NewCase } from './types';

export default function ExistingImplantFooter({ c }: { c: NewCase }) {
  const {
    FLOW_STEP_LABELS, existingStepDone, existingSubmitApi, formData, isExistingImplantCase,
    onExistingStepLayout, renderHaematologySection, styles, updateMedical,
  } = c;

  return (
    <>
        {/* iter-231: Standalone Medical Assessment block for Existing Implant
          cases — mirrors the routine flow's sub-section but without the
          surrounding pre-surgical checklist items. */}
        {isExistingImplantCase && (
          <View style={styles.section} onLayout={onExistingStepLayout(3)}>
            <Text accessibilityRole="header" style={styles.sectionTitle}>
              Medical Assessment <Text style={{ color: THEME.colors.danger }}>*</Text>
            </Text>
            <View style={styles.medicalSection}>
              {MEDICAL_RISK_FACTORS.map((factor) => (
                <View key={factor.id}>
                  <View style={styles.medicalRow}>
                    <Text style={styles.medicalLabel}>{factor.label}</Text>
                    <View style={styles.yesNoRow}>
                      {factor.options.map((opt) => (
                        <TouchableOpacity accessibilityRole="button"
                          key={opt}
                          style={[
                            styles.yesNoBtn,
                            formData.medical_assessment[factor.id] === opt &&
                              (opt === "No"
                                ? styles.noActive
                                : styles.yesActive),
                          ]}
                          onPress={() => updateMedical(factor.id, opt)}
                        >
                          <Text
                            style={[
                              styles.yesNoText,
                              formData.medical_assessment[factor.id] === opt &&
                                styles.yesNoTextActive,
                            ]}
                          >
                            {opt}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </View>
                  {factor.id === "diabetes" &&
                    (formData.medical_assessment.diabetes === "Controlled" ||
                      formData.medical_assessment.diabetes ===
                        "Uncontrolled") && (
                      <View
                        style={styles.hba1cRow}
                        testID="hba1c-row-existing"
                        data-testid="hba1c-row-existing"
                      >
                        <Text style={styles.hba1cLabel}>
                          HbA1c Value{" "}
                          <Text style={styles.hba1cOptional}>
                            (optional, %)
                          </Text>
                        </Text>
                        <TextInput accessibilityLabel="HbA1c Value"
                          style={styles.hba1cInput}
                          value={formData.medical_assessment.hba1c || ""}
                          onChangeText={(t) => updateMedical("hba1c", t)}
                          placeholder="e.g. 7.2"
                          placeholderTextColor={THEME.colors.placeholder}
                          keyboardType="decimal-pad"
                          inputMode="decimal"
                          testID="hba1c-input-existing"
                          data-testid="hba1c-input-existing"
                        />
                      </View>
                    )}
                </View>
              ))}
              {renderHaematologySection("existing")}
              <AsaClassificationSection
              value={formData.medical_assessment.asa_class || ''}
              onChange={(v) => updateMedical('asa_class', v)}
              testidSuffix="existing"
            />
              {Object.keys(formData.medical_assessment).length > 0 &&
                (() => {
                  const risk = calculateMedicalRisk(
                    formData.medical_assessment,
                  );
                  return (
                    <View>
                      <View
                        style={[
                          styles.riskBadge,
                          { backgroundColor: risk.color + "18" },
                        ]}
                      >
                        <Text
                          style={[styles.riskBadgeText, { color: risk.color }]}
                        >
                          Medical Risk: {risk.level} (Score: {risk.score}/15)
                        </Text>
                      </View>
                      {risk.warnings.length > 0 && (
                        <View
                          style={{
                            marginTop: 8,
                            padding: 10,
                            backgroundColor: THEME.colors.warningLight,
                            borderRadius: 8,
                            borderLeftWidth: 3,
                            borderLeftColor: risk.color,
                          }}
                        >
                          {risk.warnings.map((w, i) => (
                            <Text
                              key={i}
                              style={{
                                fontSize: 12,
                                color: THEME.colors.brown,
                                marginBottom:
                                  i < risk.warnings.length - 1 ? 4 : 0,
                              }}
                            >
                              {"\u26A0"} {w}
                            </Text>
                          ))}
                        </View>
                      )}
                    </View>
                  );
                })()}
            </View>
          </View>
        )}

        {/* iter-232: Lifted submit buttons for Existing Implant — rendered
          at the bottom of the form so the user fills everything top-to-
          bottom and submits as the natural last action. Buttons stay
          inside ExistingImplantSection for non-existing flows.
          iter-235: order is Phase 3 → Phase 4 Step 1 → Save Draft, with a
          tighter 6px vertical gap (per user request). */}
        {isExistingImplantCase &&
          existingSubmitApi?.canSubmit &&
          (() => {
            // iter-261: same disable + holistic-guard pattern as routine Continue.
            const canSubmit = [0, 1, 2, 3].every((i) => existingStepDone[i]);
            const incompleteCount = [0, 1, 2, 3].filter(
              (i) => !existingStepDone[i],
            ).length;
            const guard = (run: () => void) => {
              if (!canSubmit) {
                const labels = [0, 1, 2, 3]
                  .filter((i) => !existingStepDone[i])
                  .map((i) => FLOW_STEP_LABELS[i]);
                Alert.alert(
                  "Incomplete sections",
                  `Please complete the following before submitting:\n\n${labels.map((l) => `• ${l}`).join("\n")}`,
                  [{ text: "OK" }],
                );
                return;
              }
              run();
            };
            return (
              <View
                style={[styles.section, { gap: 6 }]}
                testID="existing-impl-action-buttons"
                onLayout={onExistingStepLayout(4)}
              >
                <TouchableOpacity accessibilityRole="button"
                  style={[
                    styles.continueBtn,
                    {
                      backgroundColor: canSubmit ? THEME.colors.success : THEME.colors.iconMuted,
                      marginVertical: 0,
                      marginHorizontal: 0,
                    },
                    existingSubmitApi.submitting && { opacity: 0.6 },
                  ]}
                  onPress={() =>
                    guard(() => existingSubmitApi.submit("phase3"))
                  }
                  disabled={existingSubmitApi.submitting}
                  data-testid="ei-move-phase3-bottom"
                >
                  <Ionicons
                    name={canSubmit ? "arrow-forward-circle" : "lock-closed"}
                    size={20}
                    color={THEME.colors.textInverse}
                  />
                  <Text style={styles.continueBtnText} numberOfLines={2}>
                    {existingSubmitApi.labels.phase3}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity accessibilityRole="button"
                  style={[
                    styles.continueBtn,
                    {
                      backgroundColor: canSubmit ? THEME.colors.primary : THEME.colors.iconMuted,
                      marginVertical: 0,
                      marginHorizontal: 0,
                    },
                    existingSubmitApi.submitting && { opacity: 0.6 },
                  ]}
                  onPress={() =>
                    guard(() => existingSubmitApi.submit("phase4_step1"))
                  }
                  disabled={existingSubmitApi.submitting}
                  data-testid="ei-move-phase4-bottom"
                >
                  {existingSubmitApi.submitting ? (
                    <ActivityIndicator color={THEME.colors.textInverse} />
                  ) : (
                    <>
                      <Ionicons
                        name={
                          canSubmit ? "arrow-forward-circle" : "lock-closed"
                        }
                        size={20}
                        color={THEME.colors.textInverse}
                      />
                      <Text style={styles.continueBtnText} numberOfLines={2}>
                        {existingSubmitApi.labels.phase4}
                      </Text>
                    </>
                  )}
                </TouchableOpacity>
                {!canSubmit && !existingSubmitApi.submitting && (
                  <Text
                    style={{
                      marginTop: 2,
                      textAlign: "center",
                      color: THEME.colors.textMuted,
                      fontSize: 12,
                      fontWeight: "600",
                    }}
                  >
                    {incompleteCount} section{incompleteCount > 1 ? "s" : ""}{" "}
                    still incomplete — press Continue to see the full list
                  </Text>
                )}
                {!existingSubmitApi.isDraftResume && (
                  <TouchableOpacity accessibilityRole="button"
                    style={[
                      styles.continueBtn,
                      {
                        backgroundColor: THEME.colors.surface,
                        borderWidth: 1.5,
                        borderColor: THEME.colors.borderStrong,
                        marginVertical: 0,
                        marginHorizontal: 0,
                      },
                      existingSubmitApi.submitting && { opacity: 0.6 },
                    ]}
                    onPress={() => existingSubmitApi.submit("draft")}
                    disabled={existingSubmitApi.submitting}
                    data-testid="ei-save-draft-bottom"
                  >
                    <Ionicons name="save-outline" size={20} color={THEME.colors.textBody} />
                    <Text
                      style={[styles.continueBtnText, { color: THEME.colors.textBody }]}
                    >
                      Save Draft
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            );
          })()}
    </>
  );
}
