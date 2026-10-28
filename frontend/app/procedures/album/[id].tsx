import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, Alert, Switch, TextInput, Platform, Share, Modal, Image, useWindowDimensions } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@react-native-vector-icons/ionicons';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import api, { getToken } from '../../../utils/api';
import { BACKEND_URL } from '../../../utils/config';
import { photoToken, photoFileUrl } from '../../../utils/casePhotos';
import AlbumPage, { AlbumCell, AlbumPageModel, Theme } from '../../../components/photos/AlbumPage';

interface Album { id: string; name: string; layout: string; format: string; backdrop: string; options: Record<string, any>; slot_overrides: Record<string, string>; version: number; }
interface Meta { albums: Album[]; unlocked: boolean; can_edit: boolean; layouts: { key: string; label: string }[]; formats: { key: string; label: string }[]; backdrops: string[]; views: Record<string, string>; }
interface Pages { pages: AlbumPageModel[]; missing: any[]; page_count: number; theme: Record<string, Theme>; options: Record<string, any>; consent: any; allowed_uses: string[]; }

const USE_LABELS: Record<string, string> = { clinical_record: 'Clinical record', teaching: 'Teaching', publication: 'Publication', social_media: 'Social media' };
const TAB_LABELS: Record<string, string> = { occ: 'Occlusal', lat: 'Lateral/Frontal', eo: 'Face', rad: 'Radiographs' };

/** S7 — Case album builder: layouts, formats, options, live preview, missing list, export. */
export default function AlbumBuilderScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const procedureId = String(id);
  const router = useRouter();
  const { width } = useWindowDimensions();
  const [meta, setMeta] = useState<Meta | null>(null);
  const [album, setAlbum] = useState<Album | null>(null);
  const [pages, setPages] = useState<Pages | null>(null);
  const [token, setToken] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [use, setUse] = useState('clinical_record');
  const [showMissing, setShowMissing] = useState(false);
  const [editName, setEditName] = useState(false);
  const [nameText, setNameText] = useState('');
  const [slotCell, setSlotCell] = useState<AlbumCell | null>(null);
  const [slotPhotos, setSlotPhotos] = useState<any[]>([]);

  const loadMeta = useCallback(async () => {
    const [t, m] = await Promise.all([photoToken(), api.get<Meta>(`/procedures/${procedureId}/albums`).then((r) => r.data)]);
    setToken(t);
    setMeta(m);
    return m;
  }, [procedureId]);

  const loadPages = useCallback(async (a: Album) => {
    const p = await api.get<Pages>(`/procedures/${procedureId}/albums/${a.id}/pages`).then((r) => r.data);
    setPages(p);
  }, [procedureId]);

  useEffect(() => {
    (async () => {
      try {
        const m = await loadMeta();
        let a = m.albums[0];
        if (!a && m.unlocked && m.can_edit) {
          a = (await api.post(`/procedures/${procedureId}/albums`, {})).data.album;
        }
        if (a) { setAlbum(a); await loadPages(a); }
      } catch (e: any) {
        Alert.alert('Album', e?.response?.data?.detail || 'Could not open the case album');
      } finally { setLoading(false); }
    })();
  }, [loadMeta, loadPages, procedureId]);

  const patch = async (body: Record<string, any>) => {
    if (!album) return;
    setBusy('patch');
    try {
      const a = (await api.patch(`/procedures/${procedureId}/albums/${album.id}`, body)).data.album as Album;
      setAlbum(a);
      await loadPages(a);
    } catch (e: any) {
      Alert.alert('Could not update', e?.response?.data?.detail || 'Try again');
    } finally { setBusy(null); }
  };

  const exportAlbum = async (fmt: 'pdf' | 'png') => {
    if (!album) return;
    setBusy(fmt);
    try {
      const url = `${BACKEND_URL}/api/procedures/${procedureId}/albums/${album.id}/export?fmt=${fmt}&intended_use=${use}`;
      const t = (await getToken('access_token')) || '';
      const ext = fmt === 'pdf' ? 'pdf' : (pages && pages.page_count > 1 ? 'zip' : 'png');
      const fname = `case-album_${album.layout}_v${album.version}.${ext}`;
      if (Platform.OS === 'web') {
        const res = await fetch(url, { headers: { Authorization: `Bearer ${t}` } });
        if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error(j.detail || 'Export failed'); }
        const blobUrl = URL.createObjectURL(await res.blob());
        const a = document.createElement('a'); a.href = blobUrl; a.download = fname; a.click();
        setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
      } else {
        const dest = `${FileSystem.cacheDirectory}${fname}`;
        const r = await FileSystem.downloadAsync(url, dest, { headers: { Authorization: `Bearer ${t}` } });
        if (r.status !== 200) throw new Error('Export refused — check consent for this intended use');
        if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(r.uri, { dialogTitle: 'Share case album' });
        else await Share.share({ url: r.uri });
      }
    } catch (e: any) {
      Alert.alert('Export failed', e?.message || 'Could not export the album');
    } finally { setBusy(null); }
  };

  const openSlotPicker = async (cell: AlbumCell) => {
    if (!meta?.can_edit) return;
    if (cell.type === 'placeholder') {
      return Alert.alert('Missing photograph', `${cell.label} has not been added to Phase ${cell.phase} yet.`, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Go to case', onPress: () => router.back() },
      ]);
    }
    try {
      const phase = cell.phase || 4;
      const sec = (await api.get(`/procedures/${procedureId}/photo-section`, { params: { phase } })).data;
      const photos = sec.tabs.flatMap((t: any) => t.entries.filter((e: any) => e.type === 'photo').map((e: any) => ({ ...e.photo, tabName: t.name })));
      setSlotPhotos(photos);
      setSlotCell(cell);
    } catch { /* ignore */ }
  };

  if (loading) return <SafeAreaView style={styles.root}><ActivityIndicator color="#AD1457" style={{ marginTop: 40 }} /></SafeAreaView>;

  const theme: Theme = pages?.theme?.[album?.backdrop || 'black'] || { bg: '#0B0B0D', fg: '#F5F5F5', muted: '#9AA0A6', panel: '#1A1B1F', accent: '#5AB0FF' };
  const pageW = Math.min(width, 760) - 32;
  const canEdit = !!meta?.can_edit;
  const opts = album?.options || {};
  const faceAllowed = !!pages?.consent?.identifiable_face_allowed;

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} testID="album-back"><Ionicons name="arrow-back" size={24} color="#263238" /></TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerKicker}>Phase 4 · Patient Photograph</Text>
          {editName && canEdit ? (
            <TextInput value={nameText} onChangeText={setNameText} style={styles.nameInput} autoFocus onBlur={() => { setEditName(false); if (nameText.trim() && nameText !== album?.name) patch({ name: nameText.trim() }); }} maxLength={80} testID="album-name-input" />
          ) : (
            <TouchableOpacity onPress={() => { if (canEdit && album) { setNameText(album.name); setEditName(true); } }}><Text style={styles.headerTitle}>{album?.name || 'Case album'}{canEdit ? '  ✎' : ''}</Text></TouchableOpacity>
          )}
        </View>
        {busy === 'patch' && <ActivityIndicator color="#AD1457" />}
      </View>

      {!meta?.unlocked ? (
        <View style={styles.lockedBox}><Ionicons name="lock-closed-outline" size={28} color="#78909C" /><Text style={styles.lockedText}>The case album unlocks once Phase 4 is signed off.</Text></View>
      ) : !album ? (
        <View style={styles.lockedBox}><Text style={styles.lockedText}>No album yet.</Text></View>
      ) : (
        <ScrollView contentContainerStyle={{ paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
          <Text style={styles.groupLabel}>Layout</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
            {meta.layouts.map((l) => (
              <TouchableOpacity key={l.key} style={[styles.chip, album.layout === l.key && styles.chipActive]} onPress={() => canEdit && patch({ layout: l.key })} testID={`layout-${l.key}`}>
                <Text style={[styles.chipText, album.layout === l.key && styles.chipTextActive]}>{l.label}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
          <View style={styles.twoCol}>
            <View style={{ flex: 1 }}>
              <Text style={styles.groupLabel}>Format</Text>
              <View style={styles.chipWrap}>
                {meta.formats.map((f) => (
                  <TouchableOpacity key={f.key} style={[styles.chipSm, album.format === f.key && styles.chipActive]} onPress={() => canEdit && patch({ format: f.key })} testID={`format-${f.key}`}>
                    <Text style={[styles.chipText, album.format === f.key && styles.chipTextActive]}>{f.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          </View>
          <Text style={styles.groupLabel}>Backdrop</Text>
          <View style={styles.chipWrap}>
            {meta.backdrops.map((b) => (
              <TouchableOpacity key={b} style={[styles.chipSm, album.backdrop === b && styles.chipActive]} onPress={() => canEdit && patch({ backdrop: b })} testID={`backdrop-${b}`}>
                <View style={[styles.swatch, { backgroundColor: pages?.theme?.[b]?.bg || '#000' }]} />
                <Text style={[styles.chipText, album.backdrop === b && styles.chipTextActive]}>{b[0].toUpperCase() + b.slice(1)}</Text>
              </TouchableOpacity>
            ))}
          </View>

          {album.layout === 'timeline' && (
            <View>
              <Text style={styles.groupLabel}>Timeline tab</Text>
              <View style={styles.chipWrap}>
                {Object.entries(TAB_LABELS).map(([k, l]) => (
                  <TouchableOpacity key={k} style={[styles.chipSm, opts.timeline_tab === k && styles.chipActive]} onPress={() => canEdit && patch({ options: { timeline_tab: k } })}>
                    <Text style={[styles.chipText, opts.timeline_tab === k && styles.chipTextActive]}>{l}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          )}
          {(album.layout === 'before_after' || album.layout === 'same_view') && (
            <View>
              <Text style={styles.groupLabel}>View to match</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
                {Object.entries(meta.views).map(([k, l]) => (
                  <TouchableOpacity key={k} style={[styles.chip, opts.matched_view === k && styles.chipActive]} onPress={() => canEdit && patch({ options: { matched_view: k } })} testID={`view-${k}`}>
                    <Text style={[styles.chipText, opts.matched_view === k && styles.chipTextActive]}>{l}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          )}

          <Text style={styles.groupLabel}>Options</Text>
          <View style={styles.optionsBox}>
            {([['captions', 'Labels'], ['dates', 'Dates'], ['footer', 'Department footer'], ['include_follow_up', 'Include Phase 5 follow-up']] as const).map(([k, l]) => (
              <View key={k} style={styles.optRow}>
                <Text style={styles.optLabel}>{l}</Text>
                <Switch value={!!opts[k]} onValueChange={(v) => patch({ options: { [k]: v } })} disabled={!canEdit} testID={`opt-${k}`} />
              </View>
            ))}
            <View style={styles.optRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.optLabel}>Mask eyes on face photos</Text>
                {!faceAllowed && <Text style={styles.optHint}>Always on — consent does not allow an identifiable face</Text>}
              </View>
              <Switch value={faceAllowed ? !!opts.mask_faces : true} onValueChange={(v) => patch({ options: { mask_faces: v } })} disabled={!canEdit || !faceAllowed} testID="opt-mask_faces" />
            </View>
          </View>

          {pages && pages.missing.length > 0 && (
            <TouchableOpacity style={styles.missingBox} onPress={() => setShowMissing(!showMissing)} testID="album-missing-toggle">
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Ionicons name="alert-circle-outline" size={18} color="#E65100" />
                <Text style={styles.missingTitle}>{pages.missing.length} required photograph{pages.missing.length === 1 ? '' : 's'} missing</Text>
                <Ionicons name={showMissing ? 'chevron-up' : 'chevron-down'} size={18} color="#E65100" />
              </View>
              {showMissing && pages.missing.map((m: any, i: number) => (
                <Text key={i} style={styles.missingItem}>• Phase {m.phase} · {TAB_LABELS[m.tab] || m.tab}: {m.label} <Text style={{ color: '#90A4AE' }}>({m.source})</Text></Text>
              ))}
              {showMissing && <Text style={styles.missingHint}>Add them from the Patient Photograph section of each phase. Placeholders are shown in the preview and omitted from exports.</Text>}
            </TouchableOpacity>
          )}

          <Text style={styles.groupLabel}>Preview · {pages?.page_count || 0} page{pages?.page_count === 1 ? '' : 's'}</Text>
          <View style={{ paddingHorizontal: 16, gap: 14 }}>
            {pages?.pages.map((p) => <AlbumPage key={p.index} page={p} width={pageW} theme={theme} token={token} onCellPress={canEdit ? openSlotPicker : undefined} />)}
          </View>

          <Text style={styles.groupLabel}>Export</Text>
          <Text style={styles.exportHint}>Intended use — exports are allowed only for uses the patient consented to.</Text>
          <View style={styles.chipWrap}>
            {Object.entries(USE_LABELS).map(([k, l]) => {
              const allowed = pages?.allowed_uses?.includes(k);
              return (
                <TouchableOpacity key={k} style={[styles.chipSm, use === k && styles.chipActive, !allowed && { opacity: 0.45 }]} onPress={() => allowed ? setUse(k) : Alert.alert('Not consented', `The patient has not consented to ${l.toLowerCase()} use. Record it in the Patient Photograph section.`)} testID={`use-${k}`}>
                  <Ionicons name={allowed ? 'checkmark-circle' : 'close-circle'} size={14} color={use === k ? '#FFF' : allowed ? '#2E7D32' : '#C62828'} />
                  <Text style={[styles.chipText, use === k && styles.chipTextActive]}>{l}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <View style={styles.exportRow}>
            <TouchableOpacity style={[styles.exportBtn, !!busy && { opacity: 0.6 }]} onPress={() => exportAlbum('pdf')} disabled={!!busy} testID="export-pdf">
              {busy === 'pdf' ? <ActivityIndicator color="#FFF" size="small" /> : <Ionicons name="document-outline" size={18} color="#FFF" />}
              <Text style={styles.exportText}>Export PDF</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.exportBtn, { backgroundColor: '#1565C0' }, !!busy && { opacity: 0.6 }]} onPress={() => exportAlbum('png')} disabled={!!busy} testID="export-png">
              {busy === 'png' ? <ActivityIndicator color="#FFF" size="small" /> : <Ionicons name="image-outline" size={18} color="#FFF" />}
              <Text style={styles.exportText}>Export PNG{pages && pages.page_count > 1 ? ' (ZIP)' : ''}</Text>
            </TouchableOpacity>
          </View>
          <Text style={styles.versionText}>Version {album.version} · PPTX export and faculty approval arrive in the next milestone.</Text>
        </ScrollView>
      )}

      <Modal visible={!!slotCell} transparent animationType="slide" onRequestClose={() => setSlotCell(null)}>
        <View style={styles.backdrop}>
          <TouchableOpacity style={{ flex: 1 }} onPress={() => setSlotCell(null)} activeOpacity={1} />
          <View style={styles.sheet} testID="slot-picker">
            <Text style={styles.sheetTitle}>Choose a photograph for this slot</Text>
            <Text style={styles.optHint}>Phase {slotCell?.phase} photographs. The slot returns to automatic fill if you clear it.</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingVertical: 12 }}>
              {slotPhotos.map((p) => (
                <TouchableOpacity key={p.id} onPress={() => { patch({ slot_overrides: { [slotCell!.slot_key]: p.id } }); setSlotCell(null); }} style={{ width: 110 }} testID={`slot-photo-${p.id}`}>
                  <Image source={{ uri: photoFileUrl(p, procedureId, 'thumb', token) }} style={{ width: 110, height: 82, borderRadius: 8, backgroundColor: '#ECEFF1' }} resizeMode="cover" />
                  <Text style={{ fontSize: 11, color: '#263238', marginTop: 4 }} numberOfLines={2}>{p.label_text || 'Unlabelled'}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
            <TouchableOpacity style={styles.clearBtn} onPress={() => { patch({ slot_overrides: { [slotCell!.slot_key]: null } }); setSlotCell(null); }} testID="slot-clear">
              <Text style={styles.clearText}>Use automatic fill</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#F6F8FA' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, paddingVertical: 8, backgroundColor: '#FFF', borderBottomWidth: 1, borderBottomColor: '#E3EAF3' },
  backBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  headerKicker: { fontSize: 11, color: '#AD1457', fontWeight: '700', letterSpacing: 0.4 },
  headerTitle: { fontSize: 17, fontWeight: '700', color: '#263238' },
  nameInput: { fontSize: 17, fontWeight: '700', color: '#263238', borderBottomWidth: 1, borderBottomColor: '#AD1457', paddingVertical: 2 },
  lockedBox: { alignItems: 'center', padding: 32, gap: 10 },
  lockedText: { color: '#546E7A', fontSize: 14, textAlign: 'center' },
  groupLabel: { fontSize: 12, fontWeight: '700', color: '#546E7A', marginTop: 14, marginBottom: 6, paddingHorizontal: 16, letterSpacing: 0.3 },
  chipRow: { paddingHorizontal: 16, gap: 8 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16 },
  chip: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 18, backgroundColor: '#FFF', borderWidth: 1, borderColor: '#E3EAF3', minHeight: 40, justifyContent: 'center' },
  chipSm: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16, backgroundColor: '#FFF', borderWidth: 1, borderColor: '#E3EAF3', minHeight: 36 },
  chipActive: { backgroundColor: '#AD1457', borderColor: '#AD1457' },
  chipText: { fontSize: 12, fontWeight: '600', color: '#546E7A' },
  chipTextActive: { color: '#FFF' },
  swatch: { width: 14, height: 14, borderRadius: 7, borderWidth: 1, borderColor: '#CFD8DC' },
  twoCol: { flexDirection: 'row' },
  optionsBox: { marginHorizontal: 16, backgroundColor: '#FFF', borderRadius: 12, paddingHorizontal: 14, borderWidth: 1, borderColor: '#E3EAF3' },
  optRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8, minHeight: 48, gap: 8 },
  optLabel: { fontSize: 14, color: '#263238', fontWeight: '600' },
  optHint: { fontSize: 11, color: '#90A4AE', marginTop: 2 },
  missingBox: { marginHorizontal: 16, marginTop: 14, backgroundColor: '#FFF3E0', borderRadius: 12, padding: 12 },
  missingTitle: { flex: 1, color: '#E65100', fontWeight: '700', fontSize: 13 },
  missingItem: { fontSize: 12, color: '#5D4037', marginTop: 6 },
  missingHint: { fontSize: 11, color: '#8D6E63', marginTop: 8, fontStyle: 'italic' },
  exportHint: { fontSize: 11, color: '#78909C', paddingHorizontal: 16, marginBottom: 8 },
  exportRow: { flexDirection: 'row', gap: 10, paddingHorizontal: 16, marginTop: 12 },
  exportBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: '#AD1457', borderRadius: 12, paddingVertical: 14, minHeight: 48 },
  exportText: { color: '#FFF', fontWeight: '700', fontSize: 14 },
  versionText: { fontSize: 11, color: '#90A4AE', textAlign: 'center', marginTop: 12, paddingHorizontal: 16 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#FFF', borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 16, paddingBottom: 28 },
  sheetTitle: { fontSize: 16, fontWeight: '700', color: '#263238' },
  clearBtn: { alignItems: 'center', paddingVertical: 12, minHeight: 44, justifyContent: 'center' },
  clearText: { color: '#1565C0', fontWeight: '600' },
});
