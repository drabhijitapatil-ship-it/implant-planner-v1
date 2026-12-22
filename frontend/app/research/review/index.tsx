/**
 * Systematic Review & Meta-analysis — my reviews.
 */
import { THEME } from '@/constants/theme';
import React, { useCallback, useState } from 'react';
import { View, Text, FlatList, RefreshControl, StyleSheet } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import api from '../../../utils/api';
import { useAuth } from '../../../contexts/AuthContext';
import { RC, Chip, ScreenHeader, Empty, Loading, PrimaryButton, u } from '../../../components/research/ResearchUI';
import { REVIEW_STATUS, ROLE_LABEL } from '../../../components/research/ReviewUI';
import { ErrorState } from '../../../components/ListState';
import { loadErrorText } from '../../../utils/loadError';

export default function ReviewList() {
  const router = useRouter();
  const { user } = useAuth();
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try { const r = await api.get('/research/reviews'); setItems(r.data); setLoadError(null); } catch (e) { setLoadError(loadErrorText(e)); } finally { setLoading(false); setRefreshing(false); }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  if (loading) return <Loading />;
  const isAdmin = user?.role === 'administrator' || (user as any)?.library_officer;
  return (
    <SafeAreaView style={u.container} edges={['bottom']}>
      <ScreenHeader title="Systematic reviews" subtitle="Literature + meta-analysis (PRISMA 2020)" testID="sr-list-title" />
      <FlatList
        data={items}
        keyExtractor={i => i.id}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} />}
        contentContainerStyle={{ paddingBottom: 100 }}
        ListHeaderComponent={
          <View style={{ paddingHorizontal: 14, paddingTop: 12, gap: 8 }}>
            <PrimaryButton label="New systematic review" icon="add-circle-outline" onPress={() => router.push('/research/review/new')} testID="sr-new" />
            {isAdmin && <PrimaryButton label="Literature database access (institution)" icon="key-outline" variant="outline" onPress={() => router.push('/research/review/access')} testID="sr-access" />}
          </View>
        }
        ListEmptyComponent={loadError ? <ErrorState message={loadError} onRetry={load} /> : <Empty icon="library-outline" title="No reviews yet" body="Start a systematic review: define the question, search PubMed, Scopus, Web of Science, Google Scholar and more, screen, extract and pool the results." />}
        renderItem={({ item }) => {
          const st = REVIEW_STATUS[item.status] || REVIEW_STATUS.protocol;
          return (
            <TouchableOpacity accessibilityRole="button" style={s.card} onPress={() => router.push(`/research/review/${item.id}`)} testID={`sr-card-${item.code}`}>
              <View style={u.row}>
                <Text style={s.code}>{item.code}</Text>
                <View style={{ flex: 1 }} />
                <Chip label={st.label} color={st.color} bg={st.bg} small />
              </View>
              <Text style={s.title} numberOfLines={2}>{item.title}</Text>
              <Text style={u.kv}>PI {item.pi_name} · you: {(item.my_roles || []).map((r: string) => ROLE_LABEL[r] || r).join(', ')}</Text>
              <View style={[u.row, { marginTop: 8, flexWrap: 'wrap', gap: 6 }]}>
                <Chip label={`${item.counts?.records || 0} records`} color={RC.sub} bg={RC.greySoft} small />
                <Chip label={`${item.counts?.included_reports || 0} included`} color={RC.green} bg={RC.greenSoft} small />
                {item.counts?.conflicts > 0 && <Chip label={`${item.counts.conflicts} conflicts`} color={RC.red} bg={RC.redSoft} small />}
                {item.is_dissertation && <Chip label="Dissertation" color={RC.purple} bg={RC.purpleSoft} small />}
                {item.protocol_locked && <Chip label="Protocol locked" color={RC.purple} bg={RC.purpleSoft} small />}
              </View>
            </TouchableOpacity>
          );
        }}
      />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: THEME.colors.surface, borderRadius: 14, padding: 14, borderWidth: 1, borderColor: RC.border, marginHorizontal: 14, marginTop: 12 },
  code: { fontSize: 12, fontWeight: '800', color: RC.primary, letterSpacing: 0.5 },
  title: { fontSize: 15, fontWeight: '700', color: RC.text, marginTop: 6 },
});
