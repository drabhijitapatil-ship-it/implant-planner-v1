/**
 * Group notifications by case (UI/UX plan item 11). The newest update for a
 * case leads its group; earlier ones for the same case sit under it. Groups
 * keep the order of their newest item; notifications not tied to a case stay
 * on their own.
 */
export interface NotifGroup<T> {
  key: string;
  latest: T;
  earlier: T[];
  unread: number;
}

export function groupByCase<T extends { id: string; procedure_id?: string | null; read?: boolean; created_at?: string }>(items: T[]): NotifGroup<T>[] {
  const sorted = [...(items || [])].sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
  const byKey = new Map<string, NotifGroup<T>>();
  const order: string[] = [];
  for (const n of sorted) {
    const key = n.procedure_id ? `case:${n.procedure_id}` : `one:${n.id}`;
    const g = byKey.get(key);
    if (!g) {
      byKey.set(key, { key, latest: n, earlier: [], unread: n.read ? 0 : 1 });
      order.push(key);
    } else {
      g.earlier.push(n);
      if (!n.read) g.unread += 1;
    }
  }
  return order.map((k) => byKey.get(k)!);
}
