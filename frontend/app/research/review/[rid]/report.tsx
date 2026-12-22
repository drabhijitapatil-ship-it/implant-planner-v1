/**
 * Systematic review — outputs: PRISMA 2020 flow diagram and checklist, AMSTAR 2 self-check,
 * methods text, exports (RIS / CSV), the Word report and the audit trail.
 */
import React, { useCallback, useState } from 'react';
import { View, Text, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import api from '../../../../utils/api';
import { Card, Chip, Loading, PrimaryButton, ScreenHeader, SectionTitle, Segmented, errText, u, RC } from '../../../../components/research/ResearchUI';
import { SmallBtn, SvgView, copy, openAuthed } from '../../../../components/research/ReviewUI';
import { notify } from '../../../../utils/toast';

const AM: Record<string, { color: string; icon: any }> = {
  yes: { color: RC.green, icon: 'checkmark-circle' }, partial: { color: RC.amber, icon: 'remove-circle' }, no: { color: RC.red, icon: 'close-circle' }, manual: { color: RC.grey, icon: 'help-circle' },
};

export default function Report() {
  const { rid } = useLocalSearchParams<{ rid: string }>();
  const [rv, setRv] = useState<any>(null);
  const [prisma, setPrisma] = useState<any>(null);
  const [amstar, setAmstar] = useState<any>(null);
  const [methods, setMethods] = useState<any>(null);
  const [tab, setTab] = useState<'prisma' | 'amstar' | 'methods' | 'export'>('prisma');

  const load = useCallback(async () => {
    try {
      const [a, b, c, d] = await Promise.all([api.get(`/research/reviews/${rid}`), api.get(`/research/reviews/${rid}/prisma`), api.get(`/research/reviews/${rid}/amstar`), api.get(`/research/reviews/${rid}/methods`)]);
      setRv(a.data); setPrisma(b.data); setAmstar(c.data); setMethods(d.data);
    } catch (e) { notify('Error', errText(e)); }
  }, [rid]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  if (!rv || !prisma || !amstar || !methods) return <Loading />;
  const c = prisma.counts;
  return (
    <SafeAreaView style={u.container} edges={['bottom']}>
      <ScreenHeader title="Report" subtitle="PRISMA 2020 · AMSTAR 2 · exports" testID="sr-report-title" />
      <View style={{ paddingHorizontal: 14, paddingTop: 10 }}>
        <Segmented options={[{ key: 'prisma', label: 'PRISMA' }, { key: 'amstar', label: 'AMSTAR 2' }, { key: 'methods', label: 'Methods' }, { key: 'export', label: 'Export' }]} value={tab} onChange={setTab} />
      </View>
      <ScrollView contentContainerStyle={{ paddingBottom: 100 }}>
        {tab === 'prisma' && (
          <>
            <Card>
              <SectionTitle title="Flow diagram" icon="git-network-outline" />
              <SvgView xml={prisma.svg} testID="sr-prisma-svg" />
              <Text style={u.kv}>{c.identified.total_databases_registers} identified · {c.removed_before_screening.duplicates} duplicates · {c.screened} screened · {c.assessed} full texts · {c.included_studies} studies ({c.included_reports} reports) included</Text>
            </Card>
            <Card>
              <SectionTitle title="PRISMA 2020 checklist" icon="list-outline" />
              {prisma.checklist.map((it: any) => (
                <View key={it.item} style={[u.row, { paddingVertical: 4 }]}>
                  <Text style={{ width: 38, color: RC.sub, fontWeight: '700' }}>{it.item}</Text>
                  <Text style={{ flex: 1, color: RC.text, fontSize: 13 }}>{it.label}</Text>
                  <Chip label={it.status === 'auto' ? 'Implanr' : 'You write'} color={it.status === 'auto' ? RC.green : RC.sub} bg={it.status === 'auto' ? RC.greenSoft : RC.greySoft} small />
                </View>
              ))}
            </Card>
          </>
        )}
        {tab === 'amstar' && (
          <Card testID="sr-amstar">
            <SectionTitle title={`Confidence (self-check): ${amstar.overall}`} icon="shield-checkmark-outline" />
            <Text style={u.kv}>{amstar.critical_flaws} critical flaw(s) · {amstar.non_critical_weaknesses} non-critical weakness(es). {amstar.note}</Text>
            {amstar.items.map((it: any) => {
              const s = AM[it.status] || AM.manual;
              return (
                <View key={it.item} style={{ flexDirection: 'row', paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: RC.border }}>
                  <Ionicons name={s.icon} size={18} color={s.color} />
                  <View style={{ flex: 1, marginLeft: 8 }}>
                    <Text style={{ color: RC.text, fontWeight: '700', fontSize: 13 }}>{it.item}. {it.label}{it.critical ? ' (critical)' : ''}</Text>
                    <Text style={u.kv}>{it.detail}</Text>
                  </View>
                </View>
              );
            })}
          </Card>
        )}
        {tab === 'methods' && (
          <Card>
            <SectionTitle title="Methods (generated)" icon="document-text-outline" right={<SmallBtn label="Copy" icon="copy-outline" onPress={() => copy(methods.paragraphs.join('\n\n'), 'Methods copied')} />} />
            {methods.paragraphs.map((p: string, i: number) => <Text key={i} style={{ color: RC.text, marginBottom: 8, lineHeight: 20 }} selectable>{p}</Text>)}
            {methods.deviations.length > 0 && <Text style={[u.label, { marginTop: 8 }]}>Deviations from the protocol</Text>}
            {methods.deviations.map((d: any, i: number) => <Text key={i} style={u.kv}>{String(d.at).slice(0, 10)}: {d.reason}</Text>)}
          </Card>
        )}
        {tab === 'export' && (
          <Card>
            <SectionTitle title="Downloads" icon="download-outline" />
            <PrimaryButton label="Word report (methods, PRISMA, forest plots, SoF, AMSTAR 2)" icon="document-outline" onPress={() => openAuthed(`/research/reviews/${rid}/report.docx`)} testID="sr-report-docx" />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 10 }}>
              <SmallBtn label="Included (RIS)" onPress={() => openAuthed(`/research/reviews/${rid}/export?what=included&fmt=ris`)} />
              <SmallBtn label="Included (CSV)" onPress={() => openAuthed(`/research/reviews/${rid}/export?what=included&fmt=csv`)} />
              <SmallBtn label="Excluded with reasons (CSV)" onPress={() => openAuthed(`/research/reviews/${rid}/export?what=excluded&fmt=csv`)} />
              <SmallBtn label="All records (CSV)" onPress={() => openAuthed(`/research/reviews/${rid}/export?what=all&fmt=csv`)} />
              <SmallBtn label="Extraction (CSV)" onPress={() => openAuthed(`/research/reviews/${rid}/export?what=extraction&fmt=csv`)} />
            </View>
            <Text style={[u.hint, { marginTop: 8 }]}>Abstracts from licensed databases are left out of exports (institutional access policy §8.5).</Text>
            <SectionTitle title="Audit trail (latest)" icon="time-outline" />
            {(rv.audit_log || []).slice().reverse().slice(0, 30).map((a: any, i: number) => <Text key={i} style={u.kv}>{String(a.at).slice(0, 16)} · {a.by_name}: {a.action.replace(/_/g, ' ')} {a.detail ? `— ${a.detail}` : ''}</Text>)}
          </Card>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
