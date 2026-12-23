import { term } from '@/utils/clinic';
import { THEME } from '@/constants/theme';
import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, TextInput, StyleSheet, ActivityIndicator } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import ScrollView from '@/components/KeyboardAwareScrollView';
import { Ionicons } from '@expo/vector-icons';
import api from '../utils/api';

export type ScannerValue = {
  company: string;        // master-list company or 'Other'
  companyOther: string;
  model: string;          // master-list model or 'Other'
  modelOther: string;
};

/**
 * iter-Jun-2026: "Intraoral Scanner Used" — searchable company dropdown →
 * model dropdown for that company → "Other" free text at either level.
 * Companies/models come from GET /intraoral-scanners (verified master list).
 */
export default function ScannerPicker({ value, onChange }: { value: ScannerValue; onChange: (v: ScannerValue) => void }) {
  const [groups, setGroups] = useState<{ company: string; models: string[] }[]>([]);
  const [loading, setLoading] = useState(true);
  const [companyOpen, setCompanyOpen] = useState(false);
  const [modelOpen, setModelOpen] = useState(false);
  const [q, setQ] = useState('');

  useEffect(() => {
    (async () => {
      try {
        const r = await api.get('/intraoral-scanners');
        setGroups(Array.isArray(r.data) ? r.data : []);
      } catch {
        setGroups([]);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const filteredCompanies = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return groups;
    return groups.filter((g) => g.company.toLowerCase().includes(s) || g.models.some((m) => m.toLowerCase().includes(s)));
  }, [groups, q]);

  const models = useMemo(() => groups.find((g) => g.company === value.company)?.models || [], [groups, value.company]);
  const companyLabel = value.company === 'Other' ? (value.companyOther ? `Other — ${value.companyOther}` : 'Other') : value.company;
  const modelLabel = value.model === 'Other' ? (value.modelOther ? `Other — ${value.modelOther}` : 'Other') : value.model;

  return (
    <View testID="scanner-picker">
      {/* Company */}
      <Text style={st.label}>Company <Text style={st.req}>*</Text></Text>
      <TouchableOpacity accessibilityRole="button"
        style={st.dropdown}
        onPress={() => { setCompanyOpen((o) => !o); setModelOpen(false); }}
        testID="scanner-company-dropdown"
      >
        <Ionicons name="business-outline" size={18} color={THEME.colors.primary} />
        <Text style={[st.dropdownText, !value.company && st.placeholder]} numberOfLines={1}>{companyLabel || 'Select scanner company'}</Text>
        {loading ? <ActivityIndicator size="small" color={THEME.colors.primary} /> : <Ionicons name={companyOpen ? 'chevron-up' : 'chevron-down'} size={18} color={THEME.colors.textSecondary} />}
      </TouchableOpacity>
      {companyOpen && (
        <View style={st.list}>
          <View style={st.searchRow}>
            <Ionicons name="search" size={16} color={THEME.colors.textMuted} />
            <TextInput accessibilityLabel="Search company or model"
              style={st.searchInput}
              placeholder="Search company or model…"
              placeholderTextColor={THEME.colors.placeholder}
              value={q}
              onChangeText={setQ}
              autoCorrect={false}
              testID="scanner-company-search"
            />
            {q ? <TouchableOpacity accessibilityRole="button" accessibilityLabel="Clear" onPress={() => setQ('')}><Ionicons name="close-circle" size={16} color={THEME.colors.textMuted} /></TouchableOpacity> : null}
          </View>
          <ScrollView style={{ maxHeight: 240 }} nestedScrollEnabled keyboardShouldPersistTaps="handled">
            {filteredCompanies.map((g) => {
              const active = value.company === g.company;
              return (
                <TouchableOpacity accessibilityRole="radio" accessibilityState={{ checked: !!(active) }}
                  key={g.company}
                  style={[st.item, active && st.itemActive]}
                  onPress={() => { onChange({ company: g.company, companyOther: '', model: '', modelOther: '' }); setCompanyOpen(false); setModelOpen(true); setQ(''); }}
                  testID={`scanner-company-${g.company.replace(/[^a-zA-Z0-9]/g, '-').toLowerCase()}`}
                >
                  <Ionicons name={active ? 'radio-button-on' : 'radio-button-off'} size={16} color={active ? THEME.colors.primary : THEME.colors.textMuted} />
                  <Text style={[st.itemText, active && st.itemTextActive]}>{g.company}</Text>
                  <Text style={st.itemCount}>{g.models.length}</Text>
                </TouchableOpacity>
              );
            })}
            <TouchableOpacity accessibilityRole="button"
              style={[st.item, value.company === 'Other' && st.itemActive]}
              onPress={() => { onChange({ company: 'Other', companyOther: '', model: 'Other', modelOther: '' }); setCompanyOpen(false); setQ(''); }}
              testID="scanner-company-other"
            >
              <Ionicons name="create-outline" size={16} color={THEME.colors.warning} />
              <Text style={[st.itemText, { color: THEME.colors.warning, fontWeight: '600' }]}>Other (not listed)</Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      )}
      {value.company === 'Other' && (
        <TextInput accessibilityLabel="Enter scanner company"
          style={st.input}
          placeholder="Enter scanner company"
          placeholderTextColor={THEME.colors.placeholder}
          value={value.companyOther}
          onChangeText={(t) => onChange({ ...value, companyOther: t })}
          testID="scanner-company-other-input"
        />
      )}

      {/* Model */}
      {!!value.company && (
        <>
          <Text style={[st.label, { marginTop: 12 }]}>Model <Text style={st.req}>*</Text></Text>
          {value.company === 'Other' ? (
            <TextInput accessibilityLabel="Enter scanner model"
              style={st.input}
              placeholder="Enter scanner model"
              placeholderTextColor={THEME.colors.placeholder}
              value={value.modelOther}
              onChangeText={(t) => onChange({ ...value, model: 'Other', modelOther: t })}
              testID="scanner-model-other-input"
            />
          ) : (
            <>
              <TouchableOpacity accessibilityRole="button" style={st.dropdown} onPress={() => setModelOpen((o) => !o)} testID="scanner-model-dropdown">
                <Ionicons name="hardware-chip-outline" size={18} color={THEME.colors.primary} />
                <Text style={[st.dropdownText, !value.model && st.placeholder]} numberOfLines={1}>{modelLabel || `Select ${value.company} model`}</Text>
                <Ionicons name={modelOpen ? 'chevron-up' : 'chevron-down'} size={18} color={THEME.colors.textSecondary} />
              </TouchableOpacity>
              {modelOpen && (
                <View style={st.list}>
                  <ScrollView style={{ maxHeight: 220 }} nestedScrollEnabled>
                    {models.map((m) => {
                      const active = value.model === m;
                      return (
                        <TouchableOpacity accessibilityRole="radio" accessibilityState={{ checked: !!(active) }}
                          key={m}
                          style={[st.item, active && st.itemActive]}
                          onPress={() => { onChange({ ...value, model: m, modelOther: '' }); setModelOpen(false); }}
                          testID={`scanner-model-${m.replace(/[^a-zA-Z0-9]/g, '-').toLowerCase()}`}
                        >
                          <Ionicons name={active ? 'radio-button-on' : 'radio-button-off'} size={16} color={active ? THEME.colors.primary : THEME.colors.textMuted} />
                          <Text style={[st.itemText, active && st.itemTextActive]}>{m}</Text>
                        </TouchableOpacity>
                      );
                    })}
                    <TouchableOpacity accessibilityRole="button"
                      style={[st.item, value.model === 'Other' && st.itemActive]}
                      onPress={() => { onChange({ ...value, model: 'Other', modelOther: '' }); setModelOpen(false); }}
                      testID="scanner-model-other"
                    >
                      <Ionicons name="create-outline" size={16} color={THEME.colors.warning} />
                      <Text style={[st.itemText, { color: THEME.colors.warning, fontWeight: '600' }]}>Other model (not listed)</Text>
                    </TouchableOpacity>
                  </ScrollView>
                </View>
              )}
              {value.model === 'Other' && (
                <TextInput accessibilityLabel={`Enter ${value.company} model name`}
                  style={st.input}
                  placeholder={`Enter ${value.company} model name`}
                  placeholderTextColor={THEME.colors.placeholder}
                  value={value.modelOther}
                  onChangeText={(t) => onChange({ ...value, modelOther: t })}
                  testID="scanner-model-other-input"
                />
              )}
            </>
          )}
          {(value.company === 'Other' || value.model === 'Other') && (
            <Text style={st.hint}>{term("New scanners you enter are sent to the Implant In-Charge for approval and then appear in this list for everyone.")}</Text>
          )}
        </>
      )}
    </View>
  );
}

const st = StyleSheet.create({
  label: { fontSize: 13, fontWeight: '600', color: THEME.colors.textBody, marginBottom: 6 },
  req: { color: THEME.colors.danger },
  dropdown: {
    flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 46,
    borderWidth: 1.5, borderColor: THEME.colors.borderStrong, borderRadius: 10, paddingHorizontal: 12, backgroundColor: THEME.colors.surfaceSubtle,
  },
  dropdownText: { flex: 1, fontSize: 14, color: THEME.colors.text },
  placeholder: { color: THEME.colors.textMuted },
  list: { borderWidth: 1, borderColor: THEME.colors.border, borderRadius: 10, marginTop: 6, backgroundColor: THEME.colors.surface, overflow: 'hidden' },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, minHeight: 42, borderBottomWidth: 1, borderBottomColor: THEME.colors.border },
  searchInput: { flex: 1, fontSize: 14, color: THEME.colors.text, paddingVertical: 8 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, paddingHorizontal: 12, borderBottomWidth: 1, borderBottomColor: THEME.colors.borderLight },
  itemActive: { backgroundColor: THEME.colors.primaryLight },
  itemText: { flex: 1, fontSize: 14, color: THEME.colors.text },
  itemTextActive: { color: THEME.colors.primary, fontWeight: '700' },
  itemCount: { fontSize: 11, color: THEME.colors.textMuted },
  input: {
    marginTop: 8, minHeight: 44, borderWidth: 1.5, borderColor: THEME.colors.warningBorder, borderRadius: 10,
    paddingHorizontal: 12, fontSize: 14, color: THEME.colors.text, backgroundColor: THEME.colors.goldLight,
  },
  hint: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 6 },
});
