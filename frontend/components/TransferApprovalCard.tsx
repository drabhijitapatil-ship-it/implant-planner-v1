// iter-376 — Transfer Approval card (Feb 2026).
// Mirrors the Phase 1-4 approve/reject UX. Renders at the bottom of the case
// detail screen and shows the right buttons for the right actor:
//   • supervisor  during status=pending_supervisor  → Approve / Reject Transfer
//   • incharge    during status=pending_incharge    → Approve / Reject Transfer
//   • recipient   during status=pending_recipient   → Accept / Decline Transfer
//   • initiator   at any pending stage              → Cancel Transfer (secondary)
// The case's supervisor can start a transfer too: it then waits only for the
// In-Charge, and the PG handing over sees it read-only.
import { THEME } from '@/constants/theme';
import React, { useMemo, useState } from 'react';
import { View, Text, StyleSheet, Pressable, Alert, TextInput, ActivityIndicator, Modal } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import api from '../utils/api';
import { useAuth } from '../contexts/AuthContext';
import { notify } from '../utils/toast';
import ToastHost from './ToastHost';

type Props = {
  procedure: any;
  onChanged?: () => void;
};

const NEEDS_INCHARGE = new Set(['pending_supervisor', 'pending_incharge']);

export default function TransferApprovalCard({ procedure, onChanged }: Props) {
  const { user } = useAuth();
  const tr = procedure?.transfer_request;
  const [submitting, setSubmitting] = useState(false);
  const [showRejectModal, setShowRejectModal] = useState(false);
  const [rejectReason, setRejectReason] = useState('');

  const role = user?.role;
  const uid = String(user?.id || '');

  const view: 'supervisor' | 'incharge' | 'combined' | 'recipient' | 'initiator' | 'observer' | null = useMemo(() => {
    if (!tr || !uid) return null;
    const supId = String(procedure.supervisor_id || '');
    const incId = String(procedure.implant_incharge_id || '');
    const fromId = String(tr.from_student_id || '');
    const toId = String(tr.to_student_id || '');
    // Same person holds both faculty roles on this case → single combined approval.
    const samePersonBoth = !!supId && supId === incId;
    // By who is named on the case: an In-Charge can hold the Supervisor's place.
    if (samePersonBoth && uid === supId && NEEDS_INCHARGE.has(tr.status)) return 'combined';
    if (supId === uid && tr.status === 'pending_supervisor') return 'supervisor';
    if (incId === uid && tr.status === 'pending_incharge') return 'incharge';
    if (role === 'student' && uid === toId && tr.status === 'pending_recipient') return 'recipient';
    // Whoever started it can call it off until the new PG accepts.
    if (uid === String(tr.initiated_by_id || '') && String(tr.status).startsWith('pending_')) return 'initiator';
    // iter-382: faculty / admin always see the transfer as read-only when it
    // is not their turn — the card never silently disappears for them.
    if (role === 'supervisor' || role === 'implant_incharge' || role === 'administrator' || uid === fromId) return 'observer';
    return null;
  }, [tr, role, uid, procedure]);

  if (!tr || !view) return null;

  const doApprove = async () => {
    setSubmitting(true);
    try {
      const path = view === 'supervisor'
        ? 'transfer/supervisor-approve'
        : view === 'incharge'
          ? 'transfer/incharge-approve'
          : view === 'combined'
            ? (tr.status === 'pending_incharge' ? 'transfer/incharge-approve' : 'transfer/supervisor-approve')
            : 'transfer/accept';
      await api.post(`/procedures/${procedure.id || procedure._id}/${path}`);
      Alert.alert(
        view === 'recipient' ? 'Transfer Accepted' : 'Transfer Approved',
        view === 'recipient'
          ? 'You are now the owner of this case. Your handoff brief is available in the Transfer Handoff tab.'
          : 'Next in the approval chain has been notified.',
        [{ text: 'OK', onPress: () => onChanged?.() }],
      );
    } catch (e: any) {
      notify('Action failed', e?.response?.data?.detail || 'Unable to approve transfer.');
    } finally {
      setSubmitting(false);
    }
  };

  const doDecline = async () => {
    setSubmitting(true);
    try {
      await api.post(`/procedures/${procedure.id || procedure._id}/transfer/decline`,
        { reason: rejectReason.trim() });
      setShowRejectModal(false);
      Alert.alert(
        view === 'initiator' ? 'Transfer Cancelled' : 'Transfer Rejected',
        'All parties have been notified.',
        [{ text: 'OK', onPress: () => onChanged?.() }],
      );
    } catch (e: any) {
      notify('Action failed', e?.response?.data?.detail || 'Unable to reject transfer.');
    } finally {
      setSubmitting(false);
    }
  };

  const observerStage = tr.status === 'pending_supervisor'
    ? `Awaiting Supervisor approval (${procedure.supervisor_name || 'assigned supervisor'})`
    : tr.status === 'pending_incharge'
      ? `Awaiting Implant In-Charge approval (${procedure.implant_incharge_name || 'assigned In-Charge'})`
      : `Awaiting ${tr.to_student_name || 'the new PG'} to accept`;

  const stageLabel = {
    supervisor: 'Awaiting your Supervisor approval',
    incharge: 'Awaiting your Implant In-Charge approval',
    combined: 'Awaiting your approval (Supervisor & In-Charge)',
    recipient: 'Awaiting your acceptance',
    initiator: observerStage,
    observer: observerStage,
  }[view];

  const primaryTxt = view === 'recipient' ? 'Accept Transfer' : 'Approve Transfer';
  const secondaryTxt = view === 'recipient'
    ? 'Decline Transfer'
    : view === 'initiator'
      ? 'Cancel Transfer'
      : 'Reject Transfer';

  return (
    <View style={s.card} data-testid="transfer-approval-card" testID="transfer-approval-card">
      <View style={s.headerRow}>
        <Ionicons name="swap-horizontal" size={18} color={THEME.colors.primaryDark} />
        <Text style={s.title}>Case Transfer</Text>
        <View style={s.stagePill}>
          <Text style={s.stagePillTxt}>{stageLabel}</Text>
        </View>
      </View>

      <View style={s.factGrid}>
        <View style={s.factRow}>
          <Text style={s.factLabel}>From</Text>
          <Text style={s.factValue}>{tr.from_student_name}</Text>
        </View>
        <View style={s.factRow}>
          <Text style={s.factLabel}>To</Text>
          <Text style={s.factValue}>{tr.to_student_name}</Text>
        </View>
        {tr.initiated_by_name && String(tr.initiated_by_id) !== String(tr.from_student_id) ? (
          <View style={s.factRow}>
            <Text style={s.factLabel}>Started by</Text>
            <Text style={s.factValue}>{tr.initiated_by_name}{tr.initiated_by_role === 'supervisor' ? ' (Supervisor)' : ''}</Text>
          </View>
        ) : null}
        <View style={s.factRow}>
          <Text style={s.factLabel}>At phase</Text>
          <Text style={s.factValue}>Phase {tr.at_phase} (recipient continues at Phase {Math.min((tr.at_phase || 0) + 1, 4)})</Text>
        </View>
        {tr.reason ? (
          <View style={[s.factRow, { flexDirection: 'column', alignItems: 'flex-start', gap: 4 }]}>
            <Text style={s.factLabel}>Reason</Text>
            <Text style={s.reasonBox}>{tr.reason}</Text>
          </View>
        ) : null}
        {tr.soft_limit_exceeded ? (
          <View style={s.warnBox}>
            <Ionicons name="warning-outline" size={14} color={THEME.colors.warning} />
            <Text style={s.warnTxt}>This case has been transferred 3+ times already. Please confirm this transfer is academically justified.</Text>
          </View>
        ) : null}
      </View>

      {view === 'observer' && (
        <View style={s.observerNote} data-testid="transfer-observer-note" testID="transfer-observer-note">
          <Ionicons name="information-circle-outline" size={15} color={THEME.colors.textSecondary} />
          <Text style={s.observerNoteTxt}>
            {role === 'student'
              ? `Your faculty started this transfer. The case stays with you until ${tr.to_student_name || 'the new PG'} accepts it.`
              : tr.status === 'pending_supervisor' && role === 'supervisor'
              ? 'This transfer is assigned to a different supervisor for approval.'
              : tr.status === 'pending_incharge' && role === 'implant_incharge'
                ? 'This transfer is assigned to a different Implant In-Charge for approval.'
                : 'No action needed from you at this stage — it is not your turn in the approval chain.'}
          </Text>
        </View>
      )}

      {view !== 'initiator' && view !== 'observer' && (
        <View style={s.btnRow}>
          <Pressable accessibilityRole="button"
            style={[s.btn, s.btnPrimary, submitting && s.btnDisabled]}
            onPress={doApprove}
            disabled={submitting}
            data-testid={view === 'recipient' ? 'transfer-accept-btn' : 'transfer-approve-btn'}
            testID={view === 'recipient' ? 'transfer-accept-btn' : 'transfer-approve-btn'}
          >
            {submitting
              ? <ActivityIndicator color={THEME.colors.textInverse} />
              : (<><Ionicons name="checkmark-circle" size={18} color={THEME.colors.textInverse} /><Text style={s.btnPrimaryTxt}>{primaryTxt}</Text></>)}
          </Pressable>
          <Pressable accessibilityRole="button"
            style={[s.btn, s.btnDanger, submitting && s.btnDisabled]}
            onPress={() => setShowRejectModal(true)}
            disabled={submitting}
            data-testid={view === 'recipient' ? 'transfer-decline-btn' : 'transfer-reject-btn'}
            testID={view === 'recipient' ? 'transfer-decline-btn' : 'transfer-reject-btn'}
          >
            <Ionicons name="close-circle" size={18} color={THEME.colors.textInverse} />
            <Text style={s.btnDangerTxt}>{secondaryTxt}</Text>
          </Pressable>
        </View>
      )}

      {view === 'initiator' && (
        <Pressable accessibilityRole="button"
          style={[s.btn, s.btnDanger, s.btnFull, submitting && s.btnDisabled]}
          onPress={() => setShowRejectModal(true)}
          disabled={submitting}
          data-testid="transfer-cancel-btn"
          testID="transfer-cancel-btn"
        >
          <Ionicons name="close-circle" size={18} color={THEME.colors.textInverse} />
          <Text style={s.btnDangerTxt}>Cancel Transfer</Text>
        </Pressable>
      )}

      <Modal transparent animationType="fade" visible={showRejectModal} onRequestClose={() => setShowRejectModal(false)}>
<ToastHost />
        <View style={s.modalBackdrop}>
          <View style={s.modalCard}>
            <Text accessibilityRole="header" style={s.modalTitle}>{secondaryTxt}</Text>
            <Text style={s.modalHelp}>Optional — a short reason helps the initiator understand the decision.</Text>
            <TextInput accessibilityLabel="Optional — a short reason helps the initiator understand the decision."
              multiline
              placeholder="e.g. Student rotation still active; case must stay with current owner."
              placeholderTextColor={THEME.colors.placeholder}
              style={s.reasonInput}
              value={rejectReason}
              onChangeText={setRejectReason}
              data-testid="transfer-reject-reason-input"
              testID="transfer-reject-reason-input"
            />
            <View style={s.btnRow}>
              <Pressable accessibilityRole="button"
                style={[s.btn, s.btnGhost]}
                onPress={() => setShowRejectModal(false)}
                disabled={submitting}
              >
                <Text style={s.btnGhostTxt}>Back</Text>
              </Pressable>
              <Pressable accessibilityRole="button"
                style={[s.btn, s.btnDanger, submitting && s.btnDisabled]}
                onPress={doDecline}
                disabled={submitting}
                data-testid="transfer-reject-confirm-btn"
                testID="transfer-reject-confirm-btn"
              >
                {submitting
                  ? <ActivityIndicator color={THEME.colors.textInverse} />
                  : <Text style={s.btnDangerTxt}>Confirm {secondaryTxt}</Text>}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: THEME.colors.surface, borderRadius: 14, padding: 14, marginTop: 16,
    borderWidth: 1, borderColor: THEME.colors.primaryBorder,
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  title: { fontSize: 16, fontWeight: '800', color: THEME.colors.primaryDark, flexGrow: 1 },
  stagePill: {
    backgroundColor: THEME.colors.primaryLight, borderColor: THEME.colors.primaryMuted, borderWidth: 1,
    borderRadius: 999, paddingHorizontal: 10, paddingVertical: 2,
  },
  stagePillTxt: { fontSize: 11, color: THEME.colors.primaryDark, fontWeight: '700' },
  factGrid: { marginTop: 10, gap: 8 },
  factRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  factLabel: { fontSize: 12, color: THEME.colors.textSecondary, fontWeight: '700' },
  factValue: { fontSize: 13, color: THEME.colors.primaryDark, fontWeight: '600', maxWidth: '60%', textAlign: 'right' },
  reasonBox: {
    backgroundColor: THEME.colors.surfaceSubtle, color: THEME.colors.textBody, fontSize: 12,
    padding: 8, borderRadius: 8, lineHeight: 17,
  },
  warnBox: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 6,
    backgroundColor: THEME.colors.warningLight, borderColor: THEME.colors.warningBorder, borderWidth: 1,
    borderRadius: 8, padding: 8, marginTop: 4,
  },
  warnTxt: { fontSize: 12, color: THEME.colors.warning, flex: 1 },
  observerNote: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 6, marginTop: 12,
    backgroundColor: THEME.colors.background, borderRadius: 8, padding: 10,
  },
  observerNoteTxt: { fontSize: 12, color: THEME.colors.textSecondary, flex: 1, lineHeight: 17 },
  btnRow: { flexDirection: 'row', gap: 10, marginTop: 14 },
  btn: {
    flex: 1, height: 44, borderRadius: 10, alignItems: 'center',
    justifyContent: 'center', flexDirection: 'row', gap: 6,
  },
  // Not flex: 0, which gives the button no height in a browser.
  btnFull: { flexGrow: 0, flexShrink: 0, flexBasis: 44, marginTop: 14 },
  btnPrimary: { backgroundColor: THEME.colors.success },
  btnPrimaryTxt: { color: THEME.colors.textInverse, fontWeight: '800', fontSize: 14 },
  btnDanger: { backgroundColor: THEME.colors.danger },
  btnDangerTxt: { color: THEME.colors.textInverse, fontWeight: '800', fontSize: 14 },
  btnGhost: { backgroundColor: THEME.colors.surfaceMuted },
  btnGhostTxt: { color: THEME.colors.textBody, fontWeight: '700', fontSize: 14 },
  btnDisabled: { opacity: 0.6 },
  modalBackdrop: {
    flex: 1, backgroundColor: 'rgba(15,27,45,0.55)',
    justifyContent: 'center', padding: 20,
  },
  modalCard: { backgroundColor: THEME.colors.surface, borderRadius: 14, padding: 18, gap: 10 },
  modalTitle: { fontSize: 16, fontWeight: '800', color: THEME.colors.danger },
  modalHelp: { fontSize: 12, color: THEME.colors.textSecondary, lineHeight: 17 },
  reasonInput: {
    borderWidth: 1, borderColor: THEME.colors.borderStrong, borderRadius: 10, padding: 10,
    fontSize: 13, color: THEME.colors.text, minHeight: 88, textAlignVertical: 'top',
  },
});
