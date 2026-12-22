/**
 * New Case: Intra-oral examination, periodontal status, occlusion and aesthetic risk.
 */
import { THEME } from '@/constants/theme';
import React from 'react';
import { View, Text, TextInput } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { Ionicons } from '@expo/vector-icons';
import { AtrophyClassificationChip } from '../AtrophyClassificationChip';
import { isMultipleImplants } from '../../constants/sitePlan';
import { findMissingRuns, clusterLeader } from '../../utils/implantValidation';
import AestheticRiskSection from '../AestheticRiskSection';
import AdditionalFindingsCard from '../AdditionalFindingsCard';
import { isAnteriorMaxillaCase } from '../../utils/aestheticRisk';
import { SOFT_TISSUE_OPTIONS, KERATINIZED_MUCOSA_OPTIONS, RIDGE_CONTOUR_OPTIONS, ARCH_CONDITION_OPTIONS, OCCLUSAL_SCHEME_OPTIONS, PARAFUNCTION_HABIT_OPTIONS, TMJ_OPTIONS, isZygomaFullArchProcedure } from '../../constants/checklist';
import { notify } from '../../utils/toast';
import { Dropdown } from './controls';
import type { NewCase } from './types';

export default function ClinicalExamSection({ c }: { c: NewCase }) {
  const {
    effectiveProcType, formData, isClinicalExamGroup, isExistingImplantCase, isFullArch,
    isNonFullArch, isOverdentureNonFullArch, onExistingStepLayout, ridgeTeethCE, setFormData,
    showFlowStrip, socketTeethCE, styles, updateForm,
  } = c;

  return (
    <>
            {/* ─── Clinical Examination ─── */}
            {/* iter-233: rendered for BOTH routine cases AND Existing Implant cases.
          For Existing Implant the gate is `effectiveProcType` (= the inner
          "Type of Implant Procedure Done") so the section only appears once
          the user picks an original procedure type inside the section. The
          parent's iter-231 useEffect syncs the lifted implant tooth-positions
          into `formData.missing_teeth` so cluster utilities work identically. */}
            {effectiveProcType && (
              <View
                style={styles.section}
                onLayout={showFlowStrip ? onExistingStepLayout(2) : undefined}
              >
                <Text accessibilityRole="header" style={styles.sectionTitle}>Clinical Examination</Text>

                {/* Intraoral Examination – Non-Full-Arch (Single, Multiple, GBR, Guided Surgery)
              Skipped when Overdenture-with-Attachment is selected — that case
              uses the full-arch block below. */}
                {isClinicalExamGroup && !isOverdentureNonFullArch && (
                  <>
                    <Text style={styles.subSectionTitle}>
                      Intraoral Examination
                    </Text>
                    <Text
                      style={[
                        styles.subSectionTitle,
                        { fontSize: 14, color: THEME.colors.primary, marginTop: 4 },
                      ]}
                    >
                      Edentulous Site
                    </Text>
                    {/* Dec 2026: teeth to be extracted (Immediate / PET sites in
                        the Site Plan) have no healed ridge to measure — their
                        socket findings are in the Site Plan; only soft-tissue
                        findings are asked here. */}
                    {socketTeethCE.length > 0 && (
                      <View
                        style={{
                          backgroundColor: THEME.colors.warningLight,
                          borderRadius: 8,
                          padding: 8,
                          marginBottom: 8,
                        }}
                        testID="socket-sites-note"
                      >
                        <Text style={{ fontSize: 12, color: THEME.colors.warning, fontWeight: "700" }}>
                          {socketTeethCE.join(", ")}: tooth to be extracted — socket findings are in the Site Plan.
                        </Text>
                        {(formData.missing_teeth || []).length >= 2 &&
                          socketTeethCE.map((t) => {
                            const site = (formData.clinical_exam_per_site || {})[t] || {};
                            const setSiteField = (field: "soft_tissue_thickness" | "keratinized_mucosa", v: string) => {
                              const next = { ...(formData.clinical_exam_per_site || {}) };
                              next[t] = { ...(next[t] || {}), [field]: v };
                              updateForm("clinical_exam_per_site", next);
                            };
                            return (
                              <View key={`sock-soft-${t}`} style={{ marginTop: 6 }}>
                                <Text style={{ fontSize: 12, fontWeight: "700", color: THEME.colors.textBody }}>FDI {t}</Text>
                                <Dropdown
                                  label="Soft Tissue Thickness"
                                  value={site.soft_tissue_thickness || ""}
                                  options={SOFT_TISSUE_OPTIONS}
                                  onChange={(v) => setSiteField("soft_tissue_thickness", v)}
                                />
                                <Dropdown
                                  label="Keratinized Mucosa"
                                  value={site.keratinized_mucosa || ""}
                                  options={KERATINIZED_MUCOSA_OPTIONS}
                                  onChange={(v) => setSiteField("keratinized_mucosa", v)}
                                />
                              </View>
                            );
                          })}
                      </View>
                    )}
                    {(formData.missing_teeth || []).length >= 2 ? (
                      // Cluster-aware per-tooth rows. Adjacent missing teeth in the
                      // same arch share a single Mesiodistal Space (the contiguous
                      // edentulous span), but each tooth keeps its own per-tooth
                      // Occlusocervical Height. Singletons render with both fields.
                      (() => {
                        const runs = findMissingRuns(ridgeTeethCE);
                        const setOc = (tooth: string, v: string) => {
                          const next = {
                            ...(formData.edentulous_site_measurements || {}),
                          };
                          next[tooth] = { ...(next[tooth] || {}), oc: v };
                          updateForm("edentulous_site_measurements", next);
                        };
                        const setMd = (tooth: string, v: string) => {
                          const next = {
                            ...(formData.edentulous_site_measurements || {}),
                          };
                          next[tooth] = { ...(next[tooth] || {}), md: v };
                          updateForm("edentulous_site_measurements", next);
                        };
                        // Per-cluster intraoral findings setter — keyed by the leader
                        // tooth of each missing run so adjacent teeth share one set.
                        const setSite = (
                          key: string,
                          field:
                            | "ridge_contour"
                            | "soft_tissue_thickness"
                            | "keratinized_mucosa",
                          v: string,
                        ) => {
                          const next = {
                            ...(formData.clinical_exam_per_site || {}),
                          };
                          next[key] = { ...(next[key] || {}), [field]: v };
                          updateForm("clinical_exam_per_site", next);
                        };
                        return (
                          <View style={{ marginBottom: 8 }}>
                            <Text
                              style={{
                                fontSize: 12,
                                color: THEME.colors.textSecondary,
                                marginBottom: 8,
                              }}
                            >
                              Enter the measurements for each tooth marked on
                              the FDI chart. Adjacent missing teeth share one
                              mesiodistal span.
                            </Text>
                            {runs.map((run) => {
                              const archLabel =
                                run.arch === "maxillary"
                                  ? "Maxillary"
                                  : "Mandibular";
                              const positions = run.positions; // already arch-sorted
                              const isCluster = positions.length >= 2;
                              const leader =
                                clusterLeader(positions) || positions[0];
                              const leaderRow =
                                (formData.edentulous_site_measurements || {})[
                                  leader
                                ] || {};
                              if (!isCluster) {
                                // Singleton tooth (Scenario 1) — both oc + md per tooth
                                const tooth = positions[0];
                                const row =
                                  (formData.edentulous_site_measurements || {})[
                                    tooth
                                  ] || {};
                                return (
                                  <View
                                    key={`ed-single-${tooth}`}
                                    style={{
                                      backgroundColor: THEME.colors.surfaceSubtle,
                                      borderRadius: 10,
                                      padding: 10,
                                      marginBottom: 8,
                                      borderWidth: 1,
                                      borderColor: THEME.colors.borderLight,
                                    }}
                                  >
                                    <View
                                      style={{
                                        flexDirection: "row",
                                        alignItems: "center",
                                        gap: 6,
                                        marginBottom: 8,
                                      }}
                                    >
                                      <View
                                        style={{
                                          backgroundColor: THEME.colors.danger,
                                          borderRadius: 4,
                                          paddingHorizontal: 6,
                                          paddingVertical: 2,
                                        }}
                                      >
                                        <Text
                                          style={{
                                            fontSize: 12,
                                            fontWeight: "800",
                                            color: THEME.colors.textInverse,
                                          }}
                                        >
                                          FDI {tooth}
                                        </Text>
                                      </View>
                                      <Text
                                        style={{
                                          fontSize: 12,
                                          fontWeight: "700",
                                          color: THEME.colors.textBody,
                                        }}
                                      >
                                        Measurements (mm)
                                      </Text>
                                    </View>
                                    <View
                                      style={{ flexDirection: "row", gap: 8 }}
                                    >
                                      <View style={{ flex: 1 }}>
                                        <Text
                                          style={{
                                            fontSize: 12,
                                            fontWeight: "600",
                                            color: THEME.colors.primary,
                                            marginBottom: 4,
                                          }}
                                          numberOfLines={1}
                                        >
                                          Occlusocervical Height *
                                        </Text>
                                        <TextInput accessibilityLabel="Occlusocervical Height"
                                          style={[
                                            styles.input,
                                            { borderColor: THEME.colors.primary },
                                          ]}
                                          placeholder="e.g. 12"
                                          keyboardType="decimal-pad"
                                          maxLength={5}
                                          value={row.oc || ""}
                                          onChangeText={(v) => setOc(tooth, v)}
                                          data-testid={`oc-height-${tooth}`}
                                        />
                                      </View>
                                      <View style={{ flex: 1 }}>
                                        <Text
                                          style={{
                                            fontSize: 12,
                                            fontWeight: "600",
                                            color: THEME.colors.primary,
                                            marginBottom: 4,
                                          }}
                                          numberOfLines={1}
                                        >
                                          Mesiodistal Space *
                                        </Text>
                                        <TextInput accessibilityLabel="Mesiodistal Space"
                                          style={[
                                            styles.input,
                                            { borderColor: THEME.colors.primary },
                                          ]}
                                          placeholder="e.g. 15"
                                          keyboardType="decimal-pad"
                                          maxLength={5}
                                          value={row.md || ""}
                                          onChangeText={(v) => setMd(tooth, v)}
                                          data-testid={`md-space-${tooth}`}
                                        />
                                      </View>
                                    </View>
                                    {/* Per-site intraoral findings (this isolated tooth = its own site) */}
                                    {formData.implant_procedure_type !==
                                      "Single Conventional Implant" &&
                                      (() => {
                                        const site =
                                          (formData.clinical_exam_per_site ||
                                            {})[tooth] || {};
                                        return (
                                          <View
                                            style={{
                                              marginTop: 10,
                                              paddingTop: 10,
                                              borderTopWidth: 1,
                                              borderTopColor: THEME.colors.borderLight,
                                            }}
                                          >
                                            <Dropdown
                                              label="Ridge Contour"
                                              value={site.ridge_contour || ""}
                                              options={RIDGE_CONTOUR_OPTIONS}
                                              onChange={(v) =>
                                                setSite(
                                                  tooth,
                                                  "ridge_contour",
                                                  v,
                                                )
                                              }
                                              data-testid={`ridge-contour-${tooth}`}
                                            />
                                            <Dropdown
                                              label="Soft Tissue Thickness"
                                              value={
                                                site.soft_tissue_thickness || ""
                                              }
                                              options={SOFT_TISSUE_OPTIONS}
                                              onChange={(v) =>
                                                setSite(
                                                  tooth,
                                                  "soft_tissue_thickness",
                                                  v,
                                                )
                                              }
                                              data-testid={`soft-tissue-${tooth}`}
                                            />
                                            <Dropdown
                                              label="Keratinized Mucosa"
                                              value={
                                                site.keratinized_mucosa || ""
                                              }
                                              options={
                                                KERATINIZED_MUCOSA_OPTIONS
                                              }
                                              onChange={(v) =>
                                                setSite(
                                                  tooth,
                                                  "keratinized_mucosa",
                                                  v,
                                                )
                                              }
                                              data-testid={`keratinized-${tooth}`}
                                            />
                                          </View>
                                        );
                                      })()}
                                  </View>
                                );
                              }
                              // Cluster (Scenario 2) — one shared mesiodistal span, per-tooth oc rows
                              return (
                                <View
                                  key={`ed-cluster-${run.arch}-${leader}`}
                                  style={{
                                    backgroundColor: THEME.colors.surfaceSubtle,
                                    borderRadius: 10,
                                    padding: 10,
                                    marginBottom: 8,
                                    borderWidth: 1,
                                    borderColor: THEME.colors.borderLight,
                                  }}
                                >
                                  <View
                                    style={{
                                      flexDirection: "row",
                                      alignItems: "center",
                                      flexWrap: "wrap",
                                      gap: 6,
                                      marginBottom: 8,
                                    }}
                                  >
                                    <Text
                                      style={{
                                        fontSize: 12,
                                        fontWeight: "700",
                                        color: THEME.colors.textBody,
                                      }}
                                    >
                                      Adjacent Missing Cluster ({archLabel})
                                    </Text>
                                    {positions.map((t) => (
                                      <View
                                        key={`pill-${t}`}
                                        style={{
                                          backgroundColor: THEME.colors.danger,
                                          borderRadius: 4,
                                          paddingHorizontal: 6,
                                          paddingVertical: 2,
                                        }}
                                      >
                                        <Text
                                          style={{
                                            fontSize: 12,
                                            fontWeight: "800",
                                            color: THEME.colors.textInverse,
                                          }}
                                        >
                                          FDI {t}
                                        </Text>
                                      </View>
                                    ))}
                                  </View>
                                  <View style={{ marginBottom: 10 }}>
                                    <Text
                                      style={{
                                        fontSize: 12,
                                        fontWeight: "600",
                                        color: THEME.colors.primary,
                                        marginBottom: 4,
                                      }}
                                      numberOfLines={1}
                                    >
                                      Mesiodistal Space — total cluster span
                                      (mm) *
                                    </Text>
                                    <TextInput accessibilityLabel="Mesiodistal Space — total cluster span (mm)"
                                      style={[
                                        styles.input,
                                        { borderColor: THEME.colors.primary },
                                      ]}
                                      placeholder="e.g. 24"
                                      keyboardType="decimal-pad"
                                      maxLength={5}
                                      value={leaderRow.md || ""}
                                      onChangeText={(v) => setMd(leader, v)}
                                      data-testid={`md-cluster-${leader}`}
                                    />
                                    <Text
                                      style={{
                                        fontSize: 12,
                                        color: THEME.colors.textMuted,
                                        marginTop: 4,
                                        fontStyle: "italic",
                                      }}
                                    >
                                      Measure between the two natural teeth
                                      bordering this missing cluster.
                                    </Text>
                                  </View>
                                  <Text
                                    style={{
                                      fontSize: 12,
                                      fontWeight: "600",
                                      color: THEME.colors.primary,
                                      marginBottom: 6,
                                    }}
                                  >
                                    Occlusocervical Height per tooth (mm) *
                                  </Text>
                                  {positions.map((tooth) => {
                                    const row =
                                      (formData.edentulous_site_measurements ||
                                        {})[tooth] || {};
                                    return (
                                      <View
                                        key={`ed-cluster-row-${tooth}`}
                                        style={{
                                          flexDirection: "row",
                                          alignItems: "center",
                                          gap: 8,
                                          marginBottom: 6,
                                        }}
                                      >
                                        <View
                                          style={{
                                            backgroundColor: THEME.colors.danger,
                                            borderRadius: 4,
                                            paddingHorizontal: 6,
                                            paddingVertical: 2,
                                            minWidth: 56,
                                            alignItems: "center",
                                          }}
                                        >
                                          <Text
                                            style={{
                                              fontSize: 12,
                                              fontWeight: "800",
                                              color: THEME.colors.textInverse,
                                            }}
                                          >
                                            FDI {tooth}
                                          </Text>
                                        </View>
                                        <TextInput
                                          style={[
                                            styles.input,
                                            {
                                              borderColor: THEME.colors.primary,
                                              flex: 1,
                                              marginBottom: 0,
                                            },
                                          ]}
                                          placeholder="e.g. 12"
                                          keyboardType="decimal-pad"
                                          maxLength={5}
                                          value={row.oc || ""}
                                          onChangeText={(v) => setOc(tooth, v)}
                                          data-testid={`oc-height-${tooth}`}
                                        />
                                      </View>
                                    );
                                  })}
                                  {/* Per-cluster intraoral findings — adjacent missing
                                teeth share ONE set of dropdowns (continuous
                                edentulous span = one site). Singletons render
                                their own set above. */}
                                  {(() => {
                                    const site =
                                      (formData.clinical_exam_per_site || {})[
                                        leader
                                      ] || {};
                                    return (
                                      <View
                                        style={{
                                          marginTop: 10,
                                          paddingTop: 10,
                                          borderTopWidth: 1,
                                          borderTopColor: THEME.colors.borderLight,
                                        }}
                                      >
                                        <Dropdown
                                          label="Ridge Contour"
                                          value={site.ridge_contour || ""}
                                          options={RIDGE_CONTOUR_OPTIONS}
                                          onChange={(v) =>
                                            setSite(leader, "ridge_contour", v)
                                          }
                                          data-testid={`ridge-contour-${leader}`}
                                        />
                                        <Dropdown
                                          label="Soft Tissue Thickness"
                                          value={
                                            site.soft_tissue_thickness || ""
                                          }
                                          options={SOFT_TISSUE_OPTIONS}
                                          onChange={(v) =>
                                            setSite(
                                              leader,
                                              "soft_tissue_thickness",
                                              v,
                                            )
                                          }
                                          data-testid={`soft-tissue-${leader}`}
                                        />
                                        <Dropdown
                                          label="Keratinized Mucosa"
                                          value={site.keratinized_mucosa || ""}
                                          options={KERATINIZED_MUCOSA_OPTIONS}
                                          onChange={(v) =>
                                            setSite(
                                              leader,
                                              "keratinized_mucosa",
                                              v,
                                            )
                                          }
                                          data-testid={`keratinized-${leader}`}
                                        />
                                      </View>
                                    );
                                  })()}
                                </View>
                              );
                            })}
                          </View>
                        );
                      })()
                    ) : socketTeethCE.length > 0 ? null : (
                      // Single-tooth (or nothing marked yet) — current fields unchanged
                      <>
                        <View style={{ marginBottom: 8 }}>
                          <Text
                            style={{
                              fontSize: 13,
                              fontWeight: "600",
                              color: THEME.colors.primary,
                              marginBottom: 4,
                            }}
                          >
                            Occlusocervical Height (mm){" "}
                            <Text style={{ color: THEME.colors.danger }}>*</Text>
                          </Text>
                          <TextInput accessibilityLabel="Occlusocervical Height (mm)"
                            style={[styles.input, { borderColor: THEME.colors.primary }]}
                            placeholder="e.g. 12"
                            keyboardType="decimal-pad"
                            maxLength={5}
                            value={formData.occlusocervical_height}
                            onChangeText={(v) =>
                              updateForm("occlusocervical_height", v)
                            }
                            data-testid="occlusocervical-height-input"
                          />
                        </View>
                        <View style={{ marginBottom: 8 }}>
                          <Text
                            style={{
                              fontSize: 13,
                              fontWeight: "600",
                              color: THEME.colors.text,
                              marginBottom: 4,
                            }}
                          >
                            Mesiodistal Space (mm) *
                          </Text>
                          <TextInput accessibilityLabel="Mesiodistal Space (mm)"
                            style={[styles.input, { borderColor: THEME.colors.primary }]}
                            placeholder="e.g. 15"
                            keyboardType="decimal-pad"
                            maxLength={5}
                            value={formData.mesiodistal_space}
                            onChangeText={(v) =>
                              updateForm("mesiodistal_space", v)
                            }
                            data-testid="mesiodistal-space-input"
                          />
                        </View>
                      </>
                    )}
                    {/* Single-site (or empty) dropdowns. When ≥2 missing teeth are
                  selected and the procedure is NOT Single Conventional Implant,
                  we instead render Ridge Contour / Soft Tissue / Keratinized
                  per-cluster INSIDE each cluster card above. */}
                    {((formData.missing_teeth || []).length < 2 ||
                      formData.implant_procedure_type ===
                        "Single Conventional Implant") && (
                      <>
                        {socketTeethCE.length === 0 && (
                          <Dropdown
                            label="Ridge Contour"
                            value={formData.ridge_contour}
                            options={RIDGE_CONTOUR_OPTIONS}
                            onChange={(v) => updateForm("ridge_contour", v)}
                          />
                        )}
                        <Dropdown
                          label="Soft Tissue Thickness"
                          value={formData.soft_tissue_thickness}
                          options={SOFT_TISSUE_OPTIONS}
                          onChange={(v) =>
                            updateForm("soft_tissue_thickness", v)
                          }
                        />
                        <Dropdown
                          label="Keratinized Mucosa"
                          value={formData.keratinized_mucosa}
                          options={KERATINIZED_MUCOSA_OPTIONS}
                          onChange={(v) => updateForm("keratinized_mucosa", v)}
                        />
                      </>
                    )}
                  </>
                )}

                {/* Intraoral Examination – Full-Arch (All on 4/6/X) OR
              Non-Full-Arch + Overdenture-with-Attachment (treated as full-arch) */}
                {(isFullArch || isOverdentureNonFullArch) && (
                  <>
                    <Text style={styles.subSectionTitle}>
                      Intraoral Examination
                    </Text>
                    {/* Non-full-arch + Overdenture flow doesn't otherwise collect Arch
                  in Procedure Information, so surface it here. */}
                    {isOverdentureNonFullArch && (
                      <Dropdown
                        label="Arch"
                        value={formData.arch}
                        options={["Maxillary", "Mandibular"]}
                        onChange={(v) => updateForm("arch", v)}
                        required
                        data-testid="overdenture-arch-dropdown"
                      />
                    )}
                    <Dropdown
                      label={
                        formData.arch === "Maxillary"
                          ? "Maxillary Arch Condition"
                          : formData.arch === "Mandibular"
                            ? "Mandibular Arch Condition"
                            : "Arch Condition"
                      }
                      value={formData.arch_condition}
                      options={ARCH_CONDITION_OPTIONS}
                      onChange={(v) => updateForm("arch_condition", v)}
                    />
                    <Dropdown
                      label="Ridge Contour"
                      value={formData.ridge_contour}
                      options={RIDGE_CONTOUR_OPTIONS}
                      onChange={(v) => updateForm("ridge_contour", v)}
                    />
                    <Dropdown
                      label="Soft Tissue Thickness"
                      value={formData.soft_tissue_thickness}
                      options={SOFT_TISSUE_OPTIONS}
                      onChange={(v) => updateForm("soft_tissue_thickness", v)}
                    />
                    <Dropdown
                      label="Keratinized Mucosa"
                      value={formData.keratinized_mucosa}
                      options={KERATINIZED_MUCOSA_OPTIONS}
                      onChange={(v) => updateForm("keratinized_mucosa", v)}
                    />
                  </>
                )}

                {/* Dec 2026: the Elian extraction-socket type is now recorded per
                    tooth in the Site Plan (with the other socket findings) and
                    mirrored into socket_types for the Research Module. */}

                {/* Periodontal Status – shown for specific procedure types */}
                {(formData.implant_procedure_type ===
                  "Single Conventional Implant" ||
                  isMultipleImplants(formData.implant_procedure_type) ||
                  formData.implant_procedure_type === "Immediate Implant" ||
                  formData.implant_procedure_type ===
                    "Partial Extraction Therapy" ||
                  formData.implant_procedure_type ===
                    "Implant Placement with Guided Bone Regeneration" ||
                  formData.implant_procedure_type === "Guided Surgery" ||
                  // iter-330c: Sinus Lift also requires Periodontal Status — the
                  // submit validator demanded it but the render gate was missing
                  // it, leaving the user stuck at a "Please select Periodontal
                  // Status" popup with no dropdown visible to fill.
                  formData.implant_procedure_type === "Sinus Lift") && (
                  <>
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 6,
                        marginTop: 8,
                        marginBottom: 2,
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 14,
                          fontWeight: "700",
                          color: THEME.colors.primary,
                        }}
                      >
                        Periodontal Status{" "}
                        <Text style={{ color: THEME.colors.danger }}>*</Text>
                      </Text>
                      <TouchableOpacity accessibilityRole="button" accessibilityLabel="More information"
                        onPress={() =>
                          notify(
                            "Periodontal Status Assessment",
                            "Check for the following factors:\n\n" +
                              "\u2022 History of untreated periodontal conditions\n" +
                              "\u2022 Pocket probing depth around remaining natural teeth\n" +
                              "\u2022 Bleeding on probing\n" +
                              "\u2022 Plaque control and oral hygiene status\n" +
                              "\u2022 Tooth mobility\n" +
                              "\u2022 Furcation involvement in molars",
                          )
                        }
                        data-testid="periodontal-status-info-btn"
                      >
                        <Ionicons
                          name="information-circle"
                          size={20}
                          color={THEME.colors.primary}
                        />
                      </TouchableOpacity>
                    </View>
                    <Dropdown
                      label=""
                      value={formData.periodontal_status}
                      options={["Good", "Fair", "Poor"]}
                      onChange={(v) => updateForm("periodontal_status", v)}
                      placeholder="Select periodontal status"
                    />
                  </>
                )}

                {/* Occlusal Analysis – Non-Full-Arch */}
                {isNonFullArch && (
                  <>
                    <Text style={styles.subSectionTitle}>
                      Occlusal Analysis
                    </Text>
                    <Dropdown
                      label="Occlusal Scheme"
                      value={formData.occlusal_scheme}
                      options={OCCLUSAL_SCHEME_OPTIONS}
                      onChange={(v) => updateForm("occlusal_scheme", v)}
                    />
                    <Dropdown
                      label="Parafunction Habit"
                      value={formData.parafunction_habit}
                      options={PARAFUNCTION_HABIT_OPTIONS}
                      onChange={(v) => updateForm("parafunction_habit", v)}
                    />
                    <Dropdown
                      label="Opposing Dentition"
                      value={formData.opposing_dentition}
                      options={[
                        "Natural Dentition",
                        "Fixed Partial Denture",
                        "Fixed Implant Prosthesis",
                        "Removable Prosthesis",
                        "Edentulous",
                      ]}
                      onChange={(v) => updateForm("opposing_dentition", v)}
                    />
                  </>
                )}

                {/* Occlusal Analysis – Full Arch */}
                {isFullArch && (
                  <>
                    <Text style={styles.subSectionTitle}>
                      Occlusal Analysis
                    </Text>
                    <View style={styles.fieldContainer}>
                      <View
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 6,
                          marginBottom: 4,
                        }}
                      >
                        <Text style={styles.label}>
                          {formData.arch === "Maxillary"
                            ? "Maxillary Restorative Space (mm)"
                            : formData.arch === "Mandibular"
                              ? "Mandibular Restorative Space (mm)"
                              : "Restorative Space (mm)"}
                        </Text>
                        <TouchableOpacity accessibilityRole="button" accessibilityLabel="More information"
                          onPress={() =>
                            notify(
                              "Info",
                              "Residual alveolar ridge to opposing occlusal table",
                            )
                          }
                          data-testid="restorative-space-info-btn"
                        >
                          <Ionicons
                            name="information-circle"
                            size={20}
                            color={THEME.colors.primary}
                          />
                        </TouchableOpacity>
                      </View>
                      <TextInput accessibilityLabel="Enter in mm"
                        style={styles.input}
                        value={formData.available_interarch_space}
                        keyboardType="decimal-pad"
                        onChangeText={(v) =>
                          updateForm("available_interarch_space", v)
                        }
                        placeholder="Enter in mm"
                        data-testid="restorative-space-input"
                      />
                    </View>
                    <Dropdown
                      label="Opposing Arch"
                      value={formData.opposing_arch}
                      options={[
                        "Natural Dentition",
                        "Fixed Partial Denture",
                        "Fixed Implant Prosthesis",
                        "Removable Prosthesis",
                        "Edentulous",
                      ]}
                      onChange={(v) => updateForm("opposing_arch", v)}
                    />
                    <Dropdown
                      label="Temporomandibular Joint"
                      value={formData.tmj}
                      options={TMJ_OPTIONS}
                      onChange={(v) => updateForm("tmj", v)}
                    />

                    {/* ── Atrophy Assessment (Full-Arch only) ── */}
                    {/* iter-235: hide Atrophy Assessment for Existing Implant full-arch
                  cases — the implants are already placed so an atrophy class /
                  therapeutic-option recommendation is not actionable. */}
                    {!isExistingImplantCase &&
                      !isZygomaFullArchProcedure(
                        formData.implant_procedure_type,
                      ) && (
                        <>
                          <Text
                            style={[styles.subSectionTitle, { marginTop: 18 }]}
                          >
                            Atrophy Assessment
                          </Text>
                          <Text
                            style={{
                              fontSize: 12,
                              color: THEME.colors.primary,
                              marginBottom: 10,
                              fontStyle: "italic",
                            }}
                          >
                            Enter average bone height and width in the anterior
                            and posterior regions for each treated arch. The
                            class and recommended therapeutic options are
                            computed automatically.
                          </Text>

                          {(formData.arch === "Maxillary" ||
                            formData.arch === "Both") && (
                            <View
                              style={{
                                marginBottom: 12,
                                padding: 12,
                                backgroundColor: THEME.colors.background,
                                borderRadius: 10,
                                borderLeftWidth: 3,
                                borderLeftColor: THEME.colors.primary,
                              }}
                              testID="atrophy-maxilla-block"
                            >
                              <Text
                                style={{
                                  fontSize: 13,
                                  fontWeight: "700",
                                  color: THEME.colors.primaryDark,
                                  marginBottom: 8,
                                }}
                              >
                                Maxilla
                              </Text>
                              <View style={{ flexDirection: "row", gap: 8 }}>
                                <View style={{ flex: 1 }}>
                                  <Text style={styles.label}>
                                    Anterior Height (mm)
                                  </Text>
                                  <TextInput accessibilityLabel="Anterior Height (mm)"
                                    style={styles.input}
                                    keyboardType="decimal-pad"
                                    placeholder="e.g. 14"
                                    value={formData.atrophy_max_ant_h}
                                    onChangeText={(v) =>
                                      updateForm("atrophy_max_ant_h", v)
                                    }
                                    testID="atrophy-max-ant-h"
                                  />
                                </View>
                                <View style={{ flex: 1 }}>
                                  <Text style={styles.label}>
                                    Posterior Height (mm)
                                  </Text>
                                  <TextInput accessibilityLabel="Posterior Height (mm)"
                                    style={styles.input}
                                    keyboardType="decimal-pad"
                                    placeholder="e.g. 6"
                                    value={formData.atrophy_max_post_h}
                                    onChangeText={(v) =>
                                      updateForm("atrophy_max_post_h", v)
                                    }
                                    testID="atrophy-max-post-h"
                                  />
                                </View>
                              </View>
                              <View
                                style={{
                                  flexDirection: "row",
                                  gap: 8,
                                  marginTop: 6,
                                }}
                              >
                                <View style={{ flex: 1 }}>
                                  <Text style={styles.label}>
                                    Anterior Width (mm)
                                  </Text>
                                  <TextInput accessibilityLabel="Anterior Width (mm)"
                                    style={styles.input}
                                    keyboardType="decimal-pad"
                                    placeholder="e.g. 7"
                                    value={formData.atrophy_max_ant_w}
                                    onChangeText={(v) =>
                                      updateForm("atrophy_max_ant_w", v)
                                    }
                                    testID="atrophy-max-ant-w"
                                  />
                                </View>
                                <View style={{ flex: 1 }}>
                                  <Text style={styles.label}>
                                    Posterior Width (mm)
                                  </Text>
                                  <TextInput accessibilityLabel="Posterior Width (mm)"
                                    style={styles.input}
                                    keyboardType="decimal-pad"
                                    placeholder="e.g. 7"
                                    value={formData.atrophy_max_post_w}
                                    onChangeText={(v) =>
                                      updateForm("atrophy_max_post_w", v)
                                    }
                                    testID="atrophy-max-post-w"
                                  />
                                </View>
                              </View>
                              <AtrophyClassificationChip
                                arch="maxilla"
                                anterior_height={formData.atrophy_max_ant_h}
                                posterior_height={formData.atrophy_max_post_h}
                                anterior_width={formData.atrophy_max_ant_w}
                                posterior_width={formData.atrophy_max_post_w}
                                opposing_arch={formData.opposing_arch}
                                smoking={formData.medical_assessment?.smoking}
                                hba1c={formData.medical_assessment?.hba1c}
                              />
                            </View>
                          )}

                          {(formData.arch === "Mandibular" ||
                            formData.arch === "Both") && (
                            <View
                              style={{
                                marginBottom: 12,
                                padding: 12,
                                backgroundColor: THEME.colors.background,
                                borderRadius: 10,
                                borderLeftWidth: 3,
                                borderLeftColor: THEME.colors.primary,
                              }}
                              testID="atrophy-mandible-block"
                            >
                              <Text
                                style={{
                                  fontSize: 13,
                                  fontWeight: "700",
                                  color: THEME.colors.primaryDark,
                                  marginBottom: 8,
                                }}
                              >
                                Mandible
                              </Text>
                              <View style={{ flexDirection: "row", gap: 8 }}>
                                <View style={{ flex: 1 }}>
                                  <Text style={styles.label}>
                                    Anterior Height (mm)
                                  </Text>
                                  <TextInput accessibilityLabel="Anterior Height (mm)"
                                    style={styles.input}
                                    keyboardType="decimal-pad"
                                    placeholder="e.g. 18"
                                    value={formData.atrophy_man_ant_h}
                                    onChangeText={(v) =>
                                      updateForm("atrophy_man_ant_h", v)
                                    }
                                    testID="atrophy-man-ant-h"
                                  />
                                </View>
                                <View style={{ flex: 1 }}>
                                  <Text style={styles.label}>
                                    Posterior Height (mm)
                                  </Text>
                                  <TextInput accessibilityLabel="Posterior Height (mm)"
                                    style={styles.input}
                                    keyboardType="decimal-pad"
                                    placeholder="e.g. 9"
                                    value={formData.atrophy_man_post_h}
                                    onChangeText={(v) =>
                                      updateForm("atrophy_man_post_h", v)
                                    }
                                    testID="atrophy-man-post-h"
                                  />
                                </View>
                              </View>
                              <View
                                style={{
                                  flexDirection: "row",
                                  gap: 8,
                                  marginTop: 6,
                                }}
                              >
                                <View style={{ flex: 1 }}>
                                  <Text style={styles.label}>
                                    Anterior Width (mm)
                                  </Text>
                                  <TextInput accessibilityLabel="Anterior Width (mm)"
                                    style={styles.input}
                                    keyboardType="decimal-pad"
                                    placeholder="e.g. 7"
                                    value={formData.atrophy_man_ant_w}
                                    onChangeText={(v) =>
                                      updateForm("atrophy_man_ant_w", v)
                                    }
                                    testID="atrophy-man-ant-w"
                                  />
                                </View>
                                <View style={{ flex: 1 }}>
                                  <Text style={styles.label}>
                                    Posterior Width (mm)
                                  </Text>
                                  <TextInput accessibilityLabel="Posterior Width (mm)"
                                    style={styles.input}
                                    keyboardType="decimal-pad"
                                    placeholder="e.g. 7"
                                    value={formData.atrophy_man_post_w}
                                    onChangeText={(v) =>
                                      updateForm("atrophy_man_post_w", v)
                                    }
                                    testID="atrophy-man-post-w"
                                  />
                                </View>
                              </View>
                              <AtrophyClassificationChip
                                arch="mandible"
                                anterior_height={formData.atrophy_man_ant_h}
                                posterior_height={formData.atrophy_man_post_h}
                                anterior_width={formData.atrophy_man_ant_w}
                                posterior_width={formData.atrophy_man_post_w}
                                opposing_arch={formData.opposing_arch}
                                smoking={formData.medical_assessment?.smoking}
                                hba1c={formData.medical_assessment?.hba1c}
                              />
                            </View>
                          )}
                        </>
                      )}
                  </>
                )}

                {/* Aesthetic Risk Assessment – Non-Full-Arch */}
                {isNonFullArch && (
                  <AestheticRiskSection
                    values={formData}
                    anterior={
                      !isOverdentureNonFullArch &&
                      isAnteriorMaxillaCase(formData.missing_teeth)
                    }
                    onChange={(key, v, topLevel, leader) => {
                      if (topLevel) {
                        updateForm(key, v);
                        return;
                      }
                      setFormData((prev) => {
                        const era = {
                          ...(prev.aesthetic_risk || {}),
                        } as Record<string, any>;
                        if (leader) {
                          const sites = { ...(era.sites || {}) };
                          sites[leader] = {
                            ...(sites[leader] || {}),
                            [key]: v,
                          };
                          era.sites = sites;
                        } else {
                          era[key] = v;
                        }
                        return { ...prev, aesthetic_risk: era };
                      });
                    }}
                  />
                )}
              </View>
            )}

            {/* Optional Atlas gap inputs — graded in the Phase 1 Clinical Diagnosis */}
            {!!effectiveProcType && !isExistingImplantCase && (
              <AdditionalFindingsCard
                procedureType={effectiveProcType}
                missingTeeth={formData.missing_teeth || []}
                value={formData.additional_findings}
                onChange={(v) => updateForm("additional_findings", v)}
              />
            )}
    </>
  );
}
