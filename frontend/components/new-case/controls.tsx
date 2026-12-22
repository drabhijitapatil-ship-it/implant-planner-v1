import { THEME } from '@/constants/theme';
import React, { useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import ScrollView from '@/components/KeyboardAwareScrollView';
import { Ionicons } from '@expo/vector-icons';
import { styles } from './styles';

// ─── Multi-Select Dropdown ─────────────────────────────
export function MultiSelectDropdown({
  label,
  values,
  options,
  onChange,
  placeholder,
  required,
}: {
  label: string;
  values: string[];
  options: string[];
  onChange: (v: string[]) => void;
  placeholder?: string;
  required?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const toggleOption = (opt: string) => {
    if (values.includes(opt)) onChange(values.filter((v) => v !== opt));
    else onChange([...values, opt]);
  };
  return (
    <View style={styles.fieldContainer}>
      <Text style={styles.label}>
        {label}
        {required && <Text style={{ color: THEME.colors.danger }}> *</Text>}
      </Text>
      <TouchableOpacity accessibilityRole="button" style={styles.dropdown} onPress={() => setOpen(!open)}>
        <Text
          style={[
            styles.dropdownText,
            values.length === 0 && { color: THEME.colors.textMuted },
          ]}
          numberOfLines={2}
        >
          {values.length > 0
            ? values.join(", ")
            : placeholder || `Select ${label}`}
        </Text>
        <Ionicons
          name={open ? "chevron-up" : "chevron-down"}
          size={18}
          color={THEME.colors.textSecondary}
        />
      </TouchableOpacity>
      {open && (
        <ScrollView style={styles.dropdownList} nestedScrollEnabled={true}>
          {options.map((opt) => (
            <TouchableOpacity accessibilityRole="checkbox" accessibilityState={{ checked: !!(values.includes(opt)) }}
              key={opt}
              style={[
                styles.dropdownItem,
                values.includes(opt) && styles.dropdownItemActive,
              ]}
              onPress={() => toggleOption(opt)}
            >
              <View
                style={{ flexDirection: "row", alignItems: "center", gap: 8 }}
              >
                <Ionicons
                  name={values.includes(opt) ? "checkbox" : "square-outline"}
                  size={20}
                  color={values.includes(opt) ? THEME.colors.primary : THEME.colors.textMuted}
                />
                <Text
                  style={[
                    styles.dropdownItemText,
                    values.includes(opt) && styles.dropdownItemTextActive,
                  ]}
                >
                  {opt}
                </Text>
              </View>
            </TouchableOpacity>
          ))}
        </ScrollView>
      )}
    </View>
  );
}

// ─── Reusable Dropdown ─────────────────────────────────
export function Dropdown({
  label,
  value,
  options,
  onChange,
  placeholder,
  required,
  testID,
  ...rest
}: {
  label: string;
  value: string;
  options: string[];
  onChange: (v: string) => void;
  placeholder?: string;
  required?: boolean;
  testID?: string;
  // Allow callers to pass a raw `data-testid` (e.g. from JSX literal in maps).
  // Either takes precedence over the auto-generated label-based one.
  [key: string]: any;
}) {
  const [open, setOpen] = useState(false);
  const customTestId = testID || rest["data-testid"];
  const triggerTestId =
    customTestId || `dropdown-${label.toLowerCase().replace(/\s+/g, "-")}`;
  return (
    <View style={styles.fieldContainer}>
      <Text style={styles.label}>
        {label}
        {required && <Text style={{ color: THEME.colors.danger }}> *</Text>}
      </Text>
      <TouchableOpacity accessibilityRole="button"
        style={styles.dropdown}
        onPress={() => setOpen(!open)}
        testID={triggerTestId}
        // RN-Web only converts `testID` → `data-testid`. Set both so Playwright
        // queries that use either selector form succeed.
        // @ts-ignore RN-Web mapping
        data-testid={triggerTestId}
      >
        <Text style={[styles.dropdownText, !value && { color: THEME.colors.textMuted }]}>
          {value || placeholder || `Select ${label}`}
        </Text>
        <Ionicons
          name={open ? "chevron-up" : "chevron-down"}
          size={18}
          color={THEME.colors.textSecondary}
        />
      </TouchableOpacity>
      {open && (
        <ScrollView style={styles.dropdownList} nestedScrollEnabled={true}>
          {options.map((opt) => (
            <TouchableOpacity accessibilityRole="button"
              key={opt}
              style={[
                styles.dropdownItem,
                value === opt && styles.dropdownItemActive,
              ]}
              onPress={() => {
                onChange(opt);
                setOpen(false);
              }}
              testID={`${triggerTestId}-option-${opt.toLowerCase().replace(/\s+/g, "-")}`}
              // @ts-ignore
              data-testid={`${triggerTestId}-option-${opt.toLowerCase().replace(/\s+/g, "-")}`}
            >
              <Text
                style={[
                  styles.dropdownItemText,
                  value === opt && styles.dropdownItemTextActive,
                ]}
              >
                {opt}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      )}
    </View>
  );
}

// ─── Inline Calendar Picker ────────────────────────────
export function CalendarPicker({
  value,
  onChange,
  label,
  required,
}: {
  value: string;
  onChange: (date: string) => void;
  label: string;
  required?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const today = new Date();
  const [viewYear, setViewYear] = useState(
    value ? parseInt(value.split("-")[0]) : today.getFullYear(),
  );
  const [viewMonth, setViewMonth] = useState(
    value ? parseInt(value.split("-")[1]) - 1 : today.getMonth(),
  );

  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const firstDayOfWeek = new Date(viewYear, viewMonth, 1).getDay();
  const dayNames = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
  const monthNames = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
  ];

  const prevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear(viewYear - 1);
    } else setViewMonth(viewMonth - 1);
  };
  const nextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear(viewYear + 1);
    } else setViewMonth(viewMonth + 1);
  };

  const selectDate = (day: number) => {
    const m = String(viewMonth + 1).padStart(2, "0");
    const d = String(day).padStart(2, "0");
    onChange(`${viewYear}-${m}-${d}`);
    setOpen(false);
  };

  const isDisabled = (day: number) => {
    const date = new Date(viewYear, viewMonth, day);
    const todayMidnight = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate(),
    );
    return date < todayMidnight;
  };

  const isSelected = (day: number) => {
    const m = String(viewMonth + 1).padStart(2, "0");
    const d = String(day).padStart(2, "0");
    return value === `${viewYear}-${m}-${d}`;
  };

  const isToday = (day: number) => {
    return (
      day === today.getDate() &&
      viewMonth === today.getMonth() &&
      viewYear === today.getFullYear()
    );
  };

  const cells: (number | null)[] = [];
  for (let i = 0; i < firstDayOfWeek; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);

  return (
    <View style={styles.fieldContainer}>
      <Text style={styles.label}>
        {label}
        {required && <Text style={{ color: THEME.colors.danger }}> *</Text>}
      </Text>
      <TouchableOpacity accessibilityRole="button"
        style={styles.dropdown}
        onPress={() => setOpen(!open)}
        data-testid="calendar-trigger"
      >
        <Text style={[styles.dropdownText, !value && { color: THEME.colors.textMuted }]}>
          {value || "Select Date"}
        </Text>
        <Ionicons name="calendar-outline" size={18} color={THEME.colors.textSecondary} />
      </TouchableOpacity>
      {open && (
        <View style={calStyles.container}>
          <View style={calStyles.header}>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back" onPress={prevMonth} style={calStyles.navBtn}>
              <Ionicons name="chevron-back" size={20} color={THEME.colors.primary} />
            </TouchableOpacity>
            <Text style={calStyles.monthYear}>
              {monthNames[viewMonth]} {viewYear}
            </Text>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Open" onPress={nextMonth} style={calStyles.navBtn}>
              <Ionicons name="chevron-forward" size={20} color={THEME.colors.primary} />
            </TouchableOpacity>
          </View>
          <View style={calStyles.dayNamesRow}>
            {dayNames.map((dn) => (
              <Text key={dn} style={calStyles.dayName}>
                {dn}
              </Text>
            ))}
          </View>
          <View style={calStyles.grid}>
            {cells.map((day, idx) => (
              <TouchableOpacity accessibilityRole="button"
                key={idx}
                style={calStyles.cell}
                disabled={!day || isDisabled(day)}
                onPress={() => day && selectDate(day)}
              >
                {/* iter-241: inner 30×30 circle holds the today-outline /
                    selected-fill so the day numeral sits dead-centre instead
                    of toward the bottom of the parent cell. */}
                <View
                  style={[
                    calStyles.cellInner,
                    !!day && isSelected(day) && calStyles.cellSelected,
                    !!day &&
                      isToday(day) &&
                      !isSelected(day) &&
                      calStyles.cellToday,
                  ]}
                >
                  <Text
                    style={[
                      calStyles.cellText,
                      !!day && isDisabled(day) && calStyles.cellDisabled,
                      !!day && isSelected(day) && calStyles.cellSelectedText,
                      !!day &&
                        isToday(day) &&
                        !isSelected(day) &&
                        calStyles.cellTodayText,
                    ]}
                  >
                    {day || ""}
                  </Text>
                </View>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      )}
    </View>
  );
}

const calStyles = StyleSheet.create({
  // iter-241: tighter padding so the calendar doesn't leave dead white space
  // below the last week of days.
  container: {
    borderWidth: 1,
    borderColor: THEME.colors.borderStrong,
    borderRadius: 10,
    marginTop: 4,
    backgroundColor: THEME.colors.surface,
    paddingHorizontal: 8,
    paddingTop: 10,
    paddingBottom: 6,
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
  },
  navBtn: { padding: 6 },
  monthYear: { fontSize: 15, fontWeight: "700", color: THEME.colors.text },
  dayNamesRow: { flexDirection: "row", marginBottom: 2 },
  dayName: {
    flex: 1,
    textAlign: "center",
    fontSize: 12,
    fontWeight: "600",
    color: THEME.colors.textMuted,
  },
  grid: { flexDirection: "row", flexWrap: "wrap" },
  // iter-241: hard-set cell to a square 38×38 (overrides the aspect-ratio
  // fallback that was rendering inconsistent heights on web and pushing the
  // "today" numeral toward the bottom of its blue outline).
  cell: {
    width: `${100 / 7}%`,
    height: 38,
    justifyContent: "center",
    alignItems: "center",
  },
  cellInner: {
    width: 30,
    height: 30,
    borderRadius: 15,
    justifyContent: "center",
    alignItems: "center",
  },
  cellText: {
    fontSize: 14,
    color: THEME.colors.text,
    textAlign: "center",
    lineHeight: 30,
  },
  cellDisabled: { color: THEME.colors.textMuted },
  cellSelected: { backgroundColor: THEME.colors.primary },
  cellSelectedText: { color: THEME.colors.textInverse, fontWeight: "700" },
  cellToday: { borderWidth: 1.5, borderColor: THEME.colors.primary },
  cellTodayText: { color: THEME.colors.primary, fontWeight: "600" },
});
