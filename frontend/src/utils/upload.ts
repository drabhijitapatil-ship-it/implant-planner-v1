/**
 * Multipart upload helper that works on web AND real devices.
 * Native global fetch is `expo/fetch`, which rejects `{uri,name,type}` parts
 * ("Unsupported FormDataPart implementation"); we therefore read the file into
 * a Blob first and append that. Never set Content-Type (boundary is automatic).
 */
import { Platform } from 'react-native';
import { fetch as expoFetch } from 'expo/fetch';
import api, { getToken } from '../../utils/api';

export async function appendFile(form: FormData, field: string, uri: string, name: string) {
  if (Platform.OS === 'web') {
    const blob = await (await fetch(uri)).blob();
    form.append(field, blob, name);
  } else {
    const res = await expoFetch(uri);
    const blob = await res.blob();
    if (!blob || blob.size === 0) throw new Error('The selected file could not be read on this device. Please pick it again.');
    form.append(field, blob, name);
  }
}

export async function uploadForm<T = any>(path: string, form: FormData, timeoutMs = 120000): Promise<{ data: T }> {
  if (Platform.OS === 'web') return api.post<T>(path, form, { timeout: timeoutMs });
  // Native: send with expo/fetch (the same implementation that produced the Blob
  // parts) — axios/XHR can serialise expo Blobs as empty parts, which the server
  // rejects as "not a readable image".
  const token = await getToken('access_token');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await expoFetch(`${api.defaults.baseURL}${path}`, {
      method: 'POST', body: form as any, signal: ctrl.signal,
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });
    const text = await res.text();
    let data: any = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = { detail: text }; }
    if (!res.ok) {
      const err: any = new Error(data?.detail || `Upload failed (${res.status})`);
      err.response = { status: res.status, data };
      throw err;
    }
    return { data };
  } finally {
    clearTimeout(timer);
  }
}
