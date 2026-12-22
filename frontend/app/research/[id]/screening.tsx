/**
 * Research Module — screening list + enrol sheet (S10 / S11).
 * Retrospective pull of the caller's cases; per-rule pass / fail / unknown.
 */
import { THEME } from '@/constants/theme';
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, FlatList, StyleSheet, TextInput, Modal, ScrollView } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import api from '../../../utils/api';
import { RC, Chip, Field, Loading, PillSelect, PrimaryButton, ScreenHeader, Segmented, Empty, errText, u } from '../../../components/research/ResearchUI';
import { notify } from '../../../utils/toast';
import ToastHost from '../../../components/ToastHost';

type Filter = 'all' | 'eligible' | 'needs_review' | 'excluded';
const RES_STYLE: Record<string, { c: string; b: string; l: string }> = {
  eligible: { c: RC.green, b: RC.greenSoft, l: 'Eligible' }, needs_review: { c: RC.amber, b: RC.amberSoft, l: 'Needs review' },
  excluded: { c: RC.red, b: RC.redSoft, l: 'Excluded' },
};

export default function Screening() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [data, setData] = useState<any | null>(null);
  const [study, setStudy] = useState<any | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [sheet, setSheet] = useState<any | null>(null);
  const [ticks, setTicks] = useState<boolean[]>([]);
  const [consent, setConsent] = useState(false);
  const [consentMethod, setConsentMethod] = useState('paper');
  const [consentLang, setConsentLang] = useState('');
  const [override, setOverride] = useState('');
  const [excludeReason, setExcludeReason] = useState('');
  const [mode, setMode] = useState<'enrol' | 'exclude' | 'request'>('enrol');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [c, s] = await Promise.all([api.get(`/research/studies/${id}/candidates`, { params: { limit: 200, search } }), api.get(`/research/studies/${id}`)]);
      setData(c.data); setStudy(s.data);
    } catch (e) { notify('Error', errText(e)); }
  }, [id, search]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);

  if (!data || !study) return <Loading />;
  const checklist = study.eligibility.filter((r: any) => r.mode === 'checklist');
  const isPI = study.my_roles.includes('pi');
  const rows = data.rows.filter((r: any) => filter === 'all' || r.decision === filter);

  const openSheet = (row: any, m: 'enrol' | 'exclude' | 'request') => {
    setSheet(row); setMode(m); setTicks(checklist.map(() => false)); setConsent(false); setOverride(''); setExcludeReason(''); setConsentLang(''); setMessage('');
  };
  const dept = !!data.summary.department_wide;

  const submit = async () => {
    if (!sheet) return;
    setBusy(true);
    try {
      if (mode === 'exclude') {
        await api.post(`/research/studies/${id}/screening/exclude`, { procedure_id: sheet.procedure_id, tooth_number: sheet.tooth_number, reason: excludeReason });
      } else if (mode === 'request') {
        await api.post(`/research/studies/${id}/inclusion-requests`, { procedure_id: sheet.procedure_id, tooth_number: sheet.tooth_number, message, override_reason: override });
        notify('Request sent', `The treating clinician${sheet.treating?.supervisor_name ? 's' : ''} (${[sheet.treating?.student_name, sheet.treating?.supervisor_name].filter(Boolean).join(', ')}) have been notified. The case is enrolled automatically once they confirm the patient's consent.`);
      } else {
        const r = await api.post(`/research/studies/${id}/enrol`, {
          procedure_id: sheet.procedure_id, tooth_number: sheet.tooth_number, checklist_ticked: ticks, consent_confirmed: consent,
          consent_method: consentMethod, consent_language: consentLang, override_reason: override,
        });
        const also = r.data.also_in_studies?.length ? `\n\nNote: this site is also enrolled in ${r.data.also_in_studies.join(', ')} — coordinate radiograph timing (BR-12).` : '';
        notify('Enrolled', `Subject code ${r.data.subject_code}. ${r.data.forms.length} visit forms scheduled.${also}`);
      }
      setSheet(null); load();
    } catch (e) { notify(mode === 'request' ? 'Request not sent' : 'Not enrolled', errText(e)); } finally { setBusy(false); }
  };

  const unexclude = async (row: any) => {
    try { await api.delete(`/research/studies/${id}/screening/exclude`, { params: { procedure_id: row.procedure_id, tooth_number: row.tooth_number } }); load(); }
    catch (e) { notify('Error', errText(e)); }
  };

  const renderRow = ({ item: r }: { item: any }) => {
    const st = RES_STYLE[r.decision] || RES_STYLE.excluded;
    return (
      <View style={s.card} testID={`cand-${r.procedure_id}-${r.tooth_number}`}>
        <View style={u.row}>
          <View style={{ flex: 1 }}>
            <Text style={u.strong}>{r.patient_name || 'Patient identity hidden'} <Text style={{ color: RC.sub, fontWeight: '600' }}>· {r.age ? `${r.age} y` : ''} {r.sex || ''}</Text></Text>
            {dept && (r.treating?.student_name || r.treating?.supervisor_name) && (
              <Text style={s.treatTxt} testID={`treating-${r.procedure_id}-${r.tooth_number}`}><Ionicons name="medkit-outline" size={11} color={RC.sub} /> Treated by {[r.treating.student_name, r.treating.supervisor_name].filter(Boolean).join(' · ')}{r.treating.procedure_date ? ` · ${r.treating.procedure_date}` : ''}</Text>
            )}
            <Text style={u.kv}>Tooth {r.tooth_number}{r.planned_only ? ' (planned)' : ''} · {r.procedure_type}{r.implant?.system ? ` · ${r.implant.brand || ''} ${r.implant.system}` : ''}{r.implant?.insertion_torque_ncm ? ` · ${r.implant.insertion_torque_ncm} Ncm` : ''}</Text>
          </View>
          <Chip label={st.l} color={st.c} bg={st.b} />
        </View>
        <View style={{ marginTop: 8 }}>
          {r.eligibility.rules.filter((x: any) => x.mode === 'query').map((x: any) => (
            <View key={x.index} style={[u.row, { paddingVertical: 2 }]}>
              <Ionicons name={x.result === 'pass' ? 'checkmark-circle' : x.result === 'fail' ? 'close-circle' : 'help-circle'} size={14}
                color={(x.kind === 'include') === (x.result === 'pass') ? RC.green : x.result === 'unknown' ? RC.amber : RC.red} />
              <Text style={s.ruleTxt} numberOfLines={2}>{x.kind === 'exclude' ? 'EXCLUDE if ' : ''}{x.label}{x.result === 'unknown' ? '  (data missing)' : ''}</Text>
            </View>
          ))}
        </View>
        {r.other_studies?.length > 0 && <Text style={s.otherTxt}>Also in: {r.other_studies.join(', ')}</Text>}
        {r.exclusion_reason && <Text style={s.otherTxt}>Excluded manually: {r.exclusion_reason}</Text>}
        {r.inclusion_request && (
          <View style={[s.reqBox, r.inclusion_request.status === 'declined' && { backgroundColor: RC.redSoft, borderColor: THEME.colors.dangerBorder }]} testID={`req-status-${r.procedure_id}-${r.tooth_number}`}>
            <Ionicons name={r.inclusion_request.status === 'declined' ? 'close-circle-outline' : 'time-outline'} size={14} color={r.inclusion_request.status === 'declined' ? RC.red : RC.purple} />
            <Text style={[s.reqTxt, r.inclusion_request.status === 'declined' && { color: RC.red }]}>
              {r.inclusion_request.status === 'declined' ? `Inclusion declined by treating clinician: ${r.inclusion_request.decision_reason || 'no reason given'}` : r.inclusion_request.direction === 'offer' ? 'Offered by the treating clinician — awaiting your team\'s acceptance' : 'Inclusion requested — awaiting the treating clinician\'s consent confirmation'}
            </Text>
          </View>
        )}
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
          {r.exclusion_reason ? (
            <PrimaryButton label="Undo exclusion" variant="outline" onPress={() => unexclude(r)} style={{ flex: 1 }} />
          ) : r.can_enrol_directly === false ? (
            <>
              {r.decision !== 'excluded' && !(r.inclusion_request?.status === 'pending') && (r.decision === 'eligible' || isPI) && (
                <PrimaryButton label={r.inclusion_request?.status === 'declined' ? 'Request again' : 'Request inclusion'} icon="paper-plane-outline" onPress={() => openSheet(r, 'request')} style={{ flex: 1 }} testID={`request-${r.procedure_id}-${r.tooth_number}`} />
              )}
              <PrimaryButton label="Exclude" variant="ghost" onPress={() => openSheet(r, 'exclude')} />
            </>
          ) : (
            <>
              {(r.decision === 'eligible' || isPI) && <PrimaryButton label={r.decision === 'eligible' ? 'Enrol' : 'Enrol (PI override)'} icon="person-add-outline" onPress={() => openSheet(r, 'enrol')} style={{ flex: 1 }} testID={`enrol-${r.procedure_id}-${r.tooth_number}`} />}
              <PrimaryButton label="Exclude" variant="ghost" onPress={() => openSheet(r, 'exclude')} />
            </>
          )}
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={u.container} edges={['bottom']}>
      <ScreenHeader title="Screen & enrol" subtitle={`${study.code} · ${data.summary.cases_scanned} cases scanned`} testID="screening-title" />
      <View style={{ paddingHorizontal: 14, paddingTop: 10 }}>
        <TextInput accessibilityLabel={dept ? 'Search patient (your cases) or clinician name…' : 'Search patient name…'} value={search} onChangeText={setSearch} placeholder={dept ? 'Search patient (your cases) or clinician name…' : 'Search patient name…'} placeholderTextColor={RC.muted} style={u.input} testID="screening-search" />
        <View style={{ height: 8 }} />
        <Segmented value={filter} onChange={setFilter} testID="screening-filter" options={[
          { key: 'all', label: `All ${data.total}` }, { key: 'eligible', label: `Eligible ${data.summary.eligible}` },
          { key: 'needs_review', label: `Review ${data.summary.needs_review}` }, { key: 'excluded', label: `Excl. ${data.summary.excluded + data.summary.manually_excluded}` }]} />
      </View>
      <FlatList data={rows} keyExtractor={r => `${r.procedure_id}-${r.tooth_number}`} renderItem={renderRow} contentContainerStyle={{ paddingBottom: 60 }}
        ListHeaderComponent={dept ? (
          <View style={[s.reqBox, { marginHorizontal: 14, marginTop: 10 }]} testID="dept-banner">
            <Ionicons name="business-outline" size={14} color={RC.purple} />
            <Text style={s.reqTxt}>Department-wide recruitment: cases treated by other clinicians are listed without patient identity. Use Request inclusion — the treating clinician confirms consent and the case is enrolled automatically.</Text>
          </View>
        ) : null}
        ListEmptyComponent={<Empty icon="search-outline" title="No candidate sites" body={`${data.summary.enrolled} already enrolled. ${dept ? 'Cases must be submitted (not draft).' : 'Cases must be submitted (not draft) and within your clinical access.'}`} />} />

      <Modal visible={!!sheet} animationType="slide" transparent onRequestClose={() => setSheet(null)}>
<ToastHost />
        <View style={s.overlay}>
          <View style={s.sheet}>
            <View style={u.row}>
              <Text style={s.sheetTitle}>{mode === 'enrol' ? 'Enrol in study' : mode === 'request' ? 'Request inclusion' : 'Exclude from study'}</Text>
              <View style={{ flex: 1 }} />
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close" onPress={() => setSheet(null)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}><Ionicons name="close" size={22} color={RC.sub} /></TouchableOpacity>
            </View>
            {sheet && <Text style={u.kv}>{sheet.patient_name || 'De-identified case'} · tooth {sheet.tooth_number} · {study.code}</Text>}
            <ScrollView style={{ marginTop: 10, maxHeight: 440 }} keyboardShouldPersistTaps="handled">
              {mode === 'request' ? (
                <>
                  <View style={s.reqBox}>
                    <Ionicons name="information-circle-outline" size={16} color={RC.purple} />
                    <Text style={s.reqTxt}>This case is treated by {[sheet?.treating?.student_name, sheet?.treating?.supervisor_name].filter(Boolean).join(' and ') || 'another clinician'}. They will be asked to confirm the patient's research consent and the clinical checklist; on acceptance the case is enrolled and they can enter visit data for it.</Text>
                  </View>
                  {sheet?.decision !== 'eligible' && (
                    <Field label="PI override reason (eligibility needs review)" value={override} onChangeText={setOverride} multiline placeholder="Why this case should be included despite the rule result" testID="override-reason" />
                  )}
                  <Field label="Message to the treating clinician (optional)" value={message} onChangeText={setMessage} multiline placeholder="e.g. We are collecting CBL at 6/12 months; recall visits can stay with you." testID="request-message" />
                </>
              ) : mode === 'exclude' ? (
                <Field label="Exclusion reason" value={excludeReason} onChangeText={setExcludeReason} multiline placeholder="e.g. Declined consent / active periodontitis at site" testID="exclude-reason" />
              ) : (
                <>
                  {sheet?.decision !== 'eligible' && (
                    <Field label="PI override reason (eligibility not fully met)" value={override} onChangeText={setOverride} multiline placeholder="Why this case is being enrolled despite the rule result" testID="override-reason" />
                  )}
                  {checklist.length > 0 && <Text style={u.label}>Clinical checklist</Text>}
                  {checklist.map((c: any, i: number) => (
                    <TouchableOpacity accessibilityRole="checkbox" accessibilityState={{ checked: !!(ticks[i]) }} key={i} style={s.tickRow} onPress={() => setTicks(t => t.map((x, j) => (j === i ? !x : x)))} testID={`tick-${i}`}>
                      <Ionicons name={ticks[i] ? 'checkbox' : 'square-outline'} size={22} color={ticks[i] ? RC.primary : RC.muted} />
                      <Text style={s.tickTxt}>{c.kind === 'exclude' ? 'Confirmed ABSENT: ' : ''}{c.checklist_text}</Text>
                    </TouchableOpacity>
                  ))}
                  <Text style={[u.label, { marginTop: 10 }]}>Research consent</Text>
                  <PillSelect value={consentMethod} onChange={setConsentMethod} options={[{ key: 'paper', label: 'Paper form signed' }, { key: 'e_consent', label: 'E-consent' }]} />
                  <View style={{ height: 8 }} />
                  <Field label="Consent language" value={consentLang} onChangeText={setConsentLang} placeholder="English / Hindi / Marathi…" />
                  <TouchableOpacity accessibilityRole="checkbox" accessibilityState={{ checked: !!(consent) }} style={s.tickRow} onPress={() => setConsent(c => !c)} testID="consent-tick">
                    <Ionicons name={consent ? 'checkbox' : 'square-outline'} size={22} color={consent ? RC.primary : RC.muted} />
                    <Text style={s.tickTxt}>Patient signed research consent {study.consent_form_version ? `(${study.consent_form_version})` : ''} and understands withdrawal rights.</Text>
                  </TouchableOpacity>
                </>
              )}
            </ScrollView>
            <PrimaryButton label={mode === 'enrol' ? 'Confirm enrolment' : mode === 'request' ? 'Send request' : 'Exclude'} variant={mode === 'exclude' ? 'danger' : 'primary'} onPress={submit} loading={busy} style={{ marginTop: 12 }} testID="confirm-enrol" />
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: THEME.colors.surface, marginHorizontal: 14, marginTop: 10, borderRadius: 14, padding: 14, borderWidth: 1, borderColor: RC.border },
  ruleTxt: { fontSize: 12, color: RC.text, marginLeft: 6, flex: 1 },
  otherTxt: { fontSize: 12, color: RC.amber, marginTop: 6, fontWeight: '600' },
  treatTxt: { fontSize: 12, color: RC.sub, marginTop: 2 },
  reqBox: { flexDirection: 'row', alignItems: 'flex-start', backgroundColor: RC.purpleSoft, borderRadius: 10, padding: 8, marginTop: 8, borderWidth: 1, borderColor: THEME.colors.purpleBorder },
  reqTxt: { flex: 1, marginLeft: 6, fontSize: 12, color: RC.purple, lineHeight: 16 },
  overlay: { flex: 1, backgroundColor: 'rgba(15,25,40,0.45)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: THEME.colors.surface, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 18, paddingBottom: 30 },
  sheetTitle: { fontSize: 17, fontWeight: '800', color: RC.text },
  tickRow: { flexDirection: 'row', alignItems: 'flex-start', paddingVertical: 8, minHeight: 44 },
  tickTxt: { flex: 1, marginLeft: 10, fontSize: 13, color: RC.text, lineHeight: 18 },
});
