/**
 * TouchableOpacity with a tap area that is large enough (UI/UX plan item 14).
 * Same name and props as React Native's, so screens only change the import.
 * The rules are in utils/touchTarget.ts. A hitSlop passed by the caller wins,
 * and wrappers marked accessible={false} (backdrops, sheets) are left alone.
 */
import React from 'react';
// eslint-disable-next-line no-restricted-imports
import { Platform, StyleSheet, TouchableOpacity as RNTouchableOpacity, TouchableOpacityProps } from 'react-native';
import { touchRule } from '../utils/touchTarget';

export const TouchableOpacity = React.forwardRef<any, TouchableOpacityProps>(function TouchableOpacity(props, ref) {
  if (props.accessible === false) return <RNTouchableOpacity ref={ref} {...props} />;
  const rule = touchRule((StyleSheet.flatten(props.style as any) as any) || {}, props.accessibilityRole, Platform.OS);
  return <RNTouchableOpacity ref={ref} hitSlop={rule.hitSlop} {...props} style={rule.base ? [rule.base, props.style] : props.style} />;
});

export default TouchableOpacity;
