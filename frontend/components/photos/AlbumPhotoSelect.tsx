import { THEME } from '@/constants/theme';
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, Image, ActivityIndicator } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { Ionicons } from '@expo/vector-icons';
import Sortable from 'react-native-sortables';
import api from '../../utils/api';

import { CasePhoto, photoFileUrl } from '../../utils/casePhotos';
import PhotoLabelSheet from './PhotoLabelSheet';
import { notify } from '../../utils/toast';

type SelPhoto = CasePhoto & { selected: boolean; needs_label: boolean; album_label: string };
interface SelGroup { key: string; phase: number; visit: { id: string; label: string; date?: string } | null; tabs: { key: string; name: string; photos: SelPhoto[] }[] }
export interface SelectionData { groups: SelGroup[]; selected: number; unlabelled_selected: number; total: number }
interface Props { procedureId: string; albumId: string; token: string; canEdit: boolean; onChange: (d: SelectionData) => void; onLabelled?: () => void; scrollableRef?: any }

const COLS = 3;
const PHASE_NAMES: Record<number, string> = { 1: 'Diagnosis & Treatment Planning', 2: 'Implant Surgery', 3: 'Healing & Second Stage', 4: 'Prosthetic Rehabilitation', 5: 'Maintenance' };

/** Match photos step — tick the photos used in the album and set their order (← → move one place, ↑ ↓ move one row). */
export default function AlbumPhotoSelect({ procedureId, albumId, token, canEdit, onChange, onLabelled, scrollableRef }: Props) {
  const [data, setData] = useState<SelectionData | null>(null);
  const [saving, setSaving] = useState(false);
  const [labelFor, setLabelFor] = useState<CasePhoto | null>(null);
  const [section, setSection] = useState<any>(null);
  const [gridW, setGridW] = useState(0);
  const tile = gridW ? Math.floor((gridW - 8 * (COLS - 1)) / COLS) : 0;
  const base = `/procedures/${procedureId}/albums/${albumId}/selection`;

  const apply = useCallback((d: SelectionData) => { setData(d); onChange(d); }, [onChange]);
  const load = useCallback(async () => { apply((await api.get<SelectionData>(base)).data); }, [base, apply]);
  useEffect(() => { load().catch(() => {}); }, [load]);

  const save = async (groups: SelGroup[]) => {
    const flat = groups.flatMap((g) => g.tabs.flatMap((t) => t.photos));
    const optimistic = { ...data!, groups, selected: flat.filter((p) => p.selected).length, unlabelled_selected: flat.filter((p) => p.selected && p.needs_label).length };
    apply(optimistic);
    setSaving(true);
    try {
      const order: Record<string, string[]> = {};
      groups.forEach((g) => g.tabs.forEach((t) => { if (t.photos.length) order[`${g.key}|${t.key}`] = t.photos.map((p) => p.id); }));
      const res = (await api.put(base, { deselected: flat.filter((p) => !p.selected).map((p) => p.id), order })).data;
      apply({ groups: res.groups, selected: res.selected, unlabelled_selected: res.unlabelled_selected, total: res.total });
    } catch (e: any) { notify('Could not save selection', e?.response?.data?.detail || 'Try again'); await load(); }
    finally { setSaving(false); }
  };

  const update = (gk: string, tk: string, fn: (list: SelPhoto[]) => SelPhoto[]) => {
    if (!data) return;
    save(data.groups.map((g) => g.key !== gk ? g : { ...g, tabs: g.tabs.map((t) => t.key !== tk ? t : { ...t, photos: fn([...t.photos]) }) }));
  };
  const move = (gk: string, tk: string, idx: number, delta: number) => update(gk, tk, (l) => {
    const to = idx + delta;
    if (to < 0 || to >= l.length) return l;
    const [p] = l.splice(idx, 1); l.splice(to, 0, p); return l;
  });
  const setAll = (gk: string | null, val: boolean) => {
    if (!data) return;
    save(data.groups.map((g) => (gk && g.key !== gk) ? g : { ...g, tabs: g.tabs.map((t) => ({ ...t, photos: t.photos.map((p) => ({ ...p, selected: val })) })) }));
  };
  const openLabel = async (p: CasePhoto) => {
    try { setSection((await api.get(`/procedures/${procedureId}/photo-section`, { params: { phase: p.phase } })).data); setLabelFor(p); }
    catch { notify('Label', 'Could not open the label sheet'); }
  };

  if (!data) return <ActivityIndicator color={THEME.colors.pink} style={{ marginVertical: 16 }} />;
  return (
    <View testID="album-photo-select">
      <View style={styles.head}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Select photos for album</Text>
          <Text style={styles.hint}>{data.selected} of {data.total} ticked · only ticked photos are used, in this order. Press and hold a photo to drag it, or use ← → (one place) and ↑ ↓ (one row).</Text>
        </View>
        {saving && <ActivityIndicator size="small" color={THEME.colors.pink} />}
      </View>
      {canEdit && (
        <View style={styles.bulkRow}>
          <TouchableOpacity accessibilityRole="button" style={styles.bulkBtn} onPress={() => setAll(null, true)} testID="select-all"><Text style={styles.bulkText}>Tick all</Text></TouchableOpacity>
          <TouchableOpacity accessibilityRole="button" style={styles.bulkBtn} onPress={() => setAll(null, false)} testID="select-none"><Text style={styles.bulkText}>Untick all</Text></TouchableOpacity>
        </View>
      )}
      {data.unlabelled_selected > 0 && (
        <View style={styles.warn} testID="unlabelled-warning">
          <Ionicons name="pricetag-outline" size={16} color={THEME.colors.warning} />
          <Text style={styles.warnText}>{data.unlabelled_selected} ticked photo(s) need a label before the album can be made — tap “Add label” or untick them.</Text>
        </View>
      )}
      {data.groups.map((g) => (
        <View key={g.key} style={styles.card} testID={`select-group-${g.key}`}>
          <View style={styles.groupHead}>
            <Text style={styles.groupTitle} numberOfLines={2}>Phase {g.phase} · {PHASE_NAMES[g.phase]}{g.visit ? ` · ${g.visit.label}` : ''}</Text>
            {canEdit && <TouchableOpacity accessibilityRole="button" onPress={() => setAll(g.key, !g.tabs.every((t) => t.photos.every((p) => p.selected)))} style={styles.groupToggle} testID={`select-phase-${g.key}`}>
              <Text style={styles.bulkText}>{g.tabs.every((t) => t.photos.every((p) => p.selected)) ? 'Untick phase' : 'Tick phase'}</Text>
            </TouchableOpacity>}
          </View>
          {g.tabs.filter((t) => t.photos.length).map((t) => (
            <View key={t.key}>
              <Text style={styles.tabHead}>{t.name}</Text>
              <View onLayout={(e) => { const w = e.nativeEvent.layout.width; if (Math.abs(w - gridW) > 1) setGridW(w); }}>
                {!!tile && (
                  <Sortable.Grid
                    data={t.photos}
                    columns={COLS}
                    rowGap={8}
                    columnGap={8}
                    keyExtractor={(p) => p.id}
                    sortEnabled={canEdit && t.photos.length > 1}
                    dragActivationDelay={250}
                    scrollableRef={scrollableRef}
                    autoScrollEnabled={!!scrollableRef}
                    autoScrollActivationOffset={80}
                    onDragEnd={({ data: next }) => { if (next.some((p, k) => p.id !== t.photos[k]?.id)) update(g.key, t.key, () => [...next]); }}
                    renderItem={({ item: p, index: i }) => (
                  <View style={[styles.tile, !p.selected && { opacity: 0.45 }]} testID={`sel-photo-${p.id}`}>
                    <Sortable.Touchable onTap={() => canEdit && update(g.key, t.key, (l) => l.map((x) => x.id === p.id ? { ...x, selected: !x.selected } : x))} testID={`sel-tick-${p.id}`}>
                      <Image source={{ uri: photoFileUrl(p, procedureId, 'thumb', token) }} style={{ width: tile, height: tile * 0.75, borderRadius: 8, backgroundColor: THEME.colors.surfaceMuted }} resizeMode="cover" />
                      <View style={[styles.check, p.selected && styles.checkOn]}>{p.selected && <Ionicons name="checkmark" size={16} color={THEME.colors.textInverse} />}</View>
                      <Text style={styles.order}>{i + 1}</Text>
                    </Sortable.Touchable>
                    {p.needs_label ? (
                      <Sortable.Touchable onTap={() => canEdit && openLabel(p)} style={styles.addLabel} testID={`sel-label-${p.id}`}><Text style={styles.addLabelText}>Add label</Text></Sortable.Touchable>
                    ) : <Text style={styles.label} numberOfLines={2}>{p.album_label || p.label_text}</Text>}
                    {canEdit && t.photos.length > 1 && (
                      <View style={styles.arrows}>
                        {([['arrow-back', -1], ['arrow-forward', 1], ['arrow-up', -COLS], ['arrow-down', COLS]] as const).map(([ic, d]) => {
                          const off = i + d < 0 || i + d >= t.photos.length;
                          return (
                            <Sortable.Touchable key={ic} onTap={() => { if (!off) move(g.key, t.key, i, d); }} style={[styles.arrowBtn, off && { opacity: 0.35 }]} testID={`sel-${ic}-${p.id}`}>
                              <Ionicons name={ic} size={16} color={THEME.colors.textSecondary} />
                            </Sortable.Touchable>
                          );
                        })}
                      </View>
                    )}
                  </View>
                    )}
                  />
                )}
              </View>
            </View>
          ))}
        </View>
      ))}
      {section && (
        <PhotoLabelSheet
          visible={!!labelFor} procedureId={procedureId} photo={labelFor} tabs={section.tabs} token={token} views={section.views}
          recallVisits={section.recall_visits || []} canEdit={canEdit}
          onClose={() => setLabelFor(null)}
          onSaved={async () => { setLabelFor(null); await load(); onLabelled?.(); }}
          onRemoved={async () => { setLabelFor(null); await load(); onLabelled?.(); }}
          onOpenViewer={() => {}}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 16, marginTop: 4, marginBottom: 8 },
  title: { fontSize: 16, fontWeight: '700', color: THEME.colors.text },
  hint: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 2 },
  bulkRow: { flexDirection: 'row', gap: 8, marginHorizontal: 16, marginBottom: 8 },
  bulkBtn: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 16, borderWidth: 1, borderColor: THEME.colors.border, backgroundColor: THEME.colors.surface, minHeight: 36, justifyContent: 'center' },
  bulkText: { fontSize: 12, fontWeight: '700', color: THEME.colors.pink },
  warn: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 16, marginBottom: 8, backgroundColor: THEME.colors.warningLight, borderRadius: 10, padding: 10 },
  warnText: { flex: 1, fontSize: 12, color: THEME.colors.warning, fontWeight: '600' },
  card: { marginHorizontal: 16, marginBottom: 12, backgroundColor: THEME.colors.surface, borderRadius: 12, padding: 12, borderWidth: 1, borderColor: THEME.colors.border },
  groupHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  groupTitle: { flex: 1, fontSize: 14, fontWeight: '700', color: THEME.colors.text },
  groupToggle: { paddingHorizontal: 8, minHeight: 36, justifyContent: 'center' },
  tabHead: { fontSize: 12, fontWeight: '700', color: THEME.colors.textSecondary, marginTop: 10, marginBottom: 6 },
  tile: { marginBottom: 6 },
  check: { position: 'absolute', top: 6, left: 6, width: 26, height: 26, borderRadius: 6, borderWidth: 2, borderColor: THEME.colors.surface, backgroundColor: 'rgba(0,0,0,0.35)', alignItems: 'center', justifyContent: 'center' },
  checkOn: { backgroundColor: THEME.colors.pink, borderColor: THEME.colors.pink },
  order: { position: 'absolute', top: 6, right: 6, minWidth: 20, paddingHorizontal: 4, borderRadius: 10, backgroundColor: 'rgba(0,0,0,0.55)', color: THEME.colors.textInverse, fontSize: 12, fontWeight: '700', textAlign: 'center' },
  label: { fontSize: 12, color: THEME.colors.text, marginTop: 4, minHeight: 28 },
  addLabel: { marginTop: 4, paddingVertical: 6, borderRadius: 8, backgroundColor: THEME.colors.warningLight, alignItems: 'center', minHeight: 28 },
  addLabelText: { fontSize: 12, fontWeight: '700', color: THEME.colors.warning },
  arrows: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 4 },
  arrowBtn: { flexBasis: '47%', flexGrow: 1, height: 36, borderRadius: 8, backgroundColor: THEME.colors.surfaceMuted, alignItems: 'center', justifyContent: 'center' },
});
