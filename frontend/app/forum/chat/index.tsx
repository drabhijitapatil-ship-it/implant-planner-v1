import { term } from '@/utils/clinic';
import { THEME } from '@/constants/theme';
import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, TextInput, FlatList, RefreshControl } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useAuth } from '../../../contexts/AuthContext';
import api from '../../../utils/api';
import BackButton from '../../../components/BackButton';
import { EmptyState, ErrorState, ListSkeleton } from '../../../components/ListState';
import { loadErrorText } from '../../../utils/loadError';

interface Group {
  id: string; kind: string; name: string; type: string; photo_url?: string;
  members: string[]; last_message_preview?: string; last_message_at?: string; locked?: boolean;
  unread_count?: number;
}

function fmtRel(iso?: string): string {
  if (!iso) return '';
  const d = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (d < 60) return 'just now';
  if (d < 3600) return `${Math.floor(d/60)}m ago`;
  if (d < 86400) return `${Math.floor(d/3600)}h ago`;
  if (d < 86400 * 7) return `${Math.floor(d/86400)}d ago`;
  if (d < 86400 * 365) return `${Math.floor(d/86400/30)}mo ago`;
  return 'last year';
}

export default function ChatListScreen() {
  const { user } = useAuth();
  const [groups, setGroups] = useState<Group[]>([]);
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api.get('/chat/groups', { params: q ? { q } : {} });
      setGroups(res.data?.items || []);
      setLoadError(null);
    } catch (e) {
      setLoadError(loadErrorText(e));
    } finally { setLoading(false); setRefreshing(false); }
  }, [q]);

  useFocusEffect(useCallback(() => { load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, [load]));

  if (user?.role === 'nurse') {
    return <SafeAreaView style={s.screen}><View style={s.empty}><Ionicons name="lock-closed" size={48} color={THEME.colors.iconMuted} /><Text style={s.emptyTxt}>{term("Chat is not available for nurses.")}</Text></View></SafeAreaView>;
  }

  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      {/* Single top row — BackButton + segmented Forum/Chat pill aligned. */}
      <View style={s.topRow}>
        <BackButton testID="chat-back-btn" />
        <View style={s.segmentWrap}>
          <View style={s.segment}>
            <TouchableOpacity accessibilityRole="button" style={s.segmentBtn} onPress={() => router.replace('/forum' as any)}>
              <Ionicons name="chatbubbles-outline" size={14} color={THEME.colors.primary} />
              <Text style={s.segmentTxt}>Forum</Text>
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" accessibilityState={{ selected: true, disabled: true }} style={[s.segmentBtn, s.segmentBtnActive]} disabled>
              <Ionicons name="chatbox-ellipses" size={14} color={THEME.colors.textInverse} />
              <Text style={s.segmentTxtActive}>Chat</Text>
            </TouchableOpacity>
          </View>
        </View>
        <View style={{ width: 44 }} />
      </View>
      <View style={s.searchBar}>
        <Ionicons name="search" size={18} color={THEME.colors.iconMuted} />
        <TextInput accessibilityLabel="Search groups" style={s.searchInput} placeholder="Search groups..." value={q} onChangeText={setQ} returnKeyType="search" onSubmitEditing={load} />
      </View>
      <TouchableOpacity accessibilityRole="button" style={s.newGroupBtn} onPress={() => router.push('/forum/chat/create' as any)} testID="new-group-btn" accessibilityLabel="New group" /* @ts-ignore */ data-testid="new-group-btn">
        <View style={s.newGroupIcon}><Ionicons name="people" size={20} color={THEME.colors.textInverse} /></View>
        <Text style={s.newGroupTxt}>Start New Group Chat</Text>
        <Ionicons name="add" size={22} color={THEME.colors.textInverse} />
      </TouchableOpacity>
      {loading ? <ListSkeleton /> : (
        <FlatList
          data={groups}
          keyExtractor={(it) => it.id}
          contentContainerStyle={{ padding: 12, paddingBottom: 40 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} />}
          renderItem={({ item }) => (
            <TouchableOpacity accessibilityRole="button" style={s.row} onPress={() => router.push(`/forum/chat/${item.id}` as any)} testID={`chat-group-${item.id}`} accessibilityLabel={`${item.name}${(item.unread_count || 0) > 0 ? `, ${item.unread_count} unread` : ""}`} /* @ts-ignore */ data-testid={`chat-group-${item.id}`}>
              <View style={s.avatar}>
                {item.kind === 'all_staff' ? <Ionicons name="business" size={22} color={THEME.colors.textInverse} /> : item.kind === 'dm' ? <Ionicons name="person" size={22} color={THEME.colors.textInverse} /> : <Ionicons name="people" size={22} color={THEME.colors.textInverse} />}
              </View>
              <View style={{ flex: 1 }}>
                <View style={s.rowTop}>
                  <Text style={[s.rowName, (item.unread_count || 0) > 0 && s.rowNameUnread]} numberOfLines={1}>{item.name}</Text>
                  {item.type === 'private' && item.kind !== 'dm' && <Ionicons name="lock-closed" size={11} color={THEME.colors.textMuted} />}
                  {item.locked && <Ionicons name="shield-checkmark" size={11} color={THEME.colors.success} />}
                </View>
                <Text style={[s.rowPreview, (item.unread_count || 0) > 0 && s.rowPreviewUnread]} numberOfLines={1}>{item.last_message_preview || 'No messages yet — say hi'}</Text>
              </View>
              <View style={{ alignItems: 'flex-end', gap: 4 }}>
                <Text style={s.rowTime}>{fmtRel(item.last_message_at)}</Text>
                {(item.unread_count || 0) > 0 && (
                  <View style={s.unreadBadge} testID={`chat-unread-${item.id}`} /* @ts-ignore */ data-testid={`chat-unread-${item.id}`}>
                    <Text style={s.unreadBadgeTxt}>{(item.unread_count || 0) > 99 ? '99+' : item.unread_count}</Text>
                  </View>
                )}
              </View>
            </TouchableOpacity>
          )}
          ListEmptyComponent={loadError
            ? <ErrorState message={loadError} onRetry={() => { setLoading(true); load(); }} />
            : <EmptyState icon="chatbox-ellipses-outline" title={q ? 'No group matches your search' : 'No groups yet'} hint={q ? undefined : 'Tap "Start New Group Chat" to begin.'} />}
        />
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: THEME.colors.background },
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
  backBtnWrap: { paddingHorizontal: 12, paddingTop: 6, paddingBottom: 0, alignItems: 'flex-start' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12, backgroundColor: THEME.colors.surface, borderBottomWidth: 1, borderBottomColor: THEME.colors.borderLight },
  headerTitle: { fontSize: 18, fontWeight: '700', color: THEME.colors.textBody },
  segmentRow: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 6, alignItems: 'center', backgroundColor: THEME.colors.background },
  segment: { flexDirection: 'row', backgroundColor: THEME.colors.surfaceMuted, borderRadius: 22, padding: 3, gap: 2 },
  segmentBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 22, paddingVertical: 7, borderRadius: 18 },
  segmentBtnActive: { backgroundColor: THEME.colors.primary },
  segmentTxt: { fontSize: 13, fontWeight: '700', color: THEME.colors.primary },
  segmentTxtActive: { fontSize: 13, fontWeight: '700', color: THEME.colors.textInverse },
  searchBar: { flexDirection: 'row', alignItems: 'center', gap: 8, margin: 12, backgroundColor: THEME.colors.surface, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 10, borderWidth: 1, borderColor: THEME.colors.border },
  searchInput: { flex: 1, fontSize: 14, color: THEME.colors.textBody, outlineWidth: 0 as any },
  newGroupBtn: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 12, marginBottom: 8, backgroundColor: THEME.colors.primary, borderRadius: 12, padding: 14 },
  newGroupIcon: { width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.2)', alignItems: 'center', justifyContent: 'center' },
  newGroupTxt: { flex: 1, fontSize: 15, fontWeight: '700', color: THEME.colors.textInverse },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: THEME.colors.surface, padding: 12, borderRadius: 12, marginBottom: 8, borderWidth: 1, borderColor: THEME.colors.borderLight },
  avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: THEME.colors.primary, alignItems: 'center', justifyContent: 'center' },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  rowName: { fontSize: 15, fontWeight: '700', color: THEME.colors.textBody, flexShrink: 1 },
  rowNameUnread: { color: THEME.colors.primaryDark },
  rowPreview: { fontSize: 13, color: THEME.colors.textMuted, marginTop: 2 },
  rowPreviewUnread: { color: THEME.colors.textBody, fontWeight: '600' },
  rowTime: { fontSize: 12, color: THEME.colors.textMuted },
  unreadBadge: { minWidth: 20, height: 20, paddingHorizontal: 6, borderRadius: 10, backgroundColor: THEME.colors.primary, alignItems: 'center', justifyContent: 'center' },
  unreadBadgeTxt: { fontSize: 11, fontWeight: '700', color: THEME.colors.textInverse },
  empty: { alignItems: 'center', padding: 40 },
  emptyTxt: { fontSize: 15, color: THEME.colors.textSecondary, marginTop: 12, fontWeight: '600' },
  emptySub: { fontSize: 13, color: THEME.colors.textMuted, marginTop: 6 },
});
