/**
 * iter-398 — "Possible Existing Patient" banner fired by an exact patient-NAME
 * match on the New Procedure form. Because different patients can share a
 * name, nothing is linked until the clinician confirms via "Auto-fill patient
 * details"; the Cancel tab rejects the match entirely.
 */
import { THEME } from '@/constants/theme';
import React, { useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { STATUS_LABELS } from '../constants/checklist';

type PatientEntry = {
  registration_number: string;
  patient: any;
  cases: any[];
  cases_count: number;
  latest_case_id: string;
};

type Props = {
  lookup: { patients: PatientEntry[] };
  name: string;
  onConfirmAutofill: (entry: PatientEntry) => void;
  onCancel: () => void;
};

export default function PatientNameMatchBanner({ lookup, name, onConfirmAutofill, onCancel }: Props) {
  const router = useRouter();
  const patients = lookup?.patients || [];
  const [selectedIdx, setSelectedIdx] = useState<number>(patients.length === 1 ? 0 : -1);
  const [showCases, setShowCases] = useState(false);
  const [lockedNoteFor, setLockedNoteFor] = useState<string | null>(null);
  const sel = selectedIdx >= 0 ? patients[selectedIdx] : null;

  return (
    <View style={s.card} testID="name-match-banner" data-testid="name-match-banner">
      <View style={s.head}>
        <Ionicons name="people-outline" size={21} color={THEME.colors.warning} />
        <View style={{ flex: 1 }}>
          <Text style={s.title}>Possible Existing Patient</Text>
          <Text style={s.sub}>
            {patients.length} patient{patients.length === 1 ? '' : 's'} named "{name}" found in records
          </Text>
        </View>
      </View>

      {!sel && (
        <>
          <Text style={s.note}>Select the matching patient, or cancel if this is a different person.</Text>
          {patients.map((p, i) => (
            <TouchableOpacity accessibilityRole="button"
              key={p.registration_number || i}
              style={s.row}
              onPress={() => { setSelectedIdx(i); setShowCases(false); }}
              testID={`name-match-patient-${i}`}
              data-testid={`name-match-patient-${i}`}
            >
              <Ionicons name="person-outline" size={16} color={THEME.colors.warning} />
              <View style={{ flex: 1 }}>
                <Text style={s.rowTitle}>Reg. No. {p.registration_number || '—'}</Text>
                <Text style={s.rowSub}>
                  {p.patient?.age ? `${p.patient.age} yrs · ` : ''}{p.patient?.sex ? `${p.patient.sex} · ` : ''}
                  {p.cases_count} case{p.cases_count === 1 ? '' : 's'}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={15} color={THEME.colors.iconMuted} />
            </TouchableOpacity>
          ))}
        </>
      )}

      {sel && (
        <>
          <View style={s.selBox}>
            <Text style={s.rowTitle}>
              {sel.patient?.patient_name}
              {sel.patient?.age ? ` · ${sel.patient.age} yrs` : ''}
              {sel.patient?.sex ? ` · ${sel.patient.sex}` : ''}
            </Text>
            <Text style={s.rowSub}>Reg. No. {sel.registration_number || '—'} · {sel.cases_count} previous case{sel.cases_count === 1 ? '' : 's'}</Text>
          </View>
          <Text style={s.note}>
            If this is the same patient, auto-fill copies their details (including registration number) and links this new implant to their treatment history.
          </Text>
          <View style={s.btnRow}>
            <TouchableOpacity accessibilityRole="button" style={s.fillBtn} onPress={() => onConfirmAutofill(sel)}
              testID="name-match-autofill-btn" data-testid="name-match-autofill-btn">
              <Ionicons name="flash-outline" size={15} color={THEME.colors.textInverse} />
              <Text style={s.fillBtnTxt}>Auto-fill patient details</Text>
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" style={s.ghostBtn} onPress={() => setShowCases(!showCases)}
              testID="name-match-toggle-cases" data-testid="name-match-toggle-cases">
              <Text style={s.ghostBtnTxt}>{showCases ? 'Hide cases' : 'View cases'}</Text>
              <Ionicons name={showCases ? 'chevron-up' : 'chevron-down'} size={14} color={THEME.colors.warning} />
            </TouchableOpacity>
            {patients.length > 1 && (
              <TouchableOpacity accessibilityRole="button" style={s.ghostBtn} onPress={() => { setSelectedIdx(-1); setShowCases(false); }}
                testID="name-match-back-btn" data-testid="name-match-back-btn">
                <Text style={s.ghostBtnTxt}>Change</Text>
              </TouchableOpacity>
            )}
          </View>
          {showCases && sel.cases.map((c, i) => {
            const locked = (c as any).accessible === false;
            return (
            <View key={c.id}>
            <TouchableOpacity accessibilityRole="button" style={[s.row, locked && { opacity: 0.75 }]}
              onPress={() => {
                if (locked) { setLockedNoteFor(lockedNoteFor === c.id ? null : c.id); return; }
                router.push(`/procedures/${c.id}`);
              }}
              testID={`name-match-case-${c.id}`} data-testid={`name-match-case-${c.id}`}>
              <View style={s.numBubble}><Text style={s.numTxt}>{i + 1}</Text></View>
              <View style={{ flex: 1 }}>
                <Text style={s.rowTitle} numberOfLines={1}>
                  {c.implant_procedure_type || 'Implant Treatment'}
                  {(c.missing_teeth || []).length ? ` — teeth ${c.missing_teeth.join(', ')}` : ''}
                </Text>
                <Text style={s.rowSub}>{c.procedure_date || 'Not scheduled'} · {(STATUS_LABELS as any)[c.status] || c.status}</Text>
              </View>
              <Ionicons name={locked ? 'lock-closed' : 'chevron-forward'} size={15} color={locked ? THEME.colors.iconMuted : THEME.colors.iconMuted} />
            </TouchableOpacity>
            {locked && lockedNoteFor === c.id && (
              <View style={s.lockedNote} testID={`name-match-locked-note-${c.id}`}>
                <Text style={s.lockedNoteTxt}>You don't have access to this case. Only its treating team can view it.</Text>
              </View>
            )}
            </View>
          ); })}
        </>
      )}

      <TouchableOpacity accessibilityRole="button" style={s.cancelBtn} onPress={onCancel}
        testID="name-match-cancel-btn" data-testid="name-match-cancel-btn">
        <Ionicons name="close-circle-outline" size={15} color={THEME.colors.danger} />
        <Text style={s.cancelBtnTxt}>Cancel — different patient</Text>
      </TouchableOpacity>
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: THEME.colors.goldLight, borderRadius: 12, padding: 13, marginTop: 4, marginBottom: 14, borderWidth: 1, borderColor: THEME.colors.goldBorder },
  head: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  title: { fontSize: 14, fontWeight: '800', color: THEME.colors.warning },
  sub: { fontSize: 12, color: THEME.colors.brown, marginTop: 1.5 },
  note: { fontSize: 12, color: THEME.colors.brown, marginTop: 8, lineHeight: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: THEME.colors.surface, borderRadius: 10, padding: 10, marginTop: 8, borderWidth: 1, borderColor: THEME.colors.goldBorder },
  selBox: { backgroundColor: THEME.colors.surface, borderRadius: 10, padding: 10, marginTop: 10, borderWidth: 1, borderColor: THEME.colors.goldBorder },
  rowTitle: { fontSize: 12.5, fontWeight: '700', color: THEME.colors.textBody },
  rowSub: { fontSize: 12, color: THEME.colors.brown, marginTop: 2 },
  btnRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10, flexWrap: 'wrap' },
  fillBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: THEME.colors.warning, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  fillBtnTxt: { color: THEME.colors.textInverse, fontSize: 12.5, fontWeight: '700' },
  ghostBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 8 },
  ghostBtnTxt: { color: THEME.colors.warning, fontSize: 12.5, fontWeight: '700' },
  numBubble: { width: 22, height: 22, borderRadius: 11, backgroundColor: THEME.colors.warning, alignItems: 'center', justifyContent: 'center' },
  numTxt: { color: THEME.colors.textInverse, fontSize: 12, fontWeight: '800' },
  cancelBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, marginTop: 11, paddingVertical: 7, borderRadius: 999, borderWidth: 1, borderColor: THEME.colors.dangerBorder, backgroundColor: THEME.colors.surface },
  cancelBtnTxt: { color: THEME.colors.danger, fontSize: 12.5, fontWeight: '700' },
  lockedNote: { backgroundColor: THEME.colors.surface, borderRadius: 8, padding: 9, marginTop: 5, borderWidth: 1, borderColor: THEME.colors.goldBorder },
  lockedNoteTxt: { fontSize: 12, color: THEME.colors.brown, lineHeight: 16 },
});
