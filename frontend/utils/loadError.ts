/**
 * One plain-language message for a list that could not be loaded
 * (UI/UX plan item 13). Returns null for 401, which the API layer handles by
 * signing the user out.
 */
import { isNetworkError } from './connectivity';

export function loadErrorText(err: any): string | null {
  const status = err?.response?.status;
  if (status === 401) return null;
  if (isNetworkError(err)) return 'Could not reach the server. Check your connection and try again.';
  if (status === 403) return 'You do not have access to this list.';
  const detail = err?.response?.data?.detail;
  if (status >= 400 && status < 500 && typeof detail === 'string' && detail) return detail;
  return 'Something went wrong while loading this list. Please try again.';
}
