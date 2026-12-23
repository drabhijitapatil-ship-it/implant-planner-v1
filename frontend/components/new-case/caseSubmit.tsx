/**
 * New Case, part 3: checks the details step and saves it, then moves to implants.
 * `progress` is read when the button is pressed, so it always has the values of the
 * render the user is looking at. No hooks here.
 */
import React from 'react';
import { Alert } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { isNetworkError, OFFLINE_SUBMIT_TITLE } from '../../utils/connectivity';
import api from '../../utils/api';
import { isMultipleImplants, usesSitePlan, sitePlanMissing, sinusLiftCaseLabel } from '../../constants/sitePlan';
import { findMissingRuns, clusterLeader } from '../../utils/implantValidation';
import { isGuidedApproach, PROCEDURES_WITH_NUM_IMPLANTS_QUESTION, isImplantOverdenture, OVERDENTURE_TYPES, getInvalidSinusLiftTeeth, NON_FULL_ARCH_TYPES, CHECKLIST_DATA, isZygomaPterygoidProcedure, needsConventionalImplantLocation } from '../../constants/checklist';
import { getEffectiveWorkflow } from '../../constants/prosthesisWorkflows';
import { notify } from '../../utils/toast';
import { apiErrorText } from './helpers';
import type { NewCaseSetup } from './useNewCaseSetup';
import type { NewCaseForm } from './useNewCaseForm';
import type { NewCaseProgress } from './caseProgress';

export function caseSubmit(c: NewCaseSetup & NewCaseForm, progress: { current: NewCaseProgress }) {
  const {
    FORM_STORAGE_KEY, INTRAORAL_LABELS, augResumeId, cbctFiles, checklistItems, clearPersistedForm,
    formData, intraoralPhotos, isExistingImplantCase, isFullArch, sanitizeString,
    createdProcedureId, existingImplantDraft, setPhase1Diagnosis,
    setCreatedProcedureId, setFormData, setLoading, setStep,
  } = c;

  // ── Continue to Implant Selection ──
  const handleContinueToImplants = async () => {
    // iter-260: holistic pre-flight using the per-section completion
    // logic that drives the sticky progress strip. Surfaces ALL missing
    // sections at once so the user doesn't have to dismiss 4 popups in
    // a row. Field-level Alerts below remain as the authoritative
    // messages for the last missing piece.
    const requiredIdx = [0, 1, 2, 3];
    // iter-330b: enrich the popup so each incomplete section also lists
    // the EXACT field names that are outstanding. The previous popup
    // only named the section ("Treatment Plan") which left users
    // hunting for the missing field — especially painful when a
    // dropdown was reset by a cascading change.
    const sectionDetail: Array<{ label: string; fields: string[] }> =
      requiredIdx
        .filter((i) => !progress.current.existingStepDone[i])
        .map((i) => ({
          label: progress.current.FLOW_STEP_LABELS[i],
          fields: progress.current.flowStepMissing[i],
        }));
    if (sectionDetail.length > 0) {
      const body = sectionDetail
        .map(
          (s) =>
            `• ${s.label}${s.fields.length ? `\n   - ${s.fields.join("\n   - ")}` : ""}`,
        )
        .join("\n\n");
      Alert.alert(
        "Incomplete sections",
        `Please complete the following before continuing to Implant Selection:\n\n${body}`,
        [{ text: "OK" }],
      );
      return;
    }

    // Sanitise all string fields before validation
    const sanitized = { ...formData };
    for (const key of Object.keys(sanitized) as (keyof typeof sanitized)[]) {
      const val = sanitized[key];
      if (typeof val === "string") {
        (sanitized as any)[key] = sanitizeString(val);
      }
    }
    setFormData(sanitized);

    // Validate required fields
    const required = [
      "patient_name",
      "age",
      "sex",
      "profession",
      "mobile_number",
      "chief_complaint",
      "registration_number",
      "supervisor_id",
      "implant_incharge_id",
      "receipt_number",
      "amount_paid",
      "procedure_date",
      "procedure_time",
      "implant_procedure_type",
    ];
    for (const f of required) {
      if (!(sanitized as any)[f]) {
        notify("Missing Field", `Please fill in: ${f.replace(/_/g, " ")}`);
        return;
      }
    }
    if (sanitized.loading_type.length === 0) {
      notify("Missing Field", "Please select at least one loading type.");
      return;
    }
    // iter-453: ASA Classification is mandatory for every Phase 1 record.
    if (!formData.medical_assessment?.asa_class) {
      notify(
        "Missing Field",
        "Please select the ASA Class (Medical Assessment → ASA Classification).",
      );
      return;
    }
    // iter-387: surgical-approach cascade validation (not for Existing Implant)
    if (!isExistingImplantCase) {
      if (!sanitized.procedure_surgery_type) {
        notify(
          "Missing Field",
          "Please select the Procedure Type (Free Hand / Combination / Guided Surgery).",
        );
        return;
      }
      if (isGuidedApproach(sanitized.procedure_surgery_type)) {
        if (!sanitized.guided_surgery_type) {
          notify(
            "Missing Field",
            "Please select the Type of Guided Surgery.",
          );
          return;
        }
        if (sanitized.guided_surgery_type === "Static Guide") {
          if (!sanitized.static_guide_type) {
            notify(
              "Missing Field",
              "Please select the Type of Static Guide.",
            );
            return;
          }
          if (!sanitized.sleeve_type) {
            notify("Missing Field", "Please select the Type of Sleeve.");
            return;
          }
        }
        if (
          sanitized.guided_surgery_type === "Dynamic Navigation" &&
          !sanitized.dynamic_nav_system
        ) {
          notify(
            "Missing Field",
            "Please select the Dynamic Navigation Surgery System.",
          );
          return;
        }
      }
    }
    if (
      !sanitized.periodontal_status &&
      (sanitized.implant_procedure_type === "Single Conventional Implant" ||
        isMultipleImplants(sanitized.implant_procedure_type) ||
        sanitized.implant_procedure_type === "Immediate Implant" ||
        sanitized.implant_procedure_type === "Partial Extraction Therapy" ||
        sanitized.implant_procedure_type ===
          "Implant Placement with Guided Bone Regeneration" ||
        sanitized.implant_procedure_type === "Guided Surgery" ||
        sanitized.implant_procedure_type === "Sinus Lift")
    ) {
      notify("Missing Field", "Please select Periodontal Status.");
      return;
    }
    // iter-307: when the procedure type requires the Number-of-Implants
    // sub-question, block submission until it's answered and enforce the
    // expected tooth-count on the FDI chart for the chosen sub-option.
    // Single / Multiple Conventional Implants — tooth count must match.
    {
      const n = (sanitized.missing_teeth || []).length;
      if (
        sanitized.implant_procedure_type === "Single Conventional Implant" &&
        n !== 1
      ) {
        notify(
          "Tooth Count Mismatch",
          `Single Conventional Implant needs exactly 1 tooth on the FDI chart, but ${n} ${n === 1 ? "is" : "are"} marked.`,
        );
        return;
      }
      if (isMultipleImplants(sanitized.implant_procedure_type) && n < 2) {
        notify(
          "Multiple implants selected",
          `Multiple Implants needs at least 2 teeth on the FDI chart, but ${n} ${n === 1 ? "is" : "are"} marked. ` +
            "Mark the remaining teeth or change the procedure to Single Conventional Implant.",
        );
        return;
      }
    }
    if (
      PROCEDURES_WITH_NUM_IMPLANTS_QUESTION.has(
        sanitized.implant_procedure_type,
      )
    ) {
      if (!sanitized.num_implants) {
        notify(
          "Missing Field",
          'Please pick "Single Implant" or "Multiple Implants" under Number of Implants.',
        );
        return;
      }
      const missingCount = (sanitized.missing_teeth || []).length;
      if (sanitized.num_implants === "Single Implant" && missingCount > 1) {
        notify(
          "Tooth Count Mismatch",
          `You selected "Single Implant" but ${missingCount} teeth are marked on the FDI chart. ` +
            'Please reduce the marked teeth to 1 or switch the sub-question to "Multiple Implants".',
        );
        return;
      }
      if (sanitized.num_implants === "Multiple Implants" && missingCount < 2) {
        notify(
          "Multiple implants selected",
          `"Multiple Implants" requires at least 2 teeth on the FDI chart, but ${missingCount} ${missingCount === 1 ? "is" : "are"} marked. ` +
            'Please mark the remaining teeth or switch the sub-question to "Single Implant".',
        );
        return;
      }
    }
    // iter-328: Sinus Lift gates — Type of Sinus Lift + bone graft
    // material details are both required when Sinus Lift is selected,
    // and every marked tooth must be in the maxillary posterior set
    // (14-17 / 24-27).
    if (
      isImplantOverdenture(sanitized.implant_procedure_type) &&
      !OVERDENTURE_TYPES.includes(sanitized.overdenture_type)
    ) {
      notify(
        "Missing Field",
        "Please select Type of Overdenture (Implant Retained or Implant Supported).",
      );
      return;
    }

    if (sanitized.implant_procedure_type === "Sinus Lift") {
      // Dec 2026: Type of Sinus Lift is chosen per site in the Site Plan
      // (checked below); the case-level value is derived on save.
      if (!sanitized.bone_graft_material_details?.trim()) {
        notify(
          "Missing Field",
          "Please enter Details of Bone Graft Material.",
        );
        return;
      }
      const invalid = getInvalidSinusLiftTeeth(sanitized.missing_teeth || []);
      if (invalid.length > 0) {
        notify(
          "Sinus Lift procedure selected, choose appropriate tooth/teeth",
          `Sinus Lift is only applicable to the maxillary posterior teeth (14, 15, 16, 17, 24, 25, 26, 27). ` +
            `These selected teeth are not eligible: ${invalid.join(", ")}.`,
        );
        return;
      }
    }
    // Dec 2026: Site Plan — a site type for every marked tooth, socket
    // findings for teeth to be extracted, sinus lift at ≥1 site (Sinus Lift).
    if (usesSitePlan(sanitized.implant_procedure_type)) {
      const spMissing = sitePlanMissing(
        sanitized.site_plan || {},
        sanitized.implant_procedure_type,
        sanitized.missing_teeth || [],
      );
      if (spMissing.length > 0) {
        notify(
          "Site Plan incomplete",
          `Please complete the Site Plan below the FDI chart:\n\n• ${spMissing.join("\n• ")}`,
        );
        return;
      }
    }
    if (!cbctFiles[0] || !cbctFiles[1]) {
      notify(
        "Missing Field",
        "Please upload both mandatory CBCT Reports before continuing.",
      );
      return;
    }
    // iter-Feb-2026 / -C — Single-Conventional-Implant workflow validation.
    // Now includes overlap types with num_implants='Single Implant'.
    if (
      getEffectiveWorkflow(
        sanitized.implant_procedure_type,
        sanitized.num_implants,
      ) === "SC"
    ) {
      const otherFilled = (v: string, o: string) =>
        v !== "Other" || (!!o && o.trim().length > 0);
      if (
        sanitized.loading_type.includes("Immediate Loading") &&
        !sanitized.type_of_provisional
      ) {
        notify(
          "Missing Field",
          "Please select the Type of Provisional for Immediate Loading.",
        );
        return;
      }
      if (!sanitized.sc_abutment_type) {
        notify("Missing Field", "Please select the Abutment Type.");
        return;
      }
      if (
        !otherFilled(
          sanitized.sc_abutment_type,
          sanitized.sc_abutment_type_other,
        )
      ) {
        notify(
          "Missing Field",
          "Please describe the custom Abutment Type.",
        );
        return;
      }
      if (!sanitized.sc_retention_type) {
        notify("Missing Field", "Please select the Type of Retention.");
        return;
      }
      if (
        !otherFilled(
          sanitized.sc_retention_type,
          sanitized.sc_retention_type_other,
        )
      ) {
        notify(
          "Missing Field",
          "Please describe the custom Type of Retention.",
        );
        return;
      }
      if (!sanitized.sc_crown_material) {
        notify("Missing Field", "Please select the Crown Material.");
        return;
      }
      if (
        !otherFilled(
          sanitized.sc_crown_material,
          sanitized.sc_crown_material_other,
        )
      ) {
        notify(
          "Missing Field",
          "Please describe the custom Crown Material.",
        );
        return;
      }
    }
    // iter-Feb-2026-B / -C — Multiple / Full-Arch / Zygoma workflow validation.
    {
      const g = getEffectiveWorkflow(
        sanitized.implant_procedure_type,
        sanitized.num_implants,
      );
      const otherFilled = (v: string, o: string) =>
        v !== "Other" || (o && o.trim().length > 0);
      if (
        (g === "A" || g === "B" || g === "C") &&
        sanitized.loading_type.includes("Immediate Loading")
      ) {
        if (!sanitized.type_of_provisional) {
          notify(
            "Missing Field",
            "Please select the Type of Provisional.",
          );
          return;
        }
        if (
          !otherFilled(
            sanitized.type_of_provisional,
            sanitized.type_of_provisional_other,
          )
        ) {
          notify(
            "Missing Field",
            "Please describe the custom Type of Provisional.",
          );
          return;
        }
      }
      if (g === "A") {
        const rows: [string, string, string, string][] = [
          [
            "Prosthesis Type",
            sanitized.ma_prosthesis_type,
            sanitized.ma_prosthesis_type_other,
            "ma_prosthesis_type",
          ],
          [
            "Abutment Type",
            sanitized.ma_abutment_type,
            sanitized.ma_abutment_type_other,
            "ma_abutment_type",
          ],
          [
            "Type of Retention",
            sanitized.ma_retention_type,
            sanitized.ma_retention_type_other,
            "ma_retention_type",
          ],
          [
            "Crown/Bridge Material",
            sanitized.ma_crown_material,
            sanitized.ma_crown_material_other,
            "ma_crown_material",
          ],
        ];
        for (const [label, val, other] of rows) {
          if (!val) {
            notify("Missing Field", `Please select ${label}.`);
            return;
          }
          if (!otherFilled(val, other)) {
            notify(
              "Missing Field",
              `Please describe the custom ${label}.`,
            );
            return;
          }
        }
      } else if (g === "B") {
        if (!sanitized.fa_prosthetic_plan) {
          notify("Missing Field", "Please select the Prosthetic Plan.");
          return;
        }
        if (
          !otherFilled(
            sanitized.fa_prosthetic_plan,
            sanitized.fa_prosthetic_plan_other,
          )
        ) {
          notify(
            "Missing Field",
            "Please describe the custom Prosthetic Plan.",
          );
          return;
        }
      } else if (g === "C") {
        if (!sanitized.zp_prosthetic_plan) {
          notify("Missing Field", "Please select the Prosthetic Plan.");
          return;
        }
        if (
          !otherFilled(
            sanitized.zp_prosthetic_plan,
            sanitized.zp_prosthetic_plan_other,
          )
        ) {
          notify(
            "Missing Field",
            "Please describe the custom Prosthetic Plan.",
          );
          return;
        }
      }
    }
    // iter-137: Type of Attachment is required when Prosthetic Plan is Overdenture-with-Attachment.
    if (sanitized.prosthetic_plan === "Overdenture with Attachment") {
      if (!sanitized.attachment_type) {
        notify(
          "Missing Field",
          "Please select the Type of Attachment for the Overdenture.",
        );
        return;
      }
      if (
        sanitized.attachment_type === "Other" &&
        !sanitized.attachment_type_other?.trim()
      ) {
        notify(
          "Missing Field",
          "Please specify the custom Attachment Type.",
        );
        return;
      }
    }

    setLoading(true);
    try {
      // Per-cluster intraoral findings → flatten the FIRST run's values into the
      // legacy single fields so the existing case-detail / PDF renderers keep
      // working without changes. Only fires when we actually rendered the
      // per-cluster cards (≥2 missing teeth, non-Single Conventional Implant,
      // not Overdenture-with-Attachment).
      const usingPerSite =
        (sanitized.missing_teeth || []).length >= 2 &&
        sanitized.implant_procedure_type !== "Single Conventional Implant" &&
        !(
          NON_FULL_ARCH_TYPES.has(sanitized.implant_procedure_type) &&
          sanitized.prosthetic_plan === "Overdenture with Attachment"
        );
      let legacyRidge = sanitized.ridge_contour;
      let legacySoft = sanitized.soft_tissue_thickness;
      let legacyKera = sanitized.keratinized_mucosa;
      if (usingPerSite) {
        const runs = findMissingRuns(sanitized.missing_teeth || []);
        const firstLeader =
          runs.length > 0
            ? clusterLeader(runs[0].positions) || runs[0].positions[0]
            : "";
        const firstSite =
          (sanitized.clinical_exam_per_site || {})[firstLeader] || {};
        legacyRidge = firstSite.ridge_contour || "";
        legacySoft = firstSite.soft_tissue_thickness || "";
        legacyKera = firstSite.keratinized_mucosa || "";
      }
      const payload = {
        ...sanitized,
        ridge_contour: legacyRidge,
        soft_tissue_thickness: legacySoft,
        keratinized_mucosa: legacyKera,
        patient_name: sanitizeString(sanitized.patient_name),
        registration_number: sanitizeString(sanitized.registration_number),
        receipt_number: sanitizeString(sanitized.receipt_number),
        bone_graft_specifications: sanitizeString(
          sanitized.bone_graft_specifications,
        ),
        amount_paid: parseFloat(sanitized.amount_paid) || 0,
        overdenture_type: isImplantOverdenture(sanitized.implant_procedure_type)
          ? sanitized.overdenture_type || ""
          : "",
        // Dec 2026: per-site plan; the case-level sinus-lift label and the
        // Elian socket map (Research Module) are derived from it.
        site_plan: usesSitePlan(sanitized.implant_procedure_type)
          ? sanitized.site_plan || {}
          : {},
        sinus_lift_type:
          sanitized.implant_procedure_type === "Sinus Lift"
            ? sinusLiftCaseLabel(sanitized.site_plan || {})
            : "",
        socket_types: Object.fromEntries(
          Object.entries(sanitized.site_plan || {})
            .filter(([, e]) => !!e?.socket_type)
            .map(([t, e]) => [t, e.socket_type as string]),
        ),
        checklist: {
          pre_surgical: {
            items: CHECKLIST_DATA.pre_surgical.items.map((item) => ({
              id: item.id,
              label: item.label,
              value: checklistItems[item.id] || false,
            })),
            additional_fields: {},
          },
        },
        prosthetic_plan:
          sanitized.prosthetic_plan === "Other"
            ? `Other: ${sanitizeString(sanitized.prosthetic_plan_other)}`
            : sanitized.prosthetic_plan,
        // Preserve the Type of Attachment selection on the payload so the
        // backend stores it alongside the plan (iter-137).
        attachment_type:
          sanitized.prosthetic_plan === "Overdenture with Attachment"
            ? sanitized.attachment_type === "Other"
              ? `Other: ${sanitizeString(sanitized.attachment_type_other)}`
              : sanitized.attachment_type
            : "",
        ...(cbctFiles.filter((f) => f !== null).length > 0
          ? {
              cbct_files: cbctFiles
                .filter((f) => f !== null)
                .map((f) => ({
                  filename: f!.filename,
                  original_name: f!.original_name,
                  content_type: f!.content_type,
                })),
              cbct_file: cbctFiles[0]?.filename || "",
              cbct_original_name: cbctFiles[0]?.original_name || "",
              cbct_content_type: cbctFiles[0]?.content_type || "",
            }
          : {}),
        // iter-356: Patient Intra-oral Photograph payload — includes the fixed
        // labels for slots 0 + 1 and the user-entered labels for extras.
        ...(intraoralPhotos.filter((f) => f !== null).length > 0
          ? {
              intraoral_photos: intraoralPhotos
                .filter((f) => f !== null)
                .map((f, i) => ({
                  filename: f!.filename,
                  original_name: f!.original_name,
                  content_type: f!.content_type,
                  label:
                    f!.label ||
                    (i < INTRAORAL_LABELS.length
                      ? INTRAORAL_LABELS[i]
                      : `Photo ${i + 1}`),
                })),
            }
          : {}),
        // iter-Feb-2026: Zygoma & Pterygoid workflow payload — only send
        // when procedure type is one of the advanced maxillary types.
        ...(isZygomaPterygoidProcedure(sanitized.implant_procedure_type)
          ? {
              zygoma_pterygoid_data: {
                phase1: sanitized.zygoma_pterygoid_data || {},
              },
              zygoma_pterygoid_configuration:
                sanitized.zygoma_pterygoid_configuration || "",
            }
          : {}),
        // iter-Feb-2026 (v3): Conventional implant sites for mixed cases.
        ...(needsConventionalImplantLocation(sanitized.implant_procedure_type)
          ? {
              conventional_implant_locations:
                sanitized.conventional_implant_locations || [],
            }
          : {}),
        // iter-Feb-2026 / -C — SC + overlap-with-Single workflow payload.
        // Send SC fields when effective workflow is 'SC' (pure SC OR overlap
        // types with num_implants='Single Implant').
        ...(getEffectiveWorkflow(
          sanitized.implant_procedure_type,
          sanitized.num_implants,
        ) === "SC"
          ? {
              type_of_provisional: sanitized.loading_type.includes(
                "Immediate Loading",
              )
                ? sanitized.type_of_provisional || ""
                : "",
              type_of_provisional_other:
                sanitized.loading_type.includes("Immediate Loading") &&
                sanitized.type_of_provisional === "Other"
                  ? sanitized.type_of_provisional_other || ""
                  : "",
              sc_abutment_type: sanitized.sc_abutment_type || "",
              sc_abutment_type_other:
                sanitized.sc_abutment_type === "Other"
                  ? sanitized.sc_abutment_type_other || ""
                  : "",
              sc_retention_type: sanitized.sc_retention_type || "",
              sc_retention_type_other:
                sanitized.sc_retention_type === "Other"
                  ? sanitized.sc_retention_type_other || ""
                  : "",
              sc_crown_material: sanitized.sc_crown_material || "",
              sc_crown_material_other:
                sanitized.sc_crown_material === "Other"
                  ? sanitized.sc_crown_material_other || ""
                  : "",
            }
          : {}),
        // iter-Feb-2026-B / -C — Multiple/Full-Arch/Zygoma workflow payload.
        // Uses the effective workflow so overlap types with num_implants='Multiple Implants'
        // route to Group A automatically.
        ...(() => {
          const g = getEffectiveWorkflow(
            sanitized.implant_procedure_type,
            sanitized.num_implants,
          );
          if (!g || g === "SC") return {};
          const provIL = sanitized.loading_type.includes("Immediate Loading");
          const base: Record<string, any> = {
            type_of_provisional: provIL
              ? sanitized.type_of_provisional || ""
              : "",
            type_of_provisional_other:
              provIL && sanitized.type_of_provisional === "Other"
                ? sanitized.type_of_provisional_other || ""
                : "",
          };
          if (g === "A") {
            base.ma_prosthesis_type = sanitized.ma_prosthesis_type || "";
            base.ma_prosthesis_type_other =
              sanitized.ma_prosthesis_type === "Other"
                ? sanitized.ma_prosthesis_type_other || ""
                : "";
            base.ma_abutment_type = sanitized.ma_abutment_type || "";
            base.ma_abutment_type_other =
              sanitized.ma_abutment_type === "Other"
                ? sanitized.ma_abutment_type_other || ""
                : "";
            base.ma_retention_type = sanitized.ma_retention_type || "";
            base.ma_retention_type_other =
              sanitized.ma_retention_type === "Other"
                ? sanitized.ma_retention_type_other || ""
                : "";
            base.ma_crown_material = sanitized.ma_crown_material || "";
            base.ma_crown_material_other =
              sanitized.ma_crown_material === "Other"
                ? sanitized.ma_crown_material_other || ""
                : "";
          } else if (g === "B") {
            base.fa_prosthetic_plan = sanitized.fa_prosthetic_plan || "";
            base.fa_prosthetic_plan_other =
              sanitized.fa_prosthetic_plan === "Other"
                ? sanitized.fa_prosthetic_plan_other || ""
                : "";
          } else if (g === "C") {
            base.zp_prosthetic_plan = sanitized.zp_prosthetic_plan || "";
            base.zp_prosthetic_plan_other =
              sanitized.zp_prosthetic_plan === "Other"
                ? sanitized.zp_prosthetic_plan_other || ""
                : "";
          }
          return base;
        })(),
      };

      let res;
      if (augResumeId) {
        // iter-393: post-augmentation — merge Phase 1 details onto the existing case.
        res = await api.put(
          `/procedures/${augResumeId}/augmentation/complete-phase1`,
          payload,
        );
      } else if (createdProcedureId && !existingImplantDraft) {
        // Back from Implant Selection, or a resumed draft: save onto the same
        // case. Posting again would create a second copy of it.
        res = await api.put(`/procedures/${createdProcedureId}/draft-details`, payload);
        setPhase1Diagnosis(res.data.phase1_diagnosis?.text ? res.data.phase1_diagnosis : null);
        const removed: string[] = res.data.removed_implant_positions || [];
        if (removed.length) {
          notify(
            "Implant plan updated",
            `The implant planned for ${removed.join(", ")} was removed because ${removed.length > 1 ? "those sites are" : "that site is"} no longer part of this case.`,
          );
        }
      } else {
        res = await api.post("/procedures", payload);
      }

      const procId = res.data.id || res.data._id || augResumeId;

      // ── Persist Atrophy Assessment for Full-Arch cases (silent guidance) ──
      if (isFullArch && procId) {
        const atrophyPayload: any = {};
        const fnum = (s: string) => {
          const v = parseFloat(s);
          return Number.isFinite(v) ? v : null;
        };
        if (formData.arch === "Maxillary" || formData.arch === "Both") {
          const ah = fnum(formData.atrophy_max_ant_h);
          const ph = fnum(formData.atrophy_max_post_h);
          if (ah !== null && ph !== null) {
            atrophyPayload.maxilla = {
              anterior_height: ah,
              posterior_height: ph,
              anterior_width: fnum(formData.atrophy_max_ant_w),
              posterior_width: fnum(formData.atrophy_max_post_w),
            };
          }
        }
        if (formData.arch === "Mandibular" || formData.arch === "Both") {
          const ah = fnum(formData.atrophy_man_ant_h);
          const ph = fnum(formData.atrophy_man_post_h);
          if (ah !== null && ph !== null) {
            atrophyPayload.mandible = {
              anterior_height: ah,
              posterior_height: ph,
              anterior_width: fnum(formData.atrophy_man_ant_w),
              posterior_width: fnum(formData.atrophy_man_post_w),
            };
          }
        }
        if (Object.keys(atrophyPayload).length > 0) {
          try {
            await api.put(
              `/procedures/${procId}/atrophy-assessment`,
              atrophyPayload,
            );
          } catch {
            /* best effort — don't block case creation */
          }
        }
      }

      setCreatedProcedureId(procId);
      setStep("implants");
      await clearPersistedForm();
    } catch (err: any) {
      if (isNetworkError(err)) {
        // UI/UX plan item 4: keep the entries and say why nothing was sent.
        AsyncStorage.setItem(FORM_STORAGE_KEY, JSON.stringify({ formData, checklistItems })).catch(() => {});
        notify(OFFLINE_SUBMIT_TITLE, "Nothing was sent. Your entries are still in the form and saved on this device. Submit again when you are back online.");
      } else {
        notify("Error", apiErrorText(err, "Failed to create case"));
      }
    } finally {
      setLoading(false);
    }
  };

  return {
    handleContinueToImplants,
  };
}

export type NewCaseSubmit = ReturnType<typeof caseSubmit>;
