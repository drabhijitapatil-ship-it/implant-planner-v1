// Run: node -e "require('sucrase/register'); require('./tests/touchTarget.test.ts')"
import { touchRule } from '../utils/touchTarget';
let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const area = (box: number, slop: number) => box + slop * 2;

const chip = { paddingHorizontal: 12, paddingVertical: 5 };
for (const [os, want] of [['ios', 44], ['android', 48]] as const) {
  const r = touchRule(chip, 'button', os);
  ok(area(r.base!.minHeight!, r.hitSlop.top) >= want, `${os}: chip reaches ${want} high`);
  ok(area(r.base!.minWidth!, r.hitSlop.left) >= want, `${os}: chip reaches ${want} wide`);
  ok(r.hitSlop.top <= 6, `${os}: invisible edge stays inside the gap between chips`);
}
ok(touchRule(chip, 'button', 'ios').base!.justifyContent === 'center', 'column content is centred vertically');
const row = touchRule({ ...chip, flexDirection: 'row' }, 'button', 'ios').base!;
ok(!row.justifyContent, 'row content is not pushed to the middle sideways');
ok(!touchRule({ padding: 14 }, 'button', 'ios').base!.justifyContent, 'cards keep their content at the top');
ok(area(38, touchRule({ width: 38, height: 38 }, 'button', 'ios').hitSlop.top) >= 44, '38 round button reaches 44');
ok(!touchRule({ width: 38, height: 38 }, 'button', 'ios').base, 'round button keeps its shape');
ok(touchRule({ width: 60, height: 60 }, 'button', 'ios').hitSlop.top === 0, 'large button gets no extra area');
ok(touchRule({ height: 20 }, 'button', 'android').hitSlop.top === 8, 'extra area is capped at 8');
ok(!touchRule({}, 'button', 'ios').base, 'text link does not move the layout');
ok(touchRule({}, "button", "ios").hitSlop.left === 13, "bare icon is widened too");
ok(area(20, touchRule({}, 'button', 'ios').hitSlop.top) >= 44, '20 pt text link reaches 44');
ok(touchRule({ flexDirection: 'row' }, 'checkbox', 'ios').base!.minHeight === 36, 'bare checkbox rows grow, because they are stacked');
console.log(`touchTarget: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
