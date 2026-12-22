/**
 * Implanr Tutor — rulebooks (versioned per institution) and the evidence library
 * with its superseded register (spec v2.1 §5–§6).
 */
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, ScrollView, Switch, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { RC, Chip, Card, ScreenHeader, Field, PrimaryButton, Loading, Segmented, errText, u } from '../../components/research/ResearchUI';
import { tutorApi, SEVERITY_STYLE, PHASE_NAMES } from '../../utils/tutorApi';
import { notify } from '../../utils/toast';

export default function TutorRulebook() {
  const router = useRouter();
  const [tab, setTab] = useState<'rules' | 'evidence'>('rules');
  const [phase, setPhase] = useState('1');
  const [rb, setRb] = useState<any>(null);
  const [ev, setEv] = useState<any>(null);
  const [edits, setEdits] = useState<Record<string, any>>({});

  const load = useCallback(async () => {
    try { const [a, b] = await Promise.all([tutorApi.rulebook(Number(phase)), tutorApi.evidence()]); setRb(a); setEv(b); }
    catch (e) { notify('Rulebooks', errText(e)); }
  }, [phase]);
  useEffect(() => { load(); }, [load]);

  const save = async (r: any) => {
    const e = edits[r.id] || {};
    if (!e.note || e.note.trim().length < 3) { notify('Rulebooks', 'Add a short note explaining the change.'); return; }
    try {
      const out = await tutorApi.editRule(r.id, { params: e.params, enabled: e.enabled, note: e.note.trim() });
      setEdits(x => ({ ...x, [r.id]: undefined })); await load();
      notify('Rulebooks', `Saved as rulebook version ${out.version}. The next commit uses it.`);
    } catch (err) { notify('Rulebooks', errText(err)); }
  };

  if (!rb || !ev) return <Loading />;
  return (
    <SafeAreaView style={u.container} edges={['bottom']}>
      <ScreenHeader title="Rulebooks & evidence" subtitle={`Rulebook ${rb.version} · evidence verified ${ev.seed_version}`}
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/tutor' as any))} />
      <ScrollView contentContainerStyle={{ paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
        <View style={{ paddingHorizontal: 14, marginTop: 12, gap: 8 }}>
          <Segmented value={tab} onChange={setTab} options={[{ key: 'rules', label: 'Rulebooks' }, { key: 'evidence', label: `Evidence (${ev.entries.length})` }]} />
          {tab === 'rules' && <Segmented value={phase} onChange={setPhase} options={[1, 2, 3, 4, 5].map(n => ({ key: String(n), label: `${n} ${PHASE_NAMES[n]}` }))} />}
        </View>
        {tab === 'rules' && rb.rules.map((r: any) => {
          const sev = SEVERITY_STYLE[r.severity];
          const e = edits[r.id] || {};
          return (
            <Card key={r.id} style={r.review_flags?.length ? { borderColor: RC.amber } : undefined} testID={`rb-${r.id}`}>
              <View style={[u.row, { flexWrap: 'wrap', gap: 6 }]}>
                <Text style={s.id}>{r.id}</Text>
                <Text style={s.name}>{r.name}</Text>
                <Chip label={sev.label} small color={sev.color} bg={sev.bg} />
                {r.enabled === false && <Chip label="Off" small color={RC.sub} bg={RC.greySoft} />}
              </View>
              <Text style={s.small}>Applies: {r.applies}</Text>
              <Text style={s.text}>{r.text_filled}</Text>
              <View style={[u.row, { flexWrap: 'wrap', gap: 6, marginTop: 4 }]}>
                {r.sources.map((x: string) => <Chip key={x} label={x === 'DEPT' ? 'DEPT · department default' : x} small color={x === 'DEPT' ? RC.amber : RC.primary} bg={x === 'DEPT' ? RC.amberSoft : RC.primarySoft} />)}
              </View>
              {(r.review_flags || []).map((f: any) => (
                <View key={f.flag_id} style={s.flag}>
                  <Text style={s.flagTxt}>Review: new evidence {f.evidence_id} (PubMed {f.pmid}). {f.note}</Text>
                  {rb.can_edit && <PrimaryButton label="Reviewed" variant="ghost" onPress={async () => { await tutorApi.clearFlag(f.flag_id); load(); }} />}
                </View>
              ))}
              {rb.can_edit && (
                <View style={{ marginTop: 8 }}>
                  {Object.entries(r.params || {}).map(([k, val]: any) => (
                    <Field key={k} label={k} keyboardType="decimal-pad" value={String(e.params?.[k] ?? val)}
                      onChangeText={t => setEdits(x => ({ ...x, [r.id]: { ...e, params: { ...(e.params || {}), [k]: t } } }))} />
                  ))}
                  {r.severity !== 'critical' && (
                    <View style={s.row}><Text style={s.txt}>Rule on</Text>
                      <Switch value={e.enabled ?? r.enabled !== false} onValueChange={x => setEdits(m => ({ ...m, [r.id]: { ...e, enabled: x } }))} /></View>
                  )}
                  {(e.params || e.enabled !== undefined) && (<>
                    <Field label="Note for the change" value={e.note || ''} onChangeText={t => setEdits(x => ({ ...x, [r.id]: { ...e, note: t } }))} />
                    <PrimaryButton label="Save as new rulebook version" icon="save-outline" onPress={() => save(r)} />
                  </>)}
                </View>
              )}
            </Card>
          );
        })}
        {tab === 'rules' && rb.history.length > 0 && (
          <Card><Text style={s.name}>Version history</Text>
            {rb.history.map((h: any) => <Text key={h.version} style={s.small}>{h.version} · {h.changed_rule} · {h.note} · {h.created_by_name}</Text>)}
          </Card>
        )}
        {tab === 'evidence' && ev.entries.map((e: any) => (
          <Card key={e.id} style={e.superseded_by ? { opacity: 0.6 } : undefined}>
            <View style={[u.row, { flexWrap: 'wrap', gap: 6 }]}>
              <Text style={s.id}>{e.id}</Text>
              {e.superseded_by ? <Chip label={`Superseded by ${e.superseded_by}`} small color={RC.red} bg={RC.redSoft} />
                : <Chip label={e.status === 'foundational' ? 'Foundational' : 'Current'} small color={e.status === 'foundational' ? RC.amber : RC.green} bg={e.status === 'foundational' ? RC.amberSoft : RC.greenSoft} />}
              <Chip label={`${e.body} · ${e.year}`} small color={RC.sub} bg={RC.greySoft} />
              {e.source === 'literature_watch' && <Chip label="Added by literature watch" small color={RC.primary} bg={RC.primarySoft} />}
            </View>
            <Text style={s.text}>{e.cite}</Text>
            <Text style={s.small}>{e.key}</Text>
          </Card>
        ))}
        {tab === 'evidence' && (
          <Card><Text style={s.name}>Superseded register</Text>
            {ev.superseded.map((x: any, i: number) => <Text key={i} style={s.small}>{x.old} → {x.now} · {x.rule}</Text>)}
          </Card>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  id: { fontSize: 12, fontWeight: '800', color: RC.primary },
  name: { fontSize: 14, fontWeight: '700', color: RC.text, flexShrink: 1 },
  text: { fontSize: 13, color: RC.text, marginTop: 6, lineHeight: 19 },
  small: { fontSize: 12, color: RC.sub, marginTop: 4, lineHeight: 16 },
  flag: { backgroundColor: RC.amberSoft, borderRadius: 8, padding: 8, marginTop: 8 },
  flagTxt: { fontSize: 12, color: RC.text },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 4 },
  txt: { fontSize: 13, color: RC.text },
});
