/**
 * React Native's Alert.alert does nothing on web, so every confirmation in
 * the app (approve, reject, delete, leave without saving) silently did
 * nothing in the web build. This web-only shim shows them with the browser's
 * own dialogs. Native iOS/Android are untouched.
 *
 *   - no buttons or one button: window.alert, then that button's onPress
 *   - one action + Cancel: window.confirm -> action, else Cancel
 *   - several actions: one confirm per action, in order, until one is
 *     accepted; none accepted -> Cancel
 *
 * Imported once, first thing, in app/_layout.tsx.
 */
import { Alert, Platform } from 'react-native';

type Btn = { text?: string; style?: 'default' | 'cancel' | 'destructive'; onPress?: (value?: string) => void };

export function webAlert(
  title: string,
  message?: string,
  buttons?: Btn[],
  dlg: { alert: (m: string) => void; confirm: (m: string) => boolean } = window,
) {
  const text = [title, message].filter(Boolean).join('\n\n');
  const bs = (buttons || []).filter(Boolean);
  if (bs.length <= 1) {
    dlg.alert(text);
    bs[0]?.onPress?.();
    return;
  }
  // Some dialogs leave the style off their Cancel button; go by its text then.
  const cancel = bs.find((b) => b.style === 'cancel') || bs.find((b) => !b.style && /^(cancel|no|not now)$/i.test((b.text || '').trim()));
  const actions = bs.filter((b) => b !== cancel);
  if (actions.length === 1) {
    if (dlg.confirm(text)) actions[0].onPress?.();
    else cancel?.onPress?.();
    return;
  }
  for (const a of actions) {
    if (dlg.confirm(`${text}\n\n${a.text || 'OK'}?`)) {
      a.onPress?.();
      return;
    }
  }
  cancel?.onPress?.();
}

if (Platform.OS === 'web' && typeof window !== 'undefined') {
  (Alert as any).alert = (title: string, message?: string, buttons?: Btn[]) => webAlert(title, message, buttons);
}
