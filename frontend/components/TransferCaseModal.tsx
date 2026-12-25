// iter-385 — Transfer Case modal.
// Student-initiated ownership handoff to a junior student in the same
// department. Popup opens from My Cases 3-dot menu. Flow: pick recipient
// student → mandatory reason → send for supervisor + implant-incharge
// approval → recipient acceptance. The case's supervisor can start one too;
// it then needs only the In-Charge's approval. See backend
// /procedures/{id}/transfer/request and /transfer/eligible-students.
import { THEME } from '@/constants/theme';
import React, { useEffect, useMemo, useState } from 'react';
import {
  Modal, View, Text, StyleSheet, Pressable, TextInput, ActivityIndicator,
  FlatList, KeyboardAvoidingView, Platform, Alert,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import api from '../utils/api';
import { notify } from '../utils/toast';
import ToastHost from './ToastHost';

type Props = {
  procedureId: string;
  onClose: () => void;
  onSubmitted?: () => void;
  // Admin / Department In-Charge initiated — skips Supervisor + In-Charge
  // approval and goes straight to recipient acceptance.
  privileged?: boolean;
  // Started by the case's supervisor — needs the In-Charge's approval only.
  bySupervisor?: boolean;
};

type Student = { id: string; name: string; username?: string };

export default function TransferCaseModal({ procedureId, onClose, onSubmitted, privileged, bySupervisor }: Props) {
  const [students, setStudents] = useState<Student[]>([]);
  const [loading, setLoading] = useState(true);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [selected, setSelected] = useState<Student | null>(null);
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [q, setQ] = useState('');

  useEffect(() => {
    const load = async () => {
      try {
        const r = await api.get(`/procedures/${procedureId}/transfer/eligible-students`);
        const list: Student[] = (r.data || []).map((u: any) => ({
          id: u.id, name: u.name, username: u.username,
        }));
        setStudents(list);
      } catch (e: any) {
        notify('Error', e?.response?.data?.detail || 'Unable to load students.');
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [procedureId]);

  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase();
    if (!query) return students;
    return students.filter(s =>
      (s.name || '').toLowerCase().includes(query) ||
      (s.username || '').toLowerCase().includes(query)
    );
  }, [q, students]);

  const canSubmit = !!selected && reason.trim().length >= 10 && !submitting;

  const submit = async () => {
    if (!selected) return;
    setSubmitting(true);
    try {
      await api.post(`/procedures/${procedureId}/transfer/request`, {
        to_student_id: selected.id, reason: reason.trim(),
      });
      Alert.alert(
        'Transfer Requested',
        privileged
          ? `${selected.name} has been notified and has 48h to accept the case.`
          : bySupervisor
          ? `Awaiting the Implant In-Charge's approval. ${selected.name} will have 48h to accept once it is approved.`
          : `Awaiting Supervisor + Implant In-Charge approval. ${selected.name} will have 48h to accept once both faculty approve.`,
        [{ text: 'OK', onPress: () => { onSubmitted?.(); onClose(); } }],
      );
    } catch (e: any) {
      notify('Transfer failed', e?.response?.data?.detail || 'Unable to initiate transfer.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal transparent animationType="fade" visible onRequestClose={onClose}>
<ToastHost />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={s.backdrop}>
        <View style={s.card} data-testid="transfer-case-modal">
          <View style={s.headerRow}>
            <Text style={s.title}>Transfer Case</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} hitSlop={10} data-testid="transfer-close-btn">
              <Ionicons name="close" size={22} color={THEME.colors.textBody} />
            </Pressable>
          </View>
          <Text style={s.help}>
            {privileged
              ? "Choose a student in this case's department. Since you're initiating this, it skips Supervisor + Implant In-Charge approval and goes straight to the recipient, who has 48h to accept. Only age & sex are shared in the AI handoff brief — patient name and other demographics are never disclosed."
              : bySupervisor
              ? "Choose the PG who will take over. The Implant In-Charge approves it, then the new PG has 48h to accept. The case stays with the current PG until then. Only age & sex are shared in the AI handoff brief — patient name and other demographics are never disclosed."
              : "Choose a junior student in your department. They'll need Supervisor + Implant In-Charge approval, then must accept within 48h. Only age & sex are shared in the AI handoff brief — patient name and other demographics are never disclosed."}
          </Text>

          <Text style={s.label}>Select student</Text>
          <Pressable accessibilityRole="button"
            style={s.dropdown}
            onPress={() => setPickerOpen(o => !o)}
            data-testid="transfer-recipient-dropdown"
          >
            <Text style={selected ? s.dropdownValue : s.dropdownPlaceholder}>
              {selected ? selected.name : loading ? 'Loading students…' : 'Choose a student…'}
            </Text>
            <Ionicons name={pickerOpen ? 'chevron-up' : 'chevron-down'} size={18} color={THEME.colors.textSecondary} />
          </Pressable>

          {pickerOpen && (
            <View style={s.pickerBox}>
              <TextInput accessibilityLabel="Search student"
                placeholder="Search student…"
                placeholderTextColor={THEME.colors.placeholder}
                value={q}
                onChangeText={setQ}
                style={s.searchInput}
                data-testid="transfer-recipient-search"
              />
              {loading ? (
                <ActivityIndicator style={{ padding: 16 }} />
              ) : (
                <FlatList
                  data={filtered}
                  keyExtractor={(item) => item.id}
                  style={{ maxHeight: 220 }}
                  keyboardShouldPersistTaps="handled"
                  ItemSeparatorComponent={() => <View style={s.sep} />}
                  ListEmptyComponent={<Text style={s.empty}>No eligible students in your department.</Text>}
                  renderItem={({ item }) => (
                    <Pressable accessibilityRole="button"
                      onPress={() => { setSelected(item); setPickerOpen(false); setQ(''); }}
                      style={s.pickerRow}
                      data-testid={`transfer-recipient-option-${item.id}`}
                    >
                      <Text style={s.pickerName}>{item.name}</Text>
                      {item.username ? <Text style={s.pickerUser}>@{item.username}</Text> : null}
                    </Pressable>
                  )}
                />
              )}
            </View>
          )}

          <Text style={[s.label, { marginTop: 14 }]}>Reason for transfer</Text>
          <TextInput accessibilityLabel="Reason for transfer"
            style={s.reasonInput}
            placeholder="Explain why this case is being transferred (min 10 characters)…"
            placeholderTextColor={THEME.colors.placeholder}
            multiline
            value={reason}
            onChangeText={setReason}
            data-testid="transfer-reason-input"
          />

          <Pressable accessibilityRole="button"
            style={[s.submitBtn, !canSubmit && s.submitBtnDisabled]}
            onPress={submit}
            disabled={!canSubmit}
            data-testid="transfer-submit-btn"
          >
            {submitting
              ? <ActivityIndicator color={THEME.colors.textInverse} />
              : <Text style={s.submitTxt}>Transfer</Text>}
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(15, 27, 45, 0.55)', justifyContent: 'center', padding: 16 },
  card: { backgroundColor: THEME.colors.surface, borderRadius: 16, padding: 18, gap: 8 },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 18, fontWeight: '800', color: THEME.colors.primaryDark },
  help: { fontSize: 12, color: THEME.colors.textSecondary, lineHeight: 17, marginBottom: 4 },
  label: { fontSize: 12, fontWeight: '700', color: THEME.colors.textBody, marginTop: 6, marginBottom: 4 },
  dropdown: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    borderWidth: 1, borderColor: THEME.colors.borderStrong, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 12,
  },
  dropdownValue: { color: THEME.colors.primaryDark, fontWeight: '600', fontSize: 14 },
  dropdownPlaceholder: { color: THEME.colors.textMuted, fontSize: 14 },
  pickerBox: { marginTop: 6, borderWidth: 1, borderColor: THEME.colors.borderLight, borderRadius: 10, backgroundColor: THEME.colors.surfaceSubtle },
  searchInput: { padding: 10, fontSize: 13, color: THEME.colors.text },
  pickerRow: { paddingHorizontal: 14, paddingVertical: 10 },
  pickerName: { color: THEME.colors.primaryDark, fontWeight: '600', fontSize: 14 },
  pickerUser: { color: THEME.colors.textMuted, fontSize: 12, marginTop: 2 },
  sep: { height: 1, backgroundColor: THEME.colors.surfaceMuted },
  empty: { textAlign: 'center', color: THEME.colors.textMuted, padding: 14, fontSize: 12 },
  reasonInput: {
    borderWidth: 1, borderColor: THEME.colors.borderStrong, borderRadius: 10, padding: 10,
    fontSize: 13, color: THEME.colors.text, minHeight: 84, textAlignVertical: 'top',
  },
  submitBtn: {
    marginTop: 14, backgroundColor: THEME.colors.primaryDark, borderRadius: 10, paddingVertical: 12,
    alignItems: 'center',
  },
  submitBtnDisabled: { backgroundColor: THEME.colors.iconMuted },
  submitTxt: { color: THEME.colors.textInverse, fontWeight: '800', fontSize: 15 },
});
