/**
 * Implanr Tutor — one case: the per-case tutor switch (§18) and phase tabs 1–5.
 */
import { THEME } from '@/constants/theme';
import React, { useCallback, useState } from 'react';
import { View, Text, ScrollView, Switch, StyleSheet } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { RC, Card, ScreenHeader, Loading, errText, u } from '../../components/research/ResearchUI';
import TutorPhasePanel from '../../components/tutor/TutorPhasePanel';
import { tutorApi, fmtDate, STATE_LABEL } from '../../utils/tutorApi';
import { notify } from '../../utils/toast';

const FIELD_LABEL: Record<string, string> = { on: 'Tutor mode', locked: 'Lock for students', hide_rules: 'Hide rule results while off' };

export default function TutorCase() {
  const { id, phase } = useLocalSearchParams<{ id: string; phase?: string }>();
  const router = useRouter();
  const [c, setC] = useState<any>(null);
  const [err, setErr] = useState('');
  const [ph, setPh] = useState<number>(Number(phase) || 1);
  const [showHist, setShowHist] = useState(false);

  const load = useCallback(async () => {
    try { setC(await tutorApi.case(String(id))); setErr(''); } catch (e) { setErr(errText(e)); }
  }, [id]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const change = async (patch: any) => {
    try { await tutorApi.setting(String(id), patch); await load(); } catch (e) { notify('Implanr Tutor', errText(e)); }
  };

  if (!c && !err) return <Loading />;
  if (err) return (
    <SafeAreaView style={u.container} edges={['bottom']}>
      <ScreenHeader title="Implanr Tutor" onBack={() => router.back()} />
      <Card><Text style={{ color: RC.red }}>{err}</Text></Card>
    </SafeAreaView>
  );
  const st = c.setting;
  return (
    <SafeAreaView style={u.container} edges={['bottom']}>
      <ScreenHeader title={`Tutor · ${c.sites.join(', ')}`} subtitle={c.procedure_type} onBack={() => (router.canGoBack() ? router.back() : router.replace('/tutor' as any))} testID="tutor-case-title" />
      <ScrollView contentContainerStyle={{ paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        <Card style={[s.bar, { borderLeftColor: st.on ? RC.primary : RC.muted }]} testID="tutor-switch-bar">
          <View style={s.row}>
            <Text style={s.barTitle}>Tutor mode for this case</Text>
            <Switch value={!!st.on} disabled={!c.can.toggle} onValueChange={x => change({ on: x })} testID="tutor-switch" accessibilityLabel="Tutor mode" />
          </View>
          <Text style={s.small}>{st.set_at ? `Set ${st.on ? 'on' : 'off'} by ${st.set_by_name || st.set_by_role} · ${fmtDate(st.set_at)}` : 'On by default'}
            {st.locked ? ' · locked by supervisor' : ''}{!c.policy.student_can_toggle && !c.can.faculty ? ' · only your supervisor can change this' : ''}</Text>
          {c.can.faculty && (
            <>
              <View style={s.row}><Text style={s.txt}>Lock for students</Text><Switch value={!!st.locked} onValueChange={x => change({ locked: x })} testID="tutor-lock" /></View>
              <View style={s.row}><Text style={s.txt}>Hide rule results while off (assessment)</Text><Switch value={!!st.hide_rules} onValueChange={x => change({ hide_rules: x })} testID="tutor-hide" /></View>
              {c.history?.length > 0 && (
                <TouchableOpacity accessibilityRole="button" onPress={() => setShowHist(x => !x)}><Text style={s.link}>{showHist ? 'Hide' : 'Show'} switch history ({c.history.length})</Text></TouchableOpacity>
              )}
              {showHist && c.history.map((h: any, i: number) => (
                <Text key={i} style={s.small}>{fmtDate(h.at)} · {h.by_name || h.role}: {FIELD_LABEL[h.field] || h.field} {String(h.old)} → {String(h.new)}</Text>
              ))}
            </>
          )}
        </Card>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.tabs}>
          {c.phases.map((p: any) => (
            <TouchableOpacity accessibilityRole="button" key={p.n} disabled={!p.available} onPress={() => setPh(p.n)}
              style={[s.tab, ph === p.n && s.tabOn, !p.available && { opacity: 0.45 }]} testID={`tutor-phase-${p.n}`}>
              <Text style={[s.tabTxt, ph === p.n && { color: THEME.colors.textInverse }]}>{p.n} {p.short}</Text>
              <Text style={[s.tabSub, ph === p.n && { color: THEME.colors.primaryBorder }]}>{p.available ? (p.state ? STATE_LABEL[p.state] : 'Open') : 'Not yet'}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {c.phases[ph - 1]?.available
          ? <TutorPhasePanel key={`${id}-${ph}`} caseId={String(id)} phase={ph} onChanged={load} />
          : <Card><Text style={u.hint}>Phase {ph} opens when the case record holds that phase’s data.</Text></Card>}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  bar: { borderLeftWidth: 4 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 4 },
  barTitle: { fontSize: 14, fontWeight: '800', color: RC.text },
  txt: { flex: 1, fontSize: 13, color: RC.text, marginRight: 8 },
  small: { fontSize: 12, color: RC.sub, marginTop: 2 },
  link: { color: RC.primary, fontWeight: '700', fontSize: 12, marginTop: 6 },
  tabs: { paddingHorizontal: 14, paddingTop: 12, gap: 8 },
  tab: { backgroundColor: THEME.colors.surface, borderWidth: 1, borderColor: RC.border, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8, minWidth: 92 },
  tabOn: { backgroundColor: RC.primary, borderColor: RC.primary },
  tabTxt: { fontSize: 13, fontWeight: '800', color: RC.text },
  tabSub: { fontSize: 12, color: RC.sub, marginTop: 2 },
});
