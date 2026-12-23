/**
 * New Case: step 2, implant selection.
 */
import { tt } from '@/utils/clinic';
import { THEME } from '@/constants/theme';
import React from 'react';
import { View, Text, Alert } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import ScrollView from '@/components/KeyboardAwareScrollView';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import api from '../../utils/api';
import BackButton from '../BackButton';
import CaseImplantPlanning from '../CaseImplantPlanning';
import PredictiveRiskCard from '../PredictiveRiskCard';
import { validateImplantSelection } from '../../utils/implantValidation';
import ClinicalDiagnosisCard from '../ClinicalDiagnosisCard';
import { notify } from '../../utils/toast';
import type { NewCase } from './types';
import type { NewCaseProgress } from './caseProgress';

export default function ImplantsStep({ c, createdProcedureId }: { c: Omit<NewCase, keyof NewCaseProgress>; createdProcedureId: string }) {
  const {
    formData, isPlanComplete, phase1Diagnosis, phase1Done, router, setCreatedProcedureId,
    setIsDraftResume, setIsPlanComplete, setPhase1Diagnosis, setReviewPlan, setStep, styles, user,
  } = c;

    return (
      <SafeAreaView
        style={{ flex: 1, backgroundColor: THEME.colors.background }}
        data-testid="step2-implant-selection-view"
      >
        <View style={styles.stepHeader}>
          <BackButton
            onPress={() => {
              setStep("details");
              setIsDraftResume(false);
            }}
            testID="step2-back-btn"
          />
          <Text style={styles.stepTitle}>Step 2: Implant Selection</Text>
          <TouchableOpacity accessibilityRole="button"
            style={{
              marginLeft: "auto",
              flexDirection: "row",
              alignItems: "center",
              backgroundColor: THEME.colors.dangerLight,
              borderRadius: 8,
              paddingHorizontal: 10,
              paddingVertical: 6,
              gap: 4,
            }}
            onPress={() => {
              Alert.alert(
                "Delete Draft",
                "Are you sure you want to delete this draft case?",
                [
                  { text: "Cancel" },
                  {
                    text: "Delete",
                    style: "destructive",
                    onPress: async () => {
                      try {
                        await api.delete(`/procedures/${createdProcedureId}`);
                        setCreatedProcedureId(null);
                        setIsDraftResume(false);
                        setStep("details");
                        router.replace("/(tabs)/dashboard");
                      } catch (e: any) {
                        notify(
                          "Error",
                          e.response?.data?.detail || "Failed to delete",
                        );
                      }
                    },
                  },
                ],
              );
            }}
            data-testid="delete-draft-btn"
          >
            <Ionicons name="trash-outline" size={16} color={THEME.colors.danger} />
            <Text style={{ fontSize: 12, fontWeight: "600", color: THEME.colors.danger }}>
              Delete
            </Text>
          </TouchableOpacity>
        </View>
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ paddingBottom: 16 }}
          nestedScrollEnabled={true}
        >
          <PredictiveRiskCard
            procedureType={formData.implant_procedure_type}
            boneType={null}
            toothRegion={null}
          />
          <CaseImplantPlanning
            procedureId={createdProcedureId}
            procedureType={formData.implant_procedure_type}
            sitePlan={formData.site_plan}
            procedureStatus="draft"
            isOwner={true}
            userRole={user?.role || "student"}
            readOnly={false}
            medicalAssessment={formData.medical_assessment}
            teethPresent={formData.teeth_present}
            missingTeeth={formData.missing_teeth}
            onPlanUpdated={(plans, isComplete) => setIsPlanComplete(isComplete)}
            onBridgeConfirmed={async (info) => {
              // Persist the default prosthesis on the procedure so Phase 2 can pre-fill it.
              // Student edits draft procedures via PUT (edit-fields is reviewer-only).
              try {
                await api.put(`/procedures/${createdProcedureId}`, {
                  bridge_design: info.design,
                  bridge_material: info.material,
                  bridge_pontics: info.pontics,
                  bridge_implants: info.implants,
                });
              } catch (err) {
                // Non-fatal — UI Alert already shown; reviewer can re-enter in Phase 2.
                console.warn("bridge_design save failed", err);
              }
            }}
          />
                    {/* iter-455: Atlas-derived Phase 1 Clinical Diagnosis — mandatory before submission */}
          {!!createdProcedureId && (
            <ClinicalDiagnosisCard
              procedureId={createdProcedureId}
              initial={phase1Diagnosis}
              onChange={setPhase1Diagnosis}
            />
          )}
        </ScrollView>
        <View style={styles.submitContainer}>
          {phase1Done ? (
            <View
              style={{ alignItems: "center", paddingVertical: 8 }}
              testID="phase1-done-success"
            >
              <View
                style={{
                  paddingHorizontal: 28,
                  paddingVertical: 12,
                  borderRadius: 999,
                  backgroundColor: THEME.colors.successLight,
                  borderWidth: 1.5,
                  borderColor: THEME.colors.success,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                }}
              >
                <Ionicons name="checkmark-circle" size={20} color={THEME.colors.successDark} />
                <Text
                  style={{
                    fontSize: 15,
                    fontWeight: "800",
                    color: THEME.colors.successDark,
                    letterSpacing: 0.5,
                  }}
                >
                  Approved
                </Text>
              </View>
              <TouchableOpacity accessibilityRole="button"
                onPress={() =>
                  router.replace(`/procedures/${createdProcedureId}`)
                }
                style={{ marginTop: 14 }}
                testID="phase1-view-case-link"
              >
                <Text
                  style={{
                    color: THEME.colors.primary,
                    fontWeight: "600",
                    fontSize: 14,
                    textDecorationLine: "underline",
                  }}
                >
                  View Case
                </Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={{ width: "100%" }}>
              <TouchableOpacity accessibilityRole="button"
                style={[
                  styles.submitBtn,
                  !isPlanComplete && {
                    backgroundColor: THEME.colors.iconMuted,
                    opacity: 0.5,
                  },
                ]}
                disabled={!isPlanComplete}
                data-testid="submit-for-approval"
                onPress={async () => {
                  // Final clinical-correlation summary before submission (Q2=c — also done live).
                  let fetchedPlan: any[] = [];
                   // iter-455: diagnosis must exist and be non-empty before submission.
              if (!phase1Diagnosis?.text?.trim()) {
                notify('Diagnosis required', 'Please generate and review the Clinical Diagnosis before submitting the case.');
                return;
              }
                  try {
                    const planRes = await api.get(
                      `/procedures/${createdProcedureId}/implant-plan`,
                    );
                    fetchedPlan = planRes.data?.implant_plans || [];
                    const positions: string[] = fetchedPlan.map(
                      (p: any) => p.position,
                    );
                    const finalCheck = validateImplantSelection(
                      formData.implant_procedure_type,
                      formData.teeth_present,
                      positions,
                    );
                    if (finalCheck.block) {
                      notify("Cannot submit", finalCheck.block);
                      return;
                    }
                    if (finalCheck.bridgeCandidates.length > 0) {
                      const lines = finalCheck.bridgeCandidates
                        .map(
                          (c) =>
                            `• ${c.implants.join(", ")} → ${c.pontics.join(", ")} as pontic`,
                        )
                        .join("\n");
                      // Non-blocking — already prompted live, just remind on submit.
                      notify(
                        "Bridge prosthesis indicated",
                        tt`Implant-supported bridge configurations detected:\n\n${lines}\n\nThe student / supervisor will confirm the final prosthesis in Phase 2.`,
                      );
                    }
                    if (finalCheck.cantileverCandidates.length > 0) {
                      const lines = finalCheck.cantileverCandidates
                        .map(
                          (c) =>
                            `• Tooth ${c.pontic} (anchored on implant ${c.implant})`,
                        )
                        .join("\n");
                      notify(
                        "Cantilever pontic warning",
                        `Cantilever pontics detected — review crown-to-implant ratio and occlusal load before proceeding:\n\n${lines}`,
                      );
                    }
                  } catch {
                    // Plan endpoint failed — don't block submission, but log.
                  }

                  // iter-348: Supervisor / Implant In-Charge self-created cases
                  // get auto-approved on submit with no independent second
                  // reviewer — route them through a Review screen first instead
                  // of a bare confirm dialog. Students always get real dual
                  // approval later, so they keep the plain confirm.
                  if (
                    user?.role === "supervisor" ||
                    user?.role === "implant_incharge"
                  ) {
                    setReviewPlan(fetchedPlan);
                    setStep("review");
                    return;
                  }

                  Alert.alert(
                    "Submit for Approval",
                    "Are you sure you want to submit this case?",
                    [
                      { text: "Cancel" },
                      {
                        text: "Submit",
                        onPress: async () => {
                          try {
                            await api.put(`/procedures/${createdProcedureId}`, {
                              status: "pending_phase1",
                            });
                            notify(
                              "Success",
                              "Case submitted for approval.",
                            );
                            router.replace("/(tabs)/dashboard");
                          } catch (e: any) {
                            notify(
                              "Error",
                              e.response?.data?.detail || "Failed to submit",
                            );
                          }
                        },
                      },
                    ],
                  );
                }}
              >
                <Ionicons
                  name={isPlanComplete ? "checkmark-circle" : "lock-closed"}
                  size={20}
                  color={THEME.colors.textInverse}
                />
                <Text style={styles.submitBtnText}>
                  {user?.role === "implant_incharge"
                    ? "Done"
                    : "Submit for Approval"}
                </Text>
              </TouchableOpacity>
              {!isPlanComplete && (
                <Text
                  style={{
                    fontSize: 12,
                    color: THEME.colors.danger,
                    textAlign: "center",
                    marginTop: 8,
                    fontWeight: "600",
                  }}
                  data-testid="incomplete-implant-warning"
                >
                  Please select implants for all missing teeth to activate
                  submission.
                </Text>
              )}
            </View>
          )}
        </View>
      </SafeAreaView>
    );
}
