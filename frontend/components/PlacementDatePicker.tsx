/**
 * iter-350: PlacementDatePicker — a Phase-1-style calendar picker used for
 * the Survival Review "Placement date" field. Matches the visual + UX
 * conventions of the Reschedule modal (react-native-calendars). Renders as:
 *
 *   [ Chevron button showing selected date | 📅 ]  ← tap to toggle
 *
 * On tap the full react-native-calendars grid slides open in a Modal, giving
 * users the same iOS/Android calendar experience they get when picking a
 * procedure date. Web falls back to the same react-native-calendars grid so
 * the picker looks identical across platforms.
 */
import { THEME } from '@/constants/theme';
import React, { useState } from 'react';
import { View, Text, StyleSheet, Modal, Pressable } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { Calendar } from 'react-native-calendars';
import { Ionicons } from '@expo/vector-icons';
import ToastHost from './ToastHost';

type Props = {
  value: string;                         // ISO YYYY-MM-DD or empty
  onChange: (isoDate: string) => void;
  minDate?: string;                      // ISO — earliest date allowed
  maxDate?: string;                      // ISO — latest date allowed
  placeholder?: string;
  testID?: string;
  invalid?: boolean;                     // Red border when true
};

const formatHuman = (iso: string): string => {
  if (!iso) return '';
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  const [y, m, d] = parts;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const mi = parseInt(m, 10) - 1;
  return `${parseInt(d, 10)} ${months[mi] || m} ${y}`;
};

export default function PlacementDatePicker({
  value,
  onChange,
  minDate,
  maxDate,
  placeholder = 'Select placement date',
  testID = 'placement-date-picker',
  invalid = false,
}: Props) {
  const [open, setOpen] = useState(false);
  const displayLabel = value ? formatHuman(value) : placeholder;

  return (
    <View>
      <TouchableOpacity accessibilityRole="button"
        onPress={() => setOpen(true)}
        style={[styles.trigger, invalid && styles.triggerInvalid, !!value && styles.triggerFilled]}
        activeOpacity={0.7}
        testID={testID}
        // @ts-ignore — RN-Web forwards data-* attrs.
        data-testid={testID}
      >
        <Ionicons name="calendar-outline" size={18} color={value ? THEME.colors.primaryDark : THEME.colors.textMuted} />
        <Text style={[styles.triggerText, !value && styles.triggerPlaceholder]}>{displayLabel}</Text>
        <Ionicons name="chevron-down" size={16} color={THEME.colors.textMuted} />
      </TouchableOpacity>

      <Modal transparent visible={open} animationType="fade" onRequestClose={() => setOpen(false)}>
<ToastHost />
        <Pressable accessible={false} style={styles.backdrop} onPress={() => setOpen(false)}>
          <Pressable accessible={false} style={styles.sheet} onPress={(e) => e.stopPropagation()}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Select placement date</Text>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close" onPress={() => setOpen(false)} testID={`${testID}-close`}>
                <Ionicons name="close" size={22} color={THEME.colors.textBody} />
              </TouchableOpacity>
            </View>
            <Calendar
              current={value || undefined}
              minDate={minDate}
              maxDate={maxDate}
              markedDates={value ? { [value]: { selected: true, selectedColor: THEME.colors.primaryDark } } : {}}
              onDayPress={(day: any) => {
                onChange(day.dateString);
                setOpen(false);
              }}
              dayComponent={({ date, state }: any) => {
                const iso = date?.dateString;
                const selected = iso === value;
                const disabled = state === 'disabled';
                return (
                  <TouchableOpacity accessibilityRole="button"
                    disabled={disabled}
                    onPress={() => { onChange(iso); setOpen(false); }}
                    style={[styles.dayCell, selected && styles.dayCellSel]}
                    testID={`date-day-${iso}`}
                    // @ts-ignore — RN-Web forwards data-* attrs.
                    data-testid={`date-day-${iso}`}
                  >
                    <Text style={[
                      styles.dayText,
                      disabled && { color: THEME.colors.borderStrong },
                      state === 'today' && !selected && { color: THEME.colors.primary, fontWeight: '800' },
                      selected && { color: THEME.colors.textInverse },
                    ]}>
                      {date?.day}
                    </Text>
                  </TouchableOpacity>
                );
              }}
              theme={{
                todayTextColor: THEME.colors.primary,
                arrowColor: THEME.colors.primaryDark,
                monthTextColor: THEME.colors.primaryDark,
                textMonthFontWeight: '800',
                textDayFontWeight: '600',
                textDayHeaderFontWeight: '700',
                selectedDayBackgroundColor: THEME.colors.primaryDark,
                selectedDayTextColor: THEME.colors.surface,
              }}
            />
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  trigger: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    borderWidth: 1.5, borderColor: THEME.colors.borderStrong, borderRadius: 10,
    paddingHorizontal: 12, paddingVertical: 12, backgroundColor: THEME.colors.surface,
  },
  triggerFilled: { borderColor: THEME.colors.primaryMuted, backgroundColor: THEME.colors.primarySubtle },
  triggerInvalid: { borderColor: THEME.colors.dangerBorder, backgroundColor: THEME.colors.background },
  triggerText: { flex: 1, fontSize: 14, color: THEME.colors.text, fontWeight: '600' },
  triggerPlaceholder: { color: THEME.colors.textMuted, fontWeight: '400' },
  backdrop: {
    flex: 1, backgroundColor: 'rgba(0,0,0,0.35)',
    alignItems: 'center', justifyContent: 'center', padding: 16,
  },
  sheet: {
    width: '100%', maxWidth: 380, backgroundColor: THEME.colors.surface,
    borderRadius: 16, padding: 12, shadowColor: THEME.colors.black,
    shadowOpacity: 0.2, shadowRadius: 20, elevation: 12,
  },
  sheetHeader: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 6, paddingVertical: 6, marginBottom: 4,
  },
  sheetTitle: { fontSize: 14, fontWeight: '800', color: THEME.colors.primaryDark, letterSpacing: 0.3 },
  dayCell: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  dayCellSel: { backgroundColor: THEME.colors.primaryDark },
  dayText: { fontSize: 14, fontWeight: '600', color: THEME.colors.text },
});
