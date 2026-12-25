/** Change who looks after a case: its Phase 5 team, or the missing person of an ongoing case. */
import { THEME } from '@/constants/theme';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, StyleSheet, Text, TextInput, View } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import ScrollView from '@/components/KeyboardAwareScrollView';
import { Ionicons } from '@expo/vector-icons';
import api from '../utils/api';
import { isClinic, term } from '../utils/clinic';
import { notify } from '../utils/toast';
import PersonChoice from './PersonChoice';
import ToastHost from './ToastHost';

const MONTHS = [3, 4, 6, 12];

export default function CaseTeamModal({ procedureId, onClose, onSaved }: { procedureId: string; onClose: () => void; onSaved: (data: any) => void }) {
  const [data, setData] = useState<any>(null);
  const [clinician, setClinician] = useState<string | null>(null);
  const [incharge, setIncharge] = useState<string | null>(null);
  const [pg, setPg] = useState<string | null>(null);
  const [months, setMonths] = useState(6);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    api.get(`/continuity/cases/${procedureId}`).then(({ data: d }) => {
      if (!alive) return;
      setData(d);
      setClinician(d.team.needs_clinician || (!d.completed && d.flags.supervisor) ? null : d.team.clinician?.id || null);
      setIncharge(d.team.needs_incharge || (!d.completed && d.flags.incharge) ? null : d.team.incharge?.id || null);
      setPg(!d.completed && d.flags.student ? null : d.team.pg?.id || null);
      setMonths(d.recall?.recall_months || 6);
    }).catch((e) => { notify('Could not load', e?.response?.data?.detail || 'Please try again.'); onClose(); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [procedureId]);

  const save = async () => {
    setSaving(true);
    try {
      const body: any = { reason: reason.trim() };
      if (data.can_change_faculty) {
        if (clinician) body.clinician_id = clinician;
        if (incharge) body.incharge_id = incharge;
      }
      if (data.completed) { body.pg_id = pg || ''; body.recall_months = months; } else if (data.flags.student && pg) body.pg_id = pg;
      const res = await api.post(`/continuity/cases/${procedureId}/assign`, body);
      notify('Saved', term('The follow-up team is updated.'));
      onSaved(res.data);
      onClose();
    } catch (e: any) {
      notify('Not saved', e?.response?.data?.detail || 'Please try again.');
    } finally { setSaving(false); }
  };

  const showPg = data && !isClinic() && (data.completed || data.flags.student);
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <ToastHost />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={s.overlay}>
        <View style={s.sheet} testID="case-team-modal">
          <View style={s.head}>
            <Text accessibilityRole="header" style={s.title}>{data && !data.completed ? term('Assign this case') : 'Follow-up team'}</Text>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={s.close}>
              <Ionicons name="close" size={22} color={THEME.colors.textBody} />
            </TouchableOpacity>
          </View>
          {!data ? <ActivityIndicator style={{ margin: 32 }} color={THEME.colors.primary} /> : (
            <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ paddingBottom: 12 }}>
              {data.completed && (
                <Text style={s.help}>
                  {term(`Treated by ${data.treating.student || data.treating.supervisor || 'the original team'}. Changing the follow-up team does not change the treatment record.`)}
                </Text>
              )}
              {data.can_change_faculty && (data.completed || data.flags.supervisor) && (
                <PersonChoice label={data.completed ? 'Follow-up clinician' : term('Supervisor')} people={data.candidates.supervisors} value={clinician}
                  onChange={setClinician} emptyLabel="Choose a person" testID="team-clinician" />
              )}
              {data.can_change_faculty && (data.completed || data.flags.incharge) && (
                <PersonChoice label={term('Implant In-Charge')} people={data.candidates.incharges} value={incharge} onChange={setIncharge}
                  emptyLabel="Choose a person" testID="team-incharge" />
              )}
              {showPg && (
                <PersonChoice label={data.completed ? 'PG student for the visits' : 'PG student'} people={data.candidates.students} value={pg} onChange={setPg}
                  emptyLabel={data.completed ? 'None (the clinician sees the patient)' : 'Choose a PG student'} testID="team-pg" />
              )}
              {data.completed && (
                <>
                  <Text style={s.label}>Recall every</Text>
                  <View style={s.chips}>
                    {Array.from(new Set([...MONTHS, months])).sort((a, b) => a - b).map((m) => (
                      <TouchableOpacity key={m} accessibilityRole="radio" accessibilityState={{ checked: months === m }} onPress={() => setMonths(m)}
                        style={[s.chip, months === m && s.chipOn]} testID={`recall-${m}`}>
                        <Text style={[s.chipTxt, months === m && { color: THEME.colors.textInverse }]}>{m} months</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </>
              )}
              <Text style={s.label}>Reason (optional)</Text>
              <TextInput accessibilityLabel="Reason for the change" style={s.input} value={reason} onChangeText={setReason} maxLength={300} multiline />
            </ScrollView>
          )}
          <TouchableOpacity accessibilityRole="button" style={[s.save, (!data || saving) && { opacity: 0.6 }]} disabled={!data || saving} onPress={save} testID="case-team-save">
            {saving ? <ActivityIndicator color={THEME.colors.textInverse} /> : <Text style={s.saveTxt}>Save</Text>}
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const s = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(15,23,42,0.5)', justifyContent: 'flex-end' },
  sheet: { maxHeight: '88%', backgroundColor: THEME.colors.surface, borderTopLeftRadius: 18, borderTopRightRadius: 18, padding: 16, paddingBottom: 28, width: '100%', maxWidth: 640, alignSelf: 'center' },
  head: { flexDirection: 'row', alignItems: 'center' },
  title: { flex: 1, fontSize: 18, fontWeight: '800', color: THEME.colors.text },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  help: { fontSize: 13, lineHeight: 19, color: THEME.colors.textSecondary },
  label: { fontSize: 13, fontWeight: '700', color: THEME.colors.textBody, marginTop: 14, marginBottom: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 20, borderWidth: 1, borderColor: THEME.colors.borderStrong },
  chipOn: { backgroundColor: THEME.colors.primary, borderColor: THEME.colors.primary },
  chipTxt: { fontSize: 13, fontWeight: '700', color: THEME.colors.textBody },
  input: { borderWidth: 1, borderColor: THEME.colors.borderStrong, borderRadius: 10, padding: 10, minHeight: 60, fontSize: 14, color: THEME.colors.text, textAlignVertical: 'top' },
  save: { marginTop: 8, minHeight: 48, borderRadius: 10, backgroundColor: THEME.colors.primary, alignItems: 'center', justifyContent: 'center' },
  saveTxt: { color: THEME.colors.textInverse, fontSize: 15, fontWeight: '800' },
});
