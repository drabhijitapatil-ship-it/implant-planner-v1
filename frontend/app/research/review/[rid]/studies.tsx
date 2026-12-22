/**
 * Systematic review — included studies (reports grouped into studies), the extraction form,
 * and pooling a locked Implanr study as an additional data source.
 */
import React, { useCallback, useState } from 'react';
import { View, Text, ScrollView, Switch } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import api from '../../../../utils/api';
import { Card, Chip, Empty, Field, Loading, PillSelect, PrimaryButton, ScreenHeader, SectionTitle, errText, u, RC } from '../../../../components/research/ResearchUI';
import { LinkRow, SmallBtn, can } from '../../../../components/research/ReviewUI';
import { notify } from '../../../../utils/toast';

export default function Studies() {
  const { rid } = useLocalSearchParams<{ rid: string }>();
  const router = useRouter();
  const [rv, setRv] = useState<any>(null);
  const [studies, setStudies] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  const [mergeFrom, setMergeFrom] = useState<string | null>(null);
  const [src, setSrc] = useState<any[] | null>(null);
  const [pick, setPick] = useState<any>({});
  const [formText, setFormText] = useState('');

  const load = useCallback(async () => {
    try {
      const [a, b] = await Promise.all([api.get(`/research/reviews/${rid}`), api.get(`/research/reviews/${rid}/studies`)]);
      setRv(a.data); setStudies(b.data);
      setFormText((a.data.extraction_form?.fields || []).map((f: any) => `${f.key} | ${f.label} | ${f.type}${f.options?.length ? ' | ' + f.options.join(', ') : ''}`).join('\n'));
    } catch (e) { notify('Error', errText(e)); }
  }, [rid]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  if (!rv) return <Loading />;
  const roles = rv.my_roles || [];
  const outcomes = rv.protocol?.outcomes || [];
  const sync = async () => {
    setBusy(true);
    try { const r = await api.post(`/research/reviews/${rid}/studies/sync`); setStudies(r.data.studies); if (r.data.created) notify('Studies', `${r.data.created} new studies from included reports.`); }
    catch (e) { notify('Error', errText(e)); } finally { setBusy(false); }
  };
  const merge = async (target: any) => {
    if (!mergeFrom) return;
    try { await api.post(`/research/reviews/${rid}/studies/${target.id}/merge`, { other_study_id: mergeFrom }); setMergeFrom(null); load(); } catch (e) { notify('Error', errText(e)); }
  };
  const saveForm = async (dual: boolean) => {
    const fields = formText.split('\n').map(l => l.split('|').map(x => x.trim())).filter(p => p[0]).map(p => ({ key: p[0], label: p[1] || p[0], type: p[2] || 'text', options: (p[3] || '').split(',').map(x => x.trim()).filter(Boolean) }));
    try { await api.put(`/research/reviews/${rid}/extraction/form`, { fields, dual }); load(); notify('Saved', 'Extraction form updated.'); } catch (e) { notify('Error', errText(e)); }
  };
  const loadSources = async () => { try { const r = await api.get(`/research/reviews/${rid}/implanr-sources`); setSrc(r.data); } catch (e) { notify('Error', errText(e)); } };
  const addImplanr = async () => {
    try {
      await api.post(`/research/reviews/${rid}/studies/from-implanr`, { ...pick, timepoint_months: pick.timepoint_months ? Number(pick.timepoint_months) : null });
      setSrc(null); setPick({}); load();
    } catch (e) { notify('Could not add', errText(e)); }
  };
  const chosen = src?.find(s => s.id === pick.study_id);
  const groupVar = chosen?.variables.find((v: any) => v.key === pick.group_variable);

  return (
    <SafeAreaView style={u.container} edges={['bottom']}>
      <ScreenHeader title="Studies, extraction & risk of bias" subtitle={`${studies.length} studies`} testID="sr-studies-title" />
      <ScrollView contentContainerStyle={{ paddingBottom: 100 }}>
        {can(roles, 'extract') && (
          <View style={{ padding: 14, gap: 8 }}>
            <PrimaryButton label="Create studies from included reports" icon="sync-outline" onPress={sync} loading={busy} testID="sr-sync" />
            <PrimaryButton label="Add a locked Implanr study as data" icon="add-circle-outline" variant="outline" onPress={loadSources} testID="sr-implanr-src" />
          </View>
        )}
        {mergeFrom && <Card><Text style={{ color: RC.primary, fontWeight: '700' }}>Tap the study these reports belong to (several reports of one trial are counted once).</Text><SmallBtn label="Cancel" onPress={() => setMergeFrom(null)} /></Card>}
        <Card>
          {studies.length === 0 && <Empty icon="flask-outline" title="No studies yet" body="Studies are created from reports included at full text." />}
          {studies.map(s => (
            <LinkRow key={s.id} icon={s.source === 'implanr' ? 'business-outline' : 'document-text-outline'} label={s.label}
              sub={`${s.report_ids.length} report(s) · ${s.extraction?.consensus ? 'extraction agreed' : `${Object.keys(s.extraction?.by_extractor || {}).length} extraction(s)`} · RoB: ${s.rob?.overall || 'not assessed'}`}
              right={s.source === 'implanr' ? <Chip label="Implanr data" color={RC.purple} bg={RC.purpleSoft} small /> : undefined}
              onPress={() => (mergeFrom ? (mergeFrom !== s.id ? merge(s) : null) : router.push(`/research/review/${rid}/study/${s.id}` as any))} testID={`sr-study-${s.label}`} />
          ))}
          {can(roles, 'extract') && studies.length > 1 && !mergeFrom && <Text style={u.hint}>Two records are reports of the same trial? Open “Merge reports” below.</Text>}
          {can(roles, 'extract') && studies.length > 1 && !mergeFrom && (
            <View style={{ marginTop: 8 }}>
              <Text style={u.label}>Merge reports — move this study into another</Text>
              <PillSelect options={studies.map(s => ({ key: s.id, label: s.label }))} value={mergeFrom} onChange={setMergeFrom} />
            </View>
          )}
        </Card>

        {src && (
          <Card testID="sr-implanr-card">
            <SectionTitle title="Pool a locked Implanr study" icon="business-outline" />
            <Text style={u.kv}>Only locked studies can be pooled (their data can no longer change). Other centres’ studies need a multi-centre agreement and you must be on that study’s team. The pooled data is marked unpublished and a sensitivity analysis without it runs automatically.</Text>
            {src.length === 0 && <Text style={[u.kv, { marginTop: 8 }]}>No locked Implanr studies available.</Text>}
            {src.length > 0 && (
              <>
                <Text style={[u.label, { marginTop: 10 }]}>Study</Text>
                <PillSelect options={src.map(s => ({ key: s.id, label: `${s.code}${s.you_are_member ? '' : ' (not on team)'}` }))} value={pick.study_id} onChange={v => setPick({ study_id: v })} />
              </>
            )}
            {chosen && (
              <>
                <Text style={[u.label, { marginTop: 10 }]}>Review outcome</Text>
                <PillSelect options={outcomes.map((o: any) => ({ key: o.id, label: o.name }))} value={pick.outcome_id} onChange={v => setPick({ ...pick, outcome_id: v })} />
                <Text style={[u.label, { marginTop: 10 }]}>Study variable (numeric)</Text>
                <PillSelect options={chosen.variables.filter((v: any) => ['integer', 'decimal', 'scale'].includes(v.data_type)).map((v: any) => ({ key: v.key, label: v.label }))} value={pick.variable_key} onChange={v => setPick({ ...pick, variable_key: v })} />
                <Text style={[u.label, { marginTop: 10 }]}>Time point</Text>
                <PillSelect options={chosen.timepoints.filter((t: any) => !pick.variable_key || t.variables.includes(pick.variable_key)).map((t: any) => ({ key: t.key, label: t.label }))} value={pick.timepoint_key} onChange={v => setPick({ ...pick, timepoint_key: v })} />
                <Field label="Time point in months (for time bins)" value={pick.timepoint_months || ''} onChangeText={v => setPick({ ...pick, timepoint_months: v })} keyboardType="number-pad" />
                <Text style={[u.label, { marginTop: 4 }]}>Compare groups by (optional)</Text>
                <PillSelect options={chosen.variables.filter((v: any) => ['single_select', 'boolean'].includes(v.data_type)).map((v: any) => ({ key: v.key, label: v.label }))} value={pick.group_variable} onChange={v => setPick({ ...pick, group_variable: v })} />
                {pick.group_variable && (
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <View style={{ flex: 1 }}><Field label="Intervention group code" value={pick.intervention_code || ''} onChangeText={v => setPick({ ...pick, intervention_code: v })}
                      hint={groupVar?.data_type === 'boolean' ? 'Yes / No' : (groupVar?.options || []).map((o: any) => o.code).join(', ')} /></View>
                    <View style={{ flex: 1 }}><Field label="Comparator group code" value={pick.comparator_code || ''} onChangeText={v => setPick({ ...pick, comparator_code: v })} /></View>
                  </View>
                )}
                <PrimaryButton label="Add as a study" onPress={addImplanr} disabled={!pick.outcome_id || !pick.variable_key || !pick.timepoint_key} testID="sr-implanr-add" />
              </>
            )}
          </Card>
        )}

        {can(roles, 'manage') && (
          <Card>
            <SectionTitle title="Extraction form" icon="create-outline" />
            <Text style={u.kv}>One field per line: key | label | type (text, number, select, boolean) | options. Outcome data (arms, means, events, CIs) are always collected per outcome.</Text>
            <Field label="" value={formText} onChangeText={setFormText} multiline testID="sr-form-text" />
            <View style={[u.row, { marginBottom: 10 }]}>
              <Text style={{ flex: 1, color: RC.text }}>Dual extraction (two independent extractors, then consensus)</Text>
              <Switch value={!!rv.extraction_settings?.dual} onValueChange={v => saveForm(v)} disabled={rv.is_dissertation} />
            </View>
            <PrimaryButton label="Save form" variant="outline" onPress={() => saveForm(!!rv.extraction_settings?.dual)} />
          </Card>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
