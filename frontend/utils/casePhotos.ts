/** Types + helpers for the Patient Photograph section and Case Album. */
import { Alert, Linking, Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import api, { getToken } from './api';
import { BACKEND_URL } from './config';
import { appendFile, uploadForm } from '../src/utils/upload';
import { safeLaunchCamera, safeLaunchLibrary } from './safePicker';
import { notify } from './toast';

export type TabKey = 'occ' | 'lat' | 'eo' | 'rad';

export interface CasePhoto {
  id: string;
  phase: number;
  tab: TabKey;
  label_text: string;
  protocol_key: string | null;
  label_source: 'protocol' | 'own' | 'legacy_unmapped' | 'none';
  view: string | null;
  is_key: boolean;
  captured_at?: string | null;
  edit_state: { crop?: { x: number; y: number; w: number; h: number }; rotation?: number; mirror?: boolean };
  face_mask: { rects?: { x: number; y: number; w: number; h: number }[] };
  recall_visit_id?: string | null;
  suggested_key?: string | null;
  original_name?: string;
  mirror?: boolean;
  filename?: string;
}

export interface ProtocolLabel {
  key: string; label: string; view: string; required: boolean; source: string; capture_hint: string; sequence: number;
}

export interface SectionEntry {
  type: 'photo' | 'placeholder';
  number: number;
  module?: string;
  label: string;
  required?: boolean;
  needs_label?: boolean;
  photo?: CasePhoto;
  protocol_key?: string;
  view?: string;
  source?: string;
  capture_hint?: string;
}

export interface SectionTab {
  key: TabKey; name: string; default_name: string; order: number; allowed_views: string[]; default_view: string;
  renamed_by?: string | null; renamed_at?: string | null; personalised?: boolean;
  entries: SectionEntry[]; missing: SectionEntry[]; missing_count: number; photo_count: number;
  optional: { protocol_key: string; label: string; view: string }[]; labels: ProtocolLabel[];
}

export interface PhotoConsent {
  id: string; scope_clinical_record: boolean; scope_teaching: boolean; scope_publication: boolean; scope_social_media: boolean;
  identifiable_face_allowed: boolean; method?: string; note?: string | null; captured_by_name?: string; captured_at?: string;
}

export interface SectionData {
  procedure_id: string; phase: number; section_title: string; tabs: SectionTab[]; missing_count: number; signed_off: boolean;
  phase_reached: number; phase4_signed_off: boolean; recall_visits: { id: string; label: string; date?: string }[];
  visit_id?: string | null; consent: PhotoConsent | null; views: Record<string, string>; can_edit: boolean;
  case_options: CaseOptions; procedure_type?: string; tooth_names: Record<string, string>;
}

export interface CaseOptions { flapless: boolean; approach: 'lateral' | 'crestal'; provisional: boolean; socket: boolean }

export interface Requirement {
  key: string; phase: number; tab: TabKey; label: string; view: string; required: boolean; sequence: number; capture_hint: string;
  module: string; source: string; status: 'matched' | 'chosen' | 'missing' | 'not_available' | 'optional' | 'excluded';
  photo: CasePhoto | null; reason?: string | null;
}

let cachedToken = '';
export async function photoToken(): Promise<string> {
  cachedToken = (await getToken('access_token')) || cachedToken;
  return cachedToken;
}

export function photoFileUrl(p: { id: string; mirror?: boolean; filename?: string }, procedureId: string, variant: 'thumb' | 'display' | 'rendered', token: string, bust?: string) {
  const base = p.mirror
    ? `${BACKEND_URL}/api/case-photos/mirror/${procedureId}/${p.filename}?variant=${variant === 'rendered' ? 'display' : variant}`
    : `${BACKEND_URL}/api/case-photos/${p.id}/file?variant=${variant}`;
  return `${base}&token=${token}${bust ? `&v=${encodeURIComponent(bust)}` : ''}`;
}

export function editSignature(p: CasePhoto) {
  return JSON.stringify([p.edit_state || {}, p.face_mask || {}]);
}

export function fmtDate(v?: string | null) {
  if (!v) return '';
  const d = new Date(v);
  if (isNaN(d.getTime())) return String(v).slice(0, 10);
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export type PickedImage = { uri: string; name: string; source?: 'device_gallery' | 'camera' | 'device_files' };

async function ensureCameraPermission(): Promise<boolean> {
  const cur = await ImagePicker.getCameraPermissionsAsync();
  if (cur.granted) return true;
  if (cur.canAskAgain) {
    const req = await ImagePicker.requestCameraPermissionsAsync();
    if (req.granted) return true;
  }
  Alert.alert('Camera access needed', 'Allow camera access to photograph the patient directly from Implanr.', [
    { text: 'Not now', style: 'cancel' },
    { text: 'Open Settings', onPress: () => Linking.openSettings() },
  ]);
  return false;
}

/** Pick one or more photographs (gallery, multi-select) or take one with the camera. */
export function pickPhotos(allowMultiple = true): Promise<PickedImage[]> {
  return new Promise((resolve) => {
    const fromLibrary = async () => {
      try {
        const res = await safeLaunchLibrary({ mediaTypes: ['images'], allowsMultipleSelection: allowMultiple, selectionLimit: 12, quality: 0.9 });
        if (res.canceled) return resolve([]);
        resolve(res.assets.map((a, i) => ({ uri: a.uri, name: a.fileName || `photo_${Date.now()}_${i}.jpg`, source: 'device_gallery' as const })));
      } catch (e: any) {
        notify('Could not open photo library', e?.message || 'Try again');
        resolve([]);
      }
    };
    const fromCamera = async () => {
      if (!(await ensureCameraPermission())) return resolve([]);
      try {
        const res = await safeLaunchCamera({ mediaTypes: ['images'], quality: 0.9 });
        if (res.canceled) return resolve([]);
        resolve(res.assets.map((a) => ({ uri: a.uri, name: a.fileName || `camera_${Date.now()}.jpg`, source: 'camera' as const })));
      } catch (e: any) {
        notify('Could not open camera', e?.message || 'Try again');
        resolve([]);
      }
    };
    const fromFiles = async () => {
      try {
        const res = await DocumentPicker.getDocumentAsync({ type: ['image/*'], multiple: allowMultiple, copyToCacheDirectory: true });
        if (res.canceled) return resolve([]);
        resolve(res.assets.map((a, i) => ({ uri: a.uri, name: a.name || `file_${Date.now()}_${i}.jpg`, source: 'device_files' as const })));
      } catch (e: any) {
        notify('Could not open files', e?.message || 'Try again');
        resolve([]);
      }
    };
    if (Platform.OS === 'web') {
      fromLibrary();
      return;
    }
    Alert.alert('Add photographs', 'Choose where the photograph comes from', [
      { text: 'Take photo', onPress: fromCamera },
      { text: 'Photo library', onPress: fromLibrary },
      { text: 'Files on this phone', onPress: fromFiles },
      // Android shows at most 3 buttons — there the sheet is dismissed by tapping outside.
      ...(Platform.OS === 'ios' ? [{ text: 'Cancel', style: 'cancel' as const, onPress: () => resolve([]) }] : []),
    ], { cancelable: true, onDismiss: () => resolve([]) });
  });
}

export async function uploadCasePhoto(procedureId: string, img: PickedImage, fields: Record<string, string | number | null | undefined>) {
  const form = new FormData();
  await appendFile(form, 'file', img.uri, img.name);
  Object.entries(fields).forEach(([k, v]) => { if (v !== null && v !== undefined && v !== '') form.append(k, String(v)); });
  const res = await uploadForm<{ photo: CasePhoto; duplicate_of: string | null }>(`/procedures/${procedureId}/photos`, form);
  return res.data;
}

export const photoApi = {
  section: (pid: string, phase: number, visitId?: string | null) =>
    api.get<SectionData>(`/procedures/${pid}/photo-section`, { params: { phase, visit_id: visitId || undefined } }).then((r) => r.data),
  summary: (pid: string) => api.get(`/procedures/${pid}/photo-section/summary`).then((r) => r.data),
  patch: (pid: string, photoId: string, body: Record<string, any>) =>
    api.patch<{ photo: CasePhoto }>(`/procedures/${pid}/photos/${photoId}`, body).then((r) => r.data.photo),
  remove: (pid: string, photoId: string, reason: string) => api.post(`/procedures/${pid}/photos/${photoId}/remove`, { reason }),
  renameTab: (tab: TabKey, name: string | null) => api.put('/photo-config/tabs/' + tab, { display_name: name }),
  reorderTabs: (order: TabKey[]) => api.put('/photo-config/tab-order', { order }),
  resetTabs: () => api.delete('/photo-config/tabs'),
  setOptions: (pid: string, body: Partial<CaseOptions>) => api.put(`/procedures/${pid}/photo-options`, body).then((r) => r.data.case_options as CaseOptions),
  requirements: (pid: string, aid: string) => api.get(`/procedures/${pid}/albums/${aid}/requirements`).then((r) => r.data),
  choose: (pid: string, aid: string, key: string, photoId: string) => api.post(`/procedures/${pid}/albums/${aid}/requirements/${key}/choose`, { photo_id: photoId }).then((r) => r.data),
  notAvailable: (pid: string, aid: string, key: string, reason: string) => api.post(`/procedures/${pid}/albums/${aid}/requirements/${key}/not-available`, { reason }).then((r) => r.data),
  undoReq: (pid: string, aid: string, key: string) => api.post(`/procedures/${pid}/albums/${aid}/requirements/${key}/undo`).then((r) => r.data),
  excludeReq: (pid: string, aid: string, key: string) => api.post(`/procedures/${pid}/albums/${aid}/requirements/${key}/exclude`).then((r) => r.data),
  consent: (pid: string, body: Record<string, any>) => api.put(`/procedures/${pid}/photo-consent`, body).then((r) => r.data.consent as PhotoConsent | null),
};

/** Tiny bus so every Patient Photograph section on screen refreshes after college-wide changes (tab rename, consent). */
const listeners = new Set<() => void>();
export function subscribePhotoChanges(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; }
export function notifyPhotoChanges() { listeners.forEach((fn) => fn()); }
