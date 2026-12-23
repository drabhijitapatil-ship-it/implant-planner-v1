import { term } from '@/utils/clinic';
import { THEME } from '@/constants/theme';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  RefreshControl,
  ActivityIndicator,
  TextInput,
} from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { format } from 'date-fns';
import api from '../utils/api';
import AutoclaveRow, { InstrumentsAutoclaved } from './AutoclaveRow';

type ConsentCase = {
  id: string;
  patient_name: string;
  patient_id: string;
  student_name: string;
  implant_procedure_type: string;
  status: string;
  procedure_date: string;
  procedure_time: string;
  consent_uploaded: boolean;
  instruments_autoclaved?: InstrumentsAutoclaved;
};

type NurseFilter = 'pending' | 'completed' | 'all';

/** Format "10:00" / "14:00" / "10:00 AM" → "10:00 AM" / "2:00 PM". */
function fmtTime(t: string): string {
  if (!t) return '';
  if (/am|pm/i.test(t)) return t.toUpperCase().replace(/\s+/g, ' ');
  const m = t.match(/^(\d{1,2}):(\d{2})/);
  if (!m) return t;
  const h = parseInt(m[1], 10);
  const mm = m[2];
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
  return `${h12}:${mm} ${suffix}`;
}

export default function NurseCasesScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ nurseFilter?: string }>();
  const initialFilter: NurseFilter =
    params.nurseFilter === 'completed' || params.nurseFilter === 'all' ? (params.nurseFilter as NurseFilter) : 'pending';

  const [filter, setFilter] = useState<NurseFilter>(initialFilter);
  const [searchQuery, setSearchQuery] = useState('');
  const [cases, setCases] = useState<ConsentCase[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/procedures/nurse/consent-cases');
      setCases(res.data.cases || []);
    } catch {
      setCases([]);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  // Keep in sync when nurseFilter query param changes (e.g. navigated from Home tile).
  useEffect(() => {
    if (
      params.nurseFilter === 'pending' ||
      params.nurseFilter === 'completed' ||
      params.nurseFilter === 'all'
    ) {
      setFilter(params.nurseFilter as NurseFilter);
    }
  }, [params.nurseFilter]);

  const filtered = useMemo(() => {
    const base =
      filter === 'pending'
        ? cases.filter((c) => !c.consent_uploaded)
        : filter === 'completed'
          ? cases.filter((c) => c.consent_uploaded)
          : cases;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return base;
    return base.filter((c) =>
      (c.patient_name || '').toLowerCase().includes(q) ||
      (c.student_name || '').toLowerCase().includes(q) ||
      (c.implant_procedure_type || '').toLowerCase().includes(q) ||
      (c.patient_id || '').toLowerCase().includes(q),
    );
  }, [cases, filter, searchQuery]);

  const counts = useMemo(
    () => ({
      pending: cases.filter((c) => !c.consent_uploaded).length,
      completed: cases.filter((c) => c.consent_uploaded).length,
      all: cases.length,
    }),
    [cases],
  );

  const renderCard = ({ item }: { item: ConsentCase }) => {
    const uploaded = item.consent_uploaded;
    return (
      <TouchableOpacity accessibilityRole="button"
        style={styles.card}
        onPress={() => router.push(`/procedures/${item.id}`)}
        activeOpacity={0.85}
        testID={`nurse-case-card-${item.id}`}
      >
        <View style={{ flex: 1 }}>
          <Text style={styles.patientName} numberOfLines={1}>{item.patient_name || 'Patient'}</Text>
          {item.implant_procedure_type ? (
            <Text style={styles.meta} numberOfLines={1}>{item.implant_procedure_type}</Text>
          ) : null}
          <Text style={styles.metaStudent} numberOfLines={1}>
            <Ionicons name="person-outline" size={10} color={THEME.colors.textSecondary} /> {item.student_name || 'Operator'}
          </Text>
          {item.procedure_date ? (
            <Text style={styles.metaDate} numberOfLines={1}>
              <Ionicons name="calendar-outline" size={10} color={THEME.colors.primary} />{' '}
              {format(new Date(item.procedure_date), 'EEE, MMM dd')}
              {item.procedure_time ? ` · ${fmtTime(item.procedure_time)}` : ''}
            </Text>
          ) : null}
          <View style={styles.pillRow}>
            <View style={[styles.pill, uploaded ? styles.pillOk : styles.pillWarn]}>
              <Ionicons
                name={uploaded ? 'checkmark-circle' : 'alert-circle'}
                size={12}
                color={THEME.colors.textInverse}
              />
              <Text style={styles.pillText}>
                {uploaded ? 'Consent form uploaded' : 'Consent form pending'}
              </Text>
            </View>
            <AutoclaveRow
              caseId={item.id}
              procedureDate={item.procedure_date}
              procedureTime={item.procedure_time}
              marked={!!item.instruments_autoclaved?.marked}
              markedAt={item.instruments_autoclaved?.marked_at}
              compact
              onToggled={(next) => {
                setCases((prev) =>
                  prev.map((x) => (x.id === item.id ? { ...x, instruments_autoclaved: next } : x)),
                );
              }}
            />
          </View>
        </View>
        <Ionicons name="chevron-forward" size={20} color={THEME.colors.iconMuted} />
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={[]}>
      <View style={styles.header}>
        <Text accessibilityRole="header" style={styles.headerTitle}>Cases</Text>
      </View>

      {/* Filter chips */}
      <View style={styles.chipsRow}>
        {(['pending', 'completed', 'all'] as NurseFilter[]).map((key) => {
          const active = filter === key;
          const label = key === 'all' ? 'All' : key[0].toUpperCase() + key.slice(1);
          return (
            <TouchableOpacity accessibilityRole="button"
              key={key}
              style={[styles.chip, active && styles.chipActive]}
              onPress={() => setFilter(key)}
              activeOpacity={0.8}
              testID={`nurse-filter-${key}`}
            >
              <Text style={[styles.chipText, active && styles.chipTextActive]}>
                {label}
                <Text style={[styles.chipCount, active && styles.chipCountActive]}> ({counts[key]})</Text>
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Search bar */}
      <View style={styles.searchContainer}>
        <Ionicons name="search" size={18} color={THEME.colors.iconMuted} />
        <TextInput accessibilityLabel={term("Search patient / student / procedure")}
          style={styles.searchInput}
          placeholder={term("Search patient / student / procedure")}
          placeholderTextColor={THEME.colors.placeholder}
          value={searchQuery}
          onChangeText={setSearchQuery}
          testID="nurse-search-input"
        />
        {searchQuery.length > 0 && (
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Clear" onPress={() => setSearchQuery('')} hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}>
            <Ionicons name="close-circle" size={18} color={THEME.colors.iconMuted} />
          </TouchableOpacity>
        )}
      </View>

      {loading ? (
        <View style={styles.centered}>
          <ActivityIndicator color={THEME.colors.primary} />
        </View>
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(c) => c.id}
          renderItem={renderCard}
          contentContainerStyle={{ padding: 16, paddingBottom: 80 }}
          ListEmptyComponent={
            <View style={styles.empty}>
              <Ionicons name="document-text-outline" size={36} color={THEME.colors.iconMuted} />
              <Text style={styles.emptyText}>
                {filter === 'pending'
                  ? 'No cases pending consent upload'
                  : filter === 'completed'
                    ? 'No cases with uploaded consent yet'
                    : 'No cases found'}
              </Text>
            </View>
          }
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                load();
              }}
            />
          }
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: THEME.colors.background },
  header: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 8 },
  headerTitle: { fontSize: 22, fontWeight: '700', color: THEME.colors.primaryDark },
  chipsRow: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    gap: 8,
    marginBottom: 10,
  },
  chip: {
    flex: 1,
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: 999,
    backgroundColor: THEME.colors.surface,
    borderWidth: 1,
    borderColor: THEME.colors.borderStrong,
    alignItems: 'center',
  },
  chipActive: {
    backgroundColor: THEME.colors.primary,
    borderColor: THEME.colors.primary,
  },
  chipText: { fontSize: 12, fontWeight: '700', color: THEME.colors.textBody },
  chipTextActive: { color: THEME.colors.textInverse },
  chipCount: { fontSize: 11, fontWeight: '600', color: THEME.colors.textMuted },
  chipCountActive: { color: THEME.colors.textInverse },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: THEME.colors.surface,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: THEME.colors.border,
    marginBottom: 10,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: THEME.colors.text,
    paddingVertical: 0,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: THEME.colors.surface,
    borderRadius: 12,
    padding: 12,
    marginBottom: 10,
    shadowColor: THEME.colors.black,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 4,
    elevation: 2,
  },
  patientName: { fontSize: 15, fontWeight: '700', color: THEME.colors.primaryDark },
  meta: { fontSize: 12, color: THEME.colors.textSecondary, marginTop: 2 },
  metaStudent: { fontSize: 12, color: THEME.colors.textSecondary, marginTop: 2 },
  metaDate: { fontSize: 12, color: THEME.colors.primary, marginTop: 2, fontWeight: '600' },
  pill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    flexGrow: 0,
    flexShrink: 0,
  },
  pillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 6,
  },
  pillOk: { backgroundColor: THEME.colors.success },
  pillWarn: { backgroundColor: THEME.colors.danger },
  pillText: { color: THEME.colors.textInverse, fontSize: 11, fontWeight: '700', letterSpacing: 0.3 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  empty: { alignItems: 'center', paddingVertical: 48, gap: 8 },
  emptyText: { fontSize: 13, color: THEME.colors.textMuted },
});
