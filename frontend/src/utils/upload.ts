/**
 * Multipart upload helper that works on web AND real devices.
 * Native global fetch is `expo/fetch`, which rejects `{uri,name,type}` parts
 * ("Unsupported FormDataPart implementation"); we therefore read the file into
 * a Blob first and append that. Never set Content-Type (boundary is automatic).
 */
import { Platform } from 'react-native';
import { fetch as expoFetch } from 'expo/fetch';
import api, { getToken } from '../../utils/api';

// Forms carrying React Native {uri,name,type} parts — these go through axios (XHR), which
// streams the file natively, instead of expo/fetch.
const rnPartForms = new WeakSet<FormData>();

function mimeFor(name: string): string {
  const ext = (name.split('.').pop() || '').toLowerCase();
  return ({ jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', heic: 'image/heic', heif: 'image/heif',
    webp: 'image/webp', pdf: 'application/pdf' } as Record<string, string>)[ext] || 'image/jpeg';
}

export async function appendFile(form: FormData, field: string, uri: string, name: string) {
  if (Platform.OS === 'web') {
    const blob = await (await fetch(uri)).blob();
    form.append(field, blob, name);
    return;
  }
  // Android: React Native's Blob cannot be built from an ArrayBuffer ("Creating blobs from
  // 'ArrayBuffer' and 'ArrayBufferView' are not supported"), so expo/fetch(...).blob() fails
  // there — send the file as a native {uri,name,type} part, as the IOPA / OPG uploads do.
  if (Platform.OS === 'android') {
    form.append(field, { uri, name, type: mimeFor(name) } as any);
    rnPartForms.add(form);
    return;
  }
  try {
    const res = await expoFetch(uri);
    const blob = await res.blob();
    if (!blob || blob.size === 0) throw new Error('The selected file could not be read on this device. Please pick it again.');
    form.append(field, blob, name);
  } catch {
    form.append(field, { uri, name, type: mimeFor(name) } as any);
    rnPartForms.add(form);
  }
}

export async function uploadForm<T = any>(path: string, form: FormData, timeoutMs = 120000): Promise<{ data: T }> {
  if (Platform.OS === 'web') return api.post<T>(path, form, { timeout: timeoutMs });
  if (rnPartForms.has(form)) {
    return api.post<T>(path, form, { timeout: timeoutMs, headers: { 'Content-Type': 'multipart/form-data' } });
  }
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
