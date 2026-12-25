/** Case ID format: the Implanr default, or the college's own prefix and count.
 *  The server checks every choice and works out the next ID (backend/case_number.py). */
import { THEME } from '@/constants/theme';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import ScrollView from '@/components/KeyboardAwareScrollView';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import api from '../../utils/api';
import { loadErrorText } from '../../utils/loadError';
import { notify } from '../../utils/toast';
import BackButton from '../../components/BackButton';
import { ErrorState, ListSkeleton } from '../../components/ListState';

type Form = { style: 'implanr' | 'own'; prefix: string; include_year: boolean; digits: number; separator: string; start: string };
const DIGITS = [3, 4, 5, 6];
const SEPARATORS = [{ v: '-', label: 'Dash  -' }, { v: '/', label: 'Slash  /' }];

const formOf = (d: any): Form => d.format.style === 'own'
  ? { style: 'own', prefix: d.format.prefix, include_year: d.format.include_year, digits: d.format.digits, separator: d.format.separator, start: '' }
  : { style: 'implanr', prefix: d.suggested_prefix || '', include_year: true, digits: 4, separator: '-', start: '' };
const bodyOf = (f: Form) => f.style === 'implanr' ? { style: 'implanr' }
  : { style: 'own', prefix: f.prefix, include_year: f.include_year, digits: f.digits, separator: f.separator, ...(f.start ? { start_from: Number(f.start) } : {}) };

export default function CaseIdScreen() {
  const [d, setD] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  // `next` is the server's answer for exactly the form on screen, or null while asking.
  const [next, setNext] = useState<{ example?: string; problem?: string } | null>(null);
  const [sure, setSure] = useState(false);
  const [saving, setSaving] = useState(false);
  const ask = useRef(0);

  const show = (data: any) => { setD(data); setForm(formOf(data)); setSure(false); setError(null); };
  const load = useCallback(async () => {
    try { show((await api.get('/organizations/me/case-id-format')).data); }
    catch (e: any) { setError((e?.response?.status === 403 && e.response.data?.detail) || loadErrorText(e)); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const key = form ? JSON.stringify(bodyOf(form)) : '';
  useEffect(() => {
    if (!key) return;
    const mine = ++ask.current;
    setNext(null);
    const t = setTimeout(async () => {
      try {
        const { data } = await api.post('/organizations/me/case-id-format/check', JSON.parse(key));
        if (mine === ask.current) setNext({ example: data.example });
      } catch (e: any) {
        const detail = e?.response?.data?.detail;
        if (mine === ask.current) setNext({ problem: typeof detail === 'string' ? detail : e?.response ? 'Check the format and the start number.' : 'Could not reach the server. Check your connection.' });
      }
    }, 350);
    return () => clearTimeout(t);
  }, [key]);

  // Shown under the prefix too, because the preview may be below the fold.
  const prefixProblem = next?.problem && /prefix|letter/i.test(next.problem) ? next.problem : null;
  const edit = (patch: Partial<Form>) => { setForm((f) => (f ? { ...f, ...patch } : f)); setSure(false); };
  const changed = !!d && !!form && key !== JSON.stringify(bodyOf(formOf(d))) && !(form.style === 'implanr' && d.format.style === 'implanr');

  const save = async () => {
    setSaving(true);
    try {
      show((await api.put('/organizations/me/case-id-format', JSON.parse(key))).data);
      notify('Saved', 'New cases will use this format.');
    } catch (e: any) {
      const detail = e?.response?.data?.detail;
      notify('Could not save', typeof detail === 'string' ? detail : 'Please try again.');
    } finally { setSaving(false); }
  };

  const choice = (style: Form['style'], title: string, help: string) => (
    <TouchableOpacity accessibilityRole="radio" accessibilityState={{ checked: form?.style === style, disabled: !d.can_edit }} disabled={!d.can_edit}
      style={s.choice} onPress={() => edit({ style })} testID={`case-id-${style}`}>
      <Ionicons name={form?.style === style ? 'radio-button-on' : 'radio-button-off'} size={22} color={THEME.colors.primary} />
      <View style={{ flex: 1 }}>
        <Text style={s.choiceTitle}>{title}</Text>
        <Text style={s.help}>{help}</Text>
      </View>
    </TouchableOpacity>
  );
  const chip = (on: boolean, label: string, onPress: () => void, testID: string) => (
    <TouchableOpacity key={testID} accessibilityRole="radio" accessibilityState={{ checked: on }} disabled={!d.can_edit} style={[s.chip, on && s.chipOn]} onPress={onPress} testID={testID}>
      <Text style={[s.chipTxt, on && { color: THEME.colors.textInverse }]}>{label}</Text>
    </TouchableOpacity>
  );

  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      <View style={s.header}>
        <BackButton fallbackHref="/(tabs)/profile" />
        <Text accessibilityRole="header" style={s.title}>Case ID format</Text>
      </View>
      {error ? <ErrorState message={error} onRetry={load} /> : !d || !form ? <ListSkeleton /> : (
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
            <Text style={s.body}>Every new case gets a Case ID automatically. It has no patient details and never changes. Your own registration number stays as it is.</Text>

            <View style={s.card}>
              {choice('implanr', 'Implanr default', `Next: ${d.default_example}. One running number shared by everyone on Implanr.`)}
              <View style={s.line} />
              {choice('own', 'Your own format', 'Your own prefix and running number.')}

              {form.style === 'own' && (
                <View style={s.fields}>
                  <Text style={s.label}>Prefix</Text>
                  <TextInput accessibilityLabel="Prefix" value={form.prefix} editable={d.can_edit} maxLength={10} autoCapitalize="characters" autoCorrect={false}
                    onChangeText={(v) => edit({ prefix: v.toUpperCase().replace(/[^A-Z0-9]/g, '') })} placeholder="e.g. BVDC" placeholderTextColor={THEME.colors.placeholder}
                    style={s.input} testID="case-id-prefix" />
                  {prefixProblem ? <Text style={[s.help, { color: THEME.colors.danger, fontWeight: '600' }]}>{prefixProblem}</Text>
                    : <Text style={s.help}>2 to 10 letters or numbers. It stays yours: no other organization can use it.</Text>}

                  <View style={s.switchRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={[s.label, { marginTop: 0, marginBottom: 0 }]}>Include the year</Text>
                      <Text style={s.help}>{form.include_year ? 'The count starts again from 1 every January.' : 'One continuous count.'}</Text>
                    </View>
                    <Switch accessibilityLabel="Include the year" value={form.include_year} disabled={!d.can_edit} onValueChange={(v) => edit({ include_year: v, start: '' })} testID="case-id-year" />
                  </View>

                  <Text style={s.label}>Digits in the number</Text>
                  <View style={s.chips}>{DIGITS.map((n) => chip(form.digits === n, String(n), () => edit({ digits: n }), `case-id-digits-${n}`))}</View>

                  <Text style={s.label}>Between the parts</Text>
                  <View style={s.chips}>{SEPARATORS.map((x) => chip(form.separator === x.v, x.label, () => edit({ separator: x.v }), `case-id-sep-${x.v === '-' ? 'dash' : 'slash'}`))}</View>

                  <Text style={s.label}>Next number (optional)</Text>
                  <TextInput accessibilityLabel="Next number" value={form.start} editable={d.can_edit} maxLength={6} keyboardType="number-pad"
                    onChangeText={(v) => edit({ start: v.replace(/\D/g, '').replace(/^0+/, '') })} placeholder="Continue the count" placeholderTextColor={THEME.colors.placeholder} style={s.input} testID="case-id-start" />
                  <Text style={s.help}>To carry on from your own register, enter the next number there.</Text>
                </View>
              )}
            </View>

            <View style={[s.preview, !!next?.problem && s.previewBad]} testID="case-id-preview" accessibilityLiveRegion="polite">
              <Text style={s.previewLabel}>{next?.problem ? 'This format cannot be used' : 'Your next case will be'}</Text>
              {!next ? <ActivityIndicator color={THEME.colors.primary} style={{ alignSelf: 'flex-start', marginTop: 6 }} />
                : next.problem ? <Text style={s.problem}>{next.problem}</Text> : <Text style={s.example}>{next.example}</Text>}
            </View>

            {!d.can_edit ? <Text style={s.help}>Only your organization's admin can change this.</Text>
              : changed && !!next?.example && (!sure ? (
                <TouchableOpacity accessibilityRole="button" style={s.primary} onPress={() => setSure(true)} testID="case-id-save">
                  <Text style={s.primaryTxt}>Save format</Text>
                </TouchableOpacity>
              ) : (
                <View style={s.card}>
                  <Text style={[s.body, { fontWeight: '700', color: THEME.colors.text }]}>{`Number new cases from ${next.example}?`}</Text>
                  <Text style={s.help}>Cases that already have an ID keep it.</Text>
                  <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
                    <TouchableOpacity accessibilityRole="button" style={[s.secondary, { flex: 1 }]} onPress={() => setSure(false)}><Text style={s.secondaryTxt}>Back</Text></TouchableOpacity>
                    <TouchableOpacity accessibilityRole="button" style={[s.primary, { flex: 1, marginTop: 0 }]} disabled={saving} onPress={save} testID="case-id-confirm">
                      {saving ? <ActivityIndicator color={THEME.colors.textInverse} /> : <Text style={s.primaryTxt}>Confirm</Text>}
                    </TouchableOpacity>
                  </View>
                </View>
              ))}
            {!!d.updated_by && !!d.updated_at && (
              <Text style={[s.help, { marginTop: 16 }]}>{`Last changed by ${d.updated_by} on ${new Date(d.updated_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}`}</Text>
            )}
          </ScrollView>
        </KeyboardAvoidingView>
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: THEME.colors.background },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10 },
  title: { fontSize: 20, fontWeight: '800', color: THEME.colors.text },
  content: { padding: 16, paddingBottom: 48, width: '100%', maxWidth: 640, alignSelf: 'center' },
  body: { fontSize: 14, lineHeight: 20, color: THEME.colors.textBody },
  help: { fontSize: 12.5, lineHeight: 18, color: THEME.colors.textMuted, marginTop: 4 },
  card: { marginTop: 14, padding: 14, borderRadius: 12, borderWidth: 1, borderColor: THEME.colors.border, backgroundColor: THEME.colors.surface },
  line: { height: 1, backgroundColor: THEME.colors.borderLight, marginVertical: 6 },
  choice: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, minHeight: 48, paddingVertical: 6 },
  choiceTitle: { fontSize: 15, fontWeight: '700', color: THEME.colors.text },
  fields: { borderTopWidth: 1, borderTopColor: THEME.colors.borderLight, marginTop: 8 },
  label: { fontSize: 13, fontWeight: '700', color: THEME.colors.textBody, marginTop: 16, marginBottom: 6 },
  input: { borderWidth: 1, borderColor: THEME.colors.borderStrong, borderRadius: 10, paddingHorizontal: 12, minHeight: 46, fontSize: 15, color: THEME.colors.text, backgroundColor: THEME.colors.surface },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 16 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 44, minWidth: 48, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, borderRadius: 22, borderWidth: 1, borderColor: THEME.colors.borderStrong, backgroundColor: THEME.colors.surface },
  chipOn: { backgroundColor: THEME.colors.primary, borderColor: THEME.colors.primary },
  chipTxt: { fontSize: 14, fontWeight: '700', color: THEME.colors.textBody },
  preview: { marginTop: 14, padding: 14, borderRadius: 12, backgroundColor: THEME.colors.primaryLight, minHeight: 74 },
  previewBad: { backgroundColor: THEME.colors.dangerLight },
  previewLabel: { fontSize: 13, color: THEME.colors.textBody },
  example: { fontSize: 22, fontWeight: '800', color: THEME.colors.primaryDark, marginTop: 4 },
  problem: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: THEME.colors.danger, marginTop: 4 },
  primary: { marginTop: 14, minHeight: 48, borderRadius: 10, backgroundColor: THEME.colors.primary, alignItems: 'center', justifyContent: 'center' },
  primaryTxt: { color: THEME.colors.textInverse, fontSize: 15, fontWeight: '800' },
  secondary: { minHeight: 48, borderRadius: 10, borderWidth: 1, borderColor: THEME.colors.primary, alignItems: 'center', justifyContent: 'center', backgroundColor: THEME.colors.surface },
  secondaryTxt: { color: THEME.colors.primary, fontSize: 14, fontWeight: '700' },
});
