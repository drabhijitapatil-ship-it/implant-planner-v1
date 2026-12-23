/**
 * iter-342 Phase C — Implant Survival Analytics Dashboard
 *
 * Full analytics dashboard for Administrator + Implant In-Charge.
 * Widgets:
 *   - Summary counters (Placed / Active / Failed / Replacement Success%)
 *   - Filters (date range, system, tooth bucket)
 *   - Bar charts (by system, by tooth bucket, failure reasons)
 *   - Monthly time-series (placed vs failed vs survival%)
 *   - CSV export
 *
 * Role gate: administrator + implant_incharge only (403 otherwise).
 */
import { term } from '@/utils/clinic';
import { THEME } from '@/constants/theme';
import React, { useEffect, useState, useCallback } from 'react';
import { View, Text, StyleSheet, TextInput, ActivityIndicator, Platform } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import ScrollView from '@/components/KeyboardAwareScrollView';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import api, { getToken } from '../../utils/api';
import { useAuth } from '../../contexts/AuthContext';
import { notify } from '../../utils/toast';

type Counters = {
  placed: number; active: number; failed: number;
  replaced_success: number; replaced_refailed: number;
  treatment_ended?: number;
};
type Rates = { survival_rate: number; replacement_success_rate: number };
type SystemRow = { system: string; placed: number; active: number; failed: number; replaced: number; survival_rate: number };
type ToothRow = { bucket: string; placed: number; active: number; failed: number; replaced: number; survival_rate: number };
type ReasonRow = { reason: string; count: number };
type MonthRow = { month: string; placed: number; failed: number; survival_rate: number | null };
type ProcTypeRow = {
  procedure_type: string; placed: number; active: number; failed: number;
  replaced: number; treatment_ended: number; failure_rate: number; survival_rate: number;
};

const TOOTH_BUCKET_LABEL: Record<string, string> = {
  anterior_max: 'Anterior maxilla',
  posterior_max: 'Posterior maxilla',
  anterior_mand: 'Anterior mandible',
  posterior_mand: 'Posterior mandible',
  unknown: 'Unknown',
};

export default function SurvivalAnalyticsScreen() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  // iter-348: dashboard now accessible to all clinical roles.
  //   - administrator / implant_incharge → full institutional view + CSV export
  //   - supervisor → cases they oversee (read-only)
  //   - student → their own cases only (read-only)
  //   - nurse → blocked
  const canAccess = user?.role === 'implant_incharge'
    || user?.role === 'administrator'
    || user?.role === 'supervisor'
    || user?.role === 'student';
  const canExport = user?.role === 'implant_incharge' || user?.role === 'administrator';

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [counters, setCounters] = useState<Counters | null>(null);
  const [rates, setRates] = useState<Rates | null>(null);
  const [bySystem, setBySystem] = useState<SystemRow[]>([]);
  const [byTooth, setByTooth] = useState<ToothRow[]>([]);
  const [reasons, setReasons] = useState<ReasonRow[]>([]);
  const [timeSeries, setTimeSeries] = useState<MonthRow[]>([]);
  const [byProcType, setByProcType] = useState<ProcTypeRow[]>([]);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [systemFilter, setSystemFilter] = useState('');
  const [toothBucket, setToothBucket] = useState('');

  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      const params: any = {};
      if (fromDate) params.from_date = fromDate;
      if (toDate) params.to_date = toDate;
      if (systemFilter) params.system = systemFilter;
      if (toothBucket) params.tooth_bucket = toothBucket;
      const res = await api.get('/analytics/survival', { params });
      setCounters(res.data?.counters || null);
      setRates(res.data?.rates || null);
      setBySystem(res.data?.by_system || []);
      setByTooth(res.data?.by_tooth || []);
      setReasons(res.data?.failure_reasons || []);
      setTimeSeries(res.data?.time_series || []);
      setByProcType(res.data?.by_procedure_type || []);
    } catch (e: any) {
      notify('Failed to load analytics', e?.response?.data?.detail || 'Please try again');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [fromDate, toDate, systemFilter, toothBucket]);

  useEffect(() => { if (canAccess) load(); else if (!authLoading) setLoading(false); }, [canAccess, authLoading, load]);

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      const params = new URLSearchParams();
      if (fromDate) params.set('from_date', fromDate);
      if (toDate) params.set('to_date', toDate);
      if (systemFilter) params.set('system', systemFilter);
      if (toothBucket) params.set('tooth_bucket', toothBucket);
      const url = `${(api.defaults.baseURL || '').replace(/\/$/, '')}/analytics/survival/export.csv?${params.toString()}`;
      const token = await getToken('access_token');
      const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) {
        notify('Export failed', `Server returned ${res.status}`);
        return;
      }
      const blob = await res.blob();
      if (Platform.OS === 'web') {
        const a = document.createElement('a');
        const objUrl = URL.createObjectURL(blob);
        a.href = objUrl;
        a.download = `implanr-survival-analytics.csv`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(objUrl);
      } else {
        notify('Downloaded', 'CSV export completed.');
      }
    } catch (e: any) {
      notify('Export failed', String(e?.message || e));
    } finally {
      setExporting(false);
    }
  };

  if (authLoading) {
    return <SafeAreaView style={s.c}><ActivityIndicator size="large" color={THEME.colors.primary} style={{ marginTop: 80 }} /></SafeAreaView>;
  }

  if (!canAccess) {
    return (
      <SafeAreaView style={s.c}>
        <View style={s.blockedCard}>
          <Ionicons name="lock-closed-outline" size={36} color={THEME.colors.danger} />
          <Text style={s.blockedTitle}>Access denied</Text>
          <Text style={s.blockedBody}>{term("Nurses cannot access implant survival analytics.")}</Text>
          <TouchableOpacity accessibilityRole="button" style={s.blockedBtn} onPress={() => router.back()}><Text style={s.blockedBtnT}>Go back</Text></TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  if (loading) {
    return <SafeAreaView style={s.c}><ActivityIndicator size="large" color={THEME.colors.primary} style={{ marginTop: 80 }} /></SafeAreaView>;
  }

  const maxSystemPlaced = Math.max(1, ...bySystem.map(x => x.placed));
  const maxToothPlaced = Math.max(1, ...byTooth.map(x => x.placed));
  const maxReason = Math.max(1, ...reasons.map(x => x.count));
  const maxMonthPlaced = Math.max(1, ...timeSeries.map(x => x.placed));

  return (
    <SafeAreaView style={s.c} edges={['top', 'bottom']}>
      <View style={s.h}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back" onPress={() => router.back()} style={{ padding: 8 }} data-testid="analytics-back" testID="analytics-back">
          <Ionicons name="arrow-back" size={22} color={THEME.colors.primary} />
        </TouchableOpacity>
        <View style={{ flex: 1, marginLeft: 8 }}>
          <Text style={s.title}>Implant Survival Analytics</Text>
          <Text style={s.sub}>
            {user?.role === 'student' ? 'Your cases · read-only'
              : user?.role === 'supervisor' ? 'Cases you oversee · read-only'
              : 'Institutional outcomes across all cases'}
          </Text>
        </View>
        {canExport && (
          <TouchableOpacity accessibilityRole="button" style={s.exportBtn} onPress={handleExportCsv} disabled={exporting} data-testid="analytics-export-csv" testID="analytics-export-csv">
            {exporting ? <ActivityIndicator color={THEME.colors.textInverse} size="small" /> : <><Ionicons name="download-outline" size={16} color={THEME.colors.textInverse} /><Text style={s.exportBtnT}>CSV</Text></>}
          </TouchableOpacity>
        )}
      </View>

      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
        {/* Filters */}
        <View style={s.card}>
          <Text accessibilityRole="header" style={s.sectionTitle}>Filters</Text>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
            <TextInput accessibilityLabel="From (YYYY-MM-DD)" style={[s.input, { flex: 1 }]} placeholder="From (YYYY-MM-DD)" value={fromDate} onChangeText={setFromDate} data-testid="filter-from-date" testID="filter-from-date" />
            <TextInput accessibilityLabel="To (YYYY-MM-DD)" style={[s.input, { flex: 1 }]} placeholder="To (YYYY-MM-DD)" value={toDate} onChangeText={setToDate} data-testid="filter-to-date" testID="filter-to-date" />
          </View>
          <TextInput accessibilityLabel="Filters" style={s.input} placeholder="System (e.g. Straumann BLT)" value={systemFilter} onChangeText={setSystemFilter} data-testid="filter-system" testID="filter-system" />
          <View style={{ flexDirection: 'row', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
            {['', 'anterior_max', 'posterior_max', 'anterior_mand', 'posterior_mand'].map(b => (
              <TouchableOpacity accessibilityRole="button" key={b || 'all'} style={[s.chip, toothBucket === b && s.chipOn]} onPress={() => setToothBucket(b)} data-testid={`filter-tooth-${b || 'all'}`} testID={`filter-tooth-${b || 'all'}`}>
                <Text style={[s.chipT, toothBucket === b && s.chipTOn]}>{b ? TOOTH_BUCKET_LABEL[b] : 'All positions'}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <TouchableOpacity accessibilityRole="button" style={s.applyBtn} onPress={load} disabled={refreshing} data-testid="filter-apply" testID="filter-apply">
            {refreshing ? <ActivityIndicator color={THEME.colors.textInverse} /> : <><Ionicons name="funnel-outline" size={16} color={THEME.colors.textInverse} /><Text style={s.applyBtnT}>Apply filters</Text></>}
          </TouchableOpacity>
        </View>

        {/* Summary counters */}
        <View style={s.grid}>
          <CounterCard label="Implants Placed" value={counters?.placed ?? 0} color={THEME.colors.primary} testid="metric-placed" />
          <CounterCard label="Active" value={counters?.active ?? 0} color={THEME.colors.success} testid="metric-active" />
          <CounterCard label="Failed" value={counters?.failed ?? 0} color={THEME.colors.danger} testid="metric-failed" />
          <CounterCard label="Survival Rate" value={`${rates?.survival_rate ?? 0}%`} color={THEME.colors.primaryDark} testid="metric-survival" />
        </View>
        <View style={s.grid}>
          <CounterCard label="Replacements Successful" value={counters?.replaced_success ?? 0} color={THEME.colors.warning} testid="metric-repl-success" />
          <CounterCard label="Replacements Re-failed" value={counters?.replaced_refailed ?? 0} color={THEME.colors.dangerDark} testid="metric-repl-refail" />
          <CounterCard label="Replacement Success %" value={`${rates?.replacement_success_rate ?? 0}%`} color={THEME.colors.teal} testid="metric-repl-rate" wide />
        </View>
        <View style={s.grid}>
          <CounterCard label="Treatment Ended" value={counters?.treatment_ended ?? 0} color={THEME.colors.danger} testid="metric-treatment-ended" wide />
        </View>

        {/* iter-348: Procedure-wise Implant Failure — table form */}
        <View style={s.card}>
          <Text accessibilityRole="header" style={s.sectionTitle}>Procedure-wise Implant Failure</Text>
          <Text style={s.sectionSub}>Failure rate segmented by implant procedure type</Text>
          {byProcType.length === 0 ? <EmptyRow /> : (
            <View style={{ marginTop: 12 }} data-testid="procedure-failure-table" testID="procedure-failure-table">
              <View style={s.tableHeaderRow}>
                <Text style={[s.tableHeaderCell, { flex: 2.2 }]}>Procedure Type</Text>
                <Text style={s.tableHeaderCell}>Total</Text>
                <Text style={s.tableHeaderCell}>Failed</Text>
                <Text style={[s.tableHeaderCell, { flex: 1.2 }]}>Failure %</Text>
              </View>
              {byProcType.map(row => (
                <View
                  key={row.procedure_type}
                  style={s.tableRow}
                  data-testid={`row-proctype-${row.procedure_type.replace(/\s+/g,'-')}`}
                  testID={`row-proctype-${row.procedure_type.replace(/\s+/g,'-')}`}
                >
                  <Text style={[s.tableCell, { flex: 2.2, fontWeight: '700' }]} numberOfLines={2}>{row.procedure_type}</Text>
                  <Text style={s.tableCell}>{row.placed}</Text>
                  <Text style={[s.tableCell, { color: THEME.colors.danger, fontWeight: '700' }]}>{row.failed}</Text>
                  <Text style={[
                    s.tableCell, { flex: 1.2, fontWeight: '800' },
                    { color: row.failure_rate === 0 ? THEME.colors.success : row.failure_rate < 10 ? THEME.colors.warning : THEME.colors.danger },
                  ]}>
                    {row.failure_rate}%
                  </Text>
                </View>
              ))}
            </View>
          )}
        </View>

        {/* By System */}
        <View style={s.card}>
          <Text accessibilityRole="header" style={s.sectionTitle}>Survival by System</Text>
          {bySystem.length === 0 ? <EmptyRow /> : bySystem.map(row => (
            <BarRow key={row.system} label={row.system} value={row.placed} max={maxSystemPlaced}
              tag={`${row.survival_rate}%`} tagColor={row.survival_rate >= 95 ? THEME.colors.success : row.survival_rate >= 85 ? THEME.colors.warning : THEME.colors.danger}
              subtitle={`${row.active} active · ${row.failed} failed · ${row.replaced} replaced`}
              testid={`row-system-${row.system.replace(/\s+/g,'-')}`} />
          ))}
        </View>

        {/* By Tooth Bucket */}
        <View style={s.card}>
          <Text accessibilityRole="header" style={s.sectionTitle}>Survival by Tooth Position</Text>
          {byTooth.length === 0 ? <EmptyRow /> : byTooth.map(row => (
            <BarRow key={row.bucket} label={TOOTH_BUCKET_LABEL[row.bucket] || row.bucket} value={row.placed} max={maxToothPlaced}
              tag={`${row.survival_rate}%`} tagColor={row.survival_rate >= 95 ? THEME.colors.success : row.survival_rate >= 85 ? THEME.colors.warning : THEME.colors.danger}
              subtitle={`${row.active} active · ${row.failed} failed · ${row.replaced} replaced`}
              testid={`row-tooth-${row.bucket}`} />
          ))}
        </View>

        {/* Failure Reasons */}
        <View style={s.card}>
          <Text accessibilityRole="header" style={s.sectionTitle}>Failure Reasons</Text>
          {reasons.filter(r => r.count > 0).length === 0 ? <EmptyRow message="No failures recorded in this range." /> : reasons.filter(r => r.count > 0).map(r => (
            <BarRow key={r.reason} label={r.reason} value={r.count} max={maxReason} tagColor={THEME.colors.danger}
              testid={`row-reason-${r.reason.replace(/\s+/g,'-')}`} />
          ))}
        </View>

        {/* Monthly Time Series */}
        <View style={s.card}>
          <Text accessibilityRole="header" style={s.sectionTitle}>Monthly Trend</Text>
          <Text style={s.sectionSub}>Placed vs Failed per month · Survival rate overlay</Text>
          {timeSeries.length === 0 ? <EmptyRow /> : (
            <View style={{ marginTop: 12 }}>
              {timeSeries.map(m => (
                <View key={m.month} style={s.monthRow} data-testid={`row-month-${m.month}`} testID={`row-month-${m.month}`}>
                  <Text style={s.monthLabel}>{m.month}</Text>
                  <View style={s.monthBars}>
                    <View style={[s.monthBar, { width: `${(m.placed / maxMonthPlaced) * 60}%`, backgroundColor: THEME.colors.primary }]} />
                    <View style={[s.monthBar, { width: `${(m.failed / maxMonthPlaced) * 60}%`, backgroundColor: THEME.colors.danger, marginTop: 4 }]} />
                  </View>
                  <View style={{ minWidth: 90, alignItems: 'flex-end' }}>
                    <Text style={s.monthValueBlue}>P: {m.placed}</Text>
                    <Text style={s.monthValueRed}>F: {m.failed}</Text>
                    <Text style={s.monthValueGreen}>{m.survival_rate != null ? `${m.survival_rate}%` : '—'}</Text>
                  </View>
                </View>
              ))}
            </View>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function CounterCard({ label, value, color, testid, wide }: { label: string; value: string | number; color: string; testid: string; wide?: boolean }) {
  return (
    <View style={[s.counter, wide && { flex: 1 }]} data-testid={testid} testID={testid}>
      <Text style={[s.counterValue, { color }]}>{value}</Text>
      <Text style={s.counterLabel}>{label}</Text>
    </View>
  );
}

function BarRow({ label, value, max, tag, tagColor, subtitle, testid }: {
  label: string; value: number; max: number; tag?: string; tagColor?: string; subtitle?: string; testid?: string;
}) {
  const pct = Math.max(4, (value / max) * 100);
  return (
    <View style={s.barRow} data-testid={testid} testID={testid}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <Text style={s.barLabel} numberOfLines={1}>{label}</Text>
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'baseline' }}>
          <Text style={s.barValue}>{value}</Text>
          {tag && <Text style={[s.barTag, tagColor ? { color: tagColor } : null]}>{tag}</Text>}
        </View>
      </View>
      <View style={s.barTrack}>
        <View style={[s.barFill, { width: `${pct}%`, backgroundColor: tagColor || THEME.colors.primary }]} />
      </View>
      {subtitle && <Text style={s.barSub}>{subtitle}</Text>}
    </View>
  );
}

function EmptyRow({ message }: { message?: string }) {
  return <Text style={s.emptyText}>{message || 'No data available yet.'}</Text>;
}

const s = StyleSheet.create({
  c: { flex: 1, backgroundColor: THEME.colors.background },
  h: { flexDirection: 'row', alignItems: 'center', padding: 12, backgroundColor: THEME.colors.surface, borderBottomWidth: 1, borderBottomColor: THEME.colors.border },
  title: { fontSize: 16, fontWeight: '800', color: THEME.colors.primaryDark },
  sub: { fontSize: 12, color: THEME.colors.textSecondary, marginTop: 2 },
  card: { backgroundColor: THEME.colors.surface, borderRadius: 12, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: THEME.colors.border },
  sectionTitle: { fontSize: 14, fontWeight: '800', color: THEME.colors.primaryDark },
  sectionSub: { fontSize: 12, color: THEME.colors.textSecondary, marginTop: 3 },
  input: { borderWidth: 1, borderColor: THEME.colors.borderStrong, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 10, fontSize: 13, color: THEME.colors.text, backgroundColor: THEME.colors.surface, marginTop: 8 },
  chip: { paddingVertical: 6, paddingHorizontal: 12, borderRadius: 999, borderWidth: 1, borderColor: THEME.colors.borderStrong, backgroundColor: THEME.colors.surfaceSubtle },
  chipOn: { backgroundColor: THEME.colors.primary, borderColor: THEME.colors.primary },
  chipT: { fontSize: 12, color: THEME.colors.textBody, fontWeight: '600' },
  chipTOn: { color: THEME.colors.textInverse },
  applyBtn: { marginTop: 10, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: THEME.colors.primary, paddingVertical: 10, borderRadius: 8 },
  applyBtnT: { color: THEME.colors.textInverse, fontWeight: '800', fontSize: 13 },
  exportBtn: { flexDirection: 'row', gap: 4, alignItems: 'center', backgroundColor: THEME.colors.success, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8 },
  exportBtnT: { color: THEME.colors.textInverse, fontWeight: '800', fontSize: 12 },
  grid: { flexDirection: 'row', gap: 8, marginBottom: 8 },
  counter: { flex: 1, backgroundColor: THEME.colors.surface, borderRadius: 10, padding: 12, borderWidth: 1, borderColor: THEME.colors.border, alignItems: 'flex-start' },
  counterValue: { fontSize: 22, fontWeight: '900' },
  counterLabel: { fontSize: 11, color: THEME.colors.textSecondary, marginTop: 3, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4 },
  barRow: { marginTop: 12 },
  barLabel: { fontSize: 13, fontWeight: '700', color: THEME.colors.primaryDark, flex: 1 },
  barValue: { fontSize: 13, fontWeight: '800', color: THEME.colors.primaryDark },
  barTag: { fontSize: 12, fontWeight: '800', marginLeft: 4 },
  barSub: { fontSize: 12, color: THEME.colors.textSecondary, marginTop: 3 },
  barTrack: { marginTop: 6, height: 8, backgroundColor: THEME.colors.surfaceMuted, borderRadius: 4, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 4 },
  emptyText: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 12, fontStyle: 'italic' },
  monthRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: THEME.colors.borderLight },
  monthLabel: { fontSize: 12, fontWeight: '700', color: THEME.colors.primaryDark, width: 70 },
  monthBars: { flex: 1 },
  monthBar: { height: 8, borderRadius: 4 },
  monthValueBlue: { fontSize: 12, fontWeight: '700', color: THEME.colors.primary },
  monthValueRed: { fontSize: 12, fontWeight: '700', color: THEME.colors.danger },
  monthValueGreen: { fontSize: 12, fontWeight: '800', color: THEME.colors.success },
  blockedCard: { margin: 24, padding: 24, backgroundColor: THEME.colors.surface, borderRadius: 12, alignItems: 'center' },
  blockedTitle: { fontSize: 16, fontWeight: '800', color: THEME.colors.danger, marginTop: 12 },
  blockedBody: { fontSize: 13, color: THEME.colors.textSecondary, textAlign: 'center', marginTop: 8 },
  blockedBtn: { marginTop: 16, backgroundColor: THEME.colors.primary, paddingHorizontal: 20, paddingVertical: 10, borderRadius: 8 },
  blockedBtnT: { color: THEME.colors.textInverse, fontWeight: '800' },
  // iter-348: Procedure-wise Failure table
  tableHeaderRow: {
    flexDirection: 'row', paddingVertical: 8, borderBottomWidth: 1,
    borderBottomColor: THEME.colors.borderStrong, backgroundColor: THEME.colors.background, paddingHorizontal: 6,
  },
  tableHeaderCell: {
    flex: 1, fontSize: 12, fontWeight: '800', color: THEME.colors.textBody,
    textTransform: 'uppercase', letterSpacing: 0.4,
  },
  tableRow: {
    flexDirection: 'row', paddingVertical: 10, borderBottomWidth: 1,
    borderBottomColor: THEME.colors.borderLight, paddingHorizontal: 6, alignItems: 'center',
  },
  tableCell: { flex: 1, fontSize: 12, color: THEME.colors.textBody },
});
