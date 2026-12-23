import { term } from '@/utils/clinic';
import { THEME } from '@/constants/theme';
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, ActivityIndicator, Alert, Switch, TextInput, Platform } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import api from '../../utils/api';
import { notify } from '../../utils/toast';

interface Item { key: string; scope: string; phase: number; tab: string; sequence?: number; label: string; view: string; implanr_required: boolean; required: boolean; hidden: boolean; capture_hint: string; module?: string; module_title?: string; }
interface Tab { key: string; name: string; default_name: string; order: number; allowed_views: string[]; }

const PHASES = [1, 2, 3, 4, 5];

/** S9 + S12 — Institution photo protocol (require / hide / add own labels) and tab order. */
export default function PhotoProtocolAdmin() {
  const router = useRouter();
  const [items, setItems] = useState<Item[]>([]);
  const [tabs, setTabs] = useState<Tab[]>([]);
  const [views, setViews] = useState<Record<string, string>>({});
  const [canEdit, setCanEdit] = useState(false);
  const [phase, setPhase] = useState(1);
  const [tab, setTab] = useState('occ');
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [newLabel, setNewLabel] = useState('');
  const [newView, setNewView] = useState('');
  const [newRequired, setNewRequired] = useState(false);

  const load = useCallback(async () => {
    try {
      const [p, c] = await Promise.all([api.get('/photo-protocol'), api.get('/photo-config')]);
      setItems(p.data.all); setCanEdit(p.data.can_edit); setTabs(c.data.tabs); setViews(c.data.views);
    } catch (e: any) {
      notify('Error', e?.response?.data?.detail || 'Could not load the photo protocol');
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const setting = async (key: string, body: Record<string, boolean>) => {
    try { await api.put(`/photo-protocol/settings/${key}`, body); await load(); }
    catch (e: any) { notify('Not allowed', e?.response?.data?.detail || 'Try again'); }
  };
  const doRemove = async (it: Item) => {
    try { await api.delete(`/photo-protocol/items/${it.key}`); await load(); }
    catch (e: any) { notify('Error', e?.response?.data?.detail || 'Try again'); }
  };
  const removeItem = (it: Item) => {
    const msg = `"${it.label}" will no longer be suggested. Existing photographs keep their label text.`;
    if (Platform.OS === 'web') { if (window.confirm(`Remove label?\n${msg}`)) doRemove(it); return; }
    Alert.alert('Remove label?', msg, [{ text: 'Cancel', style: 'cancel' }, { text: 'Remove', style: 'destructive', onPress: () => doRemove(it) }]);
  };
  const addItem = async () => {
    if (newLabel.trim().length < 2 || !newView) return notify('Incomplete', 'Give the label a name and choose what it shows.');
    try {
      await api.post('/photo-protocol/items', { phase, tab, label: newLabel.trim(), view: newView, required: newRequired });
      setNewLabel(''); setNewView(''); setNewRequired(false); setAdding(false);
      await load();
    } catch (e: any) { notify('Error', e?.response?.data?.detail || 'Try again'); }
  };
  const current = tabs.find((t) => t.key === tab);
  const list = items.filter((i) => i.phase === phase && i.tab === tab);

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back" onPress={() => router.back()} style={styles.backBtn} testID="protocol-back"><Ionicons name="arrow-back" size={24} color={THEME.colors.text} /></TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text accessibilityRole="header" style={styles.headerTitle}>Photo protocol & tabs</Text>
          <Text style={styles.headerSub}>Section title "Patient Photograph" is set by Implanr</Text>
        </View>
      </View>
      {loading ? <ActivityIndicator color={THEME.colors.primaryDark} style={{ marginTop: 40 }} /> : (
        <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>
          <Text style={styles.note}>Tab names and order are personal — every user sets their own from any Patient Photograph section. The protocol below is resolved per case from the implant procedure and FDI sites (labels show their templates).</Text>

          <Text style={styles.groupLabel}>Protocol labels</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
            {PHASES.map((p) => (
              <TouchableOpacity accessibilityRole="button" key={p} style={[styles.chip, phase === p && styles.chipActive]} onPress={() => setPhase(p)} testID={`protocol-phase-${p}`}>
                <Text style={[styles.chipText, phase === p && styles.chipTextActive]}>Phase {p}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.chipRow, { marginTop: 8 }]}>
            {tabs.map((t) => (
              <TouchableOpacity accessibilityRole="button" key={t.key} style={[styles.chip, tab === t.key && styles.chipActive]} onPress={() => setTab(t.key)} testID={`protocol-tab-${t.key}`}>
                <Text style={[styles.chipText, tab === t.key && styles.chipTextActive]}>{t.name}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
          <View style={[styles.card, { marginTop: 10 }]}>
            {list.length === 0 && <Text style={styles.empty}>No labels for this phase and tab yet.</Text>}
            {list.map((it, i) => (
              <View key={it.key} style={styles.itemRow} testID={`protocol-item-${it.key}`}>
                <Text style={styles.itemNum}>{i + 1}.</Text>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.itemLabel, it.hidden && { textDecorationLine: 'line-through', color: THEME.colors.textMuted }]}>{it.label}</Text>
                  <Text style={styles.itemMeta}>{it.module_title ? `${it.module_title} · ` : ''}{it.scope === 'implanr' ? (it.implanr_required ? 'Implanr required' : 'Implanr optional') : term('Institution label')}</Text>
                </View>
                <View style={styles.toggles}>
                  <View style={styles.toggle}>
                    <Text style={styles.toggleLabel}>Required</Text>
                    <Switch value={it.required} disabled={!canEdit || it.implanr_required} onValueChange={(v) => setting(it.key, { require: v })} testID={`require-${it.key}`} />
                  </View>
                  {it.scope === 'implanr' && !it.implanr_required && (
                    <View style={styles.toggle}>
                      <Text style={styles.toggleLabel}>Hidden</Text>
                      <Switch value={it.hidden} disabled={!canEdit} onValueChange={(v) => setting(it.key, { hidden: v })} testID={`hide-${it.key}`} />
                    </View>
                  )}
                  {it.scope === 'institution' && canEdit && (
                    <TouchableOpacity accessibilityRole="button" accessibilityLabel="Delete" style={styles.arrow} onPress={() => removeItem(it)} testID={`remove-${it.key}`}><Ionicons name="trash-outline" size={18} color={THEME.colors.danger} /></TouchableOpacity>
                  )}
                </View>
              </View>
            ))}
            {canEdit && !adding && (
              <TouchableOpacity accessibilityRole="button" style={styles.addLink} onPress={() => setAdding(true)} testID="add-institution-label"><Ionicons name="add-circle-outline" size={18} color={THEME.colors.primaryDark} /><Text style={styles.addLinkText}>{term("Add an institution label to this tab")}</Text></TouchableOpacity>
            )}
            {adding && (
              <View style={styles.addBox}>
                <TextInput accessibilityLabel="Label, e.g. Verification jig – occlusal" value={newLabel} onChangeText={setNewLabel} placeholder="Label, e.g. Verification jig – occlusal" placeholderTextColor={THEME.colors.placeholder} style={styles.input} maxLength={80} testID="new-label-input" />
                <Text style={styles.toggleLabel}>What does it show?</Text>
                <View style={styles.chipWrap}>
                  {(current?.allowed_views || []).map((v) => (
                    <TouchableOpacity accessibilityRole="button" key={v} style={[styles.chipSm, newView === v && styles.chipActive]} onPress={() => setNewView(v)} testID={`new-view-${v}`}><Text style={[styles.chipText, newView === v && styles.chipTextActive]}>{views[v] || v}</Text></TouchableOpacity>
                  ))}
                </View>
                <View style={[styles.toggle, { marginTop: 8 }]}><Text style={styles.toggleLabel}>{term("Required at this institution")}</Text><Switch value={newRequired} onValueChange={setNewRequired} testID="new-required" /></View>
                <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                  <TouchableOpacity accessibilityRole="button" style={styles.secondaryBtn} onPress={() => setAdding(false)}><Text style={styles.secondaryText}>Cancel</Text></TouchableOpacity>
                  <TouchableOpacity accessibilityRole="button" style={[styles.primaryBtn, { flex: 1 }]} onPress={addItem} testID="new-label-save"><Text style={styles.primaryText}>Add label</Text></TouchableOpacity>
                </View>
              </View>
            )}
          </View>
          <Text style={styles.note}>Implanr-required labels cannot be un-required or hidden. Changes apply to phases that are not yet signed off.</Text>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: THEME.colors.background },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, paddingVertical: 8, backgroundColor: THEME.colors.surface, borderBottomWidth: 1, borderBottomColor: THEME.colors.border },
  backBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 17, fontWeight: '700', color: THEME.colors.text },
  headerSub: { fontSize: 12, color: THEME.colors.textMuted },
  groupLabel: { fontSize: 12, fontWeight: '700', color: THEME.colors.textSecondary, marginTop: 16, marginBottom: 6, paddingHorizontal: 16, letterSpacing: 0.3 },
  card: { marginHorizontal: 16, backgroundColor: THEME.colors.surface, borderRadius: 12, borderWidth: 1, borderColor: THEME.colors.border, paddingHorizontal: 12 },
  tabRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, minHeight: 52, borderBottomWidth: 1, borderBottomColor: THEME.colors.borderLight },
  tabOrderNum: { width: 20, fontSize: 13, fontWeight: '700', color: THEME.colors.textMuted },
  tabName: { fontSize: 14, fontWeight: '600', color: THEME.colors.text },
  tabDefault: { fontSize: 12, color: THEME.colors.textMuted },
  arrow: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  chipRow: { paddingHorizontal: 16, gap: 8 },
  chip: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 18, backgroundColor: THEME.colors.surface, borderWidth: 1, borderColor: THEME.colors.border, minHeight: 40, justifyContent: 'center' },
  chipSm: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16, backgroundColor: THEME.colors.background, minHeight: 36, justifyContent: 'center' },
  chipActive: { backgroundColor: THEME.colors.primaryDark, borderColor: THEME.colors.primary },
  chipText: { fontSize: 12, fontWeight: '600', color: THEME.colors.textSecondary },
  chipTextActive: { color: THEME.colors.textInverse },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  itemRow: { flexDirection: 'row', gap: 8, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: THEME.colors.borderLight },
  itemNum: { width: 22, fontSize: 13, color: THEME.colors.textMuted, fontWeight: '700', paddingTop: 2 },
  itemLabel: { fontSize: 14, fontWeight: '600', color: THEME.colors.text },
  itemMeta: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 2 },
  toggles: { alignItems: 'flex-end', gap: 2 },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  toggleLabel: { fontSize: 12, color: THEME.colors.textSecondary, fontWeight: '600' },
  empty: { fontSize: 12, color: THEME.colors.textMuted, fontStyle: 'italic', paddingVertical: 12 },
  addLink: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 12, minHeight: 48 },
  addLinkText: { color: THEME.colors.primaryDark, fontWeight: '600', fontSize: 13 },
  addBox: { paddingVertical: 12, gap: 8 },
  input: { borderWidth: 1, borderColor: THEME.colors.borderStrong, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, color: THEME.colors.text, minHeight: 44 },
  primaryBtn: { backgroundColor: THEME.colors.primaryDark, borderRadius: 10, paddingVertical: 12, alignItems: 'center', minHeight: 44, justifyContent: 'center' },
  primaryText: { color: THEME.colors.textInverse, fontWeight: '700' },
  secondaryBtn: { borderWidth: 1, borderColor: THEME.colors.borderStrong, borderRadius: 10, paddingVertical: 12, paddingHorizontal: 14, alignItems: 'center', minHeight: 44, justifyContent: 'center' },
  secondaryText: { color: THEME.colors.textSecondary, fontWeight: '600' },
  note: { fontSize: 12, color: THEME.colors.textMuted, paddingHorizontal: 16, marginTop: 12, fontStyle: 'italic' },
});
