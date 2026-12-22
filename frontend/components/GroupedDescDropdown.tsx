/**
 * iter-Feb-2026 — GroupedDescDropdown.
 *
 * Single-select scrollable dropdown that renders options in labelled
 * groups and shows a short clinical description under each option label.
 *
 * Used for the new Single-Conventional-Implant workflow:
 *   - Type of Provisional (Phase 1 + Phase 2 Step 2)
 *   - Abutment Type / Type of Retention / Crown Material (Phase 1 + Phase 4 Step 1)
 *
 * The list is capped in height and scrolls internally so the parent
 * form does not visually explode when the picker is expanded.
 */
import { THEME } from '@/constants/theme';
import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
} from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import ScrollView from '@/components/KeyboardAwareScrollView';
import { Ionicons } from '@expo/vector-icons';
import type { GroupedOptions, OptionDesc } from '../constants/singleConventional';

type Props = {
  label?: string;
  required?: boolean;
  value: string;
  onChange: (v: string) => void;
  /** Either a grouped list (with section headers) OR a flat list. */
  groups?: GroupedOptions;
  options?: OptionDesc[];
  placeholder?: string;
  testID?: string;
  disabled?: boolean;
  /** Optional cap on scroll height (default 320). */
  maxHeight?: number;
};

export default function GroupedDescDropdown({
  label,
  required,
  value,
  onChange,
  groups,
  options,
  placeholder = 'Select…',
  testID,
  disabled,
  maxHeight = 320,
}: Props) {
  const [open, setOpen] = useState(false);

  const activeDescription = useMemo(() => {
    if (!value) return '';
    if (groups) {
      for (const g of groups) {
        const hit = g.options.find(o => o.label === value);
        if (hit) return hit.description;
      }
    }
    if (options) {
      const hit = options.find(o => o.label === value);
      if (hit) return hit.description;
    }
    return '';
  }, [value, groups, options]);

  return (
    <View style={styles.wrap} testID={testID}>
      {!!label && (
        <Text style={styles.label}>
          {label}
          {required ? <Text style={{ color: THEME.colors.danger }}> *</Text> : null}
        </Text>
      )}

      <TouchableOpacity accessibilityRole="button"
        activeOpacity={0.85}
        style={[styles.trigger, disabled && { opacity: 0.5 }]}
        onPress={() => !disabled && setOpen(o => !o)}
        testID={testID ? `${testID}-trigger` : undefined}
      >
        <Text
          style={[styles.triggerText, !value && { color: THEME.colors.textMuted }]}
          numberOfLines={2}
        >
          {value || placeholder}
        </Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={THEME.colors.textSecondary} />
      </TouchableOpacity>

      {!!activeDescription && !open && (
        <Text style={styles.activeDesc}>{activeDescription}</Text>
      )}

      {open && (
        <View style={[styles.listBox, { maxHeight }]}>
          <ScrollView nestedScrollEnabled showsVerticalScrollIndicator>
            {groups?.map(group => (
              <View key={group.group}>
                <View style={styles.groupHeader}>
                  <Text style={styles.groupHeaderText}>{group.group}</Text>
                </View>
                {group.options.map(opt => (
                  <OptionRow
                    key={opt.label}
                    opt={opt}
                    selected={opt.label === value}
                    onPress={() => {
                      onChange(opt.label);
                      setOpen(false);
                    }}
                  />
                ))}
              </View>
            ))}
            {options?.map(opt => (
              <OptionRow
                key={opt.label}
                opt={opt}
                selected={opt.label === value}
                onPress={() => {
                  onChange(opt.label);
                  setOpen(false);
                }}
              />
            ))}
          </ScrollView>
        </View>
      )}
    </View>
  );
}

function OptionRow({
  opt, selected, onPress,
}: { opt: OptionDesc; selected: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity accessibilityRole="button"
      activeOpacity={0.75}
      onPress={onPress}
      style={[styles.optionRow, selected && styles.optionRowActive]}
    >
      <View style={{ flex: 1 }}>
        <Text style={[styles.optionLabel, selected && styles.optionLabelActive]}>
          {opt.label}
        </Text>
        {!!opt.description && (
          <Text style={styles.optionDesc}>{opt.description}</Text>
        )}
      </View>
      {selected && (
        <Ionicons name="checkmark-circle" size={20} color={THEME.colors.primary} style={{ marginLeft: 8 }} />
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: 12 },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: THEME.colors.textBody,
    marginBottom: 6,
  },
  trigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: THEME.colors.borderStrong,
    borderRadius: 10,
    backgroundColor: THEME.colors.surface,
    paddingVertical: 10,
    paddingHorizontal: 12,
    minHeight: 44,
  },
  triggerText: {
    flex: 1,
    fontSize: 14,
    color: THEME.colors.text,
    marginRight: 8,
  },
  activeDesc: {
    marginTop: 6,
    fontSize: 12,
    color: THEME.colors.textSecondary,
    fontStyle: 'italic',
    lineHeight: 16,
  },
  listBox: {
    marginTop: 6,
    borderWidth: 1,
    borderColor: THEME.colors.borderStrong,
    borderRadius: 10,
    backgroundColor: THEME.colors.surface,
    overflow: 'hidden',
  },
  groupHeader: {
    backgroundColor: THEME.colors.surfaceMuted,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.borderStrong,
  },
  groupHeaderText: {
    fontSize: 12,
    fontWeight: '800',
    color: THEME.colors.textBody,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: THEME.colors.border,
  },
  optionRowActive: {
    backgroundColor: THEME.colors.primaryLight,
  },
  optionLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: THEME.colors.text,
  },
  optionLabelActive: {
    color: THEME.colors.primary,
  },
  optionDesc: {
    marginTop: 3,
    fontSize: 12,
    color: THEME.colors.textMuted,
    lineHeight: 16,
  },
});
