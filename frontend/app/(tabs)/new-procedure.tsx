import { THEME } from '@/constants/theme';
import React from 'react';
import { View, Text } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import ScrollView from '@/components/KeyboardAwareScrollView';
import { router as globalRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import BackButton from '../../components/BackButton';
import { useNewCaseSetup } from '../../components/new-case/useNewCaseSetup';
import { useNewCaseForm } from '../../components/new-case/useNewCaseForm';
import { caseSubmit } from '../../components/new-case/caseSubmit';
import { caseProgress, NewCaseProgress } from '../../components/new-case/caseProgress';
import ProgressStrip from '../../components/new-case/ProgressStrip';
import PatientSections from '../../components/new-case/PatientSections';
import CaseTypeSections from '../../components/new-case/CaseTypeSections';
import ScheduleSection from '../../components/new-case/ScheduleSection';
import TreatmentPlanSections from '../../components/new-case/TreatmentPlanSections';
import ClinicalExamSection from '../../components/new-case/ClinicalExamSection';
import LoadingAndUploadSections from '../../components/new-case/LoadingAndUploadSections';
import ChecklistSection from '../../components/new-case/ChecklistSection';
import ExistingImplantFooter from '../../components/new-case/ExistingImplantFooter';
import FinalSections from '../../components/new-case/FinalSections';
import ChecklistTooltip from '../../components/new-case/ChecklistTooltip';
import ImplantsStep from '../../components/new-case/ImplantsStep';
import ReviewStep from '../../components/new-case/ReviewStep';

// ─── Main Component ────────────────────────────────────
/** Route-level error boundary: a render error in Phase 1 / Implant Selection
 * shows the actual message (so it can be screenshotted) with recovery
 * options instead of closing the app. The case itself is already saved as a
 * draft on the server once "Continue to Implant Selection" succeeds. */
export function ErrorBoundary({
  error,
  retry,
}: {
  error: Error;
  retry: () => Promise<void>;
}) {
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: THEME.colors.surface }} edges={["top"]}>
      <View
        style={{
          flex: 1,
          alignItems: "center",
          justifyContent: "center",
          padding: 24,
        }}
        testID="new-procedure-error-boundary"
      >
        <Ionicons name="warning" size={40} color={THEME.colors.danger} />
        <Text
          style={{
            fontSize: 16,
            fontWeight: "700",
            color: THEME.colors.textBody,
            marginTop: 12,
            textAlign: "center",
          }}
        >
          This screen hit an error
        </Text>
        <Text
          style={{
            fontSize: 13,
            color: THEME.colors.textSecondary,
            marginTop: 8,
            textAlign: "center",
          }}
        >
          If you had already continued to Implant Selection, the case is saved
          as a draft — open it from the dashboard.
        </Text>
        <Text
          selectable
          style={{
            fontSize: 12,
            color: THEME.colors.textMuted,
            marginTop: 10,
            textAlign: "center",
          }}
        >
          {String(error?.message || error)}
        </Text>
        <TouchableOpacity accessibilityRole="button"
          onPress={() => retry()}
          style={{
            marginTop: 20,
            backgroundColor: THEME.colors.primary,
            paddingHorizontal: 24,
            paddingVertical: 12,
            borderRadius: 8,
          }}
          testID="new-procedure-retry-btn"
        >
          <Text style={{ color: THEME.colors.textInverse, fontWeight: "700" }}>Try Again</Text>
        </TouchableOpacity>
        <TouchableOpacity accessibilityRole="button"
          onPress={() => globalRouter.replace("/(tabs)/dashboard")}
          style={{ marginTop: 10, paddingHorizontal: 24, paddingVertical: 10 }}
          testID="new-procedure-error-dashboard-btn"
        >
          <Text style={{ color: THEME.colors.textSecondary, fontWeight: "600" }}>
            Go to Dashboard
          </Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

export default function NewProcedureScreen() {
  // Fixed order, before any return. See the note in useNewCaseSetup.
  const setup = useNewCaseSetup();
  const form = useNewCaseForm(setup);
  const progress = {} as { current: NewCaseProgress };
  const submit = caseSubmit({ ...setup, ...form }, progress);
  const base = { ...setup, ...form, ...submit };

  if (setup.step === "implants" && setup.createdProcedureId) {
    return <ImplantsStep c={base} createdProcedureId={setup.createdProcedureId} />;
  }
  if (setup.step === "review" && setup.createdProcedureId) {
    return <ReviewStep c={base} createdProcedureId={setup.createdProcedureId} />;
  }

  progress.current = caseProgress(base);
  const c = { ...base, ...progress.current };
  const {
    formData, isAugCase, isExistingImplantCase, onScrollExisting, scrollRef, showFlowStrip, styles,
  } = c;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: THEME.colors.background }}>
      <ScrollView
        ref={scrollRef}
        style={styles.container}
        contentContainerStyle={{ paddingBottom: 100 }}
        stickyHeaderIndices={showFlowStrip ? [1] : undefined}
        onScroll={showFlowStrip ? onScrollExisting : undefined}
        scrollEventThrottle={64}
      >
        <View style={styles.headerBar}>
          <BackButton />
          <View style={{ flex: 1 }}>
            <Text accessibilityRole="header" style={styles.headerTitle}>
              {formData.implant_procedure_type === "Existing Implant"
                ? "Phase 1 Examination and Case Details"
                : "Phase 1 - Diagnosis and Treatment Planning"}
            </Text>
            {formData.implant_procedure_type !== "Existing Implant" && (
              <Text style={styles.stepIndicator}>
                Step 1 of 2: Case Details
              </Text>
            )}
          </View>
        </View>

        {/* iter-236: sticky progress strip — shows the user where they are
          in the 5-milestone form. A render-cycle-only empty View is mounted
          for cases without a procedure type yet so the JSX tree shape stays
          stable. iter-239: now renders for both routine and Existing
          Implant flows with different milestone labels. */}
          <ProgressStrip c={c} />

          <PatientSections c={c} />

          <CaseTypeSections c={c} />

        {/* iter-233: resume the non-Existing-Implant gated section. Everything
          below (Schedule, Loading Type, CBCT upload, Phase 1 Checklist, Bone
          Graft, Continue button) belongs only to the routine flow; Existing
          Implant cases skip straight to the Medical Assessment + lifted
          submit buttons rendered further down.
          iter-393: also skipped for Pre-Implant Augmentation cases — the
          dedicated aug-schedule + "Create Case" button above already
          handles case creation; the deferred implant-specific sections
          resume later via the augResumeId Phase-1-completion flow. */}
        {!isExistingImplantCase && !isAugCase && (
          <>
          <ScheduleSection c={c} />

          <TreatmentPlanSections c={c} />

          <ClinicalExamSection c={c} />

          <LoadingAndUploadSections c={c} />

          <ChecklistSection c={c} />
          </>
        )}

          <ExistingImplantFooter c={c} />

          <FinalSections c={c} />
      </ScrollView>

      {/* iter-251: clinical-protocol info popover for Phase 1 Checklist items */}
          <ChecklistTooltip c={c} />
    </SafeAreaView>
  );
}
