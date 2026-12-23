import { term } from '@/utils/clinic';
import { THEME } from '@/constants/theme';
import React, { useEffect, useState } from 'react';
import { Modal, View, Text, StyleSheet, Switch, TextInput, Alert, ScrollView } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PhotoConsent, photoApi } from '../../utils/casePhotos';
import { notify } from '../../utils/toast';
import ToastHost from '../ToastHost';

interface Props {
  visible: boolean;
  procedureId: string;
  consent: PhotoConsent | null;
  canEdit: boolean;
  onClose: () => void;
  onSaved: (c: PhotoConsent | null) => void;
}

const SCOPES: { key: 'scope_teaching' | 'scope_publication' | 'scope_social_media'; label: string; hint: string }[] = [
  { key: 'scope_teaching', label: 'Teaching', get hint() { return term('Seminars, case presentations, student training'); } },
  { key: 'scope_publication', label: 'Publication', hint: 'Journals, posters, textbooks' },
  { key: 'scope_social_media', label: 'Social media', hint: 'Public posts — identifiers are removed on export' },
];

/** D1 — photography consent with separate scopes. Exports are refused for scopes not ticked here. */
export default function PhotoConsentModal({ visible, procedureId, consent, canEdit, onClose, onSaved }: Props) {
  const insets = useSafeAreaInsets();
  const [form, setForm] = useState({ scope_teaching: false, scope_publication: false, scope_social_media: false, identifiable_face_allowed: false, method: 'paper_scan', note: '' });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setForm({
      scope_teaching: !!consent?.scope_teaching, scope_publication: !!consent?.scope_publication,
      scope_social_media: !!consent?.scope_social_media, identifiable_face_allowed: !!consent?.identifiable_face_allowed,
      method: consent?.method || 'paper_scan', note: consent?.note || '',
    });
  }, [consent?.id, visible]);

  const save = async (withdraw = false) => {
    setSaving(true);
    try {
      const c = await photoApi.consent(procedureId, { ...form, withdraw });
      onSaved(c);
      onClose();
    } catch (e: any) {
      notify('Could not save consent', e?.response?.data?.detail || 'Try again');
    } finally { setSaving(false); }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
<ToastHost />
      <View style={styles.backdrop}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Dismiss" style={{ flex: 1 }} onPress={onClose} activeOpacity={1} />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 12 }]} testID="photo-consent-modal">
          <View style={styles.headRow}>
            <Text style={styles.title}>Photography consent</Text>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={styles.closeBtn}><Ionicons name="close" size={22} color={THEME.colors.textSecondary} /></TouchableOpacity>
          </View>
          <ScrollView showsVerticalScrollIndicator={false}>
            <Text style={styles.sub}>The patient's photographs may be exported only for the uses ticked below. Clinical record use is always permitted.</Text>
            <View style={styles.row}>
              <View style={{ flex: 1 }}><Text style={styles.label}>Clinical record</Text><Text style={styles.hint}>Always on</Text></View>
              <Switch value disabled />
            </View>
            {SCOPES.map((s) => (
              <View key={s.key} style={styles.row}>
                <View style={{ flex: 1 }}><Text style={styles.label}>{s.label}</Text><Text style={styles.hint}>{s.hint}</Text></View>
                <Switch value={form[s.key]} onValueChange={(v) => setForm({ ...form, [s.key]: v })} disabled={!canEdit} testID={`consent-${s.key}`} />
              </View>
            ))}
            <View style={styles.row}>
              <View style={{ flex: 1 }}><Text style={styles.label}>Identifiable face allowed</Text><Text style={styles.hint}>If off, eye masking on face photos can never be turned off in exports</Text></View>
              <Switch value={form.identifiable_face_allowed} onValueChange={(v) => setForm({ ...form, identifiable_face_allowed: v })} disabled={!canEdit} testID="consent-identifiable-face" />
            </View>
            <Text style={styles.sectionLabel}>How was consent recorded?</Text>
            <View style={styles.chipWrap}>
              {[['paper_scan', 'Signed paper form'], ['e_signature', 'E-signature in app']].map(([k, l]) => (
                <TouchableOpacity accessibilityRole="button" key={k} style={[styles.chip, form.method === k && styles.chipActive]} onPress={() => canEdit && setForm({ ...form, method: k })}>
                  <Text style={[styles.chipText, form.method === k && styles.chipTextActive]}>{l}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <Text style={styles.sectionLabel}>Note (optional)</Text>
            <TextInput accessibilityLabel="Note (optional)" value={form.note} onChangeText={(t) => setForm({ ...form, note: t })} placeholder="e.g. Form in Marathi, countersigned by relative" placeholderTextColor={THEME.colors.placeholder} style={styles.input} maxLength={300} editable={canEdit} />
            {consent?.captured_by_name && <Text style={styles.meta}>Last recorded by {consent.captured_by_name}</Text>}
          </ScrollView>
          {canEdit && (
            <View style={{ gap: 8, marginTop: 8 }}>
              <TouchableOpacity accessibilityRole="button" style={[styles.primaryBtn, saving && { opacity: 0.6 }]} onPress={() => save(false)} disabled={saving} testID="consent-save">
                <Text style={styles.primaryText}>Save consent</Text>
              </TouchableOpacity>
              {consent && (
                <TouchableOpacity accessibilityRole="button" style={styles.withdraw} onPress={() => Alert.alert('Withdraw consent?', 'New exports will be limited to clinical record use.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Withdraw', style: 'destructive', onPress: () => save(true) }])} testID="consent-withdraw">
                  <Text style={styles.withdrawText}>Patient has withdrawn consent</Text>
                </TouchableOpacity>
              )}
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: THEME.colors.surface, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 16, maxHeight: '88%' },
  headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 17, fontWeight: '700', color: THEME.colors.text },
  closeBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  sub: { fontSize: 12, color: THEME.colors.textMuted, marginBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: THEME.colors.borderLight },
  label: { fontSize: 14, fontWeight: '600', color: THEME.colors.text },
  hint: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 2 },
  sectionLabel: { fontSize: 12, fontWeight: '700', color: THEME.colors.textSecondary, marginTop: 14, marginBottom: 6 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16, backgroundColor: THEME.colors.background, minHeight: 36, justifyContent: 'center' },
  chipActive: { backgroundColor: THEME.colors.primaryDark },
  chipText: { fontSize: 12, color: THEME.colors.textSecondary, fontWeight: '600' },
  chipTextActive: { color: THEME.colors.textInverse },
  input: { borderWidth: 1, borderColor: THEME.colors.borderStrong, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, color: THEME.colors.text, minHeight: 44 },
  meta: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 8 },
  primaryBtn: { backgroundColor: THEME.colors.primaryDark, borderRadius: 12, paddingVertical: 14, alignItems: 'center', minHeight: 48 },
  primaryText: { color: THEME.colors.textInverse, fontWeight: '700', fontSize: 15 },
  withdraw: { alignItems: 'center', paddingVertical: 10, minHeight: 44, justifyContent: 'center' },
  withdrawText: { color: THEME.colors.danger, fontWeight: '600', fontSize: 13 },
});
