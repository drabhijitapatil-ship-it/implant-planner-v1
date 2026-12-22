/**
 * Tap-area rules for buttons (UI/UX plan item 14). Pure, so it can be tested.
 *
 * Goal: 44 pt on iOS / 48 dp on Android for the area that reacts to a finger.
 * Invisible padding (hitSlop) alone is not safe in this app: where options are
 * packed closely, the later one would take taps meant for its neighbour. So a
 * small control first grows to 36, and only the last few points are invisible,
 * which fits inside the usual 8 pt gap between chips.
 */
export const MIN_BOX = 36;

export type TouchRule = {
  /** Goes underneath the caller's own style, so anything they set wins. */
  base?: { minHeight?: number; minWidth?: number; justifyContent?: 'center' };
  hitSlop: { top: number; bottom: number; left: number; right: number };
};

const even = (v: number, h = v) => ({ top: v, bottom: v, left: h, right: h });
const num = (v: any): v is number => typeof v === 'number';

export function touchRule(style: Record<string, any>, role: string | undefined, platform: string): TouchRule {
  const target = platform === 'android' ? 48 : 44;
  const edge = (target - MIN_BOX) / 2;
  const h = style.height;
  const w = style.width;

  // Fixed size (round icon buttons): changing one side would distort the shape.
  if (num(h) || num(w)) {
    const short = Math.min(num(h) ? h : Infinity, num(w) ? w : Infinity);
    return { hitSlop: even(Math.max(0, Math.min(8, Math.ceil((target - short) / 2)))) };
  }

  const padded = ['padding', 'paddingVertical', 'paddingHorizontal', 'paddingTop', 'paddingBottom'].some((k) => num(style[k]) && style[k] > 0);
  const boxed = padded || !!style.backgroundColor || !!style.borderWidth;
  const choice = role === 'checkbox' || role === 'radio';

  // Bare text link or bare icon: growing it would push the layout around.
  if (!boxed && !choice) return { hitSlop: even(14, 13) };

  // Re-centre the content of a chip that grew. Rows keep their own alignment,
  // and cards (more padding) keep their content at the top.
  const row = style.flexDirection === 'row' || style.flexDirection === 'row-reverse';
  const vPad = style.paddingTop ?? style.paddingVertical ?? style.padding ?? 0;
  const chip = !row && num(vPad) && vPad <= 10;
  return {
    base: { minHeight: MIN_BOX, minWidth: MIN_BOX, ...(chip ? { justifyContent: 'center' as const } : {}) },
    hitSlop: even(edge),
  };
}
