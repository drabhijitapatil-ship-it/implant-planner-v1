import { THEME } from '@/constants/theme';
import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, RefreshControl } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import ScrollView from '@/components/KeyboardAwareScrollView';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Stack, useRouter } from 'expo-router';
import api from '../utils/api';
import { notify } from '../utils/toast';
import { EmptyState, ErrorState, ListSkeleton } from '../components/ListState';
import { loadErrorText } from '../utils/loadError';

// iter-280: Saved Smart Clinical Tips library.
type Tip = {
  tip_id: string;
  title: string;
  category: string;
  evidence_level: string;
  source_organization?: string;
  source_reference?: string;
  publication_year?: number;
  tip_text: string;
  saved_at?: string;
};

const EVIDENCE_COLORS: Record<string, { main: string; bg: string; border: string; text: string }> = {
  High: { main: THEME.colors.success, bg: THEME.colors.tealLight, border: THEME.colors.successBorder, text: THEME.colors.teal },
  Moderate: { main: THEME.colors.warning, bg: THEME.colors.goldLight, border: THEME.colors.goldBorder, text: THEME.colors.warning },
  Low: { main: THEME.colors.textMuted, bg: THEME.colors.surfaceSubtle, border: THEME.colors.border, text: THEME.colors.textBody },
};

export default function SavedTipsScreen() {
  const router = useRouter();
  const [tips, setTips] = useState<Tip[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeCat, setActiveCat] = useState<string>('All');

  const load = async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/tips/saved');
      setTips(Array.isArray(data) ? data : []);
      setLoadError(null);
    } catch (e) {
      setLoadError(loadErrorText(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const t of tips) if (t.category) set.add(t.category);
    return ['All', ...Array.from(set).sort()];
  }, [tips]);

  const filtered = activeCat === 'All' ? tips : tips.filter(t => t.category === activeCat);

  const unsave = async (tipId: string) => {
    try {
      await api.post(`/tips/${tipId}/save`); // toggle removes
      setTips(prev => prev.filter(t => t.tip_id !== tipId));
    } catch {
      notify('Error', 'Could not unsave tip');
    }
  };

  return (
    <SafeAreaView style={s.safe}>
      <Stack.Screen options={{ title: 'Saved Tips', headerBackTitle: 'Back' }} />
      
      {/* Custom Header Row */}
      <View style={s.headerContainer}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back" style={s.backButton} onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={24} color={THEME.colors.text} />
        </TouchableOpacity>
        <Text accessibilityRole="header" style={s.headerTitle}>Saved Tips</Text>
        <View style={{ width: 24 }} />
      </View>

      {loading ? (
        <ListSkeleton rows={4} />
      ) : loadError && tips.length === 0 ? (
        <ErrorState message={loadError} onRetry={load} />
      ) : (
        <>
          <View style={s.catRowContainer}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.catRow}>
              {categories.map(c => {
                const active = c === activeCat;
                return (
                  <TouchableOpacity accessibilityRole="button"
                    key={c}
                    style={[s.catChip, active && s.catChipActive]}
                    onPress={() => setActiveCat(c)}
                    testID={`saved-tips-filter-${c}`}
                  >
                    <Text style={[s.catChipTxt, active && s.catChipTxtActive]}>{c}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>

          {filtered.length === 0 ? (
            <EmptyState icon="bookmark-outline" title={tips.length ? 'No saved tips in this category' : 'No saved tips yet'}
              hint={tips.length ? undefined : 'Tap the bookmark icon on a daily Smart Tip to keep it here for later reading.'} />
          ) : (
            <ScrollView contentContainerStyle={{ paddingBottom: 32 }} showsVerticalScrollIndicator={false}
              refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}>
              {filtered.map(t => {
                const ev = EVIDENCE_COLORS[t.evidence_level] || EVIDENCE_COLORS.Low;
                return (
                  <View key={t.tip_id} style={s.card}>
                    <View style={s.cardHeader}>
                      <Text accessibilityRole="header" style={s.cardTitle}>{t.title}</Text>
                      <TouchableOpacity accessibilityRole="button" accessibilityLabel="Saved" 
                        onPress={() => unsave(t.tip_id)} 
                        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} 
                        testID={`unsave-${t.tip_id}`}
                        style={s.bookmarkBtn}
                      >
                        <Ionicons name="bookmark" size={18} color={THEME.colors.primary} />
                      </TouchableOpacity>
                    </View>
                    
                    <View style={s.chipsRow}>
                      <View style={s.tagChip}>
                        <Text style={s.tagChipTxt}>{t.category}</Text>
                      </View>
                      <View style={[s.evChip, { backgroundColor: ev.bg, borderColor: ev.border }]}>
                        <View style={[s.evDot, { backgroundColor: ev.main }]} />
                        <Text style={[s.evTxt, { color: ev.text }]}>{t.evidence_level}</Text>
                      </View>
                    </View>
                    
                    <Text style={s.cardBody}>{t.tip_text}</Text>
                    
                    {(t.source_organization || t.source_reference) && (
                      <View style={s.sourceRow}>
                        <Ionicons name="book" size={14} color={THEME.colors.textMuted} />
                        <Text style={s.sourceTxt} numberOfLines={1}>
                          {t.source_organization}{t.source_reference ? ` · ${t.source_reference}` : ''}{t.publication_year ? ` · ${t.publication_year}` : ''}
                        </Text>
                      </View>
                    )}
                  </View>
                );
              })}
            </ScrollView>
          )}
        </>
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: THEME.colors.surfaceSubtle },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  headerContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: THEME.colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.border,
  },
  backButton: {
    padding: 4,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: THEME.colors.text,
  },
  catRowContainer: {
    backgroundColor: THEME.colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.border,
  },
  catRow: { 
    paddingHorizontal: 16, 
    paddingVertical: 12, 
    gap: 8, 
    alignItems: 'center' 
  },
  catChip: { 
    paddingHorizontal: 14, 
    paddingVertical: 8, 
    borderRadius: 12, 
    borderWidth: 1, 
    borderColor: THEME.colors.border, 
    backgroundColor: THEME.colors.surface 
  },
  catChipActive: { 
    backgroundColor: THEME.colors.surfaceDark, 
    borderColor: THEME.colors.text 
  },
  catChipTxt: { 
    fontSize: 13, 
    fontWeight: '600', 
    color: THEME.colors.textBody 
  },
  catChipTxtActive: { 
    color: THEME.colors.textInverse 
  },
  empty: { 
    flex: 1, 
    alignItems: 'center', 
    justifyContent: 'center', 
    padding: 32, 
    gap: 12 
  },
  emptyIconContainer: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: THEME.colors.primarySubtle,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  emptyTitle: { 
    fontSize: 18, 
    fontWeight: '700', 
    color: THEME.colors.text 
  },
  emptyTxt: { 
    fontSize: 14, 
    color: THEME.colors.textMuted, 
    textAlign: 'center',
    lineHeight: 20,
  },
  card: {
    marginHorizontal: 16, 
    marginTop: 12, 
    padding: 16, 
    backgroundColor: THEME.colors.surface, 
    borderRadius: 16,
    borderWidth: 1, 
    borderColor: THEME.colors.border,
    shadowColor: THEME.colors.black,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 8,
    elevation: 2,
  },
  cardHeader: { 
    flexDirection: 'row', 
    alignItems: 'flex-start', 
    justifyContent: 'space-between', 
    marginBottom: 10,
    gap: 8,
  },
  cardTitle: { 
    fontSize: 16, 
    fontWeight: '700', 
    color: THEME.colors.text, 
    flex: 1, 
  },
  bookmarkBtn: {
    padding: 4,
  },
  chipsRow: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    gap: 8, 
    marginBottom: 12 
  },
  tagChip: { 
    paddingHorizontal: 10, 
    paddingVertical: 4, 
    backgroundColor: THEME.colors.background, 
    borderRadius: 8 
  },
  tagChipTxt: { 
    fontSize: 11, 
    fontWeight: '600', 
    color: THEME.colors.textBody, 
  },
  evChip: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    gap: 4, 
    paddingHorizontal: 10, 
    paddingVertical: 4, 
    borderRadius: 8, 
    borderWidth: 1 
  },
  evDot: { 
    width: 6, 
    height: 6, 
    borderRadius: 3 
  },
  evTxt: { 
    fontSize: 12, 
    fontWeight: '600' 
  },
  cardBody: { 
    fontSize: 14, 
    color: THEME.colors.textBody, 
    lineHeight: 21,
    marginBottom: 12,
  },
  sourceRow: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    gap: 6, 
    backgroundColor: THEME.colors.surfaceSubtle, 
    borderRadius: 8, 
    padding: 8,
  },
  sourceTxt: { 
    fontSize: 12, 
    color: THEME.colors.textMuted, 
    flex: 1 
  },
});
