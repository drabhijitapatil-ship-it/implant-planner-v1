/**
 * Implanr Tutor — department knowledge base (spec v2.1 §19): faculty review queue,
 * approved items, add / propose, common first-attempt errors and learned cases.
 */
import React, { useCallback, useState } from 'react';
import { View, Text, ScrollView, TextInput, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { RC, Chip, Card, SectionTitle, ScreenHeader, Field, PillSelect, PrimaryButton, Loading, Segmented, errText, u } from '../../components/research/ResearchUI';
import { tutorApi, fmtDate, PHASE_NAMES } from '../../utils/tutorApi';
import { notify } from '../../utils/toast';

export default function TutorKnowledge() {
  const router = useRouter();
  const [d, setD] = useState<any>(null);
  const [tab, setTab] = useState<'review' | 'approved' | 'add' | 'patterns'>('approved');
  const [edit, setEdit] = useState<Record<string, string>>({});
  const [f, setF] = useState<any>({ type: 'pearl', phase: '1', statement: '', evidence: '', rules: '' });
  const [busy, setBusy] = useState('');

  const load = useCallback(async () => {
    try { const x = await tutorApi.knowledge(); setD(x); if (x.can_review && x.items.some((i: any) => i.status === 'proposed')) setTab(t => (t === 'approved' ? 'review' : t)); }
    catch (e) { notify('Knowledge base', errText(e)); }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const act = async (kid: string, action: string, statement?: string) => {
    setBusy(kid);
    try { await tutorApi.actKnowledge(kid, { action, ...(statement ? { statement } : {}) }); await load(); }
    catch (e) { notify('Knowledge base', errText(e)); } finally { setBusy(''); }
  };

  if (!d) return <Loading />;
  const pending = d.items.filter((i: any) => i.status === 'proposed');
  const approved = d.items.filter((i: any) => i.status === 'approved');
  const src = (k: any) => k.source?.role === 'agent' ? `Proposed by the curator from ${k.source.from} input (Phase ${k.source.phase})`
    : k.source?.role === 'student' ? `Proposed by ${k.source.name || 'a student'}` : `Added by ${k.source?.name || 'faculty'}`;

  const Item = ({ k, review }: { k: any; review?: boolean }) => (
    <Card testID={`kb-${k.id}`}>
      <View style={[u.row, { flexWrap: 'wrap', gap: 6 }]}>
        <Text style={s.id}>{k.id}</Text>
        <Chip label={d.types[k.type] || k.type} small color={RC.purple} bg={RC.purpleSoft} />
        <Chip label={`Phase ${k.phase}`} small color={RC.sub} bg={RC.greySoft} />
        {k.uses > 0 && <Chip label={`Used ${k.uses}×`} small color={RC.green} bg={RC.greenSoft} />}
      </View>
      {review && d.can_review
        ? <TextInput style={[u.input, { marginTop: 8, minHeight: 70 }]} multiline value={edit[k.id] ?? k.statement} onChangeText={t => setEdit(e => ({ ...e, [k.id]: t }))} />
        : <Text style={s.stmt}>{k.statement}</Text>}
      {!!k.why && <Text style={s.small}>Why: {k.why}</Text>}
      <Text style={s.small}>{src(k)} · {fmtDate(k.created_at)}</Text>
      {(k.evidence?.length > 0 || k.rule_ids?.length > 0) && <View style={[u.row, { flexWrap: 'wrap', gap: 6, marginTop: 6 }]}>
        {[...(k.evidence || []), ...(k.rule_ids || [])].map((x: string) => <Chip key={x} label={x} small color={RC.primary} bg={RC.primarySoft} />)}
      </View>}
      {d.can_review && (
        <View style={[u.row, { gap: 8, marginTop: 10 }]}>
          {review ? (<>
            <PrimaryButton label="Approve" icon="checkmark" loading={busy === k.id} onPress={() => act(k.id, 'approve', edit[k.id])} testID={`kb-approve-${k.id}`} />
            <PrimaryButton label="Reject" variant="outline" onPress={() => act(k.id, 'reject')} testID={`kb-reject-${k.id}`} />
          </>) : <PrimaryButton label="Retire" variant="ghost" icon="archive-outline" onPress={() => act(k.id, 'retire')} />}
        </View>
      )}
    </Card>
  );

  return (
    <SafeAreaView style={u.container} edges={['bottom']}>
      <ScreenHeader title="Knowledge base" subtitle={`${approved.length} approved · ${pending.length} awaiting review · ${d.learned_cases.length} learned cases`}
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/tutor' as any))} />
      <ScrollView contentContainerStyle={{ paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
        <Card>
          <Text style={s.small}>What the tutor has learned in this department, from faculty reviews, student feedback on findings and signed cases. The tutor uses an item only after faculty approve it; an item never overrides the rulebook or current evidence and never supplies a threshold.</Text>
        </Card>
        <View style={{ paddingHorizontal: 14, marginTop: 12 }}>
          <Segmented value={tab} onChange={setTab} options={[
            ...(d.can_review ? [{ key: 'review' as const, label: `Review (${pending.length})` }] : []),
            { key: 'approved' as const, label: 'Approved' }, { key: 'add' as const, label: d.can_review ? 'Add' : 'Propose' }, { key: 'patterns' as const, label: 'Patterns' }]} testID="kb-tabs" />
        </View>
        {tab === 'review' && (pending.length ? pending.map((k: any) => <Item key={k.id} k={k} review />) : <Card><Text style={u.hint}>Nothing waiting. Items appear here when a phase is signed or a student proposes one.</Text></Card>)}
        {tab === 'approved' && (approved.length ? approved.map((k: any) => <Item key={k.id} k={k} />) : <Card><Text style={u.hint}>No approved items yet. The base starts empty and grows from your department’s cases.</Text></Card>)}
        {tab === 'add' && (
          <Card>
            <SectionTitle title={d.can_review ? 'Add knowledge (approved on save)' : 'Propose knowledge (goes to faculty review)'} icon="add-circle-outline" />
            <Text style={u.label}>Type</Text>
            <PillSelect options={Object.entries(d.types).map(([key, label]: any) => ({ key, label }))} value={f.type} onChange={x => setF((o: any) => ({ ...o, type: x }))} />
            <View style={{ height: 10 }} />
            <Text style={u.label}>Phase</Text>
            <PillSelect options={[1, 2, 3, 4, 5].map(n => ({ key: String(n), label: `${n} ${PHASE_NAMES[n]}` }))} value={f.phase} onChange={x => setF((o: any) => ({ ...o, phase: x }))} />
            <View style={{ height: 10 }} />
            <Field label={`Statement (${f.statement.trim().length}/20 min)`} multiline value={f.statement} onChangeText={t => setF((o: any) => ({ ...o, statement: t }))}
              placeholder="A general teaching point, without patient details." testID="kb-statement" />
            <Field label="Evidence ids (optional)" value={f.evidence} onChangeText={t => setF((o: any) => ({ ...o, evidence: t }))} placeholder="E12, E27" />
            <Field label="Rule ids (optional)" value={f.rules} onChangeText={t => setF((o: any) => ({ ...o, rules: t }))} placeholder="P2-R02" />
            <PrimaryButton label={d.can_review ? 'Add' : 'Propose'} icon="send-outline" loading={busy === 'add'} disabled={f.statement.trim().length < 20}
              onPress={async () => {
                setBusy('add');
                try {
                  await tutorApi.addKnowledge({ type: f.type, phase: Number(f.phase), statement: f.statement.trim(),
                    evidence: f.evidence.split(/[ ,;]+/).filter(Boolean), rule_ids: f.rules.split(/[ ,;]+/).filter(Boolean) });
                  setF({ type: 'pearl', phase: '1', statement: '', evidence: '', rules: '' }); await load(); setTab(d.can_review ? 'approved' : 'add');
                  notify('Knowledge base', d.can_review ? 'Added.' : 'Sent to faculty for review.');
                } catch (e) { notify('Knowledge base', errText(e)); } finally { setBusy(''); }
              }} testID="kb-submit" />
          </Card>
        )}
        {tab === 'patterns' && (
          <>
            <Card>
              <SectionTitle title="Common first-attempt errors" icon="analytics-outline" />
              <Text style={s.small}>From every committed session. The tutor asks about these first.</Text>
              {[1, 2, 3, 4, 5].map(n => (d.patterns[String(n)] || []).length > 0 && (
                <View key={n} style={{ marginTop: 10 }}>
                  <Text style={s.h}>Phase {n} · {PHASE_NAMES[n]}</Text>
                  {d.patterns[String(n)].map((p: any) => (
                    <View key={p.rule_id} style={s.pRow}><Text style={s.pName}>{p.rule_id} {p.name}</Text><Text style={s.pNum}>{p.first_commit} at v1 · {p.fixed_by_final} fixed</Text></View>
                  ))}
                </View>
              ))}
            </Card>
            <Card>
              <SectionTitle title="Learned cases" icon="albums-outline" />
              {d.learned_cases.length === 0 && <Text style={u.hint}>None yet. Each signed phase becomes a de-identified case the tutor can compare with.</Text>}
              {d.learned_cases.map((x: any) => (
                <View key={x.id} style={{ marginTop: 8 }}>
                  <Text style={s.pName}>{x.id} · {x.site} · Phase {x.phase}</Text>
                  <Text style={s.small}>{x.decision}. {x.outcome}.{x.teaching ? ` Faculty: ${x.teaching}` : ''}</Text>
                </View>
              ))}
            </Card>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  id: { fontSize: 12, fontWeight: '800', color: RC.primary },
  stmt: { fontSize: 14, color: RC.text, marginTop: 8, lineHeight: 20 },
  small: { fontSize: 12, color: RC.sub, marginTop: 4, lineHeight: 16 },
  h: { fontSize: 12, fontWeight: '800', color: RC.text, textTransform: 'uppercase' },
  pRow: { flexDirection: 'row', paddingVertical: 4, gap: 8 },
  pName: { flex: 1, fontSize: 13, color: RC.text, fontWeight: '600' },
  pNum: { fontSize: 12, color: RC.sub },
});
