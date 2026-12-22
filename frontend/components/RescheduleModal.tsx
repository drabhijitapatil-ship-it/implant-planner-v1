import { THEME } from '@/constants/theme';
import React, { useMemo, useState } from 'react';
import { View, Text, Modal, TextInput, StyleSheet, ActivityIndicator, Platform, KeyboardAvoidingView } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import ScrollView from '@/components/KeyboardAwareScrollView';
import { Ionicons } from '@expo/vector-icons';
import { format } from 'date-fns';
import { Calendar } from 'react-native-calendars';
import api from '../utils/api';
import { notify } from '../utils/toast';
import ToastHost from './ToastHost';

// iter-269 / iter-273: shared modal used from both the My Cases three-dot
// menu and the case-detail screen to reschedule a case. Validation rules
// mirror the server: Sundays blocked, Saturdays restricted to the
// 10:00 slot. iter-273: KeyboardAvoidingView so the form lifts above the
// keyboard and the date input is now a tap-to-open inline calendar.
const TIME_SLOTS: { label: string; value: string }[] = [
  { label: '10:00 AM', value: '10:00' },
  { label: '2:00 PM', value: '14:00' },
];

const isoToday = () => format(new Date(), 'yyyy-MM-dd');

// iter-275: normalise stored time strings to a comparable 24h "HH:MM" form so
// "10:00 AM", "10:00", "2:00 PM", "14:00" all collapse to the same key.
const normaliseTime = (raw: string): string => {
  if (!raw) return '';
  const trimmed = raw.trim();
  const m = trimmed.match(/^(\d{1,2}):(\d{2})\s*(am|pm)?$/i);
  if (!m) return trimmed;
  let h = parseInt(m[1], 10);
  const mm = m[2];
  const suffix = m[3]?.toLowerCase();
  if (suffix === 'pm' && h < 12) h += 12;
  if (suffix === 'am' && h === 12) h = 0;
  return `${String(h).padStart(2, '0')}:${mm}`;
};

export default function RescheduleModal({
  visible,
  procedureId,
  patientName,
  currentDate,
  currentTime,
  onClose,
  onRescheduled,
}: {
  visible: boolean;
  procedureId: string;
  patientName?: string;
  currentDate?: string;
  currentTime?: string;
  onClose: () => void;
  onRescheduled?: () => void;
}) {
  const [newDate, setNewDate] = useState<string>(currentDate || isoToday());
  const [newTime, setNewTime] = useState<string>(currentTime || '10:00');
  const [reason, setReason] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [showCalendar, setShowCalendar] = useState(false);
  // Department slot setup for the picked date (mode, that day's slots, seats per
  // slot, full slots) — scoped to THIS case's department, excluding the case itself.
  type DayInfo = { mode: 'default' | 'custom' | 'open'; daySlots: { time: string; label: string }[];
    full: Record<string, any>; counts: Record<string, number>; seats: number };
  const [dayInfo, setDayInfo] = useState<DayInfo | null>(null);
  // Month occupancy for the calendar dots: date -> { booked, capacity }.
  const [monthMap, setMonthMap] = useState<Record<string, { booked: number; capacity: number | null }>>({});
  const [calMonth, setCalMonth] = useState<string>((currentDate || isoToday()).slice(0, 7));

  // Reset state every time the modal is re-opened so we don't carry
  // over a half-typed reason from a previous attempt.
  React.useEffect(() => {
    if (visible) {
      setNewDate(currentDate || isoToday());
      setNewTime(currentTime || '10:00');
      setReason('');
      setSubmitting(false);
      setShowCalendar(false);
      setCalMonth((currentDate || isoToday()).slice(0, 7));
    }
  }, [visible, currentDate, currentTime]);

  React.useEffect(() => {
    if (!visible || !/^\d{4}-\d{2}-\d{2}$/.test(newDate)) return;
    let cancelled = false;
    api.get(`/procedures/slots/${newDate}`, { params: { procedure_id: procedureId } })
      .then(({ data }) => {
        if (cancelled) return;
        setDayInfo({
          mode: data?.mode || 'default',
          daySlots: data?.day_slots || [],
          full: data?.booked_slots || {},
          counts: data?.slot_counts || {},
          seats: data?.seats_per_slot || 1,
        });
      })
      .catch(() => { if (!cancelled) setDayInfo(null); });
    return () => { cancelled = true; };
  }, [visible, newDate, procedureId]);

  React.useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    api.get(`/procedures/slots-month/${calMonth}`)
      .then(({ data }) => {
        if (cancelled) return;
        const m: Record<string, { booked: number; capacity: number | null }> = {};
        for (const [d, v] of Object.entries<any>(data?.days || {})) {
          m[d] = { booked: v?.booked ?? Object.keys(v?.slots || {}).length, capacity: v?.capacity ?? v?.total ?? null };
        }
        // Replace this month outright so deleted / cancelled bookings drop off.
        setMonthMap((prev) => {
          const next: typeof prev = {};
          for (const [d, v] of Object.entries(prev)) if (!d.startsWith(`${calMonth}-`)) next[d] = v;
          return { ...next, ...m };
        });
      })
      .catch(() => {}); // best-effort — calendar still works without dots
    return () => { cancelled = true; };
  }, [visible, calMonth]);

  const mode = dayInfo?.mode || 'default';
  const seats = dayInfo?.seats || 1;
  const fmt12 = (t: string) => {
    const [h, mi] = t.split(':').map(Number);
    return `${h % 12 || 12}:${String(mi || 0).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
  };
  // Time choices for the picked date, following the department's slot mode.
  const timeSlots = useMemo(() => {
    if (mode === 'custom') return (dayInfo?.daySlots || []).map((x) => ({ value: x.time, label: x.label || fmt12(x.time) }));
    if (mode === 'open') return Array.from({ length: 11 }, (_, i) => {
      const t = `${String(8 + i).padStart(2, '0')}:00`;
      return { value: t, label: fmt12(t) };
    });
    const d = new Date(`${newDate}T00:00:00`);
    return d.getDay() === 6 ? TIME_SLOTS.filter((x) => x.value === '10:00') : TIME_SLOTS;
  }, [mode, dayInfo, newDate]);

  const dateError = useMemo(() => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(newDate)) {
      return 'Pick a valid date';
    }
    const d = new Date(`${newDate}T00:00:00`);
    if (Number.isNaN(d.getTime())) return 'Pick a valid date';
    if (mode === 'default') {
      if (d.getDay() === 0) return 'Sundays are not available for scheduling';
      if (d.getDay() === 6 && newTime !== '10:00') return 'Saturdays only allow the 10:00 AM slot';
    }
    if (dayInfo && timeSlots.length === 0) return 'No procedure slots are configured for this day';
    if (dayInfo && mode !== 'open' && !timeSlots.some((x) => x.value === newTime)) return 'Pick one of the time slots below';
    return null;
  }, [newDate, newTime, mode, dayInfo, timeSlots]);

  const sameAsCurrent = newDate === currentDate && newTime === currentTime;

  const canSubmit =
    !!newDate && !!newTime && reason.trim().length >= 3 && !dateError && !sameAsCurrent && !submitting;

  // Calendar markings: density dot + selected highlight. We compute the
  // dot per date — 1 booking = amber (partial), 2+ = red (full). Saturdays
  // only allow 1 slot so a single booking already saturates the day.
  const markedDates = useMemo(() => {
    const m: Record<string, any> = {};
    for (const [date, v] of Object.entries(monthMap)) {
      if (!v.booked) continue;
      const full = v.capacity != null && v.booked >= v.capacity;
      m[date] = { marked: true, dotColor: full ? THEME.colors.danger : THEME.colors.goldBright };
    }
    if (newDate) {
      m[newDate] = { ...(m[newDate] || {}), selected: true, selectedColor: THEME.colors.primary };
    }
    return m;
  }, [monthMap, newDate]);

  // Full = every seat of that slot is taken (open mode: the server checks overlaps).
  const isSlotBooked = (slotValue: string): boolean =>
    !!dayInfo && dayInfo.mode !== 'open' && !!dayInfo.full[normaliseTime(slotValue)];
  const seatsUsed = (slotValue: string): number => dayInfo?.counts[normaliseTime(slotValue)] || 0;

  const minDate = isoToday();

  const prettyDate = (() => {
    if (!newDate) return 'Pick a date';
    const d = new Date(`${newDate}T00:00:00`);
    if (Number.isNaN(d.getTime())) return newDate;
    return format(d, 'EEE, MMM d, yyyy');
  })();

  const onSubmit = async () => {
    if (!canSubmit) return;
    setSubmitting(true);
    try {
      await api.post(`/procedures/${procedureId}/reschedule`, {
        procedure_date: newDate,
        procedure_time: newTime,
        reason: reason.trim(),
      });
      notify('Rescheduled', `${patientName || 'Case'} moved to ${prettyDate} at ${newTime}.`);
      onRescheduled?.();
      onClose();
    } catch (e: any) {
      const detail = e?.response?.data?.detail || 'Failed to reschedule. Please try again.';
      notify('Could not reschedule', String(detail));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
<ToastHost />
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={s.backdrop}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 0}
      >
        <View style={s.sheet} testID="reschedule-modal">
          <View style={s.header}>
            <View style={{ flex: 1 }}>
              <Text style={s.title}>Reschedule surgery</Text>
              {patientName ? <Text style={s.subtitle} numberOfLines={1}>{patientName}</Text> : null}
            </View>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }} testID="reschedule-close">
              <Ionicons name="close" size={22} color={THEME.colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 8 }}>
            {currentDate ? (
              <View style={s.currentRow}>
                <Ionicons name="calendar-outline" size={16} color={THEME.colors.textMuted} />
                <Text style={s.currentTxt}>
                  Current: <Text style={{ fontWeight: '700' }}>{currentDate} {currentTime ? `at ${currentTime}` : ''}</Text>
                </Text>
              </View>
            ) : null}

            <Text style={s.label}>New date</Text>
            <TouchableOpacity accessibilityRole="button"
              style={[s.dateRow, dateError && s.inputError]}
              onPress={() => setShowCalendar(v => !v)}
              activeOpacity={0.7}
              testID="reschedule-date-open"
            >
              <Ionicons name="calendar-outline" size={18} color={THEME.colors.primary} />
              <Text style={s.dateRowTxt}>{prettyDate}</Text>
              <Ionicons name={showCalendar ? 'chevron-up' : 'chevron-down'} size={18} color={THEME.colors.iconMuted} />
            </TouchableOpacity>

            {showCalendar ? (
              <View style={s.calendarWrap} testID="reschedule-calendar">
                <Calendar
                  minDate={minDate}
                  current={newDate || minDate}
                  markedDates={markedDates}
                  disabledDaysIndexes={mode === 'default' ? [0] /* block Sundays */ : []}
                  onMonthChange={(mo: any) => setCalMonth(`${mo.year}-${String(mo.month).padStart(2, '0')}`)}
                  onDayPress={(day: any) => {
                    setNewDate(day.dateString);
                    setShowCalendar(false);
                  }}
                  theme={{
                    selectedDayBackgroundColor: THEME.colors.primary,
                    todayTextColor: THEME.colors.primary,
                    arrowColor: THEME.colors.primary,
                    textDayFontWeight: '500',
                    textMonthFontWeight: '700',
                    textMonthFontSize: 14,
                    textDayHeaderFontWeight: '600',
                  }}
                  firstDay={1}
                />
                <View style={s.legendRow} data-testid="reschedule-density-legend">
                  <View style={s.legendItem}>
                    <View style={[s.legendDot, { backgroundColor: THEME.colors.goldBright }]} />
                    <Text style={s.legendTxt}>Partially booked</Text>
                  </View>
                  <View style={s.legendItem}>
                    <View style={[s.legendDot, { backgroundColor: THEME.colors.danger }]} />
                    <Text style={s.legendTxt}>OT full</Text>
                  </View>
                  <View style={s.legendItem}>
                    <View style={[s.legendDot, { backgroundColor: THEME.colors.borderStrong }]} />
                    <Text style={s.legendTxt}>Free</Text>
                  </View>
                </View>
              </View>
            ) : null}

            <Text style={s.label}>New time</Text>
            <View style={s.slotRow}>
              {timeSlots.map(slot => {
                const active = newTime === slot.value;
                const booked = isSlotBooked(slot.value);
                return (
                  <TouchableOpacity accessibilityRole="button"
                    key={slot.value}
                    style={[s.slot, active && s.slotActive, booked && !active && s.slotBooked]}
                    onPress={() => setNewTime(slot.value)}
                    testID={`reschedule-slot-${slot.value}`}
                  >
                    <Text style={[s.slotTxt, active && s.slotTxtActive]}>{slot.label}</Text>
                    <View style={[
                      s.slotStatusChip,
                      booked ? s.slotStatusChipBooked : s.slotStatusChipFree,
                      active && s.slotStatusChipOnActive,
                    ]}>
                      <View style={[
                        s.slotStatusDot,
                        { backgroundColor: booked ? THEME.colors.danger : THEME.colors.success },
                      ]} />
                      <Text style={[
                        s.slotStatusTxt,
                        { color: active ? THEME.colors.textInverse : booked ? THEME.colors.danger : THEME.colors.success },
                      ]}>{booked ? (seats > 1 ? 'Full' : 'Booked') : seats > 1 && seatsUsed(slot.value) > 0 ? `${seatsUsed(slot.value)}/${seats}` : 'Free'}</Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>

            {dateError ? (
              <View style={s.errorRow}>
                <Ionicons name="alert-circle" size={14} color={THEME.colors.danger} />
                <Text style={s.errorTxt}>{dateError}</Text>
              </View>
            ) : null}

            <Text style={s.label}>Reason for reschedule <Text style={s.required}>*</Text></Text>
            <TextInput accessibilityLabel="Reason for reschedule"
              value={reason}
              onChangeText={setReason}
              placeholder="e.g. Patient requested due to travel, equipment delay…"
              placeholderTextColor={THEME.colors.placeholder}
              style={[s.input, s.textarea]}
              multiline
              numberOfLines={3}
              data-testid="reschedule-reason-input"
              testID="reschedule-reason-input"
            />
            <Text style={s.helper}>Visible on the case audit trail and shared with assigned stakeholders.</Text>
          </ScrollView>

          <View style={s.footer}>
            <TouchableOpacity accessibilityRole="button" style={s.cancelBtn} onPress={onClose} disabled={submitting} testID="reschedule-cancel">
              <Text style={s.cancelTxt}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button"
              style={[s.submitBtn, !canSubmit && s.submitBtnDisabled]}
              onPress={onSubmit}
              disabled={!canSubmit}
              testID="reschedule-submit"
            >
              {submitting ? (
                <ActivityIndicator color={THEME.colors.textInverse} />
              ) : (
                <>
                  <Ionicons name="checkmark-circle" size={18} color={THEME.colors.textInverse} />
                  <Text style={s.submitTxt}>Confirm reschedule</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(15,25,40,0.45)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: THEME.colors.surface,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 22,
    maxHeight: '92%',
  },
  header: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  title: { fontSize: 17, fontWeight: '800', color: THEME.colors.text },
  subtitle: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 2 },
  currentRow: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: THEME.colors.surfaceMuted, paddingHorizontal: 10, paddingVertical: 8,
    borderRadius: 8, marginTop: 6, marginBottom: 4,
  },
  currentTxt: { fontSize: 12, color: THEME.colors.textBody },
  label: { fontSize: 12, fontWeight: '700', color: THEME.colors.textBody, marginTop: 14, marginBottom: 6, textTransform: 'uppercase', letterSpacing: 0.5 },
  required: { color: THEME.colors.danger },
  dateRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    borderWidth: 1, borderColor: THEME.colors.borderStrong, borderRadius: 10,
    paddingHorizontal: 12, paddingVertical: 12, backgroundColor: THEME.colors.surfaceSubtle,
  },
  dateRowTxt: { flex: 1, fontSize: 14, color: THEME.colors.text, fontWeight: '600' },
  calendarWrap: {
    marginTop: 8,
    borderRadius: 10,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: THEME.colors.border,
  },
  legendRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 14,
    paddingHorizontal: 10,
    paddingVertical: 8,
    backgroundColor: THEME.colors.surfaceSubtle,
    borderTopWidth: 1,
    borderTopColor: THEME.colors.borderLight,
  },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  legendTxt: { fontSize: 12, color: THEME.colors.textSecondary, fontWeight: '600' },
  input: {
    borderWidth: 1, borderColor: THEME.colors.borderStrong, borderRadius: 10,
    paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, color: THEME.colors.text,
    backgroundColor: THEME.colors.surfaceSubtle,
  },
  inputError: { borderColor: THEME.colors.dangerBorder, backgroundColor: THEME.colors.background },
  textarea: { minHeight: 80, textAlignVertical: 'top' },
  helper: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 6 },
  slotRow: { flexDirection: 'row', gap: 10 },
  slot: {
    flex: 1, paddingVertical: 10, alignItems: 'center', gap: 4,
    borderWidth: 1, borderColor: THEME.colors.borderStrong, borderRadius: 10, backgroundColor: THEME.colors.surfaceSubtle,
  },
  slotActive: { backgroundColor: THEME.colors.primary, borderColor: THEME.colors.primary },
  slotBooked: { borderColor: THEME.colors.dangerBorder, backgroundColor: THEME.colors.background },
  slotTxt: { fontSize: 13, fontWeight: '700', color: THEME.colors.textBody },
  slotTxtActive: { color: THEME.colors.textInverse },
  slotStatusChip: {
    flexDirection: 'row', alignItems: 'center', gap: 3,
    paddingHorizontal: 6, paddingVertical: 2, borderRadius: 8,
  },
  slotStatusChipFree: { backgroundColor: THEME.colors.successLight },
  slotStatusChipBooked: { backgroundColor: THEME.colors.dangerLight },
  slotStatusChipOnActive: { backgroundColor: 'rgba(255,255,255,0.18)' },
  slotStatusDot: { width: 6, height: 6, borderRadius: 3 },
  slotStatusTxt: { fontSize: 12, fontWeight: '700', letterSpacing: 0.4 },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 },
  errorTxt: { fontSize: 12, color: THEME.colors.danger, fontWeight: '600' },
  footer: { flexDirection: 'row', gap: 10, marginTop: 18 },
  cancelBtn: { flex: 1, paddingVertical: 12, alignItems: 'center', borderRadius: 10, borderWidth: 1, borderColor: THEME.colors.borderStrong },
  cancelTxt: { fontSize: 14, fontWeight: '700', color: THEME.colors.textBody },
  submitBtn: {
    flex: 1.4, paddingVertical: 12, alignItems: 'center', borderRadius: 10,
    backgroundColor: THEME.colors.primary, flexDirection: 'row', justifyContent: 'center', gap: 6,
  },
  submitBtnDisabled: { backgroundColor: THEME.colors.iconMuted },
  submitTxt: { fontSize: 14, fontWeight: '700', color: THEME.colors.textInverse },
});
