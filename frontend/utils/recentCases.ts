/**
 * "Recent cases" for global search (UI/UX plan item 6): the last cases this
 * user opened on this device, newest first. Stored per user id so a shared
 * device never shows one person's cases to the next.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

export interface RecentCase {
  id: string;
  patient_name?: string;
  registration_number?: string;
  case_number?: string;
  status?: string;
  opened_at: number;
}

const MAX = 8;
const key = (userId: string) => `recent_cases_v1:${userId}`;

export function mergeRecent(list: RecentCase[], item: RecentCase, max = MAX): RecentCase[] {
  return [item, ...list.filter((r) => r.id !== item.id)].slice(0, max);
}

export async function getRecentCases(userId?: string | null): Promise<RecentCase[]> {
  if (!userId) return [];
  try {
    const raw = await AsyncStorage.getItem(key(userId));
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export async function recordRecentCase(userId: string | null | undefined, p: any): Promise<void> {
  if (!userId || !p) return;
  const id = String(p.id || p._id || '');
  if (!id) return;
  try {
    const list = await getRecentCases(userId);
    const next = mergeRecent(list, {
      id,
      patient_name: p.patient_name,
      registration_number: p.registration_number,
      case_number: p.case_number,
      status: p.status,
      opened_at: Date.now(),
    });
    await AsyncStorage.setItem(key(userId), JSON.stringify(next));
  } catch {}
}

export async function clearRecentCases(userId?: string | null): Promise<void> {
  if (!userId) return;
  try { await AsyncStorage.removeItem(key(userId)); } catch {}
}
