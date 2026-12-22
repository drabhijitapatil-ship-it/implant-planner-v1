/**
 * Systematic review — search: concept blocks → per-source strings, live runs, guided searches with
 * file import, citation chasing, PRESS checks and the PRISMA-S search log.
 */
import { THEME } from '@/constants/theme';
import React, { useEffect, useState } from 'react';
import { View, Text, ScrollView, Alert, TextInput, Linking, KeyboardAvoidingView, Platform } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams } from 'expo-router';
import api from '../../../../utils/api';
import { Card, Chip, Field, Loading, PillSelect, PrimaryButton, ScreenHeader, SectionTitle, errText, u, RC } from '../../../../components/research/ResearchUI';
import { ROUTE_STYLE, SmallBtn, can, copy, pickAndUpload } from '../../../../components/research/ReviewUI';
import { notify } from '../../../../utils/toast';

const TERM_TYPES = [{ key: 'free', label: 'Text word' }, { key: 'mesh', label: 'MeSH' }, { key: 'emtree', label: 'Emtree' }];
const FILTERS = [{ key: 'none', label: 'No design filter' }, { key: 'cochrane_hsss', label: 'Cochrane RCT filter (sensitive)' }, { key: 'pubmed_pt', label: 'PubMed RCT tag' }];
const IMPORT_TYPES = ['*/*', 'text/plain', 'application/x-research-info-systems', 'text/csv', 'application/xml', 'text/xml', 'application/x-bibtex'];
let n = 0;
const nid = () => `b${Date.now().toString(36)}${(n++).toString(36)}`;

export default function SearchScreen() {
  const { rid } = useLocalSearchParams<{ rid: string }>();
  const [rv, setRv] = useState<any>(null);
  const [data, setData] = useState<any>(null);
  const [blocks, setBlocks] = useState<any[]>([]);
  const [filter, setFilter] = useState('none');
  const [busy, setBusy] = useState<string | null>(null);
  const [guided, setGuided] = useState<any>(null);
  const [hits, setHits] = useState('');
  const [termText, setTermText] = useState<Record<string, string>>({});
  const [termType, setTermType] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<string | null>(null);

  const load = async () => {
    try {
      const [a, b] = await Promise.all([api.get(`/research/reviews/${rid}`), api.get(`/research/reviews/${rid}/search/strings`)]);
      setRv(a.data); setData(b.data); setBlocks(b.data.blocks || []); setFilter(b.data.design_filter || 'none');
    } catch (e) { notify('Error', errText(e)); }
  };
  useEffect(() => { load(); }, [rid]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!rv || !data) return <Loading />;
  const roles: string[] = rv.my_roles || [];
  const editable = can(roles, 'search');
  const planned: string[] = data.planned || [];
  const sources = Object.keys(data.routes).filter(s => !['other'].includes(s)).sort((a, b) => Number(planned.includes(b)) - Number(planned.includes(a)));

  const saveBlocks = async () => {
    setBusy('save');
    try { const r = await api.put(`/research/reviews/${rid}/search`, { blocks, design_filter: filter }); setData(r.data); setBlocks(r.data.blocks); }
    catch (e) { notify('Could not save', errText(e)); } finally { setBusy(null); }
  };
  const addTerm = (bid: string) => {
    const t = (termText[bid] || '').trim();
    if (!t) return;
    setBlocks(bs => bs.map(b => (b.id === bid ? { ...b, terms: [...b.terms, { text: t, type: termType[bid] || 'free', explode: true }] } : b)));
    setTermText(x => ({ ...x, [bid]: '' }));
  };
  const run = async (src: string) => {
    setBusy(src);
    try { const r = await api.post(`/research/reviews/${rid}/search/run`, { source: src }); notify('Search run', `${r.data.n_found} found, ${r.data.n_imported} imported${r.data.truncated ? ' (capped — narrow the search)' : ''}.${r.data.note ? `\n${r.data.note}` : ''}`); load(); }
    catch (e) { notify('Search', errText(e)); } finally { setBusy(null); }
  };
  const openGuided = async (src: string) => {
    setBusy(src);
    try { const r = await api.post(`/research/reviews/${rid}/search/guided`, { source: src }); setGuided(r.data); setHits(''); }
    catch (e) { notify('Guided search', errText(e)); } finally { setBusy(null); }
  };
  const importFile = async () => {
    if (!guided) return;
    setBusy('import');
    try {
      const r = await pickAndUpload(`/research/reviews/${rid}/search/import`, { source: guided.source, query: guided.query, ...(hits ? { hits_reported: hits } : {}) }, IMPORT_TYPES, 'export.ris');
      if (r) { notify('Imported', `${r.n_imported} records (${r.format}).`); setGuided(null); load(); }
    } catch (e) { notify('Import failed', errText(e)); } finally { setBusy(null); }
  };
  const chase = async () => {
    setBusy('citation');
    try { const r = await api.post(`/research/reviews/${rid}/search/citations`, { direction: 'both' }); notify('Citation chasing', `${r.data.n_imported} records added under “other methods”.`); load(); }
    catch (e) { notify('Citation chasing', errText(e)); } finally { setBusy(null); }
  };
  const removeRun = (run: any) => Alert.alert('Remove this search?', 'Its records are removed too (only possible before screening).', [{ text: 'Cancel', style: 'cancel' }, { text: 'Remove', style: 'destructive', onPress: async () => {
    try { await api.delete(`/research/reviews/${rid}/search/runs/${run.id}`); load(); } catch (e) { notify('Error', errText(e)); }
  } }]);
  const press = async (key: string, ok: boolean) => {
    try { await api.post(`/research/reviews/${rid}/search/press`, { key, ok }); load(); } catch (e) { notify('Error', errText(e)); }
  };

  return (
    <SafeAreaView style={u.container} edges={['bottom']}>
      <ScreenHeader title="Search" subtitle="One strategy, translated for every source (PRISMA-S)" testID="sr-search-title" />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ paddingBottom: 120 }} keyboardShouldPersistTaps="handled">
          <Card>
            <SectionTitle title="Concept blocks" icon="cube-outline" right={editable ? <SmallBtn label="Add block" icon="add" onPress={() => setBlocks(b => [...b, { id: nid(), name: 'New concept', element: '', terms: [], not: false }])} testID="sr-add-block" /> : undefined} />
            <Text style={u.kv}>Terms inside a block are joined with OR; blocks are joined with AND. Mark a block NOT to exclude it.</Text>
            {blocks.map((b, bi) => (
              <View key={b.id} style={{ borderWidth: 1, borderColor: RC.border, borderRadius: 12, padding: 10, marginTop: 10 }} testID={`sr-block-${bi}`}>
                <View style={u.row}>
                  <TextInput style={[u.input, { flex: 1 }]} value={b.name} editable={editable} onChangeText={t => setBlocks(bs => bs.map(x => (x.id === b.id ? { ...x, name: t } : x)))} />
                  {editable && <SmallBtn label={b.not ? 'NOT' : 'AND'} color={b.not ? RC.red : RC.primary} onPress={() => setBlocks(bs => bs.map(x => (x.id === b.id ? { ...x, not: !x.not } : x)))} />}
                  {editable && <TouchableOpacity accessibilityRole="button" accessibilityLabel="Delete" onPress={() => setBlocks(bs => bs.filter(x => x.id !== b.id))} style={{ padding: 6 }}><Ionicons name="trash-outline" size={18} color={RC.muted} /></TouchableOpacity>}
                </View>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                  {b.terms.map((t: any, ti: number) => (
                    <TouchableOpacity accessibilityRole="button" key={ti} onLongPress={() => editable && setBlocks(bs => bs.map(x => (x.id === b.id ? { ...x, terms: x.terms.filter((_: any, j: number) => j !== ti) } : x)))}
                      style={{ backgroundColor: t.type === 'free' ? RC.greySoft : RC.purpleSoft, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 }}>
                      <Text style={{ fontSize: 12, color: t.type === 'free' ? RC.text : RC.purple }}>{t.text}{t.type !== 'free' ? ` [${t.type === 'mesh' ? 'MeSH' : 'Emtree'}]` : ''}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                {editable && (
                  <>
                    <View style={[u.row, { marginTop: 8 }]}>
                      <TextInput accessibilityLabel="Add a term (use * for truncation)" style={[u.input, { flex: 1 }]} value={termText[b.id] || ''} onChangeText={t => setTermText(x => ({ ...x, [b.id]: t }))} placeholder="Add a term (use * for truncation)" placeholderTextColor={RC.muted}
                        onSubmitEditing={() => addTerm(b.id)} testID={`sr-term-${bi}`} />
                      <TouchableOpacity accessibilityRole="button" accessibilityLabel="Add" onPress={() => addTerm(b.id)} style={{ padding: 8 }}><Ionicons name="add-circle" size={26} color={RC.primary} /></TouchableOpacity>
                    </View>
                    <PillSelect options={TERM_TYPES} value={termType[b.id] || 'free'} onChange={v => setTermType(x => ({ ...x, [b.id]: v }))} />
                    <Text style={u.hint}>Long-press a term to remove it.</Text>
                  </>
                )}
              </View>
            ))}
            <Text style={[u.label, { marginTop: 12 }]}>Study-design filter</Text>
            <PillSelect options={FILTERS} value={filter} onChange={v => editable && setFilter(v)} testID="sr-filter" />
            {editable && <PrimaryButton label="Save strategy" onPress={saveBlocks} loading={busy === 'save'} style={{ marginTop: 12 }} testID="sr-save-strategy" />}
          </Card>

          <Card>
            <SectionTitle title="PRESS check (peer review of the strategy)" icon="checkmark-done-outline" />
            {data.press.auto.map((it: any) => {
              const so = data.press.signoff[it.key];
              return (
                <View key={it.key} style={[u.row, { paddingVertical: 5 }]}>
                  <Ionicons name={it.auto_ok ? 'checkmark-circle' : 'alert-circle'} size={18} color={it.auto_ok ? RC.green : RC.amber} />
                  <View style={{ flex: 1, marginLeft: 8 }}>
                    <Text style={{ color: RC.text, fontWeight: '600', fontSize: 13 }}>{it.label}</Text>
                    <Text style={u.kv}>{it.detail}{so ? ` · reviewer: ${so.ok ? 'OK' : 'needs work'} (${so.by})` : ''}</Text>
                  </View>
                  {editable && <SmallBtn label={so?.ok ? 'Signed' : 'Sign off'} color={so?.ok ? RC.green : RC.primary} onPress={() => press(it.key, !so?.ok)} />}
                </View>
              );
            })}
          </Card>

          <Card>
            <SectionTitle title="Sources" icon="server-outline" />
            {sources.map(src => {
              const r = data.routes[src];
              const st = ROUTE_STYLE[r.route] || ROUTE_STYLE.guided;
              const tr = data.translations[src];
              const isOpen = open === src;
              return (
                <View key={src} style={{ borderBottomWidth: 1, borderBottomColor: RC.border, paddingVertical: 10 }} testID={`sr-source-${src}`}>
                  <TouchableOpacity accessibilityRole="button" onPress={() => setOpen(isOpen ? null : src)} style={u.row}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontWeight: '700', color: RC.text }}>{data.sources?.[src]?.label || src}</Text>
                      <Text style={u.kv}>{r.label}</Text>
                    </View>
                    <Chip label={st.label} color={st.color} bg={st.bg} small />
                    {planned.includes(src) && <View style={{ marginLeft: 6 }}><Chip label="Planned" color={RC.purple} bg={RC.purpleSoft} small /></View>}
                    <Ionicons name={isOpen ? 'chevron-up' : 'chevron-down'} size={16} color={RC.muted} style={{ marginLeft: 6 }} />
                  </TouchableOpacity>
                  {!!r.why && <Text style={[u.kv, { color: RC.amber }]}>{r.why}</Text>}
                  {isOpen && tr && (
                    <View style={{ marginTop: 8 }}>
                      <Text selectable style={{ fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace', fontSize: 12, color: RC.text, backgroundColor: THEME.colors.background, padding: 8, borderRadius: 8 }}>{tr.query || '(build the strategy first)'}</Text>
                      {tr.warnings.map((w: string, i: number) => <Text key={i} style={[u.kv, { color: RC.amber }]}><Ionicons name="warning" size={13} color={RC.amber} /> {w}</Text>)}
                      <View style={[u.row, { flexWrap: 'wrap' }]}>
                        <SmallBtn label="Copy" icon="copy-outline" onPress={() => copy(tr.query)} />
                        {editable && r.route !== 'guided' && <SmallBtn label={busy === src ? 'Running…' : 'Run now'} icon="flash-outline" color={RC.green} onPress={() => run(src)} disabled={!!busy} testID={`sr-run-${src}`} />}
                        {editable && <SmallBtn label="Guided search + import" icon="open-outline" onPress={() => openGuided(src)} disabled={!!busy} testID={`sr-guided-${src}`} />}
                      </View>
                    </View>
                  )}
                </View>
              );
            })}
            {editable && <PrimaryButton label="Citation chasing (included studies)" icon="git-network-outline" variant="outline" onPress={chase} loading={busy === 'citation'} style={{ marginTop: 12 }} testID="sr-citations" />}
          </Card>

          {guided && (
            <Card testID="sr-guided-card">
              <SectionTitle title={`Guided: ${guided.label}`} icon="open-outline" />
              {guided.steps.map((s: string, i: number) => <Text key={i} style={[u.kv, { marginBottom: 4 }]}>{i + 1}. {s}</Text>)}
              <Text selectable style={{ fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace', fontSize: 12, backgroundColor: THEME.colors.background, padding: 8, borderRadius: 8, marginTop: 6 }}>{guided.query}</Text>
              {guided.warnings.map((w: string, i: number) => <Text key={i} style={[u.kv, { color: RC.amber }]}><Ionicons name="warning" size={13} color={RC.amber} /> {w}</Text>)}
              <View style={[u.row, { flexWrap: 'wrap' }]}>
                <SmallBtn label="Copy string" icon="copy-outline" onPress={() => copy(guided.query)} />
                {!!guided.url && <SmallBtn label="Open database" icon="open-outline" onPress={() => Linking.openURL(guided.url)} testID="sr-open-db" />}
                {!!guided.login_url && <SmallBtn label="Institution sign-in" icon="log-in-outline" onPress={() => Linking.openURL(guided.login_url)} />}
              </View>
              <Field label={guided.source === 'scholar' ? 'Number of results you screened' : 'Number of hits shown by the database'} value={hits} onChangeText={setHits} keyboardType="number-pad" />
              <PrimaryButton label="Import export file (RIS, NBIB, BibTeX, CSV, XML)" icon="cloud-upload-outline" onPress={importFile} loading={busy === 'import'} testID="sr-import" />
            </Card>
          )}

          <Card>
            <SectionTitle title="Search log (PRISMA-S)" icon="time-outline" />
            {(data.runs || []).length === 0 && <Text style={u.kv}>No searches yet.</Text>}
            {(data.runs || []).slice().reverse().map((r: any) => (
              <View key={r.id} style={{ paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: RC.border }}>
                <View style={u.row}>
                  <Text style={{ flex: 1, fontWeight: '700', color: RC.text }}>{data.sources?.[r.source]?.label || r.source} · {String(r.run_at).slice(0, 10)}</Text>
                  <Text style={u.kv}>{r.n_found} found · {r.n_imported} imported</Text>
                  {editable && <TouchableOpacity accessibilityRole="button" accessibilityLabel="Delete" onPress={() => removeRun(r)} style={{ padding: 6 }}><Ionicons name="trash-outline" size={16} color={RC.muted} /></TouchableOpacity>}
                </View>
                <Text style={u.kv}>{r.route_label} · by {r.by}{r.truncated ? ' · capped' : ''}</Text>
              </View>
            ))}
          </Card>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
