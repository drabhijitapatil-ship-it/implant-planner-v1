/**
 * Manual exec test for the per-site plan helpers (Dec 2026).
 * Run (dependency-free, like the other tests here):
 *   npx esbuild tests/sitePlan.test.ts --bundle --platform=node --outfile=/tmp/sp.js && node /tmp/sp.js
 */
import {
  syncSitePlan, sitePlanMissing, sinusLiftCaseLabel, sitePlanSummary, deriveSitePlan,
  libraryProcedureNames, siteOutcomesMissing, normalizeProcedureType, allowedSiteTypes,
} from '../constants/sitePlan';

let pass = 0, fail = 0;
const eq = (a: any, b: any, label: string) => {
  const ok = JSON.stringify(a) === JSON.stringify(b);
  if (ok) { pass++; console.log('  ✓', label); }
  else { fail++; console.log('  ✗', label, '\n      got:', JSON.stringify(a), '\n      exp:', JSON.stringify(b)); }
};

console.log('Naming');
eq(normalizeProcedureType('Multiple Conventional Implants'), 'Multiple Implants', 'legacy multiple renamed');
eq(allowedSiteTypes('Multiple Conventional Implants'), ['healed', 'early', 'immediate', 'pet'], 'legacy multiple allows all site types');
eq(allowedSiteTypes('Single Conventional Implant'), ['healed', 'early'], 'single: healed / early');

console.log('Sync with FDI chart');
let plan = syncSitePlan({}, 'Multiple Implants', ['46', '45']);
eq(plan, { '45': { site_type: 'healed' }, '46': { site_type: 'healed' } }, 'new teeth default to healed, sorted');
plan = syncSitePlan({ ...plan, '46': { site_type: 'immediate', socket_type: 'Type I' } }, 'Multiple Implants', ['45']);
eq(Object.keys(plan), ['45'], 'unmarked tooth dropped');
plan = syncSitePlan({ '21': { site_type: 'healed', socket_type: 'Type II' } }, 'Immediate Implant', ['21']);
eq(plan, { '21': { site_type: 'immediate', socket_type: 'Type II' } }, 'immediate case forces immediate, keeps socket');
plan = syncSitePlan({ '36': { site_type: 'immediate', socket_type: 'Type I' } }, 'Single Conventional Implant', ['36']);
eq(plan, { '36': { site_type: 'healed' } }, 'type not allowed → default, socket fields cleared');

console.log('45 healed + 46 immediate');
const mixed = {
  '45': { site_type: 'healed' as const },
  '46': { site_type: 'immediate' as const, tooth_condition: 'Root stump / retained root', socket_type: 'Type I', buccal_plate: 'Intact, thick (≥1 mm)', infection: 'None' },
};
eq(sitePlanMissing(mixed, 'Multiple Implants', ['45', '46']), [], 'complete plan has nothing missing');
eq(sitePlanMissing({ '45': { site_type: 'healed' }, '46': { site_type: 'immediate' } }, 'Multiple Implants', ['45', '46']),
  ['Tooth condition (FDI 46)', 'Socket type (FDI 46)', 'Buccal plate (FDI 46)', 'Infection (FDI 46)'], 'socket findings required at 46');
eq(sitePlanSummary(mixed), 'Healed: 45 · Immediate: 46', 'summary');
eq(libraryProcedureNames('immediate', 'Multiple Implants').includes('Immediate Implant'), true, 'immediate site matches immediate-indicated implants');

console.log('Sinus lift per site');
const sinus = syncSitePlan({ '16': { site_type: 'healed', sinus_lift: 'indirect' } }, 'Sinus Lift', ['15', '16']);
eq(sinus['15'].sinus_lift, 'none', 'new sinus site defaults to none');
eq(sinusLiftCaseLabel(sinus), 'Indirect Sinus Lift', 'case label from sites');
eq(sitePlanMissing(syncSitePlan({}, 'Sinus Lift', ['15', '16']), 'Sinus Lift', ['15', '16']),
  ['Sinus lift (Indirect or Direct) at one site at least'], 'at least one lifted site');
eq(sinusLiftCaseLabel({ '16': { sinus_lift: 'direct' }, '26': { sinus_lift: 'indirect' } }), 'Direct and Indirect Sinus Lift', 'mixed label');
eq(deriveSitePlan('Sinus Lift', ['16'], 'Direct Sinus Lift'), { '16': { site_type: 'healed', sinus_lift: 'direct' } }, 'legacy sinus case derived');

console.log('Phase 2 outcomes');
eq(siteOutcomesMissing({}, ['45', '46'], mixed, 'Multiple Implants'),
  ['Atraumatic extraction (46)', 'Buccal plate after extraction (46)', 'Jumping gap in mm, 0–10 (46)'], 'extraction details required at 46 only');
eq(siteOutcomesMissing({ '45': { site_type_done: 'early' } }, ['45'], mixed, 'Multiple Implants'),
  ['Reason for change at 45'], 'deviation needs reason');
eq(siteOutcomesMissing({}, ['ZR1', 'PL'], {}, 'Quad Zygoma Implants'), [], 'zygoma positions ignored');

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
