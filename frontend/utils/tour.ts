/**
 * First-login tour (UI/UX plan item 7; spec: memory/BACKLOG.md "First-Run
 * Coach-Mark Tour"). Shown once per user on this device; replayable from
 * Profile > Help > "Replay app tour".
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

export const TOUR_VERSION = 'v1';
const seenKey = (userId: string) => `coach_mark_${TOUR_VERSION}_seen:${userId}`;

export async function hasSeenTour(userId?: string | null): Promise<boolean> {
  if (!userId) return true; // never show to a signed-out screen
  try { return (await AsyncStorage.getItem(seenKey(userId))) === '1'; } catch { return true; }
}

export async function markTourSeen(userId?: string | null): Promise<void> {
  if (!userId) return;
  try { await AsyncStorage.setItem(seenKey(userId), '1'); } catch {}
}

// Replay requests (Profile > Help).
type Listener = () => void;
const listeners = new Set<Listener>();
export function onTourReplay(l: Listener): () => void { listeners.add(l); return () => { listeners.delete(l); }; }
export function replayTour() { listeners.forEach((l) => l()); }

// Spotlight targets: header controls register a ref under a key; on web the
// same key is the element's data-testid.
const targets: Record<string, any> = {};
export const tourTarget = (key: string) => (r: any) => { targets[key] = r; };

export type Rect = { x: number; y: number; width: number; height: number };

export function measureTourTarget(key: string): Promise<Rect | null> {
  if (Platform.OS === 'web' && typeof document !== 'undefined') {
    const el = document.querySelector(`[data-testid="${key}"]`) as HTMLElement | null;
    if (!el) return Promise.resolve(null);
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return Promise.resolve(null);
    return Promise.resolve({ x: r.left, y: r.top, width: r.width, height: r.height });
  }
  const node = targets[key];
  if (!node?.measureInWindow) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      node.measureInWindow((x: number, y: number, width: number, height: number) =>
        resolve(width && height ? { x, y, width, height } : null));
    } catch { resolve(null); }
  });
}
