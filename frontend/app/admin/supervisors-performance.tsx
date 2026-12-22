/**
 * Full Supervisor Performance directory — reached from the dashboard's
 * "Show more" button under the top-3 preview. Search-as-you-type filter
 * on supervisor name so this stays usable as the faculty roster grows.
 */
import { THEME } from '@/constants/theme';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  RefreshControl,
} from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import ScrollView from '@/components/KeyboardAwareScrollView';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import api from '../../utils/api';
import { useAuth } from '../../contexts/AuthContext';
import { getDepartmentBadgeColors, resolveUserDepartments, DepartmentItem } from '../../utils/departmentBadge';
import { EmptyState, ErrorState, ListSkeleton } from '../../components/ListState';
import { loadErrorText } from '../../utils/loadError';

type SupervisorRow = {
  supervisor_id: string;
  supervisor_name: string;
  total: number;
  approved: number;
  pending: number;
  rejected?: number;
  department_name?: string | null;
  department_color?: string | null;
  departments?: DepartmentItem[];
};

export default function SupervisorsPerformanceScreen() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const canAccess = user?.role === 'implant_incharge' || user?.role === 'administrator' || user?.role === 'supervisor';

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [rows, setRows] = useState<SupervisorRow[]>([]);
  const [query, setQuery] = useState('');

  const [selectedDept, setSelectedDept] = useState<string>('all');

  const load = useCallback(async () => {
    try {
      const res = await api.get('/dashboard/stats');
      setRows((res.data?.supervisor_stats || []).filter((sp: SupervisorRow) => sp.supervisor_name));
      setLoadError(null);
    } catch (e) {
      setLoadError(loadErrorText(e));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { if (canAccess) load(); else if (!authLoading) setLoading(false); }, [canAccess, authLoading, load]);

  const departments = useMemo(() => {
    const set = new Set<string>();
    rows.forEach((r) => {
      resolveUserDepartments(r).forEach((d) => {
        if (d.department_name) set.add(d.department_name);
      });
    });
    return Array.from(set).sort();
  }, [rows]);

  const hasUnassigned = useMemo(() => rows.some((r) => resolveUserDepartments(r).length === 0), [rows]);

  const deptColorByName = useMemo(() => {
    const map: Record<string, string> = {};
    rows.forEach((r) => {
      resolveUserDepartments(r).forEach((d) => {
        if (d.department_name && d.department_color && !map[d.department_name]) {
          map[d.department_name] = d.department_color;
        }
      });
    });
    return map;
  }, [rows]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = [...rows].sort((a, b) => (b.approved || 0) - (a.approved || 0));
    if (selectedDept !== 'all') {
      if (selectedDept === 'unassigned') {
        list = list.filter((r) => resolveUserDepartments(r).length === 0);
      } else {
        list = list.filter((r) =>
          resolveUserDepartments(r).some((d) => d.department_name === selectedDept)
        );
      }
    }
    if (!q) return list;
    return list.filter((r) => (r.supervisor_name || '').toLowerCase().includes(q));
  }, [rows, query, selectedDept]);

  if (authLoading || loading) {
    return <SafeAreaView style={s.c}><ListSkeleton /></SafeAreaView>;
  }

  if (!canAccess) {
    return (
      <SafeAreaView style={s.c}>
        <View style={s.blockedCard}>
          <Ionicons name="lock-closed-outline" size={36} color={THEME.colors.danger} />
          <Text style={s.blockedTitle}>Access denied</Text>
          <Text style={s.blockedBody}>Only Supervisor, Implant In-Charge and Administrator accounts can view supervisor performance.</Text>
          <TouchableOpacity accessibilityRole="button" style={s.blockedBtn} onPress={() => router.back()}><Text style={s.blockedBtnT}>Go back</Text></TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={s.c} edges={['top', 'bottom']}>
      <View style={s.h}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back" onPress={() => router.back()} style={{ padding: 8 }} data-testid="supervisors-perf-back" testID="supervisors-perf-back">
          <Ionicons name="arrow-back" size={22} color={THEME.colors.purple} />
        </TouchableOpacity>
        <View style={{ flex: 1, marginLeft: 8 }}>
          <Text style={s.title}>Supervisor Performance</Text>
          <Text style={s.sub}>{rows.length} supervisor{rows.length === 1 ? '' : 's'}</Text>
        </View>
      </View>

      <View style={s.searchBox}>
        <Ionicons name="search" size={16} color={THEME.colors.textMuted} />
        <TextInput accessibilityLabel="Search supervisor by name"
          style={s.searchInput}
          placeholder="Search supervisor by name"
          value={query}
          onChangeText={setQuery}
          autoCapitalize="none"
          data-testid="supervisors-perf-search"
          testID="supervisors-perf-search"
        />
        {query.length > 0 && (
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Clear" onPress={() => setQuery('')} data-testid="supervisors-perf-search-clear">
            <Ionicons name="close-circle" size={16} color={THEME.colors.iconMuted} />
          </TouchableOpacity>
        )}
      </View>

      {(departments.length > 0 || hasUnassigned) && (
        <View style={{ height: 48 }}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={s.deptFilterBar}
          >
            <TouchableOpacity accessibilityRole="button"
              style={[s.deptChip, selectedDept === 'all' && s.deptChipActive]}
              onPress={() => setSelectedDept('all')}
              data-testid="dept-filter-all"
            >
              <Text style={[s.deptChipText, selectedDept === 'all' && s.deptChipTextActive]}>
                All ({rows.length})
              </Text>
            </TouchableOpacity>
            {departments.map((dept) => {
              const count = rows.filter((r) => r.department_name === dept).length;
              const active = selectedDept === dept;
              const color = deptColorByName[dept] || THEME.colors.purpleBorder;
              return (
                <TouchableOpacity accessibilityRole="button"
                  key={dept}
                  style={[s.deptChip, active && { backgroundColor: color, borderColor: color }]}
                  onPress={() => setSelectedDept(dept)}
                  data-testid={`dept-filter-${dept}`}
                >
                  {!active && <View style={[s.deptChipDot, { backgroundColor: color }]} />}
                  <Text style={[s.deptChipText, active && s.deptChipTextActiveDark]}>
                    {dept} ({count})
                  </Text>
                </TouchableOpacity>
              );
            })}
            {hasUnassigned && (
              <TouchableOpacity accessibilityRole="button"
                style={[s.deptChip, selectedDept === 'unassigned' && s.deptChipActive]}
                onPress={() => setSelectedDept('unassigned')}
                data-testid="dept-filter-unassigned"
              >
                <Text style={[s.deptChipText, selectedDept === 'unassigned' && s.deptChipTextActive]}>
                  Unassigned ({rows.filter((r) => !r.department_name).length})
                </Text>
              </TouchableOpacity>
            )}
          </ScrollView>
        </View>
      )}

      <ScrollView
        contentContainerStyle={{ padding: 16, paddingTop: 8, paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} />}
      >
        {filtered.length === 0 ? (
          loadError && rows.length === 0
            ? <ErrorState message={loadError} onRetry={() => { setLoading(true); load(); }} />
            : <EmptyState icon="ribbon-outline" title={query || selectedDept !== 'all' ? 'No supervisors match your filter' : 'No supervisor data yet'} />
        ) : (
          filtered.map((sp, idx) => {
            const decided = (sp.approved || 0) + (sp.rejected || 0);
            const approvalRate = decided > 0 ? Math.round(((sp.approved || 0) / decided) * 100) : null;
            return (
              <TouchableOpacity accessibilityRole="button"
                key={sp.supervisor_id}
                style={s.card}
                activeOpacity={0.7}
                onPress={() => router.push(`/admin/supervisor/${sp.supervisor_id}`)}
                data-testid={`supervisors-perf-row-${idx}`}
              >
                <View style={s.rank}><Text style={s.rankT}>#{idx + 1}</Text></View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.name} numberOfLines={1} ellipsizeMode="tail">{sp.supervisor_name}</Text>
                  {resolveUserDepartments(sp).length > 0 ? (
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 2, marginBottom: 2 }}>
                      {resolveUserDepartments(sp).map((d: DepartmentItem, i: number) => {
                        const colors = getDepartmentBadgeColors(d.department_color);
                        return (
                          <View key={d.department_id || i} style={[s.deptTag, { backgroundColor: colors.bg, borderColor: colors.border, borderWidth: 1 }]}>
                            <View style={[s.deptChipDot, { backgroundColor: colors.dot }]} />
                            <Text style={[s.deptText, { color: colors.text }]} numberOfLines={1}>{d.department_name}</Text>
                          </View>
                        );
                      })}
                    </View>
                  ) : null}
                  <View style={s.stats}>
                    <View style={s.chip}><Text style={[s.chipT, { color: THEME.colors.primary }]}>{sp.total} cases</Text></View>
                    <View style={s.chip}><Text style={[s.chipT, { color: THEME.colors.success }]}>{sp.approved} approved</Text></View>
                    <View style={s.chip}><Text style={[s.chipT, { color: THEME.colors.warning }]}>{sp.pending} pending</Text></View>
                    {approvalRate !== null && (
                      <View style={s.chip}><Text style={[s.chipT, { color: THEME.colors.purple }]}>{approvalRate}% approval</Text></View>
                    )}
                  </View>
                </View>
                <Ionicons name="chevron-forward" size={18} color={THEME.colors.iconMuted} />
              </TouchableOpacity>
            );
          })
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  c: { flex: 1, backgroundColor: THEME.colors.background },
  h: { flexDirection: 'row', alignItems: 'center', padding: 12, backgroundColor: THEME.colors.surface, borderBottomWidth: 1, borderBottomColor: THEME.colors.border },
  title: { fontSize: 16, fontWeight: '800', color: THEME.colors.primaryDark },
  sub: { fontSize: 12, color: THEME.colors.textSecondary, marginTop: 2 },
  searchBox: {
    flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: THEME.colors.surface,
    marginHorizontal: 16, marginTop: 12, marginBottom: 8, paddingHorizontal: 12, paddingVertical: 10,
    borderRadius: 10, borderWidth: 1, borderColor: THEME.colors.borderStrong,
  },
  deptFilterBar: {
    paddingHorizontal: 16,
    paddingVertical: 4,
    gap: 8,
    alignItems: 'center',
  },
  deptChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    backgroundColor: THEME.colors.surface,
    borderWidth: 1,
    borderColor: THEME.colors.borderStrong,
  },
  deptChipDot: { width: 7, height: 7, borderRadius: 3.5 },
  deptChipActive: {
    backgroundColor: THEME.colors.purple,
    borderColor: THEME.colors.purple,
  },
  deptChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: THEME.colors.textBody,
  },
  deptChipTextActive: {
    color: THEME.colors.textInverse,
  },
  // Department chips fill with a pastel color — dark text stays readable
  // on top, unlike the white text used for the generic "All" chip fill.
  deptChipTextActiveDark: {
    color: THEME.colors.textBody,
  },
  searchInput: { flex: 1, fontSize: 14, color: THEME.colors.text },
  empty: { fontSize: 13, color: THEME.colors.textMuted, textAlign: 'center', marginTop: 40 },
  card: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: THEME.colors.surface, borderRadius: 14,
    padding: 10, paddingRight: 8, marginBottom: 8, gap: 8, borderWidth: 1, borderColor: THEME.colors.border,
    shadowColor: THEME.colors.surfaceDark, shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.04, shadowRadius: 3, elevation: 1,
  },
  rank: { width: 32, height: 32, borderRadius: 16, backgroundColor: THEME.colors.purpleLight, justifyContent: 'center', alignItems: 'center' },
  rankT: { fontSize: 12, fontWeight: '800', color: THEME.colors.purple },
  name: { fontSize: 14, fontWeight: '700', color: THEME.colors.text },
  deptTag: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: 7, paddingVertical: 2, borderRadius: 12, alignSelf: 'flex-start',
    marginRight: 4, marginBottom: 4, maxWidth: '100%',
  },
  deptText: { fontSize: 12, fontWeight: '700' },
  stats: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 2 },
  chip: { backgroundColor: THEME.colors.background, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2.5, marginRight: 4, marginBottom: 4 },
  chipT: { fontSize: 11, fontWeight: '700' },
  blockedCard: { margin: 24, backgroundColor: THEME.colors.surface, borderRadius: 14, padding: 24, alignItems: 'center', gap: 10 },
  blockedTitle: { fontSize: 16, fontWeight: '800', color: THEME.colors.danger },
  blockedBody: { fontSize: 13, color: THEME.colors.textSecondary, textAlign: 'center' },
  blockedBtn: { marginTop: 8, backgroundColor: THEME.colors.primary, borderRadius: 10, paddingVertical: 10, paddingHorizontal: 20 },
  blockedBtnT: { color: THEME.colors.textInverse, fontWeight: '700', fontSize: 13 },
});
