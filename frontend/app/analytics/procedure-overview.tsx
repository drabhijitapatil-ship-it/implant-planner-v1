/**
 * iter-363 — Procedure-Type Analytics (Phase Analytics-1)
 *
 * Role-scoped analytics dashboard answering:
 *   • Volume — cases per procedure type (Single Conventional, Multiple, Sinus
 *     Lift, Immediate, All-on-4/6/X, …)
 *   • Success — completed vs terminated per procedure type
 *   • Time — mean lifecycle days per procedure type
 *   • Clinical numerics — average torque (Ncm) and ISQ per procedure type
 *   • Prosthesis mix — which prosthesis was delivered for which procedure type
 *   • Trend — monthly / yearly volume over time
 *   • De-identified CSV export
 *
 * Scope by role:
 *   • student → own cases only + anonymised cohort medians
 *   • supervisor → cases they oversee
 *   • implant_incharge / administrator → institution-wide (optional student filter)
 *   • nurse → blocked
 */
import { clinicRoleLabel, term } from '@/utils/clinic';
import { THEME } from '@/constants/theme';
import React, { useEffect, useMemo, useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import ScrollView from '@/components/KeyboardAwareScrollView';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import api from '../../utils/api';
import { downloadAuthenticated } from '../../utils/csvDownload';
import CalendarPicker from '../../components/CalendarPicker';
import { useAuth } from '../../contexts/AuthContext';

type KPIs = {
  total_cases: number; completed: number; terminated: number;
  rejected: number; in_progress: number; draft: number;
  success_rate: number | null;
  mean_lifecycle_days: number | null;
  median_lifecycle_days: number | null;
};
type ByType = {
  procedure_type: string; total: number;
  completed: number; in_progress: number; rejected: number; terminated: number; draft: number;
  success_rate: number | null;
  mean_days: number | null;
  avg_torque_ncm: number | null;
  avg_isq: number | null;
};
type ProsthesisMix = {
  procedure_type: string;
  prostheses: { label: string; count: number }[];
};
type TrendRow = { period: string; total: number; completed: number; terminated: number };
type Cohort = { student_count: number; success_rate_median: number | null; lifecycle_days_median: number | null };

type AnalyticsPayload = {
  scope: { role: string; own_only: boolean; student_id_filter: string | null };
  filters: { from_date: string | null; to_date: string | null; procedure_types: string[] | null; granularity: 'monthly' | 'yearly' };
  kpis: KPIs;
  by_procedure_type: ByType[];
  prosthesis_mix: ProsthesisMix[];
  trend: TrendRow[];
  cohort?: Cohort;
};

const FMT = (v: number | null | undefined, suffix = '') =>
  v === null || v === undefined ? '—' : `${v}${suffix}`;

export default function ProcedureOverviewScreen() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const canAccess = user?.role === 'student' || user?.role === 'supervisor'
    || user?.role === 'implant_incharge' || user?.role === 'administrator';

  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<AnalyticsPayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [granularity, setGranularity] = useState<'monthly' | 'yearly'>('monthly');
  const [selectedTypes, setSelectedTypes] = useState<string[]>([]);
  const [typeFilterOpen, setTypeFilterOpen] = useState(false);

  const fetchAnalytics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params: any = { granularity };
      if (fromDate) params.from_date = fromDate;
      if (toDate) params.to_date = toDate;
      if (selectedTypes.length > 0) params.procedure_type = selectedTypes.join(',');
      const res = await api.get('/analytics/procedure-overview', { params });
      setData(res.data);
    } catch (e: any) {
      setError(e?.response?.data?.detail || 'Failed to load analytics');
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate, granularity, selectedTypes]);

  useEffect(() => {
    if (!authLoading && canAccess) fetchAnalytics();
  }, [authLoading, canAccess, fetchAnalytics]);

  const allTypes = useMemo(() => {
    // Union of currently returned procedure types + any staples so the picker
    // still shows the expected list even if no cases of a given type exist yet.
    const staples = [
      'Single Conventional Implant', 'Multiple Implants', 'Partial Extraction Therapy',
      'Immediate Implant', 'Sinus Lift', 'Implant Overdenture', 'All on 4', 'All on 6', 'All on X',
      'Implant Placement with Guided Bone Regeneration', 'Existing Implant',
    ];
    const fromData = (data?.by_procedure_type || []).map(r => r.procedure_type);
    return Array.from(new Set([...staples, ...fromData])).sort();
  }, [data]);

  const handleExport = async () => {
    try {
      const params: any = { granularity };
      if (fromDate) params.from_date = fromDate;
      if (toDate) params.to_date = toDate;
      if (selectedTypes.length > 0) params.procedure_type = selectedTypes.join(',');
      const qs = new URLSearchParams(params).toString();
      const baseUrl = api.defaults.baseURL || '';
      const url = `${baseUrl}/analytics/procedure-overview/export.csv?${qs}`;
      await downloadAuthenticated(url, `procedure-overview-${new Date().toISOString().slice(0, 10)}.csv`);
    } catch { /* alert handled inside util */ }
  };

  if (authLoading) {
    return <SafeAreaView style={s.center}><ActivityIndicator size="large" color={THEME.colors.primary} /></SafeAreaView>;
  }
  if (!canAccess) {
    return (
      <SafeAreaView style={s.center}>
        <Ionicons name="lock-closed" size={44} color={THEME.colors.iconMuted} />
        <Text style={{ marginTop: 12, color: THEME.colors.textSecondary }}>Analytics is not available for your role.</Text>
      </SafeAreaView>
    );
  }

  const roleLabel = clinicRoleLabel(user?.role) || (user?.role || '').replace(/_/g, ' ');
  const scopeLabel =
    user?.role === 'student' ? 'Your cases only · anonymised cohort medians'
    : user?.role === 'supervisor' ? 'Cases you oversee'
    : term('Institution-wide');

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      {/* Header */}
      <View style={s.header}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back"
          onPress={() => router.back()}
          style={s.headerIcon}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          testID="analytics-back"
          /* @ts-ignore */ data-testid="analytics-back"
        >
          <Ionicons name="chevron-back" size={22} color={THEME.colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text accessibilityRole="header" style={s.headerTitle} numberOfLines={1} data-testid="analytics-title">Procedure Analytics</Text>
          <Text style={s.headerSub}>{scopeLabel} · <Text style={{ textTransform: 'capitalize' }}>{roleLabel}</Text></Text>
        </View>
        <TouchableOpacity accessibilityRole="button"
          onPress={() => router.push('/analytics/guide?tab=overview')}
          style={[s.exportBtn, { marginLeft: 6, paddingHorizontal: 8 }]}
          testID="analytics-guide-link"
          /* @ts-ignore */ data-testid="analytics-guide-link"
          accessibilityLabel="How to read this view"
        >
          <Ionicons name="help-circle-outline" size={18} color={THEME.colors.primary} />
        </TouchableOpacity>
      </View>
      {/* Actions on their own row — beside the title they didn't fit on phones. */}
      <View style={s.headerActions}>
        <TouchableOpacity accessibilityRole="button"
          onPress={handleExport}
          style={s.exportBtn}
          testID="analytics-export"
          /* @ts-ignore */ data-testid="analytics-export"
        >
          <Ionicons name="download-outline" size={16} color={THEME.colors.primary} />
          <Text style={s.exportBtnTxt}>CSV</Text>
        </TouchableOpacity>
        <TouchableOpacity accessibilityRole="button"
          onPress={() => router.push('/analytics/advanced')}
          style={[s.exportBtn, { borderColor: THEME.colors.success }]}
          testID="analytics-advanced-link"
          /* @ts-ignore */ data-testid="analytics-advanced-link"
        >
          <Ionicons name="analytics-outline" size={16} color={THEME.colors.success} />
          <Text style={[s.exportBtnTxt, { color: THEME.colors.success }]}>Advanced</Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Filters */}
        <View style={s.filterCard} testID="analytics-filters">
          <View style={s.filterRow}>
            <View style={{ flex: 1, marginRight: 6 }}>
              <Text style={[s.filterLabel, { color: THEME.colors.primary }]}>From</Text>
              <CalendarPicker
                value={fromDate} onChange={setFromDate}
                placeholder="Select date" allowPast compact testID="analytics-from-date"
              />
            </View>
            <View style={{ flex: 1, marginLeft: 6 }}>
              <Text style={[s.filterLabel, { color: THEME.colors.primary }]}>To</Text>
              <CalendarPicker
                value={toDate} onChange={setToDate}
                placeholder="Select date" allowPast compact testID="analytics-to-date"
              />
            </View>
          </View>

          <View style={[s.filterRow, { marginTop: 8 }]}>
            <View style={{ flex: 1 }}>
              <Text style={s.filterLabel}>Granularity</Text>
              <View style={s.pillRow}>
                {(['monthly', 'yearly'] as const).map(g => (
                  <TouchableOpacity accessibilityRole="button"
                    key={g}
                    onPress={() => setGranularity(g)}
                    style={[s.pill, granularity === g && s.pillActive]}
                    testID={`analytics-granularity-${g}`}
                    /* @ts-ignore */ data-testid={`analytics-granularity-${g}`}
                  >
                    <Text style={[s.pillTxt, granularity === g && s.pillTxtActive]}>
                      {g === 'monthly' ? 'Monthly' : 'Yearly'}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          </View>

          <View style={{ marginTop: 10 }}>
            <TouchableOpacity accessibilityRole="button"
              style={s.typeFilterHeader}
              onPress={() => setTypeFilterOpen(v => !v)}
              testID="analytics-type-toggle"
              /* @ts-ignore */ data-testid="analytics-type-toggle"
            >
              <Text style={s.filterLabel}>
                Procedure Types {selectedTypes.length > 0 ? `(${selectedTypes.length})` : '· All'}
              </Text>
              <Ionicons name={typeFilterOpen ? 'chevron-up' : 'chevron-down'} size={16} color={THEME.colors.textSecondary} />
            </TouchableOpacity>
            {typeFilterOpen && (
              <View style={s.typeChipsWrap}>
                {allTypes.map(t => {
                  const active = selectedTypes.includes(t);
                  return (
                    <TouchableOpacity accessibilityRole="button"
                      key={t}
                      onPress={() => {
                        setSelectedTypes(prev =>
                          prev.includes(t) ? prev.filter(x => x !== t) : [...prev, t]
                        );
                      }}
                      style={[s.typeChip, active && s.typeChipActive]}
                      testID={`analytics-type-${t.replace(/\s+/g, '-').toLowerCase()}`}
                    >
                      <Text style={[s.typeChipTxt, active && s.typeChipTxtActive]}>{t}</Text>
                    </TouchableOpacity>
                  );
                })}
                {selectedTypes.length > 0 && (
                  <TouchableOpacity accessibilityRole="button"
                    onPress={() => setSelectedTypes([])}
                    style={[s.typeChip, s.clearChip]}
                    testID="analytics-type-clear"
                  >
                    <Text style={[s.typeChipTxt, { color: THEME.colors.dangerDark }]}>Clear</Text>
                  </TouchableOpacity>
                )}
              </View>
            )}
          </View>

          <TouchableOpacity accessibilityRole="button"
            style={s.applyBtn}
            onPress={fetchAnalytics}
            testID="analytics-apply"
            /* @ts-ignore */ data-testid="analytics-apply"
          >
            <Ionicons name="funnel-outline" size={14} color={THEME.colors.textInverse} />
            <Text style={s.applyBtnTxt}>Apply Filters</Text>
          </TouchableOpacity>
        </View>

        {loading && (
          <View style={{ paddingVertical: 40, alignItems: 'center' }} testID="analytics-loading">
            <ActivityIndicator size="large" color={THEME.colors.primary} />
          </View>
        )}
        {error && (
          <View style={s.errorCard} testID="analytics-error">
            <Ionicons name="alert-circle" size={20} color={THEME.colors.danger} />
            <Text style={{ color: THEME.colors.danger, marginLeft: 8, flex: 1 }}>{error}</Text>
          </View>
        )}

        {!loading && !error && data && (
          <>
            {/* KPI Cards */}
            <View style={s.kpiGrid} testID="analytics-kpi-grid">
              <KpiCard label="Total Cases" value={String(data.kpis.total_cases)} accent={THEME.colors.primary} testID="kpi-total" />
              <KpiCard label="Completed" value={String(data.kpis.completed)} accent={THEME.colors.success} testID="kpi-completed" />
              <KpiCard label="Terminated" value={String(data.kpis.terminated)} accent={THEME.colors.danger} testID="kpi-terminated" />
              <KpiCard label="In Progress" value={String(data.kpis.in_progress)} accent={THEME.colors.warning} testID="kpi-in-progress" />
              <KpiCard label="Success Rate" value={FMT(data.kpis.success_rate, '%')} accent={THEME.colors.teal} testID="kpi-success-rate" />
              <KpiCard label="Median Days" value={FMT(data.kpis.median_lifecycle_days, ' d')} accent={THEME.colors.purple} testID="kpi-median-days" />
            </View>

            {/* Cohort compare (student only) */}
            {data.cohort && (
              <View style={s.cohortCard} testID="analytics-cohort">
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 }}>
                  <Ionicons name="people-outline" size={16} color={THEME.colors.primary} />
                  <Text style={s.cohortHeader}>
                    Anonymised cohort ({data.cohort.student_count}{term(" students)")}
                  </Text>
                </View>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                  <CohortStat
                    label="Your success"
                    you={FMT(data.kpis.success_rate, '%')}
                    peer={FMT(data.cohort.success_rate_median, '%')}
                    positiveIfHigher
                    youValue={data.kpis.success_rate}
                    peerValue={data.cohort.success_rate_median}
                  />
                  <CohortStat
                    label="Your median days"
                    you={FMT(data.kpis.median_lifecycle_days, ' d')}
                    peer={FMT(data.cohort.lifecycle_days_median, ' d')}
                    positiveIfHigher={false}
                    youValue={data.kpis.median_lifecycle_days}
                    peerValue={data.cohort.lifecycle_days_median}
                  />
                </View>
              </View>
            )}

            {/* By Procedure Type table (expandable rows with drill data) */}
            <SectionHeader icon="bar-chart-outline" title="By Procedure Type · tap ▸ to drill" />
            {data.by_procedure_type.length === 0 ? (
              <EmptyRow />
            ) : (
              <View style={s.tableCard} testID="analytics-by-type-table">
                <View style={[s.tRow, s.tHeaderRow]}>
                  <Text style={[s.tCell, { flex: 0.4 }, s.tHeaderTxt]}> </Text>
                  <Text style={[s.tCell, s.tCellType, s.tHeaderTxt]}>Type</Text>
                  <Text style={[s.tCell, s.tCellNum, s.tHeaderTxt]}>Total</Text>
                  <Text style={[s.tCell, s.tCellNum, s.tHeaderTxt]}>Done</Text>
                  <Text style={[s.tCell, s.tCellNum, s.tHeaderTxt]}>Failed</Text>
                  <Text style={[s.tCell, s.tCellNum, s.tHeaderTxt]}>Success</Text>
                  <Text style={[s.tCell, s.tCellNum, s.tHeaderTxt]}>Days</Text>
                </View>
                {data.by_procedure_type.map((r, idx) => (
                  <ProcedureRow
                    key={r.procedure_type}
                    row={r}
                    striped={idx % 2 === 1}
                    fromDate={fromDate}
                    toDate={toDate}
                  />
                ))}
              </View>
            )}
            {data.by_procedure_type.some(r => r.avg_torque_ncm !== null || r.avg_isq !== null) && (
              <View style={s.clinicalCard} testID="analytics-clinical-metrics">
                <Text style={s.clinicalHeader}>Clinical metrics · avg per type</Text>
                {data.by_procedure_type
                  .filter(r => r.avg_torque_ncm !== null || r.avg_isq !== null)
                  .map(r => (
                    <View key={r.procedure_type} style={s.clinicalRow}>
                      <Text style={s.clinicalType} numberOfLines={1}>{r.procedure_type}</Text>
                      <View style={s.clinicalMetrics}>
                        {r.avg_torque_ncm !== null && (
                          <Text style={s.clinicalMetric}>
                            <Text style={{ color: THEME.colors.textMuted }}>Torque </Text>
                            <Text style={{ fontWeight: '700', color: THEME.colors.warning }}>{r.avg_torque_ncm} Ncm</Text>
                          </Text>
                        )}
                        {r.avg_isq !== null && (
                          <Text style={s.clinicalMetric}>
                            <Text style={{ color: THEME.colors.textMuted }}>ISQ </Text>
                            <Text style={{ fontWeight: '700', color: THEME.colors.primaryDark }}>{r.avg_isq}</Text>
                          </Text>
                        )}
                      </View>
                    </View>
                  ))}
              </View>
            )}

            {/* Prosthesis Mix */}
            <SectionHeader icon="pie-chart-outline" title="Prosthesis Mix" />
            {data.prosthesis_mix.length === 0 ? (
              <EmptyRow />
            ) : (
              <View style={s.mixWrap} testID="analytics-prosthesis-mix">
                {data.prosthesis_mix.map(pm => {
                  const total = pm.prostheses.reduce((sum, p) => sum + p.count, 0) || 1;
                  return (
                    <View key={pm.procedure_type} style={s.mixRow}>
                      <Text style={s.mixType} numberOfLines={1}>{pm.procedure_type}</Text>
                      <View style={s.mixBar}>
                        {pm.prostheses.map((p, idx) => {
                          const w = (p.count / total) * 100;
                          const colors = [THEME.colors.primary, THEME.colors.success, THEME.colors.warning, THEME.colors.purple, THEME.colors.teal, THEME.colors.brown];
                          return (
                            <View
                              key={p.label}
                              style={{
                                width: `${w}%`,
                                backgroundColor: colors[idx % colors.length],
                                height: 22, justifyContent: 'center', alignItems: 'center',
                              }}
                            >
                              {w > 14 && <Text style={s.mixSegTxt}>{p.count}</Text>}
                            </View>
                          );
                        })}
                      </View>
                      <View style={s.mixLegend}>
                        {pm.prostheses.slice(0, 3).map((p, idx) => {
                          const colors = [THEME.colors.primary, THEME.colors.success, THEME.colors.warning, THEME.colors.purple, THEME.colors.teal, THEME.colors.brown];
                          return (
                            <View key={p.label} style={s.mixLegendItem}>
                              <View style={[s.mixLegendDot, { backgroundColor: colors[idx % colors.length] }]} />
                              <Text style={s.mixLegendTxt} numberOfLines={1}>
                                {p.label} · {p.count}
                              </Text>
                            </View>
                          );
                        })}
                        {pm.prostheses.length > 3 && (
                          <Text style={[s.mixLegendTxt, { color: THEME.colors.textMuted, fontStyle: 'italic' }]}>
                            +{pm.prostheses.length - 3} more
                          </Text>
                        )}
                      </View>
                    </View>
                  );
                })}
              </View>
            )}

            {/* Trend */}
            <SectionHeader icon="trending-up-outline" title={`Trend (${granularity})`} />
            {data.trend.length === 0 ? (
              <EmptyRow />
            ) : (
              <View style={s.trendCard} testID="analytics-trend">
                <View style={s.trendHeader}>
                  <Text style={s.trendCol}>Period</Text>
                  <Text style={s.trendCol}>Total</Text>
                  <Text style={s.trendCol}>Done</Text>
                  <Text style={s.trendCol}>Term.</Text>
                </View>
                {data.trend.map(r => (
                  <View key={r.period} style={s.trendRow}>
                    <Text style={s.trendCol}>{r.period}</Text>
                    <Text style={s.trendCol}>{r.total}</Text>
                    <Text style={[s.trendCol, { color: THEME.colors.success, fontWeight: '700' }]}>{r.completed}</Text>
                    <Text style={[s.trendCol, { color: THEME.colors.danger, fontWeight: '700' }]}>{r.terminated}</Text>
                  </View>
                ))}
              </View>
            )}

            <Text style={s.footerNote} data-testid="analytics-footer-note">
              Exports are de-identified (no patient names, DoB, or contact info). Every view and export is logged for HIPAA compliance.
            </Text>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

// ── Sub-components ─────────────────────────────────────────


function ProcedureRow({
  row, striped, fromDate, toDate,
}: {
  row: ByType; striped: boolean; fromDate: string; toDate: string;
}) {
  const [open, setOpen] = useState(false);
  const [drill, setDrill] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const toggle = async () => {
    const willOpen = !open;
    setOpen(willOpen);
    if (willOpen && !drill) {
      setLoading(true);
      try {
        const params: any = { procedure_type: row.procedure_type };
        if (fromDate) params.from_date = fromDate;
        if (toDate) params.to_date = toDate;
        const r = await api.get('/analytics/procedure-drill', { params });
        setDrill(r.data);
      } catch { /* silent */ }
      finally { setLoading(false); }
    }
  };

  return (
    <>
      <TouchableOpacity accessibilityRole="button"
        onPress={toggle}
        style={[s.tRow, striped && { backgroundColor: THEME.colors.surfaceSubtle }]}
        testID={`by-type-row-${row.procedure_type.replace(/\s+/g, '-').toLowerCase()}`}
      >
        <View style={{ flex: 0.4 }}>
          <Ionicons name={open ? 'chevron-down' : 'chevron-forward'} size={14} color={THEME.colors.textSecondary} />
        </View>
        <Text style={[s.tCell, s.tCellType]} numberOfLines={2}>{row.procedure_type}</Text>
        <Text style={[s.tCell, s.tCellNum]}>{row.total}</Text>
        <Text style={[s.tCell, s.tCellNum, { color: THEME.colors.success, fontWeight: '700' }]}>{row.completed}</Text>
        <Text style={[s.tCell, s.tCellNum, { color: THEME.colors.danger, fontWeight: '700' }]}>{row.terminated}</Text>
        <Text style={[s.tCell, s.tCellNum]}>{FMT(row.success_rate, '%')}</Text>
        <Text style={[s.tCell, s.tCellNum]}>{FMT(row.mean_days)}</Text>
      </TouchableOpacity>
      {open && (
        <View style={s.drillWrap} testID={`drill-${row.procedure_type.replace(/\s+/g, '-').toLowerCase()}`}>
          {loading ? <ActivityIndicator size="small" color={THEME.colors.primary} style={{ padding: 12 }} />
          : !drill ? <Text style={s.drillEmpty}>No drill data.</Text>
          : (
            <>
              {/* Retention */}
              {drill.retentions?.length > 0 && (
                <View style={s.drillBlock}>
                  <Text style={s.drillHead}>Prosthesis retention</Text>
                  {drill.retentions.map((x: any) => (
                    <View key={x.key} style={s.drillLine}>
                      <Text style={s.drillLbl}>{x.key}</Text>
                      <Text style={s.drillVal}>n={x.n}{x.survival !== null ? ` · ${x.survival}%` : ''}</Text>
                    </View>
                  ))}
                </View>
              )}
              {/* Material */}
              {drill.materials?.length > 0 && (
                <View style={s.drillBlock}>
                  <Text style={s.drillHead}>Material</Text>
                  {drill.materials.map((x: any) => (
                    <View key={x.key} style={s.drillLine}>
                      <Text style={s.drillLbl}>{x.key}</Text>
                      <Text style={s.drillVal}>n={x.n}{x.survival !== null ? ` · ${x.survival}%` : ''}</Text>
                    </View>
                  ))}
                </View>
              )}
              {/* Form (Fixed / Removable / Hybrid Overdenture) */}
              {drill.forms?.length > 0 && (
                <View style={s.drillBlock}>
                  <Text style={s.drillHead}>Fixed vs Removable vs Hybrid Overdenture</Text>
                  {drill.forms.map((x: any) => (
                    <View key={x.key} style={s.drillLine}>
                      <Text style={s.drillLbl}>{x.key}</Text>
                      <Text style={s.drillVal}>n={x.n}{x.survival !== null ? ` · ${x.survival}%` : ''}</Text>
                    </View>
                  ))}
                </View>
              )}
              {/* Retention × Material grid */}
              {drill.retention_material_grid?.grid?.length > 0 && (
                <View style={s.drillBlock}>
                  <Text style={s.drillHead}>Retention × Material grid</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator>
                    <View>
                      <View style={{ flexDirection: 'row' }}>
                        <View style={[s.gridCell, s.gridHead, { width: 130 }]}><Text style={s.gridHeadTxt}>Retention</Text></View>
                        {drill.retention_material_grid.col_keys.map((c: string) => (
                          <View key={c} style={[s.gridCell, s.gridHead]}><Text style={s.gridHeadTxt} numberOfLines={2}>{c}</Text></View>
                        ))}
                      </View>
                      {drill.retention_material_grid.grid.map((r: any) => (
                        <View key={r.retention} style={{ flexDirection: 'row' }}>
                          <View style={[s.gridCell, { width: 130, backgroundColor: THEME.colors.background }]}><Text style={s.gridRowLbl}>{r.retention}</Text></View>
                          {r.cells.map((c: any, ci: number) => (
                            <View key={ci} style={s.gridCell}>
                              <Text style={s.gridVal}>{c.survival === null ? '—' : `${c.survival}%`}</Text>
                              <Text style={s.gridN}>n={c.n}</Text>
                            </View>
                          ))}
                        </View>
                      ))}
                    </View>
                  </ScrollView>
                </View>
              )}
              {/* Region + Time-to-loading */}
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {drill.regions?.length > 0 && (
                  <View style={[s.drillBlock, { flex: 1 }]}>
                    <Text style={s.drillHead}>By region</Text>
                    {drill.regions.map((x: any) => (
                      <View key={x.key} style={s.drillLine}>
                        <Text style={s.drillLbl}>{x.key.replace(/_/g, ' ')}</Text>
                        <Text style={s.drillVal}>n={x.n}{x.survival !== null ? ` · ${x.survival}%` : ''}</Text>
                      </View>
                    ))}
                  </View>
                )}
                {drill.time_to_loading?.n > 0 && (
                  <View style={[s.drillBlock, { flex: 1 }]}>
                    <Text style={s.drillHead}>Time to loading</Text>
                    <Text style={s.drillLine2}>Median: <Text style={{ fontWeight: '800' }}>{drill.time_to_loading.median_days} d</Text></Text>
                    <Text style={s.drillLine2}>Q1-Q3: {drill.time_to_loading.q1}–{drill.time_to_loading.q3} d</Text>
                    <Text style={s.drillLine2}>Range: {drill.time_to_loading.min}–{drill.time_to_loading.max} d</Text>
                    <Text style={s.drillLine2}>n={drill.time_to_loading.n}</Text>
                  </View>
                )}
              </View>
            </>
          )}
        </View>
      )}
    </>
  );
}


function KpiCard({ label, value, accent, testID }: { label: string; value: string; accent: string; testID?: string }) {
  return (
    <View
      style={[s.kpi, { borderTopColor: accent }]}
      testID={testID}
      /* @ts-ignore */ data-testid={testID}
    >
      <Text style={[s.kpiVal, { color: accent }]}>{value}</Text>
      <Text style={s.kpiLbl}>{label}</Text>
    </View>
  );
}

function CohortStat({
  label, you, peer, positiveIfHigher, youValue, peerValue,
}: {
  label: string; you: string; peer: string; positiveIfHigher: boolean;
  youValue: number | null; peerValue: number | null;
}) {
  let delta: string = '';
  let color: string = THEME.colors.textMuted;
  if (youValue !== null && peerValue !== null) {
    const diff = youValue - peerValue;
    const better = positiveIfHigher ? diff > 0 : diff < 0;
    const worse = positiveIfHigher ? diff < 0 : diff > 0;
    if (Math.abs(diff) < 0.05) { delta = 'on par'; color = THEME.colors.iconMuted; }
    else if (better) { delta = `▲ better`; color = THEME.colors.success; }
    else if (worse)  { delta = `▼ below`; color = THEME.colors.danger; }
  }
  return (
    <View style={s.cohortStat}>
      <Text style={s.cohortLbl}>{label}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
        <Text style={s.cohortYou}>{you}</Text>
        <Text style={s.cohortVs}>vs</Text>
        <Text style={s.cohortPeer}>{peer}</Text>
      </View>
      {delta ? <Text style={[s.cohortDelta, { color }]}>{delta}</Text> : null}
    </View>
  );
}

function SectionHeader({ icon, title }: { icon: keyof typeof Ionicons.glyphMap; title: string }) {
  return (
    <View style={s.sectionHeader}>
      <Ionicons name={icon} size={16} color={THEME.colors.primary} />
      <Text accessibilityRole="header" style={s.sectionTitle}>{title}</Text>
    </View>
  );
}

function EmptyRow() {
  return (
    <View style={s.emptyRow}>
      <Text style={{ color: THEME.colors.textMuted, fontStyle: 'italic' }}>No data for the current filters.</Text>
    </View>
  );
}

// ── Styles ─────────────────────────────────────────────────
const s = StyleSheet.create({
  headerActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16, paddingVertical: 8, backgroundColor: THEME.colors.surface, borderBottomWidth: 1, borderBottomColor: THEME.colors.borderLight },
  container: { flex: 1, backgroundColor: THEME.colors.background },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: THEME.colors.background },
  header: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 14, paddingVertical: 12,
    backgroundColor: THEME.colors.surface,
    borderBottomWidth: 1, borderBottomColor: THEME.colors.border,
  },
  headerIcon: { width: 36, height: 36, borderRadius: 18, backgroundColor: THEME.colors.background, alignItems: 'center', justifyContent: 'center', marginRight: 8 },
  headerTitle: { fontSize: 17, fontWeight: '800', color: THEME.colors.text, letterSpacing: 0.2 },
  headerSub: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 2 },
  exportBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    borderWidth: 1.5, borderColor: THEME.colors.primary,
    paddingHorizontal: 12, paddingVertical: 7,
    borderRadius: 999,
  },
  exportBtnTxt: { color: THEME.colors.primary, fontWeight: '700', fontSize: 12 },

  filterCard: {
    marginHorizontal: 14, marginTop: 14,
    backgroundColor: THEME.colors.surface,
    borderRadius: 14, padding: 14,
    borderWidth: 1, borderColor: THEME.colors.border,
  },
  filterRow: { flexDirection: 'row' },
  filterLabel: { fontSize: 12, fontWeight: '700', color: THEME.colors.textSecondary, letterSpacing: 0.4, marginBottom: 4, textTransform: 'uppercase' },
  filterInput: {
    borderWidth: 1, borderColor: THEME.colors.borderStrong, borderRadius: 10,
    paddingHorizontal: 12, paddingVertical: 10,
    fontSize: 13, color: THEME.colors.text, backgroundColor: THEME.colors.surfaceSubtle,
  },
  pillRow: { flexDirection: 'row', gap: 8 },
  pill: { flex: 1, paddingVertical: 10, borderRadius: 999, borderWidth: 1.5, borderColor: THEME.colors.borderStrong, alignItems: 'center', backgroundColor: THEME.colors.surfaceSubtle },
  pillActive: { borderColor: THEME.colors.primary, backgroundColor: THEME.colors.primaryLight },
  pillTxt: { fontSize: 12, fontWeight: '700', color: THEME.colors.textSecondary },
  pillTxtActive: { color: THEME.colors.primary },
  typeFilterHeader: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingVertical: 4,
  },
  typeChipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  typeChip: {
    paddingHorizontal: 10, paddingVertical: 6,
    borderRadius: 999, borderWidth: 1, borderColor: THEME.colors.borderStrong, backgroundColor: THEME.colors.surfaceSubtle,
  },
  typeChipActive: { borderColor: THEME.colors.primary, backgroundColor: THEME.colors.primaryLight },
  typeChipTxt: { fontSize: 11, color: THEME.colors.textSecondary, fontWeight: '600' },
  typeChipTxtActive: { color: THEME.colors.primary, fontWeight: '700' },
  clearChip: { borderColor: THEME.colors.dangerBorder, backgroundColor: THEME.colors.dangerLight },
  applyBtn: {
    marginTop: 12, flexDirection: 'row', gap: 6,
    alignSelf: 'flex-start',
    paddingHorizontal: 16, paddingVertical: 9,
    backgroundColor: THEME.colors.primary, borderRadius: 999,
    alignItems: 'center',
  },
  applyBtnTxt: { color: THEME.colors.textInverse, fontWeight: '700', fontSize: 12, letterSpacing: 0.3 },

  errorCard: {
    marginHorizontal: 14, marginTop: 12,
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: THEME.colors.dangerLight,
    borderRadius: 10, padding: 12,
    borderWidth: 1, borderColor: THEME.colors.dangerBorder,
  },

  kpiGrid: {
    marginTop: 14, marginHorizontal: 14,
    flexDirection: 'row', flexWrap: 'wrap', gap: 8,
  },
  kpi: {
    flexGrow: 1, flexBasis: '30%',
    backgroundColor: THEME.colors.surface,
    borderRadius: 12, padding: 12,
    borderWidth: 1, borderColor: THEME.colors.border,
    borderTopWidth: 3,
    alignItems: 'flex-start',
  },
  kpiVal: { fontSize: 20, fontWeight: '800', letterSpacing: 0.2 },
  kpiLbl: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 2, letterSpacing: 0.3 },

  cohortCard: {
    marginTop: 14, marginHorizontal: 14,
    backgroundColor: THEME.colors.primaryLight,
    borderRadius: 14, padding: 14,
    borderWidth: 1.5, borderColor: THEME.colors.primaryBorder,
  },
  cohortHeader: { fontSize: 12, fontWeight: '800', color: THEME.colors.primaryDark, letterSpacing: 0.3 },
  cohortStat: { flexGrow: 1, flexBasis: '46%', backgroundColor: THEME.colors.surface, borderRadius: 10, padding: 10 },
  cohortLbl: { fontSize: 12, color: THEME.colors.textSecondary, letterSpacing: 0.4, textTransform: 'uppercase', marginBottom: 4 },
  cohortYou: { fontSize: 16, fontWeight: '800', color: THEME.colors.primaryDark },
  cohortVs: { fontSize: 12, color: THEME.colors.textMuted },
  cohortPeer: { fontSize: 13, fontWeight: '700', color: THEME.colors.textMuted },
  cohortDelta: { marginTop: 2, fontSize: 12, fontWeight: '700', letterSpacing: 0.3 },

  sectionHeader: {
    marginTop: 20, marginHorizontal: 14, marginBottom: 6,
    flexDirection: 'row', alignItems: 'center', gap: 6,
  },
  sectionTitle: { fontSize: 13, fontWeight: '800', color: THEME.colors.text, letterSpacing: 0.4, textTransform: 'uppercase' },

  emptyRow: {
    marginHorizontal: 14, backgroundColor: THEME.colors.surface,
    borderRadius: 10, padding: 16, alignItems: 'center',
    borderWidth: 1, borderColor: THEME.colors.border,
  },

  tableCard: {
    marginHorizontal: 14, backgroundColor: THEME.colors.surface,
    borderRadius: 12, borderWidth: 1, borderColor: THEME.colors.border, overflow: 'hidden',
  },
  tRow: { flexDirection: 'row', paddingHorizontal: 10, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: THEME.colors.borderLight },
  tHeaderRow: { backgroundColor: THEME.colors.background },
  tHeaderTxt: { fontSize: 12, fontWeight: '800', color: THEME.colors.textSecondary, letterSpacing: 0.4, textTransform: 'uppercase' },
  tCell: { fontSize: 12, color: THEME.colors.text },
  tCellType: { flex: 2.2, paddingRight: 4 },
  tCellNum: { flex: 1, textAlign: 'right' },

  clinicalCard: {
    marginHorizontal: 14, marginTop: 10,
    backgroundColor: THEME.colors.goldLight,
    borderRadius: 12, padding: 12,
    borderWidth: 1, borderColor: THEME.colors.goldBorder,
  },
  clinicalHeader: { fontSize: 12, fontWeight: '800', color: THEME.colors.warning, letterSpacing: 0.4, textTransform: 'uppercase', marginBottom: 8 },
  clinicalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: THEME.colors.goldBorder },
  clinicalType: { fontSize: 12, color: THEME.colors.brown, flex: 1, marginRight: 8, fontWeight: '600' },
  clinicalMetrics: { flexDirection: 'row', gap: 12 },
  clinicalMetric: { fontSize: 12 },

  mixWrap: { marginHorizontal: 14 },
  mixRow: {
    backgroundColor: THEME.colors.surface,
    borderRadius: 10, padding: 12, marginBottom: 8,
    borderWidth: 1, borderColor: THEME.colors.border,
  },
  mixType: { fontSize: 12, fontWeight: '700', color: THEME.colors.text, marginBottom: 6 },
  mixBar: { flexDirection: 'row', height: 22, borderRadius: 6, overflow: 'hidden', backgroundColor: THEME.colors.surfaceMuted },
  mixSegTxt: { color: THEME.colors.textInverse, fontSize: 12, fontWeight: '700' },
  mixLegend: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 8 },
  mixLegendItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  mixLegendDot: { width: 8, height: 8, borderRadius: 4 },
  mixLegendTxt: { fontSize: 12, color: THEME.colors.textSecondary },

  trendCard: {
    marginHorizontal: 14,
    backgroundColor: THEME.colors.surface,
    borderRadius: 12, borderWidth: 1, borderColor: THEME.colors.border, overflow: 'hidden',
  },
  trendHeader: { flexDirection: 'row', paddingHorizontal: 12, paddingVertical: 8, backgroundColor: THEME.colors.background },
  trendRow: { flexDirection: 'row', paddingHorizontal: 12, paddingVertical: 9, borderTopWidth: 1, borderTopColor: THEME.colors.borderLight },
  trendCol: { flex: 1, fontSize: 12, color: THEME.colors.text, fontWeight: '600', textAlign: 'center' },

  footerNote: {
    marginTop: 16, marginHorizontal: 14,
    fontSize: 12, color: THEME.colors.textMuted,
    fontStyle: 'italic', textAlign: 'center', lineHeight: 15,
  },

  drillWrap: { padding: 12, backgroundColor: THEME.colors.background, borderTopWidth: 1, borderTopColor: THEME.colors.border },
  drillEmpty: { color: THEME.colors.textMuted, fontStyle: 'italic', textAlign: 'center', padding: 12 },
  drillBlock: { backgroundColor: THEME.colors.surface, borderRadius: 8, padding: 10, marginBottom: 8, borderWidth: 1, borderColor: THEME.colors.border },
  drillHead: { fontSize: 12, fontWeight: '800', color: THEME.colors.primary, textTransform: 'uppercase', letterSpacing: 0.4, marginBottom: 6 },
  drillLine: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4, borderBottomWidth: 1, borderBottomColor: THEME.colors.borderLight },
  drillLbl: { fontSize: 12, color: THEME.colors.textBody, flex: 1 },
  drillVal: { fontSize: 12, color: THEME.colors.textSecondary, fontWeight: '700' },
  drillLine2: { fontSize: 12, color: THEME.colors.textBody, marginTop: 3 },
  gridCell: { width: 90, minHeight: 42, borderWidth: 1, borderColor: THEME.colors.borderLight, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  gridHead: { backgroundColor: THEME.colors.background },
  gridHeadTxt: { fontSize: 12, fontWeight: '800', color: THEME.colors.textSecondary, textAlign: 'center' },
  gridRowLbl: { fontSize: 12, fontWeight: '700', color: THEME.colors.text, textAlign: 'center' },
  gridVal: { fontSize: 12, fontWeight: '800', color: THEME.colors.text },
  gridN: { fontSize: 12, color: THEME.colors.textMuted },
});
