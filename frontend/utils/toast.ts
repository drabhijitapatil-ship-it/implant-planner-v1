import { serverTerm } from './clinic';
import { AccessibilityInfo } from 'react-native';

/**
 * Non-blocking messages (UI/UX plan item 5).
 *
 * `notify(title, message?)` takes the same arguments as `Alert.alert(title,
 * message)` for a plain message with no buttons, and shows a toast instead of
 * a pop-up. The kind (success / error / warning / info) comes from the title.
 * Confirmations that need a choice (delete, approve, reject, submit) still use
 * Alert.alert with buttons.
 *
 * Unlike RN's Alert, toasts also show on the web build.
 */

export type ToastKind = 'success' | 'error' | 'warning' | 'info';
export interface ToastItem {
  id: number;
  kind: ToastKind;
  title: string;
  message?: string;
  durationMs: number;
}

const ERROR = /(error|fail|failed|could not|couldn['’]t|cannot|can['’]t|unable|not saved|not sent|not possible|not (?:added|uploaded|rotated|available)|too long|not allowed|denied|expired|invalid|problem|went wrong|unavailable|not found|offline|blocked|too large)/i;
// Something the user still has to do or fix.
const WARNING_STRONG = /(missing|incomplete|required|needed|warning|mismatch|empty|no valid|duplicate|nothing|not consented|not indicated|no changes|^complete\s+\w|\bfirst$|please|^(?:pick|add|sign|confirm|tell)\b)/i;
const SUCCESS_START = /^(success|saved|done|sent|submitted|uploaded|copied|updated|deleted|removed|added|approved|created|shared|exported|downloaded|restored|completed?|all set|thank you|thanks|signed|enabled|disabled|cleared|archived|unarchived|transferred|booked|scheduled|reset|imported)\b/i;
const SUCCESS_END = /\b(created|sent|saved|recorded|moved|ready|deleted|complete|completed|imported|added|updated|approved|submitted|uploaded|generated|published|enrolled|rescheduled|reopened|cleared|offered|rotated|run|read)$/i;
const WARNING_WEAK = /(select|choose|enter|check|limit|already|wait|permission|attention|note|review)/i;

export function toastKindFor(title: string, message?: string): ToastKind {
  const t = (title || '').trim();
  if (ERROR.test(t)) return 'error';
  if (WARNING_STRONG.test(t)) return 'warning';
  if (SUCCESS_START.test(t) || SUCCESS_END.test(t)) return 'success';
  if (WARNING_WEAK.test(t)) return 'warning';
  // Fall back to the message when the title is neutral ("Info", a name).
  if (message && ERROR.test(message.slice(0, 80))) return 'error';
  return 'info';
}

export function toastDurationFor(kind: ToastKind, title: string, message?: string): number {
  const words = `${title} ${message || ''}`.trim().split(/\s+/).length;
  const base = kind === 'error' || kind === 'warning' ? 5000 : 3000;
  // ~250 ms per word to read, capped at 10 s.
  return Math.min(10000, Math.max(base, words * 250 + 1500));
}

type Listener = (items: ToastItem[]) => void;
let items: ToastItem[] = [];
let nextId = 1;
const listeners = new Set<Listener>();
const emit = () => listeners.forEach((l) => l(items));

export function subscribeToasts(l: Listener): () => void {
  listeners.add(l);
  l(items);
  return () => { listeners.delete(l); };
}

export function dismissToast(id: number) {
  items = items.filter((t) => t.id !== id);
  emit();
}

export function showToast(kind: ToastKind, title: string, message?: string): number {
  const title2 = String(title ?? '');
  const msg = message == null ? undefined : String(message);
  // The same message twice in a row replaces the first instead of stacking.
  items = items.filter((t) => !(t.title === title2 && t.message === msg));
  const item: ToastItem = { id: nextId++, kind, title: title2, message: msg, durationMs: toastDurationFor(kind, title2, msg) };
  items = [...items, item].slice(-3);
  emit();
  try { AccessibilityInfo.announceForAccessibility?.([title2, msg].filter(Boolean).join('. ')); } catch {}
  return item.id;
}

/** Drop-in for `Alert.alert(title, message)` when there are no buttons. */
export function notify(title: string, message?: string): number {
  if (message != null) message = serverTerm(String(message)); // often the server's own wording
  return showToast(toastKindFor(String(title ?? ''), message == null ? undefined : String(message)), title, message);
}

export const toast = {
  success: (title: string, message?: string) => showToast('success', title, message),
  error: (title: string, message?: string) => showToast('error', title, message),
  warning: (title: string, message?: string) => showToast('warning', title, message),
  info: (title: string, message?: string) => showToast('info', title, message),
};
