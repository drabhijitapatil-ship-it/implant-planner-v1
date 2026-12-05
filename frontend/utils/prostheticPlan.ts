/**
 * Prosthetic plan + provisional prosthesis readers shared by Case Details,
 * the Phase 3 form banner and the Phase 3 hand-off PDF.
 */

export const resolveOther = (v?: string | null, other?: string | null): string =>
  v === 'Other' && other ? `Other — ${other}` : (v || '');

const OVERLAP = new Set(['Immediate Implant', 'Partial Extraction Therapy', 'Implant Placement with Guided Bone Regeneration', 'Guided Surgery', 'Sinus Lift']);
const GROUP_C = new Set(['Quad Zygoma Implants', 'Zygoma and Pterygoid Implants', 'Zygoma and Conventional Implants', 'Zygoma, Pterygoid and Conventional Implants']);
const GROUP_B = new Set(['All on 4', 'All on 6', 'All on X', 'Implant Overdenture']);
const GROUP_A = new Set(['Multiple Implants', 'Multiple Conventional Implants', 'Pterygoid and Conventional Implants']);

/** Final prosthetic plan from Phase 1 across SC / Group A / B / C workflows, falling back to the legacy `prosthetic_plan`. */
export function composePhase1Plan(d: any): string {
  if (!d) return '';
  const pType = d.implant_procedure_type || '';
  const numImpl = d.num_implants || '';
  const isSC = pType === 'Single Conventional Implant' || (OVERLAP.has(pType) && numImpl === 'Single Implant');
  const bits: string[] = [];
  let summary = '';
  if (isSC) {
    if (d.sc_abutment_type) bits.push(`Abutment: ${resolveOther(d.sc_abutment_type, d.sc_abutment_type_other)}`);
    if (d.sc_retention_type) bits.push(`Retention: ${resolveOther(d.sc_retention_type, d.sc_retention_type_other)}`);
    if (d.sc_crown_material) bits.push(`Crown: ${resolveOther(d.sc_crown_material, d.sc_crown_material_other)}`);
    summary = bits.join(' · ');
  } else if (GROUP_A.has(pType) || (OVERLAP.has(pType) && numImpl === 'Multiple Implants')) {
    if (d.ma_prosthesis_type) bits.push(`Prosthesis: ${resolveOther(d.ma_prosthesis_type, d.ma_prosthesis_type_other)}`);
    if (d.ma_abutment_type) bits.push(`Abutment: ${resolveOther(d.ma_abutment_type, d.ma_abutment_type_other)}`);
    if (d.ma_retention_type) bits.push(`Retention: ${resolveOther(d.ma_retention_type, d.ma_retention_type_other)}`);
    if (d.ma_crown_material) bits.push(`Material: ${resolveOther(d.ma_crown_material, d.ma_crown_material_other)}`);
    summary = bits.join(' · ');
  } else if (GROUP_B.has(pType) && d.fa_prosthetic_plan) {
    summary = resolveOther(d.fa_prosthetic_plan, d.fa_prosthetic_plan_other);
  } else if (GROUP_C.has(pType) && d.zp_prosthetic_plan) {
    summary = resolveOther(d.zp_prosthetic_plan, d.zp_prosthetic_plan_other);
  }
  return summary || resolveOther(d.prosthetic_plan, d.prosthetic_plan_other);
}

export interface ProvisionalStages {
  /** Phase 1 — Type of Provisional chosen with Immediate Loading. */
  planned: string;
  /** Phase 2 Step 2 — provisional actually delivered at surgery. */
  delivered: string;
  /** Phase 3 — provisional re-evaluated / replaced at second stage. */
  reevaluated: string;
}

export function provisionalStages(d: any): ProvisionalStages {
  const p2 = d?.phase2_data || {};
  const p3 = d?.phase3_data || {};
  return {
    planned: resolveOther(d?.type_of_provisional, d?.type_of_provisional_other),
    delivered: resolveOther(p2.prosthesis_type, p2.prosthesis_type_other),
    reevaluated: resolveOther(p3.provisional_prosthesis_type, p3.provisional_prosthesis_type_other),
  };
}

/** True when Phase 2 recorded Immediate Loading Done for any implant. */
export function immediateLoadingDone(d: any): boolean {
  const p2 = d?.phase2_data || {};
  const list: string[] = Array.isArray(p2.prosthetic_components) ? p2.prosthetic_components : [];
  return list.includes('Immediate Loading Done') || p2.prosthetic_component === 'Immediate Loading Done';
}
