/**
 * New Case: Procedure information and the prosthetic treatment plan.
 */
import { THEME } from '@/constants/theme';
import React from 'react';
import { View, Text, TextInput } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import FdiAnatomicalChart from '../FdiAnatomicalChart';
import SitePlanSection from '../SitePlanSection';
import { isMultipleImplants, SitePlan, SiteType, SITE_TYPE_COLORS, SITE_TYPE_SHORT, usesSitePlan } from '../../constants/sitePlan';
import ZygomaPterygoidPhase1Form, { ZygomaPterygoidPhase1Data } from '../ZygomaPterygoidPhase1Form';
import GroupedDescDropdown from '../GroupedDescDropdown';
import { PROCEDURE_TYPES, isImplantOverdenture, OVERDENTURE_TYPES, SURGERY_APPROACH_TYPES, isGuidedApproach, GUIDED_SURGERY_TYPES, STATIC_GUIDE_TYPES, SLEEVE_TYPES, DYNAMIC_NAV_SYSTEMS, PROCEDURES_WITH_NUM_IMPLANTS_QUESTION, isZygomaPterygoidProcedure, isZygomaFullArchProcedure, PHASE1_ATTACHMENT_TYPE_OPTIONS, needsConventionalImplantLocation } from '../../constants/checklist';
import { SC_ABUTMENT_TYPE_OPTIONS, SC_RETENTION_TYPE_OPTIONS, SC_CROWN_MATERIAL_OPTIONS } from '../../constants/singleConventional';
import { getEffectiveWorkflow, GROUP_A_PROSTHESIS_TYPE_OPTIONS, GROUP_A_ABUTMENT_TYPE_OPTIONS, GROUP_A_RETENTION_OPTIONS, GROUP_A_CROWN_MATERIAL_OPTIONS, getGroupBPlanOptions, GROUP_C_PROSTHETIC_PLAN_OPTIONS } from '../../constants/prosthesisWorkflows';
import { Dropdown } from './controls';
import { s_zyg_arch } from './styles';
import type { NewCase } from './types';

export default function TreatmentPlanSections({ c }: { c: NewCase }) {
  const {
    formData, isAugCase, isConventionalImplant, isExistingImplantCase, isFullArch, isNonFullArch,
    isOverdentureNonFullArch, onExistingStepLayout, prostheticOptions, showFlowStrip, styles,
    updateForm,
  } = c;

  return (
    <>
            {/* ─── Procedure Type ─── */}
            {/* Product-decision reorder: Procedure Information now renders AFTER
          Schedule (and before Type of Loading) — order is Payment Details →
          Schedule → Procedure Information → Type of Loading → CBCT →
          Intraoral Photo → Phase 1 Checklist → Medical Assessment. Pure
          relocation of this block; no internal behavior changed. The
          Prosthetic Treatment Plan / FDI chart / Clinical Examination /
          Occlusal Analysis / Full-Arch Atrophy / Aesthetic Risk block reads
          formData.implant_procedure_type / isFullArch / isNonFullArch /
          prostheticOptions, so it was moved to render right after this
          block (below), not left in its old spot above Schedule. */}
            <View style={styles.section}>
              <Text accessibilityRole="header" style={styles.sectionTitle}>Procedure Information</Text>
              <Dropdown
                label="Type of Implant Procedure"
                value={formData.implant_procedure_type}
                options={PROCEDURE_TYPES}
                onChange={(v) => {
                  updateForm("implant_procedure_type", v);
                  updateForm("arch", "");
                  // iter-307: reset the Number-of-Implants sub-question and
                  // any previously-picked Prosthetic Plan when the procedure
                  // type changes, since both depend on the new type.
                  updateForm("num_implants", "");
                  updateForm("prosthetic_plan", "");
                  updateForm("prosthetic_plan_other", "");
                  updateForm("type_of_provisional", "");
                  updateForm("type_of_provisional_other", "");
                  updateForm("sc_abutment_type", "");
                  updateForm("sc_abutment_type_other", "");
                  updateForm("sc_retention_type", "");
                  updateForm("sc_retention_type_other", "");
                  updateForm("sc_crown_material", "");
                  updateForm("sc_crown_material_other", "");
                  updateForm("ma_prosthesis_type", "");
                  updateForm("ma_prosthesis_type_other", "");
                  updateForm("ma_abutment_type", "");
                  updateForm("ma_abutment_type_other", "");
                  updateForm("ma_retention_type", "");
                  updateForm("ma_retention_type_other", "");
                  updateForm("ma_crown_material", "");
                  updateForm("ma_crown_material_other", "");
                  updateForm("fa_prosthetic_plan", "");
                  updateForm("fa_prosthetic_plan_other", "");
                  updateForm("zp_prosthetic_plan", "");
                  updateForm("zp_prosthetic_plan_other", "");
                  updateForm("zygoma_pterygoid_data", null);
                  updateForm("zygoma_pterygoid_configuration", undefined);
                  updateForm("conventional_implant_locations", []);
                  // iter-328: also reset Sinus Lift sub-fields whenever the
                  // top-level procedure type changes so leftover values don't
                  // persist into a non-sinus-lift case.
                  updateForm("sinus_lift_type", "");
                  updateForm("bone_graft_material_details", "");
                  // Dec 2026: the Site Plan depends on the procedure type.
                  updateForm("site_plan", {});
                  updateForm("overdenture_type", "");
                  // iter-387: Tooth Supported Guide is not offered for full-arch
                  // procedures; Existing Implant hides the whole approach cascade.
                  if (
                    [
                      "All on 4",
                      "All on 6",
                      "All on X",
                      "Implant Overdenture",
                    ].includes(v) &&
                    formData.static_guide_type === "Tooth Supported Guide"
                  ) {
                    updateForm("static_guide_type", "");
                    updateForm("sleeve_type", "");
                  }
                  if (v === "Existing Implant") {
                    updateForm("procedure_surgery_type", "");
                    updateForm("guided_surgery_type", "");
                    updateForm("static_guide_type", "");
                    updateForm("sleeve_type", "");
                    updateForm("dynamic_nav_system", "");
                  }
                }}
                required
              />

              {/* iter-Jun-2026: Implant Overdenture → mandatory "Type of Overdenture"
            sub-question, rendered directly below the procedure picker and
            above the surgical-approach "Procedure Type" cascade. */}
              {isImplantOverdenture(formData.implant_procedure_type) && (
                <Dropdown
                  label="Type of Overdenture"
                  value={formData.overdenture_type}
                  options={OVERDENTURE_TYPES}
                  onChange={(v) => updateForm("overdenture_type", v)}
                  required
                  data-testid="overdenture-type-dropdown"
                />
              )}

              {/* iter-387: Surgical-approach cascade — Procedure Type → Type of
            Guided Surgery → (Static Guide path | Dynamic Navigation path).
            Hidden for Existing Implant (no new surgery planned). */}
              {!!formData.implant_procedure_type &&
                formData.implant_procedure_type !== "Existing Implant" && (
                  <Dropdown
                    label="Procedure Type"
                    value={formData.procedure_surgery_type}
                    options={SURGERY_APPROACH_TYPES}
                    onChange={(v) => {
                      updateForm("procedure_surgery_type", v);
                      updateForm("guided_surgery_type", "");
                      updateForm("static_guide_type", "");
                      updateForm("sleeve_type", "");
                      updateForm("dynamic_nav_system", "");
                    }}
                    required
                    data-testid="procedure-surgery-type-dropdown"
                  />
                )}
              {isGuidedApproach(formData.procedure_surgery_type) &&
                formData.implant_procedure_type !== "Existing Implant" && (
                  <Dropdown
                    label="Type of Guided Surgery"
                    value={formData.guided_surgery_type}
                    options={GUIDED_SURGERY_TYPES}
                    onChange={(v) => {
                      updateForm("guided_surgery_type", v);
                      updateForm("static_guide_type", "");
                      updateForm("sleeve_type", "");
                      updateForm("dynamic_nav_system", "");
                    }}
                    required
                    data-testid="guided-surgery-type-dropdown"
                  />
                )}
              {formData.guided_surgery_type === "Static Guide" &&
                isGuidedApproach(formData.procedure_surgery_type) && (
                  <Dropdown
                    label="Type of Static Guide"
                    value={formData.static_guide_type}
                    options={
                      ["All on 4", "All on 6", "All on X"].includes(
                        formData.implant_procedure_type,
                      )
                        ? STATIC_GUIDE_TYPES.filter(
                            (o) => o !== "Tooth Supported Guide",
                          )
                        : STATIC_GUIDE_TYPES
                    }
                    onChange={(v) => {
                      updateForm("static_guide_type", v);
                      updateForm("sleeve_type", "");
                    }}
                    required
                    data-testid="static-guide-type-dropdown"
                  />
                )}
              {formData.guided_surgery_type === "Static Guide" &&
                !!formData.static_guide_type && (
                  <Dropdown
                    label="Type of Sleeve"
                    value={formData.sleeve_type}
                    options={SLEEVE_TYPES}
                    onChange={(v) => updateForm("sleeve_type", v)}
                    required
                    data-testid="sleeve-type-dropdown"
                  />
                )}
              {formData.guided_surgery_type === "Dynamic Navigation" &&
                isGuidedApproach(formData.procedure_surgery_type) && (
                  <Dropdown
                    label="Dynamic Navigation Surgery System"
                    value={formData.dynamic_nav_system}
                    options={DYNAMIC_NAV_SYSTEMS}
                    onChange={(v) => updateForm("dynamic_nav_system", v)}
                    required
                    data-testid="dynamic-nav-system-dropdown"
                  />
                )}
              {/* iter-328: Sinus Lift cascade — Type of Sinus Lift dropdown
            renders directly under the procedure-type picker and only
            when Sinus Lift is the chosen type. Required. */}
              {/* Dec 2026: the sinus lift (none / indirect / direct) is now
                  chosen per site in the Site Plan below the FDI chart, since
                  not every marked site needs one. */}

              {/* iter-307: "Number of Implants" sub-question — only shown for
            Immediate / PET / GBR / Guided Surgery / Sinus Lift procedure
            types. The answer drives the Prosthetic Plan dropdown below. */}
              {PROCEDURES_WITH_NUM_IMPLANTS_QUESTION.has(
                formData.implant_procedure_type,
              ) && (
                <Dropdown
                  label="Number of Implants"
                  value={formData.num_implants}
                  options={["Single Implant", "Multiple Implants"]}
                  onChange={(v) => {
                    updateForm("num_implants", v);
                    // Prosthetic Plan must reset because its option set
                    // changes between Single and Multiple.
                    updateForm("prosthetic_plan", "");
                    updateForm("prosthetic_plan_other", "");
                  }}
                  required
                />
              )}

              {/* iter-328: Bone graft material details — multiline note
            (≤150 char soft limit) collected on every Sinus Lift case.
            Required. Counter sits beneath the input for clear UX. */}
              {formData.implant_procedure_type === "Sinus Lift" && (
                <View style={styles.fieldContainer}>
                  <Text style={styles.label}>
                    Details of Bone Graft Material{" "}
                    <Text style={{ color: THEME.colors.danger }}>*</Text>
                  </Text>
                  <TextInput accessibilityLabel="Details of Bone Graft Material"
                    style={[
                      styles.input,
                      { minHeight: 80, textAlignVertical: "top" },
                    ]}
                    value={formData.bone_graft_material_details}
                    onChangeText={(v) =>
                      updateForm("bone_graft_material_details", v.slice(0, 150))
                    }
                    placeholder="e.g. Bio-Oss xenograft 0.5 g + autogenous bone shavings, covered with collagen membrane"
                    multiline
                    numberOfLines={3}
                    maxLength={150}
                    data-testid="bone-graft-material-details-input"
                  />
                  <Text
                    style={{
                      fontSize: 12,
                      color: THEME.colors.textMuted,
                      marginTop: 4,
                      textAlign: "right",
                    }}
                  >
                    {(formData.bone_graft_material_details || "").length} / 150
                  </Text>
                </View>
              )}
              {/* iter-Feb-2026: Zygoma & Pterygoid Advanced Workflow — surfaces
                  when one of the 4 advanced maxillary procedure types is selected.
                  Renders as a self-contained extended Phase 1 form and persists
                  data under formData.zygoma_pterygoid_data (nested dict). */}
              {isZygomaPterygoidProcedure(formData.implant_procedure_type) && (
                <View style={{ marginTop: 8 }}>
                  <ZygomaPterygoidPhase1Form
                    procedureType={formData.implant_procedure_type}
                    value={{
                      ...(formData.zygoma_pterygoid_data || {}),
                      configuration:
                        formData.zygoma_pterygoid_configuration ||
                        (formData.zygoma_pterygoid_data as any)?.configuration,
                    }}
                    onChange={(next: ZygomaPterygoidPhase1Data) => {
                      updateForm("zygoma_pterygoid_data", next);
                      // Also mirror the top-level configuration for validation.
                      if (next.configuration !== undefined) {
                        updateForm(
                          "zygoma_pterygoid_configuration",
                          next.configuration,
                        );
                      }
                    }}
                  />
                </View>
              )}

              {/* iter-235: hide the Arch dropdown for Existing Implant — it lives
            inside the ExistingImplantSection between Type of Implant Procedure
            Done and Implant Selection instead. */}
              {isFullArch &&
                !isExistingImplantCase &&
                (isZygomaFullArchProcedure(formData.implant_procedure_type) ? (
                  // iter-Feb-2026 (v3): Zygoma implants are anatomically maxillary-
                  // only. Lock the Arch to "Maxillary" (read-only chip) and skip
                  // the Mandibular option entirely.
                  <View style={styles.fieldContainer}>
                    <Text style={styles.label}>
                      Arch <Text style={{ color: THEME.colors.danger }}>*</Text>
                    </Text>
                    <View
                      style={s_zyg_arch.lockedChip}
                      testID="arch-locked-maxillary"
                    >
                      <Ionicons name="lock-closed" size={14} color={THEME.colors.purple} />
                      <Text style={s_zyg_arch.lockedText}>
                        Maxillary (locked — Zygoma cases are maxillary-only)
                      </Text>
                    </View>
                  </View>
                ) : (
                  <Dropdown
                    label="Arch"
                    value={formData.arch}
                    options={["Maxillary", "Mandibular"]}
                    onChange={(v) => updateForm("arch", v)}
                    required
                    data-testid="arch-dropdown"
                  />
                ))}
            </View>

            {formData.implant_procedure_type !== "Existing Implant" &&
              !isAugCase && (
                <>
                  {/* ─── Prosthetic Treatment Plan ─── (moved here per iter-134; now appears
            BEFORE the FDI chart so that an Overdenture-with-Attachment choice
            can flip the case into a full-arch protocol and skip teeth selection.) */}
                  {/* iter-Feb-2026 — For pure Single Conventional Implant cases the
            legacy single dropdown is replaced by a 3-part flow (Abutment /
            Retention / Crown Material). All other procedure types keep the
            existing single Prosthetic-Plan dropdown. */}
                  {getEffectiveWorkflow(
                    formData.implant_procedure_type,
                    formData.num_implants,
                  ) === "SC" ? (
                    // iter-Feb-2026 / -C — SC (pure or overlap+Single) → 3-part flow.
                    <View
                      style={styles.section}
                      onLayout={
                        showFlowStrip ? onExistingStepLayout(1) : undefined
                      }
                    >
                      <Text accessibilityRole="header" style={styles.sectionTitle}>
                        Prosthetic Treatment Plan
                      </Text>
                      <GroupedDescDropdown
                        label="1. Abutment Type"
                        required
                        value={formData.sc_abutment_type}
                        onChange={(v) => {
                          updateForm("sc_abutment_type", v);
                          if (v !== "Other")
                            updateForm("sc_abutment_type_other", "");
                        }}
                        options={SC_ABUTMENT_TYPE_OPTIONS}
                        testID="sc-abutment-type-dropdown"
                      />
                      {formData.sc_abutment_type === "Other" && (
                        <View style={styles.fieldContainer}>
                          <Text style={styles.label}>
                            Specify Abutment Type{" "}
                            <Text style={{ color: THEME.colors.danger }}>*</Text>
                          </Text>
                          <TextInput accessibilityLabel="Specify Abutment Type"
                            style={styles.input}
                            value={formData.sc_abutment_type_other}
                            onChangeText={(v) =>
                              updateForm("sc_abutment_type_other", v)
                            }
                            placeholder="Enter custom abutment type"
                            multiline
                            data-testid="sc-abutment-type-other-input"
                          />
                        </View>
                      )}
                      <GroupedDescDropdown
                        label="2. Type of Retention"
                        required
                        value={formData.sc_retention_type}
                        onChange={(v) => {
                          updateForm("sc_retention_type", v);
                          if (v !== "Other")
                            updateForm("sc_retention_type_other", "");
                        }}
                        options={SC_RETENTION_TYPE_OPTIONS}
                        testID="sc-retention-type-dropdown"
                      />
                      {formData.sc_retention_type === "Other" && (
                        <View style={styles.fieldContainer}>
                          <Text style={styles.label}>
                            Specify Type of Retention{" "}
                            <Text style={{ color: THEME.colors.danger }}>*</Text>
                          </Text>
                          <TextInput accessibilityLabel="Specify Type of Retention"
                            style={styles.input}
                            value={formData.sc_retention_type_other}
                            onChangeText={(v) =>
                              updateForm("sc_retention_type_other", v)
                            }
                            placeholder="Enter custom retention"
                            multiline
                            data-testid="sc-retention-type-other-input"
                          />
                        </View>
                      )}
                      <GroupedDescDropdown
                        label="3. Crown Material"
                        required
                        value={formData.sc_crown_material}
                        onChange={(v) => {
                          updateForm("sc_crown_material", v);
                          if (v !== "Other")
                            updateForm("sc_crown_material_other", "");
                        }}
                        options={SC_CROWN_MATERIAL_OPTIONS}
                        testID="sc-crown-material-dropdown"
                      />
                      {formData.sc_crown_material === "Other" && (
                        <View style={styles.fieldContainer}>
                          <Text style={styles.label}>
                            Specify Crown Material{" "}
                            <Text style={{ color: THEME.colors.danger }}>*</Text>
                          </Text>
                          <TextInput accessibilityLabel="Specify Crown Material"
                            style={styles.input}
                            value={formData.sc_crown_material_other}
                            onChangeText={(v) =>
                              updateForm("sc_crown_material_other", v)
                            }
                            placeholder="Enter custom crown material"
                            multiline
                            data-testid="sc-crown-material-other-input"
                          />
                        </View>
                      )}
                    </View>
                  ) : getEffectiveWorkflow(
                      formData.implant_procedure_type,
                      formData.num_implants,
                    ) === "A" ? (
                    // iter-Feb-2026-B — Group A: Multiple Conv / Pterygoid + Conv → 4-part flow.
                    <View
                      style={styles.section}
                      onLayout={
                        showFlowStrip ? onExistingStepLayout(1) : undefined
                      }
                    >
                      <Text accessibilityRole="header" style={styles.sectionTitle}>
                        Prosthetic Treatment Plan
                      </Text>
                      <GroupedDescDropdown
                        label="1. Prosthesis Type"
                        required
                        value={formData.ma_prosthesis_type}
                        onChange={(v) => {
                          updateForm("ma_prosthesis_type", v);
                          if (v !== "Other")
                            updateForm("ma_prosthesis_type_other", "");
                        }}
                        options={GROUP_A_PROSTHESIS_TYPE_OPTIONS}
                        testID="ma-prosthesis-type-dropdown"
                      />
                      {formData.ma_prosthesis_type === "Other" && (
                        <View style={styles.fieldContainer}>
                          <Text style={styles.label}>
                            Specify Prosthesis Type{" "}
                            <Text style={{ color: THEME.colors.danger }}>*</Text>
                          </Text>
                          <TextInput accessibilityLabel="Specify Prosthesis Type"
                            style={styles.input}
                            value={formData.ma_prosthesis_type_other}
                            onChangeText={(v) =>
                              updateForm("ma_prosthesis_type_other", v)
                            }
                            placeholder="Enter custom prosthesis type"
                            multiline
                            data-testid="ma-prosthesis-type-other-input"
                          />
                        </View>
                      )}
                      <GroupedDescDropdown
                        label="2. Abutment Type"
                        required
                        value={formData.ma_abutment_type}
                        onChange={(v) => {
                          updateForm("ma_abutment_type", v);
                          if (v !== "Other")
                            updateForm("ma_abutment_type_other", "");
                        }}
                        options={GROUP_A_ABUTMENT_TYPE_OPTIONS}
                        testID="ma-abutment-type-dropdown"
                      />
                      {formData.ma_abutment_type === "Other" && (
                        <View style={styles.fieldContainer}>
                          <Text style={styles.label}>
                            Specify Abutment Type{" "}
                            <Text style={{ color: THEME.colors.danger }}>*</Text>
                          </Text>
                          <TextInput accessibilityLabel="Specify Abutment Type"
                            style={styles.input}
                            value={formData.ma_abutment_type_other}
                            onChangeText={(v) =>
                              updateForm("ma_abutment_type_other", v)
                            }
                            placeholder="Enter custom abutment type"
                            multiline
                            data-testid="ma-abutment-type-other-input"
                          />
                        </View>
                      )}
                      <GroupedDescDropdown
                        label="3. Type of Retention"
                        required
                        value={formData.ma_retention_type}
                        onChange={(v) => {
                          updateForm("ma_retention_type", v);
                          if (v !== "Other")
                            updateForm("ma_retention_type_other", "");
                        }}
                        options={GROUP_A_RETENTION_OPTIONS}
                        testID="ma-retention-type-dropdown"
                      />
                      {formData.ma_retention_type === "Other" && (
                        <View style={styles.fieldContainer}>
                          <Text style={styles.label}>
                            Specify Retention Type{" "}
                            <Text style={{ color: THEME.colors.danger }}>*</Text>
                          </Text>
                          <TextInput accessibilityLabel="Specify Retention Type"
                            style={styles.input}
                            value={formData.ma_retention_type_other}
                            onChangeText={(v) =>
                              updateForm("ma_retention_type_other", v)
                            }
                            placeholder="Enter custom retention type"
                            multiline
                            data-testid="ma-retention-type-other-input"
                          />
                        </View>
                      )}
                      <GroupedDescDropdown
                        label="4. Crown/Bridge Material"
                        required
                        value={formData.ma_crown_material}
                        onChange={(v) => {
                          updateForm("ma_crown_material", v);
                          if (v !== "Other")
                            updateForm("ma_crown_material_other", "");
                        }}
                        options={GROUP_A_CROWN_MATERIAL_OPTIONS}
                        testID="ma-crown-material-dropdown"
                      />
                      {formData.ma_crown_material === "Other" && (
                        <View style={styles.fieldContainer}>
                          <Text style={styles.label}>
                            Specify Crown/Bridge Material{" "}
                            <Text style={{ color: THEME.colors.danger }}>*</Text>
                          </Text>
                          <TextInput accessibilityLabel="Specify Crown/Bridge Material"
                            style={styles.input}
                            value={formData.ma_crown_material_other}
                            onChangeText={(v) =>
                              updateForm("ma_crown_material_other", v)
                            }
                            placeholder="Enter custom material"
                            multiline
                            data-testid="ma-crown-material-other-input"
                          />
                        </View>
                      )}
                    </View>
                  ) : getEffectiveWorkflow(
                      formData.implant_procedure_type,
                      formData.num_implants,
                    ) === "B" ? (
                    // iter-Feb-2026-B — Group B: All on 4/6/X → single grouped plan.
                    <View
                      style={styles.section}
                      onLayout={
                        showFlowStrip ? onExistingStepLayout(1) : undefined
                      }
                    >
                      <Text accessibilityRole="header" style={styles.sectionTitle}>
                        Prosthetic Treatment Plan
                      </Text>
                      <GroupedDescDropdown
                        label="Prosthetic Plan"
                        required
                        value={formData.fa_prosthetic_plan}
                        onChange={(v) => {
                          updateForm("fa_prosthetic_plan", v);
                          if (v !== "Other")
                            updateForm("fa_prosthetic_plan_other", "");
                        }}
                        groups={getGroupBPlanOptions(
                          formData.implant_procedure_type,
                        )}
                        testID="fa-prosthetic-plan-dropdown"
                      />
                      {formData.fa_prosthetic_plan === "Other" && (
                        <View style={styles.fieldContainer}>
                          <Text style={styles.label}>
                            Specify Prosthetic Plan{" "}
                            <Text style={{ color: THEME.colors.danger }}>*</Text>
                          </Text>
                          <TextInput accessibilityLabel="Specify Prosthetic Plan"
                            style={styles.input}
                            value={formData.fa_prosthetic_plan_other}
                            onChangeText={(v) =>
                              updateForm("fa_prosthetic_plan_other", v)
                            }
                            placeholder="Enter custom prosthetic plan"
                            multiline
                            data-testid="fa-prosthetic-plan-other-input"
                          />
                        </View>
                      )}
                    </View>
                  ) : getEffectiveWorkflow(
                      formData.implant_procedure_type,
                      formData.num_implants,
                    ) === "C" ? (
                    // iter-Feb-2026-B — Group C: Quad Zygoma + Zygo variants → 6-option plan.
                    <View
                      style={styles.section}
                      onLayout={
                        showFlowStrip ? onExistingStepLayout(1) : undefined
                      }
                    >
                      <Text accessibilityRole="header" style={styles.sectionTitle}>
                        Prosthetic Treatment Plan
                      </Text>
                      <GroupedDescDropdown
                        label="Prosthetic Plan"
                        required
                        value={formData.zp_prosthetic_plan}
                        onChange={(v) => {
                          updateForm("zp_prosthetic_plan", v);
                          if (v !== "Other")
                            updateForm("zp_prosthetic_plan_other", "");
                        }}
                        options={GROUP_C_PROSTHETIC_PLAN_OPTIONS}
                        testID="zp-prosthetic-plan-dropdown"
                      />
                      {formData.zp_prosthetic_plan === "Other" && (
                        <View style={styles.fieldContainer}>
                          <Text style={styles.label}>
                            Specify Prosthetic Plan{" "}
                            <Text style={{ color: THEME.colors.danger }}>*</Text>
                          </Text>
                          <TextInput accessibilityLabel="Specify Prosthetic Plan"
                            style={styles.input}
                            value={formData.zp_prosthetic_plan_other}
                            onChangeText={(v) =>
                              updateForm("zp_prosthetic_plan_other", v)
                            }
                            placeholder="Enter custom prosthetic plan"
                            multiline
                            data-testid="zp-prosthetic-plan-other-input"
                          />
                        </View>
                      )}
                    </View>
                  ) : (
                    prostheticOptions.length > 0 && (
                      <View
                        style={styles.section}
                        onLayout={
                          showFlowStrip ? onExistingStepLayout(1) : undefined
                        }
                      >
                        <Text accessibilityRole="header" style={styles.sectionTitle}>
                          Prosthetic Treatment Plan
                        </Text>
                        <Dropdown
                          label="Prosthetic Plan"
                          value={formData.prosthetic_plan}
                          options={prostheticOptions}
                          onChange={(v) => {
                            updateForm("prosthetic_plan", v);
                            // Flip into Overdenture-with-Attachment full-arch protocol → wipe
                            // any previously-chosen missing teeth (FDI chart will be hidden).
                            // Exception: Single/Multiple Conventional Implants still show the
                            // FDI chart (user must pick implant tooth positions), so skip the
                            // clear for those types.
                            if (
                              v === "Overdenture with Attachment" &&
                              isNonFullArch &&
                              !isConventionalImplant
                            ) {
                              updateForm("missing_teeth", []);
                              updateForm("edentulous_site_measurements", {});
                              updateForm("clinical_exam_per_site", {});
                            }
                            // Leaving Overdenture → clear the attachment-type sub-selection.
                            if (v !== "Overdenture with Attachment") {
                              updateForm("attachment_type", "");
                              updateForm("attachment_type_other", "");
                            }
                          }}
                        />
                        {formData.prosthetic_plan === "Other" && (
                          <View style={styles.fieldContainer}>
                            <Text style={styles.label}>
                              Specify Prosthetic Plan
                            </Text>
                            <TextInput accessibilityLabel="Specify Prosthetic Plan"
                              style={styles.input}
                              value={formData.prosthetic_plan_other}
                              onChangeText={(v) =>
                                updateForm("prosthetic_plan_other", v)
                              }
                              placeholder="Enter custom prosthetic plan"
                              multiline
                            />
                          </View>
                        )}
                        {/* Type of Attachment (iter-137) — sub-question that appears only
                when Overdenture-with-Attachment is the chosen plan. Free-text
                input appears when "Other" is picked. */}
                        {formData.prosthetic_plan ===
                          "Overdenture with Attachment" && (
                          <>
                            <Dropdown
                              label="Type of Attachment"
                              value={formData.attachment_type}
                              options={PHASE1_ATTACHMENT_TYPE_OPTIONS}
                              onChange={(v) => {
                                updateForm("attachment_type", v);
                                if (v !== "Other")
                                  updateForm("attachment_type_other", "");
                              }}
                              required
                              testID="attachment-type-dropdown"
                            />
                            {formData.attachment_type === "Other" && (
                              <View style={styles.fieldContainer}>
                                <Text style={styles.label}>
                                  Specify Attachment Type
                                  <Text style={{ color: THEME.colors.danger }}> *</Text>
                                </Text>
                                <TextInput accessibilityLabel="Specify Attachment Type"
                                  style={styles.input}
                                  value={formData.attachment_type_other}
                                  onChangeText={(v) =>
                                    updateForm("attachment_type_other", v)
                                  }
                                  placeholder="Enter custom attachment type"
                                  data-testid="attachment-type-other-input"
                                />
                              </View>
                            )}
                          </>
                        )}
                      </View>
                    )
                  )}

                  {/* ─── FDI Chart (Non-Full-Arch Only) — Missing Teeth selector ─── */}
                  {/* iter-231: hide on Existing Implant — `ExistingImplantSection` ships
          its own FDI chart driven by the implant tooth-positions. */}
                  {formData.implant_procedure_type &&
                    !isFullArch &&
                    !isOverdentureNonFullArch &&
                    !isExistingImplantCase &&
                    (() => {
                      const ptype = formData.implant_procedure_type;
                      const EXTRACT_SET = new Set([
                        "Immediate Implant",
                        "Partial Extraction Therapy",
                      ]);
                      const isExtractFlow = EXTRACT_SET.has(ptype);
                      // Dec 2026: in a Multiple Implants case each marked tooth
                      // may be a healed site, an early site, or a tooth to be
                      // extracted (immediate / PET) — chosen in the Site Plan.
                      const isMixedFlow = isMultipleImplants(ptype);
                      const sectionTitle = isExtractFlow
                        ? "Select teeth"
                        : isMixedFlow
                          ? "Implant Sites"
                          : "Missing Teeth";
                      const subLabel = isExtractFlow
                        ? ptype === "Immediate Implant"
                          ? "Mark tooth/teeth for Immediate Implant"
                          : "Mark tooth/teeth for Partial Extraction Therapy"
                        : isMixedFlow
                          ? "Mark every implant site — missing teeth and teeth to be extracted. Then set each site in the Site Plan below."
                          : "Select missing tooth/teeth";
                      const sp: SitePlan = formData.site_plan || {};
                      const usedTypes = Array.from(
                        new Set(
                          Object.values(sp)
                            .map((e) => e?.site_type)
                            .filter(Boolean),
                        ),
                      ) as SiteType[];
                      const toothColors: Record<string, string> = {};
                      if (isMixedFlow) {
                        for (const t of Object.keys(sp)) {
                          const st = sp[t]?.site_type as SiteType;
                          if (st) toothColors[t] = SITE_TYPE_COLORS[st];
                        }
                      }
                      const missing = formData.missing_teeth || [];
                      // Single vs Multiple — from the procedure type itself or,
                      // for GBR / Immediate / PET / Guided / Sinus Lift, from
                      // the "Number of Implants" answer. (The old check used
                      // the wrong name "Conventional Single Implant" and never ran.)
                      const askedNum =
                        PROCEDURES_WITH_NUM_IMPLANTS_QUESTION.has(ptype);
                      const singleMode =
                        ptype === "Single Conventional Implant" ||
                        (askedNum &&
                          formData.num_implants === "Single Implant");
                      const multipleMode =
                        isMultipleImplants(ptype) ||
                        (askedNum &&
                          formData.num_implants === "Multiple Implants");
                      let countError: string | null = null;
                      if (singleMode && missing.length > 1) {
                        countError = `Single implant selected — ${missing.length} teeth are marked. Tap one tooth to keep only that one.`;
                      } else if (multipleMode && missing.length === 1) {
                        countError =
                          "Multiple implants selected — only 1 tooth is marked. Mark at least 2 teeth, or change the selection to Single Implant.";
                      }
                      return (
                        <View style={styles.section}>
                          <Text accessibilityRole="header" style={styles.sectionTitle}>
                            {sectionTitle}
                          </Text>
                          <Text
                            style={{
                              fontSize: 12,
                              color: THEME.colors.textSecondary,
                              marginBottom: 4,
                            }}
                          >
                            {subLabel}
                          </Text>
                          {singleMode && (
                            <Text
                              style={{
                                fontSize: 12,
                                color: THEME.colors.primary,
                                fontWeight: "600",
                                marginBottom: 4,
                              }}
                            >
                              Single implant — only one tooth can be selected.
                            </Text>
                          )}
                          <FdiAnatomicalChart
                            mode={singleMode ? "single" : "multi"}
                            value={
                              singleMode
                                ? missing.length === 1
                                  ? missing[0]
                                  : ""
                                : missing
                            }
                            onChange={(next) =>
                              updateForm(
                                "missing_teeth",
                                singleMode
                                  ? next
                                    ? [next as string]
                                    : []
                                  : (next as string[]),
                              )
                            }
                            selectedLabel={
                              isExtractFlow
                                ? "Selected for extraction"
                                : isMixedFlow
                                  ? "Implant site"
                                  : "Missing"
                            }
                            toothColors={isMixedFlow ? toothColors : undefined}
                            legendItems={
                              isMixedFlow && usedTypes.length
                                ? usedTypes.map((t) => ({
                                    label: SITE_TYPE_SHORT[t],
                                    color: SITE_TYPE_COLORS[t],
                                  }))
                                : undefined
                            }
                            testIDPrefix="fdi"
                          />
                          {missing.length > 0 && (
                            <Text
                              style={{
                                fontSize: 12,
                                color: THEME.colors.dangerDark,
                                fontWeight: "700",
                                marginTop: 8,
                                textAlign: "center",
                              }}
                            >
                              {missing.length}{" "}
                              {missing.length === 1 ? "tooth" : "teeth"} marked
                              — {missing.sort().join(", ")}
                            </Text>
                          )}
                          {countError && (
                            <Text
                              style={{
                                fontSize: 12,
                                color: THEME.colors.dangerDark,
                                marginTop: 6,
                                textAlign: "center",
                                fontWeight: "600",
                              }}
                            >
                              {countError}
                            </Text>
                          )}
                          {/* Dec 2026: Site Plan — per marked tooth. */}
                          {usesSitePlan(ptype) && missing.length > 0 && (
                            <View style={{ marginTop: 12 }}>
                              <SitePlanSection
                                procedureType={ptype}
                                missingTeeth={missing}
                                value={sp}
                                onChange={(next) => updateForm("site_plan", next)}
                              />
                            </View>
                          )}
                        </View>
                      );
                    })()}

                  {/* iter-Feb-2026 (v3): Conventional Implant Location FDI chart.
                      Appears for the 3 mixed advanced+conventional procedure types
                      (Pterygoid+Conventional, Zygoma+Conventional, and
                      Zygoma,Pterygoid+Conventional). Same anatomical chart as
                      "Missing Teeth" but drives a separate field
                      `conventional_implant_locations`. Red for selected sites, no
                      blue for unselected — the operator picks the FDI positions
                      where conventional implants will be placed. These positions
                      are later used during Implant Selection. */}
                  {needsConventionalImplantLocation(
                    formData.implant_procedure_type,
                  ) &&
                    (() => {
                      const locs =
                        formData.conventional_implant_locations || [];
                      return (
                        <View style={styles.section}>
                          <Text accessibilityRole="header" style={styles.sectionTitle}>
                            Conventional Implant Location
                          </Text>
                          <Text
                            style={{
                              fontSize: 12,
                              color: THEME.colors.textSecondary,
                              marginBottom: 8,
                            }}
                          >
                            Select the location where conventional
                            implant/implants need to be placed
                          </Text>
                          <FdiAnatomicalChart
                            mode="multi"
                            value={locs}
                            onChange={(next) =>
                              updateForm(
                                "conventional_implant_locations",
                                next as string[],
                              )
                            }
                            selectedColor={THEME.colors.danger}
                            presentColor={THEME.colors.surfaceSubtle}
                            presentBorderColor={THEME.colors.borderStrong}
                            selectedLabel="Implant Location"
                            hidePresentLegend
                            testIDPrefix="fdi-conv-implant-loc"
                          />
                          {locs.length > 0 ? (
                            <Text
                              style={{
                                fontSize: 12,
                                color: THEME.colors.dangerDark,
                                fontWeight: "700",
                                marginTop: 8,
                                textAlign: "center",
                              }}
                            >
                              {locs.length}{" "}
                              {locs.length === 1 ? "site" : "sites"} marked —{" "}
                              {locs.slice().sort().join(", ")}
                            </Text>
                          ) : null}
                        </View>
                      );
                    })()}
                </>
              )}
    </>
  );
}
