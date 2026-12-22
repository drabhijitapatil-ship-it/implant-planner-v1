/**
 * Review queue helpers (UI/UX plan item 8): the reviewer's next case waiting
 * for their approval, oldest submission first. Uses the same "is it mine to
 * approve" rule as the case screen's "What's next" card.
 */
import api from './api';
import { getNextAction } from './caseNextAction';

export function pickNextPending(cases: any[], viewer: { id: string; role?: string }, excludeId?: string): { nextId: string | null; waiting: number } {
  const mine = (cases || []).filter((p) => {
    const id = String(p.id || p._id || '');
    if (!id || id === excludeId) return false;
    const a = getNextAction(p, viewer);
    return !!a && a.mine && a.target === 'approve';
  });
  const when = (p: any) => String(p.submitted_at || p.updated_at || p.procedure_date || p.created_at || '');
  mine.sort((a, b) => when(a).localeCompare(when(b)));
  return { nextId: mine.length ? String(mine[0].id || mine[0]._id) : null, waiting: mine.length };
}

export async function findNextPending(viewer: { id: string; role?: string }, excludeId?: string) {
  // Full list (as the dashboard reads it): the server's phase=pending filter
  // does not include pending_final_delivery.
  const r = await api.get('/procedures');
  return pickNextPending(r.data || [], viewer, excludeId);
}
