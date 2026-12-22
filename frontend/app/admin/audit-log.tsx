import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, FlatList, ActivityIndicator, RefreshControl, Modal, TextInput, Platform, Share } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import ScrollView from '@/components/KeyboardAwareScrollView';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import api, { getToken } from '../../utils/api';
import { BACKEND_URL } from '../../utils/config';
import { useAuth } from '../../contexts/AuthContext';
import { router } from 'expo-router';
import BackButton from '../../components/BackButton';
import CenteredHeader from '../../components/CenteredHeader';
import { notify } from '../../utils/toast';
import ToastHost from '../../components/ToastHost';
import { EmptyState, ErrorState, ListSkeleton } from '../../components/ListState';
import { loadErrorText } from '../../utils/loadError';

/**
 * HIPAA compliance review screen — Implant In-Charge + Administrator only.
 * Lists every audit row (login / procedure_view / pdf_export / audit_export),
 * with filters for user, action, outcome, and date range, and a CSV export
 * that runs through the protected /api/admin/access-logs/export-csv endpoint.
 *
 * Screen is role-gated on mount: non-privileged users get bounced to Profile.
 */

const ACTIONS = ['login', 'procedure_view', 'pdf_export', 'audit_export'];
const OUTCOMES = ['success', 'failure', 'denied'];
const PAGE = 50;

type LogRow = {
  created_at: string;
  action: string;
  outcome: string;
  user_id?: string;
  user_name?: string;
  user_role?: string;
  resource_type?: string;
  resource_id?: string;
  ip?: string;
  user_agent?: string;
  extra?: Record<string, any>;
};

type UserOption = { id: string; name: string; role: string };

export default function AuditLogScreen() {
  const { user } = useAuth();
  const [rows, setRows] = useState<LogRow[]>([]);
  const [total, setTotal] = useState(0);
  const [skip, setSkip] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [users, setUsers] = useState<UserOption[]>([]);

  // Filters — applied via the gear icon modal
  const [fAction, setFAction] = useState<string>('');
  const [fOutcome, setFOutcome] = useState<string>('');
  const [fUserId, setFUserId] = useState<string>('');
  const [fStart, setFStart] = useState<string>(''); // YYYY-MM-DD
  const [fEnd, setFEnd] = useState<string>('');

  // Role gate — defensive, backend already enforces
  useEffect(() => {
    if (user && user.role !== 'implant_incharge' && user.role !== 'administrator') {
      notify('Access denied', 'Only Implant In-Charge or Administrator roles can view the audit log.');
      router.back();
    }
  }, [user]);

  const buildParams = useCallback((extra: Record<string, any> = {}) => {
    const p: Record<string, any> = { limit: PAGE, ...extra };
    if (fAction) p.action = fAction;
    if (fOutcome) p.outcome = fOutcome;
    if (fUserId) p.user_id = fUserId;
    if (fStart) p.start_date = `${fStart}T00:00:00Z`;
    if (fEnd) {
      // end_date is exclusive upper bound on backend → add a day so the picked
      // date is included in the result set.
      const d = new Date(fEnd + 'T00:00:00Z');
      d.setUTCDate(d.getUTCDate() + 1);
      p.end_date = d.toISOString();
    }
    return p;
  }, [fAction, fOutcome, fUserId, fStart, fEnd]);

  const load = useCallback(async (reset: boolean) => {
    try {
      if (reset) setLoading(true);
      const params = buildParams({ skip: reset ? 0 : skip });
      const res = await api.get('/admin/access-logs', { params });
      const items: LogRow[] = res.data?.items || [];
      setTotal(res.data?.total || 0);
      setRows(prev => (reset ? items : [...prev, ...items]));
      setSkip(reset ? items.length : skip + items.length);
      setLoadError(null);
    } catch (err: any) {
      setLoadError(loadErrorText(err));
      if (!reset) notify('Load failed', 'Could not load more records');
    } finally {
      setLoading(false);
      setLoadingMore(false);
      setRefreshing(false);
    }
  }, [buildParams, skip]);

  useEffect(() => { load(true); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  // Load users for the filter dropdown (once)
  useEffect(() => {
    (async () => {
      try {
        const res = await api.get('/users');
        const list: UserOption[] = (res.data || []).map((u: any) => ({ id: u.id || u._id, name: u.name, role: u.role }));
        setUsers(list);
      } catch {
        // Non-critical
      }
    })();
  }, []);

  const applyFilters = () => {
    setFilterOpen(false);
    setSkip(0);
    load(true);
  };

  const resetFilters = () => {
    setFAction(''); setFOutcome(''); setFUserId(''); setFStart(''); setFEnd('');
  };

  const loadMore = () => {
    if (loadingMore || loading || rows.length >= total) return;
    setLoadingMore(true);
    load(false);
  };

  const exportCsv = async () => {
    setExportBusy(true);
    try {
      const qs = new URLSearchParams();
      if (fAction) qs.append('action', fAction);
      if (fOutcome) qs.append('outcome', fOutcome);
      if (fUserId) qs.append('user_id', fUserId);
      if (fStart) qs.append('start_date', `${fStart}T00:00:00Z`);
      if (fEnd) {
        const d = new Date(fEnd + 'T00:00:00Z');
        d.setUTCDate(d.getUTCDate() + 1);
        qs.append('end_date', d.toISOString());
      }
      const url = `${BACKEND_URL}/api/admin/access-logs/export-csv?${qs.toString()}`;
      const token = (await getToken('access_token')) || '';

      if (Platform.OS === 'web') {
        const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
        if (!res.ok) throw new Error('Export failed');
        const blob = await res.blob();
        const blobUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = `access_logs_${new Date().toISOString().slice(0, 10)}.csv`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
      } else {
        const dest = `${FileSystem.cacheDirectory}access_logs_${Date.now()}.csv`;
        const r = await FileSystem.downloadAsync(url, dest, { headers: { Authorization: `Bearer ${token}` } });
        if (r.status !== 200) throw new Error('Export failed');
        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(r.uri, { mimeType: 'text/csv', dialogTitle: 'Save audit log CSV' });
        } else {
          await Share.share({ url: r.uri });
        }
      }
    } catch (err: any) {
      notify('Export failed', err?.message || 'Could not export CSV');
    } finally {
      setExportBusy(false);
    }
  };

  const activeFilterCount = [fAction, fOutcome, fUserId, fStart, fEnd].filter(Boolean).length;

  const renderRow = ({ item }: { item: LogRow }) => {
    const d = new Date(item.created_at);
    const when = d.toLocaleString();
    const actionColor = item.outcome === 'failure' ? '#D32F2F' : item.outcome === 'denied' ? '#E65100' : '#2E7D32';
    const actionIcon: any = {
      login: 'log-in-outline',
      procedure_view: 'eye-outline',
      pdf_export: 'document-text-outline',
      audit_export: 'cloud-download-outline',
    }[item.action] || 'ellipse-outline';

    return (
      <View style={styles.row} testID={`audit-row-${item.action}`}>
        <View style={[styles.iconPill, { backgroundColor: actionColor + '1A' }]}>
          <Ionicons name={actionIcon} size={18} color={actionColor} />
        </View>
        <View style={{ flex: 1 }}>
          <View style={styles.rowTitleLine}>
            <Text style={styles.rowAction}>{item.action.replace(/_/g, ' ')}</Text>
            <View style={[styles.outcomePill, { backgroundColor: actionColor + '22', borderColor: actionColor + '55' }]}>
              <Text style={[styles.outcomeText, { color: actionColor }]}>{item.outcome}</Text>
            </View>
          </View>
          <Text style={styles.rowSub}>
            {item.user_name || '—'}
            {item.user_role ? ` · ${item.user_role}` : ''}
          </Text>
          {item.resource_type ? (
            <Text style={styles.rowMeta} numberOfLines={1}>
              {item.resource_type}
              {item.resource_id ? ` · ${item.resource_id.slice(-8)}` : ''}
              {item.extra?.patient_name ? ` · ${item.extra.patient_name}` : ''}
            </Text>
          ) : null}
          <Text style={styles.rowWhen}>
            {when}{item.ip ? ` · ${item.ip}` : ''}
          </Text>
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <CenteredHeader
        title="Audit Log"
        subtitle={loading ? 'Loading…' : `${total.toLocaleString()} records · retained 180 days`}
        rightAction={
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <TouchableOpacity accessibilityRole="button"
              style={styles.iconBtn}
              onPress={() => setFilterOpen(true)}
              testID="audit-filter-btn"
            >
              <Ionicons name="options-outline" size={22} color="#1565C0" />
              {activeFilterCount > 0 && (
                <View style={styles.badge}><Text style={styles.badgeText}>{activeFilterCount}</Text></View>
              )}
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Download"
              style={styles.iconBtn}
              onPress={exportCsv}
              disabled={exportBusy}
              testID="audit-export-btn"
            >
              {exportBusy ? <ActivityIndicator color="#1565C0" /> : <Ionicons name="cloud-download-outline" size={22} color="#1565C0" />}
            </TouchableOpacity>
          </View>
        }
      />

      {activeFilterCount > 0 && (
        <View style={styles.activeFiltersBar}>
          <Ionicons name="funnel" size={14} color="#1565C0" />
          <Text style={styles.activeFiltersText}>
            {activeFilterCount} filter{activeFilterCount > 1 ? 's' : ''} active
          </Text>
          <TouchableOpacity accessibilityRole="button" onPress={() => { resetFilters(); setSkip(0); load(true); }}>
            <Text style={styles.clearText}>Clear</Text>
          </TouchableOpacity>
        </View>
      )}

      {loading && rows.length === 0 ? (
        <ListSkeleton />
      ) : loadError && rows.length === 0 ? (
        <ErrorState message={loadError} onRetry={() => load(true)} />
      ) : rows.length === 0 ? (
        <EmptyState icon="file-tray-outline" title="No audit records match these filters" />
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(it, idx) => `${it.created_at}-${idx}`}
          renderItem={renderRow}
          contentContainerStyle={{ padding: 12, paddingBottom: 24 }}
          ItemSeparatorComponent={() => <View style={{ height: 8 }} />}
          onEndReached={loadMore}
          onEndReachedThreshold={0.3}
          ListFooterComponent={loadingMore ? <ActivityIndicator style={{ margin: 14 }} color="#1565C0" /> : null}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); setSkip(0); load(true); }} />
          }
        />
      )}

      {/* Filter modal */}
      <Modal visible={filterOpen} transparent animationType="slide" onRequestClose={() => setFilterOpen(false)}>
<ToastHost />
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text accessibilityRole="header" style={styles.modalTitle}>Filter audit log</Text>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close" onPress={() => setFilterOpen(false)} testID="audit-filter-close">
                <Ionicons name="close" size={22} color="#607D8B" />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: 480 }}>
              <Text style={styles.fLabel}>Action</Text>
              <View style={styles.pillRow}>
                {ACTIONS.map(a => (
                  <TouchableOpacity accessibilityRole="button"
                    key={a}
                    style={[styles.pill, fAction === a && styles.pillActive]}
                    onPress={() => setFAction(fAction === a ? '' : a)}
                    testID={`audit-filter-action-${a}`}
                  >
                    <Text style={[styles.pillText, fAction === a && styles.pillTextActive]}>{a.replace(/_/g, ' ')}</Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={styles.fLabel}>Outcome</Text>
              <View style={styles.pillRow}>
                {OUTCOMES.map(o => (
                  <TouchableOpacity accessibilityRole="button"
                    key={o}
                    style={[styles.pill, fOutcome === o && styles.pillActive]}
                    onPress={() => setFOutcome(fOutcome === o ? '' : o)}
                    testID={`audit-filter-outcome-${o}`}
                  >
                    <Text style={[styles.pillText, fOutcome === o && styles.pillTextActive]}>{o}</Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={styles.fLabel}>User</Text>
              <View style={styles.userList}>
                <TouchableOpacity accessibilityRole="button"
                  style={[styles.userRow, !fUserId && styles.userRowActive]}
                  onPress={() => setFUserId('')}
                >
                  <Text style={[styles.userRowText, !fUserId && styles.userRowTextActive]}>All users</Text>
                </TouchableOpacity>
                {users.map(u => (
                  <TouchableOpacity accessibilityRole="button"
                    key={u.id}
                    style={[styles.userRow, fUserId === u.id && styles.userRowActive]}
                    onPress={() => setFUserId(u.id)}
                    testID={`audit-filter-user-${u.id}`}
                  >
                    <Text style={[styles.userRowText, fUserId === u.id && styles.userRowTextActive]} numberOfLines={1}>
                      {u.name}
                      <Text style={styles.userRoleText}> · {u.role}</Text>
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={styles.fLabel}>Date range (YYYY-MM-DD)</Text>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <TextInput accessibilityLabel="From"
                  style={[styles.input, { flex: 1 }]}
                  value={fStart}
                  onChangeText={setFStart}
                  placeholder="From"
                  placeholderTextColor="#B0BEC5"
                  autoCapitalize="none"
                  autoCorrect={false}
                  testID="audit-filter-start"
                />
                <TextInput
                  style={[styles.input, { flex: 1 }]}
                  value={fEnd}
                  onChangeText={setFEnd}
                  placeholder="To"
                  placeholderTextColor="#B0BEC5"
                  autoCapitalize="none"
                  autoCorrect={false}
                  testID="audit-filter-end"
                />
              </View>
            </ScrollView>

            <View style={styles.modalFooter}>
              <TouchableOpacity accessibilityRole="button" style={[styles.modalBtn, styles.btnNeutral]} onPress={() => { resetFilters(); }}>
                <Text style={styles.btnNeutralText}>Reset</Text>
              </TouchableOpacity>
              <TouchableOpacity accessibilityRole="button" style={[styles.modalBtn, styles.btnPrimary]} onPress={applyFilters} testID="audit-filter-apply">
                <Text style={styles.btnPrimaryText}>Apply</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#F5F8FC' },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, backgroundColor: '#FFF', borderBottomWidth: 1, borderBottomColor: '#E0E7EE' },
  title: { fontSize: 20, fontWeight: '800', color: '#0D47A1' },
  subtitle: { fontSize: 12, color: '#607D8B', marginTop: 2 },
  iconBtn: { padding: 10, borderRadius: 10, backgroundColor: '#E3F2FD' },
  badge: { position: 'absolute', top: -4, right: -4, backgroundColor: '#E65100', borderRadius: 999, minWidth: 16, height: 16, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: '#FFF', fontSize: 11, fontWeight: '800' },
  activeFiltersBar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 8, backgroundColor: '#E3F2FD' },
  activeFiltersText: { flex: 1, fontSize: 12.5, fontWeight: '600', color: '#1565C0' },
  clearText: { fontSize: 12.5, fontWeight: '700', color: '#E65100' },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 30 },
  emptyText: { fontSize: 13, color: '#78909C', textAlign: 'center' },
  row: { flexDirection: 'row', gap: 12, padding: 12, backgroundColor: '#FFF', borderRadius: 12, borderWidth: 1, borderColor: '#E8EEF5' },
  iconPill: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  rowTitleLine: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 2 },
  rowAction: { fontSize: 13.5, fontWeight: '800', color: '#0D47A1', textTransform: 'capitalize', flex: 1 },
  outcomePill: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, borderWidth: 1 },
  outcomeText: { fontSize: 12, fontWeight: '800', letterSpacing: 0.3, textTransform: 'uppercase' },
  rowSub: { fontSize: 12.5, color: '#37474F', fontWeight: '600' },
  rowMeta: { fontSize: 12, color: '#546E7A', marginTop: 2 },
  rowWhen: { fontSize: 12, color: '#90A4AE', marginTop: 4 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(13,71,161,0.35)', justifyContent: 'flex-end' },
  modalSheet: { backgroundColor: '#FFF', borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, maxHeight: '85%' },
  modalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  modalTitle: { fontSize: 17, fontWeight: '800', color: '#0D47A1' },
  fLabel: { fontSize: 12, fontWeight: '800', color: '#1565C0', marginTop: 12, marginBottom: 6, letterSpacing: 0.4, textTransform: 'uppercase' },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pill: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: '#CFD8DC', backgroundColor: '#FFF' },
  pillActive: { borderColor: '#1565C0', backgroundColor: '#E3F2FD' },
  pillText: { fontSize: 12.5, fontWeight: '600', color: '#546E7A', textTransform: 'capitalize' },
  pillTextActive: { color: '#0D47A1' },
  userList: { borderWidth: 1, borderColor: '#E0E7EE', borderRadius: 10, maxHeight: 220, overflow: 'hidden' },
  userRow: { paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#F0F4F8' },
  userRowActive: { backgroundColor: '#E3F2FD' },
  userRowText: { fontSize: 13, color: '#37474F', fontWeight: '600' },
  userRowTextActive: { color: '#0D47A1' },
  userRoleText: { fontSize: 12, color: '#78909C', fontWeight: '500' },
  input: { borderWidth: 1.5, borderColor: '#D0DCE8', borderRadius: 10, padding: 12, fontSize: 14, backgroundColor: '#F8FAFC', marginTop: 4 },
  modalFooter: { flexDirection: 'row', gap: 10, marginTop: 14 },
  modalBtn: { flex: 1, paddingVertical: 12, borderRadius: 10, alignItems: 'center' },
  btnNeutral: { backgroundColor: '#ECEFF1' },
  btnNeutralText: { fontSize: 14, fontWeight: '700', color: '#546E7A' },
  btnPrimary: { backgroundColor: '#1565C0' },
  btnPrimaryText: { fontSize: 14, fontWeight: '700', color: '#FFF' },
});
