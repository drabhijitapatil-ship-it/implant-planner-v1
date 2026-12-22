/**
 * UI/UX plan item 5 — toast kind and duration from an Alert-style title.
 * Exec: cd frontend && node -e "require('sucrase/register'); require('./tests/toast.test.ts')"
 */
const Module = require('module');
const orig = Module._load;
Module._load = function (req: string, ...rest: any[]) {
  if (req === 'react-native') return { AccessibilityInfo: { announceForAccessibility() {} } };
  return orig.call(this, req, ...rest);
};
const { toastKindFor, toastDurationFor, notify, subscribeToasts, dismissToast } = require('../utils/toast');

let pass = 0, fail = 0;
const eq = (a: any, b: any, label: string) => {
  const ok = JSON.stringify(a) === JSON.stringify(b);
  if (ok) { pass++; console.log('  ✓', label); }
  else { fail++; console.log('  ✗', label, '\n      got:', JSON.stringify(a), '\n      exp:', JSON.stringify(b)); }
};
console.log('toast');
const cases: [string, string][] = [
  ['Saved', 'success'], ['Success', 'success'], ['Case Created', 'success'], ['Phase 2 submitted', 'success'], ['Request sent', 'success'], ['Album Generated', 'success'],
  ['Error', 'error'], ['Upload Failed', 'error'], ['Could not save', 'error'], ['Not sent', 'error'], ['Screenshot not added', 'error'], ['Box photo not uploaded', 'error'], ['Session expired', 'error'], ["You're offline", 'error'],
  ['Missing Field', 'warning'], ['Incomplete', 'warning'], ['Reason required', 'warning'], ['Complete System / Diameter / Length', 'warning'], ['Save first', 'warning'], ['Pick a side', 'warning'], ['Empty CSV', 'warning'], ['Customised description too long', 'error'],
  ['Literature watch', 'info'], ['Implanr Tutor', 'info'], ['Declined', 'info'],
];
for (const [t, k] of cases) eq(toastKindFor(t), k, `"${t}" -> ${k}`);
eq(toastKindFor('Rulebooks', 'Failed to load the rulebook'), 'error', 'neutral title, failing message -> error');
eq(toastDurationFor('success', 'Saved'), 3000, 'short success: 3 s');
eq(toastDurationFor('error', 'Error'), 5000, 'short error: 5 s');
eq(toastDurationFor('warning', 'Missing Field', 'Please enter the insertion torque for implant 36 before you submit this phase for approval to your supervisor and the In-Charge.') >= 7000, true, 'long message stays longer');
eq(toastDurationFor('info', 'x', 'word '.repeat(200)), 10000, 'capped at 10 s');
let seen: any[] = [];
const unsub = subscribeToasts((i: any[]) => { seen = i; });
notify('Saved', 'Draft saved'); notify('Saved', 'Draft saved');
eq(seen.length, 1, 'same message twice does not stack');
notify('Error', 'a'); notify('Error', 'b'); notify('Error', 'c');
eq(seen.length, 3, 'at most 3 toasts on screen');
dismissToast(seen[0].id);
eq(seen.length, 2, 'dismiss removes a toast');
unsub();
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
