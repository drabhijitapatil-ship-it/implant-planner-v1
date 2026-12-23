import { term } from '@/utils/clinic';
import { THEME } from '@/constants/theme';
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, FlatList, RefreshControl, TextInput, Alert } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useAuth } from '../../contexts/AuthContext';
import api from '../../utils/api';
import BackButton from '../../components/BackButton';
import { EmptyState, ErrorState, ListSkeleton } from '../../components/ListState';
import { loadErrorText } from '../../utils/loadError';

interface Thread {
  id: string;
  procedure_id: string;
  patient_name_display: string;
  student_name?: string;
  supervisor_name?: string;
  implant_procedure_type?: string;
  case_status?: string;
  status: 'open' | 'closed' | 'removed';
  reply_count: number;
  last_activity_at?: string;
  tags: string[];
  bookmarked?: boolean;
  anonymous: boolean;
  shared_by_display?: string;
}

const STATUS_LABELS: Record<string, string> = {
  draft: 'Draft',
  submitted: 'Phase 1 — Submitted',
  phase1_approved: 'Phase 1 — Approved',
  phase2_ready: 'Phase 2 — In Progress',
  phase2_submitted: 'Phase 2 — Submitted',
  phase2_approved: 'Phase 2 — Approved',
  phase3_ready: 'Phase 3 — In Progress',
  phase3_submitted: 'Phase 3 — Submitted',
  phase3_approved: 'Phase 3 — Approved',
  phase4_ready: 'Phase 4 — In Progress',
  phase4_submitted: 'Phase 4 — Submitted',
  completed: 'Completed',
};

function fmtRel(iso?: string): string {
  if (!iso) return '';
  const now = Date.now();
  const then = new Date(iso).getTime();
  const delta = Math.max(0, now - then) / 1000;
  if (delta < 60) return 'just now';
  if (delta < 3600) return `${Math.floor(delta / 60)}m ago`;
  if (delta < 86400) return `${Math.floor(delta / 3600)}h ago`;
  if (delta < 86400 * 7) return `${Math.floor(delta / 86400)}d ago`;
  return new Date(iso).toLocaleDateString();
}

export default function ForumListScreen() {
  const { user } = useAuth();
  const [threads, setThreads] = useState<Thread[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'open' | 'closed' | 'mine' | 'bookmarked'>('all');
  const [tag, setTag] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isNurse = user?.role === 'nurse';

  const fetchThreads = useCallback(async () => {
    try {
      const params: any = {};
      if (filter === 'open') params.status = 'open';
      else if (filter === 'closed') params.status = 'closed';
      else if (filter === 'mine') params.mine_only = true;
      else if (filter === 'bookmarked') params.bookmarked = true;
      if (query.trim()) params.q = query.trim();
      if (tag) params.tag = tag;
      const res = await api.get('/forum/threads', { params });
      setThreads(res.data?.items || []);
      setError(null);
    } catch (e: any) {
      setError(e?.response?.status === 403 ? 'Discussion Forum is not available for your role.' : loadErrorText(e));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [filter, query, tag]);

  useEffect(() => {
    if (isNurse) return;
    fetchThreads();
    // Stamp last-seen-at timestamp to clear the hamburger red dot.
    api.post('/forum/mark-seen').catch(() => {});
  }, [fetchThreads, isNurse]);

  useFocusEffect(useCallback(() => { if (!isNurse) fetchThreads(); }, [fetchThreads, isNurse]));

  const uniqueTags = Array.from(new Set(threads.flatMap(t => t.tags || []))).sort();

  if (isNurse) {
    return (
      <SafeAreaView style={s.empty}>
        <Ionicons name="lock-closed" size={48} color={THEME.colors.iconMuted} />
        <Text style={s.emptyText}>{term("Discussion Forum is not available for nurses.")}</Text>
        <TouchableOpacity accessibilityRole="button" style={s.backBtn} onPress={() => router.replace('/dashboard')}>
          <Text style={s.backTxt}>Back to Dashboard</Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  const renderCard = ({ item }: { item: Thread }) => {
    const caseStage = STATUS_LABELS[item.case_status || ''] || item.case_status || 'In Progress';
    const statusBadge = item.status === 'closed' ? { bg: THEME.colors.warningLight, fg: THEME.colors.warning, icon: 'lock-closed' as const, label: 'Closed' }
      : item.status === 'removed' ? { bg: THEME.colors.dangerLight, fg: THEME.colors.dangerDark, icon: 'trash' as const, label: 'Removed' }
      : null;
    return (
      <TouchableOpacity accessibilityRole="button"
        style={s.card}
        onPress={() => router.push(`/forum/${item.id}` as any)}
        activeOpacity={0.75}
        data-testid={`forum-thread-${item.id}`}
      >
        <View style={s.cardHeader}>
          <Text style={s.patient} numberOfLines={1}>{item.patient_name_display || 'Patient'}</Text>
          {statusBadge && (
            <View style={[s.statusBadge, { backgroundColor: statusBadge.bg }]}>
              <Ionicons name={statusBadge.icon} size={11} color={statusBadge.fg} />
              <Text style={[s.statusBadgeTxt, { color: statusBadge.fg }]}>{statusBadge.label}</Text>
            </View>
          )}
        </View>
        {item.implant_procedure_type && (
          <Text style={s.procType} numberOfLines={1}>{item.implant_procedure_type}</Text>
        )}
        <View style={s.metaRow}>
          {item.student_name && <Text style={s.meta}>{term("Student: ")}<Text style={s.metaVal}>{item.student_name}</Text></Text>}
          {item.supervisor_name && <Text style={s.meta}>{term(" •  Supervisor: ")}<Text style={s.metaVal}>{item.supervisor_name}</Text></Text>}
        </View>
        <View style={s.stageRow}>
          <View style={s.stageBadge}>
            <Ionicons name="git-branch" size={11} color={THEME.colors.primary} />
            <Text style={s.stageTxt}>{caseStage}</Text>
          </View>
          {item.anonymous && (
            <View style={[s.stageBadge, { backgroundColor: THEME.colors.surfaceMuted }]}>
              <Ionicons name="eye-off" size={11} color={THEME.colors.textSecondary} />
              <Text style={[s.stageTxt, { color: THEME.colors.textSecondary }]}>Anonymous</Text>
            </View>
          )}
          {item.bookmarked && <Ionicons name="bookmark" size={14} color={THEME.colors.gold} />}
        </View>
        {(item.tags || []).length > 0 && (
          <View style={s.tagsRow}>
            {item.tags.slice(0, 4).map(t => (
              <View key={t} style={s.tag}><Text style={s.tagTxt}>{t}</Text></View>
            ))}
          </View>
        )}
        <View style={s.footerRow}>
          <View style={s.footerItem}>
            <Ionicons name="chatbubble-outline" size={13} color={THEME.colors.textMuted} />
            <Text style={s.footerTxt}>{item.reply_count} {item.reply_count === 1 ? 'reply' : 'replies'}</Text>
          </View>
          <Text style={s.footerTxt}>{fmtRel(item.last_activity_at)}</Text>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      {/* Single top row — floating BackButton on the left, Forum/Chat
          segmented pill in the remaining space (visually centered). */}
      <View style={s.topRow}>
        <BackButton testID="forum-back-btn" />
        <View style={s.segmentWrap}>
          <View style={s.segment}>
            <TouchableOpacity accessibilityRole="button" accessibilityState={{ selected: true, disabled: true }} style={[s.segmentBtn, s.segmentBtnActive]} disabled testID="segment-forum" accessibilityLabel="Forum" /* @ts-ignore */ data-testid="segment-forum">
              <Ionicons name="chatbubbles" size={14} color={THEME.colors.textInverse} />
              <Text style={s.segmentTxtActive}>Forum</Text>
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" style={s.segmentBtn} onPress={() => router.push('/forum/chat' as any)} testID="segment-chat" accessibilityLabel="Chat" /* @ts-ignore */ data-testid="segment-chat">
              <Ionicons name="chatbox-ellipses-outline" size={14} color={THEME.colors.primary} />
              <Text style={s.segmentTxt}>Chat</Text>
            </TouchableOpacity>
          </View>
        </View>
        {/* Spacer mirroring BackButton width keeps the pill optically centered */}
        <View style={{ width: 44 }} />
      </View>

      <View style={s.searchBar}>
        <Ionicons name="search" size={18} color={THEME.colors.iconMuted} />
        <TextInput accessibilityLabel={term("Search patient, student, procedure")}
          style={s.searchInput}
          placeholder={term("Search patient, student, procedure...")}
          value={query}
          onChangeText={setQuery}
          returnKeyType="search"
          onSubmitEditing={fetchThreads}
          data-testid="forum-search-input"
        />
        {!!query && (
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Clear" onPress={() => { setQuery(''); }}>
            <Ionicons name="close-circle" size={18} color={THEME.colors.iconMuted} />
          </TouchableOpacity>
        )}
      </View>

      <View style={s.filters}>
        {([['all', 'All'], ['open', 'Open'], ['closed', 'Closed'], ['mine', 'Mine'], ['bookmarked', 'Bookmarked']] as const).map(([k, l]) => (
          <TouchableOpacity accessibilityRole="button"
            key={k}
            style={[s.filterChip, filter === k && s.filterChipActive]}
            onPress={() => setFilter(k as any)}
            data-testid={`forum-filter-${k}`}
          >
            <Text style={[s.filterChipTxt, filter === k && s.filterChipTxtActive]}>{l}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {uniqueTags.length > 0 && (
        <View style={s.tagsFilter}>
          <TouchableOpacity accessibilityRole="button" onPress={() => setTag(null)} style={[s.tagFilter, !tag && s.tagFilterActive]}>
            <Text style={[s.tagFilterTxt, !tag && s.tagFilterTxtActive]}>All tags</Text>
          </TouchableOpacity>
          {uniqueTags.slice(0, 8).map(t => (
            <TouchableOpacity accessibilityRole="button" key={t} onPress={() => setTag(tag === t ? null : t)} style={[s.tagFilter, tag === t && s.tagFilterActive]}>
              <Text style={[s.tagFilterTxt, tag === t && s.tagFilterTxtActive]}>{t}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {loading ? (
        <ListSkeleton />
      ) : error && threads.length === 0 ? (
        <ErrorState message={error} onRetry={() => { setLoading(true); fetchThreads(); }} />
      ) : threads.length === 0 ? (
        <EmptyState icon="chatbubbles-outline" title="No discussions yet" hint="Share a case from My Cases (three-dot menu) to start a discussion." />
      ) : (
        <FlatList
          data={threads}
          renderItem={renderCard}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ padding: 14, paddingBottom: 40 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); fetchThreads(); }} />}
        />
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: THEME.colors.background },
  // Single header row containing the floating BackButton + segmented Forum/
  // Chat pill on the same line — keeps the screen-top compact and aligned.
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingTop: 6,
    paddingBottom: 6,
    gap: 10,
  },
  segmentWrap: { flex: 1, alignItems: 'center' },
  // Legacy styles retained for any indirect references; not rendered now.
  backBtnWrap: { paddingHorizontal: 12, paddingTop: 6, paddingBottom: 0, alignItems: 'flex-start' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12, backgroundColor: THEME.colors.surface, borderBottomWidth: 1, borderBottomColor: THEME.colors.borderLight },
  headerTitle: { fontSize: 18, fontWeight: '700', color: THEME.colors.textBody },
  segmentRow: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 6, alignItems: 'center' },
  segment: { flexDirection: 'row', backgroundColor: THEME.colors.surfaceMuted, borderRadius: 22, padding: 3, gap: 2 },
  segmentBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 22, paddingVertical: 7, borderRadius: 18 },
  segmentBtnActive: { backgroundColor: THEME.colors.primary },
  segmentTxt: { fontSize: 13, fontWeight: '700', color: THEME.colors.primary },
  segmentTxtActive: { fontSize: 13, fontWeight: '700', color: THEME.colors.textInverse },
  searchBar: { flexDirection: 'row', alignItems: 'center', gap: 8, margin: 12, backgroundColor: THEME.colors.surface, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 10, borderWidth: 1, borderColor: THEME.colors.border },
  searchInput: { flex: 1, fontSize: 14, color: THEME.colors.textBody, outlineWidth: 0 as any },
  filters: { flexDirection: 'row', gap: 8, paddingHorizontal: 12, marginBottom: 8, flexWrap: 'wrap' },
  filterChip: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 16, borderWidth: 1, borderColor: THEME.colors.borderStrong, backgroundColor: THEME.colors.surface },
  filterChipActive: { backgroundColor: THEME.colors.primary, borderColor: THEME.colors.primary },
  filterChipTxt: { fontSize: 12, color: THEME.colors.textSecondary, fontWeight: '600' },
  filterChipTxtActive: { color: THEME.colors.textInverse },
  tagsFilter: { flexDirection: 'row', gap: 6, paddingHorizontal: 12, marginBottom: 8, flexWrap: 'wrap' },
  tagFilter: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, backgroundColor: THEME.colors.surfaceMuted },
  tagFilterActive: { backgroundColor: THEME.colors.primaryBorder },
  tagFilterTxt: { fontSize: 11, color: THEME.colors.textMuted },
  tagFilterTxtActive: { color: THEME.colors.primaryDark, fontWeight: '700' },
  card: { backgroundColor: THEME.colors.surface, borderRadius: 12, padding: 14, marginBottom: 10, borderWidth: 1, borderColor: THEME.colors.borderLight },
  cardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 4 },
  patient: { flex: 1, fontSize: 16, fontWeight: '700', color: THEME.colors.textBody },
  statusBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10 },
  statusBadgeTxt: { fontSize: 11, fontWeight: '700' },
  procType: { fontSize: 13, color: THEME.colors.primary, fontWeight: '600', marginBottom: 6 },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 8 },
  meta: { fontSize: 12, color: THEME.colors.textMuted },
  metaVal: { color: THEME.colors.textBody, fontWeight: '600' },
  stageRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6, flexWrap: 'wrap' },
  stageBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: THEME.colors.primaryLight, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10 },
  stageTxt: { fontSize: 11, color: THEME.colors.primary, fontWeight: '600' },
  tagsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginBottom: 6 },
  tag: { backgroundColor: THEME.colors.background, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 8 },
  tagTxt: { fontSize: 11, color: THEME.colors.textMuted },
  footerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 6, borderTopWidth: 1, borderTopColor: THEME.colors.borderLight },
  footerItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  footerTxt: { fontSize: 12, color: THEME.colors.textMuted },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 40 },
  emptyText: { fontSize: 15, color: THEME.colors.textSecondary, marginTop: 12, fontWeight: '600', textAlign: 'center' },
  emptySub: { fontSize: 13, color: THEME.colors.textMuted, marginTop: 6, textAlign: 'center' },
  errorTxt: { fontSize: 14, color: THEME.colors.danger, marginTop: 10, textAlign: 'center' },
  backBtn: { marginTop: 16, paddingHorizontal: 20, paddingVertical: 10, borderRadius: 8, backgroundColor: THEME.colors.primary },
  backTxt: { fontSize: 14, fontWeight: '600', color: THEME.colors.textInverse },
});
