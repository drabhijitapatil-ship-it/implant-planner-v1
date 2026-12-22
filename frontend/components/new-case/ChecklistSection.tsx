/**
 * New Case: Phase 1 checklist and medical assessment.
 */
import { THEME } from '@/constants/theme';
import React from 'react';
import { View, Text, TextInput } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { Ionicons } from '@expo/vector-icons';
import AsaClassificationSection from '../AsaClassificationSection';
import PrescriptionEditor from '../PrescriptionEditor';
import { CHECKLIST_DATA, MEDICAL_RISK_FACTORS, calculateMedicalRisk } from '../../constants/checklist';
import type { NewCase } from './types';

export default function ChecklistSection({ c }: { c: NewCase }) {
  const {
    checklistItems, formData, isExistingImplantCase, isFullArch, onExistingStepLayout,
    renderHaematologySection, setActiveTooltip, setChecklistItems, showFlowStrip, styles, updateForm,
    updateMedical,
  } = c;

  return (
    <>
            {/* ─── Phase 1 Checklist ─── */}
            {/* iter-231: routine flow only. Existing Implant cases render a
          standalone Medical Assessment block below instead (no pre-surgical
          checklist items because no surgery is performed). */}
            {!isExistingImplantCase && (
              <View
                style={styles.section}
                onLayout={showFlowStrip ? onExistingStepLayout(3) : undefined}
              >
                <Text accessibilityRole="header" style={styles.sectionTitle}>
                  Phase 1 Checklist <Text style={{ color: THEME.colors.danger }}>*</Text>
                </Text>
                {CHECKLIST_DATA.pre_surgical.items
                  .filter((item) => item.id !== "medical_assessment")
                  .filter(
                    (item) => !(isFullArch && item.id === "oral_prophylaxis"),
                  )
                  .map((item) => (
                    <View key={item.id} style={styles.checklistRow}>
                      <View
                        style={{
                          flex: 1,
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 6,
                        }}
                      >
                        <Text style={[styles.checklistLabel, { flex: 1 }]}>
                          {item.label}
                        </Text>
                        {/* iter-251: ℹ️ info popover with clinical protocol reminder */}
                        {(item as any).tooltip && (
                          <TouchableOpacity
                            onPress={() =>
                              setActiveTooltip({
                                label: item.label,
                                tooltip: (item as any).tooltip,
                              })
                            }
                            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                            testID={`checklist-info-${item.id}`}
                            accessibilityLabel={`More information about ${item.label}`}
                            accessibilityRole="button"
                          >
                            <Ionicons
                              name="information-circle-outline"
                              size={18}
                              color={THEME.colors.primary}
                            />
                          </TouchableOpacity>
                        )}
                      </View>
                      <View style={{ flexDirection: "row", gap: 6 }}>
                        {["Yes", "No"].map((opt) => (
                          <TouchableOpacity accessibilityRole="button"
                            key={opt}
                            style={[
                              styles.yesNoBtn,
                              checklistItems[item.id] === true &&
                                opt === "Yes" && {
                                  backgroundColor: THEME.colors.success,
                                  borderColor: THEME.colors.success,
                                },
                              checklistItems[item.id] === false &&
                                opt === "No" && {
                                  backgroundColor: THEME.colors.danger,
                                  borderColor: THEME.colors.danger,
                                },
                            ]}
                            onPress={() =>
                              setChecklistItems((prev) => ({
                                ...prev,
                                [item.id]: opt === "Yes",
                              }))
                            }
                          >
                            <Text
                              style={[
                                styles.yesNoText,
                                (checklistItems[item.id] === true &&
                                  opt === "Yes") ||
                                (checklistItems[item.id] === false &&
                                  opt === "No")
                                  ? styles.yesNoTextActive
                                  : {},
                              ]}
                            >
                              {opt}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    </View>
                  ))}

                {/* ─── Medical Assessment Sub-section ─── */}
                <View style={styles.medicalSection}>
                  <Text style={styles.subSectionTitle}>Medical Assessment</Text>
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
                                formData.medical_assessment[factor.id] ===
                                  opt &&
                                  (opt === "No"
                                    ? styles.noActive
                                    : styles.yesActive),
                              ]}
                              onPress={() => updateMedical(factor.id, opt)}
                            >
                              <Text
                                style={[
                                  styles.yesNoText,
                                  formData.medical_assessment[factor.id] ===
                                    opt && styles.yesNoTextActive,
                                ]}
                              >
                                {opt}
                              </Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      </View>
                      {factor.id === "smoking" &&
                        !!formData.medical_assessment.smoking &&
                        formData.medical_assessment.smoking !== "No" && (
                          <View style={styles.hba1cRow} testID="cigs-row-routine" data-testid="cigs-row-routine">
                            <Text style={styles.hba1cLabel}>
                              Cigarettes per day <Text style={styles.hba1cOptional}>(research)</Text>
                            </Text>
                            <TextInput accessibilityLabel="Cigarettes per day"
                              style={styles.hba1cInput}
                              value={formData.medical_assessment.cigarettes_per_day || ""}
                              onChangeText={(t) => updateMedical("cigarettes_per_day", t.replace(/[^0-9]/g, ""))}
                              placeholder="e.g. 10"
                              placeholderTextColor={THEME.colors.placeholder}
                              keyboardType="number-pad"
                              testID="cigs-input-routine"
                              data-testid="cigs-input-routine"
                            />
                          </View>
                        )}
                      {factor.id === "diabetes" &&
                        (formData.medical_assessment.diabetes ===
                          "Controlled" ||
                          formData.medical_assessment.diabetes ===
                            "Uncontrolled") && (
                          <View
                            style={styles.hba1cRow}
                            testID="hba1c-row-routine"
                            data-testid="hba1c-row-routine"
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
                              testID="hba1c-input-routine"
                              data-testid="hba1c-input-routine"
                            />
                          </View>
                        )}
                    </View>
                  ))}
                  {renderHaematologySection("routine")}
                  <AsaClassificationSection
            value={formData.medical_assessment.asa_class || ''}
            onChange={(v) => updateMedical('asa_class', v)}
            testidSuffix="routine"
          />
                  {/* Prescribe Pre-operative Medications — Phase 1 Rx, approved with Phase 1 */}
                  <View style={styles.medicalRow} testID="preop-rx-toggle" data-testid="preop-rx-toggle">
                    <Text style={styles.medicalLabel}>Prescribe Pre-operative Medications</Text>
                    <View style={styles.yesNoRow}>
                      {["No", "Yes"].map((opt) => {
                        const active = (opt === "Yes") === !!formData.preop_prescription_required;
                        return (
                          <TouchableOpacity accessibilityRole="button"
                            key={opt}
                            style={[styles.yesNoBtn, active && { backgroundColor: THEME.colors.primary, borderColor: THEME.colors.primary }]}
                            onPress={() => updateForm("preop_prescription_required", opt === "Yes")}
                            testID={`preop-rx-${opt.toLowerCase()}`}
                          >
                            <Text style={[styles.yesNoText, active && styles.yesNoTextActive]}>{opt}</Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>
                  {!!formData.preop_prescription_required && (
                    <PrescriptionEditor
                      kind="preop"
                      procedure={{
                        patient_name: formData.patient_name,
                        age: formData.age,
                        sex: formData.sex,
                        medical_assessment: formData.medical_assessment,
                      }}
                      local={{
                        value: formData.preop_prescription,
                        onChange: (v) => updateForm("preop_prescription", v),
                      }}
                    />
                  )}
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
                              style={[
                                styles.riskBadgeText,
                                { color: risk.color },
                              ]}
                            >
                              Medical Risk: {risk.level} (Score: {risk.score}
                              /15)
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
    </>
  );
}
