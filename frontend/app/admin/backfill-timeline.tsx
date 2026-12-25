/**
 * iter-332: Admin "Treatment Timeline Backfill" screen
 *
 * Lists legacy procedures that are missing one or more clinical
 * "Done On" dates and lets the Implant In-Charge / Administrator fill
 * them in. The backend endpoint enforces chronological order across
 * phases and rejects future dates; partial updates are allowed.
 */
import { matchesCaseId } from '@/utils/caseId';
import { term } from '@/utils/clinic';
import { THEME } from '@/constants/theme';
import React, { useState, useEffect, useMemo } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, Platform, TextInput } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import ScrollView from '@/components/KeyboardAwareScrollView';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import api from '../../utils/api';
import { useAuth } from '../../contexts/AuthContext';
import CalendarPicker from '../../components/CalendarPicker';
import { notify } from '../../utils/toast';

type TimelineCase = {
  id: string;
  patient_name?: string;
  registration_number?: string;
  case_number?: string;
  status?: string;
  student_name?: string;
  procedure_date?: string;
  implant_procedure_type?: string;
  phase2_actual_done_date?: string | null;
  phase3_done_date?: string | null;
  phase4_step1_done_date?: string | null;
  phase4_step2_done_date?: string | null;
  missing_fields: string[];
};

const FIELDS: { key: keyof TimelineCase; label: string }[] = [
  { key: 'procedure_date', label: 'Phase 1 — Planning' },
  { key: 'phase2_actual_done_date', label: 'Phase 2 — Surgery' },
  { key: 'phase3_done_date', label: 'Phase 3 — Healing' },
  { key: 'phase4_step1_done_date', label: 'Phase 4 Step 1 — Impressions' },
  { key: 'phase4_step2_done_date', label: 'Phase 4 Step 2 — Delivery' },
];

const getInitials = (name?: string) => {
  if (!name) return '??';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
};

const getStatusColor = (status?: string) => {
  const s = (status || '').toLowerCase();
  if (s.includes('approved') || s.includes('complete')) return THEME.colors.successLight;
  if (s.includes('pending') || s.includes('review') || s.includes('progress')) return THEME.colors.warningLight;
  if (s.includes('fail') || s.includes('reject') || s.includes('error')) return THEME.colors.dangerLight;
  return THEME.colors.surfaceSubtle;
};

const getStatusTextColor = (status?: string) => {
  const s = (status || '').toLowerCase();
  if (s.includes('approved') || s.includes('complete')) return THEME.colors.success;
  if (s.includes('pending') || s.includes('review') || s.includes('progress')) return THEME.colors.gold;
  if (s.includes('fail') || s.includes('reject') || s.includes('error')) return THEME.colors.danger;
  return THEME.colors.textMuted;
};

export default function TimelineBackfillScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [cases, setCases] = useState<TimelineCase[]>([]);
  const [edits, setEdits] = useState<Record<string, Record<string, string>>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const filteredCases = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return cases;
    return cases.filter(c =>
      matchesCaseId(c.case_number, q) ||
      [c.patient_name, c.registration_number, c.student_name]
        .some(v => (v || '').toLowerCase().includes(q))
    );
  }, [cases, search]);

  const canAccess = user?.role === 'implant_incharge' || user?.role === 'administrator';

  const load = async () => {
    setLoading(true);
    try {
      const res = await api.get('/admin/cases-missing-timeline');
      setCases(res.data?.items || []);
      const seeded: Record<string, Record<string, string>> = {};
      (res.data?.items || []).forEach((c: TimelineCase) => {
        seeded[c.id] = {
          procedure_date: c.procedure_date || '',
          phase2_actual_done_date: c.phase2_actual_done_date || '',
          phase3_done_date: c.phase3_done_date || '',
          phase4_step1_done_date: c.phase4_step1_done_date || '',
          phase4_step2_done_date: c.phase4_step2_done_date || '',
        };
      });
      setEdits(seeded);
    } catch (e: any) {
      notify('Error', e?.response?.data?.detail || 'Failed to load cases');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (canAccess) load();
  }, [canAccess]);

  const setField = (caseId: string, field: string, value: string) => {
    setEdits(prev => ({ ...prev, [caseId]: { ...(prev[caseId] || {}), [field]: value } }));
  };

  const save = async (caseId: string) => {
    setSavingId(caseId);
    try {
      const e = edits[caseId] || {};
      const body: Record<string, string | null> = {};
      FIELDS.forEach(f => {
        const v = (e[f.key as string] || '').trim();
        if (v) body[f.key as string] = v;
      });
      const res = await api.patch(`/admin/procedures/${caseId}/timeline`, body);
      if (res.data?.updated) {
        notify('Saved', 'Treatment timeline updated for this case.');
        await load();
      } else {
        notify('No changes', 'Nothing to save.');
      }
    } catch (err: any) {
      notify('Save Failed', err?.response?.data?.detail || 'Could not save timeline');
    } finally {
      setSavingId(null);
    }
  };

  if (!canAccess) {
    return (
      <SafeAreaView style={s.container}>
        <Text style={s.errorText}>You don&apos;t have permission to view this page.</Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={s.container} edges={['top', 'bottom']}>
      <View style={s.header}>
        <TouchableOpacity accessibilityRole="button"
          onPress={() => router.back()}
          style={s.backBtn}
          testID="backfill-back-btn"
          accessibilityLabel="Go back"
        >
          <Ionicons name="chevron-back" size={24} color={THEME.colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1, marginLeft: 12 }}>
          <Text accessibilityRole="header" style={s.headerTitle}>Treatment Timeline — Backfill</Text>
          <Text style={s.headerSub}>Fill in the clinical &ldquo;Done On&rdquo; dates on legacy cases.</Text>
        </View>
      </View>
      {loading ? (
        <View style={s.center}><ActivityIndicator size="large" color={THEME.colors.text} /></View>
      ) : cases.length === 0 ? (
        <View style={s.center}>
          <Ionicons name="checkmark-done-circle" size={56} color={THEME.colors.success} />
          <Text style={s.emptyText}>All caught up. No legacy cases need backfilling.</Text>
        </View>
      ) : (
        <>
        <View style={s.searchBar}>
          <Ionicons name="search" size={18} color={THEME.colors.iconMuted} />
          <TextInput accessibilityLabel={term("Search patient, reg no. or student")}
            style={s.searchInput}
            value={search}
            onChangeText={setSearch}
            placeholder={term("Search patient, reg no. or student")}
            placeholderTextColor={THEME.colors.placeholder}
            autoCorrect={false}
            autoCapitalize="none"
            returnKeyType="search"
            clearButtonMode="never"
            testID="backfill-search-input"
          />
          {!!search && (
            <TouchableOpacity accessibilityRole="button" onPress={() => setSearch('')} accessibilityLabel="Clear search" testID="backfill-search-clear">
              <Ionicons name="close-circle" size={18} color={THEME.colors.iconMuted} />
            </TouchableOpacity>
          )}
        </View>
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
          {/* Stats summary banner */}
          <View style={s.statsCard}>
            <View style={s.statsIconContainer}>
              <Ionicons name="alert-circle" size={20} color={THEME.colors.warning} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.statsTitle}>Backfill Checklist</Text>
              <Text style={s.statsSub}>
                {search.trim()
                  ? `${filteredCases.length} of ${cases.length} case${cases.length === 1 ? '' : 's'} match your search.`
                  : `${cases.length} case${cases.length === 1 ? '' : 's'} require clinical date updates.`}
              </Text>
            </View>
            <View style={s.statsBadge}>
              <Text style={s.statsBadgeText}>{cases.length}</Text>
            </View>
          </View>

          {filteredCases.length === 0 && (
            <View style={s.noResults}>
              <Ionicons name="search-outline" size={36} color={THEME.colors.borderStrong} />
              <Text style={s.noResultsText}>No patients match &ldquo;{search.trim()}&rdquo;.</Text>
            </View>
          )}

          {filteredCases.map(c => (
            <View key={c.id} style={s.card} data-testid={`backfill-card-${c.id}`}>
              {/* Card Header */}
              <TouchableOpacity accessibilityRole="button"
                onPress={() => router.push(`/procedures/${c.id}`)}
                style={s.cardHeader}
                accessibilityLabel={`View details for ${c.patient_name || 'patient'}`}
              >
                <View style={s.avatarContainer}>
                  <Text style={s.avatarText}>{getInitials(c.patient_name)}</Text>
                </View>
                <View style={{ flex: 1, marginLeft: 12 }}>
                  <Text style={s.patientName}>{c.patient_name || 'Unknown patient'}</Text>
                  
                  <View style={s.metaBadges}>
                    {c.registration_number && (
                      <View style={s.badge}>
                        <Ionicons name="card-outline" size={12} color={THEME.colors.textMuted} />
                        <Text style={s.badgeText}>Reg {c.registration_number}</Text>
                      </View>
                    )}
                    {!!c.case_number && (
                      <View style={s.badge}>
                        <Ionicons name="pricetag-outline" size={12} color={THEME.colors.textMuted} />
                        <Text style={s.badgeText}>{c.case_number}</Text>
                      </View>
                    )}
                    {c.student_name && (
                      <View style={s.badge}>
                        <Ionicons name="person-outline" size={12} color={THEME.colors.textMuted} />
                        <Text style={s.badgeText}>{c.student_name}</Text>
                      </View>
                    )}
                  </View>
                </View>
              </TouchableOpacity>

              {/* Subtitle Chips */}
              <View style={s.chipsRow}>
                <View style={[s.chip, { backgroundColor: THEME.colors.primarySubtle }]}>
                  <Text style={[s.chipText, { color: THEME.colors.primary }]}>
                    {c.implant_procedure_type || 'Implant Case'}
                  </Text>
                </View>
                <View style={[s.chip, { backgroundColor: getStatusColor(c.status) }]}>
                  <Text style={[s.chipText, { color: getStatusTextColor(c.status) }]}>
                    {(c.status || '').replace(/_/g, ' ').toUpperCase()}
                  </Text>
                </View>
              </View>

              {/* Vertical Timeline */}
              <View style={s.timelineContainer}>
                {FIELDS.map((f, idx) => {
                  const missing = c.missing_fields.includes(f.key as string);
                  const value = edits[c.id]?.[f.key as string] || '';
                  const hasValue = !!value;

                  return (
                    <View key={f.key as string} style={s.timelineRow}>
                      {/* Left timeline connector line and dot */}
                      <View style={s.timelineLeft}>
                        {idx < FIELDS.length - 1 && (
                          <View style={s.timelineLine} />
                        )}
                        <View style={[
                          s.timelineDot,
                          hasValue ? s.dotCompleted : s.dotMissing
                        ]}>
                          {hasValue ? (
                            <Ionicons name="checkmark" size={10} color={THEME.colors.textInverse} />
                          ) : (
                            <View style={s.dotInnerMissing} />
                          )}
                        </View>
                      </View>

                      {/* Right field label and input */}
                      <View style={s.timelineRight}>
                        <Text style={[s.fieldLabel, missing && { color: THEME.colors.danger }]}>
                          {f.label}{missing ? ' *' : ''}
                        </Text>
                        <CalendarPicker
                          value={value}
                          onChange={(v) => setField(c.id, f.key as string, v)}
                          placeholder="Select date"
                          allowPast
                          allowFuture={false}
                          compact
                          variant="standard"
                          testID={`backfill-${c.id}-${f.key as string}`}
                        />
                      </View>
                    </View>
                  );
                })}
              </View>

              {/* Card Action */}
              <TouchableOpacity accessibilityRole="button"
                style={[s.saveBtn, savingId === c.id && { opacity: 0.6 }]}
                disabled={savingId === c.id}
                onPress={() => save(c.id)}
                data-testid={`backfill-save-${c.id}`}
              >
                {savingId === c.id ? <ActivityIndicator color={THEME.colors.textInverse} /> : (
                  <>
                    <Ionicons name="save" size={16} color={THEME.colors.textInverse} />
                    <Text style={s.saveText}>Save Timeline</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          ))}
        </ScrollView>
        </>
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: THEME.colors.surfaceSubtle },
  header: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 16, paddingVertical: 14,
    borderBottomWidth: 1, borderBottomColor: THEME.colors.borderLight, backgroundColor: THEME.colors.surface,
  },
  backBtn: {
    width: 38, height: 38, borderRadius: 19,
    backgroundColor: THEME.colors.background, alignItems: 'center', justifyContent: 'center',
  },
  headerTitle: { fontSize: 16, fontWeight: '800', color: THEME.colors.text },
  headerSub: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 2 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  emptyText: { color: THEME.colors.textBody, fontSize: 14, fontWeight: '600', marginTop: 14, textAlign: 'center' },
  
  searchBar: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    marginHorizontal: 16, marginTop: 12, paddingHorizontal: 12,
    backgroundColor: THEME.colors.surface, borderRadius: 12, borderWidth: 1, borderColor: THEME.colors.border,
  },
  searchInput: {
    flex: 1, fontSize: 14, color: THEME.colors.text,
    paddingVertical: Platform.OS === 'ios' ? 11 : 8,
  },
  noResults: { alignItems: 'center', paddingVertical: 32 },
  noResultsText: { color: THEME.colors.textMuted, fontSize: 13, fontWeight: '600', marginTop: 10, textAlign: 'center' },

  statsCard: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: THEME.colors.surface,
    borderRadius: 12, padding: 12, marginBottom: 16,
    borderWidth: 1, borderColor: THEME.colors.borderLight,
    shadowColor: THEME.colors.black, shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03, shadowRadius: 3, elevation: 1,
  },
  statsIconContainer: {
    width: 36, height: 36, borderRadius: 8, backgroundColor: THEME.colors.goldLight,
    alignItems: 'center', justifyContent: 'center', marginRight: 12,
  },
  statsTitle: { fontSize: 13, fontWeight: '700', color: THEME.colors.text },
  statsSub: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 1 },
  statsBadge: {
    backgroundColor: THEME.colors.warning, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12,
  },
  statsBadgeText: { color: THEME.colors.textInverse, fontSize: 11, fontWeight: '700' },

  card: {
    backgroundColor: THEME.colors.surface, borderRadius: 16, padding: 16, marginBottom: 16,
    borderWidth: 1, borderColor: THEME.colors.borderLight,
    shadowColor: THEME.colors.black, shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04, shadowRadius: 4, elevation: 2,
  },
  cardHeader: {
    flexDirection: 'row', alignItems: 'center', paddingBottom: 12,
  },
  avatarContainer: {
    width: 44, height: 44, borderRadius: 22, backgroundColor: THEME.colors.surfaceMuted,
    alignItems: 'center', justifyContent: 'center',
  },
  avatarText: { fontSize: 16, fontWeight: '700', color: THEME.colors.textBody },
  patientName: { fontSize: 15, fontWeight: '800', color: THEME.colors.text },
  metaBadges: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  badgeText: { fontSize: 11, color: THEME.colors.textMuted, fontWeight: '500' },
  
  chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingBottom: 16, borderBottomWidth: 1, borderBottomColor: THEME.colors.borderLight },
  chip: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  chipText: { fontSize: 11, fontWeight: '700', letterSpacing: 0.3 },

  timelineContainer: { marginTop: 16, paddingLeft: 4 },
  timelineRow: { flexDirection: 'row', minHeight: 70, marginBottom: 12 },
  timelineLeft: { width: 32, alignItems: 'center', position: 'relative' },
  timelineLine: { position: 'absolute', top: 22, bottom: -20, left: 15, width: 2, backgroundColor: THEME.colors.background },
  timelineDot: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, alignItems: 'center', justifyContent: 'center', backgroundColor: THEME.colors.surface, zIndex: 10, top: 2 },
  dotCompleted: { backgroundColor: THEME.colors.success, borderColor: THEME.colors.success },
  dotMissing: { borderColor: THEME.colors.danger },
  dotInnerMissing: { width: 6, height: 6, borderRadius: 3, backgroundColor: THEME.colors.danger },
  timelineRight: { flex: 1, paddingLeft: 8 },

  fieldLabel: { fontSize: 12, fontWeight: '700', color: THEME.colors.textBody, marginBottom: 6 },
  saveBtn: {
    marginTop: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: 6, backgroundColor: THEME.colors.surfaceDark, borderRadius: 12, paddingVertical: 12,
  },
  saveText: { color: THEME.colors.textInverse, fontWeight: '700', fontSize: 13 },
  errorText: { textAlign: 'center', marginTop: 80, color: THEME.colors.danger, fontWeight: '600' },
});
