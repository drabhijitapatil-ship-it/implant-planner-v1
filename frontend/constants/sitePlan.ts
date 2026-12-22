/**
 * Per-site implant procedures (Dec 2026) — mirrors backend/site_procedures.py.
 *
 * Phase 1 `site_plan` (keyed by FDI tooth): what is planned at each marked
 * tooth — healed ridge, early placement, immediate (extract & place) or
 * Partial Extraction Therapy — plus extraction-socket findings for teeth that
 * will be extracted, and (Sinus Lift cases only) the sinus lift per site.
 *
 * Phase 2: `site_outcomes` (per implant: done as planned? + extraction
 * details) and `augmentation_by_site` (grafting per site, may include a tooth
 * with no implant).
 *
 * Placement types follow the ITI classification: immediate = Type 1,
 * early = Types 2/3, healed = Type 4.
 */

export const MULTIPLE_IMPLANTS = 'Multiple Implants';
export const LEGACY_MULTIPLE = 'Multiple Conventional Implants';
export const LEGACY_GUIDED_SURGERY = 'Guided Surgery';

export const normalizeProcedureType = (t?: string | null): string =>
  t === LEGACY_MULTIPLE ? MULTIPLE_IMPLANTS : t || '';

export const isMultipleImplants = (t?: string | null): boolean =>
  t === MULTIPLE_IMPLANTS || t === LEGACY_MULTIPLE;

export type SiteType = 'healed' | 'early' | 'immediate' | 'pet' | 'failed_implant';
export type SinusLift = 'none' | 'indirect' | 'direct';

export const SITE_TYPES: SiteType[] = ['healed', 'early', 'immediate', 'pet', 'failed_implant'];
export const SITE_TYPE_LABELS: Record<SiteType, string> = {
  healed: 'Healed site (conventional)',
  early: 'Early placement (4–16 weeks after extraction)',
  immediate: 'Immediate implant (extract and place)',
  pet: 'Partial Extraction Therapy (socket shield)',
  failed_implant: 'Previously failed implant site',
};
export const SITE_TYPE_SHORT: Record<SiteType, string> = {
  healed: 'Healed',
  early: 'Early placement',
  immediate: 'Immediate',
  pet: 'PET',
  failed_implant: 'Previously Failed Implant',
};
/** Chip / FDI-chart colour per site type. */
export const SITE_TYPE_COLORS: Record<SiteType, string> = {
  healed: '#E53935',
  early: '#8E24AA',
  immediate: '#EF6C00',
  pet: '#00897B',
  failed_implant: '#6D4C41',
};
export const EXTRACTION_SITE_TYPES = new Set<SiteType>(['immediate', 'pet']);
export const isExtractionSite = (st?: string | null) => EXTRACTION_SITE_TYPES.has(st as SiteType);

const ALLOWED: Record<string, SiteType[]> = {
  'Single Conventional Implant': ['healed', 'early', 'failed_implant'],
  [MULTIPLE_IMPLANTS]: ['healed', 'early', 'immediate', 'pet', 'failed_implant'],
  'Immediate Implant': ['immediate'],
  'Partial Extraction Therapy': ['pet'],
  'Implant Placement with Guided Bone Regeneration': ['healed', 'early', 'immediate', 'failed_implant'],
  'Sinus Lift': ['healed', 'early', 'immediate', 'failed_implant'],
  [LEGACY_GUIDED_SURGERY]: ['healed', 'early', 'immediate', 'pet', 'failed_implant'],
};

export const allowedSiteTypes = (procType?: string | null): SiteType[] =>
  ALLOWED[normalizeProcedureType(procType)] || [];

export const usesSitePlan = (procType?: string | null): boolean =>
  allowedSiteTypes(procType).length > 0;

export const defaultSiteType = (procType?: string | null): SiteType => {
  const n = normalizeProcedureType(procType);
  if (n === 'Immediate Implant') return 'immediate';
  if (n === 'Partial Extraction Therapy') return 'pet';
  return 'healed';
};

export const SINUS_LIFT_OPTIONS: { value: SinusLift; label: string }[] = [
  { value: 'none', label: 'No sinus lift' },
  { value: 'indirect', label: 'Indirect' },
  { value: 'direct', label: 'Direct' },
];
export const SINUS_LIFT_TEETH = new Set(['14', '15', '16', '17', '24', '25', '26', '27']);

export const TOOTH_CONDITIONS = [
  'Root stump / retained root',
  'Fractured tooth',
  'Non-restorable caries',
  'Failed endodontic treatment',
  'Periodontally compromised',
  'Other',
];
export const SOCKET_TYPES = ['Type I', 'Type II', 'Type III'];
export const BUCCAL_PLATE_OPTIONS = [
  'Intact, thick (≥1 mm)',
  'Intact, thin (<1 mm)',
  'Dehiscence',
  'Fenestration',
  'Absent',
];
export const INFECTION_OPTIONS = [
  'None',
  'Chronic periapical lesion',
  'Acute infection / abscess',
  'Periodontal infection',
];
export const ROOT_OPTIONS = ['Single root', 'Two roots', 'Three roots', 'Root remnant only'];
export const BUCCAL_PLATE_AFTER_OPTIONS = ['Intact', 'Fractured / dehiscence', 'Lost'];

export interface SitePlanEntry {
  site_type?: SiteType | '';
  weeks_since_extraction?: string;
  tooth_condition?: string;
  tooth_condition_other?: string;
  socket_type?: string;
  buccal_plate?: string;
  infection?: string;
  roots?: string;
  sinus_lift?: SinusLift;
  notes?: string;
}
export type SitePlan = Record<string, SitePlanEntry>;

export interface SiteOutcome {
  site_type_planned?: SiteType;
  site_type_done?: SiteType;
  deviation_reason?: string;
  extraction_atraumatic?: string;
  buccal_plate_after_extraction?: string;
  jumping_gap_mm?: string;
}
export type SiteOutcomes = Record<string, SiteOutcome>;

const fdiKey = (t: string) => {
  const n = parseInt(t, 10);
  return Number.isFinite(n) ? Math.floor(n / 10) * 10 + (n % 10) : 999;
};
export const sortTeeth = (teeth: string[]) =>
  Array.from(new Set(teeth.map(String))).sort((a, b) => fdiKey(a) - fdiKey(b));

/**
 * Keep the site plan in step with the FDI chart: drop teeth no longer marked,
 * add newly marked teeth with the default type (or the only allowed type),
 * and clear options the case type no longer allows.
 */
export function syncSitePlan(plan: SitePlan | undefined | null, procType: string, missingTeeth: string[]): SitePlan {
  const allowed = allowedSiteTypes(procType);
  if (!allowed.length) return {};
  const out: SitePlan = {};
  const isSinus = normalizeProcedureType(procType) === 'Sinus Lift';
  for (const t of sortTeeth(missingTeeth || [])) {
    const prev = (plan || {})[t] || {};
    let st = prev.site_type as SiteType | '' | undefined;
    if (!st || !allowed.includes(st as SiteType)) {
      st = allowed.length === 1 ? allowed[0] : allowed.includes(defaultSiteType(procType)) ? defaultSiteType(procType) : '';
    }
    const e: SitePlanEntry = { ...prev, site_type: st };
    if (!isExtractionSite(st)) {
      delete e.tooth_condition; delete e.tooth_condition_other; delete e.socket_type;
      delete e.buccal_plate; delete e.infection; delete e.roots;
    }
    if (st !== 'early') delete e.weeks_since_extraction;
    if (isSinus) {
      e.sinus_lift = SINUS_LIFT_TEETH.has(t) ? (prev.sinus_lift || 'none') : 'none';
    } else {
      delete e.sinus_lift;
    }
    out[t] = e;
  }
  return out;
}

/** Older cases have no stored plan — the one implied by their procedure type. */
export function deriveSitePlan(procType: string, missingTeeth: string[], legacySinusLiftType?: string, socketTypes?: Record<string, string>): SitePlan {
  if (!usesSitePlan(procType)) return {};
  const st = defaultSiteType(procType);
  const sl: SinusLift | undefined = normalizeProcedureType(procType) === 'Sinus Lift'
    ? legacySinusLiftType === 'Direct Sinus Lift' ? 'direct' : legacySinusLiftType === 'Indirect Sinus Lift' ? 'indirect' : 'none'
    : undefined;
  const plan: SitePlan = {};
  for (const t of sortTeeth(missingTeeth || [])) {
    plan[t] = { site_type: st, ...(sl ? { sinus_lift: sl } : {}), ...(isExtractionSite(st) && socketTypes?.[t] ? { socket_type: socketTypes[t] } : {}) };
  }
  return plan;
}

export const sitePlanOf = (proc: any): SitePlan =>
  proc?.site_plan && Object.keys(proc.site_plan).length
    ? proc.site_plan
    : deriveSitePlan(proc?.implant_procedure_type, proc?.missing_teeth || [], proc?.sinus_lift_type, proc?.socket_types);

/** Human-readable list of what is still missing in the Site Plan. */
export function sitePlanMissing(plan: SitePlan, procType: string, missingTeeth: string[]): string[] {
  if (!usesSitePlan(procType)) return [];
  const out: string[] = [];
  for (const t of sortTeeth(missingTeeth || [])) {
    const e = plan?.[t] || {};
    if (!e.site_type) {
      out.push(`Site type (FDI ${t})`);
      continue;
    }
    if (isExtractionSite(e.site_type)) {
      if (!e.tooth_condition) out.push(`Tooth condition (FDI ${t})`);
      else if (e.tooth_condition === 'Other' && !e.tooth_condition_other?.trim()) out.push(`Describe tooth condition (FDI ${t})`);
      if (!e.socket_type) out.push(`Socket type (FDI ${t})`);
      if (!e.buccal_plate) out.push(`Buccal plate (FDI ${t})`);
      if (!e.infection) out.push(`Infection (FDI ${t})`);
    }
  }
  if (normalizeProcedureType(procType) === 'Sinus Lift' && (missingTeeth || []).length > 0) {
    const any = (missingTeeth || []).some((t) => ['indirect', 'direct'].includes(plan?.[t]?.sinus_lift || ''));
    if (!any) out.push('Sinus lift (Indirect or Direct) at one site at least');
  }
  return out;
}

/** Teeth to be extracted at surgery (immediate / PET sites). */
export const extractionTeeth = (plan: SitePlan): string[] =>
  sortTeeth(Object.keys(plan || {}).filter((t) => isExtractionSite(plan[t]?.site_type)));

/** 'Healed: 45 · Immediate: 46' */
export function sitePlanSummary(plan: SitePlan): string {
  const by: Partial<Record<SiteType, string[]>> = {};
  for (const t of sortTeeth(Object.keys(plan || {}))) {
    const st = plan[t]?.site_type as SiteType;
    if (st) (by[st] = by[st] || []).push(t);
  }
  const parts = SITE_TYPES.filter((s) => by[s]?.length).map((s) => `${SITE_TYPE_SHORT[s]}: ${by[s]!.join(', ')}`);
  const sl = sortTeeth(Object.keys(plan || {}).filter((t) => ['indirect', 'direct'].includes(plan[t]?.sinus_lift || '')));
  if (sl.length) parts.push(`Sinus lift: ${sl.map((t) => `${t} (${plan[t].sinus_lift === 'direct' ? 'Direct' : 'Indirect'})`).join(', ')}`);
  return parts.join(' · ');
}

/** Case-level sinus-lift label derived from the per-site choices. */
export function sinusLiftCaseLabel(plan: SitePlan): string {
  const kinds = new Set(Object.values(plan || {}).map((e) => e?.sinus_lift).filter((k) => k === 'direct' || k === 'indirect'));
  if (kinds.size === 2) return 'Direct and Indirect Sinus Lift';
  if (kinds.has('direct')) return 'Direct Sinus Lift';
  if (kinds.has('indirect')) return 'Indirect Sinus Lift';
  return '';
}

/**
 * Implant-library `indicated_procedures` labels that suit a site — so the
 * implant picker highlights immediate-indicated systems at an immediate site
 * even inside a Multiple Implants case.
 */
export function libraryProcedureNames(siteType: string | undefined, procType: string): string[] {
  const n = normalizeProcedureType(procType);
  const names = new Set<string>([n]);
  if (n === MULTIPLE_IMPLANTS) names.add(LEGACY_MULTIPLE);
  if (siteType === 'healed' || siteType === 'early' || siteType === 'failed_implant') {
    names.add('Single Conventional Implant'); names.add(LEGACY_MULTIPLE); names.add(MULTIPLE_IMPLANTS);
  } else if (siteType === 'immediate') {
    names.add('Immediate Implant');
  } else if (siteType === 'pet') {
    names.add('Partial Extraction Therapy'); names.add('Immediate Implant');
  }
  return Array.from(names);
}

/** Phase 2: missing items in the per-implant placement record. */
export function siteOutcomesMissing(outcomes: SiteOutcomes, positions: string[], plan: SitePlan, procType: string): string[] {
  const out: string[] = [];
  for (const pos of positions) {
    if (!/^[1-4][1-8]$/.test(String(pos))) continue;
    const planned = (plan?.[pos]?.site_type as SiteType) || defaultSiteType(procType);
    const o = outcomes?.[pos] || {};
    const done = o.site_type_done || planned;
    if (done !== planned && !o.deviation_reason?.trim()) out.push(`Reason for change at ${pos}`);
    if (isExtractionSite(done)) {
      if (!o.extraction_atraumatic) out.push(`Atraumatic extraction (${pos})`);
      if (!o.buccal_plate_after_extraction) out.push(`Buccal plate after extraction (${pos})`);
      const g = parseFloat(o.jumping_gap_mm || '');
      if (!o.jumping_gap_mm || !Number.isFinite(g) || g < 0 || g > 10) out.push(`Jumping gap in mm, 0–10 (${pos})`);
    }
  }
  return out;
}
