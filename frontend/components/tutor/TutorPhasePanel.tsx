/**
 * Implanr Tutor — one phase of one case (spec v2.1 §11): record, additional data,
 * commit-first decision form, rule check, tutor feedback with the hint ladder,
 * student feedback, and faculty review.
 */
import { THEME } from '@/constants/theme';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, TextInput, Switch, StyleSheet } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { Ionicons } from '@expo/vector-icons';
import { RC, Chip, Card, SectionTitle, Field, PillSelect, PrimaryButton, Empty, errText, u } from '../research/ResearchUI';
import { tutorApi, PhaseView, Session, Finding, AgentRun, RuleResult, SchemaField, STATUS_STYLE, SEVERITY_STYLE, fmtDate } from '../../utils/tutorApi';
import { notify } from '../../utils/toast';

type Props = { caseId: string; phase: number; onChanged?: () => void };

const show = (v: any) => (v === null || v === undefined || v === '' ? '—' : Array.isArray(v) ? v.join(', ') : typeof v === 'object' ? JSON.stringify(v) : String(v));

function KV({ k, v }: { k: string; v: any }) {
  return (
    <View style={s.kv}>
      <Text style={s.kvK}>{k}</Text>
      <Text style={s.kvV}>{show(v)}</Text>
    </View>
  );
}

function Cites({ ids }: { ids: string[] }) {
  if (!ids?.length) return null;
  return (
    <View style={s.wrap}>
      {ids.map(c => {
        const kb = c.startsWith('K-'), rule = /^P\d-R/.test(c), add = c.startsWith('ADD:');
        return <Chip key={c} label={c} small color={kb ? RC.green : rule ? RC.purple : add ? RC.amber : RC.primary}
          bg={kb ? RC.greenSoft : rule ? RC.purpleSoft : add ? RC.amberSoft : RC.primarySoft} />;
      })}
    </View>
  );
}

function RuleRow({ r }: { r: RuleResult }) {
  const st = STATUS_STYLE[r.status] || STATUS_STYLE.na;
  return (
    <View style={[s.rule, { borderLeftColor: st.color }]} testID={`rule-${r.rule_id}-${r.site || 'case'}`}>
      <View style={u.row}>
        <Ionicons name={st.icon} size={16} color={st.color} />
        <Text style={s.ruleName}>{r.rule_id} {r.name}{r.site ? ` · ${r.site}` : ''}</Text>
        <View style={{ flex: 1 }} />
        <Chip label={r.status === 'pass' ? 'Pass' : `${st.label}${r.severity !== 'none' ? ' · ' + r.severity : ''}`} color={st.color} bg={st.bg} small />
      </View>
      <Text style={s.ruleVal}>{r.value}</Text>
      <Text style={s.ruleDetail}>{r.detail}</Text>
      <View style={[s.wrap, { marginTop: 4 }]}>
        {r.sources.map(x => <Text key={x} style={[s.src, x === 'DEPT' && s.dept]}>{x === 'DEPT' ? 'DEPT (department default)' : x}</Text>)}
      </View>
    </View>
  );
}

export default function TutorPhasePanel({ caseId, phase, onChanged }: Props) {
  const [v, setV] = useState<PhaseView | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const [dec, setDec] = useState<any>({ sites: {} });
  const [rationale, setRationale] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [item, setItem] = useState<any>({ label: '', value: '', key: '', unit: '', site: '', note: '' });
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [rv, setRv] = useState<any>({});

  const load = useCallback(async () => {
    try {
      const data = await tutorApi.phase(caseId, phase);
      setV(data);
      setErr('');
      const last = data.session?.decisions?.slice(-1)[0];
      setDec(last ? JSON.parse(JSON.stringify(last.decision)) : JSON.parse(JSON.stringify(data.defaults || { sites: {} })));
      setRationale(last?.rationale || '');
      const r = data.session?.review || {};
      setRv({ allowed_hint_level: data.session?.allowed_hint_level, unlock_answers: data.session?.unlock_answers,
        safety: r.grades?.safety, rationale: r.grades?.rationale, comment: r.comment || '', override_reason: r.override_reason || '' });
    } catch (e) { setErr(errText(e)); }
  }, [caseId, phase]);
  useEffect(() => { setV(null); load(); }, [load]);

  const sess: Session | null = v?.session || null;
  const latestRun: AgentRun | undefined = sess?.agent_runs?.slice(-1)[0];
  const latestVersion = sess?.decisions?.length || 0;
  const alreadyAsked = !!sess?.agent_runs?.some(r => r.for_version === latestVersion && !r.error);
  const rules = sess?.rule_runs?.slice(-1)[0];
  const firstRules = sess && sess.rule_runs.length > 1 ? sess.rule_runs[0] : null;
  const fac = !!v?.can.review;
  const crit = useMemo(() => (rules?.results || []).filter(r => r.severity === 'critical' && (r.status === 'fail' || r.status === 'missing_data')), [rules]);

  const run = async (label: string, fn: () => Promise<any>, after?: (x: any) => void) => {
    setBusy(label);
    try { const x = await fn(); after?.(x); await load(); onChanged?.(); }
    catch (e) { notify('Implanr Tutor', errText(e)); }
    finally { setBusy(''); }
  };

  if (err) return <Card><Text style={s.err}>{err}</Text></Card>;
  if (!v) return <Card><Text style={u.hint}>Loading…</Text></Card>;

  const setField = (f: SchemaField, site: string | null, val: any) => {
    setDec((d: any) => {
      const n = { ...d, sites: { ...(d.sites || {}) } };
      if (site) n.sites[site] = { ...(n.sites[site] || {}), [f.key]: val };
      else n[f.key] = val;
      return n;
    });
  };

  const renderField = (f: SchemaField, site: string | null) => {
    if (f.show_if && Object.entries(f.show_if).some(([k, val]) => dec[k] !== val)) return null;
    const val = site ? dec.sites?.[site]?.[f.key] : dec[f.key];
    const editable = v.can.commit;
    if (f.type === 'select') {
      return (
        <View key={`${site}-${f.key}`} style={{ marginBottom: 12 }}>
          <Text style={u.label}>{f.label}</Text>
          {editable
            ? <PillSelect options={(f.options || []).map(([key, label]) => ({ key, label }))} value={val} onChange={x => setField(f, site, x)} testID={`f-${site || 'case'}-${f.key}`} />
            : <Text style={s.kvV}>{(f.options || []).find(o => o[0] === val)?.[1] || '—'}</Text>}
        </View>
      );
    }
    return <Field key={`${site}-${f.key}`} label={f.label} value={val === null || val === undefined ? '' : String(val)} editable={editable}
      keyboardType={f.type === 'number' ? 'decimal-pad' : undefined} onChangeText={t => setField(f, site, t)} testID={`f-${site || 'case'}-${f.key}`} />;
  };

  const caseFields = v.schema.filter(f => f.scope === 'case');
  const siteFields = v.schema.filter(f => f.scope === 'site');
  const rec = v.record || {};

  const FindingCard = ({ f, runId }: { f: Finding; runId: string }) => {
    const key = `${runId}:${f.id}`;
    const sev = SEVERITY_STYLE[f.severity] || SEVERITY_STYLE.minor;
    const mine = sess?.student_feedback?.[key];
    const verdict = sess?.faculty_verdicts?.[key];
    return (
      <View style={[s.finding, { borderLeftColor: sev.color }]} testID={`finding-${f.id}`}>
        <View style={u.row}>
          <Chip label={sev.label} color={sev.color} bg={sev.bg} small />
          {!!f.site && <Text style={s.site}> {f.site}</Text>}
          <Text style={s.fTopic} numberOfLines={2}> {f.topic}</Text>
          {f.system && <Chip label="Rule check" small color={RC.sub} bg={RC.greySoft} />}
        </View>
        <Text style={s.q}>{f.question}</Text>
        {f.read ? <View style={s.hint}><Text style={s.hintH}>Where to read</Text><Text style={s.hintT}>{f.read}</Text></View> : null}
        {f.answer ? <View style={[s.hint, { backgroundColor: THEME.colors.successLight }]}><Text style={s.hintH}>Worked answer</Text><Text style={s.hintT}>{f.answer}</Text></View> : null}
        {!fac && (
          <View style={[s.wrap, { marginTop: 8 }]}>
            {!f.read && <PrimaryButton label={f.level2_allowed ? 'Show where to read' : 'Where to read (locked)'} variant="outline" icon="book-outline"
              disabled={!f.level2_allowed || !!busy} onPress={() => run('reveal', () => tutorApi.reveal(caseId, phase, runId, f.id, 2))} testID={`reveal2-${f.id}`} />}
            {!f.answer && <PrimaryButton label={f.level3_allowed ? 'Show worked answer' : 'Worked answer (locked)'} variant="ghost" icon="key-outline"
              disabled={!f.level3_allowed || !!busy} onPress={() => run('reveal', () => tutorApi.reveal(caseId, phase, runId, f.id, 3))} testID={`reveal3-${f.id}`} />}
          </View>
        )}
        <Cites ids={f.citations} />
        {!fac && v.can.commit !== undefined && (
          <View style={{ marginTop: 8 }}>
            <View style={u.row}>
              {(['helpful', 'disagree'] as const).map(x => (
                <TouchableOpacity accessibilityRole="button" key={x} style={[s.fb, mine?.v === x && s.fbOn]} onPress={() => run('fb', () => tutorApi.feedback(caseId, phase, runId, f.id, x, notes[key] ?? mine?.note ?? ''))} testID={`fb-${x}-${f.id}`}>
                  <Text style={[s.fbTxt, mine?.v === x && { color: THEME.colors.textInverse }]}>{x === 'helpful' ? 'Helpful' : 'I disagree'}</Text>
                </TouchableOpacity>
              ))}
            </View>
            {(mine?.v === 'disagree' || notes[key]) && (
              <TextInput accessibilityLabel="Why? (helps the tutor learn)" style={[u.input, { marginTop: 6 }]} placeholder="Why? (helps the tutor learn)" value={notes[key] ?? mine?.note ?? ''}
                onChangeText={t => setNotes(n => ({ ...n, [key]: t }))} onBlur={() => notes[key] !== undefined && tutorApi.feedback(caseId, phase, runId, f.id, mine?.v || 'disagree', notes[key]).then(load)} />
            )}
          </View>
        )}
        {fac && (
          <View style={{ marginTop: 8 }}>
            {mine && <Text style={s.small}>Student: {mine.v === 'helpful' ? 'Helpful' : 'Disagrees'}{mine.note ? ` — “${mine.note}”` : ''}</Text>}
            <View style={u.row}>
              {(['agree', 'disagree'] as const).map(x => (
                <TouchableOpacity accessibilityRole="button" key={x} style={[s.fb, verdict?.v === x && s.fbOn]} onPress={() => run('fb', () => tutorApi.feedback(caseId, phase, runId, f.id, x, notes[key] ?? verdict?.note ?? ''))} testID={`verdict-${x}-${f.id}`}>
                  <Text style={[s.fbTxt, verdict?.v === x && { color: THEME.colors.textInverse }]}>{x === 'agree' ? 'Agree' : 'Disagree'}</Text>
                </TouchableOpacity>
              ))}
            </View>
            {verdict?.v === 'disagree' && (
              <TextInput accessibilityLabel="What is the correct teaching point?" style={[u.input, { marginTop: 6 }]} placeholder="What is the correct teaching point?" value={notes[key] ?? verdict?.note ?? ''}
                onChangeText={t => setNotes(n => ({ ...n, [key]: t }))} onBlur={() => notes[key] !== undefined && tutorApi.feedback(caseId, phase, runId, f.id, 'disagree', notes[key]).then(load)} />
            )}
          </View>
        )}
      </View>
    );
  };

  return (
    <View>
      {/* Objectives */}
      <Card>
        <SectionTitle title={`Phase ${phase} · ${v.name}`} icon="school-outline" right={<Text style={s.small}>Rulebook {v.rulebook_version}</Text>} />
        {v.objectives.map(o => <Text key={o} style={s.bullet}>• {o}</Text>)}
      </Card>

      {/* Record */}
      <Card>
        <SectionTitle title="Record (up to this phase)" icon="document-text-outline" />
        <KV k="Patient" v={`${rec.patient?.age || '—'} y, ${rec.patient?.sex || '—'}`} />
        <KV k="Chief complaint" v={rec.chief_complaint} />
        <KV k="Procedure" v={rec.procedure_type} />
        <KV k="Medical" v={Object.entries(rec.medical || {}).map(([k, x]) => `${k}: ${x}`).join('; ')} />
        <KV k="Periodontal status" v={rec.periodontal_status} />
        <KV k="Planned loading" v={rec.loading_type_planned} />
        <KV k="CBCT on record" v={rec.cbct_on_record ? 'Yes' : 'No'} />
        {(rec.sites || []).map((st: any) => (
          <View key={st.fdi} style={s.siteBox}>
            <Text style={s.siteTitle}>{st.fdi} · {st.region}{st.esthetic_zone ? ' · esthetic zone' : ''}</Text>
            <KV k="Landmark" v={st.landmark} />
            <KV k="Planned implant" v={st.planned_implant ? `${st.planned_implant.brand || ''} ${st.planned_implant.system || ''} ${st.planned_implant.d ?? ''} × ${st.planned_implant.l ?? ''} mm` : '—'} />
            <KV k="Ridge width / height to landmark" v={`${show(st.ridge_width_mm)} / ${show(st.height_to_landmark_mm)} mm`} />
            <KV k="Mesiodistal / crown height space" v={`${show(st.mesiodistal_mm)} / ${show(st.crown_height_space_mm)} mm`} />
            <KV k="Keratinized mucosa / thickness" v={`${show(st.keratinized_mucosa)} / ${show(st.mucosal_thickness)}`} />
            <KV k="Site type / facial wall" v={`${show(st.site_type)} / ${st.facial_wall_intact === null || st.facial_wall_intact === undefined ? '—' : st.facial_wall_intact ? 'intact' : 'not intact'}`} />
            {st.surgery && <KV k="Surgery" v={`Placed ${show(st.surgery.placed?.system)} ${show(st.surgery.placed?.d)} × ${show(st.surgery.placed?.l)} · IT ${show(st.surgery.insertion_torque_ncm)} Ncm · ISQ ${show(st.surgery.isq)}`} />}
            {st.healing && <KV k="Healing" v={`${show(st.healing.weeks_since_placement)} weeks · ISQ ${show(st.healing.isq)} · protocol ${show(st.healing.recorded_protocol)}`} />}
            {st.prosthetic && <KV k="Manufacturer torque" v={st.prosthetic.manufacturer_torque?.text || 'Not in library'} />}
            {st.recall && <KV k="Recall" v={`${show(st.recall.followup_label)} · PD max ${show(st.recall.pd_max_mm)} · BOP ${show(st.recall.bop)} · baseline ${st.recall.baseline_available ? 'yes' : 'no'}`} />}
          </View>
        ))}
      </Card>

      {/* Additional data */}
      <Card>
        <SectionTitle title={`Additional data (${v.additional.length})`} icon="layers-outline"
          right={v.can.add_data ? <TouchableOpacity accessibilityRole="button" onPress={() => setAddOpen(o => !o)} testID="add-data-toggle"><Text style={s.link}>{addOpen ? 'Close' : 'Add'}</Text></TouchableOpacity> : undefined} />
        {v.additional.length === 0 && <Text style={u.hint}>No additional data for this phase.</Text>}
        {v.additional.slice(0, 60).map((a: any) => (
          <View key={a.id} style={s.addRow}>
            <Text style={s.addLabel}>{a.label}{a.site ? ` · ${a.site}` : ''}{a.key ? ' ◆' : ''}</Text>
            <Text style={s.addVal}>{a.value}{a.unit ? ` ${a.unit}` : ''}</Text>
            {a.manual && <TouchableOpacity accessibilityRole="button" accessibilityLabel="Delete" onPress={() => run('del', () => tutorApi.removeData(caseId, a.id))}><Ionicons name="trash-outline" size={16} color={RC.muted} /></TouchableOpacity>}
          </View>
        ))}
        <Text style={s.small}>◆ read by a rule (known key)</Text>
        {addOpen && (
          <View style={{ marginTop: 10 }}>
            <Text style={u.label}>Known key (optional)</Text>
            <PillSelect options={Object.entries(v.known_keys).filter(([, k]: any) => true).map(([key, k]: any) => ({ key, label: k.label }))}
              value={item.key} onChange={k => setItem((i: any) => ({ ...i, key: k, label: i.label || v.known_keys[k].label, unit: v.known_keys[k].unit || '' }))} testID="add-key" />
            <View style={{ height: 10 }} />
            <Field label="Label" value={item.label} onChangeText={t => setItem((i: any) => ({ ...i, label: t }))} testID="add-label" />
            <Field label="Value" value={item.value} onChangeText={t => setItem((i: any) => ({ ...i, value: t }))} testID="add-value" />
            <Field label="Unit" value={item.unit} onChangeText={t => setItem((i: any) => ({ ...i, unit: t }))} />
            {v.sites.length > 1 && (<><Text style={u.label}>Site (optional)</Text>
              <PillSelect options={[{ key: '', label: 'Whole case' }, ...v.sites.map(x => ({ key: x, label: x }))]} value={item.site} onChange={x => setItem((i: any) => ({ ...i, site: x }))} /></>)}
            <Field label="Note" value={item.note} onChangeText={t => setItem((i: any) => ({ ...i, note: t }))} />
            <PrimaryButton label="Add item" icon="add" loading={busy === 'add'} disabled={!item.label || !item.value}
              onPress={() => run('add', () => tutorApi.addData(caseId, phase, { ...item, key: item.key || null, site: item.site || null }), () => { setItem({ label: '', value: '', key: '', unit: '', site: '', note: '' }); setAddOpen(false); })} testID="add-submit" />
          </View>
        )}
      </Card>

      {/* Decision */}
      <Card>
        <SectionTitle title={latestVersion ? `Your decision · v${latestVersion}` : 'Your decision'} icon="create-outline"
          right={sess?.state ? <Chip label={sess.state} small color={RC.primary} bg={RC.primarySoft} /> : undefined} />
        {v.can.commit && <Text style={u.hint}>Prefilled from the case record. Change anything you would decide differently, write your reasoning, then commit. The tutor responds only after you commit.</Text>}
        <View style={{ height: 8 }} />
        {caseFields.map(f => renderField(f, null))}
        {siteFields.length > 0 && v.sites.map(site => (
          <View key={site} style={s.siteBox}>
            <Text style={s.siteTitle}>Site {site}</Text>
            {siteFields.map(f => renderField(f, site))}
          </View>
        ))}
        {v.can.commit ? (
          <>
            <Field label={`Rationale (${rationale.trim().length}/${v.min_rationale})`} value={rationale} onChangeText={setRationale} multiline
              placeholder="Why this plan? Cite the measurements and evidence you used." testID="rationale" />
            <PrimaryButton label={latestVersion ? `Commit v${latestVersion + 1}` : 'Commit my decision'} icon="lock-closed-outline"
              loading={busy === 'commit'} disabled={rationale.trim().length < v.min_rationale}
              onPress={() => run('commit', () => tutorApi.commit(caseId, phase, dec, rationale))} testID="commit" />
          </>
        ) : latestVersion ? <KV k="Rationale" v={sess?.decisions.slice(-1)[0].rationale} /> : <Text style={u.hint}>The student has not committed a decision yet.</Text>}
      </Card>

      {/* Rule check */}
      {sess?.rules_hidden && <Card><Text style={u.hint}>Rule results are hidden by your supervisor while the tutor is off.</Text></Card>}
      {rules && (
        <Card>
          <SectionTitle title={`Rule check · v${rules.version}`} icon="shield-checkmark-outline"
            right={<Text style={s.small}>{rules.summary.critical} critical · {rules.summary.major} major · {rules.summary.minor} minor</Text>} />
          {rules.results.filter(r => r.status !== 'na').sort((a, b) => (a.status === 'pass' ? 1 : 0) - (b.status === 'pass' ? 1 : 0)).map(r => <RuleRow key={`${r.rule_id}-${r.site}`} r={r} />)}
          {fac && firstRules && (
            <Text style={[s.small, { marginTop: 8 }]}>At v1: {firstRules.summary.critical} critical · {firstRules.summary.major} major · {firstRules.summary.minor} minor</Text>
          )}
        </Card>
      )}

      {/* Tutor */}
      <Card>
        <SectionTitle title="Tutor" icon="sparkles-outline" right={sess ? <Text style={s.small}>{sess.hints_used} hints used · level {sess.allowed_hint_level}{sess.unlock_answers ? ' · answers unlocked' : ''}</Text> : undefined} />
        {!v.setting.on ? (
          <Text style={u.hint} testID="tutor-off">Tutor mode is off for this case. Your decisions and rule checks are still recorded for your supervisor.</Text>
        ) : v.can.ask && latestVersion > 0 && !alreadyAsked ? (
          <PrimaryButton label={latestRun ? `Ask the tutor about v${latestVersion}` : 'Ask the tutor'} icon="chatbubbles-outline" loading={busy === 'ask'}
            onPress={() => run('ask', () => tutorApi.ask(caseId, phase))} testID="ask" />
        ) : !latestVersion ? <Text style={u.hint}>Commit a decision first; the tutor never shows feedback before you have decided.</Text> : null}
        {busy === 'ask' && <Text style={u.hint}>The tutor is reading the record, rules and evidence (about a minute)…</Text>}
        {latestRun?.error && <Text style={s.err}>{latestRun.error}</Text>}
        {latestRun && !latestRun.error && (
          <View style={{ marginTop: 8 }}>
            <Text style={s.small}>Feedback on v{latestRun.for_version} · {fmtDate(latestRun.at)}</Text>
            <Text style={s.summary}>{latestRun.summary}</Text>
            {(latestRun.findings || []).map(f => <FindingCard key={f.id} f={f} runId={latestRun.id} />)}
            {!!latestRun.strengths?.length && <><Text style={s.h}>What you did well</Text>{latestRun.strengths.map(x => <Text key={x} style={s.bullet}>• {x}</Text>)}</>}
            {!!latestRun.missing_data?.length && <><Text style={s.h}>Data to obtain</Text>{latestRun.missing_data.map(x => <Text key={x} style={s.bullet}>• {x}</Text>)}</>}
            {!!latestRun.additional_data_used?.length && <><Text style={s.h}>Additional data used</Text>{latestRun.additional_data_used.map(x => <Text key={x.label} style={s.bullet}>• {x.label}: {x.use}</Text>)}</>}
            {!!latestRun.viva?.length && <><Text style={s.h}>Viva questions</Text>{latestRun.viva.map(x => <Text key={x} style={s.bullet}>• {x}</Text>)}</>}
            {latestRun.citation_check && <Text style={[s.small, { marginTop: 8 }]}>Citation check: {latestRun.citation_check.removed} unsupported citation(s) removed, {latestRun.citation_check.withheld} finding(s) withheld, {latestRun.citation_check.system_findings} added from the rule check.</Text>}
            {fac && !!latestRun.faculty_note && <View style={[s.hint, { backgroundColor: THEME.colors.goldLight }]}><Text style={s.hintH}>Note for faculty</Text><Text style={s.hintT}>{latestRun.faculty_note}</Text></View>}
            {fac && !!latestRun.number_mismatches?.length && <Text style={s.err}>Numbers not found in any tool result: {latestRun.number_mismatches.map(m => `${m.number} (${m.finding})`).join(', ')}</Text>}
            {fac && <Text style={s.small}>{latestRun.tool_calls?.length || 0} tool calls · {latestRun.model_id} · prompt {latestRun.prompt_version}</Text>}
          </View>
        )}
      </Card>

      {/* Faculty review */}
      {fac && sess && sess.decisions.length > 0 && (
        <Card>
          <SectionTitle title="Faculty review" icon="ribbon-outline" />
          <Text style={u.label}>Allowed hint level</Text>
          <PillSelect options={[{ key: '1', label: '1 Question' }, { key: '2', label: '2 Where to read' }, { key: '3', label: '3 Worked answer' }]}
            value={String(rv.allowed_hint_level || 2)} onChange={x => setRv((r: any) => ({ ...r, allowed_hint_level: Number(x) }))} testID="hint-level" />
          <View style={[u.row, { marginTop: 10 }]}>
            <Switch value={!!rv.unlock_answers} onValueChange={x => setRv((r: any) => ({ ...r, unlock_answers: x }))} testID="unlock" />
            <Text style={s.kvV}>  Unlock worked answers for this phase</Text>
          </View>
          {(['safety', 'rationale'] as const).map(g => (
            <View key={g} style={{ marginTop: 10 }}>
              <Text style={u.label}>{g === 'safety' ? 'Decision safety' : 'Rationale quality'} (1–5)</Text>
              <PillSelect options={[1, 2, 3, 4, 5].map(n => ({ key: String(n), label: String(n) }))} value={rv[g] ? String(rv[g]) : null}
                onChange={x => setRv((r: any) => ({ ...r, [g]: Number(x) }))} testID={`grade-${g}`} />
            </View>
          ))}
          <View style={{ height: 10 }} />
          <Field label="Comment to the student" value={rv.comment} onChangeText={t => setRv((r: any) => ({ ...r, comment: t }))} multiline testID="review-comment" />
          {crit.length > 0 && <Field label={`Override reason (critical: ${crit.map(c => c.rule_id).join(', ')})`} value={rv.override_reason}
            onChangeText={t => setRv((r: any) => ({ ...r, override_reason: t }))} multiline hint="At least 20 characters to sign. Overrides go to the term rulebook review." testID="override" />}
          {(['save', 'return', 'sign'] as const).map(a => (
            <PrimaryButton key={a} style={{ marginTop: 8 }} label={a === 'save' ? 'Save' : a === 'return' ? 'Return to student' : 'Sign this phase'}
              variant={a === 'sign' ? 'primary' : 'outline'} icon={a === 'sign' ? 'checkmark-done-outline' : a === 'return' ? 'arrow-undo-outline' : 'save-outline'}
              loading={busy === a} disabled={sess.state === 'signed' && a !== 'save'}
              onPress={() => run(a, () => tutorApi.review(caseId, phase, {
                action: a, allowed_hint_level: rv.allowed_hint_level, unlock_answers: rv.unlock_answers,
                grades: { ...(rv.safety ? { safety: rv.safety } : {}), ...(rv.rationale ? { rationale: rv.rationale } : {}) },
                comment: rv.comment, override_reason: rv.override_reason || undefined,
              }))} testID={`review-${a}`} />
          ))}
          <Text style={[s.small, { marginTop: 8 }]}>Signing a tutor session never changes the case’s clinical phase, approval or fields.</Text>
          {!!sess.learn_note && <View style={[s.hint, { backgroundColor: RC.greenSoft }]}><Text style={s.hintT}>{sess.learn_note}</Text></View>}
          {sess.state === 'signed' && <PrimaryButton style={{ marginTop: 8 }} label="Run the knowledge curator again" variant="ghost" icon="bulb-outline" loading={busy === 'cur'}
            onPress={() => run('cur', () => tutorApi.curate(caseId, phase))} />}
        </Card>
      )}
      {!fac && sess?.review?.comment && <Card><SectionTitle title="Supervisor’s comment" icon="chatbox-ellipses-outline" /><Text style={s.kvV}>{sess.review.comment}</Text></Card>}
      {!sess && !v.can.commit && <Empty icon="hourglass-outline" title="Nothing yet" body="The student has not started this phase in the tutor." />}
      <View style={{ height: 60 }} />
    </View>
  );
}

const s = StyleSheet.create({
  kv: { flexDirection: 'row', paddingVertical: 3 },
  kvK: { width: 150, fontSize: 12, color: RC.sub },
  kvV: { flex: 1, fontSize: 13, color: RC.text },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  rule: { borderLeftWidth: 3, paddingLeft: 10, paddingVertical: 6, marginBottom: 8 },
  ruleName: { fontSize: 13, fontWeight: '700', color: RC.text, marginLeft: 6, flexShrink: 1 },
  ruleVal: { fontSize: 13, fontWeight: '600', color: RC.text, marginTop: 2 },
  ruleDetail: { fontSize: 12, color: RC.sub, marginTop: 2 },
  src: { fontSize: 12, color: RC.primary, borderWidth: 1, borderColor: RC.primarySoft, borderRadius: 6, paddingHorizontal: 5, paddingVertical: 1 },
  dept: { color: RC.amber, borderColor: RC.amber, borderStyle: 'dashed' },
  finding: { borderLeftWidth: 3, paddingLeft: 10, paddingVertical: 8, marginTop: 10, backgroundColor: THEME.colors.surfaceSubtle, borderRadius: 8 },
  fTopic: { fontSize: 13, fontWeight: '700', color: RC.text, flexShrink: 1 },
  site: { fontSize: 12, fontWeight: '800', color: RC.primary },
  q: { fontSize: 14, color: RC.text, marginTop: 6, lineHeight: 20 },
  hint: { backgroundColor: RC.primarySoft, borderRadius: 8, padding: 8, marginTop: 8 },
  hintH: { fontSize: 12, fontWeight: '800', color: RC.sub, textTransform: 'uppercase', marginBottom: 2 },
  hintT: { fontSize: 13, color: RC.text, lineHeight: 19 },
  fb: { borderWidth: 1, borderColor: RC.border, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6, marginRight: 8, minHeight: 32, justifyContent: 'center' },
  fbOn: { backgroundColor: RC.primary, borderColor: RC.primary },
  fbTxt: { fontSize: 12, fontWeight: '700', color: RC.sub },
  summary: { fontSize: 14, color: RC.text, marginTop: 6, lineHeight: 20 },
  h: { fontSize: 12, fontWeight: '800', color: RC.text, marginTop: 12, textTransform: 'uppercase' },
  bullet: { fontSize: 13, color: RC.text, marginTop: 3, lineHeight: 19 },
  small: { fontSize: 12, color: RC.sub },
  err: { color: RC.red, fontSize: 13, marginTop: 6 },
  link: { color: RC.primary, fontWeight: '700', fontSize: 13 },
  siteBox: { borderTopWidth: 1, borderTopColor: RC.border, marginTop: 10, paddingTop: 8 },
  siteTitle: { fontSize: 13, fontWeight: '800', color: RC.primary, marginBottom: 6 },
  addRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 4, gap: 8 },
  addLabel: { flex: 1, fontSize: 12, color: RC.sub },
  addVal: { flex: 1, fontSize: 13, color: RC.text },
});
