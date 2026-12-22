import { THEME } from '@/constants/theme';
import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, TextInput, RefreshControl } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import ScrollView from '@/components/KeyboardAwareScrollView';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import api from '../../utils/api';
import { notify } from '../../utils/toast';

/**
 * iter-Jun-2026: Implant In-Charge / Administrator review of "Other" intraoral
 * scanners typed by operators in Phase 4 Step 1. Approve (optionally correcting
 * spelling) → becomes a verified dropdown option for everyone. Reject → hidden.
 */
export default function ScannerSuggestionsScreen() {
  const router = useRouter();
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [edits, setEdits] = useState<Record<string, { company: string; model: string }>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await api.get('/intraoral-scanners/pending');
      setItems(Array.isArray(r.data) ? r.data : []);
    } catch (e: any) {
      notify('Could not load', e?.response?.data?.detail || 'Please try again.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const act = async (id: string, action: 'approve' | 'reject') => {
    setBusy(id);
    try {
      const e = edits[id];
      await api.post(`/intraoral-scanners/${id}/${action}`, action === 'approve' ? { company: e?.company, model: e?.model } : {});
      await load();
    } catch (err: any) {
      notify('Action failed', err?.response?.data?.detail || 'Please try again.');
    } finally {
      setBusy(null);
    }
  };

  const pending = items.filter((i) => i.status === 'pending');
  const rejected = items.filter((i) => i.status === 'rejected');

  const Row = ({ it }: { it: any }) => {
    const e = edits[it.id] || { company: it.company, model: it.model };
    const isPending = it.status === 'pending';
    return (
      <View style={s.card} testID={`scanner-suggestion-${it.id}`}>
        <View style={s.rowTop}>
          <Ionicons name="scan-outline" size={18} color={isPending ? THEME.colors.warning : THEME.colors.iconMuted} />
          <Text style={s.meta}>
            Suggested by {it.suggested_by_name || 'operator'} · used {it.uses || 1}×
          </Text>
          <View style={[s.pill, !isPending && { backgroundColor: THEME.colors.surfaceMuted }]}>
            <Text style={[s.pillTxt, !isPending && { color: THEME.colors.textMuted }]}>{isPending ? 'Pending' : 'Rejected'}</Text>
          </View>
        </View>
        <Text style={s.lbl}>Company</Text>
        <TextInput accessibilityLabel="Company"
          style={s.input}
          value={e.company}
          onChangeText={(t) => setEdits((p) => ({ ...p, [it.id]: { ...e, company: t } }))}
          testID={`scanner-suggestion-company-${it.id}`}
        />
        <Text style={s.lbl}>Model</Text>
        <TextInput accessibilityLabel="Model"
          style={s.input}
          value={e.model}
          onChangeText={(t) => setEdits((p) => ({ ...p, [it.id]: { ...e, model: t } }))}
          testID={`scanner-suggestion-model-${it.id}`}
        />
        <View style={s.actions}>
          {isPending ? (
            <TouchableOpacity accessibilityRole="button" style={[s.btn, s.btnReject]} disabled={busy === it.id} onPress={() => act(it.id, 'reject')} testID={`scanner-reject-${it.id}`}>
              <Ionicons name="close" size={16} color={THEME.colors.danger} />
              <Text style={[s.btnTxt, { color: THEME.colors.danger }]}>Reject</Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity accessibilityRole="button" style={[s.btn, s.btnApprove]} disabled={busy === it.id} onPress={() => act(it.id, 'approve')} testID={`scanner-approve-${it.id}`}>
            {busy === it.id ? <ActivityIndicator size="small" color={THEME.colors.textInverse} /> : <Ionicons name="checkmark" size={16} color={THEME.colors.textInverse} />}
            <Text style={[s.btnTxt, { color: THEME.colors.textInverse }]}>{isPending ? 'Approve & add to list' : 'Approve anyway'}</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back" onPress={() => router.back()} style={s.backBtn} testID="scanner-suggestions-back">
          <Ionicons name="arrow-back" size={22} color={THEME.colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={s.title}>Scanner suggestions</Text>
          <Text style={s.subtitle}>New intraoral scanners entered under "Other"</Text>
        </View>
      </View>
      {loading ? (
        <View style={s.center}><ActivityIndicator color={THEME.colors.primary} /></View>
      ) : (
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 32 }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} />}>
          <Text style={s.section}>Pending ({pending.length})</Text>
          {pending.length === 0 ? (
            <View style={s.empty}>
              <Ionicons name="checkmark-done-circle-outline" size={40} color={THEME.colors.successBorder} />
              <Text style={s.emptyTxt}>No pending scanner suggestions</Text>
            </View>
          ) : pending.map((it) => <Row key={it.id} it={it} />)}
          {rejected.length > 0 ? (
            <>
              <Text style={[s.section, { marginTop: 20 }]}>Rejected ({rejected.length})</Text>
              {rejected.map((it) => <Row key={it.id} it={it} />)}
            </>
          ) : null}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: THEME.colors.background },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 10, backgroundColor: THEME.colors.surface, borderBottomWidth: 1, borderBottomColor: THEME.colors.border },
  backBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 18, fontWeight: '700', color: THEME.colors.text },
  subtitle: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  section: { fontSize: 13, fontWeight: '700', color: THEME.colors.textBody, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 8 },
  card: { backgroundColor: THEME.colors.surface, borderRadius: 12, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: THEME.colors.borderLight },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  meta: { flex: 1, fontSize: 12, color: THEME.colors.textMuted },
  pill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: THEME.colors.warningLight },
  pillTxt: { fontSize: 11, fontWeight: '700', color: THEME.colors.warning },
  lbl: { fontSize: 12, fontWeight: '600', color: THEME.colors.textMuted, marginTop: 6, marginBottom: 4 },
  input: { minHeight: 42, borderWidth: 1, borderColor: THEME.colors.borderStrong, borderRadius: 8, paddingHorizontal: 10, fontSize: 14, color: THEME.colors.text, backgroundColor: THEME.colors.surfaceSubtle },
  actions: { flexDirection: 'row', gap: 10, marginTop: 12, justifyContent: 'flex-end' },
  btn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, minHeight: 40, borderRadius: 10 },
  btnReject: { backgroundColor: THEME.colors.dangerLight, borderWidth: 1, borderColor: THEME.colors.dangerBorder },
  btnApprove: { backgroundColor: THEME.colors.success },
  btnTxt: { fontSize: 13, fontWeight: '700' },
  empty: { alignItems: 'center', padding: 32, gap: 8, backgroundColor: THEME.colors.surface, borderRadius: 12 },
  emptyTxt: { color: THEME.colors.textMuted, fontSize: 14 },
});
