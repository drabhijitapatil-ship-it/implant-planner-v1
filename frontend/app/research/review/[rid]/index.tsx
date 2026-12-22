/**
 * Systematic review — hub: the eight stages with progress, open checks and the team.
 */
import React, { useCallback, useState } from 'react';
import { View, Text, ScrollView, Alert, RefreshControl } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import api from '../../../../utils/api';
import { Card, Chip, Loading, PillSelect, PrimaryButton, ScreenHeader, SectionTitle, errText, u, RC } from '../../../../components/research/ResearchUI';
import { CheckList, LinkRow, REVIEW_STATUS, ROLE_LABEL, can, SmallBtn } from '../../../../components/research/ReviewUI';
import { notify } from '../../../../utils/toast';

export default function ReviewHub() {
  const { rid } = useLocalSearchParams<{ rid: string }>();
  const router = useRouter();
  const [rv, setRv] = useState<any>(null);
  const [stats, setStats] = useState<any>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [users, setUsers] = useState<any[]>([]);
  const [newUser, setNewUser] = useState<string | null>(null);
  const [newRole, setNewRole] = useState<string>('reviewer');

  const load = useCallback(async () => {
    try {
      const [a, b] = await Promise.all([api.get(`/research/reviews/${rid}`), api.get(`/research/reviews/${rid}/screening/stats`)]);
      setRv(a.data); setStats(b.data);
    } catch (e) { notify('Error', errText(e)); } finally { setRefreshing(false); }
  }, [rid]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  if (!rv) return <Loading />;
  const roles: string[] = rv.my_roles || [];
  const st = REVIEW_STATUS[rv.status] || REVIEW_STATUS.protocol;
  const go = (p: string) => router.push(`/research/review/${rid}/${p}` as any);
  const errors = (rv.checks || []).filter((c: any) => c.severity === 'error');
  const ta = stats?.ta || {};
  const ft = stats?.ft || {};

  const openAdd = async () => {
    setAdding(true);
    try { const r = await api.get(`/research/reviews/${rid}/users`); setUsers(r.data); } catch (e) { notify('Error', errText(e)); }
  };
  const addMember = async () => {
    if (!newUser) return;
    try { const r = await api.post(`/research/reviews/${rid}/members`, { user_id: newUser, role: newRole }); setRv({ ...rv, ...r.data }); setAdding(false); setNewUser(null); }
    catch (e) { notify('Could not add', errText(e)); }
  };
  const removeMember = (m: any) => Alert.alert(`Remove ${m.name}?`, ROLE_LABEL[m.role] || m.role, [{ text: 'Cancel', style: 'cancel' }, { text: 'Remove', style: 'destructive', onPress: async () => {
    try { const r = await api.delete(`/research/reviews/${rid}/members/${m.user_id}/${m.role}`); setRv({ ...rv, ...r.data }); } catch (e) { notify('Error', errText(e)); }
  } }]);

  return (
    <SafeAreaView style={u.container} edges={['bottom']}>
      <ScreenHeader title={rv.code} subtitle={rv.title} testID="sr-hub-title" />
      <ScrollView contentContainerStyle={{ paddingBottom: 80 }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} />}>
        <Card>
          <View style={[u.row, { flexWrap: 'wrap', gap: 6 }]}>
            <Chip label={st.label} color={st.color} bg={st.bg} />
            {rv.protocol_locked_at && <Chip label={`Protocol locked ${String(rv.protocol_locked_at).slice(0, 10)}`} color={RC.purple} bg={RC.purpleSoft} />}
            {rv.is_dissertation && <Chip label="Dissertation" color={RC.purple} bg={RC.purpleSoft} />}
            {roles.map(r => <Chip key={r} label={ROLE_LABEL[r] || r} color={RC.primary} bg={RC.primarySoft} />)}
          </View>
          <Text style={[u.kv, { marginTop: 8 }]}>{rv.protocol?.question || 'No question yet'}</Text>
        </Card>
        {errors.length > 0 && (
          <Card>
            <SectionTitle title={`To fix (${errors.length})`} icon="alert-circle-outline" />
            <CheckList checks={errors.slice(0, 4)} testID="sr-hub-checks" />
          </Card>
        )}
        <Card>
          <SectionTitle title="Workflow" icon="git-branch-outline" />
          <LinkRow icon="document-text-outline" label="1 · Protocol & eligibility" sub={rv.protocol_locked_at ? 'Locked — changes are recorded as deviations' : `${(rv.checks || []).length} checks · assistant flags mismatches`} onPress={() => go('protocol')} testID="sr-go-protocol" />
          <LinkRow icon="search-outline" label="2 · Search" sub={`${(rv.search_runs || []).length} searches run · ${rv.counts?.records || 0} records`} onPress={() => go('search')} testID="sr-go-search" />
          <LinkRow icon="copy-outline" label="3 · De-duplicate" sub={`${rv.counts?.duplicates || 0} duplicates removed`} onPress={() => go('dedup')} testID="sr-go-dedup" />
          <LinkRow icon="funnel-outline" label="4 · Screen titles/abstracts & full texts" sub={`Title/abstract: ${ta.included || 0} in · ${ta.excluded || 0} out · ${ta.pending || 0} to screen · Full text: ${ft.included || 0} in`} onPress={() => go('screening')} testID="sr-go-screening"
            right={rv.counts?.conflicts ? <Chip label={`${rv.counts.conflicts}`} color={RC.red} bg={RC.redSoft} small /> : undefined} />
          <LinkRow icon="flask-outline" label="5–7 · Studies, extraction & risk of bias" sub={`${rv.counts?.studies || 0} studies`} onPress={() => go('studies')} testID="sr-go-studies" />
          <LinkRow icon="stats-chart-outline" label="8 · Meta-analysis" sub="Forest plots, heterogeneity, sensitivity, R script" onPress={() => go('analysis')} testID="sr-go-analysis" />
          <LinkRow icon="ribbon-outline" label="GRADE & summary of findings" sub="Certainty of evidence per outcome" onPress={() => go('grade')} testID="sr-go-grade" />
          <LinkRow icon="document-attach-outline" label="Report: PRISMA, AMSTAR 2, exports" sub="Flow diagram, checklist, methods text, Word report" onPress={() => go('report')} testID="sr-go-report" />
        </Card>
        <Card>
          <SectionTitle title="Team" icon="people-outline" right={can(roles, 'manage') ? <SmallBtn label="Add" icon="person-add-outline" onPress={openAdd} testID="sr-add-member" /> : undefined} />
          {(rv.members || []).map((m: any) => (
            <View key={`${m.user_id}-${m.role}`} style={[u.row, { paddingVertical: 6 }]}>
              <Text style={{ flex: 1, color: RC.text, fontWeight: '600' }}>{m.name}</Text>
              <Chip label={ROLE_LABEL[m.role] || m.role} color={RC.sub} bg={RC.greySoft} small />
              {can(roles, 'manage') && m.role !== 'pi' && <SmallBtn label="Remove" color={RC.red} onPress={() => removeMember(m)} />}
            </View>
          ))}
          {adding && (
            <View style={{ marginTop: 10 }}>
              <Text style={u.label}>Person</Text>
              <PillSelect options={users.map(x => ({ key: x.id, label: x.name + (x.same_institution ? '' : ' (other centre)') }))} value={newUser} onChange={setNewUser} testID="sr-member-user" />
              <Text style={[u.label, { marginTop: 10 }]}>Role</Text>
              <PillSelect options={['guide', 'reviewer', 'adjudicator', 'extractor', 'statistician', 'information_specialist'].map(k => ({ key: k, label: ROLE_LABEL[k] }))} value={newRole} onChange={setNewRole} testID="sr-member-role" />
              <PrimaryButton label="Add to team" onPress={addMember} disabled={!newUser} style={{ marginTop: 10 }} testID="sr-member-save" />
            </View>
          )}
        </Card>
        {can(roles, 'manage') && (
          <View style={{ padding: 14 }}>
            <Text style={u.label}>Review status</Text>
            <PillSelect options={['protocol', 'searching', 'screening', 'extraction', 'analysis', 'complete', 'archived'].map(k => ({ key: k, label: REVIEW_STATUS[k].label }))} value={rv.status}
              onChange={async (v) => { try { await api.post(`/research/reviews/${rid}/status`, { status: v }); load(); } catch (e) { notify('Error', errText(e)); } }} testID="sr-status" />
            {!rv.protocol_locked_at && (
              <PrimaryButton label="Delete review" variant="danger" style={{ marginTop: 20 }} testID="sr-delete" onPress={() => Alert.alert('Delete this review?', 'All records, decisions and analyses are removed.', [
                { text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: async () => { try { await api.delete(`/research/reviews/${rid}`); router.replace('/research/review'); } catch (e) { notify('Error', errText(e)); } } }])} />
            )}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
