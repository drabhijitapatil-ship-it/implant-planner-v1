import { Platform } from 'react-native';

/**
 * Role for a tappable card that contains other buttons (a case card with a
 * "More options" button, say). On iOS/Android it is announced as a button.
 * On web, react-native-web renders role "button" as a <button> element, and
 * a <button> inside a <button> is invalid HTML, so the card keeps the plain
 * focusable element it had before.
 */
export const CARD_ROLE = Platform.OS === 'web' ? undefined : ('button' as const);
