/**
 * Systematic review — protocol & eligibility assistant (PRISMA-P / PICOS).
 * The assistant drafts criteria from the question and flags mismatches; the user decides.
 */
import { THEME } from '@/constants/theme';
import React, { useEffect, useState } from 'react';
import { View, Text, ScrollView, Alert, KeyboardAvoidingView, Platform, TextInput, Switch } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams } from 'expo-router';
import api from '../../../../utils/api';
import { Card, Field, Loading, PillSelect, PrimaryButton, ScreenHeader, SectionTitle, errText, u, RC, Chip } from '../../../../components/research/ResearchUI';
import { CheckList, SmallBtn, can } from '../../../../components/research/ReviewUI';
import { notify } from '../../../../utils/toast';

const OUT_TYPES = [{ key: 'continuous', label: 'Continuous' }, { key: 'binary', label: 'Binary' }, { key: 'proportion', label: 'Proportion' }, { key: 'rate', label: 'Rate' }, { key: 'time_to_event', label: 'Time to event' }];
let tmp = 0;
const tid = () => `n${Date.now().toString(36)}${(tmp++).toString(36)}`;

export default function ProtocolScreen() {
  const { rid } = useLocalSearchParams<{ rid: string }>();
  const [rv, setRv] = useState<any>(null);
  const [p, setP] = useState<any>(null);
  const [cat, setCat] = useState<any>(null);
  const [checks, setChecks] = useState<any[]>([]);
  const [saving, setSaving] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [draft, setDraft] = useState<any>(null);
  const [newCrit, setNewCrit] = useState<Record<string, string>>({});
  const [deviation, setDeviation] = useState('');
  const [guideComment, setGuideComment] = useState('');

  const load = async () => {
    try {
      const [a, c] = await Promise.all([api.get(`/research/reviews/${rid}`), api.get('/research/reviews/meta/catalogue')]);
      setRv(a.data); setP(JSON.parse(JSON.stringify(a.data.protocol))); setChecks(a.data.checks || []); setCat(c.data);
    } catch (e) { notify('Error', errText(e)); }
  };
  useEffect(() => { load(); }, [rid]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!rv || !p || !cat) return <Loading />;
  const roles: string[] = rv.my_roles || [];
  const editable = can(roles, 'manage');
  const locked = !!rv.protocol_locked_at;
  const elements: string[] = cat.frameworks[p.framework] || Object.keys(p.elements);
  const set = (patch: any) => setP((x: any) => ({ ...x, ...patch }));
  const setEl = (el: string, patch: any) => setP((x: any) => ({ ...x, elements: { ...x.elements, [el]: { ...(x.elements[el] || { include: [], exclude: [], notes: '' }), ...patch } } }));

  const save = async () => {
    if (locked && !deviation.trim()) { notify('Protocol is locked', 'Write the reason for this change below; it is reported as a deviation from the protocol.'); return; }
    setSaving(true);
    try {
      const r = await api.put(`/research/reviews/${rid}`, { protocol: p, deviation_reason: deviation || undefined });
      setRv(r.data); setP(JSON.parse(JSON.stringify(r.data.protocol))); setChecks(r.data.checks || []); setDeviation('');
    } catch (e) { notify('Could not save', errText(e)); } finally { setSaving(false); }
  };
  const suggest = async (useAi: boolean) => {
    setSuggesting(true);
    try { const r = await api.post(`/research/reviews/${rid}/protocol/suggest`, { question: p.question, use_ai: useAi }); setDraft(r.data); }
    catch (e) { notify('Assistant', errText(e)); } finally { setSuggesting(false); }
  };
  const applyDraft = (mode: 'replace' | 'merge') => {
    const d = draft.draft;
    if (mode === 'replace') set({ elements: d.elements, outcomes: d.outcomes.length ? d.outcomes : p.outcomes, min_follow_up_months: d.min_follow_up_months ?? p.min_follow_up_months });
    else {
      const els = { ...p.elements };
      Object.keys(d.elements).forEach(k => {
        const cur = els[k] || { include: [], exclude: [], notes: '' };
        const have = new Set([...cur.include, ...cur.exclude].map((c: any) => c.text.toLowerCase()));
        els[k] = { ...cur, include: [...cur.include, ...d.elements[k].include.filter((c: any) => !have.has(c.text.toLowerCase()))],
          exclude: [...cur.exclude, ...d.elements[k].exclude.filter((c: any) => !have.has(c.text.toLowerCase()))] };
      });
      set({ elements: els, outcomes: p.outcomes.length ? p.outcomes : d.outcomes });
    }
    setDraft(null);
  };
  const addCrit = (el: string, kind: 'include' | 'exclude') => {
    const text = (newCrit[`${el}-${kind}`] || '').trim();
    if (!text) return;
    setEl(el, { [kind]: [...(p.elements[el]?.[kind] || []), { id: tid(), text, kind, element: el, origin: 'user' }] });
    setNewCrit(n => ({ ...n, [`${el}-${kind}`]: '' }));
  };
  const removeCrit = (el: string, kind: 'include' | 'exclude', id: string) => setEl(el, { [kind]: p.elements[el][kind].filter((c: any) => c.id !== id) });
  const setOutcome = (i: number, patch: any) => set({ outcomes: p.outcomes.map((o: any, j: number) => (j === i ? { ...o, ...patch } : o)) });
  const togglePlanned = (s: string) => set({ planned_sources: p.planned_sources.includes(s) ? p.planned_sources.filter((x: string) => x !== s) : [...p.planned_sources, s] });

  const lock = () => Alert.alert('Lock the protocol?', 'After locking, every change is recorded as a deviation from the protocol (PRISMA 2020 item 24c).', [
    { text: 'Cancel', style: 'cancel' }, { text: 'Lock', onPress: async () => {
      try { const r = await api.post(`/research/reviews/${rid}/protocol/lock`); setRv(r.data); setChecks(r.data.checks); } catch (e) { notify('Cannot lock yet', errText(e)); }
    } }]);
  const guideReview = async (approved: boolean) => {
    try { const r = await api.post(`/research/reviews/${rid}/protocol/approve`, { approved, comment: guideComment }); setRv(r.data); } catch (e) { notify('Error', errText(e)); }
  };
  const byEl = (el: string) => checks.filter(c => c.element === el);

  return (
    <SafeAreaView style={u.container} edges={['bottom']}>
      <ScreenHeader title="Protocol & eligibility" subtitle={locked ? 'Locked — changes need a deviation reason' : 'PICOS · PRISMA-P'} testID="sr-protocol-title" />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ paddingBottom: 120 }} keyboardShouldPersistTaps="handled">
          <Card>
            <SectionTitle title="Question" icon="help-circle-outline" />
            <Field label="Review question" value={p.question} onChangeText={v => set({ question: v })} multiline editable={editable} testID="sr-p-question" />
            {editable && (
              <View style={[u.row, { flexWrap: 'wrap' }]}>
                <SmallBtn label="Draft criteria (rules)" icon="construct-outline" onPress={() => suggest(false)} disabled={suggesting} testID="sr-suggest-rules" />
                <SmallBtn label="Draft with AI" icon="sparkles-outline" onPress={() => suggest(true)} disabled={suggesting} testID="sr-suggest-ai" />
              </View>
            )}
            {draft && (
              <View style={{ marginTop: 10, backgroundColor: RC.primarySoft, borderRadius: 10, padding: 10 }} testID="sr-draft">
                <Text style={u.strong}>Draft from the assistant ({draft.source})</Text>
                {Object.entries(draft.draft.elements).map(([el, e]: any) => (e.include.length || e.exclude.length) ? (
                  <Text key={el} style={[u.kv, { marginTop: 4 }]}>{cat.element_labels[el]}: {e.include.map((c: any) => c.text).join('; ')}{e.exclude.length ? ` · exclude: ${e.exclude.map((c: any) => c.text).join('; ')}` : ''}</Text>
                ) : null)}
                <View style={[u.row, { marginTop: 6 }]}>
                  <SmallBtn label="Add to mine" onPress={() => applyDraft('merge')} testID="sr-draft-merge" />
                  <SmallBtn label="Replace mine" onPress={() => applyDraft('replace')} color={RC.amber} testID="sr-draft-replace" />
                  <SmallBtn label="Discard" onPress={() => setDraft(null)} color={RC.sub} />
                </View>
              </View>
            )}
          </Card>

          <Card>
            <SectionTitle title="Assistant checks" icon="shield-checkmark-outline" right={<Chip label={`${checks.length}`} color={checks.some(c => c.severity === 'error') ? RC.red : RC.amber} bg={RC.greySoft} small />} />
            <CheckList checks={checks.filter(c => !c.element)} testID="sr-checks-general" />
            <Text style={u.hint}>Element-specific checks are shown under each element. Save to re-run the checks.</Text>
          </Card>

          {elements.map(el => {
            const e = p.elements[el] || { include: [], exclude: [], notes: '' };
            return (
              <Card key={el} testID={`sr-el-${el}`}>
                <SectionTitle title={cat.element_labels[el] || el} icon="list-outline" />
                {(['include', 'exclude'] as const).map(kind => (
                  <View key={kind} style={{ marginBottom: 8 }}>
                    <Text style={[u.label, { color: kind === 'include' ? RC.green : RC.red }]}>{kind === 'include' ? 'Include' : 'Exclude'}</Text>
                    {e[kind].map((c: any) => (
                      <View key={c.id} style={[u.row, { paddingVertical: 4 }]}>
                        <Ionicons name={kind === 'include' ? 'checkmark-circle-outline' : 'close-circle-outline'} size={16} color={kind === 'include' ? RC.green : RC.red} />
                        <Text style={{ flex: 1, marginLeft: 6, color: RC.text }}>{c.text}{c.origin !== 'user' ? <Text style={{ color: RC.muted }}>  · {c.origin}</Text> : null}</Text>
                        {editable && <TouchableOpacity accessibilityRole="button" accessibilityLabel="Delete" onPress={() => removeCrit(el, kind, c.id)} style={{ padding: 6 }}><Ionicons name="trash-outline" size={16} color={RC.muted} /></TouchableOpacity>}
                      </View>
                    ))}
                    {editable && (
                      <View style={[u.row, { marginTop: 4 }]}>
                        <TextInput accessibilityLabel={kind === 'include' ? 'Add inclusion criterion' : 'Add exclusion criterion'} style={[u.input, { flex: 1 }]} value={newCrit[`${el}-${kind}`] || ''} onChangeText={t => setNewCrit(n => ({ ...n, [`${el}-${kind}`]: t }))}
                          placeholder={kind === 'include' ? 'Add inclusion criterion' : 'Add exclusion criterion'} placeholderTextColor={RC.muted} onSubmitEditing={() => addCrit(el, kind)} testID={`sr-add-${el}-${kind}`} />
                        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Add" onPress={() => addCrit(el, kind)} style={{ padding: 10 }}><Ionicons name="add-circle" size={26} color={RC.primary} /></TouchableOpacity>
                      </View>
                    )}
                  </View>
                ))}
                <Field label="Notes / rationale" value={e.notes || ''} onChangeText={v => setEl(el, { notes: v })} multiline editable={editable} />
                <CheckList checks={byEl(el)} />
              </Card>
            );
          })}

          <Card>
            <SectionTitle title="Outcomes" icon="analytics-outline" right={editable ? <SmallBtn label="Add" icon="add" onPress={() => set({ outcomes: [...p.outcomes, { id: tid(), name: '', type: 'continuous', primary: !p.outcomes.length, unit: '', timepoint: '', reference_point: '', baseline: '', definition: '', mcid: null, direction: 'lower_better' }] })} testID="sr-add-outcome" /> : undefined} />
            {p.outcomes.map((o: any, i: number) => (
              <View key={o.id} style={{ borderTopWidth: i ? 1 : 0, borderTopColor: RC.border, paddingTop: i ? 10 : 0, marginBottom: 6 }} testID={`sr-outcome-${i}`}>
                <Field label="Outcome" value={o.name} onChangeText={v => setOutcome(i, { name: v })} editable={editable} placeholder="Marginal bone loss" />
                <PillSelect options={OUT_TYPES} value={o.type} onChange={v => editable && setOutcome(i, { type: v })} />
                <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                  <View style={{ flex: 1 }}><Field label="Unit" value={o.unit} onChangeText={v => setOutcome(i, { unit: v })} editable={editable} placeholder="mm" /></View>
                  <View style={{ flex: 2 }}><Field label="Time point" value={o.timepoint} onChangeText={v => setOutcome(i, { timepoint: v })} editable={editable} placeholder="12 months after loading" /></View>
                </View>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <View style={{ flex: 1 }}><Field label="Reference point" value={o.reference_point} onChangeText={v => setOutcome(i, { reference_point: v })} editable={editable} placeholder="Implant shoulder" /></View>
                  <View style={{ flex: 1 }}><Field label="Baseline" value={o.baseline} onChangeText={v => setOutcome(i, { baseline: v })} editable={editable} placeholder="Loading" /></View>
                </View>
                <Field label="Definition" value={o.definition} onChangeText={v => setOutcome(i, { definition: v })} editable={editable} placeholder="e.g. success criteria, case definition, device" />
                <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                  <View style={{ flex: 1 }}><Field label="MCID (optional)" value={o.mcid === null || o.mcid === undefined ? '' : String(o.mcid)} onChangeText={v => setOutcome(i, { mcid: v === '' ? null : Number(v) })} keyboardType="decimal-pad" editable={editable} /></View>
                  <View style={{ flex: 1, alignItems: 'center' }}><Text style={u.label}>Primary</Text><Switch value={!!o.primary} onValueChange={v => setOutcome(i, { primary: v })} disabled={!editable} /></View>
                </View>
                <PillSelect options={[{ key: 'lower_better', label: 'Lower is better' }, { key: 'higher_better', label: 'Higher is better' }]} value={o.direction} onChange={v => editable && setOutcome(i, { direction: v })} />
                {editable && <SmallBtn label="Remove outcome" color={RC.red} onPress={() => set({ outcomes: p.outcomes.filter((_: any, j: number) => j !== i) })} />}
              </View>
            ))}
            <CheckList checks={byEl('O')} />
          </Card>

          <Card>
            <SectionTitle title="Sources planned" icon="server-outline" />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {Object.entries(cat.sources).filter(([k]) => k !== 'other').map(([k, s]: any) => {
                const on = p.planned_sources.includes(k);
                return (
                  <TouchableOpacity accessibilityRole="button" key={k} onPress={() => editable && togglePlanned(k)} style={[u.pill, on && { backgroundColor: RC.primary, borderColor: RC.primary }]} testID={`sr-src-${k}`}>
                    <Text style={[u.pillTxt, on && { color: THEME.colors.textInverse }]}>{s.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </Card>

          <Card>
            <SectionTitle title="Limits & subgroups" icon="options-outline" />
            <Field label="Language limits (comma separated, blank = none)" value={(p.limits.languages || []).join(', ')} onChangeText={v => set({ limits: { ...p.limits, languages: v.split(',').map(x => x.trim()).filter(Boolean) } })} editable={editable} />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}><Field label="From year" value={p.limits.year_from ? String(p.limits.year_from) : ''} onChangeText={v => set({ limits: { ...p.limits, year_from: v ? Number(v) : null } })} keyboardType="number-pad" editable={editable} /></View>
              <View style={{ flex: 1 }}><Field label="To year" value={p.limits.year_to ? String(p.limits.year_to) : ''} onChangeText={v => set({ limits: { ...p.limits, year_to: v ? Number(v) : null } })} keyboardType="number-pad" editable={editable} /></View>
            </View>
            <Field label="Justification for limits" value={p.limits.justification || ''} onChangeText={v => set({ limits: { ...p.limits, justification: v } })} editable={editable} multiline />
            <Field label="Minimum follow-up (months)" value={p.min_follow_up_months === null || p.min_follow_up_months === undefined ? '' : String(p.min_follow_up_months)} onChangeText={v => set({ min_follow_up_months: v ? Number(v) : null })} keyboardType="number-pad" editable={editable} />
            <Field label="Planned subgroups (extraction field keys, comma separated)" value={(p.subgroups || []).map((s: any) => s.field).join(', ')} hint="e.g. loading_protocol, implant_system"
              onChangeText={v => set({ subgroups: v.split(',').map(x => x.trim()).filter(Boolean).map(f => ({ field: f, label: f.replace(/_/g, ' ') })) })} editable={editable} />
            <CheckList checks={byEl('L')} />
          </Card>

          <Card>
            <SectionTitle title="Registration & declarations" icon="ribbon-outline" />
            <PillSelect options={[{ key: 'PROSPERO', label: 'PROSPERO' }, { key: 'OSF', label: 'OSF' }, { key: 'INPLASY', label: 'INPLASY' }]} value={p.registration.registry} onChange={v => editable && set({ registration: { ...p.registration, registry: v } })} testID="sr-registry" />
            <Field label="Registration number" value={p.registration.id} onChangeText={v => set({ registration: { ...p.registration, id: v } })} editable={editable} placeholder="CRD42026…" testID="sr-reg-id" />
            <Field label="Or: reason it is not registered" value={p.registration.not_registered_reason} onChangeText={v => set({ registration: { ...p.registration, not_registered_reason: v } })} editable={editable} />
            <Field label="Review authors' conflicts of interest" value={p.coi_statement} onChangeText={v => set({ coi_statement: v })} editable={editable} multiline />
            <Field label="Funding of the review" value={p.funding_statement} onChangeText={v => set({ funding_statement: v })} editable={editable} multiline />
          </Card>

          {rv.is_dissertation && (
            <Card>
              <SectionTitle title="Guide approval" icon="school-outline" />
              <Text style={u.kv}>{rv.guide_approval ? `${rv.guide_approval.approved ? 'Approved' : 'Changes requested'} by ${rv.guide_approval.by} · ${String(rv.guide_approval.at).slice(0, 10)}${rv.guide_approval.comment ? ` — ${rv.guide_approval.comment}` : ''}` : 'Waiting for the guide'}</Text>
              {can(roles, 'approve') && (
                <>
                  <Field label="Comment" value={guideComment} onChangeText={setGuideComment} multiline />
                  <View style={u.row}>
                    <SmallBtn label="Approve protocol" icon="checkmark" color={RC.green} onPress={() => guideReview(true)} testID="sr-guide-approve" />
                    <SmallBtn label="Request changes" color={RC.amber} onPress={() => guideReview(false)} />
                  </View>
                </>
              )}
            </Card>
          )}

          {editable && (
            <View style={{ padding: 14, gap: 10 }}>
              {locked && <Field label="Reason for this change (deviation from protocol)" value={deviation} onChangeText={setDeviation} multiline testID="sr-deviation" />}
              <PrimaryButton label="Save protocol" onPress={save} loading={saving} testID="sr-p-save" />
              {!locked && <PrimaryButton label="Lock protocol" variant="outline" icon="lock-closed-outline" onPress={lock} testID="sr-p-lock" />}
            </View>
          )}
          {(rv.deviations || []).length > 0 && (
            <Card>
              <SectionTitle title="Deviations from the protocol" icon="git-compare-outline" />
              {rv.deviations.map((d: any, i: number) => <Text key={i} style={[u.kv, { marginBottom: 6 }]}>{String(d.at).slice(0, 10)} · {d.by}: {d.reason} ({(d.changes || []).join('; ')})</Text>)}
            </Card>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
