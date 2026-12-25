/**
 * Implanr Case ID (procedure.case_number): one permanent number per case, given
 * by the server. The college's own number is procedure.registration_number.
 */

/** Same rule as the server (backend/case_number.py, search_pattern): with
 *  letters it matches from the start; digits alone match the running number at
 *  the end, so "26" finds case 26 and not every case of 2026. */
export function matchesCaseId(caseNumber: string | null | undefined, typed: string): boolean {
  const raw = (typed || '').replace(/[\s#]+/g, '').toUpperCase();
  const chars = raw.replace(/[-/]/g, '');
  if (!caseNumber || chars.length < 2 || !/^[A-Z0-9]+$/.test(chars)) return false;
  const id = caseNumber.toUpperCase();
  if (/[A-Z]/.test(chars)) return id.replace(/[-/]/g, '').startsWith(chars);
  const groups = raw.split(/[-/]/).filter(Boolean);
  const last = groups[groups.length - 1].replace(/^0+/, '');
  if (!last) return false;
  return new RegExp(`${groups.slice(0, -1).map((g) => `[-/]${g}`).join('')}[-/]0*${last}$`).test(id);
}

/** The Case ID to print on a document. */
export const caseLabel = (p: any): string =>
  p?.case_number || p?.badge_case_id || String(p?.id || p?._id || '').slice(-6).toUpperCase();
