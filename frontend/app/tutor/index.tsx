/**
 * Implanr Tutor — home: my cases (student) or cases to review (faculty),
 * institution settings (In-Charge / administrator) and links to the
 * knowledge base, literature watch and rulebooks.
 */
import { THEME } from '@/constants/theme';
import React, { useCallback, useState } from 'react';
import { View, Text, FlatList, RefreshControl, Switch, StyleSheet } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { RC, Chip, Card, SectionTitle, ScreenHeader, Empty, Loading, PillSelect, errText, u } from '../../components/research/ResearchUI';
import { tutorApi, PHASE_NAMES, STATE_LABEL } from '../../utils/tutorApi';

export default function TutorHome() {
  const router = useRouter();
  const [data, setData] = useState<any>(null);
  const [policy, setPolicy] = useState<any>(null);
  const [err, setErr] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const [inbox, pol] = await Promise.all([tutorApi.inbox(), tutorApi.policy()]);
      setData(inbox); setPolicy(pol); setErr('');
    } catch (e) { setErr(errText(e)); } finally { setRefreshing(false); }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const savePolicy = async (patch: any) => {
    try { const p = await tutorApi.savePolicy(patch); setPolicy((x: any) => ({ ...x, ...p })); } catch (e) { setErr(errText(e)); }
  };

  if (!data && !err) return <Loading />;
  const fac = data?.role && data.role !== 'student';
  const Link = ({ icon, label, route, testID }: any) => (
    <TouchableOpacity accessibilityRole="button" style={s.link} onPress={() => router.push(route)} testID={testID}>
      <Ionicons name={icon} size={18} color={RC.primary} />
      <Text style={s.linkTxt}>{label}</Text>
    </TouchableOpacity>
  );

  return (
    <SafeAreaView style={u.container} edges={['bottom']}>
      <ScreenHeader title="Implanr Tutor" subtitle={fac ? 'Cases to review' : 'Reason through your cases, phase by phase'}
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/dashboard' as any))} testID="tutor-title" />
      <FlatList
        data={data?.cases || []}
        keyExtractor={i => i.case_id}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} />}
        contentContainerStyle={{ paddingBottom: 100 }}
        ListHeaderComponent={
          <View>
            {!!err && <Card><Text style={{ color: RC.red }}>{err}</Text></Card>}
            <View style={s.links}>
              <Link icon="bulb-outline" label="Knowledge base" route="/tutor/knowledge" testID="tutor-kb" />
              {policy?.can_edit && <Link icon="newspaper-outline" label="Literature watch" route="/tutor/literature" testID="tutor-lit" />}
              <Link icon="book-outline" label="Rulebooks & evidence" route="/tutor/rulebook" testID="tutor-rb" />
            </View>
            {policy?.can_edit && (
              <Card testID="tutor-policy">
                <SectionTitle title="Institution settings" icon="settings-outline" />
                <View style={s.setRow}><Text style={s.setTxt}>Implanr Tutor on for the college</Text><Switch value={!!policy.enabled} onValueChange={x => savePolicy({ enabled: x })} /></View>
                <View style={s.setRow}><Text style={s.setTxt}>Students may switch the tutor for their own case</Text><Switch value={!!policy.student_can_toggle} onValueChange={x => savePolicy({ student_can_toggle: x })} /></View>
                <View style={s.setRow}><Text style={s.setTxt}>Weekly PubMed literature watch</Text><Switch value={!!policy.literature_auto} onValueChange={x => savePolicy({ literature_auto: x })} /></View>
                <Text style={u.label}>Default hint level for new sessions</Text>
                <PillSelect options={[{ key: '1', label: '1 Question' }, { key: '2', label: '2 Where to read' }, { key: '3', label: '3 Worked answer' }]}
                  value={String(policy.default_hint_level)} onChange={x => savePolicy({ default_hint_level: Number(x) })} />
              </Card>
            )}
          </View>
        }
        ListEmptyComponent={<Empty icon="school-outline" title="No cases yet" body={fac ? 'Cases with an implant plan from your students appear here.' : 'Your cases with an implant plan appear here. Open one to start Phase 1.'} />}
        renderItem={({ item }) => (
          <TouchableOpacity accessibilityRole="button" style={s.card} onPress={() => router.push(`/tutor/${item.case_id}` as any)} testID={`tutor-case-${item.case_id}`}>
            <View style={u.row}>
              <Text style={s.sites}>{item.sites.join(', ')}</Text>
              <Text style={s.type} numberOfLines={1}>  {item.procedure_type}</Text>
              <View style={{ flex: 1 }} />
              {item.awaiting_review && fac && <Chip label="Awaiting review" small color={RC.amber} bg={RC.amberSoft} />}
            </View>
            {fac && <Text style={u.kv}>{item.student_name}{item.case_ref ? ` · …${item.case_ref}` : ''}</Text>}
            <View style={[u.row, { marginTop: 8, flexWrap: 'wrap', gap: 6 }]}>
              {[1, 2, 3, 4, 5].map(n => {
                const st = item.sessions[String(n)];
                const open = item.phases[String(n)];
                return <Chip key={n} small label={`${n} ${PHASE_NAMES[n]}${st ? ' · ' + STATE_LABEL[st] : ''}`}
                  color={st === 'signed' ? RC.green : st ? RC.primary : open ? RC.sub : RC.muted}
                  bg={st === 'signed' ? RC.greenSoft : st ? RC.primarySoft : RC.greySoft} />;
              })}
            </View>
          </TouchableOpacity>
        )}
      />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: THEME.colors.surface, borderRadius: 14, padding: 14, borderWidth: 1, borderColor: RC.border, marginHorizontal: 14, marginTop: 12 },
  sites: { fontSize: 15, fontWeight: '800', color: RC.primary },
  type: { fontSize: 13, color: RC.text, flexShrink: 1 },
  links: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 14, paddingTop: 12 },
  link: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: THEME.colors.surface, borderWidth: 1, borderColor: RC.border, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8, minHeight: 40 },
  linkTxt: { fontSize: 13, fontWeight: '700', color: RC.text },
  setRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 6 },
  setTxt: { flex: 1, fontSize: 13, color: RC.text, marginRight: 10 },
});
