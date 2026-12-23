import { isClinic } from '@/utils/clinic';
import { THEME } from '@/constants/theme';
import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import ScrollView from '@/components/KeyboardAwareScrollView';
import { Ionicons } from '@expo/vector-icons';
import api from '../utils/api';

export type AssistantCandidate = { id: string; name: string; email?: string };

/**
 * iter-Jun-2026: "Name of the Assistant" dropdown.
 * Lists every Postgraduate Student except the signed-in user (backend
 * excludes the caller) and optionally the case owner. Selecting "No assistant"
 * clears the value — the field is never mandatory.
 */
export default function AssistantPicker({
  valueId,
  valueName,
  onChange,
  excludeIds = [],
  label = 'Name of the Assistant',
  helper = 'Optional — a Postgraduate Student who will assist and can review this case (read-only).',
}: {
  valueId: string;
  valueName: string;
  onChange: (id: string, name: string) => void;
  excludeIds?: (string | undefined | null)[];
  label?: string;
  helper?: string;
}) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [candidates, setCandidates] = useState<AssistantCandidate[]>([]);

  useEffect(() => {
    if (isClinic()) return;
    let alive = true;
    (async () => {
      setLoading(true);
      try {
        const res = await api.get('/procedures/assistant-candidates');
        if (alive) setCandidates(Array.isArray(res.data) ? res.data : []);
      } catch {
        if (alive) setCandidates([]);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, []);

  const excluded = new Set(excludeIds.filter(Boolean) as string[]);
  const visible = candidates.filter((c) => !excluded.has(c.id));
  // Two different students can share a name — show their email to tell them apart.
  const nameCount = visible.reduce<Record<string, number>>((m, c) => {
    const k = c.name.trim().toLowerCase();
    m[k] = (m[k] || 0) + 1;
    return m;
  }, {});

  // Assistants are postgraduate students, which clinics do not have.
  if (isClinic()) return null;

  return (
    <View style={styles.fieldContainer} data-testid="assistant-picker">
      <Text style={styles.label}>
        {label} <Text style={styles.optional}>(optional)</Text>
      </Text>
      <TouchableOpacity
        style={styles.dropdown}
        onPress={() => setOpen((o) => !o)}
        testID="assistant-dropdown"
        data-testid="assistant-dropdown"
        accessibilityRole="button"
      >
        <Ionicons name="people-outline" size={18} color={THEME.colors.primary} style={{ marginRight: 8 }} />
        <Text style={[styles.dropdownText, !valueName && styles.placeholder]} numberOfLines={1}>
          {valueName || 'Select assistant (Postgraduate Student)'}
        </Text>
        {loading ? (
          <ActivityIndicator size="small" color={THEME.colors.primary} />
        ) : (
          <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={THEME.colors.textSecondary} />
        )}
      </TouchableOpacity>
      {open && (
        <ScrollView style={styles.dropdownList} nestedScrollEnabled>
          <TouchableOpacity accessibilityRole="button"
            style={styles.dropdownItem}
            onPress={() => { onChange('', ''); setOpen(false); }}
            testID="assistant-option-none"
            data-testid="assistant-option-none"
          >
            <Ionicons name="close-circle-outline" size={16} color={THEME.colors.textMuted} />
            <Text style={[styles.dropdownItemText, { color: THEME.colors.textMuted }]}>No assistant</Text>
          </TouchableOpacity>
          {visible.length === 0 && !loading ? (
            <View style={styles.dropdownItem}>
              <Text style={[styles.dropdownItemText, { color: THEME.colors.textMuted }]}>No other Postgraduate Students available</Text>
            </View>
          ) : null}
          {visible.map((c) => {
            const selected = c.id === valueId;
            return (
              <TouchableOpacity accessibilityRole="radio" accessibilityState={{ checked: !!(selected) }}
                key={c.id}
                style={[styles.dropdownItem, selected && styles.dropdownItemActive]}
                onPress={() => { onChange(c.id, c.name); setOpen(false); }}
                testID={`assistant-option-${c.id}`}
                data-testid={`assistant-option-${c.id}`}
              >
                <Ionicons name={selected ? 'radio-button-on' : 'radio-button-off'} size={16} color={selected ? THEME.colors.primary : THEME.colors.textMuted} />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.dropdownItemText, selected && { color: THEME.colors.primary, fontWeight: '700' }]}>{c.name}</Text>
                  {nameCount[c.name.trim().toLowerCase()] > 1 && !!c.email && (
                    <Text style={{ fontSize: 12, color: THEME.colors.textMuted, marginTop: 1 }}>{c.email}</Text>
                  )}
                </View>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      )}
      {!!helper && <Text style={styles.helper}>{helper}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  fieldContainer: { marginTop: 12 },
  label: { fontSize: 14, fontWeight: '600', color: THEME.colors.text, marginBottom: 6 },
  optional: { fontSize: 12, fontWeight: '500', color: THEME.colors.textMuted },
  dropdown: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 48,
    borderWidth: 1,
    borderColor: THEME.colors.borderStrong,
    borderRadius: 10,
    paddingHorizontal: 12,
    backgroundColor: THEME.colors.surfaceSubtle,
  },
  dropdownText: { flex: 1, fontSize: 15, color: THEME.colors.text },
  placeholder: { color: THEME.colors.textMuted },
  dropdownList: {
    maxHeight: 220,
    borderWidth: 1,
    borderColor: THEME.colors.border,
    borderRadius: 10,
    marginTop: 6,
    backgroundColor: THEME.colors.surface,
  },
  dropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 44,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.borderLight,
  },
  dropdownItemActive: { backgroundColor: THEME.colors.primaryLight },
  dropdownItemText: { fontSize: 15, color: THEME.colors.text },
  helper: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 6 },
});
