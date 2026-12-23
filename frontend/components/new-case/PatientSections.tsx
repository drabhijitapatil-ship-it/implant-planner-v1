/**
 * New Case: Patient information, chief complaint, faculty and payment.
 */
import { term } from '@/utils/clinic';
import { THEME } from '@/constants/theme';
import React from 'react';
import { View, Text, TextInput } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import ScrollView from '@/components/KeyboardAwareScrollView';
import { Ionicons } from '@expo/vector-icons';
import ExistingPatientBanner from '../ExistingPatientBanner';
import PatientNameMatchBanner from '../PatientNameMatchBanner';
import type { NewCase } from './types';

export default function PatientSections({ c }: { c: NewCase }) {
  const {
    applyNameMatchAutofill, applyPatientAutofill, cancelNameMatch, formData, incharges,
    lookupAutofilled, lookupDismissed, nameLookup, onExistingStepLayout, patientLookup,
    setLookupDismissed, setShowInchargePicker, setShowSupervisorPicker, showFlowStrip,
    showInchargePicker, showSupervisorPicker, styles, supervisors, updateForm, user,
  } = c;

  return (
    <>
        {/* ─── Patient Info ─── */}
        <View
          style={styles.section}
          onLayout={showFlowStrip ? onExistingStepLayout(0) : undefined}
        >
          <Text accessibilityRole="header" style={styles.sectionTitle}>Patient Information</Text>
          <View style={styles.fieldContainer}>
            <Text style={styles.label}>
              Patient Name <Text style={{ color: THEME.colors.danger }}>*</Text>
            </Text>
            <TextInput accessibilityLabel="Patient Name"
              style={styles.input}
              value={formData.patient_name}
              onChangeText={(v) => updateForm("patient_name", v)}
              placeholder="Enter patient name"
              autoCorrect={false}
              autoCapitalize="none"
              data-testid="patient-name-input"
            />
          </View>
          {!!nameLookup?.found && !patientLookup?.found && (
            <PatientNameMatchBanner
              key={(nameLookup.patients || [])
                .map((p: any) => p.registration_number)
                .join("|")}
              lookup={nameLookup}
              name={formData.patient_name?.trim() || ""}
              onConfirmAutofill={applyNameMatchAutofill}
              onCancel={cancelNameMatch}
            />
          )}
          <View style={{ flexDirection: "row", gap: 10 }}>
            <View style={[styles.fieldContainer, { flex: 1 }]}>
              <Text style={styles.label}>
                Age (years) <Text style={{ color: THEME.colors.danger }}>*</Text>
              </Text>
              <TextInput accessibilityLabel="Age (years)"
                style={styles.input}
                value={formData.age}
                onChangeText={(v) =>
                  updateForm("age", v.replace(/[^0-9]/g, ""))
                }
                placeholder="e.g. 45"
                keyboardType="numeric"
                maxLength={3}
                data-testid="age-input"
              />
            </View>
            <View style={[styles.fieldContainer, { flex: 1 }]}>
              <Text style={styles.label}>
                Sex <Text style={{ color: THEME.colors.danger }}>*</Text>
              </Text>
              <View style={{ flexDirection: "row", gap: 8, marginTop: 4 }}>
                {["Male", "Female"].map((opt) => (
                  <TouchableOpacity accessibilityRole="button"
                    key={opt}
                    style={[
                      styles.dropdown,
                      {
                        flex: 1,
                        alignItems: "center",
                        paddingVertical: 10,
                        backgroundColor:
                          formData.sex === opt ? THEME.colors.primary : THEME.colors.surface,
                      },
                    ]}
                    onPress={() => updateForm("sex", opt)}
                    data-testid={`sex-${opt.toLowerCase()}-btn`}
                  >
                    <Text
                      style={{
                        color: formData.sex === opt ? THEME.colors.textInverse : THEME.colors.text,
                        fontWeight: formData.sex === opt ? "700" : "400",
                        fontSize: 13,
                      }}
                    >
                      {opt}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          </View>
          <View style={styles.fieldContainer}>
            <Text style={styles.label}>
              Profession <Text style={{ color: THEME.colors.danger }}>*</Text>
            </Text>
            <TextInput accessibilityLabel="Profession"
              style={styles.input}
              value={formData.profession}
              onChangeText={(v) => updateForm("profession", v)}
              placeholder="Enter profession"
              data-testid="profession-input"
            />
          </View>
          <View style={styles.fieldContainer}>
            <Text style={styles.label}>
              Mobile Number <Text style={{ color: THEME.colors.danger }}>*</Text>
            </Text>
            <TextInput accessibilityLabel="Mobile Number"
              style={styles.input}
              value={formData.mobile_number}
              onChangeText={(v) =>
                updateForm("mobile_number", v.replace(/[^0-9+\-\s]/g, ""))
              }
              placeholder="Enter mobile number"
              keyboardType="phone-pad"
              maxLength={15}
              data-testid="mobile-number-input"
            />
          </View>
          <View style={styles.fieldContainer}>
            <Text style={styles.label}>Email</Text>
            <TextInput accessibilityLabel="Email"
              style={styles.input}
              value={formData.patient_email}
              onChangeText={(v) => updateForm("patient_email", v)}
              placeholder="Enter email address"
              keyboardType="email-address"
              autoCapitalize="none"
              data-testid="patient-email-input"
            />
          </View>
          <View style={styles.fieldContainer}>
            <Text style={styles.label}>
              Registration Number <Text style={{ color: THEME.colors.danger }}>*</Text>
            </Text>
            <TextInput accessibilityLabel="Registration Number"
              style={styles.input}
              value={formData.registration_number}
              onChangeText={(v) => updateForm("registration_number", v)}
              placeholder="Enter registration number"
              testID="registration-number-input"
              data-testid="registration-number-input"
            />
          </View>
          {!!patientLookup?.found && !lookupDismissed && (
            <ExistingPatientBanner
              lookup={patientLookup}
              autofilled={lookupAutofilled}
              onAutofill={applyPatientAutofill}
              onDismiss={() => setLookupDismissed(true)}
            />
          )}
          {user?.role === "student" && (
            <View style={styles.fieldContainer}>
              <Text style={styles.label}>{term("Name of Postgraduate Student")}</Text>
              <TextInput accessibilityLabel={term("Name of Postgraduate Student")}
                style={[styles.input, { backgroundColor: THEME.colors.surfaceMuted }]}
                value={formData.student_name}
                editable={false}
              />
            </View>
          )}
        </View>

        {/* ─── Chief Complaint ─── */}
        <View style={styles.section}>
          <Text accessibilityRole="header" style={styles.sectionTitle}>Chief Complaint</Text>
          <View style={styles.fieldContainer}>
            <Text style={styles.label}>
              Chief Complaint <Text style={{ color: THEME.colors.danger }}>*</Text>
            </Text>
            <TextInput accessibilityLabel="Chief Complaint"
              style={[
                styles.input,
                { height: 90, textAlignVertical: "top", paddingTop: 10 },
              ]}
              value={formData.chief_complaint}
              onChangeText={(v) => {
                const words = v.trim().split(/\s+/).filter(Boolean);
                if (words.length <= 100) updateForm("chief_complaint", v);
              }}
              placeholder="Describe the patient's chief complaint (50-100 words)"
              multiline
              numberOfLines={4}
              maxLength={700}
              data-testid="chief-complaint-input"
            />
            <Text
              style={{
                fontSize: 12,
                color: THEME.colors.textMuted,
                marginTop: 4,
                textAlign: "right",
              }}
            >
              {
                formData.chief_complaint.trim().split(/\s+/).filter(Boolean)
                  .length
              }
              /100 words
            </Text>
          </View>
        </View>

        {/* ─── Faculty Selection ─── */}
        {user?.role === "implant_incharge" ? null : (
          <View style={styles.section}>
            <Text accessibilityRole="header" style={styles.sectionTitle}>{term("Faculty Assignment")}</Text>
            {user?.role === "student" && (
              <View style={styles.fieldContainer}>
                <Text style={styles.label}>
                  {term("Supervising Faculty")}{" "}
                  <Text style={{ color: THEME.colors.danger }}>*</Text>
                </Text>
                <TouchableOpacity accessibilityRole="button"
                  style={styles.dropdown}
                  onPress={() => setShowSupervisorPicker(!showSupervisorPicker)}
                >
                  <Text
                    style={[
                      styles.dropdownText,
                      !formData.supervisor_name && { color: THEME.colors.textMuted },
                    ]}
                  >
                    {formData.supervisor_name || term("Select Supervisor")}
                  </Text>
                  <Ionicons
                    name={showSupervisorPicker ? "chevron-up" : "chevron-down"}
                    size={18}
                    color={THEME.colors.textSecondary}
                  />
                </TouchableOpacity>
                {showSupervisorPicker && (
                  <ScrollView
                    style={styles.dropdownList}
                    nestedScrollEnabled={true}
                  >
                    {supervisors.length === 0 && (
                      <Text style={{ padding: 12, fontSize: 13, color: THEME.colors.textMuted }}>
                        {term("No supervisors found for your department. Please ask your Implant In-Charge or admin to add one.")}
                      </Text>
                    )}
                    {supervisors.map((s) => (
                      <TouchableOpacity accessibilityRole="button"
                        key={s._id || s.id}
                        style={styles.dropdownItem}
                        onPress={() => {
                          updateForm("supervisor_id", s._id || s.id);
                          updateForm("supervisor_name", s.name);
                          setShowSupervisorPicker(false);
                        }}
                      >
                        <Text style={styles.dropdownItemText}>{s.name}</Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                )}
              </View>
            )}
            <View style={styles.fieldContainer}>
              <Text style={styles.label}>
                {term("Implant In-Charge ")}<Text style={{ color: THEME.colors.danger }}>*</Text>
              </Text>
              <TouchableOpacity accessibilityRole="button"
                style={styles.dropdown}
                onPress={() => setShowInchargePicker(!showInchargePicker)}
              >
                <Text
                  style={[
                    styles.dropdownText,
                    !formData.implant_incharge_name && { color: THEME.colors.textMuted },
                  ]}
                >
                  {formData.implant_incharge_name || term("Select Implant In-Charge")}
                </Text>
                <Ionicons
                  name={showInchargePicker ? "chevron-up" : "chevron-down"}
                  size={18}
                  color={THEME.colors.textSecondary}
                />
              </TouchableOpacity>
              {showInchargePicker && (
                <ScrollView
                  style={styles.dropdownList}
                  nestedScrollEnabled={true}
                >
                  {incharges.length === 0 && (
                    <Text style={{ padding: 12, fontSize: 13, color: THEME.colors.textMuted }}>
                      {term("No Implant In-Charges found for your department. Please ask your Implant In-Charge or admin to add one.")}
                    </Text>
                  )}
                  {incharges.map((s) => (
                    <TouchableOpacity accessibilityRole="button"
                      key={s._id || s.id}
                      style={styles.dropdownItem}
                      onPress={() => {
                        updateForm("implant_incharge_id", s._id || s.id);
                        updateForm("implant_incharge_name", s.name);
                        setShowInchargePicker(false);
                      }}
                    >
                      <Text style={styles.dropdownItemText}>{s.name}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              )}
            </View>
          </View>
        )}

        {/* ─── Payment Details ─── */}
        <View style={styles.section}>
          <Text accessibilityRole="header" style={styles.sectionTitle}>Payment Details</Text>
          <View style={styles.fieldContainer}>
            <Text style={styles.label}>
              Receipt Number <Text style={{ color: THEME.colors.danger }}>*</Text>
            </Text>
            <TextInput accessibilityLabel="Receipt Number"
              style={styles.input}
              value={formData.receipt_number}
              onChangeText={(v) => updateForm("receipt_number", v)}
              placeholder="Enter receipt number"
            />
          </View>
          <View style={styles.fieldContainer}>
            <Text style={styles.label}>
              Amount Paid <Text style={{ color: THEME.colors.danger }}>*</Text>
            </Text>
            <TextInput accessibilityLabel="Amount Paid"
              style={styles.input}
              value={formData.amount_paid}
              keyboardType="numeric"
              onChangeText={(v) => updateForm("amount_paid", v)}
              placeholder="Enter amount"
            />
          </View>
        </View>
    </>
  );
}
