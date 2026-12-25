/**
 * Global case search (UI/UX plan item 6).
 *
 * Opened from the search button in the header. Searches all of the user's
 * cases on the server (patient name, registration / OP number, case id,
 * tooth number), with the same role and organisation rules as My Cases.
 * With an empty box it shows the cases this user opened recently.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, TextInput, FlatList, StyleSheet, ActivityIndicator } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import api from '../utils/api';
import { useAuth } from '../contexts/AuthContext';
import { getStatusMeta } from '../constants/statusMeta';
import { THEME } from '../constants/theme';
import { getRecentCases, clearRecentCases, RecentCase } from '../utils/recentCases';

type Row = { id: string; patient_name?: string; registration_number?: string; case_number?: string; status?: string; procedure_date?: string; missing_teeth?: string[]; student_name?: string };

export default function SearchScreen() {
  const { user } = useAuth() as any;
  const uid = String(user?.id || user?._id || '');
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Row[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recent, setRecent] = useState<RecentCase[]>([]);
  const reqId = useRef(0);

  useFocusEffect(
    React.useCallback(() => {
      getRecentCases(uid).then(setRecent);
    }, [uid]),
  );

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setResults([]); setLoading(false); setError(null); return; }
    const my = ++reqId.current;
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const [own, assisted] = await Promise.all([
          api.get('/procedures', { params: { q: term } }),
          user?.role === 'nurse' ? Promise.resolve({ data: [] }) : api.get('/procedures', { params: { q: term, scope: 'assisted' } }).catch(() => ({ data: [] })),
        ]);
        if (my !== reqId.current) return;
        const seen = new Set<string>();
        const rows: Row[] = [];
        for (const p of [...(own.data || []), ...(assisted.data || [])]) {
          const id = String(p.id || p._id);
          if (seen.has(id)) continue;
          seen.add(id);
          rows.push({ ...p, id });
        }
        setResults(rows);
        setError(null);
      } catch (e: any) {
        if (my !== reqId.current) return;
        setError(e?.response ? 'Search failed. Try again.' : "You're offline. Search needs a connection.");
      } finally {
        if (my === reqId.current) setLoading(false);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [q, user?.role]);

  const showingRecent = q.trim().length < 2;
  const data: Row[] = useMemo(() => (showingRecent ? recent : results), [showingRecent, recent, results]);

  const open = (id: string) => router.push(`/procedures/${id}` as any);

  const renderRow = ({ item }: { item: Row }) => {
    const meta = getStatusMeta(item.status);
    const teeth = (item.missing_teeth || []).slice(0, 4).join(', ');
    return (
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={`${item.patient_name || 'Case'}${item.registration_number ? `, ${item.registration_number}` : ''}, ${meta.label}`}
        onPress={() => open(item.id)}
        style={s.row}
        testID={`search-result-${item.id}`}
        // @ts-ignore RNW passes through
        data-testid="search-result"
      >
        <View style={[s.dot, { backgroundColor: meta.fg }]} />
        <View style={{ flex: 1 }}>
          <Text style={s.name} numberOfLines={1}>{item.patient_name || 'Unnamed case'}</Text>
          <Text style={s.sub} numberOfLines={1}>
            {[item.registration_number, teeth && `Teeth ${teeth}`, item.procedure_date].filter(Boolean).join(' · ')}
          </Text>
          {!!item.case_number && <Text style={s.sub} numberOfLines={1}>Case ID {item.case_number}</Text>}
        </View>
        <View style={[s.badge, { backgroundColor: meta.bg, borderColor: meta.border }]}>
          <Text style={[s.badgeText, { color: meta.fg }]} numberOfLines={1}>{meta.shortLabel}</Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={THEME.colors.textMuted} />
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      <View style={s.bar}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back" onPress={() => router.back()} style={s.iconBtn} testID="search-back">
          <Ionicons name="arrow-back" size={24} color={THEME.colors.primary} />
        </TouchableOpacity>
        <View style={s.inputWrap}>
          <Ionicons name="search" size={18} color={THEME.colors.textSecondary} />
          <TextInput
            accessibilityLabel="Search cases"
            value={q}
            onChangeText={setQ}
            autoFocus
            placeholder="Name, reg. no., tooth or Case ID"
            placeholderTextColor={THEME.colors.placeholder}
            style={s.input}
            returnKeyType="search"
            autoCorrect={false}
            autoCapitalize="none"
            testID="global-search-input"
          />
          {!!q && (
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => setQ('')} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <Ionicons name="close-circle" size={18} color={THEME.colors.textMuted} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      <View style={s.head}>
        <Text style={s.headText} accessibilityRole="header">
          {showingRecent ? 'Recent cases' : loading ? 'Searching…' : `${results.length} ${results.length === 1 ? 'case' : 'cases'}`}
        </Text>
        {showingRecent && recent.length > 0 && (
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Clear recent cases" onPress={async () => { await clearRecentCases(uid); setRecent([]); }}>
            <Text style={s.clear}>Clear</Text>
          </TouchableOpacity>
        )}
        {loading && <ActivityIndicator size="small" color={THEME.colors.primary} />}
      </View>

      <FlatList
        data={data}
        keyExtractor={(r) => r.id}
        renderItem={renderRow}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: 40 }}
        ListEmptyComponent={
          <View style={s.empty} testID="search-empty">
            <Ionicons name={error ? 'cloud-offline-outline' : showingRecent ? 'time-outline' : 'search-outline'} size={36} color={THEME.colors.textMuted} />
            <Text style={s.emptyText}>
              {error
                ? error
                : showingRecent
                  ? 'Cases you open will appear here. Type at least 2 letters to search all your cases.'
                  : loading
                    ? ''
                    : `No cases match "${q.trim()}". Try the patient's surname, the registration number or a tooth number such as 36.`}
            </Text>
          </View>
        }
      />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: THEME.colors.background },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, paddingVertical: 8, backgroundColor: THEME.colors.surface, borderBottomWidth: 1, borderBottomColor: THEME.colors.border },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  inputWrap: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: THEME.colors.surfaceSubtle, borderRadius: THEME.radii.full, paddingHorizontal: 14, minHeight: 44, borderWidth: 1, borderColor: THEME.colors.border },
  input: { flex: 1, fontSize: 16, color: THEME.colors.text, paddingVertical: 8 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 6 },
  headText: { flex: 1, fontSize: 13, fontWeight: '700', color: THEME.colors.textSecondary, letterSpacing: 0.3 },
  clear: { fontSize: 14, fontWeight: '600', color: THEME.colors.primary },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 12, marginVertical: 4, padding: 14, minHeight: 60, backgroundColor: THEME.colors.surface, borderRadius: THEME.radii.md, borderWidth: 1, borderColor: THEME.colors.border },
  dot: { width: 8, height: 8, borderRadius: 4 },
  name: { fontSize: 16, fontWeight: '700', color: THEME.colors.text },
  sub: { fontSize: 13, color: THEME.colors.textSecondary, marginTop: 2 },
  badge: { borderWidth: 1, borderRadius: THEME.radii.full, paddingHorizontal: 8, paddingVertical: 3, maxWidth: 120 },
  badgeText: { fontSize: 12, fontWeight: '700' },
  empty: { alignItems: 'center', paddingHorizontal: 32, paddingTop: 48, gap: 10 },
  emptyText: { fontSize: 15, color: THEME.colors.textSecondary, textAlign: 'center', lineHeight: 21 },
});
