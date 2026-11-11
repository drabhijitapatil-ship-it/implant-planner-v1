import React from 'react';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming, runOnJS } from 'react-native-reanimated';

interface Props { width: number; height: number; zoomed?: boolean; onZoomChange: (zoomed: boolean) => void; children: React.ReactNode }

const MAX = 4;

/** Pinch to zoom (1×–4×), drag to pan while zoomed, double-tap to toggle 2× / reset.
 *  On web, touchAction lets the browser handle one-finger page swipes unless the page is zoomed. */
export default function ZoomablePage({ width, height, zoomed, onZoomChange, children }: Props) {
  const scale = useSharedValue(1), saved = useSharedValue(1);
  const tx = useSharedValue(0), ty = useSharedValue(0), sx = useSharedValue(0), sy = useSharedValue(0);

  const clamp = (v: number, s: number, size: number) => {
    'worklet';
    const lim = (size * (s - 1)) / 2;
    return Math.min(lim, Math.max(-lim, v));
  };
  const reset = () => {
    'worklet';
    scale.value = withTiming(1); saved.value = 1;
    tx.value = withTiming(0); ty.value = withTiming(0);
    runOnJS(onZoomChange)(false);
  };

  const pinch = Gesture.Pinch()
    .onUpdate((e) => { scale.value = Math.min(MAX, Math.max(1, saved.value * e.scale)); })
    .onEnd(() => {
      if (scale.value <= 1.02) { reset(); return; }
      saved.value = scale.value;
      tx.value = clamp(tx.value, scale.value, width); ty.value = clamp(ty.value, scale.value, height);
      runOnJS(onZoomChange)(true);
    });
  const pan = Gesture.Pan()
    .minPointers(1)
    .manualActivation(true)
    .onTouchesMove((_e, state) => { if (saved.value > 1) state.activate(); else state.fail(); })
    .onStart(() => { sx.value = tx.value; sy.value = ty.value; })
    .onUpdate((e) => {
      tx.value = clamp(sx.value + e.translationX, scale.value, width);
      ty.value = clamp(sy.value + e.translationY, scale.value, height);
    });
  const doubleTap = Gesture.Tap().numberOfTaps(2).onEnd(() => {
    if (saved.value > 1) { reset(); return; }
    scale.value = withTiming(2); saved.value = 2;
    runOnJS(onZoomChange)(true);
  });

  const style = useAnimatedStyle(() => ({ transform: [{ translateX: tx.value }, { translateY: ty.value }, { scale: scale.value }] }));

  return (
    <GestureDetector gesture={Gesture.Simultaneous(pinch, pan, doubleTap)} touchAction={zoomed ? 'none' : 'pan-x'}>
      <Animated.View style={[{ width, height, alignItems: 'center', justifyContent: 'center' }, style]} testID="zoomable-page">
        {children}
      </Animated.View>
    </GestureDetector>
  );
}
