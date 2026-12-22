/**
 * Implanr Tutor — literature watch (spec v2.1 §20). PubMed is searched weekly per
 * institution (and on demand here); Claude triages new records against the evidence
 * library and rules; faculty decide. Nothing enters the library, marks a claim
 * superseded or changes a rule threshold without faculty approval.
 */
import React, { useCallback, useState } from 'react';
import { View, Text, ScrollView, TextInput, Switch, Linking, StyleSheet } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { RC, Chip, Card, SectionTitle, ScreenHeader, Field, PrimaryButton, Loading, Segmented, errText, u } from '../../components/research/ResearchUI';
import { tutorApi, fmtDate } from '../../utils/tutorApi';
import { notify } from '../../utils/toast';

const REL: Record<string, { label: string; color: string; bg: string }> = {
  may_supersede: { label: 'May supersede', color: RC.red, bg: RC.redSoft },
  conflicts_with_rule: { label: 'Conflicts with a rule', color: RC.red, bg: RC.redSoft },
  new_topic: { label: 'New topic', color: RC.primary, bg: RC.primarySoft },
  supports: { label: 'Supports', color: RC.green, bg: RC.greenSoft },
};

function defaultSince() {
  const d = new Date(); d.setFullYear(d.getFullYear() - 1);
  return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`;
}

export default function TutorLiterature() {
  const router = useRouter();
  const [d, setD] = useState<any>(null);
  const [tab, setTab] = useState<'review' | 'topics' | 'history'>('review');
  const [since, setSince] = useState('');
  const [busy, setBusy] = useState('');
  const [lastRun, setLastRun] = useState<any>(null);
  const [kp, setKp] = useState<Record<string, string>>({});
  const [sup, setSup] = useState<Record<string, Record<string, boolean>>>({});
  const [nt, setNt] = useState({ topic: '', query: '' });

  const load = useCallback(async () => {
    try { setD(await tutorApi.literature()); } catch (e) { notify('Literature watch', errText(e)); }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const runCheck = async (topic_ids?: string[]) => {
    const sv = since.trim();
    if (sv && !/^\d{4}\/\d{2}\/\d{2}$/.test(sv)) { notify('Literature watch', 'Use the format YYYY/MM/DD.'); return; }
    setBusy('run');
    try { const r = await tutorApi.runLiterature({ ...(sv ? { since: sv } : {}), ...(topic_ids ? { topic_ids } : {}) }); setLastRun(r); await load(); }
    catch (e) { notify('Literature watch', errText(e)); } finally { setBusy(''); }
  };

  if (!d) return <Loading />;
  return (
    <SafeAreaView style={u.container} edges={['bottom']}>
      <ScreenHeader title="Literature watch" subtitle={d.runs[0] ? `Last checked ${fmtDate(d.runs[0].at)}` : 'Not run yet'}
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/tutor' as any))} />
      <ScrollView contentContainerStyle={{ paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
        <Card>
          <Text style={s.small}>PubMed is searched for new consensus statements, guidelines, systematic reviews, meta-analyses and trials on each watched topic. Claude compares each record with the evidence library and rules; faculty decide. Results come from PubMed; each record links to its DOI.</Text>
          {d.can_run && (
            <View style={{ marginTop: 10 }}>
              <Field label="Published since (YYYY/MM/DD)" value={since} onChangeText={setSince} placeholder={`Since the last run, or ${defaultSince()}`} testID="lit-since" />
              <PrimaryButton label={busy === 'run' ? 'Checking PubMed…' : 'Check PubMed now'} icon="search-outline" loading={busy === 'run'} onPress={() => runCheck()} testID="lit-run" />
            </View>
          )}
          {lastRun && <View style={{ marginTop: 10 }}>{(lastRun.log || []).map((l: string, i: number) => <Text key={i} style={s.small}>{l}</Text>)}</View>}
        </Card>
        <View style={{ paddingHorizontal: 14, marginTop: 12 }}>
          <Segmented value={tab} onChange={setTab} options={[{ key: 'review', label: `For review (${d.pending.length})` }, { key: 'topics', label: 'Topics' }, { key: 'history', label: 'History' }]} />
        </View>
        {tab === 'review' && (d.pending.length === 0 ? <Card><Text style={u.hint}>Nothing waiting. Run a check to look for new literature.</Text></Card> : d.pending.map((p: any) => {
          const rel = REL[p.triage.relation] || REL.new_topic;
          return (
            <Card key={p.id} testID={`lit-${p.id}`}>
              <View style={[u.row, { flexWrap: 'wrap', gap: 6 }]}>
                <Text style={s.id}>{p.id}</Text>
                <Chip label={rel.label} small color={rel.color} bg={rel.bg} />
                <Chip label={`${p.triage.relevance} relevance`} small color={RC.sub} bg={RC.greySoft} />
                <Chip label={`${(p.types || [])[0] || 'Article'} · ${p.year || ''}`} small color={RC.sub} bg={RC.greySoft} />
              </View>
              <Text style={s.cite}>{p.cite}</Text>
              <Text style={u.label}>Key point (edit before adding)</Text>
              <TextInput accessibilityLabel="Key point (edit before adding)" style={[u.input, { minHeight: 70 }]} multiline value={kp[p.id] ?? p.triage.key_point} onChangeText={t => setKp(k => ({ ...k, [p.id]: t }))} editable={d.can_run} />
              {!!p.triage.note && <Text style={s.small}>Curator: {p.triage.note}</Text>}
              {[...p.triage.affected_entries, ...p.triage.affected_rules].length > 0 && (
                <View style={[u.row, { flexWrap: 'wrap', gap: 6, marginTop: 6 }]}>
                  {[...p.triage.affected_entries, ...p.triage.affected_rules].map((x: string) => <Chip key={x} label={x} small color={RC.primary} bg={RC.primarySoft} />)}
                </View>
              )}
              {d.can_run && p.triage.affected_entries.length > 0 && (
                <View style={{ marginTop: 8 }}>
                  <Text style={u.label}>Mark as superseded on approval</Text>
                  {p.triage.affected_entries.map((eid: string) => (
                    <View key={eid} style={s.row}><Text style={s.txt}>{eid}</Text>
                      <Switch value={!!sup[p.id]?.[eid]} onValueChange={x => setSup(m => ({ ...m, [p.id]: { ...(m[p.id] || {}), [eid]: x } }))} /></View>
                  ))}
                </View>
              )}
              <View style={[u.row, { gap: 14, marginTop: 8 }]}>
                {!!p.doi && <TouchableOpacity accessibilityRole="button" onPress={() => Linking.openURL(`https://doi.org/${p.doi}`)}><Text style={s.link}>DOI {p.doi}</Text></TouchableOpacity>}
                <TouchableOpacity accessibilityRole="button" onPress={() => Linking.openURL(`https://pubmed.ncbi.nlm.nih.gov/${p.pmid}/`)}><Text style={s.link}>PubMed {p.pmid}</Text></TouchableOpacity>
              </View>
              {d.can_run && (
                <View style={[u.row, { gap: 8, marginTop: 10 }]}>
                  <PrimaryButton label="Add to evidence library" icon="add-circle-outline" loading={busy === p.id} testID={`lit-approve-${p.id}`}
                    onPress={async () => {
                      setBusy(p.id);
                      try {
                        await tutorApi.actLiterature(p.id, { action: 'approve', key_point: kp[p.id], supersede: Object.entries(sup[p.id] || {}).filter(([, x]) => x).map(([k]) => k) });
                        await load();
                      } catch (e) { notify('Literature watch', errText(e)); } finally { setBusy(''); }
                    }} />
                  <PrimaryButton label="Dismiss" variant="outline" onPress={async () => { await tutorApi.actLiterature(p.id, { action: 'dismiss' }); load(); }} />
                </View>
              )}
            </Card>
          );
        }))}
        {tab === 'topics' && (
          <>
            {d.watchlist.map((w: any) => (
              <Card key={w.id}>
                <View style={u.row}><Text style={s.id}>{w.id}</Text><Text style={s.topic}>  {w.topic}</Text></View>
                <Text style={s.small}>{w.query}</Text>
                <View style={[u.row, { flexWrap: 'wrap', gap: 6, marginTop: 6 }]}>
                  {[...(w.entries || []), ...(w.rules || [])].map((x: string) => <Chip key={x} label={x} small color={RC.primary} bg={RC.primarySoft} />)}
                </View>
                {d.can_run && <View style={[u.row, { gap: 8, marginTop: 8 }]}>
                  <PrimaryButton label="Check this topic" variant="ghost" icon="search-outline" onPress={() => runCheck([w.id])} />
                  <PrimaryButton label="Remove" variant="ghost" icon="trash-outline" onPress={async () => { await tutorApi.removeTopic(w.id); load(); }} />
                </View>}
              </Card>
            ))}
            {d.can_run && (
              <Card>
                <SectionTitle title="Add a watched topic" icon="add-outline" />
                <Field label="Topic" value={nt.topic} onChangeText={t => setNt(o => ({ ...o, topic: t }))} />
                <Field label="PubMed query" value={nt.query} onChangeText={t => setNt(o => ({ ...o, query: t }))} placeholder="zygomatic implant AND survival" />
                <PrimaryButton label="Add topic" icon="add" disabled={!nt.topic || !nt.query} onPress={async () => {
                  try { await tutorApi.addTopic(nt); setNt({ topic: '', query: '' }); load(); } catch (e) { notify('Literature watch', errText(e)); }
                }} />
                <Text style={s.small}>Every query is limited to: {d.pt_filter.replace(' AND ', '')}</Text>
              </Card>
            )}
          </>
        )}
        {tab === 'history' && (
          <>
            <Card>
              <SectionTitle title="Added to the library" icon="library-outline" />
              {d.added.length === 0 && <Text style={u.hint}>No new entries yet.</Text>}
              {d.added.map((e: any) => <Text key={e.id} style={s.hist}><Text style={s.id}>{e.id} </Text>{e.cite}</Text>)}
            </Card>
            <Card>
              <SectionTitle title="Check history" icon="time-outline" />
              {d.runs.map((r: any, i: number) => (
                <Text key={i} style={s.hist}>{fmtDate(r.at)} · since {r.since} · {r.topics} topics · {r.new_records} new · {r.proposed} proposed{r.error ? ` · ${r.error}` : ''}{r.by === 'schedule' ? ' · weekly' : ''}</Text>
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
  topic: { fontSize: 14, fontWeight: '700', color: RC.text, flexShrink: 1 },
  cite: { fontSize: 13, color: RC.text, marginVertical: 8, lineHeight: 19 },
  small: { fontSize: 12, color: RC.sub, marginTop: 4, lineHeight: 16 },
  link: { color: RC.primary, fontWeight: '700', fontSize: 12 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 2 },
  txt: { fontSize: 13, color: RC.text },
  hist: { fontSize: 12, color: RC.text, marginTop: 6, lineHeight: 17 },
});
