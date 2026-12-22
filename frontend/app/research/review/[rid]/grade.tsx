/**
 * Systematic review — GRADE certainty of evidence and the Summary of Findings table.
 * Implanr suggests each downgrade from the analysis; the reviewer decides and writes the footnote.
 */
import React, { useCallback, useState } from 'react';
import { View, Text, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import api from '../../../../utils/api';
import { Card, Chip, Empty, Field, Loading, PillSelect, PrimaryButton, ScreenHeader, SectionTitle, errText, u, RC } from '../../../../components/research/ResearchUI';
import { can, fmt } from '../../../../components/research/ReviewUI';
import { notify } from '../../../../utils/toast';

const DOMAINS = [['risk_of_bias', 'Risk of bias'], ['inconsistency', 'Inconsistency'], ['indirectness', 'Indirectness'], ['imprecision', 'Imprecision'], ['publication_bias', 'Publication bias']];
const UPS = [['large_effect', 'Large effect'], ['dose_response', 'Dose–response'], ['plausible_confounding', 'Plausible confounding']];
const CERT: Record<string, { color: string; bg: string }> = {
  High: { color: RC.green, bg: RC.greenSoft }, Moderate: { color: RC.primary, bg: RC.primarySoft }, Low: { color: RC.amber, bg: RC.amberSoft }, 'Very low': { color: RC.red, bg: RC.redSoft },
};

export default function Grade() {
  const { rid } = useLocalSearchParams<{ rid: string }>();
  const [rv, setRv] = useState<any>(null);
  const [rows, setRows] = useState<any[] | null>(null);
  const [edit, setEdit] = useState<Record<string, any>>({});

  const load = useCallback(async () => {
    try {
      const [a, b] = await Promise.all([api.get(`/research/reviews/${rid}`), api.get(`/research/reviews/${rid}/grade`)]);
      setRv(a.data); setRows(b.data);
      const e: Record<string, any> = {};
      b.data.forEach((r: any) => { if (r.analysis) e[r.outcome.id] = { analysis_id: r.analysis.id, start: r.start, decisions: JSON.parse(JSON.stringify(r.decisions)) }; });
      setEdit(e);
    } catch (err) { notify('Error', errText(err)); }
  }, [rid]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  if (!rv || !rows) return <Loading />;
  const editable = can(rv.my_roles, 'analyse');
  const save = async (oid: string) => {
    try { const r = await api.put(`/research/reviews/${rid}/grade/${oid}`, edit[oid]); notify('GRADE', `Certainty: ${r.data.certainty}`); load(); } catch (err) { notify('GRADE', errText(err)); }
  };
  const setDec = (oid: string, k: string, patch: any) => setEdit(e => ({ ...e, [oid]: { ...e[oid], decisions: { ...e[oid].decisions, [k]: { ...(e[oid].decisions[k] || {}), ...patch } } } }));

  return (
    <SafeAreaView style={u.container} edges={['bottom']}>
      <ScreenHeader title="GRADE & summary of findings" testID="sr-grade-title" />
      <ScrollView contentContainerStyle={{ paddingBottom: 100 }}>
        {rows.length === 0 && <Empty icon="ribbon-outline" title="No outcomes" />}
        {rows.map(row => {
          const o = row.outcome;
          const e = edit[o.id];
          const c = CERT[row.certainty] || CERT.Low;
          return (
            <Card key={o.id} testID={`sr-grade-${o.id}`}>
              <SectionTitle title={o.name} icon="ribbon-outline" right={row.analysis ? <Chip label={row.certainty} color={c.color} bg={c.bg} /> : undefined} />
              {!row.analysis && <Text style={u.kv}>No meta-analysis for this outcome yet. If it is synthesised narratively, report it with SWiM and grade it in the text.</Text>}
              {row.analysis && e && (
                <>
                  <Text style={{ color: RC.text, fontWeight: '700' }}>{row.analysis.measure}: {fmt(row.analysis.estimate)} ({fmt(row.analysis.ci[0])} to {fmt(row.analysis.ci[1])}) · {row.analysis.k} studies · {Math.round(row.analysis.participants)} participants/units</Text>
                  {row.analyses.length > 1 && <PillSelect options={row.analyses.map((a: any) => ({ key: a.id, label: a.title }))} value={e.analysis_id} onChange={v => setEdit(x => ({ ...x, [o.id]: { ...x[o.id], analysis_id: v } }))} />}
                  <Text style={[u.label, { marginTop: 10 }]}>Starting certainty</Text>
                  <PillSelect options={[{ key: 'High', label: 'High (randomised trials)' }, { key: 'Low', label: 'Low (observational)' }]} value={e.start} onChange={v => setEdit(x => ({ ...x, [o.id]: { ...x[o.id], start: v } }))} />
                  {DOMAINS.map(([k, label]) => {
                    const s = row.suggested.suggested[k] || {};
                    const dd = e.decisions[k] || {};
                    return (
                      <View key={k} style={{ marginTop: 10 }}>
                        <Text style={{ fontWeight: '700', color: RC.text }}>{label}</Text>
                        <Text style={u.kv}>Suggested: {s.down ? `−${s.down}` : 'no downgrade'} — {s.why}</Text>
                        <PillSelect options={[{ key: '0', label: 'No downgrade' }, { key: '1', label: '−1' }, { key: '2', label: '−2' }]} value={String(dd.down || 0)} onChange={v => editable && setDec(o.id, k, { down: Number(v) })} />
                        {!!dd.down && <Field label="Footnote (why)" value={dd.why || ''} onChangeText={v => setDec(o.id, k, { why: v })} editable={editable} />}
                      </View>
                    );
                  })}
                  {e.start === 'Low' && UPS.map(([k, label]) => (
                    <View key={k} style={{ marginTop: 10 }}>
                      <Text style={{ fontWeight: '700', color: RC.text }}>{label} (upgrade)</Text>
                      <PillSelect options={[{ key: '0', label: 'No' }, { key: '1', label: '+1' }, { key: '2', label: '+2' }]} value={String(e.decisions[k]?.up || 0)} onChange={v => editable && setDec(o.id, k, { up: Number(v) })} />
                    </View>
                  ))}
                  {editable && <PrimaryButton label="Save judgement" onPress={() => save(o.id)} style={{ marginTop: 12 }} testID={`sr-grade-save-${o.id}`} />}
                </>
              )}
            </Card>
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}
