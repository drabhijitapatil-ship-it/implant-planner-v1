/** One-of-many person picker that opens in place (no nested modal). */
import { THEME } from '@/constants/theme';
import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { Ionicons } from '@expo/vector-icons';

export type Person = { id: string; name: string; role?: string };

export default function PersonChoice({ label, people, value, onChange, emptyLabel, testID }: {
  label: string; people: Person[]; value: string | null; onChange: (id: string | null) => void;
  /** Wording of the "nobody chosen" option. */
  emptyLabel: string; testID: string;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const chosen = people.find((p) => p.id === value);
  const shown = people.filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase()));
  const pick = (id: string | null) => { onChange(id); setOpen(false); setQ(''); };
  const option = (id: string | null, name: string) => (
    <TouchableOpacity key={id || 'none'} accessibilityRole="radio" accessibilityState={{ checked: value === id }} style={s.row}
      onPress={() => pick(id)} testID={`${testID}-${id || 'none'}`}>
      <Ionicons name={value === id ? 'radio-button-on' : 'radio-button-off'} size={18} color={THEME.colors.primary} />
      <Text style={s.name}>{name}</Text>
    </TouchableOpacity>
  );
  return (
    <View style={{ marginTop: 12 }}>
      <Text style={s.label}>{label}</Text>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel={`${label}: ${chosen?.name || emptyLabel}`} style={s.box}
        onPress={() => setOpen(!open)} testID={testID}>
        <Text style={[s.value, !chosen && { color: THEME.colors.textMuted }]}>{chosen?.name || emptyLabel}</Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={THEME.colors.textSecondary} />
      </TouchableOpacity>
      {open && (
        <View style={s.list}>
          {people.length > 8 && (
            <TextInput accessibilityLabel={`Search ${label}`} style={s.search} placeholder="Search by name" placeholderTextColor={THEME.colors.placeholder}
              value={q} onChangeText={setQ} />
          )}
          {!q && option(null, emptyLabel)}
          {shown.slice(0, 40).map((p) => option(p.id, p.name))}
          {shown.length > 40 && <Text style={s.more}>Type a name to see the rest.</Text>}
          {people.length === 0 && <Text style={s.more}>Nobody available.</Text>}
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  label: { fontSize: 13, fontWeight: '700', color: THEME.colors.textBody, marginBottom: 6 },
  box: { flexDirection: 'row', alignItems: 'center', minHeight: 46, borderWidth: 1, borderColor: THEME.colors.borderStrong, borderRadius: 10, paddingHorizontal: 12, backgroundColor: THEME.colors.surface },
  value: { flex: 1, fontSize: 14, fontWeight: '600', color: THEME.colors.text },
  list: { marginTop: 6, borderWidth: 1, borderColor: THEME.colors.border, borderRadius: 10, backgroundColor: THEME.colors.surfaceSubtle, paddingVertical: 4 },
  search: { minHeight: 44, paddingHorizontal: 12, fontSize: 14, color: THEME.colors.text },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, paddingHorizontal: 12 },
  name: { flex: 1, fontSize: 14, color: THEME.colors.text },
  more: { fontSize: 12.5, color: THEME.colors.textMuted, paddingHorizontal: 12, paddingVertical: 10 },
});
