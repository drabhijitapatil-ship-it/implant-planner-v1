/**
 * New Case: what is still missing in each of the five milestones, for the pills at
 * the top and the checks before Continue. A plain function: no hooks here.
 */
import React from 'react';
import { usesSitePlan, sitePlanMissing } from '../../constants/sitePlan';
import { findMissingRuns, clusterLeader } from '../../utils/implantValidation';
import { isAnteriorMaxillaCase, ERA_PATIENT_FACTORS, eraValue, anteriorAreas, ERA_SITE_SELECTABLE } from '../../utils/aestheticRisk';
import { PROCEDURES_WITH_NUM_IMPLANTS_QUESTION, FULL_ARCH_GROUP, isGuidedApproach, isImplantOverdenture, getInvalidSinusLiftTeeth, CHECKLIST_DATA } from '../../constants/checklist';
import { getEffectiveWorkflow } from '../../constants/prosthesisWorkflows';
import type { NewCaseSetup } from './useNewCaseSetup';
import type { NewCaseForm } from './useNewCaseForm';

export function caseProgress(c: NewCaseSetup & NewCaseForm) {
  const {
    cbctFiles, checklistItems, createdProcedureId, existingImplantTeeth, existingOrigProcedure,
    formData, intraoralPhotos, isClinicalExamGroup, isDraftResume, isExistingImplantCase, isFullArch,
    isNonFullArch, isOverdentureNonFullArch, ridgeTeethCE, socketTeethCE,
  } = c;

  // ── Render Step: Case Details ──
  // iter-238: compute per-step completion so each pill can show a small
  // green ✓ once that section's required fields are filled. Submit (idx 4)
  // is treated as complete only when the previous 4 milestones are all
  // green (a "ready to submit" cue). Declared AFTER all state hooks but
  // BEFORE the JSX to avoid the TDZ trap that hit iter-238 first attempt.
  // iter-239: same strip now also renders for routine (non-Existing) cases
  // — milestone labels + completion logic switch on `isExistingImplantCase`.
  // iter-240: per-step *missing-fields* list — drives the tap-to-validate
  // popup so users see exactly what's outstanding before they jump.
  const FLOW_STEP_LABELS = isExistingImplantCase
    ? [
        "Case Details",
        "Implant Details",
        "Clinical Examination",
        "Medical Assessment",
        "Submit",
      ]
    : [
        "Case Details",
        "Treatment Plan",
        "Clinical Examination",
        "Phase 1 Checklist",
        "Submit",
      ];

  const missCaseDetails: string[] = [];
  const missImplantDetails: string[] = [];
  const missClinical: string[] = [];
  const missMedicalOrChecklist: string[] = [];

  // iter-296b: For drafts RESUMED from the backend (createdProcedureId set
  // OR isDraftResume true), skip ALL strict Phase 1 validation. The draft
  // already exists on the server, so the user must be free to navigate
  // Step 1 ↔ Step 2 without being re-blocked by validations that may not
  // match the legacy save schema. Strict validation is still enforced for
  // FRESH cases below and on the final Submit for Approval action at the
  // end of Step 2.
  const skipStrictPhase1 = isDraftResume || !!createdProcedureId;

  if (!skipStrictPhase1) {
    if (!formData.patient_name?.trim()) missCaseDetails.push("Patient name");
    if (!formData.registration_number?.trim())
      missCaseDetails.push("Registration number");
    if (!formData.chief_complaint?.trim())
      missCaseDetails.push("Chief complaint");
    if (!formData.supervisor_id) missCaseDetails.push("Supervising faculty");
    if (!formData.implant_incharge_id)
      missCaseDetails.push("Implant in-charge");
    if (!formData.receipt_number?.trim())
      missCaseDetails.push("Receipt number");
    if (!formData.amount_paid) missCaseDetails.push("Amount paid");

    if (isExistingImplantCase) {
      if (!existingOrigProcedure)
        missImplantDetails.push("Type of Implant Procedure Done");
      // iter-307: surface the new sub-question in the missing-fields panel
      // so it's visible alongside the other Phase-1 requirements.
      if (
        PROCEDURES_WITH_NUM_IMPLANTS_QUESTION.has(
          formData.implant_procedure_type,
        ) &&
        !formData.num_implants
      ) {
        missImplantDetails.push("Number of Implants");
      } else if (FULL_ARCH_GROUP.has(existingOrigProcedure) && !formData.arch)
        missImplantDetails.push("Arch");
      if ((existingImplantTeeth || []).length === 0)
        missImplantDetails.push("At least one tooth marked on FDI chart");
    } else {
      // iter-330b: Sinus Lift / Immediate / PET / GBR / Guided Surgery all
      // surface a Number-of-Implants sub-question in the Treatment Plan
      // section. It was being validated only for the Existing Implant
      // branch — which meant that for a fresh Sinus Lift case the user
      // could leave the dropdown empty, see no error, but still be
      // gated by the prosthetic-plan dropdown that won't render until
      // num_implants is picked. Add it here so the missing-fields panel
      // calls it out explicitly.
      if (
        PROCEDURES_WITH_NUM_IMPLANTS_QUESTION.has(
          formData.implant_procedure_type,
        ) &&
        !formData.num_implants
      ) {
        missImplantDetails.push("Number of Implants");
      }
      // iter-Feb-2026: Single-Conventional-Implant cases use the 3-part flow
      // (Abutment / Retention / Crown Material) instead of Prosthetic Plan.
      // iter-Feb-2026-B: Multiple / Full-Arch / Zygoma use group-specific plans.
      if (
        !formData.prosthetic_plan &&
        formData.implant_procedure_type !== "Single Conventional Implant" &&
        getEffectiveWorkflow(
          formData.implant_procedure_type,
          formData.num_implants,
        ) === null
      ) {
        missImplantDetails.push("Prosthetic Plan");
      }
      // iter-Feb-2026 / -C — Single-Conventional-Implant plan (3 sub-fields).
      // Applies to pure SC + overlap types with num_implants='Single Implant'.
      if (
        getEffectiveWorkflow(
          formData.implant_procedure_type,
          formData.num_implants,
        ) === "SC"
      ) {
        if (!formData.sc_abutment_type)
          missImplantDetails.push("Abutment Type");
        if (!formData.sc_retention_type)
          missImplantDetails.push("Type of Retention");
        if (!formData.sc_crown_material)
          missImplantDetails.push("Crown Material");
      }
      // iter-Feb-2026-B / -C — Group A/B/C plan validation for review pill.
      {
        const g = getEffectiveWorkflow(
          formData.implant_procedure_type,
          formData.num_implants,
        );
        if (g === "A") {
          if (!formData.ma_prosthesis_type)
            missImplantDetails.push("Prosthesis Type");
          if (!formData.ma_abutment_type)
            missImplantDetails.push("Abutment Type");
          if (!formData.ma_retention_type)
            missImplantDetails.push("Type of Retention");
          if (!formData.ma_crown_material)
            missImplantDetails.push("Crown/Bridge Material");
        } else if (g === "B") {
          if (!formData.fa_prosthetic_plan)
            missImplantDetails.push("Prosthetic Plan");
        } else if (g === "C") {
          if (!formData.zp_prosthetic_plan)
            missImplantDetails.push("Prosthetic Plan");
        }
      }
      // iter-387: surgical-approach cascade requirements
      if (!formData.procedure_surgery_type)
        missImplantDetails.push("Procedure Type");
      else if (isGuidedApproach(formData.procedure_surgery_type)) {
        if (!formData.guided_surgery_type)
          missImplantDetails.push("Type of Guided Surgery");
        else if (formData.guided_surgery_type === "Static Guide") {
          if (!formData.static_guide_type)
            missImplantDetails.push("Type of Static Guide");
          else if (!formData.sleeve_type)
            missImplantDetails.push("Type of Sleeve");
        } else if (
          formData.guided_surgery_type === "Dynamic Navigation" &&
          !formData.dynamic_nav_system
        ) {
          missImplantDetails.push("Dynamic Navigation Surgery System");
        }
      }
      if (isFullArch && !formData.arch) missImplantDetails.push("Arch");
      if (
        isImplantOverdenture(formData.implant_procedure_type) &&
        !formData.overdenture_type
      )
        missImplantDetails.push("Type of Overdenture");
      if (
        !isFullArch &&
        !isOverdentureNonFullArch &&
        (formData.missing_teeth || []).length === 0
      )
        missImplantDetails.push("At least one missing tooth on FDI chart");
      // iter-328: Sinus Lift extras surfaced in the missing-fields panel
      // Dec 2026: Site Plan (per marked tooth).
      if (usesSitePlan(formData.implant_procedure_type)) {
        missImplantDetails.push(
          ...sitePlanMissing(
            formData.site_plan || {},
            formData.implant_procedure_type,
            formData.missing_teeth || [],
          ),
        );
      }
      if (formData.implant_procedure_type === "Sinus Lift") {
        if (!formData.bone_graft_material_details?.trim())
          missImplantDetails.push("Details of Bone Graft Material");
        const invalid = getInvalidSinusLiftTeeth(formData.missing_teeth || []);
        if (invalid.length > 0)
          missImplantDetails.push(
            `Sinus Lift requires maxillary posterior teeth (invalid: ${invalid.join(", ")})`,
          );
      }
    }

    // iter-316: Clinical Examination validation now mirrors the UI's
    // dual-path rendering. When the user is in the per-tooth cluster mode
    // (≥ 2 missing teeth, not Single Conventional Implant, not full-arch),
    // values are stored under `edentulous_site_measurements[tooth].{oc,md}`
    // and `clinical_exam_per_site[leader].ridge_contour` — NOT in the flat
    // legacy keys. Previously the validator only checked the flat keys, so
    // cluster-mode cases were stuck on "Clinical Examination has missing
    // fields" forever.
    const missingTeeth = formData.missing_teeth || [];
    const isClusterMode =
      isClinicalExamGroup &&
      !isOverdentureNonFullArch &&
      missingTeeth.length >= 2 &&
      formData.implant_procedure_type !== "Single Conventional Implant";

    if (isClusterMode) {
      // Dec 2026: extraction sites (Immediate / PET) have no ridge to measure.
      const runs = findMissingRuns(ridgeTeethCE);
      const measurements = formData.edentulous_site_measurements || {};
      const perSite = formData.clinical_exam_per_site || {};
      const ridgeRequired =
        formData.implant_procedure_type !== "Single Conventional Implant";
      for (const run of runs) {
        const positions = run.positions;
        const isCluster = positions.length >= 2;
        const leader = clusterLeader(positions) || positions[0];
        if (isCluster) {
          // Shared mesiodistal span on the leader; per-tooth oc on every tooth.
          if (!measurements[leader]?.md) {
            missClinical.push(`Mesiodistal span (FDI ${leader})`);
          }
          for (const t of positions) {
            if (!measurements[t]?.oc)
              missClinical.push(`Occlusocervical height (FDI ${t})`);
          }
          if (ridgeRequired && !perSite[leader]?.ridge_contour)
            missClinical.push(`Ridge contour (FDI ${leader})`);
        } else {
          // Singleton — both oc + md on the tooth; ridge per-site (if required).
          const t = positions[0];
          if (!measurements[t]?.oc)
            missClinical.push(`Occlusocervical height (FDI ${t})`);
          if (!measurements[t]?.md)
            missClinical.push(`Mesiodistal space (FDI ${t})`);
          if (ridgeRequired && !perSite[t]?.ridge_contour)
            missClinical.push(`Ridge contour (FDI ${t})`);
        }
      }
    } else if (
      !isFullArch &&
      !isOverdentureNonFullArch &&
      socketTeethCE.length === 0
    ) {
      if (!formData.occlusocervical_height)
        missClinical.push("Occlusocervical height");
      if (!formData.mesiodistal_space) missClinical.push("Mesiodistal space");
      if (!formData.ridge_contour) missClinical.push("Ridge contour");
    }

    // iter-Jun-2026: Esthetic Risk Assessment is mandatory once any anterior
    // maxillary tooth (FDI 11–13 / 21–23) is marked on the chart.
    if (
      isNonFullArch &&
      !isOverdentureNonFullArch &&
      !isExistingImplantCase &&
      isAnteriorMaxillaCase(missingTeeth)
    ) {
      for (const f of ERA_PATIENT_FACTORS) {
        if (!eraValue(formData, f.key))
          missClinical.push(`Aesthetic Risk — ${f.label}`);
      }
      const areas = anteriorAreas(missingTeeth);
      for (const area of areas) {
        const tag = areas.length > 1 ? ` (${area.label})` : "";
        for (const f of ERA_SITE_SELECTABLE) {
          if (!eraValue(formData, f.key, area.leader))
            missClinical.push(`Aesthetic Risk — ${f.label}${tag}`);
        }
      }
    }

    if (isExistingImplantCase) {
      const ma = formData.medical_assessment || {};
      if (!ma.diabetes) missMedicalOrChecklist.push("Diabetes");
      if (!ma.smoking) missMedicalOrChecklist.push("Smoking status");
      if (!ma.anticoagulant)
        missMedicalOrChecklist.push("Anticoagulant therapy");
      if (!ma.osteoporosis)
        missMedicalOrChecklist.push("Osteoporosis medication");
      if (!ma.radiation) missMedicalOrChecklist.push("Radiation therapy");
      if (!ma.asa_class) missMedicalOrChecklist.push("ASA Classification");
    } else {
      if (!cbctFiles[0] || !cbctFiles[1])
        missMedicalOrChecklist.push("Both CBCT Reports");
      if (!intraoralPhotos[0] || !intraoralPhotos[1])
        missMedicalOrChecklist.push("Both Patient Intra-oral Photographs");
      if (!formData.medical_assessment?.asa_class)
        missMedicalOrChecklist.push("ASA Classification");
      if (!formData.loading_type || formData.loading_type.length === 0)
        missMedicalOrChecklist.push("Type of Loading");
      // iter-Feb-2026 / -B / -C — Type of Provisional (any workflow group)
      if (
        getEffectiveWorkflow(
          formData.implant_procedure_type,
          formData.num_implants,
        ) !== null &&
        (formData.loading_type || []).includes("Immediate Loading") &&
        !formData.type_of_provisional
      ) {
        missMedicalOrChecklist.push("Type of Provisional");
      }
      const ma = formData.medical_assessment || {};
      if (!ma.diabetes)
        missMedicalOrChecklist.push("Diabetes (medical assessment)");
      if (!ma.smoking)
        missMedicalOrChecklist.push("Smoking status (medical assessment)");
      if (!ma.anticoagulant)
        missMedicalOrChecklist.push(
          "Anticoagulant therapy (medical assessment)",
        );
      if (!ma.osteoporosis)
        missMedicalOrChecklist.push(
          "Osteoporosis medication (medical assessment)",
        );
      if (!ma.radiation)
        missMedicalOrChecklist.push("Radiation therapy (medical assessment)");
      const mandatoryItems = CHECKLIST_DATA.pre_surgical.items
        .filter((it) => it.id !== "medical_assessment")
        .filter((it) => !(isFullArch && it.id === "oral_prophylaxis"));
      for (const it of mandatoryItems) {
        if (typeof checklistItems[it.id] !== "boolean") {
          missMedicalOrChecklist.push(`${it.label} (Yes/No required)`);
        }
      }
    }
  }

  const flowStepMissing: string[][] = [
    missCaseDetails,
    missImplantDetails,
    missClinical,
    missMedicalOrChecklist,
    [],
  ];
  // Submit pill (idx 4) is "missing" if any of the prior 4 are not green —
  // its missing list is the union of upstream blockers so the user gets a
  // single roll-up summary when they tap it.
  flowStepMissing[4] = [
    ...(missCaseDetails.length ? ["Case Details has missing fields"] : []),
    ...(missImplantDetails.length
      ? [
          isExistingImplantCase
            ? "Implant Details has missing fields"
            : "Treatment Plan has missing fields",
        ]
      : []),
    ...(missClinical.length ? ["Clinical Examination has missing fields"] : []),
    ...(missMedicalOrChecklist.length
      ? [
          isExistingImplantCase
            ? "Medical Assessment has missing fields"
            : "Phase 1 Checklist has missing fields",
        ]
      : []),
  ];

  const existingStepDone = flowStepMissing.map((arr) => arr.length === 0);
  // iter-241: progress strip now renders immediately on landing on New Case
  // (was gated on procedure-type being picked). Pre-selection it shows the
  // routine flow's first 5 labels; once the user picks "Existing Implant"
  // the labels swap automatically via `FLOW_STEP_LABELS`.
  const showFlowStrip = true;

  return {
    FLOW_STEP_LABELS, missCaseDetails, missImplantDetails, missClinical, missMedicalOrChecklist,
    skipStrictPhase1, flowStepMissing, existingStepDone, showFlowStrip,
  };
}

export type NewCaseProgress = ReturnType<typeof caseProgress>;
