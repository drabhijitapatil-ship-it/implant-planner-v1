/**
 * Systematic review — screening (title/abstract, then full text).
 * Single, single + verification, or dual review; the AI can be the second screener when the PI allows
 * (never for dissertations). Blind by default; conflicts go to the adjudicator.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, ScrollView, Linking, Switch } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams } from 'expo-router';
import api from '../../../../utils/api';
import { Card, Chip, Empty, Field, Loading, PillSelect, PrimaryButton, ScreenHeader, SectionTitle, Segmented, errText, u, RC } from '../../../../components/research/ResearchUI';
import { SmallBtn, StatusChip, can, openAuthed, pickAndUpload } from '../../../../components/research/ReviewUI';
import { notify } from '../../../../utils/toast';

const MODES = [{ key: 'single', label: 'Single' }, { key: 'single_verify', label: 'Single + verify %' }, { key: 'dual', label: 'Dual' }];

export default function Screening() {
  const { rid } = useLocalSearchParams<{ rid: string }>();
  const [rv, setRv] = useState<any>(null);
  const [tab, setTab] = useState<'ta' | 'ft' | 'conflicts' | 'settings'>('ta');
  const [queue, setQueue] = useState<any>(null);
  const [stats, setStats] = useState<any>(null);
  const [conf, setConf] = useState<any>(null);
  const [idx, setIdx] = useState(0);
  const [reason, setReason] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [cfg, setCfg] = useState<any>(null);
  const [newReason, setNewReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [oa, setOa] = useState<any>(null);

  const loadBase = useCallback(async () => {
    const [a, s] = await Promise.all([api.get(`/research/reviews/${rid}`), api.get(`/research/reviews/${rid}/screening/stats`)]);
    setRv(a.data); setStats(s.data); setCfg(a.data.screening);
    return a.data;
  }, [rid]);
  const loadQueue = useCallback(async (stage: 'ta' | 'ft', base?: any) => {
    const r = base || rv;
    if (!can(r?.my_roles, 'screen')) { setQueue(null); return; }
    const q = await api.get(`/research/reviews/${rid}/screening/queue?stage=${stage}&limit=30`);
    setQueue(q.data); setIdx(0); setReason(null); setNote(''); setOa(null);
  }, [rid, rv]);
  const loadConflicts = useCallback(async () => { const c = await api.get(`/research/reviews/${rid}/screening/conflicts`); setConf(c.data); }, [rid]);

  useEffect(() => { (async () => { try { const b = await loadBase(); await loadQueue('ta', b); } catch (e) { notify('Error', errText(e)); } })(); }, [rid]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!rv || !cfg) return <Loading />;
  const roles: string[] = rv.my_roles || [];
  const criteria = queue?.criteria || rv.criteria || [];
  const reasons = [...criteria, ...(cfg.exclusion_reasons || []).map((x: any) => ({ ...x, kind: 'other', element: '' }))];
  const rec = queue?.records?.[idx];
  const stage: 'ta' | 'ft' = tab === 'ft' ? 'ft' : 'ta';
  const st = stats?.[stage] || {};

  const switchTab = async (t: any) => {
    setTab(t);
    try {
      if (t === 'ta' || t === 'ft') await loadQueue(t);
      if (t === 'conflicts') await loadConflicts();
    } catch (e) { notify('Error', errText(e)); }
  };
  const decide = async (decision: 'include' | 'exclude' | 'maybe') => {
    if (!rec) return;
    if (decision === 'exclude' && stage === 'ft' && !reason) { notify('Reason needed', 'Pick the criterion the report fails (PRISMA 2020 item 16b).'); return; }
    setBusy(true);
    try {
      await api.post(`/research/reviews/${rid}/records/${rec.id}/decision`, { stage, decision, criterion_id: decision === 'exclude' ? reason : null, note });
      const s = await api.get(`/research/reviews/${rid}/screening/stats`); setStats(s.data);
      if (idx + 1 < (queue?.records?.length || 0)) { setIdx(idx + 1); setReason(null); setNote(''); setOa(null); } else await loadQueue(stage);
    } catch (e) { notify('Could not save', errText(e)); } finally { setBusy(false); }
  };
  const runAi = async () => {
    setBusy(true);
    try { const r = await api.post(`/research/reviews/${rid}/screening/ai-run`, { stage, limit: 25 }); notify('AI screening', `${r.data.assessed} assessed (${r.data.engine === 'ai' ? 'AI' : 'keyword pre-check'})${r.data.skipped_licensed ? `, ${r.data.skipped_licensed} skipped (licensed abstracts)` : ''}.`); await loadBase(); await loadQueue(stage); }
    catch (e) { notify('AI screening', errText(e)); } finally { setBusy(false); }
  };
  const saveCfg = async () => {
    setBusy(true);
    try { const r = await api.put(`/research/reviews/${rid}/screening/config`, cfg); setCfg(r.data); notify('Saved', 'Screening settings updated; statuses recomputed.'); await loadBase(); }
    catch (e) { notify('Could not save', errText(e)); } finally { setBusy(false); }
  };
  const adjudicate = async (r: any, decision: 'include' | 'exclude', cid?: string | null) => {
    try { await api.post(`/research/reviews/${rid}/records/${r.id}/adjudicate`, { stage: r.conflict_stage, decision, criterion_id: cid || null }); await loadConflicts(); await loadBase(); }
    catch (e) { notify('Error', errText(e)); }
  };
  const uploadPdf = async () => {
    if (!rec) return;
    try { await pickAndUpload(`/research/reviews/${rid}/records/${rec.id}/fulltext`, {}, ['application/pdf'], 'fulltext.pdf'); notify('Uploaded', 'Full text attached for the review team.'); await loadQueue('ft'); }
    catch (e) { notify('Upload failed', errText(e)); }
  };
  const findOa = async () => { if (!rec) return; try { const r = await api.get(`/research/reviews/${rid}/records/${rec.id}/oa`); setOa(r.data); } catch (e) { notify('Error', errText(e)); } };
  const notRetrieved = async () => {
    if (!rec) return;
    if (!note.trim()) { notify('Reason needed', 'Write why the report could not be retrieved in the Note box (e.g. no access after contacting the authors).'); return; }
    try { await api.put(`/research/reviews/${rid}/records/${rec.id}/retrieval`, { status: 'not_retrieved', reason: note }); await loadQueue('ft'); } catch (e) { notify('Error', errText(e)); }
  };

  const ai = rec?.ai?.[stage];
  const critText = (id: string) => criteria.find((c: any) => c.id === id)?.text || (cfg.exclusion_reasons || []).find((x: any) => x.id === id)?.text || '';

  return (
    <SafeAreaView style={u.container} edges={['bottom']}>
      <ScreenHeader title="Screening" subtitle={`${MODES.find(m => m.key === cfg.mode)?.label} review${cfg.ai_second_screener && !rv.is_dissertation ? ' · AI second screener' : ''}${cfg.blind ? ' · blind' : ''}`} testID="sr-screen-title" />
      <View style={{ paddingHorizontal: 14, paddingTop: 10 }}>
        <Segmented options={[{ key: 'ta', label: 'Title/abstract' }, { key: 'ft', label: 'Full text' }, { key: 'conflicts', label: `Conflicts${rv.counts?.conflicts ? ` (${rv.counts.conflicts})` : ''}` }, { key: 'settings', label: 'Settings' }]}
          value={tab} onChange={switchTab} testID="sr-screen-tabs" />
      </View>
      <ScrollView contentContainerStyle={{ paddingBottom: 100 }}>
        {(tab === 'ta' || tab === 'ft') && (
          <>
            <Card>
              <View style={[u.row, { flexWrap: 'wrap', gap: 6 }]}>
                <Chip label={`${st.total || 0} records`} color={RC.sub} bg={RC.greySoft} small />
                <Chip label={`${st.included || 0} included`} color={RC.green} bg={RC.greenSoft} small />
                <Chip label={`${st.excluded || 0} excluded`} color={RC.sub} bg={RC.greySoft} small />
                <Chip label={`${(st.pending || 0) + (st.awaiting_second || 0)} open`} color={RC.primary} bg={RC.primarySoft} small />
                {st.conflict > 0 && <Chip label={`${st.conflict} conflicts`} color={RC.red} bg={RC.redSoft} small />}
              </View>
              {st.kappa_reviewers && <Text style={u.kv}>Agreement between reviewers: κ = {st.kappa_reviewers.kappa} ({st.kappa_reviewers.label}, n = {st.kappa_reviewers.n})</Text>}
              {st.kappa_human_ai && <Text style={u.kv}>Human vs AI: κ = {st.kappa_human_ai.kappa} ({st.kappa_human_ai.label}, n = {st.kappa_human_ai.n})</Text>}
              {st.stopping?.type !== 'none' && <Text style={[u.kv, st.stopping?.met && { color: RC.green, fontWeight: '700' }]}>Stopping rule: {st.stopping?.type?.replace(/_/g, ' ')} {st.stopping?.value} — {st.stopping?.met ? 'met (report it in the methods)' : `${st.stopping?.consecutive_excluded} consecutive excluded so far`}</Text>}
              {can(roles, 'screen') && <SmallBtn label={busy ? 'Working…' : `Run AI screening (${stage === 'ta' ? 'title/abstract' : 'full text'})`} icon="sparkles-outline" onPress={runAi} disabled={busy} testID="sr-ai-run" />}
            </Card>
            {!can(roles, 'screen') && <Empty icon="eye-outline" title="View only" body="Only the PI and screening reviewers screen records." />}
            {can(roles, 'screen') && !rec && <Empty icon="checkmark-done-circle-outline" title="Nothing left for you here" body={stage === 'ta' ? 'Every record has your decision. Conflicts go to the adjudicator.' : 'Full-text reports appear here once included at title/abstract.'} />}
            {rec && (
              <Card testID="sr-record-card">
                <View style={u.row}>
                  <Text style={u.kv}>{idx + 1} of {queue.remaining} · priority {rec.priority_score ?? '—'}</Text>
                  <View style={{ flex: 1 }} />
                  <StatusChip status={rec.status?.[stage]} />
                </View>
                <Text style={{ fontSize: 16, fontWeight: '800', color: RC.text, marginTop: 8 }} selectable>{rec.title}</Text>
                <Text style={u.kv}>{(rec.authors || []).slice(0, 3).join('; ')}{(rec.authors || []).length > 3 ? ' et al.' : ''} · {rec.year || '—'} · {rec.journal || '—'} · {rec.source}{rec.also_in ? ` (also in ${rec.also_in.join(', ')})` : ''}</Text>
                <Text style={{ marginTop: 10, color: RC.text, lineHeight: 20, fontSize: 13 }} selectable>{rec.abstract || rec.abstract_hidden || '(no abstract)'}</Text>
                {ai && !ai.hidden && !ai.skipped && (
                  <View style={{ backgroundColor: RC.purpleSoft, borderRadius: 10, padding: 10, marginTop: 10 }}>
                    <Text style={{ color: RC.purple, fontWeight: '800' }}>{ai.source === 'ai' ? 'AI' : 'Keyword pre-check'}: {ai.decision}{ai.reason_id ? ` — fails “${critText(ai.reason_id)}”` : ''}</Text>
                    {(ai.criteria || []).filter((c: any) => c.result !== 'unclear').map((c: any) => (
                      <Text key={c.id} style={[u.kv, { color: RC.purple }]}><Ionicons name={c.result === 'pass' ? 'checkmark' : 'close'} size={13} color={RC.purple} accessibilityLabel={c.result === 'pass' ? 'Pass' : 'Fail'} /> {critText(c.id)}{c.quote ? ` — “${c.quote}”` : ''}</Text>
                    ))}
                  </View>
                )}
                {ai?.hidden && <Text style={[u.kv, { marginTop: 8 }]}>AI assessment hidden until you decide (blind screening).</Text>}
                {ai?.skipped && <Text style={[u.kv, { marginTop: 8, color: RC.amber }]}>{ai.reason}</Text>}
                {stage === 'ft' && (
                  <View style={{ marginTop: 10 }}>
                    <Text style={u.label}>Full text</Text>
                    <View style={[u.row, { flexWrap: 'wrap' }]}>
                      {rec.retrieval?.status === 'retrieved' && <SmallBtn label="Open PDF" icon="document-outline" onPress={() => openAuthed(`/research/reviews/${rid}/records/${rec.id}/fulltext`)} />}
                      <SmallBtn label="Upload PDF" icon="cloud-upload-outline" onPress={uploadPdf} testID="sr-upload-pdf" />
                      <SmallBtn label="Find open access / institution link" icon="search-outline" onPress={findOa} />
                      <SmallBtn label="Not retrieved" icon="close-circle-outline" color={RC.amber} onPress={notRetrieved} />
                    </View>
                    {oa?.links?.map((l: any, i: number) => (
                      <TouchableOpacity accessibilityRole="button" key={i} onPress={() => Linking.openURL(l.url)} style={{ paddingVertical: 4 }}><Text style={{ color: RC.primary }}>{l.label} ↗</Text></TouchableOpacity>
                    ))}
                  </View>
                )}
                <Text style={[u.label, { marginTop: 12 }]}>Exclusion reason {stage === 'ft' ? '(required to exclude)' : '(optional)'}</Text>
                <PillSelect options={reasons.map((c: any) => ({ key: c.id, label: `${c.kind === 'include' ? 'Fails: ' : c.kind === 'exclude' ? 'Meets exclusion: ' : ''}${c.text}` }))} value={reason} onChange={setReason} testID="sr-reason" />
                <Field label="Note (optional)" value={note} onChangeText={setNote} />
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <PrimaryButton label="Exclude" variant="danger" onPress={() => decide('exclude')} disabled={busy} style={{ flex: 1 }} testID="sr-exclude" />
                  {stage === 'ta' && <PrimaryButton label="Maybe" variant="outline" onPress={() => decide('maybe')} disabled={busy} style={{ flex: 1 }} testID="sr-maybe" />}
                  <PrimaryButton label="Include" onPress={() => decide('include')} disabled={busy} style={{ flex: 1 }} testID="sr-include" />
                </View>
                <View style={[u.row, { justifyContent: 'space-between', marginTop: 10 }]}>
                  <SmallBtn label="Previous" icon="chevron-back" onPress={() => setIdx(Math.max(0, idx - 1))} disabled={idx === 0} />
                  <SmallBtn label="Skip" icon="chevron-forward" onPress={() => setIdx(Math.min((queue.records.length || 1) - 1, idx + 1))} />
                </View>
              </Card>
            )}
          </>
        )}

        {tab === 'conflicts' && (
          <>
            {!can(roles, 'adjudicate') && <Empty icon="lock-closed-outline" title="Adjudicators only" body="The PI, guide or adjudicator resolves disagreements." />}
            {can(roles, 'adjudicate') && conf && conf.records.length === 0 && <Empty icon="happy-outline" title="No conflicts" />}
            {can(roles, 'adjudicate') && conf?.records?.map((r: any) => (
              <Card key={r.id} testID={`sr-conflict-${r.id}`}>
                <Chip label={r.conflict_stage === 'ft' ? 'Full text' : 'Title/abstract'} color={RC.red} bg={RC.redSoft} small />
                <Text style={{ fontWeight: '800', color: RC.text, marginTop: 6 }}>{r.title}</Text>
                <Text style={[u.kv, { marginTop: 4 }]} numberOfLines={6}>{r.abstract}</Text>
                {(r.decisions?.[r.conflict_stage] || []).map((d: any, i: number) => (
                  <Text key={i} style={[u.kv, { marginTop: 4 }]}>{d.reviewer_name || 'Reviewer'}{d.reviewer_type === 'ai' ? ' (AI)' : ''}: <Text style={{ fontWeight: '700' }}>{d.decision}</Text>{d.criterion_id ? ` — ${critText(d.criterion_id)}` : ''}</Text>
                ))}
                <Text style={[u.label, { marginTop: 10 }]}>Reason (to exclude)</Text>
                <PillSelect options={reasons.map((c: any) => ({ key: c.id, label: c.text }))} value={reason} onChange={setReason} />
                <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                  <PrimaryButton label="Exclude" variant="danger" onPress={() => adjudicate(r, 'exclude', reason)} style={{ flex: 1 }} />
                  <PrimaryButton label="Include" onPress={() => adjudicate(r, 'include')} style={{ flex: 1 }} testID={`sr-adj-include-${r.id}`} />
                </View>
              </Card>
            ))}
          </>
        )}

        {tab === 'settings' && (
          <Card>
            <SectionTitle title="How records are screened" icon="settings-outline" />
            <Segmented options={MODES} value={cfg.mode} onChange={(v: string) => can(roles, 'manage') && setCfg({ ...cfg, mode: v })} testID="sr-mode" />
            {rv.is_dissertation && <Text style={[u.kv, { marginTop: 6 }]}>Dissertation: dual review by two human reviewers is required.</Text>}
            {cfg.mode === 'single_verify' && <Field label="Percentage verified by a second reviewer" value={String(cfg.verify_pct)} onChangeText={v => setCfg({ ...cfg, verify_pct: Number(v) || 20 })} keyboardType="number-pad" />}
            <View style={[u.row, { marginTop: 12 }]}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: RC.text, fontWeight: '700' }}>AI acts as the second screener</Text>
                <Text style={u.kv}>PI only · not for dissertations · licensed abstracts are skipped unless the institution’s licence allows AI screening</Text>
              </View>
              <Switch value={!!cfg.ai_second_screener} onValueChange={v => setCfg({ ...cfg, ai_second_screener: v })} disabled={!roles.includes('pi') || rv.is_dissertation} testID="sr-ai-second" />
            </View>
            <View style={[u.row, { marginTop: 12 }]}>
              <Text style={{ flex: 1, color: RC.text, fontWeight: '700' }}>Blind screening</Text>
              <Switch value={!!cfg.blind} onValueChange={v => setCfg({ ...cfg, blind: v })} disabled={!can(roles, 'manage')} />
            </View>
            <View style={[u.row, { marginTop: 12 }]}>
              <Text style={{ flex: 1, color: RC.text, fontWeight: '700' }}>Prioritise likely-relevant records</Text>
              <Switch value={!!cfg.prioritise} onValueChange={v => setCfg({ ...cfg, prioritise: v })} disabled={!can(roles, 'manage')} />
            </View>
            <Text style={[u.label, { marginTop: 12 }]}>Stopping rule (prioritised screening)</Text>
            <PillSelect options={[{ key: 'none', label: 'Screen everything' }, { key: 'consecutive_irrelevant', label: 'Stop after N consecutive excludes' }, { key: 'percent_screened', label: 'Stop after % screened' }]}
              value={cfg.stopping_rule?.type || 'none'} onChange={v => setCfg({ ...cfg, stopping_rule: { ...cfg.stopping_rule, type: v } })} />
            {cfg.stopping_rule?.type && cfg.stopping_rule.type !== 'none' && <Field label="Value" value={cfg.stopping_rule.value ? String(cfg.stopping_rule.value) : ''} onChangeText={v => setCfg({ ...cfg, stopping_rule: { ...cfg.stopping_rule, value: Number(v) || null } })} keyboardType="number-pad" />}
            <Text style={[u.label, { marginTop: 12 }]}>Extra exclusion reasons</Text>
            {(cfg.exclusion_reasons || []).map((x: any) => <Text key={x.id} style={u.kv}>• {x.text}</Text>)}
            <View style={u.row}>
              <View style={{ flex: 1 }}><Field label="" value={newReason} onChangeText={setNewReason} placeholder="e.g. Wrong outcome measure" /></View>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Add" onPress={() => { if (newReason.trim()) { setCfg({ ...cfg, exclusion_reasons: [...(cfg.exclusion_reasons || []), { text: newReason.trim() }] }); setNewReason(''); } }} style={{ padding: 8 }}>
                <Ionicons name="add-circle" size={26} color={RC.primary} />
              </TouchableOpacity>
            </View>
            {can(roles, 'manage') && <PrimaryButton label="Save settings" onPress={saveCfg} loading={busy} testID="sr-save-cfg" />}
          </Card>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
