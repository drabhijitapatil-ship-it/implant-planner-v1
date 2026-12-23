import { term, tt } from '@/utils/clinic';
import { THEME } from '@/constants/theme';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import Animated, { useAnimatedRef } from 'react-native-reanimated';
import { View, Text, StyleSheet, ScrollView, ActivityIndicator, Switch, TextInput, Platform, Share, Modal, Image, useWindowDimensions } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import api, { getToken } from '../../../utils/api';
import { useAuth } from '../../../contexts/AuthContext';

import { BACKEND_URL } from '../../../utils/config';
import { photoToken, photoFileUrl, photoApi, pickPhotos, uploadCasePhoto, Requirement, CasePhoto, fmtDate } from '../../../utils/casePhotos';
import AlbumPage, { AlbumCell, AlbumPageModel, Theme } from '../../../components/photos/AlbumPage';
import AlbumPhotoSelect, { SelectionData } from '../../../components/photos/AlbumPhotoSelect';
import AlbumPageViewer from '../../../components/photos/AlbumPageViewer';
import { notify } from '../../../utils/toast';
import ToastHost from '../../../components/ToastHost';

interface Album { id: string; name: string; layout: string; format: string; backdrop: string; options: Record<string, any>; slot_overrides: Record<string, string>; version: number; step: 'match_photos' | 'layout' | 'album'; cover: { title?: string; summary?: string; show_details?: boolean }; status: 'draft' | 'submitted' | 'approved' | 'returned'; approval: { submitted_by?: string; submitted_by_name?: string; submitted_at?: string; approved_by_name?: string; approved_at?: string; approved_hash?: string; approved_version?: number; approved_file?: string; returned_by_name?: string; return_note?: string | null; approval_stage?: 'supervisor' | 'incharge' | null; supervisor_approved_by_name?: string | null }; }
const STATUS_TEXT: Record<string, string> = { draft: 'Draft — not yet submitted', get submitted() { return term('Awaiting faculty approval'); }, approved: 'Approved', returned: 'Returned for changes' };
const STATUS_TINT: Record<string, string> = { draft: THEME.colors.iconMuted, submitted: THEME.colors.warning, approved: THEME.colors.success, returned: THEME.colors.danger };
interface Meta { albums: Album[]; unlocked: boolean; can_edit: boolean; layouts: { key: string; label: string }[]; formats: { key: string; label: string }[]; backdrops: string[]; views: Record<string, string>; }
// Used until the server sends the album's own backdrop.
const ALBUM_FALLBACK_COLORS: Theme = { bg: '#0B0B0D', fg: '#F5F5F5', muted: '#9AA0A6', panel: '#1A1B1F', accent: '#5AB0FF' };
interface Pages { pages: AlbumPageModel[]; missing: any[]; page_count: number; theme: Record<string, Theme>; options: Record<string, any>; consent: any; allowed_uses: string[]; cover_defaults: { title: string; summary: string }; }
interface ReqData { requirements: Requirement[]; others: Record<string, CasePhoto[]>; required_total: number; ready: number; complete: boolean; tabs: { key: string; name: string }[]; reasons: string[]; }

const USE_LABELS: Record<string, string> = { clinical_record: 'Clinical record', teaching: 'Teaching', publication: 'Publication', social_media: 'Social media' };
const TAB_LABELS: Record<string, string> = { occ: 'Occlusal', lat: 'Lateral/Frontal', eo: 'Face', rad: 'Radiographs' };
const STEPS: { key: Album['step']; label: string }[] = [{ key: 'match_photos', label: 'Match photos' }, { key: 'layout', label: 'Layout & design' }, { key: 'album', label: 'Album' }];
const STATUS_LABEL: Record<string, string> = { matched: 'Matched by label', chosen: 'Chosen by you', missing: 'Missing', not_available: 'Not available', optional: 'Optional', excluded: 'Left out' };
const STATUS_COLOR: Record<string, string> = { matched: THEME.colors.success, chosen: THEME.colors.primary, missing: THEME.colors.danger, not_available: THEME.colors.brown, optional: THEME.colors.iconMuted, excluded: THEME.colors.iconMuted };

/** S7a–S7c — Case album: match photos → layout & design → album (cover + pages + export). */
export default function AlbumBuilderScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const procedureId = String(id);
  const router = useRouter();
  const { user } = useAuth();
  const role = String((user as any)?.role || '');
  const isIncharge = ['implant_incharge', 'administrator'].includes(role);
  const { width } = useWindowDimensions();
  const [meta, setMeta] = useState<Meta | null>(null);
  const [album, setAlbum] = useState<Album | null>(null);
  const [pages, setPages] = useState<Pages | null>(null);
  const [req, setReq] = useState<ReqData | null>(null);
  const [token, setToken] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [use, setUse] = useState('clinical_record');
  const [picker, setPicker] = useState<Requirement | null>(null);
  const [slotCell, setSlotCell] = useState<AlbumCell | null>(null);
  const [slotPhotos, setSlotPhotos] = useState<any[]>([]);
  const [coverTitle, setCoverTitle] = useState('');
  const [coverSummary, setCoverSummary] = useState('');
  const [coverDirty, setCoverDirty] = useState(false);
  const [useFor, setUseFor] = useState<CasePhoto | null>(null);
  const [sel, setSel] = useState<SelectionData | null>(null);
  const [viewerAt, setViewerAt] = useState<number | null>(null);
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const albumIdRef = useRef<string | null>(null);
  albumIdRef.current = album?.id || null;
  const previewTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const previewSeq = useRef(0);
  useEffect(() => () => { if (previewTimer.current) clearTimeout(previewTimer.current); }, []);
  // Live preview — rebuild pages shortly after every tick / reorder (latest request wins)
  const onSel = useCallback((d: SelectionData) => {
    setSel(d);
    if (previewTimer.current) clearTimeout(previewTimer.current);
    previewTimer.current = setTimeout(() => {
      const aid = albumIdRef.current;
      const seq = ++previewSeq.current;
      if (aid) api.get<Pages>(`/procedures/${procedureId}/albums/${aid}/pages`).then((x) => { if (seq === previewSeq.current) setPages(x.data); }).catch(() => {});
    }, 500);
  }, [procedureId]);

  const loadAll = useCallback(async (a?: Album | null) => {
    if (previewTimer.current) clearTimeout(previewTimer.current);
    previewSeq.current += 1; // drop any in-flight live-preview refresh
    const [t, m] = await Promise.all([photoToken(), api.get<Meta>(`/procedures/${procedureId}/albums`).then((r) => r.data)]);
    setToken(t); setMeta(m);
    let cur = (a && m.albums.find((x) => x.id === a.id)) || a || m.albums[0];
    if (!cur && m.unlocked && m.can_edit) cur = (await api.post(`/procedures/${procedureId}/albums`, {})).data.album;
    if (!cur) return;
    setAlbum(cur);
    const [r, p] = await Promise.all([photoApi.requirements(procedureId, cur.id), api.get<Pages>(`/procedures/${procedureId}/albums/${cur.id}/pages`).then((x) => x.data)]);
    setReq(r); setPages(p);
    setCoverTitle(cur.cover?.title ?? p.cover_defaults.title);
    setCoverSummary(cur.cover?.summary ?? p.cover_defaults.summary);
    setCoverDirty(false);
  }, [procedureId]);

  useEffect(() => { loadAll().catch((e) => notify('Album', e?.response?.data?.detail || 'Could not open the case album')).finally(() => setLoading(false)); }, [loadAll]);

  const patch = async (body: Record<string, any>, tag = 'patch') => {
    if (!album) return;
    setBusy(tag);
    try { const a = (await api.patch(`/procedures/${procedureId}/albums/${album.id}`, body)).data.album as Album; await loadAll(a); }
    catch (e: any) { notify('Could not update', e?.response?.data?.detail || 'Try again'); }
    finally { setBusy(null); }
  };
  const goStep = (step: Album['step']) => patch({ step }, 'step');

  const choose = async (r: Requirement, photoId: string) => {
    if (!album) return;
    setBusy(r.key);
    try {
      const res = await photoApi.choose(procedureId, album.id, r.key, photoId);
      setPicker(null); setUseFor(null);
      await loadAll(album);
      if (res.now_missing?.length) notify('Photo moved', `${res.now_missing.join(', ')} ${res.now_missing.length === 1 ? 'is' : 'are'} now missing because that photograph was relabelled.`);
    } catch (e: any) { notify('Could not use this photo', e?.response?.data?.detail || 'Try again'); }
    finally { setBusy(null); }
  };
  const uploadInto = async (r: Requirement) => {
    if (!album) return;
    const picked = await pickPhotos(false);
    if (!picked.length) return;
    setBusy(r.key);
    try {
      const up = await uploadCasePhoto(procedureId, picked[0], { phase: r.phase, tab: r.tab, protocol_key: r.key });
      await photoApi.choose(procedureId, album.id, r.key, up.photo.id);
      setPicker(null);
      await loadAll(album);
    } catch (e: any) { notify('Upload failed', e?.response?.data?.detail || e?.message || 'Try again'); }
    finally { setBusy(null); }
  };
  const [reasonPick, setReasonPick] = useState(false);
  const notAvailable = async (r: Requirement, reason: string) => {
    if (!album) return;
    setBusy(r.key);
    try { await photoApi.notAvailable(procedureId, album.id, r.key, reason); setReasonPick(false); setPicker(null); await loadAll(album); }
    catch (e: any) { notify('Could not save', e?.response?.data?.detail || 'Try again'); }
    finally { setBusy(null); }
  };
  const undo = async (r: Requirement) => { if (!album) return; setBusy(r.key); try { await photoApi.undoReq(procedureId, album.id, r.key); setPicker(null); await loadAll(album); } finally { setBusy(null); } };
  const exclude = async (r: Requirement) => { if (!album) return; setBusy(r.key); try { await photoApi.excludeReq(procedureId, album.id, r.key); setPicker(null); await loadAll(album); } finally { setBusy(null); } };

  const approvalAction = async (action: 'submit' | 'approve' | 'return', note?: string) => {
    if (!album) return;
    setBusy(action);
    try {
      await api.post(`/procedures/${procedureId}/albums/${album.id}/${action}`, action === 'return' ? { note } : {});
      await loadAll(album);
    } catch (e: any) { notify('Not possible', e?.response?.data?.detail || 'Try again'); }
    finally { setBusy(null); }
  };
  const [returnNote, setReturnNote] = useState('');
  const [returning, setReturning] = useState(false);

  const exportAlbum = async (fmt: 'pdf' | 'png' | 'pptx') => {
    if (!album) return;
    setBusy(fmt);
    try {
      const url = `${BACKEND_URL}/api/procedures/${procedureId}/albums/${album.id}/export?fmt=${fmt}&intended_use=${use}`;
      const t = (await getToken('access_token')) || '';
      const ext = fmt === 'pdf' ? 'pdf' : fmt === 'pptx' ? 'pptx' : (pages && pages.page_count > 1 ? 'zip' : 'png');
      const fname = `case-album_${album.layout}_v${album.version}.${ext}`;
      if (Platform.OS === 'web') {
        const res = await fetch(url, { headers: { Authorization: `Bearer ${t}` } });
        if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error(j.detail || 'Export failed'); }
        const blobUrl = URL.createObjectURL(await res.blob());
        const a = document.createElement('a'); a.href = blobUrl; a.download = fname; a.click();
        setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
      } else {
        const r = await FileSystem.downloadAsync(url, `${FileSystem.cacheDirectory}${fname}`, { headers: { Authorization: `Bearer ${t}` } });
        if (r.status !== 200) throw new Error('Export refused — check consent for this intended use');
        if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(r.uri, { dialogTitle: 'Share case album' }); else await Share.share({ url: r.uri });
      }
    } catch (e: any) { notify('Export failed', e?.message || 'Could not export the album'); }
    finally { setBusy(null); }
  };

  const openSlotPicker = async (cell: AlbumCell) => {
    if (!meta?.can_edit) return;
    if (cell.type === 'placeholder') { setPicker(req?.requirements.find((r) => r.key === cell.protocol_key) || null); return; }
    const phase = cell.phase || 4;
    const sec = (await api.get(`/procedures/${procedureId}/photo-section`, { params: { phase } })).data;
    setSlotPhotos(sec.tabs.flatMap((t: any) => t.entries.filter((e: any) => e.type === 'photo').map((e: any) => e.photo)));
    setSlotCell(cell);
  };

  if (loading) return <SafeAreaView style={styles.root}><ActivityIndicator color={THEME.colors.pink} style={{ marginTop: 40 }} /></SafeAreaView>;
  const theme: Theme = pages?.theme?.[album?.backdrop || 'black'] || ALBUM_FALLBACK_COLORS;
  const pageW = Math.min(width, 760) - 32;
  const canEdit = !!meta?.can_edit;
  const opts = album?.options || {};
  const faceAllowed = !!pages?.consent?.identifiable_face_allowed;
  const step = album?.step || 'match_photos';
  const isSubmitter = !!album && album.approval.submitted_by === (user as any)?.id;
  const stage = album?.approval?.approval_stage || 'supervisor';
  const canApprove = album?.status === 'submitted' && !isSubmitter && (isIncharge || (stage === 'supervisor' && role === 'supervisor'));
  const everApproved = !!album?.approval?.approved_at;
  const submitLabel = isIncharge ? 'Approve album' : role === 'supervisor' ? term('Submit for In-charge approval') : album?.status === 'returned' ? 'Resubmit for approval' : 'Submit for approval';
  const stepIdx = STEPS.findIndex((s) => s.key === step);

  const renderReq = (r: Requirement) => (
    <TouchableOpacity accessibilityRole="button" key={r.key} style={styles.reqRow} onPress={() => { if (canEdit) { setReasonPick(false); setPicker(r); } }} testID={`req-${r.key}`}>
      {r.photo ? <Image source={{ uri: photoFileUrl(r.photo, procedureId, 'thumb', token) }} style={styles.reqThumb} resizeMode="cover" />
        : <View style={[styles.reqThumb, styles.reqMissing]}><Ionicons name={r.status === 'not_available' ? 'remove-circle-outline' : 'image-outline'} size={20} color={STATUS_COLOR[r.status]} /></View>}
      <View style={{ flex: 1 }}>
        <Text style={styles.reqLabel} numberOfLines={2}>{r.label} <Text style={{ color: r.required ? THEME.colors.danger : THEME.colors.textMuted, fontWeight: '800' }}>{r.required ? 'R' : 'O'}</Text></Text>
        <Text style={[styles.reqStatus, { color: STATUS_COLOR[r.status] }]}>{STATUS_LABEL[r.status]}{r.reason ? ` · ${r.reason}` : ''}</Text>
        {!!r.module && <Text style={styles.reqModule}>{r.module}</Text>}
      </View>
      {busy === r.key ? <ActivityIndicator size="small" color={THEME.colors.pink} /> : <Ionicons name="chevron-forward" size={18} color={THEME.colors.iconMuted} />}
    </TouchableOpacity>
  );

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back" onPress={() => router.back()} style={styles.backBtn} testID="album-back"><Ionicons name="arrow-back" size={24} color={THEME.colors.text} /></TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerKicker}>Phase 4 · Patient Photograph</Text>
          <Text accessibilityRole="header" style={styles.headerTitle}>{album?.name || 'Case album'}</Text>
        </View>
        {busy && <ActivityIndicator color={THEME.colors.pink} />}
      </View>

      {!meta?.unlocked ? (
        <View style={styles.lockedBox}><Ionicons name="lock-closed-outline" size={28} color={THEME.colors.textMuted} /><Text style={styles.lockedText}>The case album unlocks once Phase 4 is signed off.</Text></View>
      ) : !album || !req ? (
        <View style={styles.lockedBox}><Text style={styles.lockedText}>No album yet.</Text></View>
      ) : (
        <>
          <View style={styles.stepper} testID="album-stepper">
            {STEPS.map((s, i) => (
              <TouchableOpacity accessibilityRole="button" key={s.key} style={styles.stepItem} disabled={!canEdit || (i > 0 && !req.complete)} onPress={() => goStep(s.key)} testID={`step-${s.key}`}>
                <View style={[styles.stepDot, i <= stepIdx && styles.stepDotOn, i > 0 && !req.complete && styles.stepDotLocked]}><Text style={styles.stepNum}>{i + 1}</Text></View>
                <Text style={[styles.stepLabel, i === stepIdx && { color: THEME.colors.pink, fontWeight: '700' }]}>{s.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <Animated.ScrollView ref={scrollRef} contentContainerStyle={{ paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
            {step !== 'match_photos' && !req.complete && (
              <TouchableOpacity accessibilityRole="button" style={styles.warnBox} onPress={() => goStep('match_photos')} testID="incomplete-banner">
                <Ionicons name="alert-circle-outline" size={18} color={THEME.colors.warning} />
                <Text style={styles.warnText}>{req.required_total - req.ready} required photo(s) are missing since this album was set up — tap to match them.</Text>
              </TouchableOpacity>
            )}
            {step === 'match_photos' && (
              <View>
                <View style={styles.progressBox} testID="match-progress">
                  <Text style={styles.progressText}>{req.ready} of {req.required_total} required photos ready</Text>
                  <View style={styles.progressBar}><View style={[styles.progressFill, { width: `${req.required_total ? Math.round(100 * req.ready / req.required_total) : 100}%` }]} /></View>
                  <Text style={styles.progressHint}>Every required photo must be matched or marked not available before you choose a layout. Optional photos never block.</Text>
                </View>
                {[1, 2, 3, 4].map((ph) => {
                  const list = req.requirements.filter((r) => r.phase === ph);
                  const others = req.others[String(ph)] || [];
                  if (!list.length && !others.length) return null;
                  return (
                    <View key={ph} style={styles.phaseCard} testID={`match-phase-${ph}`}>
                      <Text style={styles.phaseTitle}>Phase {ph} <Text style={styles.phaseMeta}>· {list.filter((r) => r.required && ['matched', 'chosen', 'not_available'].includes(r.status)).length}/{list.filter((r) => r.required).length} required ready</Text></Text>
                      {req.tabs.map((t) => {
                        const rows = list.filter((r) => r.tab === t.key);
                        if (!rows.length) return null;
                        return <View key={t.key}><Text style={styles.tabHead}>{t.name}</Text>{rows.map(renderReq)}</View>;
                      })}
                      {others.length > 0 && (
                        <View>
                          <Text style={styles.tabHead}>Other photos in this phase</Text>
                          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingVertical: 6 }}>
                            {others.map((p) => (
                              <TouchableOpacity accessibilityRole="button" key={p.id} style={{ width: 104 }} onPress={() => canEdit && setUseFor(p)} testID={`other-photo-${p.id}`}>
                                <Image source={{ uri: photoFileUrl(p, procedureId, 'thumb', token) }} style={{ width: 104, height: 78, borderRadius: 8, backgroundColor: THEME.colors.surfaceMuted }} resizeMode="cover" />
                                <Text style={styles.otherLabel} numberOfLines={2}>{p.label_text || 'Unlabelled'}</Text>
                                <Text style={styles.useFor}>Use for…</Text>
                              </TouchableOpacity>
                            ))}
                          </ScrollView>
                        </View>
                      )}
                    </View>
                  );
                })}
                {req.complete && <AlbumPhotoSelect key={`${req.ready}-${req.requirements.filter((r) => r.photo).map((r) => r.photo!.id).join(',')}-${Object.values(req.others).flat().length}`} procedureId={procedureId} albumId={album.id} token={token} canEdit={canEdit} onChange={onSel} scrollableRef={scrollRef} onLabelled={() => loadAll(album).catch(() => {})} />}
                {req.complete && !!pages && (
                  <View testID="album-live-preview">
                    <Text style={styles.groupLabel}>Live preview · {meta.layouts.find((l) => l.key === album.layout)?.label || album.layout} · {pages.page_count} page{pages.page_count === 1 ? '' : 's'}</Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
                      {meta.layouts.map((l) => (
                        <TouchableOpacity accessibilityRole="button" key={l.key} style={[styles.chip, album.layout === l.key && styles.chipActive]} disabled={!canEdit || !!busy || album.layout === l.key} onPress={() => patch({ layout: l.key }, 'layout')} testID={`preview-layout-${l.key}`}>
                          <Text style={[styles.chipText, album.layout === l.key && styles.chipTextActive]}>{l.label}</Text>
                        </TouchableOpacity>
                      ))}
                      {busy === 'layout' && <ActivityIndicator size="small" color={THEME.colors.pink} />}
                    </ScrollView>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingHorizontal: 16, paddingBottom: 4 }}>
                      {pages.pages.map((p) => (
                        <TouchableOpacity accessibilityRole="button" key={p.index} onPress={() => setViewerAt(p.index - 1)} activeOpacity={0.8} testID={`preview-thumb-${p.index}`}>
                          <AlbumPage page={p} width={Math.min(200, width * 0.45)} theme={theme} token={token} />
                          <Text style={styles.pageNum}>Page {p.index}{p.index === 1 ? ' · Cover' : ''}</Text>
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                  </View>
                )}
                {canEdit && (
                  <TouchableOpacity accessibilityRole="button" style={[styles.primaryBtn, (!req.complete || !sel || sel.unlabelled_selected > 0 || !sel.selected) && { opacity: 0.45 }]} disabled={!req.complete || !sel || sel.unlabelled_selected > 0 || !sel.selected || !!busy} onPress={() => goStep('layout')} testID="next-layout">
                    <Text style={styles.primaryText}>Next: choose layout</Text>
                  </TouchableOpacity>
                )}
              </View>
            )}

            {step === 'layout' && (
              <View>
                <Text style={styles.groupLabel}>Layout (pages 2 onward)</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
                  {meta.layouts.map((l) => (
                    <TouchableOpacity accessibilityRole="button" key={l.key} style={[styles.chip, album.layout === l.key && styles.chipActive]} onPress={() => canEdit && patch({ layout: l.key })} testID={`layout-${l.key}`}>
                      <Text style={[styles.chipText, album.layout === l.key && styles.chipTextActive]}>{l.label}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
                {album.layout === 'timeline' && (
                  <View><Text style={styles.groupLabel}>Timeline tab</Text><View style={styles.chipWrap}>
                    {Object.entries(TAB_LABELS).map(([k, l]) => <TouchableOpacity accessibilityRole="button" key={k} style={[styles.chipSm, opts.timeline_tab === k && styles.chipActive]} onPress={() => canEdit && patch({ options: { timeline_tab: k } })}><Text style={[styles.chipText, opts.timeline_tab === k && styles.chipTextActive]}>{l}</Text></TouchableOpacity>)}
                  </View></View>
                )}
                <Text style={styles.groupLabel}>View for before / after and the cover</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
                  {Object.entries(meta.views).map(([k, l]) => <TouchableOpacity accessibilityRole="button" key={k} style={[styles.chip, opts.matched_view === k && styles.chipActive]} onPress={() => canEdit && patch({ options: { matched_view: k } })} testID={`view-${k}`}><Text style={[styles.chipText, opts.matched_view === k && styles.chipTextActive]}>{l}</Text></TouchableOpacity>)}
                </ScrollView>
                <Text style={styles.groupLabel}>Format</Text>
                <View style={styles.chipWrap}>{meta.formats.map((f) => <TouchableOpacity accessibilityRole="button" key={f.key} style={[styles.chipSm, album.format === f.key && styles.chipActive]} onPress={() => canEdit && patch({ format: f.key })} testID={`format-${f.key}`}><Text style={[styles.chipText, album.format === f.key && styles.chipTextActive]}>{f.label}</Text></TouchableOpacity>)}</View>
                <Text style={styles.groupLabel}>Backdrop</Text>
                <View style={styles.chipWrap}>{meta.backdrops.map((b) => <TouchableOpacity accessibilityRole="button" key={b} style={[styles.chipSm, album.backdrop === b && styles.chipActive]} onPress={() => canEdit && patch({ backdrop: b })} testID={`backdrop-${b}`}><View style={[styles.swatch, { backgroundColor: pages?.theme?.[b]?.bg || THEME.colors.black }]} /><Text style={[styles.chipText, album.backdrop === b && styles.chipTextActive]}>{b[0].toUpperCase() + b.slice(1)}</Text></TouchableOpacity>)}</View>
                <Text style={styles.groupLabel}>Options</Text>
                <View style={styles.optionsBox}>
                  {([['captions', 'Labels'], ['dates', 'Dates'], ['footer', 'Department footer']] as const).map(([k, l]) => (
                    <View key={k} style={styles.optRow}><Text style={styles.optLabel}>{l}</Text><Switch value={!!opts[k]} onValueChange={(v) => patch({ options: { [k]: v } })} disabled={!canEdit} testID={`opt-${k}`} /></View>
                  ))}
                  <View style={styles.optRow}>
                    <View style={{ flex: 1 }}><Text style={styles.optLabel}>Mask eyes on face photos</Text>{!faceAllowed && <Text style={styles.optHint}>Always on — consent does not allow an identifiable face</Text>}</View>
                    <Switch value={faceAllowed ? !!opts.mask_faces : true} onValueChange={(v) => patch({ options: { mask_faces: v } })} disabled={!canEdit || !faceAllowed} testID="opt-mask_faces" />
                  </View>
                </View>
                <Text style={styles.groupLabel}>Preview · cover and first pages</Text>
                <View style={{ paddingHorizontal: 16, gap: 14 }}>{pages?.pages.slice(0, 3).map((p) => <AlbumPage key={p.index} page={p} width={pageW} theme={theme} token={token} />)}</View>
                <View style={styles.exportRow}>
                  <TouchableOpacity accessibilityRole="button" style={styles.secondaryBtn} onPress={() => goStep('match_photos')} testID="back-photos"><Text style={styles.secondaryText}>Back to photos</Text></TouchableOpacity>
                  {canEdit && <TouchableOpacity accessibilityRole="button" style={[styles.primaryBtn, { flex: 1, marginTop: 0 }]} onPress={() => goStep('album')} disabled={!!busy} testID="create-album"><Text style={styles.primaryText}>Create album</Text></TouchableOpacity>}
                </View>
              </View>
            )}

            {step === 'album' && (
              <View>
                <Text style={styles.groupLabel}>Cover (page 1)</Text>
                <View style={styles.optionsBox}>
                  <Text style={styles.fieldLabel}>Title</Text>
                  <TextInput accessibilityLabel="Title" value={coverTitle} onChangeText={(t) => { setCoverTitle(t); setCoverDirty(true); }} style={styles.input} editable={canEdit} maxLength={80} testID="cover-title" />
                  <Text style={styles.fieldLabel}>Procedure (read-only)</Text>
                  <Text style={styles.readonly}>{pages?.pages[0]?.header.sub}</Text>
                  <Text style={styles.fieldLabel}>Case summary ({coverSummary.length}/1200)</Text>
                  <TextInput value={coverSummary} onChangeText={(t) => { setCoverSummary(t.slice(0, 1200)); setCoverDirty(true); }} style={[styles.input, { minHeight: 110, textAlignVertical: 'top' }]} multiline editable={canEdit} testID="cover-summary" />
                  <View style={styles.optRow}><Text style={styles.optLabel}>Key details table</Text><Switch value={album.cover?.show_details !== false} onValueChange={(v) => patch({ cover: { show_details: v } })} disabled={!canEdit} testID="cover-details" /></View>
                  {canEdit && (
                    <View style={{ flexDirection: 'row', gap: 8, paddingBottom: 12 }}>
                      <TouchableOpacity accessibilityRole="button" style={styles.secondaryBtn} onPress={() => patch({ cover: { title: null, summary: null } })} testID="cover-restore"><Text style={styles.secondaryText}>Restore the draft</Text></TouchableOpacity>
                      <TouchableOpacity accessibilityRole="button" style={[styles.primaryBtn, { flex: 1, marginTop: 0 }, !coverDirty && { opacity: 0.5 }]} disabled={!coverDirty || !!busy} onPress={() => patch({ cover: { title: coverTitle, summary: coverSummary } })} testID="cover-save"><Text style={styles.primaryText}>Save cover</Text></TouchableOpacity>
                    </View>
                  )}
                </View>
                <View style={styles.exportRow}>
                  <TouchableOpacity accessibilityRole="button" style={styles.secondaryBtn} onPress={() => goStep('match_photos')} testID="change-photos"><Text style={styles.secondaryText}>Change photos</Text></TouchableOpacity>
                  <TouchableOpacity accessibilityRole="button" style={styles.secondaryBtn} onPress={() => goStep('layout')} testID="change-layout"><Text style={styles.secondaryText}>Change layout</Text></TouchableOpacity>
                </View>
                <Text style={styles.groupLabel}>Pages · {pages?.page_count || 0}</Text>
                <View style={{ paddingHorizontal: 16, gap: 14 }}>
                  {pages?.pages.map((p) => <View key={p.index}><Text style={styles.pageNum}>Page {p.index}{p.index === 1 ? ' · Cover' : ''}</Text><AlbumPage page={p} width={pageW} theme={theme} token={token} onCellPress={canEdit ? openSlotPicker : undefined} /></View>)}
                </View>
                <Text style={styles.groupLabel}>Approval</Text>
                <View style={[styles.optionsBox, { paddingVertical: 12 }]} testID="approval-panel">
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <View style={[styles.statusDot, { backgroundColor: STATUS_TINT[album.status] }]} />
                    <Text style={[styles.statusText, { color: STATUS_TINT[album.status] }]} testID="album-status">{STATUS_TEXT[album.status]}</Text>
                  </View>
                  {album.status === 'submitted' && <Text style={styles.optHint} testID="album-stage">Submitted by {album.approval.submitted_by_name} · {fmtDate(album.approval.submitted_at)} · {stage === 'supervisor' ? term('waiting for the supervisor') : tt`${album.approval.supervisor_approved_by_name ? tt`supervisor ${album.approval.supervisor_approved_by_name} approved · ` : ''}waiting for the Implant In-charge`}</Text>}
                  {everApproved && <Text style={styles.optHint}>Approved by {album.approval.approved_by_name} · {fmtDate(album.approval.approved_at)} · version {album.approval.approved_version}. You can keep editing and regenerating — changes don't need approval again.</Text>}
                  {album.status === 'returned' && !!album.approval.return_note && <Text style={styles.returnNote} testID="return-note">“{album.approval.return_note}” — {album.approval.returned_by_name}</Text>}
                  {canEdit && !everApproved && (album.status === 'draft' || album.status === 'returned') && (
                    <TouchableOpacity accessibilityRole="button" style={[styles.primaryBtn, { marginHorizontal: 0 }, (!req.complete || !!busy) && { opacity: 0.5 }]} disabled={!req.complete || !!busy} onPress={() => approvalAction('submit')} testID="album-submit">
                      <Text style={styles.primaryText}>{submitLabel}</Text>
                    </TouchableOpacity>
                  )}
                  {album.status === 'submitted' && isSubmitter && <Text style={styles.optHint}>{term("You submitted this album — it will be approved or returned by faculty.")}</Text>}
                  {canApprove && (
                    <View style={{ gap: 8, marginTop: 8 }}>
                      {returning ? (
                        <View style={{ gap: 8 }}>
                          <TextInput accessibilityLabel="What should change? (required)" value={returnNote} onChangeText={setReturnNote} placeholder="What should change? (required)" placeholderTextColor={THEME.colors.placeholder} style={styles.input} maxLength={600} testID="return-note-input" />
                          <View style={{ flexDirection: 'row', gap: 8 }}>
                            <TouchableOpacity accessibilityRole="button" style={[styles.secondaryBtn, { flex: 1 }]} onPress={() => setReturning(false)}><Text style={styles.secondaryText}>Cancel</Text></TouchableOpacity>
                            <TouchableOpacity accessibilityRole="button" style={[styles.exportBtn, { backgroundColor: THEME.colors.danger }, returnNote.trim().length < 3 && { opacity: 0.5 }]} disabled={returnNote.trim().length < 3 || !!busy} onPress={() => { approvalAction('return', returnNote.trim()); setReturning(false); setReturnNote(''); }} testID="album-return-confirm"><Text style={styles.exportText}>Return</Text></TouchableOpacity>
                          </View>
                        </View>
                      ) : (
                        <View style={{ flexDirection: 'row', gap: 8 }}>
                          <TouchableOpacity accessibilityRole="button" style={[styles.secondaryBtn, { flex: 1 }]} onPress={() => setReturning(true)} testID="album-return"><Text style={[styles.secondaryText, { color: THEME.colors.danger }]}>Return with note</Text></TouchableOpacity>
                          <TouchableOpacity accessibilityRole="button" style={[styles.exportBtn, { backgroundColor: THEME.colors.success }, !!busy && { opacity: 0.6 }]} disabled={!!busy} onPress={() => approvalAction('approve')} testID="album-approve"><Text style={styles.exportText}>{stage === 'supervisor' && !isIncharge ? term('Approve (to In-charge)') : 'Approve'}</Text></TouchableOpacity>
                        </View>
                      )}
                    </View>
                  )}
                </View>
                <Text style={styles.groupLabel}>Export</Text>
                <Text style={styles.exportHint}>Exports are available at any time. Intended use — exports are allowed only for uses the patient consented to.</Text>
                <View style={styles.chipWrap}>
                  {Object.entries(USE_LABELS).map(([k, l]) => {
                    const allowed = pages?.allowed_uses?.includes(k);
                    return (
                      <TouchableOpacity accessibilityRole="button" key={k} style={[styles.chipSm, use === k && styles.chipActive, !allowed && { opacity: 0.45 }]} onPress={() => allowed ? setUse(k) : notify('Not consented', `The patient has not consented to ${l.toLowerCase()} use.`)} testID={`use-${k}`}>
                        <Ionicons name={allowed ? 'checkmark-circle' : 'close-circle'} size={14} color={use === k ? THEME.colors.textInverse : allowed ? THEME.colors.success : THEME.colors.danger} /><Text style={[styles.chipText, use === k && styles.chipTextActive]}>{l}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
                <View style={styles.exportRow}>
                  <TouchableOpacity accessibilityRole="button" style={[styles.exportBtn, !!busy && { opacity: 0.5 }]} onPress={() => exportAlbum('pdf')} disabled={!!busy} testID="export-pdf">{busy === 'pdf' ? <ActivityIndicator color={THEME.colors.textInverse} size="small" /> : <Ionicons name="document-outline" size={18} color={THEME.colors.textInverse} />}<Text style={styles.exportText}>Export PDF</Text></TouchableOpacity>
                  <TouchableOpacity accessibilityRole="button" style={[styles.exportBtn, { backgroundColor: THEME.colors.primary }, !!busy && { opacity: 0.5 }]} onPress={() => exportAlbum('png')} disabled={!!busy} testID="export-png">{busy === 'png' ? <ActivityIndicator color={THEME.colors.textInverse} size="small" /> : <Ionicons name="image-outline" size={18} color={THEME.colors.textInverse} />}<Text style={styles.exportText}>Export PNG{pages && pages.page_count > 1 ? ' (ZIP)' : ''}</Text></TouchableOpacity>
                </View>
                <View style={styles.exportRow}>
                  <TouchableOpacity accessibilityRole="button" style={[styles.exportBtn, { backgroundColor: THEME.colors.purple }, !!busy && { opacity: 0.5 }]} onPress={() => exportAlbum('pptx')} disabled={!!busy} testID="export-pptx">{busy === 'pptx' ? <ActivityIndicator color={THEME.colors.textInverse} size="small" /> : <Ionicons name="easel-outline" size={18} color={THEME.colors.textInverse} />}<Text style={styles.exportText}>Export PowerPoint (PPTX)</Text></TouchableOpacity>
                </View>
                <Text style={styles.versionText}>Version {album.version}{album.status === 'approved' ? ' · approved' : ''}</Text>
              </View>
            )}
          </Animated.ScrollView>
          <AlbumPageViewer
            visible={viewerAt !== null} pages={pages?.pages || null} startIndex={viewerAt ?? 0} theme={theme} token={token}
            title={meta.layouts.find((l) => l.key === album.layout)?.label || 'Album preview'} onClose={() => setViewerAt(null)}
          />
        </>
      )}

      {/* S7a-1 requirement picker */}
      <Modal visible={!!picker} transparent animationType="slide" onRequestClose={() => setPicker(null)}>
<ToastHost />
        <View style={styles.backdrop}>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Dismiss" style={{ flex: 1 }} onPress={() => setPicker(null)} activeOpacity={1} />
          {picker && req && (
            <View style={styles.sheet} testID="requirement-picker">
              <Text style={styles.sheetTitle}>{picker.label}</Text>
              <Text style={styles.optHint}>Phase {picker.phase} · {req.tabs.find((t) => t.key === picker.tab)?.name} · {picker.required ? 'Required' : 'Optional'}{picker.capture_hint ? ` · ${picker.capture_hint}` : ''}</Text>
              <Text style={[styles.reqStatus, { color: STATUS_COLOR[picker.status], marginTop: 6 }]}>{STATUS_LABEL[picker.status]}{picker.reason ? ` · ${picker.reason}` : ''}</Text>
              <Text style={styles.tabHead}>Photos uploaded in Phase {picker.phase} (any tab)</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingVertical: 8 }}>
                {(req.requirements.filter((r) => r.phase === picker.phase && r.photo).map((r) => r.photo!) as CasePhoto[]).concat(req.others[String(picker.phase)] || []).filter((p) => !p.mirror).map((p) => (
                  <TouchableOpacity accessibilityRole="button" key={p.id} style={{ width: 110 }} onPress={() => choose(picker, p.id)} testID={`pick-photo-${p.id}`}>
                    <Image source={{ uri: photoFileUrl(p, procedureId, 'thumb', token) }} style={{ width: 110, height: 82, borderRadius: 8, backgroundColor: THEME.colors.surfaceMuted, borderWidth: picker.photo?.id === p.id ? 3 : 0, borderColor: THEME.colors.pink }} resizeMode="cover" />
                    <Text style={styles.otherLabel} numberOfLines={2}>{p.label_text || 'Unlabelled'}</Text>
                    {!!p.label_text && p.label_text !== picker.label && <Text style={styles.relabel}>will be relabelled</Text>}
                  </TouchableOpacity>
                ))}
              </ScrollView>
              {reasonPick && (
                <View style={styles.reasonBox} testID="reason-list">
                  <Text style={styles.tabHead}>Why is this photograph not available?</Text>
                  {req.reasons.map((x) => (
                    <TouchableOpacity accessibilityRole="button" key={x} style={styles.reasonBtn} onPress={() => notAvailable(picker, x)} disabled={!!busy} testID={`reason-${x.replace(/\W+/g, '-').toLowerCase()}`}>
                      <Ionicons name="radio-button-off" size={16} color={THEME.colors.brown} /><Text style={styles.reasonText}>{x}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
              <View style={{ gap: 8 }}>
                <TouchableOpacity accessibilityRole="button" style={styles.primaryBtn} onPress={() => uploadInto(picker)} disabled={!!busy} testID="picker-upload"><Text style={styles.primaryText}>Upload a new photo for this</Text></TouchableOpacity>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {picker.required && picker.status !== 'not_available' && <TouchableOpacity accessibilityRole="button" style={[styles.secondaryBtn, { flex: 1 }]} onPress={() => setReasonPick(!reasonPick)} testID="picker-not-available"><Text style={styles.secondaryText}>Not available</Text></TouchableOpacity>}
                  {!picker.required && picker.status !== 'excluded' && <TouchableOpacity accessibilityRole="button" style={[styles.secondaryBtn, { flex: 1 }]} onPress={() => exclude(picker)} testID="picker-exclude"><Text style={styles.secondaryText}>Leave out</Text></TouchableOpacity>}
                  {(picker.status === 'not_available' || picker.status === 'excluded' || picker.status === 'chosen') && <TouchableOpacity accessibilityRole="button" style={[styles.secondaryBtn, { flex: 1 }]} onPress={() => undo(picker)} testID="picker-undo"><Text style={styles.secondaryText}>Undo</Text></TouchableOpacity>}
                  <TouchableOpacity accessibilityRole="button" style={[styles.secondaryBtn, { flex: 1 }]} onPress={() => setPicker(null)} testID="picker-close"><Text style={styles.secondaryText}>Close</Text></TouchableOpacity>
                </View>
              </View>
            </View>
          )}
        </View>
      </Modal>

      {/* "Use for…" picker for other photos */}
      <Modal visible={!!useFor} transparent animationType="slide" onRequestClose={() => setUseFor(null)}>
<ToastHost />
        <View style={styles.backdrop}>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Dismiss" style={{ flex: 1 }} onPress={() => setUseFor(null)} activeOpacity={1} />
          {useFor && req && (
            <View style={styles.sheet} testID="use-for-picker">
              <Text style={styles.sheetTitle}>Use "{useFor.label_text || 'this photo'}" for…</Text>
              <ScrollView style={{ maxHeight: 360 }}>
                {req.requirements.filter((r) => r.phase === useFor.phase).sort((a, b) => Number(b.status === 'missing') - Number(a.status === 'missing')).map((r) => (
                  <TouchableOpacity accessibilityRole="button" key={r.key} style={styles.reqRow} onPress={() => choose(r, useFor.id)} testID={`usefor-${r.key}`}>
                    <View style={{ flex: 1 }}><Text style={styles.reqLabel}>{r.label}</Text><Text style={[styles.reqStatus, { color: STATUS_COLOR[r.status] }]}>{STATUS_LABEL[r.status]}</Text></View>
                    <Ionicons name="chevron-forward" size={18} color={THEME.colors.iconMuted} />
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          )}
        </View>
      </Modal>

      <Modal visible={!!slotCell} transparent animationType="slide" onRequestClose={() => setSlotCell(null)}>
<ToastHost />
        <View style={styles.backdrop}>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Dismiss" style={{ flex: 1 }} onPress={() => setSlotCell(null)} activeOpacity={1} />
          <View style={styles.sheet} testID="slot-picker">
            <Text style={styles.sheetTitle}>Choose a photograph for this slot</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingVertical: 12 }}>
              {slotPhotos.map((p) => (
                <TouchableOpacity accessibilityRole="button" key={p.id} onPress={() => { patch({ slot_overrides: { [slotCell!.slot_key]: p.id } }); setSlotCell(null); }} style={{ width: 110 }} testID={`slot-photo-${p.id}`}>
                  <Image source={{ uri: photoFileUrl(p, procedureId, 'thumb', token) }} style={{ width: 110, height: 82, borderRadius: 8, backgroundColor: THEME.colors.surfaceMuted }} resizeMode="cover" />
                  <Text style={styles.otherLabel} numberOfLines={2}>{p.label_text || 'Unlabelled'}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
            <TouchableOpacity accessibilityRole="button" style={styles.clearBtn} onPress={() => { patch({ slot_overrides: { [slotCell!.slot_key]: null } }); setSlotCell(null); }} testID="slot-clear"><Text style={styles.clearText}>Use automatic fill</Text></TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: THEME.colors.background },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, paddingVertical: 8, backgroundColor: THEME.colors.surface, borderBottomWidth: 1, borderBottomColor: THEME.colors.border },
  backBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  headerKicker: { fontSize: 12, color: THEME.colors.pink, fontWeight: '700', letterSpacing: 0.4 },
  headerTitle: { fontSize: 17, fontWeight: '700', color: THEME.colors.text },
  lockedBox: { alignItems: 'center', padding: 32, gap: 10 },
  lockedText: { color: THEME.colors.textSecondary, fontSize: 14, textAlign: 'center' },
  stepper: { flexDirection: 'row', backgroundColor: THEME.colors.surface, paddingVertical: 10, paddingHorizontal: 8, borderBottomWidth: 1, borderBottomColor: THEME.colors.border },
  stepItem: { flex: 1, alignItems: 'center', gap: 4, minHeight: 48 },
  stepDot: { width: 26, height: 26, borderRadius: 13, backgroundColor: THEME.colors.borderStrong, alignItems: 'center', justifyContent: 'center' },
  stepDotOn: { backgroundColor: THEME.colors.pink },
  stepDotLocked: { opacity: 0.5 },
  stepNum: { color: THEME.colors.textInverse, fontWeight: '700', fontSize: 12 },
  stepLabel: { fontSize: 12, color: THEME.colors.textMuted, fontWeight: '600' },
  progressBox: { margin: 16, backgroundColor: THEME.colors.surface, borderRadius: 12, padding: 14, borderWidth: 1, borderColor: THEME.colors.border },
  progressText: { fontSize: 15, fontWeight: '700', color: THEME.colors.text },
  progressBar: { height: 8, borderRadius: 4, backgroundColor: THEME.colors.surfaceMuted, marginTop: 8, overflow: 'hidden' },
  progressFill: { height: 8, backgroundColor: THEME.colors.pink },
  progressHint: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 8 },
  warnBox: { flexDirection: 'row', alignItems: 'center', gap: 8, margin: 16, marginBottom: 0, backgroundColor: THEME.colors.warningLight, borderRadius: 10, padding: 12, minHeight: 44 },
  warnText: { flex: 1, fontSize: 12, color: THEME.colors.warning, fontWeight: '600' },
  phaseCard: { marginHorizontal: 16, marginBottom: 12, backgroundColor: THEME.colors.surface, borderRadius: 12, padding: 12, borderWidth: 1, borderColor: THEME.colors.border },
  phaseTitle: { fontSize: 15, fontWeight: '700', color: THEME.colors.text },
  phaseMeta: { fontSize: 12, color: THEME.colors.textMuted, fontWeight: '600' },
  tabHead: { fontSize: 12, fontWeight: '700', color: THEME.colors.textSecondary, marginTop: 10, marginBottom: 4 },
  reqRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: THEME.colors.borderLight, minHeight: 56 },
  reqThumb: { width: 56, height: 44, borderRadius: 6, backgroundColor: THEME.colors.surfaceMuted },
  reqMissing: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderStyle: 'dashed', borderColor: THEME.colors.borderStrong, backgroundColor: THEME.colors.surfaceSubtle },
  reqLabel: { fontSize: 13, fontWeight: '600', color: THEME.colors.text },
  reqStatus: { fontSize: 12, fontWeight: '700', marginTop: 2 },
  reqModule: { fontSize: 12, color: THEME.colors.textMuted },
  otherLabel: { fontSize: 12, color: THEME.colors.text, marginTop: 4 },
  useFor: { fontSize: 12, color: THEME.colors.primary, fontWeight: '700' },
  relabel: { fontSize: 12, color: THEME.colors.warning, fontWeight: '600' },
  reasonBox: { backgroundColor: THEME.colors.goldLight, borderRadius: 10, padding: 10, marginBottom: 8 },
  reasonBtn: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10, minHeight: 44 },
  reasonText: { fontSize: 13, color: THEME.colors.brown, fontWeight: '600' },
  groupLabel: { fontSize: 12, fontWeight: '700', color: THEME.colors.textSecondary, marginTop: 14, marginBottom: 6, paddingHorizontal: 16, letterSpacing: 0.3 },
  chipRow: { paddingHorizontal: 16, gap: 8 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16 },
  chip: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 18, backgroundColor: THEME.colors.surface, borderWidth: 1, borderColor: THEME.colors.border, minHeight: 44, justifyContent: 'center' },
  chipSm: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16, backgroundColor: THEME.colors.surface, borderWidth: 1, borderColor: THEME.colors.border, minHeight: 36 },
  chipActive: { backgroundColor: THEME.colors.pink, borderColor: THEME.colors.pink },
  chipText: { fontSize: 12, fontWeight: '600', color: THEME.colors.textSecondary },
  chipTextActive: { color: THEME.colors.textInverse },
  swatch: { width: 14, height: 14, borderRadius: 7, borderWidth: 1, borderColor: THEME.colors.borderStrong },
  optionsBox: { marginHorizontal: 16, backgroundColor: THEME.colors.surface, borderRadius: 12, paddingHorizontal: 14, borderWidth: 1, borderColor: THEME.colors.border },
  optRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8, minHeight: 48, gap: 8 },
  optLabel: { fontSize: 14, color: THEME.colors.text, fontWeight: '600' },
  optHint: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 2 },
  fieldLabel: { fontSize: 12, fontWeight: '700', color: THEME.colors.textSecondary, marginTop: 12, marginBottom: 4 },
  input: { borderWidth: 1, borderColor: THEME.colors.borderStrong, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, color: THEME.colors.text, minHeight: 44 },
  readonly: { fontSize: 13, color: THEME.colors.textMuted },
  pageNum: { fontSize: 12, color: THEME.colors.textMuted, fontWeight: '700', marginBottom: 4 },
  exportHint: { fontSize: 12, color: THEME.colors.textMuted, paddingHorizontal: 16, marginBottom: 8 },
  exportRow: { flexDirection: 'row', gap: 10, paddingHorizontal: 16, marginTop: 12 },
  exportBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: THEME.colors.pink, borderRadius: 12, paddingVertical: 14, minHeight: 48 },
  exportText: { color: THEME.colors.textInverse, fontWeight: '700', fontSize: 14 },
  primaryBtn: { backgroundColor: THEME.colors.pink, borderRadius: 12, paddingVertical: 14, alignItems: 'center', marginTop: 8, marginHorizontal: 16, minHeight: 48, justifyContent: 'center' },
  primaryText: { color: THEME.colors.textInverse, fontWeight: '700', fontSize: 15 },
  secondaryBtn: { borderWidth: 1, borderColor: THEME.colors.borderStrong, borderRadius: 10, paddingVertical: 12, paddingHorizontal: 14, alignItems: 'center', minHeight: 44, justifyContent: 'center', backgroundColor: THEME.colors.surface },
  secondaryText: { color: THEME.colors.textSecondary, fontWeight: '600' },
  versionText: { fontSize: 12, color: THEME.colors.textMuted, textAlign: 'center', marginTop: 12, paddingHorizontal: 16 },
  statusDot: { width: 10, height: 10, borderRadius: 5 },
  statusText: { fontSize: 14, fontWeight: '700' },
  returnNote: { fontSize: 13, color: THEME.colors.dangerDark, marginTop: 6, fontStyle: 'italic' },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: THEME.colors.surface, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 16, paddingBottom: 28, maxHeight: '85%' },
  sheetTitle: { fontSize: 16, fontWeight: '700', color: THEME.colors.text },
  clearBtn: { alignItems: 'center', paddingVertical: 12, minHeight: 44, justifyContent: 'center' },
  clearText: { color: THEME.colors.primary, fontWeight: '600' },
});
