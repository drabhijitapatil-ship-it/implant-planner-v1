/** "Saved on this device 2 min ago" text for the draft save status (UI/UX plan item 4). */
export function savedAgo(ts: number | null | undefined, now: number = Date.now()): string {
  if (!ts) return 'Not saved yet';
  const s = Math.max(0, Math.round((now - ts) / 1000));
  if (s < 10) return 'Saved on this device just now';
  if (s < 60) return `Saved on this device ${s} s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `Saved on this device ${m} min ago`;
  return `Saved on this device ${Math.round(m / 60)} h ago`;
}
