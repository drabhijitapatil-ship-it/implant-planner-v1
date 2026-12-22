/**
 * iter-394 — Inline expanding dropdown with tick-boxes for the Pre-Implant
 * Augmentation forms. Multi-select (checkboxes) or single-select (radios).
 * Closed state shows the selection summary; open state expands in place.
 */
import { THEME } from '@/constants/theme';
import React, { useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { Ionicons } from '@expo/vector-icons';

const slug = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

interface Props {
  options: string[];
  selected: string[];
  onChange: (next: string[]) => void;
  multi?: boolean;
  placeholder?: string;
  testPrefix: string;
}

export default function AugDropdown({ options, selected, onChange, multi = true, placeholder = 'Select…', testPrefix }: Props) {
  const [open, setOpen] = useState(false);
  const summary = selected.length ? selected.join(', ') : '';

  const toggle = (opt: string) => {
    if (multi) {
      onChange(selected.includes(opt) ? selected.filter(o => o !== opt) : [...selected, opt]);
    } else {
      onChange([opt]);
      setOpen(false);
    }
  };

  return (
    <View style={[s.wrap, open && s.wrapOpen]}>
      <TouchableOpacity accessibilityRole="button" style={s.trigger} onPress={() => setOpen(!open)} testID={`${testPrefix}-trigger`}>
        <Text style={[s.triggerText, !summary && s.placeholderText]} numberOfLines={2}>
          {summary || placeholder}
        </Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={17} color={THEME.colors.primary} />
      </TouchableOpacity>
      {open && (
        <View style={s.panel}>
          {options.map(opt => {
            const on = selected.includes(opt);
            return (
              <TouchableOpacity accessibilityRole="button" key={opt} style={s.optionRow} onPress={() => toggle(opt)} testID={`${testPrefix}-${slug(opt)}`}>
                {multi ? (
                  <View style={[s.checkbox, on && s.checkboxOn]}>
                    {on && <Ionicons name="checkmark" size={13} color={THEME.colors.textInverse} />}
                  </View>
                ) : (
                  <View style={[s.radio, on && s.radioOn]}>
                    {on && <View style={s.radioDot} />}
                  </View>
                )}
                <Text style={[s.optionText, on && s.optionTextOn]}>{opt}</Text>
              </TouchableOpacity>
            );
          })}
          {multi && (
            <TouchableOpacity accessibilityRole="button" style={s.doneBtn} onPress={() => setOpen(false)} testID={`${testPrefix}-done`}>
              <Ionicons name="checkmark-circle" size={15} color={THEME.colors.textInverse} />
              <Text style={s.doneText}>Done</Text>
            </TouchableOpacity>
          )}
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { borderWidth: 1.5, borderColor: THEME.colors.borderStrong, borderRadius: 10, backgroundColor: THEME.colors.surfaceSubtle, overflow: 'hidden' },
  wrapOpen: { borderColor: THEME.colors.primary, backgroundColor: THEME.colors.surface },
  trigger: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 11, gap: 8 },
  triggerText: { flex: 1, fontSize: 13, color: THEME.colors.text, fontWeight: '600' },
  placeholderText: { color: THEME.colors.textMuted, fontWeight: '400' },
  panel: { borderTopWidth: 1, borderTopColor: THEME.colors.border, paddingVertical: 4, backgroundColor: THEME.colors.surface },
  optionRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 10 },
  checkbox: { width: 19, height: 19, borderRadius: 5, borderWidth: 1.8, borderColor: THEME.colors.borderStrong, alignItems: 'center', justifyContent: 'center', backgroundColor: THEME.colors.surface },
  checkboxOn: { backgroundColor: THEME.colors.primary, borderColor: THEME.colors.primary },
  radio: { width: 19, height: 19, borderRadius: 10, borderWidth: 1.8, borderColor: THEME.colors.borderStrong, alignItems: 'center', justifyContent: 'center', backgroundColor: THEME.colors.surface },
  radioOn: { borderColor: THEME.colors.primary },
  radioDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: THEME.colors.primary },
  optionText: { fontSize: 13, color: THEME.colors.textBody, flex: 1 },
  optionTextOn: { color: THEME.colors.primary, fontWeight: '700' },
  doneBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: THEME.colors.primary, marginHorizontal: 10, marginVertical: 8, borderRadius: 8, paddingVertical: 9 },
  doneText: { color: THEME.colors.textInverse, fontSize: 12.5, fontWeight: '800' },
});
