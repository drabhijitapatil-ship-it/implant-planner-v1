/**
 * Web confirmation shim (utils/webAlertPolyfill.ts).
 * Exec: cd frontend && node -e "require('sucrase/register'); require('./tests/webAlertPolyfill.test.ts')"
 */
const Module = require('module');
const orig = Module._load;
Module._load = function (req: string, ...rest: any[]) {
  if (req === 'react-native') return { Alert: {}, Platform: { OS: 'ios' } };
  return orig.call(this, req, ...rest);
};
const { webAlert } = require('../utils/webAlertPolyfill');
let pass = 0, fail = 0;
const eq = (a: any, b: any, label: string) => { const ok = JSON.stringify(a) === JSON.stringify(b); ok ? pass++ : fail++; console.log(ok ? '  ✓' : '  ✗', label, ok ? '' : `\n      got: ${JSON.stringify(a)}\n      exp: ${JSON.stringify(b)}`); };
const dlg = (answers: boolean[]) => { const log: string[] = []; return { log, alert: (m: string) => log.push('alert:' + m), confirm: (m: string) => { log.push('confirm:' + m); return answers.shift() ?? false; } }; };
console.log('webAlertPolyfill');
let hit: string[] = [];
let d = dlg([]);
webAlert('Saved', 'Done', undefined, d);
eq(d.log, ['alert:Saved\n\nDone'], 'no buttons -> alert');
d = dlg([true]); hit = [];
webAlert('Approve Procedure', 'Are you sure?', [{ text: 'Cancel', style: 'cancel', onPress: () => hit.push('cancel') }, { text: 'Approve', onPress: () => hit.push('approve') }], d);
eq(hit, ['approve'], 'confirm OK runs the action');
d = dlg([false]); hit = [];
webAlert('Approve Procedure', 'Are you sure?', [{ text: 'Cancel', style: 'cancel', onPress: () => hit.push('cancel') }, { text: 'Approve', onPress: () => hit.push('approve') }], d);
eq(hit, ['cancel'], 'confirm Cancel runs cancel');
d = dlg([false, true]); hit = [];
webAlert('Approve & Return Options', 'Referral', [{ text: 'Cancel', style: 'cancel', onPress: () => hit.push('cancel') }, { text: 'Approve Only', onPress: () => hit.push('only') }, { text: 'Approve & Return Case', onPress: () => hit.push('return') }], d);
eq([hit, d.log.length], [['return'], 2], 'several actions: asked in turn, second accepted');
d = dlg([false, false]); hit = [];
webAlert('X', 'Y', [{ text: 'Cancel', style: 'cancel', onPress: () => hit.push('cancel') }, { text: 'A', onPress: () => hit.push('a') }, { text: 'B', onPress: () => hit.push('b') }], d);
eq(hit, ['cancel'], 'none accepted -> cancel');
d = dlg([]); hit = [];
webAlert('Info', undefined, [{ text: 'OK', onPress: () => hit.push('ok') }], d);
eq([hit, d.log], [['ok'], ['alert:Info']], 'single button: alert then its handler');
d = dlg([true]); hit = [];
webAlert('Submit for Approval', 'Sure?', [{ text: 'Cancel' }, { text: 'Submit', onPress: () => hit.push('submit') }], d);
eq([hit, d.log.length], [['submit'], 1], 'Cancel without a style is still Cancel: one question, then submits');
d = dlg([false]); hit = [];
webAlert('Submit for Approval', 'Sure?', [{ text: 'Cancel' }, { text: 'Submit', onPress: () => hit.push('submit') }], d);
eq(hit, [], 'and declining does nothing');
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
