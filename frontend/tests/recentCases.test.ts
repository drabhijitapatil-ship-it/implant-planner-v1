/**
 * UI/UX plan item 6 — "Recent cases" list for global search.
 * Exec: cd frontend && node -e "require('sucrase/register'); require('./tests/recentCases.test.ts')"
 */
const Module = require('module');
const orig = Module._load;
const store: Record<string, string> = {};
Module._load = function (req: string, ...rest: any[]) {
  if (req === '@react-native-async-storage/async-storage') return { __esModule: true, default: {
    getItem: async (k: string) => store[k] ?? null, setItem: async (k: string, v: string) => { store[k] = v; }, removeItem: async (k: string) => { delete store[k]; } } };
  return orig.call(this, req, ...rest);
};
const { mergeRecent, recordRecentCase, getRecentCases, clearRecentCases } = require('../utils/recentCases');
let pass = 0, fail = 0;
const eq = (a: any, b: any, label: string) => { const ok = JSON.stringify(a) === JSON.stringify(b); ok ? pass++ : fail++; console.log(ok ? '  ✓' : '  ✗', label, ok ? '' : `\n      got: ${JSON.stringify(a)}\n      exp: ${JSON.stringify(b)}`); };
(async () => {
  console.log('recentCases');
  const r = (id: string) => ({ id, opened_at: 1 });
  eq(mergeRecent([r('a'), r('b')], r('c')).map((x: any) => x.id), ['c', 'a', 'b'], 'newest first');
  eq(mergeRecent([r('a'), r('b'), r('c')], r('b')).map((x: any) => x.id), ['b', 'a', 'c'], 'reopening moves a case to the top, no duplicate');
  eq(mergeRecent(Array.from({ length: 8 }, (_, i) => r('x' + i)), r('new')).length, 8, 'keeps at most 8');
  await recordRecentCase('u1', { id: 'c1', patient_name: 'Meera Joshi', status: 'phase1_approved' });
  await recordRecentCase('u1', { _id: 'c2', patient_name: 'Ravi Deshmukh' });
  await recordRecentCase('u2', { id: 'c9', patient_name: 'Other' });
  eq((await getRecentCases('u1')).map((x: any) => x.id), ['c2', 'c1'], 'recorded per user, newest first');
  eq((await getRecentCases('u2')).map((x: any) => x.id), ['c9'], 'another user on the same device sees only their own');
  eq(await getRecentCases(null), [], 'no user, no list');
  await recordRecentCase('u1', null);
  eq((await getRecentCases('u1')).length, 2, 'ignores an empty case');
  await clearRecentCases('u1');
  eq(await getRecentCases('u1'), [], 'clear empties the list');
  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail) process.exitCode = 1;
})();
