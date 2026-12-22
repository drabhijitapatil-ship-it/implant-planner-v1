/**
 * Systematic review — meta-analysis. Every setting is visible and changeable: effect measure, model,
 * τ² estimator, CI method (Wald / HKSJ), prediction interval, time bins, clustering (ICC), subgroups,
 * meta-regression and sensitivity analyses. Results: forest + funnel plots, heterogeneity, R script.
 */
import { THEME } from '@/constants/theme';
import React, { useCallback, useState } from 'react';
import { View, Text, ScrollView, Alert, Switch, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import api from '../../../../utils/api';
import { Card, Empty, Field, Loading, PillSelect, PrimaryButton, ScreenHeader, SectionTitle, errText, u, RC } from '../../../../components/research/ResearchUI';
import { Row, SmallBtn, SvgView, can, copy, fmt, openAuthed } from '../../../../components/research/ReviewUI';
import { notify } from '../../../../utils/toast';
import { Ionicons } from '@expo/vector-icons';

const MEASURES_BY_TYPE: Record<string, string[]> = {
  continuous: ['MD', 'SMD', 'MD_PAIRED', 'MN', 'GEN'], binary: ['RR', 'OR', 'RD', 'GEN_RATIO'], proportion: ['PLO', 'PFT', 'PR'], rate: ['IRLN'], time_to_event: ['GEN_RATIO'],
};

export default function Analysis() {
  const { rid } = useLocalSearchParams<{ rid: string }>();
  const [rv, setRv] = useState<any>(null);
  const [cat, setCat] = useState<any>(null);
  const [list, setList] = useState<any[]>([]);
  const [cur, setCur] = useState<any>(null);
  const [cfg, setCfg] = useState<any>(null);
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [a, b, c] = await Promise.all([api.get(`/research/reviews/${rid}`), api.get('/research/reviews/meta/catalogue'), api.get(`/research/reviews/${rid}/analyses`)]);
      setRv(a.data); setCat(b.data); setList(c.data);
    } catch (e) { notify('Error', errText(e)); }
  }, [rid]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  if (!rv || !cat) return <Loading />;
  const roles = rv.my_roles || [];
  const outcomes = rv.protocol?.outcomes || [];
  const fields = rv.extraction_form?.fields || [];
  const editable = can(roles, 'analyse');

  const newCfg = () => {
    const o = outcomes.find((x: any) => x.primary) || outcomes[0];
    if (!o) { notify('No outcomes', 'Define outcomes in the protocol first.'); return; }
    setCur(null); setTitle(o.name);
    setCfg({ outcome_id: o.id, measure: (MEASURES_BY_TYPE[o.type] || ['MD'])[0], model: 'random', tau2_method: 'REML', ci_method: 'hksj', pi_method: 't', cc: 0.5,
      bin_min_months: null, bin_max_months: null, icc: null, subgroup_field: null, moderators: [], sensitivity_exclude_high_rob: false, include_implanr: true });
  };
  const open = async (id: string) => {
    try { const r = await api.get(`/research/reviews/${rid}/analyses/${id}`); setCur(r.data); setCfg(r.data.config); setTitle(r.data.title); } catch (e) { notify('Error', errText(e)); }
  };
  const run = async () => {
    setBusy(true);
    try {
      const r = cur ? await api.put(`/research/reviews/${rid}/analyses/${cur.id}`, { title, config: cfg }) : await api.post(`/research/reviews/${rid}/analyses`, { title, config: cfg });
      setCur(r.data); setCfg(r.data.config); load();
    } catch (e) { notify('Analysis', errText(e)); } finally { setBusy(false); }
  };
  const remove = () => Alert.alert('Delete this analysis?', '', [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: async () => {
    try { await api.delete(`/research/reviews/${rid}/analyses/${cur.id}`); setCur(null); setCfg(null); load(); } catch (e) { notify('Error', errText(e)); }
  } }]);

  const outcome = cfg ? outcomes.find((o: any) => o.id === cfg.outcome_id) : null;
  const res = cur?.result;
  const d = cur?.display;
  const setC = (patch: any) => setCfg((c: any) => ({ ...c, ...patch }));
  const numOrNull = (v: string) => (v === '' ? null : Number(v));

  return (
    <SafeAreaView style={u.container} edges={['bottom']}>
      <ScreenHeader title="Meta-analysis" subtitle="Cochrane defaults: REML τ², HKSJ CI, t-based prediction interval" testID="sr-ma-title" />
      <ScrollView contentContainerStyle={{ paddingBottom: 120 }} keyboardShouldPersistTaps="handled">
        <Card>
          <SectionTitle title="Analyses" icon="stats-chart-outline" right={editable ? <SmallBtn label="New" icon="add" onPress={newCfg} testID="sr-ma-new" /> : undefined} />
          {list.length === 0 && <Text style={u.kv}>No analyses yet.</Text>}
          {list.map(a => (
            <SmallBtn key={a.id} label={`${a.title} · k=${a.k}${a.estimate !== null ? ` · ${fmt(a.estimate)}` : ''}`} color={cur?.id === a.id ? RC.green : RC.primary} onPress={() => open(a.id)} />
          ))}
        </Card>

        {cfg && (
          <Card testID="sr-ma-config">
            <SectionTitle title="Settings" icon="options-outline" />
            <Field label="Title" value={title} onChangeText={setTitle} editable={editable} />
            <Text style={u.label}>Outcome</Text>
            <PillSelect options={outcomes.map((o: any) => ({ key: o.id, label: o.name }))} value={cfg.outcome_id} onChange={v => setC({ outcome_id: v })} />
            <Text style={[u.label, { marginTop: 10 }]}>Effect measure</Text>
            <PillSelect options={(MEASURES_BY_TYPE[outcome?.type] || Object.keys(cat.measures)).map((m: string) => ({ key: m, label: cat.measures[m].label }))} value={cfg.measure} onChange={v => setC({ measure: v })} testID="sr-ma-measure" />
            <Text style={[u.label, { marginTop: 10 }]}>Model</Text>
            <PillSelect options={[{ key: 'random', label: 'Random effects' }, { key: 'common', label: 'Common effect' }]} value={cfg.model} onChange={v => setC({ model: v })} />
            {cfg.model === 'random' && (
              <>
                <Text style={[u.label, { marginTop: 10 }]}>τ² estimator</Text>
                <PillSelect options={cat.tau2_methods.map((m: string) => ({ key: m, label: m === 'REML' ? 'REML (default)' : m === 'DL' ? 'DerSimonian–Laird' : m === 'PM' ? 'Paule–Mandel' : m === 'HE' ? 'Hedges' : 'ML' }))} value={cfg.tau2_method} onChange={v => setC({ tau2_method: v })} />
                <Text style={[u.label, { marginTop: 10 }]}>Confidence interval</Text>
                <PillSelect options={[{ key: 'hksj', label: 'HKSJ (recommended when τ² > 0)' }, { key: 'wald', label: 'Wald (z)' }]} value={cfg.ci_method} onChange={v => setC({ ci_method: v })} testID="sr-ma-ci" />
                <Text style={[u.label, { marginTop: 10 }]}>Prediction interval</Text>
                <PillSelect options={[{ key: 't', label: 't (k−2 df)' }, { key: 'normal', label: 'Normal' }]} value={cfg.pi_method} onChange={v => setC({ pi_method: v })} />
              </>
            )}
            <Text style={[u.label, { marginTop: 10 }]}>Time bin (months)</Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}><Field label="From" value={cfg.bin_min_months === null ? '' : String(cfg.bin_min_months)} onChangeText={v => setC({ bin_min_months: numOrNull(v) })} keyboardType="decimal-pad" /></View>
              <View style={{ flex: 1 }}><Field label="To" value={cfg.bin_max_months === null ? '' : String(cfg.bin_max_months)} onChangeText={v => setC({ bin_max_months: numOrNull(v) })} keyboardType="decimal-pad" /></View>
            </View>
            <Field label="ICC for implants clustered in patients (blank = no adjustment)" value={cfg.icc === null ? '' : String(cfg.icc)} onChangeText={v => setC({ icc: numOrNull(v) })} keyboardType="decimal-pad" hint="Applies a design effect 1 + (m − 1)·ICC to studies analysed per implant; m = implants per patient." />
            {['RR', 'OR', 'PLO', 'IRLN'].includes(cfg.measure) && <Field label="Continuity correction for zero cells" value={String(cfg.cc)} onChangeText={v => setC({ cc: Number(v) || 0.5 })} keyboardType="decimal-pad" />}
            <Text style={[u.label, { marginTop: 4 }]}>Subgroup analysis</Text>
            <PillSelect options={[{ key: '', label: 'None' }, { key: '_source', label: 'Published vs Implanr data' }, ...fields.map((f: any) => ({ key: f.key, label: f.label }))]} value={cfg.subgroup_field || ''} onChange={v => setC({ subgroup_field: v || null })} />
            <Text style={[u.label, { marginTop: 10 }]}>Meta-regression moderators (numeric or categorical fields)</Text>
            <PillSelect options={fields.map((f: any) => ({ key: f.key, label: `${f.label}${cfg.moderators.includes(f.key) ? ' (selected)' : ''}` }))} value={null}
              onChange={v => setC({ moderators: cfg.moderators.includes(v) ? cfg.moderators.filter((x: string) => x !== v) : [...cfg.moderators, v].slice(0, 3) })} />
            <View style={[u.row, { marginTop: 10 }]}>
              <Text style={{ flex: 1, color: RC.text }}>Sensitivity: exclude high risk-of-bias studies</Text>
              <Switch value={!!cfg.sensitivity_exclude_high_rob} onValueChange={v => setC({ sensitivity_exclude_high_rob: v })} />
            </View>
            <View style={[u.row, { marginTop: 10 }]}>
              <Text style={{ flex: 1, color: RC.text }}>Include pooled Implanr institutional data</Text>
              <Switch value={cfg.include_implanr !== false} onValueChange={v => setC({ include_implanr: v })} />
            </View>
            {editable && (
              <View style={{ gap: 8, marginTop: 12 }}>
                <PrimaryButton label={cur ? 'Re-run with these settings' : 'Run analysis'} icon="play-outline" onPress={run} loading={busy} testID="sr-ma-run" />
                {cur && <PrimaryButton label="Delete analysis" variant="ghost" onPress={remove} />}
              </View>
            )}
          </Card>
        )}

        {cur && !res && <Card><Empty icon="alert-circle-outline" title="Nothing to pool" body={cur.error || 'No study has usable data for this outcome and time bin.'} /></Card>}
        {cur && res && (
          <>
            <Card testID="sr-ma-result">
              <SectionTitle title="Result" icon="pulse-outline" />
              <Text style={{ fontSize: 18, fontWeight: '800', color: RC.text }}>{cat.measures[cur.config.measure].label.split(' (')[0]}: {fmt(d.estimate)} (95% CI {fmt(d.ci[0])} to {fmt(d.ci[1])})</Text>
              <Row label="Studies (k)" value={res.k} />
              <Row label={`${res.stat_name} · p`} value={`${fmt(res.stat)} · ${res.p < 0.001 ? '< 0.001' : fmt(res.p, 3)}`} />
              <Row label="CI method" value={res.ci_method} />
              {res.tau2_method && <Row label="τ² (95% CI)" value={`${fmt(res.tau2, 4)}${res.tau2_ci ? ` (${fmt(res.tau2_ci[0], 4)} to ${fmt(res.tau2_ci[1], 4)})` : ''} · ${res.tau2_method}`} />}
              <Row label="I² / H²" value={`${fmt(res.I2, 1)}% / ${fmt(res.H2)}${res.I2_from_Q !== undefined ? ` (Q-based I² ${fmt(res.I2_from_Q, 1)}%)` : ''}`} />
              <Row label="Q (df, p)" value={`${fmt(res.Q)} (${res.Q_df}, ${res.Q_p === null ? '—' : fmt(res.Q_p, 3)})`} />
              {d.pi && <Row label="Prediction interval" value={`${fmt(d.pi[0])} to ${fmt(d.pi[1])} (${res.pi_method})`} />}
              {cur.warnings.map((w: string, i: number) => <Text key={i} style={[u.kv, { color: RC.amber, marginTop: 4 }]}><Ionicons name="warning" size={13} color={RC.amber} /> {w}</Text>)}
              {cur.excluded.length > 0 && <Text style={[u.kv, { marginTop: 6 }]}>Not in this analysis: {cur.excluded.map((e: any) => `${e.label} (${e.reason})`).join('; ')}</Text>}
            </Card>
            <Card>
              <SectionTitle title="Forest plot" icon="git-commit-outline" right={<SmallBtn label="PNG" icon="download-outline" onPress={() => openAuthed(`/research/reviews/${rid}/analyses/${cur.id}/forest.png`)} />} />
              <SvgView xml={cur.forest_svg} testID="sr-forest" />
              <Text style={u.hint}>Squares: study estimates sized by weight · diamond: pooled estimate · dashed line: prediction interval · * unpublished Implanr data</Text>
              {cur.studies.map((s: any) => s.notes ? <Text key={s.study_id} style={u.kv}>{s.label}: {s.notes}</Text> : null)}
            </Card>
            {(cur.without_implanr || cur.without_high_rob || cur.subgroup || cur.metareg || cur.leave_one_out) && (
              <Card>
                <SectionTitle title="Sensitivity, subgroups, meta-regression" icon="layers-outline" />
                {cur.without_implanr && <Row label="Without Implanr data" value={`${fmt(cur.without_implanr.estimate)} (${fmt(cur.without_implanr.ci[0])} to ${fmt(cur.without_implanr.ci[1])}), k=${cur.without_implanr.k}`} />}
                {cur.without_high_rob && <Row label="Without high-RoB studies" value={`${fmt(cur.without_high_rob.estimate)} (${fmt(cur.without_high_rob.ci[0])} to ${fmt(cur.without_high_rob.ci[1])}), k=${cur.without_high_rob.k}`} />}
                {cur.subgroup && Object.entries(cur.subgroup.subgroups).map(([g, r]: any) => <Row key={g} label={`Subgroup: ${g}`} value={`${fmt(r.estimate)} (${fmt(r.ci[0])} to ${fmt(r.ci[1])}), k=${r.k}, I² ${fmt(r.I2, 0)}%`} />)}
                {cur.subgroup?.Q_between !== null && cur.subgroup?.Q_between !== undefined && <Row label="Test for subgroup differences" value={`Q = ${fmt(cur.subgroup.Q_between)}, df ${cur.subgroup.df}, p = ${fmt(cur.subgroup.p, 3)}`} />}
                {cur.metareg?.error && <Text style={[u.kv, { color: RC.amber }]}>Meta-regression: {cur.metareg.error}</Text>}
                {cur.metareg?.coefficients?.map((c: any) => <Row key={c.name} label={c.name} value={`${fmt(c.estimate, 3)} (${fmt(c.ci[0], 3)} to ${fmt(c.ci[1], 3)}), p = ${fmt(c.p, 3)}`} />)}
                {cur.metareg?.coefficients && <Row label="R² · residual τ²" value={`${fmt(cur.metareg.R2, 1)}% · ${fmt(cur.metareg.tau2, 4)}`} />}
                {cur.leave_one_out?.map((l: any) => <Row key={l.omitted} label={`Without ${l.omitted}`} value={`${fmt(l.estimate)} (${fmt(l.ci[0])} to ${fmt(l.ci[1])})`} />)}
              </Card>
            )}
            {cur.funnel_svg && (
              <Card>
                <SectionTitle title="Funnel plot & Egger's test" icon="triangle-outline" />
                <SvgView xml={cur.funnel_svg} />
                {cur.egger?.available && <Text style={u.kv}>Egger intercept {fmt(cur.egger.intercept)} (p = {fmt(cur.egger.p, 3)}). {cur.egger.note}</Text>}
              </Card>
            )}
            <Card>
              <SectionTitle title="Reproduce in R (metafor)" icon="code-slash-outline" right={<SmallBtn label="Copy" icon="copy-outline" onPress={() => copy(cur.r_script, 'R script copied')} />} />
              <Text selectable style={{ fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace', fontSize: 12, color: RC.text, backgroundColor: THEME.colors.background, padding: 8, borderRadius: 8 }}>{cur.r_script}</Text>
            </Card>
            {(cur.history || []).length > 0 && (
              <Card>
                <SectionTitle title="Earlier runs" icon="time-outline" />
                {cur.history.slice().reverse().map((h: any, i: number) => <Text key={i} style={u.kv}>{String(h.run_at).slice(0, 16)} · {h.config.measure} {h.config.model} {h.config.tau2_method} {h.config.ci_method} → {fmt(h.estimate)}</Text>)}
              </Card>
            )}
          </>
        )}
        {!cfg && list.length === 0 && <Empty icon="stats-chart-outline" title="Start an analysis" body="Extraction consensus must exist for the studies you want to pool." />}
      </ScrollView>
    </SafeAreaView>
  );
}
