/**
 * New Case: the read-only recap before submitting (Supervisor and Implant In-Charge).
 */
import { term } from '@/utils/clinic';
import { THEME } from '@/constants/theme';
import React from 'react';
import { View, Text, ActivityIndicator } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import ScrollView from '@/components/KeyboardAwareScrollView';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import api from '../../utils/api';
import BackButton from '../BackButton';
import { usesSitePlan, sitePlanSummary } from '../../constants/sitePlan';
import { CHECKLIST_DATA } from '../../constants/checklist';
import { notify } from '../../utils/toast';
import type { NewCase } from './types';
import type { NewCaseProgress } from './caseProgress';

export default function ReviewStep({ c, createdProcedureId }: { c: Omit<NewCase, keyof NewCaseProgress>; createdProcedureId: string }) {
  const {
    checklistItems, formData, loading, reviewPlan, router, setLoading, setPhase1Done, setStep,
    styles, user,
  } = c;

    const isInchargeUser = user?.role === "implant_incharge";
    // One-click "approve both" only when the In-Charge is also the supervisor
    // (or none is assigned). With a different supervisor, the In-Charge's
    // approval is recorded but the supervisor must still approve separately.
    const isInchargeSelfApproving =
      isInchargeUser &&
      (!formData.supervisor_id || formData.supervisor_id === user?.id);
    const row = (label: string, value?: string | number | null) => {
      if (value === undefined || value === null || value === "") return null;
      return (
        <View key={label} style={{ flexDirection: "row", paddingVertical: 4 }}>
          <Text
            style={{
              width: 150,
              fontSize: 12,
              color: THEME.colors.textMuted,
              fontWeight: "600",
            }}
          >
            {label}
          </Text>
          <Text style={{ flex: 1, fontSize: 13, color: THEME.colors.text }}>
            {String(value)}
          </Text>
        </View>
      );
    };
    const section = (title: string, children: React.ReactNode) => (
      <View
        style={{
          backgroundColor: THEME.colors.surface,
          borderRadius: 10,
          padding: 14,
          marginBottom: 12,
          borderWidth: 1,
          borderColor: THEME.colors.border,
        }}
      >
        <Text
          style={{
            fontSize: 14,
            fontWeight: "700",
            color: THEME.colors.primary,
            marginBottom: 8,
          }}
        >
          {title}
        </Text>
        {children}
      </View>
    );
    const checkedCount = Object.values(checklistItems).filter(Boolean).length;
    const checklistTotal = CHECKLIST_DATA.pre_surgical.items.length;

    const confirmSubmit = async () => {
      setLoading(true);
      try {
        await api.put(`/procedures/${createdProcedureId}`, {
          status: "pending_phase1",
        });
        if (isInchargeUser) {
          try {
            await api.post(`/procedures/${createdProcedureId}/approve`, {
              action: "approve",
              comment: "",
            });
          } catch {}
        }
        if (isInchargeSelfApproving) {
          setPhase1Done(true);
          setStep("implants");
        } else if (isInchargeUser) {
          notify(
            "Submitted",
            term("Your In-Charge approval is recorded. The case now needs the supervisor's approval."),
          );
          router.replace("/(tabs)/dashboard");
        } else {
          notify("Success", "Case submitted for approval.");
          router.replace("/(tabs)/dashboard");
        }
      } catch (e: any) {
        notify("Error", e.response?.data?.detail || "Failed to submit");
      } finally {
        setLoading(false);
      }
    };

    return (
      <SafeAreaView
        style={{ flex: 1, backgroundColor: THEME.colors.background }}
        data-testid="step-review-view"
      >
        <View style={styles.stepHeader}>
          <BackButton
            onPress={() => setStep("implants")}
            testID="review-back-btn"
          />
          <Text style={styles.stepTitle}>Review Phase 1</Text>
        </View>
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: 16, paddingBottom: 16 }}
        >
          <View
            style={{
              backgroundColor: THEME.colors.primaryLight,
              borderRadius: 8,
              padding: 10,
              marginBottom: 14,
            }}
          >
            <Text style={{ fontSize: 12, color: THEME.colors.primaryDark }}>
              {isInchargeSelfApproving
                ? term("Submitting will auto-approve Phase 1 for both Supervisor and Implant In-Charge — check everything below before confirming.")
                : "Your Phase 1 approval is auto-recorded on submit. Check everything below before confirming."}
            </Text>
          </View>

          {section(
            "Case Details",
            <>
              {row("Patient", formData.patient_name)}
              {row(
                "Age / Sex",
                [formData.age, formData.sex].filter(Boolean).join(" / "),
              )}
              {row("Registration #", formData.registration_number)}
              {row("Chief Complaint", formData.chief_complaint)}
              {row(term("Supervisor"), formData.supervisor_name)}
              {row(term("Implant In-Charge"), formData.implant_incharge_name)}
              {row(
                "Date / Time",
                [formData.procedure_date, formData.procedure_time]
                  .filter(Boolean)
                  .join(" "),
              )}
              {row("Amount Paid", formData.amount_paid)}
            </>,
          )}

          {section(
            "Treatment Plan",
            <>
              {row("Procedure Type", formData.implant_procedure_type)}
              {row("Number of Implants", formData.num_implants)}
              {/* Dec 2026: per-site plan summary */}
              {usesSitePlan(formData.implant_procedure_type) &&
                row("Site Plan", sitePlanSummary(formData.site_plan || {}))}
              {row(
                "Missing Teeth (FDI)",
                (formData.missing_teeth || []).join(", "),
              )}
              {row("Prosthetic Plan", formData.prosthetic_plan)}
              {row("Loading Type", (formData.loading_type || []).join(", "))}
              {row("Arch", formData.arch)}
            </>,
          )}

          {section(
            "Clinical Examination",
            <>
              {row("Occlusocervical Height", formData.occlusocervical_height)}
              {row("Mesiodistal Space", formData.mesiodistal_space)}
              {row("Ridge Contour", formData.ridge_contour)}
              {row("Soft Tissue Thickness", formData.soft_tissue_thickness)}
              {row("Keratinized Mucosa", formData.keratinized_mucosa)}
              {row(
                "Per-tooth measurements",
                Object.keys(formData.edentulous_site_measurements || {}).length
                  ? `${Object.keys(formData.edentulous_site_measurements).length} tooth site(s) recorded`
                  : null,
              )}
            </>,
          )}

          {section(
            "Medical Assessment & Checklist",
            <>
              {Object.entries(formData.medical_assessment || {}).map(([k, v]) =>
                row(k.replace(/_/g, " "), v as string),
              )}
              {row(
                "Pre-Surgical Checklist",
                `${checkedCount} of ${checklistTotal} items checked`,
              )}
            </>,
          )}

          {section(
            "Implant Plan",
            reviewPlan.length === 0 ? (
              <Text style={{ fontSize: 13, color: THEME.colors.textMuted }}>
                No implants added yet.
              </Text>
            ) : (
              <>
                {reviewPlan.map((p: any, idx: number) => (
                  <View
                    key={idx}
                    style={{
                      flexDirection: "row",
                      paddingVertical: 4,
                      borderBottomWidth: idx < reviewPlan.length - 1 ? 1 : 0,
                      borderBottomColor: THEME.colors.borderLight,
                    }}
                  >
                    <Text
                      style={{
                        width: 60,
                        fontSize: 13,
                        fontWeight: "700",
                        color: THEME.colors.primary,
                      }}
                    >
                      #{p.position}
                    </Text>
                    <Text style={{ flex: 1, fontSize: 13, color: THEME.colors.text }}>
                      {p.brand} {p.system} — {p.diameter}×{p.length}mm
                    </Text>
                  </View>
                ))}
              </>
            ),
          )}
        </ScrollView>
        <View style={styles.submitContainer}>
          <TouchableOpacity accessibilityRole="button"
            style={
              loading ? { ...styles.submitBtn, opacity: 0.6 } : styles.submitBtn
            }
            onPress={confirmSubmit}
            disabled={loading}
            data-testid="confirm-review-submit-btn"
          >
            {loading ? (
              <ActivityIndicator color={THEME.colors.textInverse} />
            ) : (
              <>
                <Ionicons name="checkmark-circle" size={20} color={THEME.colors.textInverse} />
                <Text style={styles.submitBtnText}>
                  {isInchargeSelfApproving
                    ? "Confirm & Mark Done"
                    : "Confirm & Submit"}
                </Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
}
