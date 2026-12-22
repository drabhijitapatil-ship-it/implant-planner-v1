/**
 * iter-397 — "Existing Patient Detected" banner on the New Procedure form.
 * Fires when the typed registration number matches prior case(s). Lets the
 * clinician auto-fill demographics/medical history and jump to prior cases.
 */
import { THEME } from '@/constants/theme';
import React, { useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { STATUS_LABELS } from '../constants/checklist';

type Props = {
  lookup: { patient: any; cases: any[] };
  autofilled: boolean;
  onAutofill: () => void;
  onDismiss: () => void;
};

export default function ExistingPatientBanner({ lookup, autofilled, onAutofill, onDismiss }: Props) {
  const router = useRouter();
  const [showCases, setShowCases] = useState(false);
  const [lockedNoteFor, setLockedNoteFor] = useState<string | null>(null);
  const p = lookup?.patient || {};
  const cases = lookup?.cases || [];

  return (
    <View style={s.card} testID="existing-patient-banner" data-testid="existing-patient-banner">
      <View style={s.head}>
        <Ionicons name="person-circle-outline" size={22} color={THEME.colors.primaryDark} />
        <View style={{ flex: 1 }}>
          <Text style={s.title}>Existing Patient Detected</Text>
          <Text style={s.sub}>
            {p.patient_name || 'Unknown'}
            {p.age ? ` · ${p.age} yrs` : ''}
            {p.sex ? ` · ${p.sex}` : ''} — {cases.length} previous case{cases.length === 1 ? '' : 's'}
          </Text>
        </View>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close" onPress={onDismiss} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          testID="existing-patient-dismiss-btn" data-testid="existing-patient-dismiss-btn">
          <Ionicons name="close" size={18} color={THEME.colors.textMuted} />
        </TouchableOpacity>
      </View>

      <Text style={s.note}>
        This new implant will be recorded as a separate case linked to this patient's treatment history.
      </Text>

      <View style={s.btnRow}>
        <TouchableOpacity accessibilityRole="button"
          style={[s.fillBtn, autofilled && s.fillBtnDone]}
          onPress={onAutofill}
          disabled={autofilled}
          testID="existing-patient-autofill-btn"
          data-testid="existing-patient-autofill-btn"
        >
          <Ionicons name={autofilled ? 'checkmark-circle' : 'flash-outline'} size={15} color={THEME.colors.textInverse} />
          <Text style={s.fillBtnTxt}>{autofilled ? 'Details auto-filled' : 'Auto-fill patient details'}</Text>
        </TouchableOpacity>
        <TouchableOpacity accessibilityRole="button" style={s.casesBtn} onPress={() => setShowCases(!showCases)}
          testID="existing-patient-toggle-cases" data-testid="existing-patient-toggle-cases">
          <Text style={s.casesBtnTxt}>{showCases ? 'Hide cases' : 'View cases'}</Text>
          <Ionicons name={showCases ? 'chevron-up' : 'chevron-down'} size={14} color={THEME.colors.primaryDark} />
        </TouchableOpacity>
      </View>

      {showCases && cases.map((c, i) => {
        const locked = c.accessible === false;
        return (
        <View key={c.id}>
        <TouchableOpacity accessibilityRole="button"
          style={[s.row, locked && { opacity: 0.75 }]}
          onPress={() => {
            if (locked) { setLockedNoteFor(lockedNoteFor === c.id ? null : c.id); return; }
            router.push(`/procedures/${c.id}`);
          }}
          testID={`existing-patient-case-${c.id}`}
          data-testid={`existing-patient-case-${c.id}`}
        >
          <View style={s.numBubble}><Text style={s.numTxt}>{i + 1}</Text></View>
          <View style={{ flex: 1 }}>
            <Text style={s.rowTitle} numberOfLines={1}>
              {c.implant_procedure_type || 'Implant Treatment'}
              {(c.missing_teeth || []).length ? ` — teeth ${c.missing_teeth.join(', ')}` : ''}
            </Text>
            <Text style={s.rowSub}>
              {c.procedure_date || 'Not scheduled'} · {(STATUS_LABELS as any)[c.status] || c.status}
            </Text>
          </View>
          <Ionicons name={locked ? 'lock-closed' : 'chevron-forward'} size={15} color={THEME.colors.iconMuted} />
        </TouchableOpacity>
        {locked && lockedNoteFor === c.id && (
          <View style={s.lockedNote} testID={`existing-patient-locked-note-${c.id}`}>
            <Text style={s.lockedNoteTxt}>You don't have access to this case. Only its treating team can view it.</Text>
          </View>
        )}
        </View>
      ); })}
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: THEME.colors.primaryLight, borderRadius: 12, padding: 13, marginTop: 4, marginBottom: 14, borderWidth: 1, borderColor: THEME.colors.primaryBorder },
  head: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  title: { fontSize: 14, fontWeight: '800', color: THEME.colors.primaryDark },
  sub: { fontSize: 12, color: THEME.colors.textBody, marginTop: 1.5 },
  note: { fontSize: 12, color: THEME.colors.textSecondary, marginTop: 8, lineHeight: 16 },
  btnRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10 },
  fillBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: THEME.colors.primary, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  fillBtnDone: { backgroundColor: THEME.colors.success },
  fillBtnTxt: { color: THEME.colors.textInverse, fontSize: 12.5, fontWeight: '700' },
  casesBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 8 },
  casesBtnTxt: { color: THEME.colors.primaryDark, fontSize: 12.5, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: THEME.colors.surface, borderRadius: 10, padding: 10, marginTop: 8, borderWidth: 1, borderColor: THEME.colors.border },
  numBubble: { width: 22, height: 22, borderRadius: 11, backgroundColor: THEME.colors.primary, alignItems: 'center', justifyContent: 'center' },
  numTxt: { color: THEME.colors.textInverse, fontSize: 12, fontWeight: '800' },
  rowTitle: { fontSize: 12.5, fontWeight: '700', color: THEME.colors.textBody },
  rowSub: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 2 },
  lockedNote: { backgroundColor: THEME.colors.goldLight, borderRadius: 8, padding: 9, marginTop: 5, borderWidth: 1, borderColor: THEME.colors.goldBorder },
  lockedNoteTxt: { fontSize: 12, color: THEME.colors.brown, lineHeight: 16 },
});
