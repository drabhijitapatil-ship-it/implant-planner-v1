// Draggable / resizable crop box for the photo viewer (normalised 0–1 coords of the displayed image).
import { THEME } from '@/constants/theme';
import React, { useRef } from 'react';
import { View, StyleSheet, PanResponder } from 'react-native';

export type CropRect = { x: number; y: number; w: number; h: number };
const MIN = 0.12;

interface Props { w: number; h: number; rect: CropRect; onChange: (r: CropRect) => void }

export default function CropOverlay({ w, h, rect, onChange }: Props) {
  const live = useRef({ rect, w, h, onChange });
  live.current = { rect, w, h, onChange };
  const start = useRef<CropRect>(rect);

  const make = (mode: 'move' | 'tl' | 'br') => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: () => { start.current = { ...live.current.rect }; },
    onPanResponderMove: (_, g) => {
      const s = start.current; const dx = g.dx / live.current.w; const dy = g.dy / live.current.h;
      let r: CropRect;
      if (mode === 'move') {
        r = { ...s, x: Math.min(1 - s.w, Math.max(0, s.x + dx)), y: Math.min(1 - s.h, Math.max(0, s.y + dy)) };
      } else if (mode === 'br') {
        r = { ...s, w: Math.min(1 - s.x, Math.max(MIN, s.w + dx)), h: Math.min(1 - s.y, Math.max(MIN, s.h + dy)) };
      } else {
        const nx = Math.min(s.x + s.w - MIN, Math.max(0, s.x + dx));
        const ny = Math.min(s.y + s.h - MIN, Math.max(0, s.y + dy));
        r = { x: nx, y: ny, w: s.w + (s.x - nx), h: s.h + (s.y - ny) };
      }
      live.current.onChange(r);
    },
  });
  const move = useRef(make('move')).current;
  const tl = useRef(make('tl')).current;
  const br = useRef(make('br')).current;

  const L = rect.x * w, T = rect.y * h, W = rect.w * w, H = rect.h * h;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none" testID="crop-overlay">
      <View style={[styles.shade, { left: 0, top: 0, width: w, height: T }]} pointerEvents="none" />
      <View style={[styles.shade, { left: 0, top: T + H, width: w, height: h - T - H }]} pointerEvents="none" />
      <View style={[styles.shade, { left: 0, top: T, width: L, height: H }]} pointerEvents="none" />
      <View style={[styles.shade, { left: L + W, top: T, width: w - L - W, height: H }]} pointerEvents="none" />
      <View style={[styles.box, { left: L, top: T, width: W, height: H }]} {...move.panHandlers} testID="crop-box" />
      <View style={[styles.handle, { left: L - 14, top: T - 14 }]} {...tl.panHandlers} testID="crop-handle-tl" />
      <View style={[styles.handle, { left: L + W - 14, top: T + H - 14 }]} {...br.panHandlers} testID="crop-handle-br" />
    </View>
  );
}

/** Map a crop drawn on the displayed (already cropped → rotated → mirrored)
 * image back to original-image coordinates, composing with any existing crop. */
export function toOriginalCrop(d: CropRect, es: { rotation?: number; mirror?: boolean; crop?: CropRect }): CropRect {
  const rot = ((es.rotation || 0) % 360 + 360) % 360;
  const pt = (u: number, v: number) => {
    if (es.mirror) u = 1 - u;
    if (rot === 90) return [v, 1 - u];
    if (rot === 180) return [1 - u, 1 - v];
    if (rot === 270) return [1 - v, u];
    return [u, v];
  };
  const a = pt(d.x, d.y), b = pt(d.x + d.w, d.y + d.h);
  const x0 = Math.min(a[0], b[0]), y0 = Math.min(a[1], b[1]), x1 = Math.max(a[0], b[0]), y1 = Math.max(a[1], b[1]);
  const c = es.crop && es.crop.w > 0 ? es.crop : { x: 0, y: 0, w: 1, h: 1 };
  const w = Math.max(0.06, (x1 - x0) * c.w), h = Math.max(0.06, (y1 - y0) * c.h);
  return { x: Math.min(1 - w, c.x + x0 * c.w), y: Math.min(1 - h, c.y + y0 * c.h), w, h };
}

const styles = StyleSheet.create({
  shade: { position: 'absolute', backgroundColor: 'rgba(0,0,0,0.55)' },
  box: { position: 'absolute', borderWidth: 2, borderColor: THEME.colors.goldBorder },
  handle: { position: 'absolute', width: 28, height: 28, borderRadius: 14, backgroundColor: THEME.colors.goldBright, borderWidth: 2, borderColor: THEME.colors.surface },
});
