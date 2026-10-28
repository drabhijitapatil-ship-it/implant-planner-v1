/**
 * Multipart upload helper that works on web AND real devices.
 * Native global fetch is `expo/fetch`, which rejects `{uri,name,type}` parts
 * ("Unsupported FormDataPart implementation"); we therefore read the file into
 * a Blob first and append that. Never set Content-Type (boundary is automatic).
 */
import { Platform } from 'react-native';
import { fetch as expoFetch } from 'expo/fetch';
import api from '../../utils/api';

export async function appendFile(form: FormData, field: string, uri: string, name: string) {
  if (Platform.OS === 'web') {
    const blob = await (await fetch(uri)).blob();
    form.append(field, blob, name);
  } else {
    const res = await expoFetch(uri);
    const blob = await res.blob();
    form.append(field, blob, name);
  }
}

export async function uploadForm<T = any>(path: string, form: FormData, timeoutMs = 120000) {
  return api.post<T>(path, form, { timeout: timeoutMs });
}
