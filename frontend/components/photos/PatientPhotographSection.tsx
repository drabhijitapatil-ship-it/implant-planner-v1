import { THEME } from '@/constants/theme';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, Image, ActivityIndicator, ScrollView, TextInput, Modal, useWindowDimensions } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import api from '../../utils/api';
import {
  CasePhoto, CaseOptions, SectionData, SectionEntry, SectionTab, TabKey, photoApi, photoToken, photoFileUrl, editSignature, fmtDate,
  pickPhotos, uploadCasePhoto, subscribePhotoChanges, notifyPhotoChanges,
} from '../../utils/casePhotos';
import PhotoLabelSheet from './PhotoLabelSheet';
import PhotoViewerModal from './PhotoViewerModal';
import PhotoConsentModal from './PhotoConsentModal';
import { notify } from '../../utils/toast';
import ToastHost from '../ToastHost';

interface Props {
  procedureId: string;
  phase: number;
  /** Phase 4 only — render the Case album card below the tabs. */
  showAlbumCard?: boolean;
  onChanged?: () => void;
  /** Rendered inside a phase form (no outer horizontal margin). */
  embedded?: boolean;
  /** Start expanded (phase forms); the case page starts collapsed. */
  initiallyOpen?: boolean;
}

const PHASE_COLORS: Record<number, string> = { 1: '#F57C00', 2: '#0D47A1', 3: '#2E7D32', 4: '#AD1457', 5: '#6A1B9A' };

/** S1–S5, S13 — "Patient Photograph" section rendered inside each phase block of the case screen. */
export default function PatientPhotographSection({ procedureId, phase, showAlbumCard, onChanged, embedded, initiallyOpen }: Props) {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const [data, setData] = useState<SectionData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [token, setToken] = useState('');
  const [activeTab, setActiveTab] = useState<TabKey>('occ');
  const [visitId, setVisitId] = useState<string | null>(null);
  const [uploading, setUploading] = useState<string | null>(null);
  const [sheetPhoto, setSheetPhoto] = useState<CasePhoto | null>(null);
  const [viewerPhoto, setViewerPhoto] = useState<CasePhoto | null>(null);
  const [consentOpen, setConsentOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameText, setRenameText] = useState('');
  const queue = useRef<CasePhoto[]>([]);
  const [queueInfo, setQueueInfo] = useState<{ index: number; total: number } | null>(null);
  const [albumInfo, setAlbumInfo] = useState<{ unlocked: boolean; count: number } | null>(null);
  const [open, setOpen] = useState(!!initiallyOpen);
  const [brokenIds, setBrokenIds] = useState<Set<string>>(new Set());
  // Sheet → viewer hand-off: native can't stack two Modals, so the label
  // sheet closes while the viewer is open and reopens afterwards.
  const reopenSheet = useRef<CasePhoto | null>(null);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [t, d] = await Promise.all([photoToken(), photoApi.section(procedureId, phase, visitId)]);
      setBrokenIds(new Set());
      setToken(t);
      setData(d);
      if (d.visit_id && d.visit_id !== visitId) setVisitId(d.visit_id);
      setError(null);
      if (showAlbumCard) {
        try {
          const a = (await api.get(`/procedures/${procedureId}/albums`)).data;
          setAlbumInfo({ unlocked: a.unlocked, count: a.albums.length });
        } catch { /* album card is secondary */ }
      }
    } catch (e: any) {
      setError(e?.response?.data?.detail || 'Could not load photographs');
    } finally {
      setLoading(false);
    }
  }, [procedureId, phase, visitId, showAlbumCard]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => subscribePhotoChanges(() => load(true)), [load]);

  if (loading && !data) {
    return <View style={styles.wrap}><ActivityIndicator color={PHASE_COLORS[phase]} /></View>;
  }
  if (error || !data) {
    return (
      <View style={styles.wrap} testID={`photo-section-p${phase}-error`}>
        <Text style={styles.title}>Patient Photograph</Text>
        <Text style={styles.errorText}>{error}</Text>
        <TouchableOpacity accessibilityRole="button" onPress={() => load()} style={styles.retry}><Text style={styles.retryText}>Retry</Text></TouchableOpacity>
      </View>
    );
  }
  if (phase > data.phase_reached) return null;

  const tab: SectionTab = data.tabs.find((t) => t.key === activeTab) || data.tabs[0];
  const canEdit = data.can_edit;
  const color = PHASE_COLORS[phase];
  const totalPhotos = data.tabs.reduce((n, t) => n + (t.photo_count || 0), 0);
  const tileW = Math.floor((Math.min(width, 760) - 86) / 2);

  const nextSuggestedKey = (t: SectionTab, used: Set<string>) => {
    const present = new Set(t.entries.filter((e) => e.type === 'photo').map((e) => e.photo?.protocol_key).filter(Boolean) as string[]);
    const next = t.labels.find((l) => !present.has(l.key) && !used.has(l.key));
    return next?.key || null;
  };

  const runQueue = () => {
    const next = queue.current.shift();
    if (!next) { setQueueInfo(null); setSheetPhoto(null); return; }
    setQueueInfo((q) => (q ? { index: q.total - queue.current.length, total: q.total } : null));
    setSheetPhoto(next);
  };

  const addPhotos = async (preset?: { protocol_key?: string; label?: string }) => {
    if (!canEdit) return;
    if (phase === 5 && !visitId) return notify('Choose a recall visit', 'Phase 5 photographs belong to a recall visit. Submit a follow-up appointment first.');
    const picked = await pickPhotos(!preset);
    if (!picked.length) return;
    setUploading(preset?.protocol_key || 'multi');
    const uploaded: CasePhoto[] = [];
    const used = new Set<string>();
    try {
      for (const img of picked) {
        const key = preset?.protocol_key || nextSuggestedKey(tab, used);
        if (key) used.add(key);
        const res = await uploadCasePhoto(procedureId, img, { phase, tab: tab.key, protocol_key: key, recall_visit_id: visitId, source: img.source || 'device_gallery' });
        uploaded.push(res.photo);
        if (res.duplicate_of) notify('Possible duplicate', 'An identical photograph already exists in this case.');
      }
    } catch (e: any) {
      notify('Upload failed', e?.response?.data?.detail || e?.message || 'Could not upload photograph');
    } finally {
      setUploading(null);
    }
    await load(true);
    onChanged?.();
    if (!preset && uploaded.length) {
      queue.current = uploaded.slice(1);
      setQueueInfo({ index: 1, total: uploaded.length });
      setSheetPhoto(uploaded[0]);
    }
  };

  const onSaved = async () => {
    await load(true);
    onChanged?.();
    if (queueInfo) runQueue(); else setSheetPhoto(null);
  };

  const onViewerSaved = (p: CasePhoto) => {
    setViewerPhoto(p);
    if (reopenSheet.current?.id === p.id) reopenSheet.current = p;
    load(true);
    onChanged?.();
  };
  const openViewerFromSheet = (p: CasePhoto) => {
    reopenSheet.current = p;
    setSheetPhoto(null);
    setTimeout(() => setViewerPhoto(p), 350);
  };
  const closeViewer = () => {
    setViewerPhoto(null);
    const back = reopenSheet.current;
    reopenSheet.current = null;
    if (back) setTimeout(() => setSheetPhoto(back), 350);
  };

  const moveTab = async (dir: -1 | 1) => {
    const order = data!.tabs.map((t) => t.key);
    const i = order.indexOf(tab.key); const j = i + dir;
    if (j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    try { await photoApi.reorderTabs(order); notifyPhotoChanges(); } catch (e: any) { notify('Could not reorder', e?.response?.data?.detail || 'Try again'); }
  };
  const setOption = async (patch: Partial<CaseOptions>) => {
    try { await photoApi.setOptions(procedureId, patch); notifyPhotoChanges(); } catch (e: any) { notify('Could not save', e?.response?.data?.detail || 'Try again'); }
  };
  const saveRename = async (reset = false) => {
    try {
      if (reset) await photoApi.resetTabs(); else await photoApi.renameTab(tab.key, renameText.trim());
      setRenameOpen(false);
      notifyPhotoChanges();
    } catch (e: any) {
      notify('Could not rename', e?.response?.data?.detail || 'Try again');
    }
  };

  const consent = data.consent;
  const consentLine = consent
    ? ['Clinical record', consent.scope_teaching && 'Teaching', consent.scope_publication && 'Publication', consent.scope_social_media && 'Social media'].filter(Boolean).join(' · ')
    : 'Not recorded — exports limited to clinical record';

  return (
    <>
    <View style={[styles.wrap, { borderLeftColor: color }, embedded && styles.embedded]} testID={`photo-section-p${phase}`}>
      {/* S1 header — tap to expand / collapse */}
      <TouchableOpacity style={styles.titleRow} onPress={() => setOpen((o) => !o)} testID={`photo-section-toggle-p${phase}`} accessibilityRole="button">
        <Ionicons name="images-outline" size={20} color={color} />
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color }]}>{data.section_title}</Text>
          <Text style={styles.headerMeta}>
            {totalPhotos} photo{totalPhotos === 1 ? '' : 's'}{data.missing_count > 0 ? ` · ${data.missing_count} missing` : ''}
          </Text>
        </View>
        <View style={[styles.phasePill, { backgroundColor: color }]}><Text style={styles.phasePillText}>Phase {phase}</Text></View>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={20} color={THEME.colors.textMuted} />
      </TouchableOpacity>
      {open && (<>
      {data.missing_count > 0 && (
        <Text style={styles.missingSummary} testID={`photo-section-p${phase}-missing`}>{data.missing_count} required photograph{data.missing_count === 1 ? '' : 's'} missing in this phase</Text>
      )}
      <TouchableOpacity accessibilityRole="button" style={styles.consentRow} onPress={() => setConsentOpen(true)} testID={`photo-consent-row-p${phase}`}>
        <Ionicons name={consent ? 'shield-checkmark-outline' : 'shield-outline'} size={16} color={consent ? THEME.colors.success : THEME.colors.warning} />
        <Text style={styles.consentText} numberOfLines={2}><Text style={{ fontWeight: '700' }}>Photo consent: </Text>{consentLine}</Text>
        <Text style={styles.consentEdit}>{canEdit ? 'Edit' : 'View'}</Text>
      </TouchableOpacity>

      {phase === 1 && (
        <View style={styles.optionsRow} testID="photo-case-options">
          <Text style={styles.optionsText} numberOfLines={2}>
            <Text style={{ fontWeight: '700' }}>Protocol: </Text>{data.procedure_type || 'Implant case'}
            {Object.keys(data.tooth_names).length ? ` · ${Object.entries(data.tooth_names).map(([t, n]) => `${t} (${n})`).join(', ')}` : ''}
          </Text>
          <View style={styles.chipWrap}>
            <TouchableOpacity accessibilityRole="button" style={[styles.optChip, data.case_options.flapless && styles.optChipOn]} onPress={() => canEdit && setOption({ flapless: !data.case_options.flapless })} testID="opt-flapless">
              <Text style={[styles.optChipText, data.case_options.flapless && { color: THEME.colors.textInverse }]}>Flapless{data.case_options.flapless ? <>{' '}<Ionicons name="checkmark" size={13} color={THEME.colors.textInverse} /></> : null}</Text>
            </TouchableOpacity>
            {(data.procedure_type || '').includes('Sinus') && (
              <TouchableOpacity accessibilityRole="button" style={styles.optChip} onPress={() => canEdit && setOption({ approach: data.case_options.approach === 'lateral' ? 'crestal' : 'lateral' })} testID="opt-approach">
                <Text style={styles.optChipText}>Sinus approach: {data.case_options.approach}</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity accessibilityRole="button" style={[styles.optChip, data.case_options.provisional && styles.optChipOn]} onPress={() => canEdit && setOption({ provisional: !data.case_options.provisional })} testID="opt-provisional">
              <Text style={[styles.optChipText, data.case_options.provisional && { color: THEME.colors.textInverse }]}>Immediate provisional{data.case_options.provisional ? <>{' '}<Ionicons name="checkmark" size={13} color={THEME.colors.textInverse} /></> : null}</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}
      {phase === 5 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 8 }} contentContainerStyle={{ gap: 8 }}>
          {data.recall_visits.length === 0 && <Text style={styles.hint}>No recall visits yet — submit a follow-up appointment to add recall photographs.</Text>}
          {data.recall_visits.map((v) => (
            <TouchableOpacity accessibilityRole="button" key={v.id} style={[styles.visitChip, visitId === v.id && { backgroundColor: color }]} onPress={() => setVisitId(v.id)} testID={`visit-chip-${v.id}`}>
              <Text style={[styles.visitChipText, visitId === v.id && { color: THEME.colors.textInverse }]}>{v.label}{v.date ? ` · ${fmtDate(v.date)}` : ''}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      )}

      {/* S2 tabs */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabsRow}>
        {data.tabs.map((t) => {
          const active = t.key === tab.key;
          return (
            <TouchableOpacity accessibilityRole="button" key={t.key} style={[styles.tabBtn, active && { borderBottomColor: color }]} onPress={() => setActiveTab(t.key)} testID={`photo-tab-${t.key}-p${phase}`}>
              <Text style={[styles.tabText, active && { color }]} numberOfLines={1}>{t.name}</Text>
              <View style={styles.tabMeta}>
                <Text style={styles.tabCount}>{t.photo_count} photo{t.photo_count === 1 ? '' : 's'}</Text>
                {t.missing_count > 0 && <Text style={styles.tabMissing}>{t.missing_count} missing</Text>}
              </View>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {/* S3 tab content */}
      <Text style={styles.statusLine}>
        {tab.missing_count > 0 ? `${tab.missing_count} required photo${tab.missing_count === 1 ? '' : 's'} missing in this tab` : tab.photo_count > 0 ? 'All required photographs present' : 'No photographs yet'}
      </Text>
      <View style={styles.actionRow}>
        {canEdit && (
          <TouchableOpacity accessibilityRole="button" style={[styles.addBtn, { backgroundColor: color }, !!uploading && { opacity: 0.6 }]} onPress={() => addPhotos()} disabled={!!uploading} testID={`add-photos-btn-${tab.key}-p${phase}`}>
            {uploading === 'multi' ? <ActivityIndicator color={THEME.colors.textInverse} size="small" /> : <Ionicons name="add" size={18} color={THEME.colors.textInverse} />}
            <Text style={styles.addBtnText}>Add photographs</Text>
          </TouchableOpacity>
        )}
        {canEdit && (
          <TouchableOpacity accessibilityRole="button" style={styles.renameLink} onPress={() => { setRenameText(tab.name); setRenameOpen(true); }} testID={`rename-tab-${tab.key}-p${phase}`}>
            <Ionicons name="pencil-outline" size={14} color={THEME.colors.primary} />
            <Text style={styles.renameText}>Rename / reorder (only you)</Text>
          </TouchableOpacity>
        )}
      </View>

      <View style={styles.grid}>
        {tab.entries.map((e: SectionEntry) => (
          e.type === 'photo' && e.photo ? (
            <TouchableOpacity accessibilityRole="button" key={e.photo.id} style={[styles.tile, { width: tileW }]} onPress={() => (e.photo!.mirror ? setViewerPhoto(e.photo!) : setSheetPhoto(e.photo!))} testID={`photo-tile-${e.photo.id}`}>
              <Image source={{ uri: photoFileUrl(e.photo, procedureId, 'thumb', token, editSignature(e.photo)) }} style={[styles.tileImg, { width: tileW, height: tileW * 0.75 }, e.photo.tab === 'rad' && { backgroundColor: THEME.colors.black }]} resizeMode={e.photo.tab === 'rad' ? 'contain' : 'cover'}
                onError={() => setBrokenIds((s) => (s.has(e.photo!.id) ? s : new Set(s).add(e.photo!.id)))} />
              {brokenIds.has(e.photo.id) && (
                <View style={[styles.brokenTile, { width: tileW, height: tileW * 0.75 }]} testID={`photo-tile-broken-${e.photo.id}`}>
                  <Ionicons name="cloud-offline-outline" size={22} color={THEME.colors.warning} />
                  <Text style={styles.brokenText}>Image unavailable — please re-upload</Text>
                </View>
              )}
              {e.photo.is_key && <View style={styles.star}><Ionicons name="star" size={12} color={THEME.colors.textInverse} /></View>}
              {e.photo.mirror && <View style={styles.mirrorTag}><Text style={styles.mirrorTagText}>From phase record</Text></View>}
              {e.photo.tab === 'eo' && !(e.photo.face_mask?.rects?.length) && <View style={[styles.mirrorTag, { backgroundColor: THEME.colors.warning }]}><Text style={styles.mirrorTagText}>No eye mask</Text></View>}
              <Text style={[styles.tileLabel, e.needs_label && { color: THEME.colors.warning, fontStyle: 'italic' }]} numberOfLines={2}>{e.number}. {e.needs_label ? 'Add a label' : e.label}</Text>
              {!!e.photo.suggested_key && <Text style={styles.suggest}>Suggested label available</Text>}
              <Text style={styles.tileDate}>{fmtDate(e.photo.captured_at)}{e.photo.view && data.views[e.photo.view] ? ` · ${data.views[e.photo.view]}` : ''}</Text>
            </TouchableOpacity>
          ) : (
            <View key={`ph-${e.protocol_key}`} style={[styles.tile, styles.placeholder, { width: tileW }]} testID={`photo-placeholder-${e.protocol_key}`}>
              <View style={[styles.placeholderBox, { minHeight: tileW * 0.75 }]}>
                <Text style={styles.placeholderNum}>{e.number}. {e.label}</Text>
                <Text style={styles.placeholderMissing}>Missing photo · {e.source}</Text>
                {!!e.module && <Text style={styles.placeholderHint}>Why: {e.module}</Text>}
                {!!e.capture_hint && <Text style={styles.placeholderHint} numberOfLines={2}>{e.capture_hint}</Text>}
                {canEdit && (
                  <TouchableOpacity accessibilityRole="button" style={styles.placeholderAdd} onPress={() => addPhotos({ protocol_key: e.protocol_key, label: e.label })} disabled={!!uploading} testID={`add-missing-${e.protocol_key}`}>
                    {uploading === e.protocol_key ? <ActivityIndicator size="small" color={THEME.colors.primaryDark} /> : <Ionicons name="camera-outline" size={16} color={THEME.colors.primaryDark} />}
                    <Text style={styles.placeholderAddText}>Add photo</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          )
        ))}
        {tab.entries.length === 0 && <Text style={styles.hint}>No protocol labels or photographs for this tab yet.</Text>}
      </View>

      {canEdit && tab.optional.length > 0 && (
        <View style={{ marginTop: 10 }}>
          <Text style={styles.optionalTitle}>Other views you can add</Text>
          <View style={styles.chipWrap}>
            {tab.optional.map((o) => (
              <TouchableOpacity accessibilityRole="button" key={o.protocol_key} style={styles.optChip} onPress={() => addPhotos({ protocol_key: o.protocol_key, label: o.label })} disabled={!!uploading} testID={`optional-chip-${o.protocol_key}`}>
                <Ionicons name="add" size={14} color={THEME.colors.textSecondary} />
                <Text style={styles.optChipText}>{o.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      )}

      </>)}

      <PhotoLabelSheet
        visible={!!sheetPhoto} procedureId={procedureId} photo={sheetPhoto} tabs={data.tabs} token={token} views={data.views}
        recallVisits={data.recall_visits} canEdit={canEdit} queueInfo={queueInfo}
        onClose={() => { if (reopenSheet.current) return; queue.current = []; setQueueInfo(null); setSheetPhoto(null); }}
        onSaved={onSaved}
        onRemoved={async () => { await load(true); onChanged?.(); if (queueInfo) runQueue(); else setSheetPhoto(null); }}
        onOpenViewer={openViewerFromSheet}
      />
      <PhotoViewerModal visible={!!viewerPhoto} procedureId={procedureId} photo={viewerPhoto} token={token} canEdit={canEdit} onClose={closeViewer} onSaved={onViewerSaved} />
      <PhotoConsentModal visible={consentOpen} procedureId={procedureId} consent={consent} canEdit={canEdit} onClose={() => setConsentOpen(false)} onSaved={() => notifyPhotoChanges()} />

      <Modal visible={renameOpen} transparent animationType="fade" onRequestClose={() => setRenameOpen(false)}>
<ToastHost />
        <View style={styles.centerBackdrop}>
          <View style={styles.renameBox} testID="rename-tab-modal">
            <Text style={styles.renameTitle}>Your tab name and position</Text>
            <Text style={styles.hint}>Visible only to you, on every device and case. Default: {tab.default_name}</Text>
            <TextInput accessibilityLabel="Your tab name and position" value={renameText} onChangeText={setRenameText} style={styles.input} maxLength={40} autoFocus testID="rename-tab-input" />
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 10, alignItems: 'center' }}>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back" style={styles.secondaryBtn} onPress={() => moveTab(-1)} testID="move-tab-left"><Ionicons name="arrow-back" size={16} color={THEME.colors.textSecondary} /></TouchableOpacity>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Next" style={styles.secondaryBtn} onPress={() => moveTab(1)} testID="move-tab-right"><Ionicons name="arrow-forward" size={16} color={THEME.colors.textSecondary} /></TouchableOpacity>
              <Text style={[styles.hint, { flex: 1 }]}>Move this tab left / right</Text>
            </View>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
              <TouchableOpacity accessibilityRole="button" style={styles.secondaryBtn} onPress={() => setRenameOpen(false)}><Text style={styles.secondaryText}>Cancel</Text></TouchableOpacity>
              {data.tabs.some((t) => t.personalised) && <TouchableOpacity accessibilityRole="button" style={styles.secondaryBtn} onPress={() => saveRename(true)} testID="rename-tab-reset"><Text style={styles.secondaryText}>Reset all</Text></TouchableOpacity>}
              <TouchableOpacity accessibilityRole="button" style={[styles.primaryBtn, { flex: 1 }]} onPress={() => saveRename(false)} disabled={renameText.trim().length < 1} testID="rename-tab-save"><Text style={styles.primaryText}>Save</Text></TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
    {/* S6 — Case album card (Phase 4) — outside the section so it stays visible when the section is collapsed */}
    {showAlbumCard && albumInfo && (
      <TouchableOpacity accessibilityRole="button"
        style={[styles.albumCard, !albumInfo.unlocked && styles.albumCardLocked]}
        onPress={() => albumInfo.unlocked ? router.push(`/procedures/album/${procedureId}` as any) : notify('Album locked', 'The case album unlocks once Phase 4 is signed off.')}
        testID="case-album-card"
      >
        <Ionicons name={albumInfo.unlocked ? 'albums-outline' : 'lock-closed-outline'} size={26} color={albumInfo.unlocked ? THEME.colors.textInverse : THEME.colors.textMuted} />
        <View style={{ flex: 1 }}>
          <Text style={[styles.albumTitle, !albumInfo.unlocked && { color: THEME.colors.textSecondary }]}>Case album</Text>
          <Text style={[styles.albumSub, !albumInfo.unlocked && { color: THEME.colors.textMuted }]}>
            {albumInfo.unlocked ? (albumInfo.count ? `${albumInfo.count} album${albumInfo.count === 1 ? '' : 's'} · open the builder` : 'Create a case album from these photographs') : 'Locked until Phase 4 is signed off'}
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={20} color={albumInfo.unlocked ? THEME.colors.textInverse : THEME.colors.iconMuted} />
      </TouchableOpacity>
    )}
    </>
  );
}

const styles = StyleSheet.create({
  wrap: { backgroundColor: THEME.colors.surface, borderRadius: 14, padding: 16, marginHorizontal: 16, marginBottom: 16, borderWidth: 1, borderColor: THEME.colors.border, borderLeftWidth: 4 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 },
  headerMeta: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 2 },
  brokenTile: { position: 'absolute', top: 0, left: 0, borderRadius: 8, backgroundColor: THEME.colors.warningLight, alignItems: 'center', justifyContent: 'center', padding: 8, gap: 4 },
  brokenText: { fontSize: 12, color: THEME.colors.warning, textAlign: 'center', fontWeight: '600' },
  embedded: { marginHorizontal: 0 },
  title: { fontSize: 16, fontWeight: '700' },
  phasePill: { borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3 },
  phasePillText: { color: THEME.colors.textInverse, fontSize: 11, fontWeight: '700' },
  missingSummary: { fontSize: 12, color: THEME.colors.warning, fontWeight: '600', marginTop: 6 },
  consentRow: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: THEME.colors.surfaceSubtle, borderRadius: 10, padding: 10, marginTop: 10, marginBottom: 8, minHeight: 44 },
  consentText: { flex: 1, fontSize: 12, color: THEME.colors.textBody },
  consentEdit: { fontSize: 12, color: THEME.colors.primary, fontWeight: '700' },
  visitChip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16, backgroundColor: THEME.colors.background, minHeight: 36, justifyContent: 'center' },
  visitChipText: { fontSize: 12, fontWeight: '600', color: THEME.colors.textSecondary },
  tabsRow: { gap: 4, paddingBottom: 2 },
  tabBtn: { paddingHorizontal: 10, paddingVertical: 8, borderBottomWidth: 3, borderBottomColor: 'transparent', minHeight: 48, justifyContent: 'center', maxWidth: 190 },
  tabText: { fontSize: 13, fontWeight: '700', color: THEME.colors.textMuted },
  tabMeta: { flexDirection: 'row', gap: 6, marginTop: 2 },
  tabCount: { fontSize: 11, color: THEME.colors.textMuted },
  tabMissing: { fontSize: 12, color: THEME.colors.warning, fontWeight: '700' },
  statusLine: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 10 },
  actionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8, marginBottom: 10, gap: 8, flexWrap: 'wrap' },
  addBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 10, minHeight: 44 },
  addBtnText: { color: THEME.colors.textInverse, fontWeight: '700', fontSize: 13 },
  renameLink: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44, paddingHorizontal: 4 },
  renameText: { color: THEME.colors.primary, fontSize: 12, fontWeight: '600' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { borderRadius: 10, overflow: 'hidden' },
  tileImg: { borderRadius: 10, backgroundColor: THEME.colors.surfaceMuted },
  star: { position: 'absolute', top: 6, left: 6, backgroundColor: THEME.colors.gold, borderRadius: 10, width: 20, height: 20, alignItems: 'center', justifyContent: 'center' },
  mirrorTag: { position: 'absolute', top: 6, right: 6, backgroundColor: THEME.colors.textMuted, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  mirrorTagText: { color: THEME.colors.textInverse, fontSize: 11, fontWeight: '700' },
  tileLabel: { fontSize: 12, fontWeight: '700', color: THEME.colors.text, marginTop: 6 },
  suggest: { fontSize: 12, color: THEME.colors.purple, fontWeight: '600' },
  tileDate: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 2 },
  placeholder: {},
  placeholderBox: { borderWidth: 1.5, borderStyle: 'dashed', borderColor: THEME.colors.borderStrong, borderRadius: 10, padding: 10, justifyContent: 'space-between', backgroundColor: THEME.colors.surfaceSubtle, gap: 6 },
  placeholderNum: { fontSize: 12, fontWeight: '700', color: THEME.colors.textSecondary },
  placeholderMissing: { fontSize: 12, color: THEME.colors.warning, fontWeight: '600', marginTop: 2 },
  placeholderHint: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 2 },
  placeholderAdd: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', backgroundColor: THEME.colors.primaryLight, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, minHeight: 36 },
  placeholderAddText: { color: THEME.colors.primaryDark, fontSize: 12, fontWeight: '700' },
  optionalTitle: { fontSize: 12, fontWeight: '700', color: THEME.colors.textSecondary, marginBottom: 6 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  optChip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 16, backgroundColor: THEME.colors.background, minHeight: 36 },
  optChipText: { fontSize: 12, color: THEME.colors.textSecondary, fontWeight: '600' },
  optChipOn: { backgroundColor: THEME.colors.textMuted },
  optionsRow: { backgroundColor: THEME.colors.surfaceSubtle, borderRadius: 10, padding: 10, marginBottom: 8, gap: 8 },
  optionsText: { fontSize: 12, color: THEME.colors.textBody },
  hint: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 4 },
  errorText: { color: THEME.colors.danger, fontSize: 12, marginTop: 8 },
  retry: { marginTop: 8, alignSelf: 'flex-start', paddingVertical: 8, paddingHorizontal: 12, backgroundColor: THEME.colors.surfaceMuted, borderRadius: 8, minHeight: 36 },
  retryText: { color: THEME.colors.primaryDark, fontWeight: '600', fontSize: 12 },
  albumCard: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: THEME.colors.pink, borderRadius: 12, padding: 14, marginHorizontal: 16, marginBottom: 16, minHeight: 64 },
  albumCardLocked: { backgroundColor: THEME.colors.background },
  albumTitle: { color: THEME.colors.textInverse, fontSize: 15, fontWeight: '700' },
  albumSub: { color: THEME.colors.pinkBorder, fontSize: 12, marginTop: 2 },
  centerBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  renameBox: { backgroundColor: THEME.colors.surface, borderRadius: 14, padding: 16, width: '100%', maxWidth: 420 },
  renameTitle: { fontSize: 16, fontWeight: '700', color: THEME.colors.text, marginBottom: 4 },
  input: { borderWidth: 1, borderColor: THEME.colors.borderStrong, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, color: THEME.colors.text, minHeight: 44, marginTop: 10 },
  primaryBtn: { backgroundColor: THEME.colors.primaryDark, borderRadius: 10, paddingVertical: 12, alignItems: 'center', minHeight: 44, justifyContent: 'center' },
  primaryText: { color: THEME.colors.textInverse, fontWeight: '700' },
  secondaryBtn: { borderWidth: 1, borderColor: THEME.colors.borderStrong, borderRadius: 10, paddingVertical: 12, paddingHorizontal: 14, alignItems: 'center', minHeight: 44, justifyContent: 'center' },
  secondaryText: { color: THEME.colors.textSecondary, fontWeight: '600' },
});
