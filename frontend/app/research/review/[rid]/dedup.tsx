/**
 * Systematic review — de-duplication. Implanr suggests clusters (same DOI / PMID / similar title);
 * the user confirms each one. Nothing is deleted: duplicates are marked and can be restored.
 */
import React, { useEffect, useState } from 'react';
import { View, Text, ScrollView } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams } from 'expo-router';
import api from '../../../../utils/api';
import { Card, Chip, Empty, Loading, PrimaryButton, ScreenHeader, SectionTitle, errText, u, RC } from '../../../../components/research/ResearchUI';
import { SmallBtn, can } from '../../../../components/research/ReviewUI';
import { notify } from '../../../../utils/toast';

export default function Dedup() {
  const { rid } = useLocalSearchParams<{ rid: string }>();
  const [rv, setRv] = useState<any>(null);
  const [data, setData] = useState<any>(null);
  const [primary, setPrimary] = useState<Record<string, string>>({});
  const [dups, setDups] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      const [a, b, c] = await Promise.all([api.get(`/research/reviews/${rid}`), api.get(`/research/reviews/${rid}/dedup`), api.get(`/research/reviews/${rid}/records?status=duplicate&limit=200`)]);
      setRv(a.data); setData(b.data); setDups(c.data.records);
      const p: Record<string, string> = {};
      b.data.clusters.forEach((cl: any) => { p[cl.cluster_id] = cl.primary_id; });
      setPrimary(p);
    } catch (e) { notify('Error', errText(e)); }
  };
  useEffect(() => { load(); }, [rid]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!rv || !data) return <Loading />;
  const editable = can(rv.my_roles, 'search');
  const resolve = async (clusters: any[], action: 'merge' | 'distinct') => {
    setBusy(true);
    try {
      const r = await api.post(`/research/reviews/${rid}/dedup/resolve`, { clusters: clusters.map(cl => ({ ids: cl.ids, primary_id: primary[cl.cluster_id], action })) });
      if (action === 'merge') notify('Duplicates removed', `${r.data.removed} record(s) marked as duplicates.`);
      load();
    } catch (e) { notify('Error', errText(e)); } finally { setBusy(false); }
  };
  const exact = data.clusters.filter((c: any) => c.exact);
  const restore = async (id: string) => { try { await api.post(`/research/reviews/${rid}/records/${id}/restore`); load(); } catch (e) { notify('Error', errText(e)); } };

  return (
    <SafeAreaView style={u.container} edges={['bottom']}>
      <ScreenHeader title="De-duplicate" subtitle={`${data.unique_records} unique records · ${data.clusters.length} suggested clusters`} testID="sr-dedup-title" />
      <ScrollView contentContainerStyle={{ paddingBottom: 80 }}>
        {editable && exact.length > 0 && (
          <View style={{ padding: 14 }}>
            <PrimaryButton label={`Confirm all ${exact.length} exact matches (same DOI / PMID)`} onPress={() => resolve(exact, 'merge')} loading={busy} testID="sr-dedup-exact" />
          </View>
        )}
        {data.clusters.length === 0 && <Empty icon="checkmark-done-outline" title="No suggested duplicates" body="Run or import more searches; duplicates across databases appear here." />}
        {data.clusters.map((cl: any) => (
          <Card key={cl.cluster_id} testID={`sr-cluster-${cl.cluster_id}`}>
            <View style={u.row}>
              <Chip label={cl.reason} color={cl.exact ? RC.green : RC.amber} bg={cl.exact ? RC.greenSoft : RC.amberSoft} small />
              <View style={{ flex: 1 }} />
              <Text style={u.kv}>similarity {Math.round(cl.score * 100)}%</Text>
            </View>
            {cl.records.map((r: any) => {
              const on = primary[cl.cluster_id] === r.id;
              return (
                <TouchableOpacity accessibilityRole="radio" accessibilityState={{ checked: !!(on) }} key={r.id} onPress={() => setPrimary(p => ({ ...p, [cl.cluster_id]: r.id }))} style={[u.row, { paddingVertical: 8, alignItems: 'flex-start' }]}>
                  <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={18} color={on ? RC.primary : RC.muted} style={{ marginTop: 2 }} />
                  <View style={{ flex: 1, marginLeft: 8 }}>
                    <Text style={{ color: RC.text, fontWeight: '600', fontSize: 13 }}>{r.title}</Text>
                    <Text style={u.kv}>{r.first_author} · {r.year || '—'} · {r.journal || '—'} · {r.source}{r.doi ? ` · ${r.doi}` : ''}</Text>
                  </View>
                </TouchableOpacity>
              );
            })}
            <Text style={u.hint}>The selected record is kept; the others are marked as duplicates (missing fields are merged into it).</Text>
            {editable && (
              <View style={u.row}>
                <SmallBtn label="Merge" icon="git-merge-outline" color={RC.green} onPress={() => resolve([cl], 'merge')} disabled={busy} testID={`sr-merge-${cl.cluster_id}`} />
                <SmallBtn label="Not duplicates" icon="close-outline" color={RC.sub} onPress={() => resolve([cl], 'distinct')} disabled={busy} />
              </View>
            )}
          </Card>
        ))}
        {dups.length > 0 && (
          <Card>
            <SectionTitle title={`Marked duplicates (${dups.length})`} icon="copy-outline" />
            {dups.map(d => (
              <View key={d.id} style={[u.row, { paddingVertical: 6 }]}>
                <Text style={{ flex: 1, color: RC.sub, fontSize: 12 }} numberOfLines={2}>{d.title} · {d.source}</Text>
                {editable && <SmallBtn label="Restore" onPress={() => restore(d.id)} />}
              </View>
            ))}
          </Card>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
