import { THEME } from '@/constants/theme';
import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, Linking, RefreshControl } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import ScrollView from '@/components/KeyboardAwareScrollView';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import api from '../../utils/api';
import CenteredHeader from '../../components/CenteredHeader';
import { formatISTDate, formatISTTime } from '../../utils/istTime';
import { notify } from '../../utils/toast';
import { EmptyState, ErrorState, ListSkeleton } from '../../components/ListState';
import { loadErrorText } from '../../utils/loadError';

// Super-admin inbox for "Request access" submissions (iOS replaces
// self-registration with this form — see utils/storePolicy).

type AccessRequest = {
  id: string;
  name: string;
  email: string;
  phone: string;
  institution_type: 'college' | 'clinic';
  institution_name: string;
  city: string;
  designation?: string | null;
  team_size?: string | null;
  message?: string | null;
  platform?: string | null;
  status: string;
  created_at: string;
};

const STATUSES = ['new', 'contacted', 'quoted', 'onboarded', 'closed'] as const;
const STATUS_COLORS: Record<string, { fg: string; bg: string }> = {
  new: { fg: THEME.colors.primary, bg: THEME.colors.primaryLight },
  contacted: { fg: THEME.colors.purple, bg: THEME.colors.purpleLight },
  quoted: { fg: THEME.colors.warning, bg: THEME.colors.warningLight },
  onboarded: { fg: THEME.colors.success, bg: THEME.colors.successLight },
  closed: { fg: THEME.colors.textSecondary, bg: THEME.colors.surfaceMuted },
};

export default function AccessRequestsScreen() {
  const [items, setItems] = useState<AccessRequest[]>([]);
  const [filter, setFilter] = useState<string>('new');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async (f: string) => {
    try {
      const { data } = await api.get('/admin/access-requests', { params: f === 'all' ? {} : { status: f } });
      setItems(data || []);
      setLoadError(null);
    } catch (e: any) {
      setItems([]);
      setLoadError(loadErrorText(e));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(filter); }, [load, filter]));

  const setStatus = async (id: string, status: string) => {
    try {
      await api.patch(`/admin/access-requests/${id}`, { status });
      setItems((prev) => (filter === 'all' ? prev.map((r) => (r.id === id ? { ...r, status } : r)) : prev.filter((r) => r.id !== id)));
    } catch (e: any) {
      notify('Could not update', e?.response?.data?.detail || 'Please try again');
    }
  };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <CenteredHeader title="Access Requests" subtitle="Colleges & clinics asking to join" fallback="/super-admin-dashboard" />
      <View style={s.filters}>
        {(['all', ...STATUSES] as string[]).map((f) => (
          <TouchableOpacity accessibilityRole="button" key={f} style={[s.filter, filter === f && s.filterActive]} onPress={() => { setLoading(true); setFilter(f); }}>
            <Text style={[s.filterText, filter === f && { color: THEME.colors.textInverse }]}>{f[0].toUpperCase() + f.slice(1)}</Text>
          </TouchableOpacity>
        ))}
      </View>
      {loading ? (
        <ListSkeleton />
      ) : (
        <ScrollView
          contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(filter); }} />}
        >
          {items.length === 0 && (loadError
            ? <ErrorState message={loadError} onRetry={() => { setLoading(true); load(filter); }} />
            : <EmptyState icon="mail-open-outline" title={`No ${filter === 'all' ? '' : filter + ' '}requests`} />)}
          {items.map((r) => {
            const c = STATUS_COLORS[r.status] || STATUS_COLORS.closed;
            return (
              <View key={r.id} style={s.card} testID={`access-request-${r.id}`}>
                <View style={s.cardTop}>
                  <Ionicons name={r.institution_type === 'college' ? 'school-outline' : 'medkit-outline'} size={20} color={THEME.colors.primary} />
                  <Text style={s.inst} numberOfLines={2}>{r.institution_name}</Text>
                  <View style={[s.pill, { backgroundColor: c.bg }]}><Text style={[s.pillText, { color: c.fg }]}>{r.status}</Text></View>
                </View>
                <Text style={s.meta}>
                  {r.institution_type === 'college' ? 'Dental college' : 'Dental clinic'} · {r.city}{r.team_size ? ` · ${r.team_size}` : ''}
                </Text>
                <Text style={s.person}>{r.name}{r.designation ? `, ${r.designation}` : ''}</Text>
                {!!r.message && <Text style={s.message}>{r.message}</Text>}
                <Text style={s.when}>{formatISTDate(r.created_at)}, {formatISTTime(r.created_at)} IST{r.platform ? ` · via ${r.platform}` : ''}</Text>
                <View style={s.actions}>
                  <TouchableOpacity accessibilityRole="button" style={s.action} onPress={() => Linking.openURL(`tel:${r.phone}`)}>
                    <Ionicons name="call-outline" size={16} color={THEME.colors.primary} /><Text style={s.actionText}>{r.phone}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity accessibilityRole="button" style={s.action} onPress={() => Linking.openURL(`mailto:${r.email}`)}>
                    <Ionicons name="mail-outline" size={16} color={THEME.colors.primary} /><Text style={s.actionText} numberOfLines={1}>{r.email}</Text>
                  </TouchableOpacity>
                </View>
                <View style={s.statusRow}>
                  {STATUSES.filter((st) => st !== r.status).map((st) => (
                    <TouchableOpacity accessibilityRole="button" key={st} style={s.statusBtn} onPress={() => setStatus(r.id, st)}>
                      <Text style={s.statusBtnText}>Mark {st}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            );
          })}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: THEME.colors.background },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingHorizontal: 16, paddingTop: 8 },
  filter: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, backgroundColor: THEME.colors.surface, borderWidth: 1, borderColor: THEME.colors.borderStrong },
  filterActive: { backgroundColor: THEME.colors.primary, borderColor: THEME.colors.primary },
  filterText: { fontSize: 12, fontWeight: '600', color: THEME.colors.textBody },
  empty: { textAlign: 'center', color: THEME.colors.textMuted, marginTop: 40 },
  card: { backgroundColor: THEME.colors.surface, borderRadius: 14, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: THEME.colors.border },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  inst: { flex: 1, fontSize: 16, fontWeight: '700', color: THEME.colors.text },
  pill: { borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3 },
  pillText: { fontSize: 11, fontWeight: '700', textTransform: 'capitalize' },
  meta: { fontSize: 13, color: THEME.colors.textSecondary, marginTop: 4 },
  person: { fontSize: 14, color: THEME.colors.text, marginTop: 6, fontWeight: '600' },
  message: { fontSize: 13, color: THEME.colors.textBody, marginTop: 6, fontStyle: 'italic' },
  when: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 6 },
  actions: { flexDirection: 'row', gap: 8, marginTop: 10 },
  action: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 8, paddingHorizontal: 10, borderRadius: 10, backgroundColor: THEME.colors.primaryLight },
  actionText: { fontSize: 12, color: THEME.colors.primary, fontWeight: '600', flexShrink: 1 },
  statusRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  statusBtn: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, borderWidth: 1, borderColor: THEME.colors.borderStrong },
  statusBtnText: { fontSize: 12, color: THEME.colors.textBody, fontWeight: '600' },
});
