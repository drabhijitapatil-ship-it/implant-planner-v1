/**
 * New Case: Existing Implant details, and the pre-implant augmentation branch.
 */
import { term } from '@/utils/clinic';
import { THEME } from '@/constants/theme';
import React from 'react';
import { View, Text, ActivityIndicator } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { Ionicons } from '@expo/vector-icons';
import ExistingImplantSection from '../ExistingImplantSection';
import AssistantPicker from '../AssistantPicker';
import { PROCEDURE_TIME_SLOTS } from '../../constants/checklist';
import { CalendarPicker } from './controls';
import type { NewCase } from './types';

export default function CaseTypeSections({ c }: { c: NewCase }) {
  const {
    augResumeId, augmentationRequired, bookedSlots, daySlots, existingImplantDraft, formData,
    isAugCase, isExistingImplantCase, onExistingStepLayout, schedMode, seatsPerSlot,
    setAugmentationRequired, setExistingImplantTeeth, setExistingOrigProcedure, setExistingSubmitApi,
    slotCounts, styles, submitAugmentationCase, submittingAug, updateForm,
  } = c;

  return (
    <>
        {/* iter-213: when "Existing Implant" is the procedure type, swap the
          rest of the surgical-prep form for the existing-implant wizard
          (FDI inventory, present prosthetic component, prosthetic history,
          radiograph, save + phase routing). Skips clinical exam / implant
          planning / loading / scheduling collected by the regular flow. */}
        {formData.implant_procedure_type === "Existing Implant" && (
          <View onLayout={onExistingStepLayout(1)}>
            <ExistingImplantSection
              patient={{
                student_name: (formData as any).student_name || "",
                patient_name: formData.patient_name,
                age: formData.age || "",
                sex: formData.sex || "",
                profession: formData.profession || "",
                mobile_number: formData.mobile_number || "",
                patient_email: formData.patient_email || "",
                registration_number: formData.registration_number,
                chief_complaint: formData.chief_complaint || "",
                supervisor_id: formData.supervisor_id,
                supervisor_name: formData.supervisor_name || "",
                implant_incharge_id: formData.implant_incharge_id,
                implant_incharge_name: formData.implant_incharge_name || "",
                receipt_number: formData.receipt_number,
                amount_paid: String(formData.amount_paid || ""),
                procedure_date: formData.procedure_date || "",
                procedure_time: formData.procedure_time || "",
                assistant_id: formData.assistant_id || "",
                assistant_name: formData.assistant_name || "",
                remark: (formData as any).remark || "",
              }}
              validatePatient={() => {
                if (!formData.patient_name?.trim())
                  return "Patient name is required.";
                if (!formData.registration_number?.trim())
                  return "MR / Registration number is required.";
                if (!formData.supervisor_id)
                  return term("Please select a supervisor.");
                if (!formData.implant_incharge_id)
                  return term("Please select an implant in-charge.");
                if (!formData.receipt_number?.trim())
                  return "Receipt number is required.";
                if (!formData.amount_paid) return "Amount paid is required.";
                // iter-220: appointment date/time are irrelevant for historical
                // (existing-implant) cases — the surgery already happened. Backend
                // payload auto-fills today's date inside ExistingImplantSection.
                return null;
              }}
              draft={existingImplantDraft}
              onOriginalProcedureChange={setExistingOrigProcedure}
              onImplantTeethChange={setExistingImplantTeeth}
              arch={formData.arch}
              onArchChange={(v) => updateForm("arch", v)}
              extraSubmitFields={{
                medical_assessment: formData.medical_assessment,
                medical_risk_level: formData.medical_risk_level,
                // Clinical Examination fields captured by the parent.
                edentulous_sites: formData.edentulous_sites,
                occlusocervical_height: formData.occlusocervical_height,
                mesiodistal_space: formData.mesiodistal_space,
                arch_condition: formData.arch_condition,
                ridge_contour: formData.ridge_contour,
                soft_tissue_thickness: formData.soft_tissue_thickness,
                keratinized_mucosa: formData.keratinized_mucosa,
                periodontal_status: formData.periodontal_status,
                occlusal_scheme: formData.occlusal_scheme,
                parafunction_habit: formData.parafunction_habit,
                vertical_dimension: formData.vertical_dimension,
                opposing_dentition: formData.opposing_dentition,
                vertical_dimension_mm: formData.vertical_dimension_mm,
                available_interarch_space: formData.available_interarch_space,
                opposing_arch: formData.opposing_arch,
                tmj: formData.tmj,
                smile_line: formData.smile_line,
                gingival_biotype: formData.gingival_biotype,
              }}
              hideActionButtons
              onReady={setExistingSubmitApi}
            />
          </View>
        )}

        {/* ─── iter-393: Pre-Implant Augmentation gate (after Payment Details) ─── */}
        {!!augResumeId && (
          <View
            style={[
              styles.section,
              {
                backgroundColor: THEME.colors.background,
                borderColor: THEME.colors.successBorder,
                borderWidth: 1,
              },
            ]}
            testID="aug-resume-banner"
            data-testid="aug-resume-banner"
          >
            <View
              style={{ flexDirection: "row", alignItems: "center", gap: 12 }}
            >
              <View
                style={{
                  width: 42,
                  height: 42,
                  borderRadius: 21,
                  backgroundColor: THEME.colors.successDark,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Ionicons name="checkmark-done" size={21} color={THEME.colors.textInverse} />
              </View>
              <View style={{ flex: 1 }}>
                <Text
                  style={{
                    color: THEME.colors.successDark,
                    fontWeight: "800",
                    fontSize: 14.5,
                  }}
                >
                  Pre-Implant Augmentation Approved
                </Text>
                <Text
                  style={{
                    color: THEME.colors.success,
                    fontSize: 12.5,
                    marginTop: 3,
                    lineHeight: 18,
                  }}
                >
                  The bone graft has healed and been signed off. Complete the
                  Phase 1 implant details below to proceed to Phase 2.
                </Text>
              </View>
            </View>
          </View>
        )}
        {!isExistingImplantCase && !augResumeId && (
          <View
            style={styles.section}
            testID="augmentation-question-section"
            data-testid="augmentation-question-section"
          >
            <Text accessibilityRole="header" style={styles.sectionTitle}>
              Is Bone Augmentation Required Before Implant Placement?{" "}
              <Text style={{ color: THEME.colors.danger }}>*</Text>
            </Text>
            <View style={styles.chipRow}>
              {["Yes", "No"].map((o) => (
                <TouchableOpacity accessibilityRole="button"
                  key={o}
                  style={[
                    styles.chip,
                    augmentationRequired === o && styles.chipActive,
                  ]}
                  onPress={() => setAugmentationRequired(o as any)}
                  testID={`aug-required-${o.toLowerCase()}`}
                  data-testid={`aug-required-${o.toLowerCase()}`}
                >
                  <Text
                    style={[
                      styles.chipText,
                      augmentationRequired === o && styles.chipTextActive,
                    ]}
                  >
                    {o}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            {isAugCase && (
              <View
                style={[
                  styles.riskBadge,
                  { backgroundColor: THEME.colors.surfaceMuted, marginTop: 10 },
                ]}
              >
                <Text style={{ color: THEME.colors.brown, fontSize: 12.5 }}>
                  Bone grafting will be completed and reviewed first. The
                  implant-specific sections (Procedure Type, CBCT, Implant
                  Selection…) are deferred until the graft heals and is approved
                  — then the regular Phase 1 workflow resumes.
                </Text>
              </View>
            )}
          </View>
        )}

        {isAugCase && (
          <>
            <View
              style={styles.section}
              testID="aug-schedule-section"
              data-testid="aug-schedule-section"
            >
              <Text accessibilityRole="header" style={styles.sectionTitle}>
                Schedule Pre-Implant Augmentation Surgery
              </Text>
              <CalendarPicker
                label="Augmentation Surgery Date"
                value={formData.procedure_date}
                onChange={(date) => {
                  updateForm("procedure_date", date);
                  updateForm("procedure_time", "");
                }}
                required
              />
              {formData.procedure_date &&
                (() => {
                  const d = new Date(formData.procedure_date + "T00:00:00");
                  const dayOfWeek = d.getDay();
                  if (dayOfWeek === 0 && schedMode === "default") {
                    return (
                      <View
                        style={[
                          styles.riskBadge,
                          { backgroundColor: THEME.colors.warningLight },
                        ]}
                      >
                        <Text
                          style={{
                            color: THEME.colors.warning,
                            fontWeight: "600",
                            fontSize: 13,
                          }}
                        >
                          No procedure slots available on Sundays
                        </Text>
                      </View>
                    );
                  }
                  const dayNames = [
                    "Sun",
                    "Mon",
                    "Tue",
                    "Wed",
                    "Thu",
                    "Fri",
                    "Sat",
                  ];
                  const dayName = dayNames[dayOfWeek];
                  // Same department slot mode as regular case booking.
                  const fmt12 = (t: string) => {
                    const [h, m] = t.split(":").map(Number);
                    return `${h % 12 || 12}:${String(m || 0).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
                  };
                  const availableSlots =
                    schedMode === "custom"
                      ? daySlots.map((x) => ({ value: x.time, label: x.label || fmt12(x.time) }))
                      : schedMode === "open"
                        ? Array.from({ length: 11 }, (_, i) => {
                            const t = `${String(8 + i).padStart(2, "0")}:00`;
                            return { value: t, label: fmt12(t) };
                          })
                        : PROCEDURE_TIME_SLOTS.filter((sl) => sl.days.includes(dayName));
                  if (availableSlots.length === 0) {
                    return (
                      <View style={[styles.riskBadge, { backgroundColor: THEME.colors.warningLight }]}>
                        <Text style={{ color: THEME.colors.warning, fontWeight: "600", fontSize: 13 }}>
                          No procedure slots are configured for this day.
                        </Text>
                      </View>
                    );
                  }
                  return (
                    <View style={styles.fieldContainer}>
                      <Text style={styles.label}>
                        Time Slot <Text style={{ color: THEME.colors.danger }}>*</Text>
                      </Text>
                      <View style={styles.chipRow}>
                        {availableSlots.map((slot) => {
                          const booked = bookedSlots[slot.value];
                          const isBooked = !!booked;
                          const isSelected =
                            formData.procedure_time === slot.value;
                          return (
                            <View key={slot.value}>
                              <TouchableOpacity accessibilityRole="button"
                                style={[
                                  styles.chip,
                                  isSelected && styles.chipActive,
                                  isBooked && styles.chipBooked,
                                ]}
                                onPress={() =>
                                  !isBooked &&
                                  updateForm("procedure_time", slot.value)
                                }
                                disabled={isBooked}
                                testID={`aug-slot-${slot.value}`}
                                data-testid={`aug-slot-${slot.value}`}
                              >
                                <Text
                                  style={[
                                    styles.chipText,
                                    isSelected && styles.chipTextActive,
                                    isBooked && styles.chipBookedText,
                                  ]}
                                >
                                  {slot.label}
                                </Text>
                                {isBooked && (
                                  <Ionicons
                                    name="lock-closed"
                                    size={12}
                                    color={THEME.colors.textMuted}
                                    style={{ marginLeft: 4 }}
                                  />
                                )}
                              </TouchableOpacity>
                              {(() => {
                                const n = slotCounts[slot.value] || 0;
                                if (isBooked)
                                  return (
                                    <Text style={styles.bookedInfo} numberOfLines={1}>
                                      {seatsPerSlot > 1 ? `Full · ${seatsPerSlot}/${seatsPerSlot} seats` : `${booked.patient_name} (${booked.scheduled_by})`}
                                    </Text>
                                  );
                                if (seatsPerSlot > 1 && n > 0)
                                  return (
                                    <Text style={styles.bookedInfo} numberOfLines={1}>
                                      {n}/{seatsPerSlot} seats booked
                                    </Text>
                                  );
                                return null;
                              })()}
                            </View>
                          );
                        })}
                      </View>
                    </View>
                  );
                })()}
              <AssistantPicker
                valueId={formData.assistant_id}
                valueName={formData.assistant_name}
                onChange={(id, name) => {
                  updateForm("assistant_id", id);
                  updateForm("assistant_name", name);
                }}
              />
            </View>
            <View style={{ paddingHorizontal: 16, paddingBottom: 28 }}>
              <TouchableOpacity accessibilityRole="button"
                style={[styles.submitBtn, submittingAug && { opacity: 0.6 }]}
                onPress={submitAugmentationCase}
                disabled={submittingAug}
                testID="aug-create-case-btn"
                data-testid="aug-create-case-btn"
              >
                {submittingAug ? (
                  <ActivityIndicator color={THEME.colors.textInverse} />
                ) : (
                  <>
                    <Ionicons name="bandage" size={18} color={THEME.colors.textInverse} />
                    <Text style={styles.submitBtnText}>
                      Create Case — Pre-Implant Augmentation
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </>
        )}
    </>
  );
}
