/**
 * Nurse day view (UI/UX plan item 10). Top of the nurse home: the day's
 * patients in chair order, each with the two things a nurse prepares —
 * the consent form and the autoclaved instruments — as large controls that
 * work with gloves. Today / Tomorrow switch to prepare ahead.
 */
import React, { useCallback, useMemo, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { addDays, format } from 'date-fns';
import api from '../utils/api';
import AutoclaveRow, { InstrumentsAutoclaved, isAutoclaveLocked } from './AutoclaveRow';
import { THEME } from '../constants/theme';

type C = {
  id: string; patient_name: string; patient_id?: string; student_name?: string; implant_procedure_type?: string;
  status: string; procedure_date: string; procedure_time: string; consent_uploaded: boolean; instruments_autoclaved?: InstrumentsAutoclaved;
};

export function timeKey(t: string): number {
  const m = (t || '').trim().toUpperCase().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/);
  if (!m) return 24 * 60;
  let h = parseInt(m[1], 10) % (m[3] ? 12 : 24);
  if (m[3] === 'PM') h += 12;
  return h * 60 + parseInt(m[2], 10);
}
function fmtTime(t: string): string {
  const k = timeKey(t);
  if (k >= 24 * 60) return t || '—';
  const h = Math.floor(k / 60), mm = String(k % 60).padStart(2, '0');
  return `${h % 12 === 0 ? 12 : h % 12}:${mm} ${h >= 12 ? 'PM' : 'AM'}`;
}

export function daySummary(list: C[]) {
  const consent = list.filter((c) => !c.consent_uploaded).length;
  const trays = list.filter((c) => !c.instruments_autoclaved?.marked && !isAutoclaveLocked(c.procedure_date, c.procedure_time)).length;
  return { patients: list.length, consent, trays };
}

export default function NurseTodayPanel({ router }: { router: any }) {
  const [all, setAll] = useState<C[] | null>(null);
  const [error, setError] = useState(false);
  const [offset, setOffset] = useState<0 | 1>(0);

  const load = useCallback(async () => {
    try {
      const r = await api.get('/procedures/nurse/consent-cases');
      setAll(r.data?.cases || []);
      setError(false);
    } catch {
      setError(true);
      setAll((a) => a || []);
    }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const day = addDays(new Date(), offset);
  const dayStr = format(day, 'yyyy-MM-dd');
  const list = useMemo(
    () => (all || []).filter((c) => c.procedure_date === dayStr).sort((a, b) => timeKey(a.procedure_time) - timeKey(b.procedure_time)),
    [all, dayStr],
  );
  const sum = daySummary(list);
  const setAutoclave = (id: string, next: InstrumentsAutoclaved) =>
    setAll((a) => (a || []).map((c) => (c.id === id ? { ...c, instruments_autoclaved: next } : c)));

  return (
    <View style={s.wrap} testID="nurse-today"
      // @ts-ignore RNW passes through
      data-testid="nurse-today">
      <View style={s.headRow}>
        <View style={{ flex: 1 }}>
          <Text style={s.h1} accessibilityRole="header">{offset === 0 ? 'Today' : 'Tomorrow'}</Text>
          <Text style={s.date}>{format(day, 'EEEE d MMMM')}</Text>
        </View>
        <View style={s.seg} accessibilityRole="tablist">
          {(['Today', 'Tomorrow'] as const).map((l, i) => (
            <TouchableOpacity key={l} accessibilityRole="tab" accessibilityState={{ selected: offset === i }} aria-selected={offset === i}
              onPress={() => setOffset(i as 0 | 1)} style={[s.segBtn, offset === i && s.segOn]} testID={`nurse-day-${l.toLowerCase()}`}>
              <Text style={[s.segText, offset === i && s.segTextOn]}>{l}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {all === null ? (
        <ActivityIndicator color={THEME.colors.primary} style={{ marginVertical: 24 }} />
      ) : (
        <>
          <Text style={s.summary} testID="nurse-day-summary" accessibilityLiveRegion="polite">
            {sum.patients === 0
              ? `No patients scheduled ${offset === 0 ? 'today' : 'tomorrow'}.`
              : `${sum.patients} ${sum.patients === 1 ? 'patient' : 'patients'} · ${sum.consent ? `${sum.consent} consent${sum.consent > 1 ? 's' : ''} pending` : 'all consents in'} · ${sum.trays ? `${sum.trays} instrument set${sum.trays > 1 ? 's' : ''} to autoclave` : 'instruments ready'}`}
          </Text>
          {error && <Text style={s.err}>Could not refresh. Showing what was last loaded.</Text>}
          {list.map((c) => (
            <View key={c.id} style={s.card} testID={`nurse-case-${c.id}`}>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel={`${fmtTime(c.procedure_time)}, ${c.patient_name}, open case`}
                onPress={() => router.push(`/procedures/${c.id}`)} style={s.cardHead}>
                <Text style={s.time}>{fmtTime(c.procedure_time)}</Text>
                <View style={{ flex: 1 }}>
                  <Text style={s.name} numberOfLines={1}>{c.patient_name}</Text>
                  <Text style={s.meta} numberOfLines={1}>{[c.implant_procedure_type, c.student_name].filter(Boolean).join(' · ')}</Text>
                </View>
                <Ionicons name="chevron-forward" size={22} color={THEME.colors.textMuted} />
              </TouchableOpacity>
              <TouchableOpacity accessibilityRole="button"
                accessibilityLabel={c.consent_uploaded ? 'Consent form uploaded' : 'Consent form pending, open the case to upload it'}
                onPress={() => router.push(`/procedures/${c.id}`)}
                style={[s.big, c.consent_uploaded ? s.bigOk : s.bigWarn]} testID={`nurse-consent-${c.id}`}>
                <Ionicons name={c.consent_uploaded ? 'checkmark-circle' : 'document-attach-outline'} size={24} color={c.consent_uploaded ? THEME.colors.teal : THEME.colors.warning} />
                <Text style={[s.bigText, { color: c.consent_uploaded ? THEME.colors.teal : THEME.colors.warning }]}>
                  {c.consent_uploaded ? 'Consent form uploaded' : 'Consent pending: upload'}
                </Text>
              </TouchableOpacity>
              <AutoclaveRow caseId={c.id} procedureDate={c.procedure_date} procedureTime={c.procedure_time}
                marked={!!c.instruments_autoclaved?.marked} markedAt={c.instruments_autoclaved?.marked_at}
                onToggled={(next) => setAutoclave(c.id, next)} style={s.autoclave} />
            </View>
          ))}
        </>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { marginHorizontal: 16, marginBottom: 16, backgroundColor: THEME.colors.surface, borderRadius: THEME.radii.lg, padding: 16, borderWidth: 1, borderColor: THEME.colors.border, ...THEME.shadows.sm },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  h1: { fontSize: 22, fontWeight: '800', color: THEME.colors.text },
  date: { fontSize: 14, color: THEME.colors.textSecondary, marginTop: 2 },
  seg: { flexDirection: 'row', backgroundColor: THEME.colors.surfaceSubtle, borderRadius: THEME.radii.full, padding: 3, borderWidth: 1, borderColor: THEME.colors.border },
  segBtn: { paddingHorizontal: 14, minHeight: 40, justifyContent: 'center', borderRadius: THEME.radii.full },
  segOn: { backgroundColor: THEME.colors.primary },
  segText: { fontSize: 14, fontWeight: '700', color: THEME.colors.textSecondary },
  segTextOn: { color: THEME.colors.textInverse },
  summary: { fontSize: 15, color: THEME.colors.text, fontWeight: '600', marginTop: 12, marginBottom: 4 },
  err: { fontSize: 13, color: THEME.colors.danger, marginTop: 4 },
  card: { marginTop: 12, borderRadius: THEME.radii.md, borderWidth: 1, borderColor: THEME.colors.border, padding: 12, gap: 10, backgroundColor: THEME.colors.surface },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52 },
  time: { fontSize: 18, fontWeight: '800', color: THEME.colors.primaryDark, minWidth: 84 },
  name: { fontSize: 18, fontWeight: '700', color: THEME.colors.text },
  meta: { fontSize: 14, color: THEME.colors.textSecondary, marginTop: 2 },
  big: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56, borderRadius: THEME.radii.md, paddingHorizontal: 14, borderWidth: 1.5 },
  bigOk: { backgroundColor: THEME.colors.successLight, borderColor: THEME.colors.successBorder },
  bigWarn: { backgroundColor: THEME.colors.warningLight, borderColor: THEME.colors.warning },
  bigText: { fontSize: 16, fontWeight: '700' },
  autoclave: { minHeight: 56 },
});
