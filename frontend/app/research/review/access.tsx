/**
 * Institutional literature-database access (policy: claude/institutional-literature-access-policy.md).
 * Route A — institution API key (encrypted, masked, never shown again).
 * Route B — institution sign-in (OpenAthens / Shibboleth / EZproxy); Implanr links, the user signs in.
 * Route C — OpenURL link resolver for full texts.
 * Usernames, passwords and cookies are never accepted. Each entry is used for this institution only.
 */
import React, { useCallback, useState } from 'react';
import { View, Text, ScrollView, Alert, Switch, KeyboardAvoidingView, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import api from '../../../utils/api';
import { useAuth } from '../../../contexts/AuthContext';
import { Card, Chip, Empty, Field, Loading, PillSelect, PrimaryButton, ScreenHeader, SectionTitle, Segmented, errText, u, RC } from '../../../components/research/ResearchUI';
import { Row, SmallBtn, openAuthed } from '../../../components/research/ReviewUI';
import { notify } from '../../../utils/toast';

const STATUS: Record<string, { label: string; color: string; bg: string }> = {
  active: { label: 'Active', color: RC.green, bg: RC.greenSoft }, pending_vendor: { label: 'Awaiting vendor confirmation', color: RC.amber, bg: RC.amberSoft },
  expired: { label: 'Licence expired', color: RC.red, bg: RC.redSoft }, suspended: { label: 'Suspended', color: RC.grey, bg: RC.greySoft }, revoked: { label: 'Revoked', color: RC.red, bg: RC.redSoft },
};
const ROUTES = [{ key: 'api_key', label: 'A · Institution API key' }, { key: 'sso', label: 'B · Institution sign-in' }, { key: 'link_resolver', label: 'C · Link resolver' }];
const USES: [string, string][] = [['search', 'Run searches'], ['metadata', 'Store titles, authors, identifiers'], ['ai_screening', 'AI second screener may read licensed abstracts'], ['team_share_abstracts', 'Show licensed abstracts to the review team (this institution only)']];
const blank = () => ({ product: 'scopus', route: 'api_key', secrets: {} as Record<string, string>, sso: { type: 'openathens' } as any, resolver: {} as any,
  permitted_uses: { search: true, metadata: true, ai_screening: false, team_share_abstracts: false } as Record<string, boolean>,
  licence_holder: '', licence_start: '', licence_end: '', contact: '', vendor_terms_ref: '', daily_run_limit: '50', confirm_licence: false, confirm_vendor_permits: false });

export default function AccessScreen() {
  const { user } = useAuth();
  const isSuper = (user as any)?.role === 'super_admin' || (user as any)?.is_super_admin;
  const [tab, setTab] = useState<'entries' | 'usage' | 'vendors'>('entries');
  const [data, setData] = useState<any>(null);
  const [usage, setUsage] = useState<any[] | null>(null);
  const [vend, setVend] = useState<any>(null);
  const [form, setForm] = useState<any>(null);
  const [rotate, setRotate] = useState<{ id: string; key: string; token: string } | null>(null);
  const [vref, setVref] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    try { const r = await api.get('/research/access'); setData(r.data); setErr(null); } catch (e) { setErr(errText(e)); }
    try { const v = await api.get('/research/access/vendor-confirmations'); setVend(v.data); } catch { /* optional */ }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  if (err) return (<SafeAreaView style={u.container}><ScreenHeader title="Literature database access" /><Empty icon="lock-closed-outline" title="Not available" body={err} /></SafeAreaView>);
  if (!data) return <Loading />;
  const products = data.products as Record<string, any>;
  const p = form ? products[form.product] : null;
  const preconfirmed: string[] = data.preconfirmed_vendors || [];

  const save = async () => {
    setBusy(true);
    try {
      await api.post('/research/access', { ...form, daily_run_limit: Number(form.daily_run_limit) || 50, licence_start: form.licence_start || null, licence_end: form.licence_end || null });
      setForm(null); load(); notify('Saved', 'The key is stored encrypted for your institution only and will not be shown again.');
    } catch (e) { notify('Not saved', errText(e)); } finally { setBusy(false); }
  };
  const act = (e: any, action: 'suspend' | 'reactivate' | 'revoke') => {
    const run = async () => { try { await api.post(`/research/access/entries/${e.id}/${action}`, { reason: action }); load(); } catch (x) { notify('Error', errText(x)); } };
    if (action === 'revoke') Alert.alert('Revoke this access?', 'The stored key is deleted and cannot be restored. Ask the vendor to revoke it too.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Revoke', style: 'destructive', onPress: run }]);
    else run();
  };
  const doRotate = async () => {
    if (!rotate) return;
    try {
      await api.put(`/research/access/entries/${rotate.id}`, { secrets: { api_key: rotate.key, ...(rotate.token ? { inst_token: rotate.token } : {}) } });
      setRotate(null); load(); notify('Rotated', 'The new key replaces the old one.');
    } catch (e) { notify('Not rotated', errText(e)); }
  };
  const loadUsage = async () => { try { const r = await api.get('/research/access/usage'); setUsage(r.data); } catch (e) { notify('Error', errText(e)); } };
  const setVendor = async (vendor: string, confirmed: boolean) => {
    try { const r = await api.put('/research/access/vendor-confirmations', { vendor, confirmed, reference: vref[vendor] || '' }); setVend(r.data); load(); } catch (e) { notify('Vendor confirmation', errText(e)); }
  };

  return (
    <SafeAreaView style={u.container} edges={['bottom']}>
      <ScreenHeader title="Literature database access" subtitle="Your institution's licences, used for your institution only" testID="sr-access-title" />
      <View style={{ paddingHorizontal: 14, paddingTop: 10 }}>
        <Segmented options={[{ key: 'entries', label: 'Access' }, { key: 'usage', label: 'Usage log' }, { key: 'vendors', label: 'Vendors' }]} value={tab} onChange={v => { setTab(v); if (v === 'usage' && !usage) loadUsage(); }} />
      </View>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ paddingBottom: 120 }} keyboardShouldPersistTaps="handled">
          {tab === 'entries' && (
            <>
              <Card>
                <Text style={u.kv}>Implanr never stores usernames, passwords or browser cookies for database websites. Add an institution-issued API key (Route A), your institution’s sign-in (Route B) so members sign in themselves, or your library’s link resolver (Route C) for full texts.</Text>
                {!form && <PrimaryButton label="Add access" icon="add" onPress={() => setForm(blank())} style={{ marginTop: 10 }} testID="sr-access-add" />}
              </Card>
              {form && p && (
                <Card testID="sr-access-form">
                  <SectionTitle title="New access entry" icon="key-outline" />
                  <Text style={u.label}>Database</Text>
                  <PillSelect options={Object.entries(products).map(([k, v]: any) => ({ key: k, label: v.label }))} value={form.product}
                    onChange={v => setForm({ ...form, product: v, route: products[v].api ? form.route : 'sso', secrets: {} })} />
                  <Text style={[u.label, { marginTop: 10 }]}>Route</Text>
                  <PillSelect options={ROUTES.filter(r => r.key !== 'api_key' || p.api)} value={form.route} onChange={v => setForm({ ...form, route: v })} testID="sr-access-route" />
                  {form.route === 'api_key' && p.secret_fields.map((f: string) => (
                    <Field key={f} label={f === 'inst_token' ? 'Institutional token (optional, Elsevier)' : 'API key'} value={form.secrets[f] || ''} onChangeText={v => setForm({ ...form, secrets: { ...form.secrets, [f]: v.trim() } })} testID={`sr-access-${f}`} />
                  ))}
                  {form.route === 'sso' && (
                    <>
                      <PillSelect options={[{ key: 'openathens', label: 'OpenAthens' }, { key: 'shibboleth', label: 'Shibboleth / INFED' }, { key: 'ezproxy', label: 'EZproxy' }]} value={form.sso.type} onChange={v => setForm({ ...form, sso: { ...form.sso, type: v } })} />
                      <Field label="Entity ID (OpenAthens / Shibboleth)" value={form.sso.entity_id || ''} onChangeText={v => setForm({ ...form, sso: { ...form.sso, entity_id: v } })} />
                      <Field label="Proxy prefix (EZproxy)" value={form.sso.proxy_prefix || ''} onChangeText={v => setForm({ ...form, sso: { ...form.sso, proxy_prefix: v } })} placeholder="https://ezproxy.example.edu/login?url=" />
                      <Field label="Sign-in page URL" value={form.sso.login_url || ''} onChangeText={v => setForm({ ...form, sso: { ...form.sso, login_url: v } })} />
                    </>
                  )}
                  {form.route === 'link_resolver' && (
                    <>
                      <Field label="OpenURL resolver base URL" value={form.resolver.base_url || ''} onChangeText={v => setForm({ ...form, resolver: { ...form.resolver, base_url: v } })} placeholder="https://resolver.example.edu/openurl" />
                      <Field label="Proxy prefix (optional)" value={form.resolver.proxy_prefix || ''} onChangeText={v => setForm({ ...form, resolver: { ...form.resolver, proxy_prefix: v } })} />
                    </>
                  )}
                  <Field label="Licence holder" value={form.licence_holder} onChangeText={v => setForm({ ...form, licence_holder: v })} />
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <View style={{ flex: 1 }}><Field label="Licence start (YYYY-MM-DD)" value={form.licence_start} onChangeText={v => setForm({ ...form, licence_start: v })} /></View>
                    <View style={{ flex: 1 }}><Field label={`Licence end${form.route === 'api_key' ? ' (required)' : ''}`} value={form.licence_end} onChangeText={v => setForm({ ...form, licence_end: v })} /></View>
                  </View>
                  <Field label="Library contact" value={form.contact} onChangeText={v => setForm({ ...form, contact: v })} />
                  <Field label="Vendor terms / permission reference" value={form.vendor_terms_ref} onChangeText={v => setForm({ ...form, vendor_terms_ref: v })} />
                  {form.route === 'api_key' && <Field label="Searches per day (all members)" value={form.daily_run_limit} onChangeText={v => setForm({ ...form, daily_run_limit: v })} keyboardType="number-pad" />}
                  <Text style={[u.label, { marginTop: 4 }]}>Permitted uses</Text>
                  {USES.map(([k, label]) => (
                    <View key={k} style={[u.row, { paddingVertical: 4 }]}>
                      <Text style={{ flex: 1, color: RC.text }}>{label}</Text>
                      <Switch value={!!form.permitted_uses[k]} onValueChange={v => setForm({ ...form, permitted_uses: { ...form.permitted_uses, [k]: v } })} />
                    </View>
                  ))}
                  {form.route === 'api_key' && (
                    <>
                      <View style={[u.row, { paddingVertical: 4 }]}>
                        <Text style={{ flex: 1, color: RC.text }}>The institution holds a current licence and this key was issued to it</Text>
                        <Switch value={form.confirm_licence} onValueChange={v => setForm({ ...form, confirm_licence: v })} testID="sr-access-confirm-licence" />
                      </View>
                      {!preconfirmed.includes(p.vendor) && (
                        <View style={[u.row, { paddingVertical: 4 }]}>
                          <Text style={{ flex: 1, color: RC.text }}>The vendor permits this key to be used through a third-party platform (reference above)</Text>
                          <Switch value={form.confirm_vendor_permits} onValueChange={v => setForm({ ...form, confirm_vendor_permits: v })} testID="sr-access-confirm-vendor" />
                        </View>
                      )}
                    </>
                  )}
                  <View style={{ gap: 8, marginTop: 10 }}>
                    <PrimaryButton label="Save" onPress={save} loading={busy} testID="sr-access-save" />
                    <PrimaryButton label="Cancel" variant="ghost" onPress={() => setForm(null)} />
                  </View>
                </Card>
              )}
              {data.entries.length === 0 && !form && <Empty icon="key-outline" title="No access added" body="Members search free sources directly and are guided to licensed databases." />}
              {data.entries.map((e: any) => {
                const s = STATUS[e.effective_status] || STATUS.active;
                return (
                  <Card key={e.id} testID={`sr-access-entry-${e.product}`}>
                    <SectionTitle title={`${e.product_label} · ${ROUTES.find(r => r.key === e.route)?.label || e.route}`} icon="key-outline" right={<Chip label={s.label} color={s.color} bg={s.bg} small />} />
                    {Object.entries(e.secrets || {}).map(([k, v]: any) => <Row key={k} label={k.replace('_', ' ')} value={v} />)}
                    {e.meta?.sso && <Row label="Sign-in" value={[e.meta.sso.type, e.meta.sso.entity_id, e.meta.sso.proxy_prefix, e.meta.sso.login_url].filter(Boolean).join(' · ')} />}
                    {e.meta?.resolver && <Row label="Resolver" value={e.meta.resolver.base_url || e.meta.resolver.proxy_prefix} />}
                    <Row label="Licence" value={`${e.licence_holder || '—'} · ${e.licence_start || '?'} → ${e.licence_end || 'open'}`} />
                    {e.route === 'api_key' && <Row label="Searches per day" value={e.daily_run_limit} />}
                    <Row label="Permitted" value={USES.filter(([k]) => e.permitted_uses?.[k]).map(([, l]) => l).join('; ') || '—'} />
                    {e.effective_status === 'pending_vendor' && <Text style={[u.kv, { color: RC.amber }]}>Stays inactive until Implanr records {e.vendor_label}’s written confirmation that keys may be used through Implanr.</Text>}
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 6 }}>
                      {e.route === 'api_key' && e.status !== 'revoked' && <SmallBtn label="Rotate key" icon="refresh-outline" onPress={() => setRotate({ id: e.id, key: '', token: '' })} />}
                      {e.status === 'active' && <SmallBtn label="Suspend" onPress={() => act(e, 'suspend')} color={RC.amber} />}
                      {e.status === 'suspended' && <SmallBtn label="Reactivate" onPress={() => act(e, 'reactivate')} color={RC.green} />}
                      {e.status !== 'revoked' && <SmallBtn label="Revoke" onPress={() => act(e, 'revoke')} color={RC.red} testID={`sr-access-revoke-${e.product}`} />}
                    </View>
                    {rotate && rotate.id === e.id && (
                      <View style={{ marginTop: 8 }}>
                        <Field label="New API key" value={rotate.key} onChangeText={v => setRotate(r => (r ? { ...r, key: v.trim() } : r))} />
                        {(products[e.product]?.secret_fields || []).includes('inst_token') && <Field label="New institutional token (optional)" value={rotate.token} onChangeText={v => setRotate(r => (r ? { ...r, token: v.trim() } : r))} />}
                        <PrimaryButton label="Replace key" onPress={doRotate} disabled={!rotate.key} />
                      </View>
                    )}
                  </Card>
                );
              })}
            </>
          )}
          {tab === 'usage' && (
            <Card>
              <SectionTitle title="Who used the institution's access" icon="list-outline" right={<SmallBtn label="CSV" icon="download-outline" onPress={() => openAuthed('/research/access/usage?fmt=csv')} />} />
              {!usage && <Loading />}
              {usage?.length === 0 && <Text style={u.kv}>No searches yet.</Text>}
              {usage?.map((r: any, i: number) => <Text key={i} style={u.kv}>{String(r.at).slice(0, 16)} · {r.user_name} · {r.source} ({r.route}) · {r.n_records} records</Text>)}
            </Card>
          )}
          {tab === 'vendors' && vend && (
            <Card>
              <SectionTitle title="Vendor confirmations (policy §11)" icon="business-outline" />
              <Text style={u.kv}>Keys for vendors not confirmed here stay inactive. NCBI, OpenAlex and Semantic Scholar terms already allow app use. {isSuper ? '' : 'Only the Implanr super admin records confirmations.'}</Text>
              {['elsevier', 'clarivate', 'wiley', 'ebsco', 'wolters_kluwer'].map(v => (
                <View key={v} style={{ marginTop: 10 }}>
                  <View style={u.row}>
                    <Text style={{ flex: 1, fontWeight: '700', color: RC.text }}>{v === 'wolters_kluwer' ? 'Wolters Kluwer' : v[0].toUpperCase() + v.slice(1)}</Text>
                    <Chip label={vend.vendors?.[v] ? 'Confirmed' : 'Not confirmed'} color={vend.vendors?.[v] ? RC.green : RC.grey} bg={vend.vendors?.[v] ? RC.greenSoft : RC.greySoft} small />
                  </View>
                  {vend.refs?.[v]?.reference && <Text style={u.kv}>{vend.refs[v].reference} · {vend.refs[v].by}</Text>}
                  {isSuper && (
                    <>
                      <Field label="Reference to the vendor's written confirmation" value={vref[v] || ''} onChangeText={x => setVref({ ...vref, [v]: x })} />
                      <View style={{ flexDirection: 'row' }}>
                        <SmallBtn label="Mark confirmed" onPress={() => setVendor(v, true)} color={RC.green} />
                        <SmallBtn label="Withdraw" onPress={() => setVendor(v, false)} color={RC.red} />
                      </View>
                    </>
                  )}
                </View>
              ))}
            </Card>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
