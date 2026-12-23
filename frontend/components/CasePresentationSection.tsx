/**
 * Case presentations (Dec 2026 spec).
 *  • kind="pre_surgical" → "Pre-Surgical Case Presentation" — Phase 1, once Phase 1 is approved.
 *  • kind="case"         → "Case Presentation"              — Phase 4, once Phase 4 is complete.
 * The deck is built on the server (python-pptx) from the case record; this card shows
 * the latest version, lets the student add their own text, rebuild with options,
 * present the slides, download PPTX/PDF, and lets faculty mark it as presented.
 */
import { term } from '@/utils/clinic';
import { THEME } from '@/constants/theme';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, Modal, TextInput, Switch, ScrollView, Image, Platform, Share, useWindowDimensions } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { Ionicons } from '@expo/vector-icons';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import api, { getToken } from '../utils/api';
import { BACKEND_URL } from '../utils/config';

import { notify } from '../utils/toast';
import ToastHost from './ToastHost';

type Kind = 'pre_surgical' | 'case';
interface Version {
  id: string; version: number; status: 'building' | 'ready' | 'failed'; built_by_name?: string; built_at?: string;
  slide_count?: number; has_pdf: boolean; is_current: boolean; error?: string | null;
  options: { show_full_name?: boolean; show_registration_number?: boolean; show_face_photo?: boolean; hidden_slides?: string[] };
  presented?: { on: string; comment?: string; recorded_by_name?: string } | null;
}
interface Meta {
  kind: Kind; title: string; available: boolean; reason: string; can_edit: boolean; can_mark_presented: boolean;
  pdf_supported: boolean; locked_slides: string[]; versions: Version[]; building: boolean;
  text: { rationale: string; discussion_points: string[]; updated_by_name?: string };
}

const SLIDES: Record<Kind, { key: string; label: string }[]> = {
  pre_surgical: [
    { key: 'medical', label: 'Medical assessment' }, { key: 'dental', label: 'Dentition and implant sites' },
    { key: 'occlusal', label: 'Occlusal and aesthetic assessment' }, { key: 'photos', label: 'Intraoral photographs' },
    { key: 'radiographs', label: 'Radiographs and bone available' }, { key: 'site_plan', label: 'Plan for each site' },
    { key: 'components', label: 'Drilling, components and torque' }, { key: 'checks', label: 'Planning checks' },
    { key: 'timeline', label: 'Treatment sequence' }, { key: 'approvals', label: 'Consent and Phase 1 approval' },
  ],
  case: [
    { key: 'medical', label: 'Medical assessment' }, { key: 'dental', label: 'Dentition and implant sites' },
    { key: 'photos', label: 'Pre-operative photographs' }, { key: 'radiographs', label: 'Radiographs and bone available' },
    { key: 'site_plan', label: 'Plan for each site' }, { key: 'surgery', label: 'Implant surgery' },
    { key: 'healing', label: 'Healing and second stage' }, { key: 'prosthetic', label: 'Prosthetic rehabilitation' },
    { key: 'outcome', label: 'Before and after' }, { key: 'rad_series', label: 'Radiographs across the treatment' },
    { key: 'timeline', label: 'Treatment sequence' }, { key: 'approvals', get label() { return term('Faculty comments'); } },
  ],
};
const TEXT_LABEL: Record<Kind, { title: string; hint: string }> = {
  pre_surgical: { title: 'Why this implant', hint: 'Your rationale for the implant system, diameter and length at each site.' },
  case: { title: 'Outcome and reflection', hint: 'How the case turned out and what you learned from it.' },
};

const fmt = (d?: string | null) => {
  if (!d) return '';
  const t = new Date(d);
  return isNaN(t.getTime()) ? String(d) : t.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};

export default function CasePresentationSection({ procedureId, kind, accent = THEME.colors.primary }: { procedureId: string; kind: Kind; accent?: string }) {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [showText, setShowText] = useState(false);
  const [showOptions, setShowOptions] = useState(false);
  const [showPresented, setShowPresented] = useState(false);
  const [viewer, setViewer] = useState<Version | null>(null);
  const [showOlder, setShowOlder] = useState(false);
  const polls = useRef(0);

  const load = useCallback(async () => {
    try {
      const r = await api.get<Meta>(`/procedures/${procedureId}/case-presentations/${kind}`);
      setMeta(r.data);
      return r.data;
    } catch {
      setMeta(null);
      return null;
    }
  }, [procedureId, kind]);

  useEffect(() => { polls.current = 0; load(); }, [load]);

  // poll while a build is running (automatic build after approval, or a rebuild)
  const latest = meta?.versions?.[0];
  const isBuilding = !!meta && (meta.building || latest?.status === 'building');
  useEffect(() => {
    if (!isBuilding || polls.current > 45) return;
    const t = setTimeout(() => { polls.current += 1; load(); }, 4000);
    return () => clearTimeout(t);
  }, [isBuilding, meta, load]);

  if (!meta || !meta.available) return null;

  const rebuild = async (options?: Version['options']) => {
    setBusy('build');
    try {
      await api.post(`/procedures/${procedureId}/case-presentations/${kind}/build`, options || latest?.options || {});
      polls.current = 0;
      await load();
    } catch (e: any) {
      notify('Could not build', e?.response?.data?.detail || 'Please try again.');
    } finally { setBusy(null); }
  };

  const download = async (v: Version, fmtKey: 'pptx' | 'pdf') => {
    setBusy(`${fmtKey}-${v.version}`);
    try {
      const t = (await getToken('access_token')) || '';
      const url = `${BACKEND_URL}/api/procedures/${procedureId}/case-presentations/${kind}/${v.version}/file?fmt=${fmtKey}`;
      const fname = `${kind === 'case' ? 'Case_Presentation' : 'Pre-Surgical_Case_Presentation'}_v${v.version}.${fmtKey}`;
      if (Platform.OS === 'web') {
        const res = await fetch(url, { headers: { Authorization: `Bearer ${t}` } });
        if (!res.ok) throw new Error('Download failed');
        const blobUrl = URL.createObjectURL(await res.blob());
        const a = document.createElement('a'); a.href = blobUrl; a.download = fname; a.click();
        setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
      } else {
        const r = await FileSystem.downloadAsync(url, `${FileSystem.cacheDirectory}${fname}`, { headers: { Authorization: `Bearer ${t}` } });
        if (r.status !== 200) throw new Error('Download failed');
        if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(r.uri, { dialogTitle: meta.title }); else await Share.share({ url: r.uri });
      }
    } catch (e: any) { notify('Download failed', e?.message || 'Could not download the presentation'); }
    finally { setBusy(null); }
  };

  const older = (meta.versions || []).slice(1);

  return (
    <View style={[st.wrap, { borderLeftColor: accent }]} testID={`case-presentation-${kind}`}>
      <View style={st.head}>
        <View style={[st.icon, { backgroundColor: `${accent}18` }]}>
          <Ionicons name="easel-outline" size={18} color={accent} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[st.title, { color: accent }]}>{meta.title}</Text>
          <Text style={st.sub}>PowerPoint built from the {kind === 'case' ? 'completed case record' : 'approved Phase 1 record'}</Text>
        </View>
      </View>

      {isBuilding && (
        <View style={st.building} testID="case-presentation-building">
          <ActivityIndicator color={accent} />
          <Text style={st.buildingText}>Building the presentation… usually under 30 seconds.</Text>
        </View>
      )}

      {!isBuilding && latest?.status === 'failed' && (
        <View style={st.warn}>
          <Ionicons name="alert-circle-outline" size={16} color={THEME.colors.danger} />
          <Text style={[st.warnText, { color: THEME.colors.danger }]}>Could not build version {latest.version}. {latest.error || ''}</Text>
        </View>
      )}

      {!isBuilding && latest?.status === 'ready' && (
        <>
          <Text style={st.version} testID="case-presentation-version">
            Version {latest.version} · {latest.slide_count} slides · {fmt(latest.built_at)}{latest.built_by_name ? ` · ${latest.built_by_name}` : ''}
          </Text>
          {!latest.is_current && (
            <View style={st.warn} testID="case-presentation-out-of-date">
              <Ionicons name="refresh-circle-outline" size={16} color={THEME.colors.warning} />
              <Text style={st.warnText}>The case record has changed since this version was built. Rebuild to update it.</Text>
            </View>
          )}
          {!!latest.presented && (
            <View style={[st.warn, { backgroundColor: THEME.colors.successLight }]}>
              <Ionicons name="checkmark-circle-outline" size={16} color={THEME.colors.success} />
              <Text style={[st.warnText, { color: THEME.colors.success }]}>
                Presented on {fmt(latest.presented.on)}{latest.presented.recorded_by_name ? ` · ${latest.presented.recorded_by_name}` : ''}{latest.presented.comment ? ` — “${latest.presented.comment}”` : ''}
              </Text>
            </View>
          )}
          <View style={st.row}>
            {latest.has_pdf && <Btn icon="play-circle-outline" label="Present" color={accent} solid onPress={() => setViewer(latest)} testID="case-presentation-present" />}
            <Btn icon="download-outline" label="PowerPoint" color={accent} busy={busy === `pptx-${latest.version}`} onPress={() => download(latest, 'pptx')} testID="case-presentation-download-pptx" />
            {latest.has_pdf && <Btn icon="document-outline" label="PDF" color={accent} busy={busy === `pdf-${latest.version}`} onPress={() => download(latest, 'pdf')} testID="case-presentation-download-pdf" />}
          </View>
          {!latest.has_pdf && !meta.pdf_supported && (
            <Text style={st.note}>Slide preview needs the PDF converter (LibreOffice) on the server. The PowerPoint download works.</Text>
          )}
        </>
      )}

      {!isBuilding && (meta.can_edit || meta.can_mark_presented) && (
        <View style={[st.row, { marginTop: 4 }]}>
          {meta.can_edit && <Btn icon="create-outline" label="Your text" color={THEME.colors.textBody} onPress={() => setShowText(true)} testID="case-presentation-edit-text" />}
          {meta.can_edit && <Btn icon="options-outline" label="Options" color={THEME.colors.textBody} onPress={() => setShowOptions(true)} testID="case-presentation-options" />}
          {meta.can_edit && <Btn icon="refresh-outline" label="Rebuild" color={THEME.colors.textBody} busy={busy === 'build'} onPress={() => rebuild()} testID="case-presentation-rebuild" />}
          {meta.can_mark_presented && latest?.status === 'ready' && !latest.presented && (
            <Btn icon="checkmark-done-outline" label="Mark as presented" color={THEME.colors.success} onPress={() => setShowPresented(true)} testID="case-presentation-mark-presented" />
          )}
        </View>
      )}

      {older.length > 0 && (
        <TouchableOpacity accessibilityRole="button" onPress={() => setShowOlder(!showOlder)} style={{ marginTop: 8 }}>
          <Text style={[st.link, { color: accent }]}>{showOlder ? 'Hide' : 'Show'} earlier versions ({older.length})</Text>
        </TouchableOpacity>
      )}
      {showOlder && older.map((v) => (
        <View key={v.id} style={st.olderRow}>
          <Text style={st.olderText}>v{v.version} · {fmt(v.built_at)} · {v.status === 'ready' ? `${v.slide_count} slides` : v.status}{v.presented ? ' · presented' : ''}</Text>
          {v.status === 'ready' && (
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Download" onPress={() => download(v, 'pptx')} testID={`case-presentation-older-${v.version}`}>
              <Ionicons name="download-outline" size={18} color={accent} />
            </TouchableOpacity>
          )}
        </View>
      ))}

      {showText && (
        <TextModal kind={kind} initial={meta.text} onClose={() => setShowText(false)}
          onSave={async (text) => {
            await api.put(`/procedures/${procedureId}/case-presentations/${kind}/text`, text);
            setShowText(false);
            await load();
            notify('Saved', 'Rebuild the presentation to include your text.');
          }} />
      )}
      {showOptions && (
        <OptionsModal kind={kind} locked={meta.locked_slides} initial={latest?.options || {}} onClose={() => setShowOptions(false)}
          onBuild={async (o) => { setShowOptions(false); await rebuild(o); }} />
      )}
      {showPresented && latest && (
        <PresentedModal onClose={() => setShowPresented(false)} onSave={async (body) => {
          try {
            await api.post(`/procedures/${procedureId}/case-presentations/${kind}/${latest.version}/presented`, body);
            setShowPresented(false);
            await load();
          } catch (e: any) { notify('Could not save', e?.response?.data?.detail || 'Please try again.'); }
        }} />
      )}
      {viewer && <SlideViewer procedureId={procedureId} kind={kind} version={viewer} onClose={() => setViewer(null)} />}
    </View>
  );
}

function Btn({ icon, label, color, onPress, busy, solid, testID }: { icon: any; label: string; color: string; onPress: () => void; busy?: boolean; solid?: boolean; testID?: string }) {
  return (
    <TouchableOpacity accessibilityRole="button" onPress={onPress} disabled={busy} testID={testID}
      style={[st.btn, solid ? { backgroundColor: color, borderColor: color } : { borderColor: color }]}>
      {busy ? <ActivityIndicator size="small" color={solid ? THEME.colors.textInverse : color} /> : <Ionicons name={icon} size={16} color={solid ? THEME.colors.textInverse : color} />}
      <Text style={[st.btnText, { color: solid ? THEME.colors.textInverse : color }]}>{label}</Text>
    </TouchableOpacity>
  );
}

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
<ToastHost />
      <View style={st.backdrop}>
        <View style={st.sheet}>
          <View style={st.sheetHead}>
            <Text style={st.sheetTitle}>{title}</Text>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close" onPress={onClose}><Ionicons name="close" size={22} color={THEME.colors.textBody} /></TouchableOpacity>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled">{children}</ScrollView>
        </View>
      </View>
    </Modal>
  );
}

function TextModal({ kind, initial, onClose, onSave }: { kind: Kind; initial: Meta['text']; onClose: () => void; onSave: (t: { rationale: string; discussion_points: string[] }) => Promise<void> }) {
  const [rationale, setRationale] = useState(initial.rationale || '');
  const [points, setPoints] = useState<string[]>([...(initial.discussion_points || []), '', '', '', ''].slice(0, 4));
  const [saving, setSaving] = useState(false);
  return (
    <Sheet title="Your text for the slides" onClose={onClose}>
      <Text style={st.label}>{TEXT_LABEL[kind].title}</Text>
      <Text style={st.hint}>{TEXT_LABEL[kind].hint}</Text>
      <TextInput accessibilityLabel="Write in your own words" value={rationale} onChangeText={(v) => setRationale(v.slice(0, 800))} multiline style={[st.input, { minHeight: 110 }]}
        placeholder="Write in your own words" testID="case-presentation-rationale" />
      <Text style={st.counter}>{rationale.length}/800</Text>
      <Text style={[st.label, { marginTop: 10 }]}>Your discussion points (up to 4)</Text>
      {points.map((p, i) => (
        <TextInput accessibilityLabel={`Point ${i + 1}`} key={i} value={p} onChangeText={(v) => setPoints(points.map((x, j) => (j === i ? v.slice(0, 200) : x)))}
          style={st.input} placeholder={`Point ${i + 1}`} testID={`case-presentation-point-${i}`} />
      ))}
      <Text style={st.hint}>Shown on the slides as written by you. Nothing here is generated.</Text>
      <TouchableOpacity accessibilityRole="button" style={st.primary} disabled={saving} testID="case-presentation-save-text"
        onPress={async () => { setSaving(true); try { await onSave({ rationale, discussion_points: points.filter((x) => x.trim()) }); } catch { notify('Could not save', 'Please try again.'); } finally { setSaving(false); } }}>
        {saving ? <ActivityIndicator color={THEME.colors.textInverse} /> : <Text style={st.primaryText}>Save</Text>}
      </TouchableOpacity>
    </Sheet>
  );
}

function OptionsModal({ kind, locked, initial, onClose, onBuild }: { kind: Kind; locked: string[]; initial: Version['options']; onClose: () => void; onBuild: (o: Version['options']) => void }) {
  const [o, setO] = useState({ show_full_name: !!initial.show_full_name, show_registration_number: !!initial.show_registration_number,
    show_face_photo: initial.show_face_photo !== false, hidden_slides: [...(initial.hidden_slides || [])] });
  const toggleSlide = (key: string) => setO({ ...o, hidden_slides: o.hidden_slides.includes(key) ? o.hidden_slides.filter((k) => k !== key) : [...o.hidden_slides, key] });
  return (
    <Sheet title="Presentation options" onClose={onClose}>
      <Text style={st.label}>Patient privacy</Text>
      <Row label="Show the patient's full name (default: initials)" value={o.show_full_name} onChange={(v) => setO({ ...o, show_full_name: v })} />
      <Row label="Show the registration number" value={o.show_registration_number} onChange={(v) => setO({ ...o, show_registration_number: v })} />
      <Row label="Show the face photograph (always masked unless consent allows an identifiable face)" value={o.show_face_photo} onChange={(v) => setO({ ...o, show_face_photo: v })} />
      <Text style={[st.label, { marginTop: 12 }]}>Slides</Text>
      {SLIDES[kind].filter((sl) => !locked.includes(sl.key)).map((sl) => (
        <Row key={sl.key} label={sl.label} value={!o.hidden_slides.includes(sl.key)} onChange={() => toggleSlide(sl.key)} />
      ))}
      <Text style={st.hint}>Title, patient profile, treatment plan, implant and discussion slides are always included.</Text>
      <TouchableOpacity accessibilityRole="button" style={st.primary} onPress={() => onBuild(o)} testID="case-presentation-build-options">
        <Text style={st.primaryText}>Rebuild with these options</Text>
      </TouchableOpacity>
    </Sheet>
  );
}

function Row({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={st.optRow}>
      <Text style={st.optLabel}>{label}</Text>
      <Switch value={value} onValueChange={onChange} />
    </View>
  );
}

function PresentedModal({ onClose, onSave }: { onClose: () => void; onSave: (b: { presented_on: string; comment: string }) => Promise<void> }) {
  const [on, setOn] = useState(new Date().toISOString().slice(0, 10));
  const [comment, setComment] = useState('');
  const [saving, setSaving] = useState(false);
  return (
    <Sheet title="Mark as presented" onClose={onClose}>
      <Text style={st.label}>Date presented (YYYY-MM-DD)</Text>
      <TextInput accessibilityLabel="Date presented (YYYY-MM-DD)" value={on} onChangeText={setOn} style={st.input} testID="case-presentation-presented-on" />
      <Text style={st.label}>Comment</Text>
      <TextInput accessibilityLabel="Comment" value={comment} onChangeText={(v) => setComment(v.slice(0, 500))} multiline style={[st.input, { minHeight: 80 }]} testID="case-presentation-presented-comment" />
      <TouchableOpacity accessibilityRole="button" style={st.primary} disabled={saving} testID="case-presentation-save-presented"
        onPress={async () => { setSaving(true); try { await onSave({ presented_on: on, comment }); } finally { setSaving(false); } }}>
        {saving ? <ActivityIndicator color={THEME.colors.textInverse} /> : <Text style={st.primaryText}>Save</Text>}
      </TouchableOpacity>
    </Sheet>
  );
}

function SlideViewer({ procedureId, kind, version, onClose }: { procedureId: string; kind: Kind; version: Version; onClose: () => void }) {
  const { width, height } = useWindowDimensions();
  const [token, setToken] = useState('');
  const [page, setPage] = useState(1);
  const total = version.slide_count || 1;
  useEffect(() => { getToken('access_token').then((t) => setToken(t || '')); }, []);
  const w = Math.min(width, (height - 120) * (16 / 9));
  const src = (n: number) => `${BACKEND_URL}/api/procedures/${procedureId}/case-presentations/${kind}/${version.version}/slides/${n}?w=${w > 900 ? 1600 : 800}&token=${token}`;
  return (
    <Modal visible animationType="fade" onRequestClose={onClose} supportedOrientations={['portrait', 'landscape']}>
<ToastHost />
      <View style={st.viewer}>
        <View style={st.viewerBar}>
          <Text style={st.viewerTitle}>{page} / {total}</Text>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} testID="case-presentation-close-viewer"><Ionicons name="close" size={26} color={THEME.colors.textInverse} /></TouchableOpacity>
        </View>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          {!!token && <Image source={{ uri: src(page) }} style={{ width: w, height: w * 9 / 16 }} resizeMode="contain" />}
        </View>
        <View style={st.viewerNav}>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back" disabled={page <= 1} onPress={() => setPage(page - 1)} style={st.navBtn} testID="case-presentation-prev">
            <Ionicons name="chevron-back" size={28} color={page <= 1 ? THEME.colors.textBody : THEME.colors.textInverse} />
          </TouchableOpacity>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Open" disabled={page >= total} onPress={() => setPage(page + 1)} style={st.navBtn} testID="case-presentation-next">
            <Ionicons name="chevron-forward" size={28} color={page >= total ? THEME.colors.textBody : THEME.colors.textInverse} />
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const st = StyleSheet.create({
  wrap: { backgroundColor: THEME.colors.surface, padding: 16, marginHorizontal: 12, marginBottom: 12, borderRadius: 16, borderWidth: 1, borderColor: THEME.colors.border, borderLeftWidth: 4 },
  head: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  icon: { width: 34, height: 34, borderRadius: 8, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  title: { fontSize: 16, fontWeight: '700', letterSpacing: 0.3 },
  sub: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 2 },
  building: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  buildingText: { fontSize: 13, color: THEME.colors.textBody, flex: 1 },
  version: { fontSize: 13, color: THEME.colors.textBody, marginBottom: 8 },
  warn: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, backgroundColor: THEME.colors.goldLight, borderRadius: 8, padding: 8, marginBottom: 8 },
  warnText: { fontSize: 12.5, color: THEME.colors.gold, flex: 1, lineHeight: 18 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  btn: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8 },
  btnText: { fontSize: 13, fontWeight: '700' },
  note: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 8 },
  link: { fontSize: 13, fontWeight: '600' },
  olderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 6, borderTopWidth: 1, borderTopColor: THEME.colors.borderLight },
  olderText: { fontSize: 12.5, color: THEME.colors.textSecondary },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: THEME.colors.surface, borderTopLeftRadius: 18, borderTopRightRadius: 18, padding: 18, maxHeight: '88%' },
  sheetHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  sheetTitle: { fontSize: 17, fontWeight: '700', color: THEME.colors.text },
  label: { fontSize: 14, fontWeight: '700', color: THEME.colors.textBody, marginBottom: 4 },
  hint: { fontSize: 12, color: THEME.colors.textMuted, marginBottom: 8 },
  input: { borderWidth: 1, borderColor: THEME.colors.borderStrong, borderRadius: 10, padding: 10, fontSize: 14, marginBottom: 8, textAlignVertical: 'top' },
  counter: { fontSize: 11, color: THEME.colors.textMuted, textAlign: 'right', marginTop: -4 },
  primary: { backgroundColor: THEME.colors.primary, borderRadius: 12, paddingVertical: 12, alignItems: 'center', marginTop: 10, marginBottom: 8 },
  primaryText: { color: THEME.colors.textInverse, fontWeight: '700', fontSize: 15 },
  optRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 6, gap: 12 },
  optLabel: { fontSize: 13.5, color: THEME.colors.textBody, flex: 1 },
  viewer: { flex: 1, backgroundColor: THEME.colors.black },
  viewerBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingTop: Platform.OS === 'ios' ? 50 : 16, paddingBottom: 8 },
  viewerTitle: { color: THEME.colors.textInverse, fontSize: 15, fontWeight: '600' },
  viewerNav: { flexDirection: 'row', justifyContent: 'center', gap: 60, paddingBottom: 30, paddingTop: 10 },
  navBtn: { padding: 10 },
});
