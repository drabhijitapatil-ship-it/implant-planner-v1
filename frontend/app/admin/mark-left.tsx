/** "Mark as left": hand over a person's cases, then close the account. */
import { THEME } from '@/constants/theme';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, StyleSheet, Text, TextInput, View } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import ScrollView from '@/components/KeyboardAwareScrollView';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import api from '../../utils/api';
import { isClinic, term } from '../../utils/clinic';
import { downloadAuthenticated } from '../../utils/csvDownload';
import { loadErrorText } from '../../utils/loadError';
import { notify } from '../../utils/toast';
import BackButton from '../../components/BackButton';
import { ErrorState, ListSkeleton } from '../../components/ListState';
import PersonChoice from '../../components/PersonChoice';

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

export default function MarkLeftScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const [d, setD] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState('course_completed');
  const [supervisor, setSupervisor] = useState<string | null>(null);
  const [incharge, setIncharge] = useState<string | null>(null);
  const [completedPg, setCompletedPg] = useState<string | null>(null);
  const [ongoingPg, setOngoingPg] = useState<string | null>(null);
  const [perCase, setPerCase] = useState<Record<string, string>>({});
  const [showCases, setShowCases] = useState(false);
  const [note, setNote] = useState('');
  const [sure, setSure] = useState(false);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState<any>(null);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get(`/continuity/users/${id}/leaving`);
      setD(data);
      setReason(data.user.role === 'student' ? 'course_completed' : 'left_institution');
      setError(null);
    } catch (e: any) { setError(loadErrorText(e)); }
  }, [id]);
  useEffect(() => { load(); }, [load]);

  const logbook = async () => {
    try { await downloadAuthenticated(`${api.defaults.baseURL}/continuity/logbook/${id}`, 'implant-logbook.csv', 'text/csv'); }
    catch (e: any) { notify('Could not download', e?.message || 'Please try again.'); }
  };

  const missing = d ? d.ongoing_student.filter((c: any) => !(perCase[c.id] || ongoingPg)).length : 0;
  const save = async () => {
    setSaving(true);
    try {
      const { data } = await api.post(`/continuity/users/${id}/mark-left`, {
        reason, note: note.trim(), supervisor_to: supervisor, incharge_to: incharge, completed_pg: completedPg, ongoing_pg: ongoingPg, ongoing: perCase,
      });
      setDone(data);
    } catch (e: any) {
      notify('Not saved', e?.response?.data?.detail || 'Please try again.');
      setSure(false);
      load();
    } finally { setSaving(false); }
  };

  const header = (
    <View style={s.header}><BackButton /><Text accessibilityRole="header" style={s.title}>Mark as left</Text></View>
  );
  if (error) return <SafeAreaView style={s.screen}>{header}<ErrorState message={error} onRetry={load} /></SafeAreaView>;
  if (!d) return <SafeAreaView style={s.screen}>{header}<ListSkeleton rows={4} /></SafeAreaView>;

  if (done) {
    return (
      <SafeAreaView style={s.screen}>{header}
        <View style={s.done} testID="mark-left-done">
          <Ionicons name="checkmark-circle" size={52} color={THEME.colors.success} />
          <Text style={s.doneTitle}>{done.message}</Text>
          <Text style={s.body}>{`${plural(done.completed, 'completed case')} and ${plural(done.ongoing, 'ongoing case')} handed over. The account is closed.`}</Text>
          <TouchableOpacity accessibilityRole="button" style={s.secondary} onPress={logbook} testID="download-logbook"><Text style={s.secondaryTxt}>Download their logbook</Text></TouchableOpacity>
          <TouchableOpacity accessibilityRole="button" style={[s.primary, { alignSelf: 'stretch' }]} onPress={() => router.back()}><Text style={s.primaryTxt}>Done</Text></TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  const holdsSupervisor = d.ongoing_supervisor > 0 || d.completed_as_clinician > 0;
  const holdsIncharge = d.ongoing_incharge > 0 || d.completed_as_incharge > 0;
  const onlyIncharge = d.user.role !== 'student' && d.completed_as_clinician === 0;
  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      {header}
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={s.content}>
          <Text style={s.person}>{d.user.name}</Text>
          <Text style={s.body}>{term('Their cases stay with the department. They lose access to all patient records as soon as you confirm.')}</Text>

          <View style={s.chips}>
            {Object.entries(d.reasons as Record<string, string>).map(([k, label]) => (
              <TouchableOpacity key={k} accessibilityRole="radio" accessibilityState={{ checked: reason === k }} onPress={() => setReason(k)} style={[s.chip, reason === k && s.chipOn]} testID={`reason-${k}`}>
                <Text style={[s.chipTxt, reason === k && { color: THEME.colors.textInverse }]}>{term(label)}</Text>
              </TouchableOpacity>
            ))}
          </View>

          {d.completed > 0 && (
            <View style={s.card}>
              <Text accessibilityRole="header" style={s.h2}>{plural(d.completed, 'completed case')}</Text>
              <Text style={s.body}>
                {onlyIncharge ? term('The follow-up team stays the same. Only the In-Charge changes.') : `Follow-up goes to ${d.completed_receivers.map((r: any) => (d.completed_receivers.length > 1 ? `${r.name} (${r.count})` : r.name)).join(', ')}${holdsSupervisor ? ', unless you choose someone below' : ''}. The treatment record keeps the original names.`}
              </Text>
              {!isClinic() && !onlyIncharge && (
                <PersonChoice label="PG student for the visits (optional)" people={d.candidates.students} value={completedPg} onChange={setCompletedPg}
                  emptyLabel="None (the clinician sees the patient)" testID="completed-pg" />
              )}
            </View>
          )}

          {d.ongoing_student.length > 0 && (
            <View style={s.card}>
              <Text accessibilityRole="header" style={s.h2}>{plural(d.ongoing_student.length, 'ongoing case')}</Text>
              <PersonChoice label="New PG student" people={d.candidates.students} value={ongoingPg} onChange={setOngoingPg} emptyLabel="Choose a PG student" testID="ongoing-pg" />
              {d.ongoing_student.length > 1 && (
                <TouchableOpacity accessibilityRole="button" onPress={() => setShowCases(!showCases)} style={s.link} testID="per-case-toggle">
                  <Text style={s.linkTxt}>{showCases ? 'Hide the cases' : 'Choose a different student for some cases'}</Text>
                </TouchableOpacity>
              )}
              {(showCases || d.ongoing_student.length === 1) && d.ongoing_student.map((c: any) => (
                <View key={c.id} style={s.caseRow}>
                  <Text style={s.caseName}>{c.patient_name || 'Unnamed patient'}</Text>
                  <Text style={s.caseSub}>{[c.registration_number, c.case_number, c.procedure_type, String(c.status || '').replace(/_/g, ' ')].filter(Boolean).join('  ·  ')}</Text>
                  {d.ongoing_student.length > 1 && (
                    <PersonChoice label="PG student for this case" people={d.candidates.students} value={perCase[c.id] || null} testID={`case-pg-${c.id}`}
                      onChange={(v) => setPerCase((p) => { const n = { ...p }; if (v) n[c.id] = v; else delete n[c.id]; return n; })} emptyLabel="Same as above" />
                  )}
                </View>
              ))}
            </View>
          )}

          {(holdsSupervisor || holdsIncharge) && (
            <View style={s.card}>
              <Text accessibilityRole="header" style={s.h2}>{term('Faculty places')}</Text>
              {holdsSupervisor && (
                <>
                  {d.ongoing_supervisor > 0 && <Text style={s.body}>{`${plural(d.ongoing_supervisor, 'ongoing case')} under their supervision.`}</Text>}
                  <PersonChoice label={term('New Supervisor')} people={d.candidates.supervisors} value={supervisor} onChange={setSupervisor}
                    emptyLabel={term('Decide later (the In-Charge stands in)')} testID="new-supervisor" />
                </>
              )}
              {holdsIncharge && d.ongoing_incharge > 0 && (
                <Text style={s.body}>{`${plural(d.ongoing_incharge, 'ongoing case')} ${term('with them as In-Charge.')}`}</Text>
              )}
              {holdsIncharge && (
                <PersonChoice label={term('New Implant In-Charge')} people={d.candidates.incharges} value={incharge} onChange={setIncharge}
                  emptyLabel={term('Decide later (the next In-Charge or College Admin stands in)')} testID="new-incharge" />
              )}
            </View>
          )}

          {d.completed + d.ongoing_student.length + d.ongoing_supervisor + d.ongoing_incharge === 0 && (
            <View style={s.card}><Text style={s.body}>They hold no cases, so there is nothing to hand over.</Text></View>
          )}
          {d.active_studies > 0 && (
            <View style={[s.card, { backgroundColor: THEME.colors.warningLight, borderColor: THEME.colors.warningBorder }]}>
              <Text style={s.body}>{`They are also on ${plural(d.active_studies, 'open research study').replace('studys', 'studies')}. Change the study team in the Research Module; this screen does not.`}</Text>
            </View>
          )}

          <Text style={s.label}>Handover note (optional)</Text>
          <TextInput accessibilityLabel="Handover note" style={s.input} multiline maxLength={1000} value={note} onChangeText={setNote}
            placeholder="Anything the next person should know" placeholderTextColor={THEME.colors.placeholder} testID="handover-note" />

          <TouchableOpacity accessibilityRole="button" style={s.secondary} onPress={logbook} testID="download-logbook">
            <Text style={s.secondaryTxt}>Download their logbook (no patient details)</Text>
          </TouchableOpacity>

          {missing > 0 && <Text style={s.warn}>{`Choose a PG student for ${plural(missing, 'ongoing case')} first.`}</Text>}
          {!sure ? (
            <TouchableOpacity accessibilityRole="button" disabled={missing > 0} style={[s.primary, missing > 0 && { opacity: 0.5 }]} onPress={() => setSure(true)} testID="mark-left-next">
              <Text style={s.primaryTxt}>Mark as left</Text>
            </TouchableOpacity>
          ) : (
            <View style={s.card}>
              <Text style={[s.body, { fontWeight: '700', color: THEME.colors.text }]}>{`Close ${d.user.name}'s account and hand over the cases now?`}</Text>
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
                <TouchableOpacity accessibilityRole="button" style={[s.secondary, { flex: 1, marginTop: 0 }]} onPress={() => setSure(false)}><Text style={s.secondaryTxt}>Back</Text></TouchableOpacity>
                <TouchableOpacity accessibilityRole="button" style={[s.primary, { flex: 1, marginTop: 0, backgroundColor: THEME.colors.danger }]} disabled={saving} onPress={save} testID="mark-left-confirm">
                  {saving ? <ActivityIndicator color={THEME.colors.textInverse} /> : <Text style={s.primaryTxt}>Confirm</Text>}
                </TouchableOpacity>
              </View>
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: THEME.colors.background },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10 },
  title: { fontSize: 20, fontWeight: '800', color: THEME.colors.text },
  content: { padding: 16, paddingBottom: 48, width: '100%', maxWidth: 640, alignSelf: 'center' },
  person: { fontSize: 22, fontWeight: '800', color: THEME.colors.text },
  body: { fontSize: 14, lineHeight: 20, color: THEME.colors.textBody, marginTop: 4 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  chip: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 20, borderWidth: 1, borderColor: THEME.colors.borderStrong, backgroundColor: THEME.colors.surface },
  chipOn: { backgroundColor: THEME.colors.primary, borderColor: THEME.colors.primary },
  chipTxt: { fontSize: 13, fontWeight: '700', color: THEME.colors.textBody },
  card: { marginTop: 14, padding: 14, borderRadius: 12, borderWidth: 1, borderColor: THEME.colors.border, backgroundColor: THEME.colors.surface },
  h2: { fontSize: 16, fontWeight: '800', color: THEME.colors.text },
  link: { minHeight: 44, justifyContent: 'center' },
  linkTxt: { fontSize: 13.5, fontWeight: '700', color: THEME.colors.primary },
  caseRow: { borderTopWidth: 1, borderTopColor: THEME.colors.borderLight, paddingTop: 10, marginTop: 10 },
  caseName: { fontSize: 14, fontWeight: '700', color: THEME.colors.text },
  caseSub: { fontSize: 12.5, color: THEME.colors.textMuted, marginTop: 2 },
  label: { fontSize: 13, fontWeight: '700', color: THEME.colors.textBody, marginTop: 16, marginBottom: 6 },
  input: { borderWidth: 1, borderColor: THEME.colors.borderStrong, borderRadius: 10, padding: 10, minHeight: 76, fontSize: 14, color: THEME.colors.text, backgroundColor: THEME.colors.surface, textAlignVertical: 'top' },
  warn: { marginTop: 14, fontSize: 13.5, fontWeight: '700', color: THEME.colors.warning },
  primary: { marginTop: 14, minHeight: 48, borderRadius: 10, backgroundColor: THEME.colors.primary, alignItems: 'center', justifyContent: 'center' },
  primaryTxt: { color: THEME.colors.textInverse, fontSize: 15, fontWeight: '800' },
  secondary: { marginTop: 14, minHeight: 48, borderRadius: 10, borderWidth: 1, borderColor: THEME.colors.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14, backgroundColor: THEME.colors.surface },
  secondaryTxt: { color: THEME.colors.primary, fontSize: 14, fontWeight: '700', textAlign: 'center' },
  done: { alignItems: 'center', padding: 24, gap: 8, width: '100%', maxWidth: 520, alignSelf: 'center' },
  doneTitle: { fontSize: 18, fontWeight: '800', color: THEME.colors.text, textAlign: 'center' },
});
