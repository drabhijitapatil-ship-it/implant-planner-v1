/**
 * Systematic Review & Meta-analysis — shared helpers, labels and small UI atoms.
 * Reuses the Research Module look (ResearchUI).
 */
import React from 'react';
import { View, Text, ScrollView, Linking, Platform, useWindowDimensions } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { Ionicons } from '@expo/vector-icons';
import { SvgXml } from 'react-native-svg';
import * as Clipboard from 'expo-clipboard';
import api, { getToken } from '../../utils/api';
import { showUploadPicker } from '../../utils/uploadPicker';
import { RC, Chip, u, errText } from './ResearchUI';
import { notify } from '../../utils/toast';

export const REVIEW_STATUS: Record<string, { label: string; color: string; bg: string }> = {
  protocol: { label: 'Protocol', color: RC.purple, bg: RC.purpleSoft },
  searching: { label: 'Searching', color: RC.primary, bg: RC.primarySoft },
  screening: { label: 'Screening', color: RC.primary, bg: RC.primarySoft },
  extraction: { label: 'Extraction', color: RC.amber, bg: RC.amberSoft },
  analysis: { label: 'Analysis', color: RC.amber, bg: RC.amberSoft },
  complete: { label: 'Complete', color: RC.green, bg: RC.greenSoft },
  archived: { label: 'Archived', color: RC.grey, bg: RC.greySoft },
};

export const ROUTE_STYLE: Record<string, { label: string; color: string; bg: string; icon: any }> = {
  api_open: { label: 'Live (open API)', color: RC.green, bg: RC.greenSoft, icon: 'flash-outline' },
  api_institution: { label: 'Live (institution key)', color: RC.green, bg: RC.greenSoft, icon: 'key-outline' },
  guided: { label: 'Guided + import', color: RC.amber, bg: RC.amberSoft, icon: 'open-outline' },
};

export const SCREEN_STATUS: Record<string, { label: string; color: string; bg: string }> = {
  pending: { label: 'To screen', color: RC.grey, bg: RC.greySoft },
  awaiting_second: { label: 'Awaiting 2nd reviewer', color: RC.primary, bg: RC.primarySoft },
  conflict: { label: 'Conflict', color: RC.red, bg: RC.redSoft },
  included: { label: 'Included', color: RC.green, bg: RC.greenSoft },
  excluded: { label: 'Excluded', color: RC.sub, bg: RC.greySoft },
};

export const SEVERITY: Record<string, { color: string; bg: string; icon: any }> = {
  error: { color: RC.red, bg: RC.redSoft, icon: 'alert-circle' },
  warning: { color: RC.amber, bg: RC.amberSoft, icon: 'warning' },
  info: { color: RC.primary, bg: RC.primarySoft, icon: 'information-circle' },
};

export const ROLE_LABEL: Record<string, string> = {
  pi: 'PI', guide: 'Guide', reviewer: 'Reviewer', adjudicator: 'Adjudicator', extractor: 'Extractor / RoB',
  statistician: 'Statistician', information_specialist: 'Information specialist', observer: 'Observer (read-only)',
};

export function can(roles: string[] | undefined, action: 'manage' | 'search' | 'screen' | 'adjudicate' | 'extract' | 'analyse' | 'approve') {
  const r = new Set(roles || []);
  const map: Record<string, string[]> = {
    manage: ['pi'], search: ['pi', 'information_specialist'], screen: ['pi', 'reviewer'],
    adjudicate: ['pi', 'adjudicator', 'guide'], extract: ['pi', 'extractor', 'reviewer'], analyse: ['pi', 'statistician'], approve: ['guide'],
  };
  return map[action].some(x => r.has(x));
}

export function fmt(n: any, dp = 2): string {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return '—';
  return Number(n).toFixed(dp).replace('-', '−');
}

/** Open an authenticated file (export, report, PDF) in the browser / system viewer. */
export async function openAuthed(path: string) {
  try {
    const tok = await getToken('access_token');
    const sep = path.includes('?') ? '&' : '?';
    await Linking.openURL(`${api.defaults.baseURL}${path}${sep}token=${encodeURIComponent(tok || '')}`);
  } catch (e) { notify('Could not open', errText(e)); }
}

/** Pick a file and POST it as multipart with extra form fields. */
export async function pickAndUpload(path: string, fields: Record<string, string>, types: string[], fallbackName: string) {
  const picked = await showUploadPicker(types);
  if (!picked) return null;
  const fd = new FormData();
  Object.entries(fields).forEach(([k, v]) => fd.append(k, v));
  if (Platform.OS === 'web') {
    const blob = await (await fetch(picked.uri)).blob();
    fd.append('file', blob, picked.name || fallbackName);
  } else {
    fd.append('file', { uri: picked.uri, name: picked.name || fallbackName, type: picked.type || 'application/octet-stream' } as any);
  }
  const r = await api.post(path, fd, { headers: { 'Content-Type': 'multipart/form-data' } });
  return r.data;
}

export async function copy(text: string, what = 'Copied') {
  try { await Clipboard.setStringAsync(text); notify(what, 'Paste it into the database search box.'); } catch { /* ignore */ }
}

export function SvgView({ xml, testID }: { xml?: string | null; testID?: string }) {
  const { width } = useWindowDimensions();
  if (!xml) return null;
  const m = xml.match(/viewBox="0 0 (\d+(?:\.\d+)?) (\d+(?:\.\d+)?)"/);
  const w = m ? Number(m[1]) : 800;
  const h = m ? Number(m[2]) : 400;
  const avail = Math.min(width - 40, 900);
  const scale = Math.max(avail / w, 0.62);
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={{ paddingVertical: 4 }} testID={testID}>
      <SvgXml xml={xml} width={w * scale} height={h * scale} />
    </ScrollView>
  );
}

export function CheckList({ checks, testID }: { checks: any[]; testID?: string }) {
  if (!checks?.length) {
    return (
      <View style={[u.row, { backgroundColor: RC.greenSoft, padding: 10, borderRadius: 10 }]} testID={testID}>
        <Ionicons name="checkmark-circle" size={18} color={RC.green} />
        <Text style={{ marginLeft: 8, color: RC.green, fontWeight: '700' }}>No mismatches found</Text>
      </View>
    );
  }
  return (
    <View testID={testID}>
      {checks.map((c: any) => {
        const s = SEVERITY[c.severity] || SEVERITY.info;
        return (
          <View key={c.id} style={{ flexDirection: 'row', backgroundColor: s.bg, borderRadius: 10, padding: 10, marginBottom: 6 }} testID={`check-${c.id}`}>
            <Ionicons name={s.icon} size={18} color={s.color} style={{ marginTop: 1 }} />
            <View style={{ flex: 1, marginLeft: 8 }}>
              <Text style={{ color: RC.text, fontWeight: '700', fontSize: 13 }}>{c.message}</Text>
              {!!c.fix && <Text style={{ color: RC.sub, fontSize: 12, marginTop: 2 }}>{c.fix}</Text>}
            </View>
          </View>
        );
      })}
    </View>
  );
}

export function StatusChip({ status }: { status?: string | null }) {
  if (!status) return null;
  const s = SCREEN_STATUS[status] || { label: status, color: RC.grey, bg: RC.greySoft };
  return <Chip label={s.label} color={s.color} bg={s.bg} small />;
}

export function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', paddingVertical: 4 }}>
      <Text style={{ width: 150, color: RC.sub, fontSize: 12 }}>{label}</Text>
      <Text style={{ flex: 1, color: RC.text, fontSize: 13, fontWeight: '600' }}>{value}</Text>
    </View>
  );
}

export function LinkRow({ icon, label, sub, onPress, testID, right }: { icon: any; label: string; sub?: string; onPress: () => void; testID?: string; right?: React.ReactNode }) {
  return (
    <TouchableOpacity accessibilityRole="button" onPress={onPress} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: RC.border, minHeight: 52 }} testID={testID}>
      <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: RC.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={icon} size={18} color={RC.primary} />
      </View>
      <View style={{ flex: 1, marginLeft: 10 }}>
        <Text style={{ fontWeight: '700', color: RC.text, fontSize: 14 }}>{label}</Text>
        {!!sub && <Text style={{ color: RC.sub, fontSize: 12, marginTop: 1 }} numberOfLines={2}>{sub}</Text>}
      </View>
      {right}
      <Ionicons name="chevron-forward" size={18} color={RC.muted} />
    </TouchableOpacity>
  );
}

export function SmallBtn({ label, onPress, icon, color = RC.primary, testID, disabled }: { label: string; onPress: () => void; icon?: any; color?: string; testID?: string; disabled?: boolean }) {
  return (
    <TouchableOpacity accessibilityRole="button" onPress={onPress} disabled={disabled} testID={testID}
      style={{ flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: color, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7, marginRight: 8, marginTop: 6, opacity: disabled ? 0.4 : 1, minHeight: 36 }}>
      {icon && <Ionicons name={icon} size={14} color={color} style={{ marginRight: 4 }} />}
      <Text style={{ color, fontWeight: '700', fontSize: 12 }}>{label}</Text>
    </TouchableOpacity>
  );
}
