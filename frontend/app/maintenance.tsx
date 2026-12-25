/** Maintenance: every completed case, by recall date, plus cases waiting for a new person. */
import { THEME } from '@/constants/theme';
import React, { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, Text, TextInput, View } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import api from '../utils/api';
import { useAuth } from '../contexts/AuthContext';
import { term } from '../utils/clinic';
import { loadErrorText } from '../utils/loadError';
import BackButton from '../components/BackButton';
import CaseTeamModal from '../components/CaseTeamModal';
import { EmptyState, ErrorState, ListSkeleton } from '../components/ListState';

const PAGE = 50;
const FILTERS = [
  { key: 'all', label: 'All' }, { key: 'overdue', label: 'Overdue' }, { key: 'due', label: 'Due soon' },
  { key: 'approval', label: 'Awaiting approval' }, { key: 'unassigned', label: 'Not assigned' },
];
const TONE: Record<string, { label: string; fg: string; bg: string }> = {
  overdue: { label: 'Overdue', fg: THEME.colors.danger, bg: THEME.colors.dangerLight },
  due: { label: 'Due soon', fg: THEME.colors.warning, bg: THEME.colors.warningLight },
  scheduled: { label: 'On schedule', fg: THEME.colors.success, bg: THEME.colors.successLight },
  ongoing: { label: 'In treatment', fg: THEME.colors.primary, bg: THEME.colors.primaryLight },
  no_date: { label: 'No date', fg: THEME.colors.textSecondary, bg: THEME.colors.surfaceMuted },
};
const day = (iso?: string | null) => (iso ? iso.split('-').reverse().join('-') : '');

export default function MaintenanceScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const lead = user?.role === 'implant_incharge' || user?.role === 'administrator';
  const [filter, setFilter] = useState('all');
  const [q, setQ] = useState('');
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [assignFor, setAssignFor] = useState<string | null>(null);
  const call = useRef(0);

  const load = useCallback(async (status: string, words: string, skip = 0) => {
    const mine = ++call.current;
    setBusy(true);
    try {
      const { data: d } = await api.get('/continuity/maintenance', { params: { status, q: words, skip, limit: PAGE } });
      if (mine !== call.current) return;
      setData((prev: any) => (skip && prev ? { ...d, items: [...prev.items, ...d.items] } : d));
      setError(null);
    } catch (e: any) {
      if (mine === call.current) setError(loadErrorText(e));
    } finally { if (mine === call.current) setBusy(false); }
  }, []);

  useFocusEffect(useCallback(() => {
    const t = setTimeout(() => load(filter, q), q ? 300 : 0);
    return () => clearTimeout(t);
  }, [filter, q, load]));

  const render = ({ item }: any) => {
    const tone = TONE[item.recall_status] || TONE.no_date;
    return (
      <TouchableOpacity accessibilityRole="button" style={s.card} onPress={() => router.push(`/procedures/${item.id}?anchor=followup` as any)} testID={`maintenance-${item.id}`}>
        <View style={s.cardHead}>
          <Text style={s.name}>{item.patient_name || 'Unnamed patient'}</Text>
          <View style={[s.pill, { backgroundColor: tone.bg }]}><Text style={[s.pillTxt, { color: tone.fg }]}>{tone.label}</Text></View>
        </View>
        <Text style={s.sub}>{[item.registration_number, term(item.procedure_type || '')].filter(Boolean).join('  ·  ')}</Text>
        {!!item.case_number && <Text style={s.sub}>Case ID {item.case_number}</Text>}
        {item.completed && (
          <Text style={s.line}>
            {item.next_due ? `Due ${day(item.next_due)}` : 'No delivery date recorded'}
            {item.last_visit ? `  ·  Last visit ${day(item.last_visit)}` : '  ·  No visits yet'}
          </Text>
        )}
        <Text style={s.line}>
          {item.completed ? `Follow-up: ${[item.clinician, item.pg].filter((x: string, i: number, a: string[]) => x && a.indexOf(x) === i).join(', ') || 'nobody'}` : `Treated by ${item.treated_by || 'nobody'}`}
        </Text>
        {item.awaiting_approval && item.completed && <Text style={[s.line, { color: THEME.colors.warning, fontWeight: '700' }]}>Visit awaiting approval</Text>}
        {item.needs.length > 0 && (
          <View style={s.needs}>
            <Text style={s.needsTxt}>{term(`Needs: ${item.needs.join(', ')}`)}</Text>
            {lead && (
              <TouchableOpacity accessibilityRole="button" style={s.assign} onPress={() => setAssignFor(item.id)} testID={`assign-${item.id}`}>
                <Text style={s.assignTxt}>Assign</Text>
              </TouchableOpacity>
            )}
          </View>
        )}
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      <View style={s.header}><BackButton /><Text accessibilityRole="header" style={s.title}>Maintenance</Text></View>
      <View style={s.searchBox}>
        <Ionicons name="search" size={18} color={THEME.colors.iconMuted} />
        <TextInput accessibilityLabel="Search patients" style={s.search} value={q} onChangeText={setQ} autoCorrect={false}
          placeholder="Patient, reg. no., Case ID or mobile" placeholderTextColor={THEME.colors.placeholder} testID="maintenance-search" />
      </View>
      <View style={s.filters}>
        {FILTERS.filter((f) => f.key !== 'unassigned' || lead).map((f) => (
          <TouchableOpacity key={f.key} accessibilityRole="tab" accessibilityState={{ selected: filter === f.key }} onPress={() => setFilter(f.key)}
            style={[s.filter, filter === f.key && s.filterOn]} testID={`filter-${f.key}`}>
            <Text style={[s.filterTxt, filter === f.key && { color: THEME.colors.textInverse }]}>{f.label}{data ? ` ${data.counts[f.key]}` : ''}</Text>
          </TouchableOpacity>
        ))}
      </View>
      {error && !data ? <ErrorState message={error} onRetry={() => load(filter, q)} /> : !data ? <ListSkeleton /> : (
        <FlatList data={data.items} keyExtractor={(i: any) => i.id} renderItem={render} contentContainerStyle={s.list} keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={false} onRefresh={() => load(filter, q)} />}
          onEndReachedThreshold={0.4} onEndReached={() => { if (!busy && data.items.length < data.total) load(filter, q, data.items.length); }}
          ListEmptyComponent={<EmptyState icon="calendar-outline" title={q ? 'No matching patient' : 'Nothing here'} hint={q ? undefined : 'Completed cases appear here with their next recall date.'} />}
          ListFooterComponent={busy && data.items.length ? <ActivityIndicator style={{ margin: 16 }} color={THEME.colors.primary} /> : null} />
      )}
      {assignFor && <CaseTeamModal procedureId={assignFor} onClose={() => setAssignFor(null)} onSaved={() => load(filter, q)} />}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: THEME.colors.background },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10 },
  title: { fontSize: 20, fontWeight: '800', color: THEME.colors.text },
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 16, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: THEME.colors.border, backgroundColor: THEME.colors.surface },
  search: { flex: 1, minHeight: 46, fontSize: 14, color: THEME.colors.text },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16, paddingVertical: 12 },
  filter: { minHeight: 38, justifyContent: 'center', paddingHorizontal: 13, borderRadius: 19, borderWidth: 1, borderColor: THEME.colors.border, backgroundColor: THEME.colors.surface },
  filterOn: { backgroundColor: THEME.colors.primary, borderColor: THEME.colors.primary },
  filterTxt: { fontSize: 13, fontWeight: '700', color: THEME.colors.textBody },
  list: { paddingHorizontal: 16, paddingBottom: 40, width: '100%', maxWidth: 760, alignSelf: 'center' },
  card: { backgroundColor: THEME.colors.surface, borderRadius: 12, borderWidth: 1, borderColor: THEME.colors.border, padding: 14, marginBottom: 10 },
  cardHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  name: { flex: 1, fontSize: 15.5, fontWeight: '700', color: THEME.colors.text },
  pill: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 12 },
  pillTxt: { fontSize: 11.5, fontWeight: '800' },
  sub: { fontSize: 12.5, color: THEME.colors.textMuted, marginTop: 2 },
  line: { fontSize: 13, color: THEME.colors.textBody, marginTop: 5 },
  needs: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10, padding: 10, borderRadius: 10, backgroundColor: THEME.colors.warningLight },
  needsTxt: { flex: 1, fontSize: 13, fontWeight: '700', color: THEME.colors.warning },
  assign: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 10, backgroundColor: THEME.colors.primary },
  assignTxt: { color: THEME.colors.textInverse, fontSize: 13, fontWeight: '800' },
});
