/**
 * Systematic review — one study: data extraction (study fields + outcome data with source pins),
 * dual-extraction discrepancies and consensus, conversion calculators, and risk of bias.
 */
import React, { useEffect, useState } from 'react';
import { View, Text, ScrollView, KeyboardAvoidingView, Platform } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams } from 'expo-router';
import api from '../../../../../utils/api';
import { Card, Chip, Field, Loading, PillSelect, PrimaryButton, ScreenHeader, SectionTitle, Segmented, errText, u, RC } from '../../../../../components/research/ResearchUI';
import { SmallBtn, can, fmt, openAuthed } from '../../../../../components/research/ReviewUI';
import { notify } from '../../../../../utils/toast';

const ARM_KEYS: Record<string, string[]> = {
  continuous: ['mean', 'sd', 'n', 'se', 'ci_lower', 'ci_upper', 'median', 'q1', 'q3', 'min', 'max'],
  binary: ['events', 'n'], proportion: ['events', 'n'], rate: ['events', 'exposure'], time_to_event: ['estimate', 'lower', 'upper', 'n'],
};
const ANSWERS = ['Y', 'PY', 'PN', 'N', 'NI', 'NA'];
const num = (v: string) => (v === '' ? null : Number(v.replace(',', '.')));
const str = (v: any) => (v === null || v === undefined ? '' : String(v));

export default function StudyScreen() {
  const { rid, sid } = useLocalSearchParams<{ rid: string; sid: string }>();
  const [rv, setRv] = useState<any>(null);
  const [cat, setCat] = useState<any>(null);
  const [ex, setEx] = useState<any>(null);
  const [vals, setVals] = useState<any>({});
  const [data, setData] = useState<any[]>([]);
  const [tab, setTab] = useState<'extract' | 'rob' | 'calc'>('extract');
  const [tool, setTool] = useState('rob2');
  const [answers, setAnswers] = useState<any>({});
  const [judg, setJudg] = useState<any>({});
  const [override, setOverride] = useState('');
  const [overall, setOverall] = useState<string | null>(null);
  const [sugg, setSugg] = useState<any>(null);
  const [calc, setCalc] = useState<any>({ kind: 'mean_sd_from_median' });
  const [calcOut, setCalcOut] = useState<any>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      const [a, b, c] = await Promise.all([api.get(`/research/reviews/${rid}`), api.get(`/research/reviews/${rid}/studies/${sid}/extraction`), api.get('/research/reviews/meta/catalogue')]);
      setRv(a.data); setEx(b.data); setCat(c.data);
      const src = b.data.mine || b.data.consensus || { values: {}, outcome_data: [] };
      setVals(src.values || {}); setData(src.outcome_data || []);
      const studies = await api.get(`/research/reviews/${rid}/studies`);
      const me = studies.data.find((s: any) => s.id === sid);
      const rob = me?.rob?.consensus || Object.values(me?.rob?.by_assessor || {})[0] as any;
      if (rob) { setTool(rob.tool); setAnswers(rob.answers || {}); setJudg(rob.judgements || {}); setSugg(rob.suggested); setOverall(rob.overall || null); }
    } catch (e) { notify('Error', errText(e)); }
  };
  useEffect(() => { load(); }, [rid, sid]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!rv || !ex || !cat) return <Loading />;
  const roles = rv.my_roles || [];
  const editable = can(roles, 'extract');
  const outcomes = ex.outcomes || [];
  const fields = ex.form?.fields || [];
  const study = ex.study;
  const isImplanr = study.source === 'implanr';

  const addOutcome = (o: any) => setData(d => [...d, { outcome_id: o.id, timepoint_months: null, timepoint_label: '', comparison: '', intervention: {}, comparator: {}, pin: { page: '', location: '', quote: '' } }]);
  const setD = (i: number, patch: any) => setData(d => d.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const setArm = (i: number, arm: string, k: string, v: string) => setData(d => d.map((x, j) => (j === i ? { ...x, [arm]: { ...(x[arm] || {}), [k]: k === 'label' ? v : num(v) } } : x)));
  const saveMine = async () => {
    setBusy(true);
    try { const r = await api.put(`/research/reviews/${rid}/studies/${sid}/extraction`, { values: vals, outcome_data: data }); setEx(r.data); notify('Saved', ex.dual ? 'Your extraction is saved. Consensus follows once two extractors finish.' : 'Extraction saved.'); }
    catch (e) { notify('Could not save', errText(e)); } finally { setBusy(false); }
  };
  const saveConsensus = async () => {
    setBusy(true);
    try { const r = await api.post(`/research/reviews/${rid}/studies/${sid}/extraction/consensus`, { values: vals, outcome_data: data }); setEx(r.data); notify('Consensus saved', 'These values are used in the meta-analysis.'); }
    catch (e) { notify('Could not save', errText(e)); } finally { setBusy(false); }
  };
  const saveRob = async (consensus: boolean) => {
    setBusy(true);
    try {
      if (consensus) { const r = await api.post(`/research/reviews/${rid}/studies/${sid}/rob/consensus`, { tool, answers, judgements: judg, overall: overall || undefined }); setSugg(r.data.suggested); setOverall(r.data.overall); notify('Risk of bias', `Consensus: ${r.data.overall}`); }
      else { const r = await api.put(`/research/reviews/${rid}/studies/${sid}/rob`, { tool, answers, judgements: judg, overall: overall || undefined, override_reason: override }); setSugg(r.data.suggested); notify('Saved', `Suggested overall: ${r.data.suggested.overall_suggested || 'complete every domain'}`); }
    } catch (e) { notify('Risk of bias', errText(e)); } finally { setBusy(false); }
  };
  const runCalc = async () => {
    try {
      const body: any = { ...calc };
      Object.keys(body).forEach(k => { if (k !== 'kind' && k !== 'groups' && body[k] !== '' && body[k] !== undefined) body[k] = Number(body[k]); if (body[k] === '') delete body[k]; });
      const r = await api.post(`/research/reviews/${rid}/convert`, body); setCalcOut(r.data);
    } catch (e) { notify('Calculator', errText(e)); }
  };
  const t = cat.rob_tools[tool];
  const discFields = new Set((ex.discrepancies || []).map((d: any) => d.field));

  return (
    <SafeAreaView style={u.container} edges={['bottom']}>
      <ScreenHeader title={study.label} subtitle={isImplanr ? 'Implanr institutional data (unpublished)' : `${study.report_ids.length} report(s)`} testID="sr-study-title" />
      <View style={{ paddingHorizontal: 14, paddingTop: 10 }}>
        <Segmented options={[{ key: 'extract', label: 'Extraction' }, { key: 'rob', label: 'Risk of bias' }, { key: 'calc', label: 'Calculators' }]} value={tab} onChange={setTab} />
      </View>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ paddingBottom: 120 }} keyboardShouldPersistTaps="handled">
          {tab === 'extract' && (
            <>
              {(ex.reports || []).map((r: any) => (
                <Card key={r.id}>
                  <Text style={{ fontWeight: '700', color: RC.text }}>{r.title}</Text>
                  <Text style={u.kv}>{(r.authors || [])[0]} · {r.year} · {r.journal}{r.doi ? ` · ${r.doi}` : ''}</Text>
                  {r.retrieval?.status === 'retrieved' && <SmallBtn label="Open PDF" icon="document-outline" onPress={() => openAuthed(`/research/reviews/${rid}/records/${r.id}/fulltext`)} />}
                </Card>
              ))}
              {ex.dual && (
                <Card>
                  <SectionTitle title="Dual extraction" icon="people-outline" />
                  <Text style={u.kv}>{ex.mine ? 'You have extracted this study.' : 'You have not extracted yet — the other extractor’s values stay hidden until you do.'} {Object.keys(ex.others || {}).length} other extraction(s). {ex.consensus ? `Consensus by ${ex.consensus.by_name}.` : 'No consensus yet.'}</Text>
                  {(ex.discrepancies || []).map((d: any, i: number) => <Text key={i} style={[u.kv, { color: RC.red }]}>≠ {d.field}: {str(d.extractor_1)} vs {str(d.extractor_2)}</Text>)}
                </Card>
              )}
              <Card>
                <SectionTitle title="Study characteristics" icon="clipboard-outline" />
                {fields.map((f: any) => (
                  <View key={f.key}>
                    {f.type === 'select' ? (
                      <View style={{ marginBottom: 12 }}>
                        <Text style={[u.label, discFields.has(f.key) && { color: RC.red }]}>{f.label}</Text>
                        <PillSelect options={f.options.map((o: string) => ({ key: o, label: o }))} value={vals[f.key]} onChange={v => editable && setVals({ ...vals, [f.key]: v })} />
                      </View>
                    ) : (
                      <Field label={f.label} value={str(vals[f.key])} onChangeText={v => setVals({ ...vals, [f.key]: f.type === 'number' ? num(v) : v })} keyboardType={f.type === 'number' ? 'decimal-pad' : undefined} editable={editable} />
                    )}
                  </View>
                ))}
              </Card>
              <Card>
                <SectionTitle title="Outcome data" icon="analytics-outline" />
                {data.map((d, i) => {
                  const o = outcomes.find((x: any) => x.id === d.outcome_id) || {};
                  const keys = ARM_KEYS[o.type] || ARM_KEYS.continuous;
                  return (
                    <View key={i} style={{ borderWidth: 1, borderColor: RC.border, borderRadius: 12, padding: 10, marginBottom: 10 }} testID={`sr-od-${i}`}>
                      <View style={u.row}>
                        <Text style={{ flex: 1, fontWeight: '800', color: RC.text }}>{o.name || 'Outcome'}</Text>
                        {editable && <TouchableOpacity accessibilityRole="button" accessibilityLabel="Delete" onPress={() => setData(x => x.filter((_, j) => j !== i))}><Ionicons name="trash-outline" size={18} color={RC.muted} /></TouchableOpacity>}
                      </View>
                      <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}>
                        <View style={{ flex: 1 }}><Field label="Months" value={str(d.timepoint_months)} onChangeText={v => setD(i, { timepoint_months: num(v) })} keyboardType="decimal-pad" editable={editable} /></View>
                        <View style={{ flex: 2 }}><Field label="Comparison label" value={d.comparison || ''} onChangeText={v => setD(i, { comparison: v })} editable={editable} placeholder="PS vs PM" /></View>
                      </View>
                      {(['intervention', 'comparator'] as const).map(arm => (
                        <View key={arm} style={{ marginBottom: 4 }}>
                          <Text style={u.label}>{arm === 'intervention' ? 'Intervention arm (or single arm / effect estimate)' : 'Comparator arm'}</Text>
                          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                            {keys.map(k => (
                              <View key={k} style={{ width: 92 }}>
                                <Field label={k.replace('_', ' ')} value={str(d[arm]?.[k])} onChangeText={v => setArm(i, arm, k, v)} keyboardType="decimal-pad" editable={editable} />
                              </View>
                            ))}
                            {arm === 'intervention' && o.type === 'continuous' && ['estimate', 'lower', 'upper'].map(k => (
                              <View key={k} style={{ width: 92 }}>
                                <Field label={`effect ${k}`} value={str(d[arm]?.[k])} onChangeText={v => setArm(i, arm, k, v)} keyboardType="decimal-pad" editable={editable} />
                              </View>
                            ))}
                          </View>
                        </View>
                      ))}
                      <View style={{ flexDirection: 'row', gap: 8 }}>
                        <View style={{ width: 80 }}><Field label="Page" value={d.pin?.page || ''} onChangeText={v => setD(i, { pin: { ...d.pin, page: v } })} editable={editable} /></View>
                        <View style={{ flex: 1 }}><Field label="Location (table / figure)" value={d.pin?.location || ''} onChangeText={v => setD(i, { pin: { ...d.pin, location: v } })} editable={editable} placeholder="Table 2" /></View>
                      </View>
                    </View>
                  );
                })}
                {editable && <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>{outcomes.map((o: any) => <SmallBtn key={o.id} label={`+ ${o.name}`} onPress={() => addOutcome(o)} testID={`sr-add-od-${o.id}`} />)}</View>}
              </Card>
              {editable && !isImplanr && (
                <View style={{ padding: 14, gap: 8 }}>
                  <PrimaryButton label={ex.dual ? 'Save my extraction' : 'Save extraction'} onPress={saveMine} loading={busy} testID="sr-save-extraction" />
                  {ex.dual && <PrimaryButton label="Save as agreed consensus" variant="outline" onPress={saveConsensus} loading={busy} testID="sr-consensus" />}
                </View>
              )}
            </>
          )}

          {tab === 'rob' && (
            <Card>
              <SectionTitle title="Risk of bias" icon="shield-half-outline" />
              <PillSelect options={Object.entries(cat.rob_tools).map(([k, v]: any) => ({ key: k, label: v.label.split(' (')[0] }))} value={tool} onChange={v => { setTool(v); setAnswers({}); setJudg({}); setSugg(null); setOverall(null); }} testID="sr-rob-tool" />
              <Text style={[u.kv, { marginVertical: 8 }]}>{t.label}</Text>
              {tool === 'rob2' && t.domains.map((d: any) => (
                <View key={d.key} style={{ marginBottom: 12 }}>
                  <View style={u.row}>
                    <Text style={{ flex: 1, fontWeight: '800', color: RC.text }}>{d.key} · {d.label}</Text>
                    {sugg?.domains?.[d.key] && <Chip label={sugg.domains[d.key]} color={sugg.domains[d.key] === 'Low' ? RC.green : sugg.domains[d.key] === 'High' ? RC.red : RC.amber} bg={RC.greySoft} small />}
                  </View>
                  {d.questions.map(([qk, qt]: any) => (
                    <View key={qk} style={{ marginTop: 6 }}>
                      <Text style={u.kv}>{qk} {qt}</Text>
                      <PillSelect options={ANSWERS.map(a => ({ key: a, label: a }))} value={answers[d.key]?.[qk]} onChange={v => setAnswers({ ...answers, [d.key]: { ...(answers[d.key] || {}), [qk]: v } })} />
                    </View>
                  ))}
                </View>
              ))}
              {(tool === 'robins_i' || tool === 'quadas2') && t.domains.map((d: any) => (
                <View key={d.key} style={{ marginBottom: 10 }}>
                  <Text style={{ fontWeight: '700', color: RC.text }}>{d.key} · {d.label}</Text>
                  <PillSelect options={t.levels.map((l: string) => ({ key: l, label: l }))} value={judg[d.key]} onChange={v => setJudg({ ...judg, [d.key]: v })} />
                </View>
              ))}
              {(tool === 'nos' || tool === 'minors') && (
                <>
                  {tool === 'minors' && <PillSelect options={[{ key: 'no', label: 'Non-comparative (8 items)' }, { key: 'yes', label: 'Comparative (12 items)' }]} value={answers.comparative ? 'yes' : 'no'} onChange={v => setAnswers({ ...answers, comparative: v === 'yes' })} />}
                  {t.items.filter((it: any) => tool !== 'minors' || answers.comparative || it[1] === 'core').map(([k, group, label]: any) => (
                    <View key={k} style={{ marginTop: 8 }}>
                      <Text style={u.kv}>{k} · {label}</Text>
                      <PillSelect options={tool === 'nos' ? (k === 'C1' ? [{ key: '', label: '0' }, { key: '*', label: '1 star' }, { key: '**', label: '2 stars' }] : [{ key: '', label: '0' }, { key: '*', label: '1 star' }]) : [0, 1, 2].map(n => ({ key: String(n), label: String(n) }))}
                        value={answers[k] === undefined ? '' : String(answers[k])} onChange={v => setAnswers({ ...answers, [k]: tool === 'minors' ? Number(v) : v })} />
                    </View>
                  ))}
                </>
              )}
              {sugg && <Text style={{ marginTop: 10, color: RC.text, fontWeight: '800' }}>Suggested overall: {sugg.overall_suggested || 'complete every domain'}{sugg.score !== undefined ? ` (score ${sugg.score}/${sugg.max})` : ''}</Text>}
              <Text style={[u.label, { marginTop: 12 }]}>Your overall judgement (leave blank to accept the suggestion)</Text>
              <PillSelect options={(tool === 'minors' ? [] : t.levels).map((l: string) => ({ key: l, label: l }))} value={overall} onChange={setOverall} />
              {overall && sugg?.overall_suggested && overall !== sugg.overall_suggested && <Field label="Reason for overriding the suggestion" value={override} onChangeText={setOverride} multiline />}
              {editable && (
                <View style={{ gap: 8, marginTop: 10 }}>
                  <PrimaryButton label="Save my assessment" onPress={() => saveRob(false)} loading={busy} testID="sr-rob-save" />
                  <PrimaryButton label="Save as consensus" variant="outline" onPress={() => saveRob(true)} loading={busy} testID="sr-rob-consensus" />
                </View>
              )}
            </Card>
          )}

          {tab === 'calc' && (
            <Card>
              <SectionTitle title="Conversions (Cochrane Handbook 6.5)" icon="calculator-outline" />
              <PillSelect options={[{ key: 'mean_sd_from_median', label: 'Median/IQR/range → mean, SD' }, { key: 'sd_from_se', label: 'SE → SD' }, { key: 'sd_from_ci', label: '95% CI → SD' }, { key: 'se_from_ci', label: 'CI → SE' }, { key: 'design_effect', label: 'Design effect (clustering)' }]}
                value={calc.kind} onChange={v => { setCalc({ kind: v }); setCalcOut(null); }} />
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
                {({ mean_sd_from_median: ['n', 'median', 'q1', 'q3', 'min', 'max'], sd_from_se: ['se', 'n'], sd_from_ci: ['lower', 'upper', 'n'], se_from_ci: ['lower', 'upper'], design_effect: ['cluster_size', 'icc'] } as any)[calc.kind].map((k: string) => (
                  <View key={k} style={{ width: 100 }}><Field label={k.replace('_', ' ')} value={calc[k] || ''} onChangeText={v => setCalc({ ...calc, [k]: v })} keyboardType="decimal-pad" /></View>
                ))}
              </View>
              <PrimaryButton label="Calculate" variant="outline" onPress={runCalc} testID="sr-calc" />
              {calcOut && <Text style={{ marginTop: 10, color: RC.text, fontWeight: '700' }} selectable>{Object.entries(calcOut).map(([k, v]: any) => `${k}: ${typeof v === 'number' ? fmt(v, 4) : v}`).join('\n')}</Text>}
            </Card>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
