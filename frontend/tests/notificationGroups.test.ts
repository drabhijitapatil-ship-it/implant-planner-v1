/**
 * UI/UX plan item 11 — notifications grouped by case.
 * Exec: cd frontend && node -e "require('sucrase/register'); require('./tests/notificationGroups.test.ts')"
 */
import { groupByCase } from '../utils/notificationGroups';
let pass = 0, fail = 0;
const eq = (a: any, b: any, label: string) => { const ok = JSON.stringify(a) === JSON.stringify(b); ok ? pass++ : fail++; console.log(ok ? '  ✓' : '  ✗', label, ok ? '' : `\n      got: ${JSON.stringify(a)}\n      exp: ${JSON.stringify(b)}`); };
console.log('notificationGroups');
const n = (id: string, pid: string | null, t: string, read = false) => ({ id, procedure_id: pid, created_at: t, read });
const g = groupByCase([n('1', 'A', '2026-12-22T10:00'), n('2', 'B', '2026-12-22T11:00'), n('3', 'A', '2026-12-22T12:00', true), n('4', null, '2026-12-22T09:00'), n('5', 'A', '2026-12-21T09:00')]);
eq(g.map((x) => x.key), ['case:A', 'case:B', 'one:4'], 'one group per case, ordered by newest item');
eq(g[0].latest.id, '3', 'newest update leads the group');
eq(g[0].earlier.map((x) => x.id), ['1', '5'], 'earlier updates in time order, newest first');
eq(g[0].unread, 2, 'unread counted across the group');
eq(groupByCase([n('9', null, 't'), n('8', null, 't')]).length, 2, 'notifications without a case are not merged');
eq(groupByCase([]), [], 'empty list');
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
