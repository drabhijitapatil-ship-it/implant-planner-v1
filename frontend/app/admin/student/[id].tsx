import { matchesCaseId } from '@/utils/caseId';
import { THEME } from '@/constants/theme';
import React, { useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ActivityIndicator,
  TextInput,
  RefreshControl,
  Image,
} from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import ScrollView from '@/components/KeyboardAwareScrollView';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import BackButton from '../../../components/BackButton';
import { format } from 'date-fns';
import api from '../../../utils/api';
import { useAuth } from '../../../contexts/AuthContext';
import { STATUS_COLORS, STATUS_LABELS } from '../../../constants/checklist';
import { RecentActivityWidget } from '../../../components/RecentActivityWidget';
import { NudgeBottomSheet } from '../../../components/NudgeBottomSheet';
import { getDepartmentBadgeColors, resolveUserDepartments, DepartmentItem } from '../../../utils/departmentBadge';

type Summary = {
  profile: { id?: string; name?: string; email?: string; role?: string; username?: string; profile_photo?: string; department_id?: string | null; department_name?: string | null; department_color?: string | null; departments?: DepartmentItem[] } | null;
  kpis: {
    total: number; completed: number; rejected: number; active: number;
    pending_approval: number; approval_rate: number | null;
  };
  phase_pipeline: { phase1: number; phase2: number; phase3: number; phase4: number; complete: number };
  monthly_throughput: { label: string; count: number }[];
};

type Procedure = {
  id: string;
  patient_name: string;
  registration_number?: string;
  case_number?: string;
  status: string;
  implant_procedure_type?: string;
  procedure_date?: string;
  procedure_time?: string;
  created_at?: string;
  updated_at?: string;
};

type Filter = 'all' | 'active' | 'completed' | 'rejected' | 'pending_approval';

const PENDING_STATUSES = ['pending_phase1', 'pending_phase2', 'pending_stage2_surgical', 'pending_stage2_prosthetic'];
const REJECTED_STATUSES = ['rejected', 'permanently_rejected', 'stage2_surgical_rejected', 'stage2_prosthetic_rejected'];

const parseStatus = (statusStr: string) => {
  const parts = statusStr.split(/\s*-\s*/);
  if (parts.length > 1) {
    return { main: parts[0], sub: parts.slice(1).join(' - ') };
  }
  return { main: statusStr, sub: null };
};

const getStatusIconInfo = (status: string, themeColor: string) => {
  const lowercaseStatus = status.toLowerCase();
  let name: 'checkmark' | 'close' | 'alert' = 'alert';
  if (
    lowercaseStatus.includes('approved') ||
    lowercaseStatus.includes('complete') ||
    lowercaseStatus === 'approved' ||
    lowercaseStatus === 'completed'
  ) {
    name = 'checkmark';
  } else if (lowercaseStatus.includes('reject') || lowercaseStatus.includes('fail')) {
    name = 'close';
  }
  return {
    name,
    color: themeColor,
    bg: themeColor + '12',
  };
};

export default function StudentDrillDown() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuth();

  const [summary, setSummary] = useState<Summary | null>(null);
  const [procedures, setProcedures] = useState<Procedure[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [nudgeOpen, setNudgeOpen] = useState(false);

  // Defensive role gate — bounce non-privileged users out
  useEffect(() => {
    if (user && !['implant_incharge', 'administrator', 'supervisor'].includes(user.role)) {
      router.replace('/(tabs)/dashboard');
    }
  }, [user, router]);

  const load = async () => {
    if (!id) return;
    try {
      const [summaryRes, procRes] = await Promise.all([
        api.get(`/admin/students/${id}/summary`),
        api.get(`/procedures?student_id=${id}`),
      ]);
      setSummary(summaryRes.data);
      setProcedures(procRes.data || []);
    } catch (e) {
      // silently fail (auth gate already protects)
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => { load(); /* eslint-disable-next-line */ }, [id]);

  const onRefresh = () => { setRefreshing(true); load(); };

  const filtered = useMemo(() => {
    let rows = procedures;
    if (filter === 'active') rows = rows.filter(p => !['completed', ...REJECTED_STATUSES].includes(p.status));
    if (filter === 'completed') rows = rows.filter(p => p.status === 'completed');
    if (filter === 'rejected') rows = rows.filter(p => REJECTED_STATUSES.includes(p.status));
    if (filter === 'pending_approval') rows = rows.filter(p => PENDING_STATUSES.includes(p.status));
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      rows = rows.filter(p =>
        (p.patient_name || '').toLowerCase().includes(q) ||
        (p.registration_number || '').toLowerCase().includes(q) ||
        matchesCaseId(p.case_number, q) ||
        (p.implant_procedure_type || '').toLowerCase().includes(q),
      );
    }
    return rows;
  }, [procedures, filter, search]);

  if (loading) {
    return (
      <SafeAreaView style={s.safe}>
        <View style={s.loadingWrap}><ActivityIndicator size="large" color={THEME.colors.primary} /></View>
      </SafeAreaView>
    );
  }

  const k = summary?.kpis || { total: 0, completed: 0, active: 0, rejected: 0, pending_approval: 0, approval_rate: null };
  const pp = summary?.phase_pipeline || { phase1: 0, phase2: 0, phase3: 0, phase4: 0, complete: 0 };
  const monthly = summary?.monthly_throughput || [];
  const monthlyMax = Math.max(1, ...monthly.map(m => m.count));
  const profile = summary?.profile;
  const studentName = profile?.name || (procedures[0]?.patient_name && procedures.length ? procedures[0]?.['student_name' as any] : null) || 'Student';

  return (
    <SafeAreaView style={s.safe}>
      <View style={s.header}>
        <BackButton testID="student-drilldown-back" />
        {/* Pastel-blue identity chip — avatar with the student's initial +
            their name & email in a soft-blue rounded pill, mirroring the
            tile-menu aesthetic so the drilldown header feels connected to
            the rest of the app. */}
        <View style={s.identityChip}>
          {profile?.profile_photo ? (
            <Image source={{ uri: profile.profile_photo }} style={s.identityAvatarImg} />
          ) : (
            <View style={s.identityAvatar}>
              <Text style={s.identityAvatarTxt}>
                {(studentName?.[0] || '?').toUpperCase()}
              </Text>
            </View>
          )}
          <View style={{ flex: 1 }}>
            <Text accessibilityRole="header" style={s.headerTitle} numberOfLines={1}>{studentName}</Text>
            <Text style={s.headerSubtitle} numberOfLines={1}>
              {profile?.email || profile?.username || 'Student performance'}
            </Text>
            {resolveUserDepartments(profile).length > 0 ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
                {resolveUserDepartments(profile).map((d: DepartmentItem, i: number) => {
                  const colors = getDepartmentBadgeColors(d.department_color);
                  return (
                    <View key={d.department_id || i} style={[s.headerDeptRow, { backgroundColor: colors.bg, borderColor: colors.border, borderWidth: 1 }]}>
                      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: colors.dot }} />
                      <Text style={[s.headerDeptText, { color: colors.text }]} numberOfLines={1}>{d.department_name}</Text>
                    </View>
                  );
                })}
              </View>
            ) : null}
          </View>
        </View>
        {user && ['implant_incharge', 'administrator', 'supervisor'].includes(user.role) && (
          <TouchableOpacity accessibilityRole="button"
            onPress={() => setNudgeOpen(true)}
            style={s.nudgeBtn}
            data-testid="open-nudge-btn"
            activeOpacity={0.85}
          >
            <Ionicons name="megaphone-outline" size={14} color={THEME.colors.textInverse} />
            <Text style={s.nudgeBtnText}>Nudge</Text>
          </TouchableOpacity>
        )}
      </View>

      <ScrollView
        contentContainerStyle={{ paddingBottom: 32 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        data-testid="student-drilldown-scroll"
      >
        {/* KPI tiles */}
        <View style={s.kpiGrid} data-testid="student-kpis">
          <KpiTile label="Total" value={k.total} color={THEME.colors.primary} icon="documents-outline" />
          <KpiTile label="Completed" value={k.completed} color={THEME.colors.success} icon="checkmark-done-outline" />
          <KpiTile label="Active" value={k.active} color={THEME.colors.warning} icon="time-outline" />
          <KpiTile label="Rejected" value={k.rejected} color={THEME.colors.danger} icon="close-circle-outline" />
          <KpiTile label="Pending Review" value={k.pending_approval} color={THEME.colors.purple} icon="hourglass-outline" />
          <KpiTile label="Approval Rate" value={k.approval_rate == null ? '—' : `${k.approval_rate}%`} color={THEME.colors.teal} icon="trending-up-outline" />
        </View>

        {/* Phase Pipeline */}
        <View style={s.section}>
          <View style={s.sectionHeader}>
            <Ionicons name="git-branch-outline" size={16} color={THEME.colors.primary} />
            <Text accessibilityRole="header" style={s.sectionTitle}>Case Pipeline</Text>
          </View>
          <View style={s.pipelineRow}>
            <PhaseBar label="P1" value={pp.phase1} max={Math.max(1, pp.phase1, pp.phase2, pp.phase3, pp.phase4, pp.complete)} color={THEME.colors.primaryMuted} />
            <PhaseBar label="P2" value={pp.phase2} max={Math.max(1, pp.phase1, pp.phase2, pp.phase3, pp.phase4, pp.complete)} color={THEME.colors.primary} />
            <PhaseBar label="P3" value={pp.phase3} max={Math.max(1, pp.phase1, pp.phase2, pp.phase3, pp.phase4, pp.complete)} color={THEME.colors.warningBorder} />
            <PhaseBar label="P4" value={pp.phase4} max={Math.max(1, pp.phase1, pp.phase2, pp.phase3, pp.phase4, pp.complete)} color={THEME.colors.purple} />
            <PhaseBar label="Done" value={pp.complete} max={Math.max(1, pp.phase1, pp.phase2, pp.phase3, pp.phase4, pp.complete)} color={THEME.colors.success} />
          </View>
        </View>

        {/* Monthly throughput sparkline */}
        <View style={s.section}>
          <View style={s.sectionHeader}>
            <Ionicons name="bar-chart-outline" size={16} color={THEME.colors.primary} />
            <Text accessibilityRole="header" style={s.sectionTitle}>Last 6 Months — Cases Completed</Text>
          </View>
          <View style={s.sparkRow}>
            {monthly.map((m, i) => (
              <View key={`m-${i}`} style={s.sparkCol}>
                <View style={s.sparkBarOuter}>
                  <View style={[s.sparkBarInner, { height: `${(m.count / monthlyMax) * 100}%` }]} />
                </View>
                <Text style={s.sparkVal}>{m.count}</Text>
                <Text style={s.sparkLbl} numberOfLines={1}>{m.label.split(' ')[0]}</Text>
              </View>
            ))}
          </View>
        </View>

        {/* Filtered case list */}
        <View style={s.section}>
          <View style={s.sectionHeader}>
            <Ionicons name="folder-open-outline" size={16} color={THEME.colors.primary} />
            <Text accessibilityRole="header" style={s.sectionTitle}>
              {user?.role === 'supervisor' ? 'Cases under your supervision' : 'Cases'} ({filtered.length})
            </Text>
          </View>

          <View style={s.filterRow}>
            {(['all', 'active', 'pending_approval', 'completed', 'rejected'] as Filter[]).map(f => (
              <TouchableOpacity accessibilityRole="button"
                key={f}
                style={[s.filterPill, filter === f && s.filterPillActive]}
                onPress={() => setFilter(f)}
                data-testid={`student-filter-${f}`}
              >
                <Text style={[s.filterPillText, filter === f && s.filterPillTextActive]}>
                  {f === 'pending_approval' ? 'Pending Review' : f.charAt(0).toUpperCase() + f.slice(1)}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <View style={s.searchWrap}>
            <Ionicons name="search-outline" size={16} color={THEME.colors.iconMuted} />
            <TextInput accessibilityLabel="Search by patient, reg #, procedure type"
              value={search}
              onChangeText={setSearch}
              placeholder="Search by patient, reg #, procedure type"
              placeholderTextColor={THEME.colors.placeholder}
              style={s.searchInput}
              data-testid="student-cases-search"
            />
          </View>

          {filtered.length === 0 ? (
            <View style={s.empty}>
              <Ionicons name="file-tray-outline" size={28} color={THEME.colors.borderStrong} />
              <Text style={s.emptyText}>No cases match this filter.</Text>
            </View>
          ) : (
            filtered.map((p) => {
              const themeColor = STATUS_COLORS[p.status] || THEME.colors.iconMuted;
              return (
                <TouchableOpacity accessibilityRole="button"
                  key={p.id}
                  style={[s.caseCard, { borderLeftColor: themeColor }]}
                  onPress={() => router.push(`/procedures/${p.id}`)}
                  activeOpacity={0.7}
                  data-testid={`student-case-${p.id}`}
                >
                  <View style={{ flexDirection: "row", alignItems: "center" }}>
                    {/* Circular Avatar Fallback */}
                    <View style={{
                      width: 44,
                      height: 44,
                      borderRadius: 22,
                      backgroundColor: THEME.colors.primaryLight,
                      alignItems: 'center',
                      justifyContent: 'center',
                      marginRight: 12,
                    }}>
                      <Text style={{ fontSize: 15, fontWeight: '800', color: THEME.colors.primaryDark }}>
                        {p.patient_name
                          ?.split(" ")
                          .map((n: string) => n[0])
                          .join("")
                          .toUpperCase()
                          .slice(0, 2) || "??"}
                      </Text>
                    </View>

                    <View style={{ flex: 1 }}>
                      <Text style={s.caseTitle} numberOfLines={1}>{p.patient_name || 'Unnamed'}</Text>
                      <Text style={s.caseMeta} numberOfLines={1}>
                        {p.implant_procedure_type || 'Procedure'}
                        {p.registration_number ? ` · ${p.registration_number}` : ''}
                      </Text>
                      {!!p.case_number && <Text style={s.caseMeta} numberOfLines={1}>Case ID {p.case_number}</Text>}
                      
                      <View style={{ flexDirection: "row", alignItems: "center", marginTop: 6 }}>
                        <Ionicons name="calendar-outline" size={12} color={THEME.colors.primary} />
                        <Text style={{ fontSize: 12, color: THEME.colors.textSecondary, marginLeft: 4 }}>
                          {p.procedure_date
                            ? (() => { try { return format(new Date(p.procedure_date), 'MMM dd, yyyy'); } catch { return p.procedure_date; } })()
                            : p.created_at
                              ? (() => { try { return format(new Date(p.created_at), 'MMM dd, yyyy'); } catch { return 'N/A'; } })()
                              : 'N/A'
                          }
                        </Text>
                        <Text style={{ marginHorizontal: 6, color: THEME.colors.borderStrong }}>|</Text>
                        <Ionicons name="time-outline" size={12} color={THEME.colors.primary} />
                        <Text style={{ fontSize: 12, color: THEME.colors.textSecondary, marginLeft: 4 }}>
                          {p.procedure_time || "N/A"}
                        </Text>
                      </View>
                    </View>

                    {/* Subtle chevron circle */}
                    <View style={{
                      width: 32,
                      height: 32,
                      borderRadius: 16,
                      backgroundColor: THEME.colors.background,
                      alignItems: 'center',
                      justifyContent: 'center',
                      marginLeft: 8,
                    }}>
                      <Ionicons name="chevron-forward" size={16} color={THEME.colors.primary} />
                    </View>
                  </View>

                  <View style={{ height: 1, backgroundColor: THEME.colors.surfaceMuted, marginVertical: 12 }} />

                  {(() => {
                    const statusLabel = STATUS_LABELS[p.status] || p.status;
                    const parsed = parseStatus(statusLabel);
                    const iconInfo = getStatusIconInfo(p.status, themeColor);
                    return (
                      <View style={[s.caseStatusPill, { backgroundColor: iconInfo.bg, borderColor: themeColor + '33' }]}>
                        <View style={{
                          width: 16,
                          height: 16,
                          borderRadius: 8,
                          backgroundColor: themeColor,
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}>
                          <Ionicons name={iconInfo.name} size={10} color={THEME.colors.textInverse} />
                        </View>
                        <Text style={[s.caseStatusText, { color: themeColor }]}>
                          {parsed.main}
                          {parsed.sub && (
                            <Text style={{ fontWeight: '400', color: themeColor + 'BB' }}>
                              {'  |  '}{parsed.sub}
                            </Text>
                          )}
                        </Text>
                      </View>
                    );
                  })()}
                </TouchableOpacity>
              );
            })
          )}
        </View>

        {/* Recent activity for THIS student — auto-paginated */}
        <RecentActivityWidget router={router} limit={5} studentId={id as string} />
      </ScrollView>
      <NudgeBottomSheet
        visible={nudgeOpen}
        onClose={() => setNudgeOpen(false)}
        studentId={id as string}
        studentName={studentName}
        pendingCount={k.pending_approval || 0}
        pendingCaseIds={procedures.filter(p => PENDING_STATUSES.includes(p.status)).map(p => p.id).slice(0, 10)}
      />
    </SafeAreaView>
  );
}

function KpiTile({ label, value, color, icon }: { label: string; value: number | string; color: string; icon: string }) {
  return (
    <View style={[s.kpiTile, { borderLeftColor: color }]}>
      <Ionicons name={icon as any} size={16} color={color} />
      <Text style={[s.kpiValue, { color }]}>{value}</Text>
      <Text style={s.kpiLabel}>{label}</Text>
    </View>
  );
}

function PhaseBar({ label, value, max, color }: { label: string; value: number; max: number; color: string }) {
  return (
    <View style={s.phaseCol}>
      <View style={s.phaseBarOuter}>
        <View style={[s.phaseBarInner, { backgroundColor: color, height: `${(value / max) * 100}%` }]} />
      </View>
      <Text style={[s.phaseVal, { color }]}>{value}</Text>
      <Text style={s.phaseLbl}>{label}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: THEME.colors.background },
  loadingWrap: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  header: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    paddingHorizontal: 12, paddingVertical: 10,
    backgroundColor: THEME.colors.surface, borderBottomWidth: 1, borderBottomColor: THEME.colors.border,
  },
  backBtn: { padding: 6 },
  // Pastel-blue identity chip — light tint container pairing a circular
  // avatar (student's initial in white-on-blue) with name + email. Mirrors
  // the tile-menu aesthetic so the drilldown feels part of the same system.
  identityChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: THEME.colors.primaryLight,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 14,
  },
  identityAvatar: {
    width: 36, height: 36, borderRadius: 18,
    backgroundColor: THEME.colors.primary,
    alignItems: 'center', justifyContent: 'center',
  },
  identityAvatarImg: {
    width: 36, height: 36, borderRadius: 18,
    borderWidth: 2, borderColor: THEME.colors.primary,
  },
  identityAvatarTxt: { fontSize: 15, fontWeight: '800', color: THEME.colors.textInverse },
  headerTitle: { fontSize: 16, fontWeight: '800', color: THEME.colors.primaryDark },
  headerSubtitle: { fontSize: 12, color: THEME.colors.textSecondary, marginTop: 2 },
  headerDeptRow: {
    flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4, alignSelf: 'flex-start',
    paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999,
  },
  headerDeptText: { fontSize: 12, color: THEME.colors.textBody, fontWeight: '600' },
  nudgeBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999,
    backgroundColor: THEME.colors.primary,
  },
  nudgeBtnText: { fontSize: 12, fontWeight: '800', color: THEME.colors.textInverse, letterSpacing: 0.3 },

  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16, paddingTop: 16 },
  kpiTile: {
    flexBasis: '48%', flexGrow: 1,
    backgroundColor: THEME.colors.surface, borderRadius: 12, padding: 12,
    borderLeftWidth: 4, gap: 4,
    shadowColor: THEME.colors.black, shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 3, elevation: 1,
  },
  kpiValue: { fontSize: 22, fontWeight: '800' },
  kpiLabel: { fontSize: 12, color: THEME.colors.textSecondary, fontWeight: '600', letterSpacing: 0.3 },

  section: { paddingHorizontal: 16, marginTop: 18 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 10 },
  sectionTitle: { fontSize: 15, fontWeight: '700', color: THEME.colors.primary },

  pipelineRow: {
    flexDirection: 'row', justifyContent: 'space-between',
    backgroundColor: THEME.colors.surface, borderRadius: 14, padding: 16, gap: 8,
    shadowColor: THEME.colors.black, shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 4, elevation: 1,
  },
  phaseCol: { flex: 1, alignItems: 'center', gap: 4 },
  phaseBarOuter: { width: 22, height: 80, backgroundColor: THEME.colors.surfaceMuted, borderRadius: 6, justifyContent: 'flex-end', overflow: 'hidden' },
  phaseBarInner: { width: '100%' },
  phaseVal: { fontSize: 14, fontWeight: '800' },
  phaseLbl: { fontSize: 12, color: THEME.colors.textMuted, fontWeight: '600' },

  sparkRow: {
    flexDirection: 'row', justifyContent: 'space-between',
    backgroundColor: THEME.colors.surface, borderRadius: 14, padding: 16, gap: 6,
    shadowColor: THEME.colors.black, shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 4, elevation: 1,
  },
  sparkCol: { flex: 1, alignItems: 'center', gap: 3 },
  sparkBarOuter: { width: 18, height: 60, backgroundColor: THEME.colors.primaryLight, borderRadius: 4, justifyContent: 'flex-end', overflow: 'hidden' },
  sparkBarInner: { width: '100%', backgroundColor: THEME.colors.primary, borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  sparkVal: { fontSize: 12, fontWeight: '700', color: THEME.colors.primaryDark },
  sparkLbl: { fontSize: 12, color: THEME.colors.textMuted, fontWeight: '600' },

  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 },
  filterPill: {
    paddingHorizontal: 12, paddingVertical: 6,
    borderRadius: 999, borderWidth: 1, borderColor: THEME.colors.borderStrong, backgroundColor: THEME.colors.surface,
  },
  filterPillActive: { backgroundColor: THEME.colors.primary, borderColor: THEME.colors.primary },
  filterPillText: { fontSize: 11, fontWeight: '700', color: THEME.colors.textSecondary, letterSpacing: 0.2 },
  filterPillTextActive: { color: THEME.colors.textInverse },

  searchWrap: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: 10, paddingVertical: 6, marginBottom: 10,
    borderRadius: 10, backgroundColor: THEME.colors.surface, borderWidth: 1, borderColor: THEME.colors.border,
  },
  searchInput: { flex: 1, fontSize: 13, color: THEME.colors.textBody, paddingVertical: 4, paddingHorizontal: 0 } as any,

  empty: { alignItems: 'center', paddingVertical: 28, gap: 6 },
  emptyText: { fontSize: 12, color: THEME.colors.textMuted, fontWeight: '600' },

  caseCard: {
    backgroundColor: THEME.colors.surface,
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: THEME.colors.border,
    borderLeftWidth: 4,
    shadowColor: THEME.colors.surfaceDark,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.03,
    shadowRadius: 8,
    elevation: 2,
  },
  caseStatusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    alignSelf: 'flex-start',
    gap: 6,
  },
  caseStatusText: { fontSize: 12, fontWeight: '700' },
  caseTitle: { fontSize: 16, fontWeight: '700', color: THEME.colors.primaryDark },
  caseMeta: { fontSize: 13, color: THEME.colors.textSecondary, marginTop: 2 },
  caseMetaSub: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 1 },
});
