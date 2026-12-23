/**
 * AdvancedClinicalCard.tsx — iter-Jun-2026 (v13, Chunk B, Ask 3)
 *
 * Standalone Advanced Clinical (Zygoma) card for the Case Details page.
 * Not gated by Phase 2 approval — users can fill it any time. Has its own
 * "Send Advanced Clinical for Approval" workflow: the button becomes active
 * once Day 30 is filled; supervisors/in-charge can then approve the block
 * independently of Phase 2/Phase 5 gates.
 *
 * Renders only for Zygoma / Pterygoid procedure types (auto-hide otherwise).
 */
import { term } from '@/utils/clinic';
import { THEME } from '@/constants/theme';
import React, { useMemo, useState, useEffect } from 'react';
import { View, Text, StyleSheet, Modal, TextInput, Alert, ActivityIndicator } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { Ionicons } from '@expo/vector-icons';
import { Calendar } from 'react-native-calendars';
import api from '../utils/api';
import { calculateOris } from '../src/utils/orisCalculator';
import { notify } from '../utils/toast';
import ToastHost from './ToastHost';

interface AdvancedClinical {
  zaga_confirmed_right?: string;
  zaga_confirmed_left?: string;
  no_sinus_disease?: boolean;
  no_oro_antral_communication?: boolean;
  screw_retained_confirmed?: boolean;
  passive_fit_verified?: boolean;
  no_radiographic_peri_implant_lesion?: boolean;
  immediate_loading_day0_at?: string;
  immediate_loading_day7_at?: string;
  immediate_loading_day30_at?: string;
  oris_success_code?: number;
  supervisor_cosign_notes?: string;
  approval_status?: 'draft' | 'pending' | 'approved';
  approved_by?: string;
  approved_at?: string;
}

interface Props {
  procedure: any;
  onChanged?: () => void;
  currentUserRole?: string;
}

const AdvancedClinicalCard: React.FC<Props> = ({ procedure, onChanged, currentUserRole }) => {
  const proctype = String(procedure?.implant_procedure_type || '');
  const isZyg = /zygoma|pterygoid/i.test(proctype);
  const [expanded, setExpanded] = useState(false);
  const [state, setState] = useState<AdvancedClinical>({});
  const [pickerFor, setPickerFor] = useState<'day0' | 'day7' | 'day30' | null>(null);
  const [saving, setSaving] = useState(false);

  // Hydrate from procedure data. Re-runs when procedure changes so the
  // approval_status pill reflects the backend after `onChanged`/refresh.
  useEffect(() => {
    const p2 = procedure?.phase2_data || {};
    setState(p2.advanced_clinical || {});
  }, [procedure]);

  const plans = Array.isArray(procedure?.implant_plans) ? procedure.implant_plans : [];
  const zygPositions = plans.filter((p: any) => (p?.implant_type === 'zygoma')).map((p: any) => p.position);
  const minTorque = useMemo(() => {
    const perImplant = (procedure?.phase2_data?.per_implant) || {};
    const torques = zygPositions.map((pos: string) => Number(perImplant[pos]?.torque_ncm)).filter((v: number) => !Number.isNaN(v) && v > 0);
    return torques.length ? Math.min(...torques) : undefined;
  }, [zygPositions, procedure?.phase2_data?.per_implant]);
  const oris = useMemo(() => calculateOris({
    no_sinus_disease: state.no_sinus_disease,
    no_oro_antral_communication: state.no_oro_antral_communication,
    screw_retained_confirmed: state.screw_retained_confirmed,
    passive_fit_verified: state.passive_fit_verified,
    no_radiographic_peri_implant_lesion: state.no_radiographic_peri_implant_lesion,
    insertion_torque_min_ncm: minTorque,
    immediate_loading_day0_completed: !!state.immediate_loading_day0_at,
  }), [state, minTorque]);

  // iter-Jun-2026 (v13, Chunk F, Ask 1): "Locking soon" trigger — the
  // Advanced Clinical (Zygoma) block should stay editable until Phase 3 has
  // been proceeded to OR 30 days have elapsed since the surgery date. Past
  // that boundary we surface an amber hint prompting the Student to close
  // it out via "Send for Approval". Section stays editable regardless.
  // Must be declared BEFORE the early `return null` so hook order is stable.
  const closeOutReady = useMemo(() => {
    const currentPhase = Number(procedure?.current_phase || 0);
    if (currentPhase >= 3) return { ready: true, reason: 'Phase 3 already proceeded' };
    const surgery = procedure?.phase2_data?.surgery_date || procedure?.phase2_submitted_at || procedure?.surgery_date;
    if (surgery) {
      const surgeryDate = new Date(surgery);
      if (!Number.isNaN(surgeryDate.getTime())) {
        const daysSince = (Date.now() - surgeryDate.getTime()) / (1000 * 60 * 60 * 24);
        if (daysSince >= 30) return { ready: true, reason: '30 days elapsed since surgery' };
      }
    }
    return { ready: false, reason: '' };
  }, [procedure]);

  if (!isZyg) return null;

  const set = (k: keyof AdvancedClinical, v: any) => setState(prev => ({ ...prev, [k]: v }));
  const toggle = (k: keyof AdvancedClinical) => set(k, !state[k]);

  const day0Filled = !!state.immediate_loading_day0_at;
  const day30Filled = !!state.immediate_loading_day30_at;
  const approvalStatus = state.approval_status || 'draft';
  const canApprove = ['supervisor', 'implant_incharge', 'administrator'].includes(String(currentUserRole || '').toLowerCase()) && approvalStatus === 'pending';
  const readOnly = approvalStatus !== 'draft';
  const canReopen = approvalStatus !== 'draft' && ['supervisor', 'implant_incharge', 'administrator'].includes(String(currentUserRole || '').toLowerCase());

  const procId = String(procedure?.id || procedure?._id || '');

  const save = async (patch: Partial<AdvancedClinical>) => {
    setSaving(true);
    try {
      const next = { ...state, ...patch };
      setState(next);
      await api.patch(`/procedures/${procId}/tabbed-phase-data/2`, {
        advanced_clinical: { ...patch, oris_success_code: oris.code },
      });
      onChanged && onChanged();
    } catch (e: any) {
      notify('Save failed', e?.response?.data?.detail || e?.message || 'Unknown error');
    } finally {
      setSaving(false);
    }
  };

  const sendForApproval = async () => {
    // iter-Jun-2026 (v13, Chunk B, Ask 3): Allow partial submission with
    // warning per user's UX choice — if Day 30 is not yet filled, we prompt
    // for confirmation instead of blocking the button entirely.
    const proceed = async () => {
      setSaving(true);
      try {
        await api.post(`/procedures/${procId}/advanced-clinical/send-for-approval`, {});
        notify('Sent', 'Advanced Clinical sent for approval.');
        onChanged && onChanged();
        setState(prev => ({ ...prev, approval_status: 'pending' }));
      } catch (e: any) {
        notify('Failed', e?.response?.data?.detail || e?.message || 'Unknown error');
      } finally {
        setSaving(false);
      }
    };
    if (!day30Filled) {
      Alert.alert(
        'Day 30 not yet filled',
        'You have not yet recorded the 30-day follow-up. Approvers may reject this submission. Do you still want to send it for approval now?',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Send Anyway', style: 'destructive', onPress: proceed },
        ],
      );
      return;
    }
    await proceed();
  };

  const approve = async () => {
    setSaving(true);
    try {
      await api.post(`/procedures/${procId}/advanced-clinical/approve`, {});
      notify('Approved', 'Advanced Clinical approved.');
      onChanged && onChanged();
      setState(prev => ({ ...prev, approval_status: 'approved' }));
    } catch (e: any) {
      notify('Failed', e?.response?.data?.detail || e?.message || 'Unknown error');
    } finally {
      setSaving(false);
    }
  };

  // iter-Jun-2026 (v13, Chunk F, Ask 1): Reopen the Advanced Clinical block
  // for further edits. Used when a section was prematurely sent for approval
  // (e.g. before Day 7 / Day 30 dates were captured). Only Supervisor /
  // Implant In-Charge / Administrator can reset the state back to 'draft'.
  const reopen = async () => {
    const proceed = async () => {
      setSaving(true);
      try {
        await api.post(`/procedures/${procId}/advanced-clinical/reopen`, {});
        notify('Reopened', 'Advanced Clinical is editable again.');
        onChanged && onChanged();
        setState(prev => ({ ...prev, approval_status: 'draft' }));
      } catch (e: any) {
        notify('Failed', e?.response?.data?.detail || e?.message || 'Unknown error');
      } finally {
        setSaving(false);
      }
    };
    Alert.alert(
      'Reopen Advanced Clinical?',
      term('This will let the Student edit Day 0 / Day 7 / Day 30 dates and ORIS toggles again. They will need to re-send for approval when done.'),
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Reopen', style: 'destructive', onPress: proceed },
      ],
    );
  };

  const orisColor = oris.code >= 3 ? THEME.colors.success : oris.code === 2 ? THEME.colors.gold : THEME.colors.danger;
  const statusColor = approvalStatus === 'approved' ? THEME.colors.success : approvalStatus === 'pending' ? THEME.colors.gold : THEME.colors.iconMuted;

  return (
    <View style={s.card} testID="zyg-advanced-clinical-card">
      <TouchableOpacity accessibilityRole="button" style={s.header} onPress={() => setExpanded(v => !v)} activeOpacity={0.75}>
        <View style={s.headerLeft}>
          <View style={s.icon}><Ionicons name="medkit-outline" size={14} color={THEME.colors.textInverse} /></View>
          <View style={{ flex: 1 }}>
            <Text style={s.title}>Advanced Clinical (Zygoma)</Text>
            <Text style={s.sub}>ZAGA · ORIS · Immediate Loading · Approval</Text>
          </View>
        </View>
        <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={20} color={THEME.colors.purple} />
      </TouchableOpacity>

      {/* Meta row — ORIS pill + Status pill BELOW header so they no longer overlap */}
      {expanded && (
        <View style={s.metaRow}>
          <View style={[s.metaPill, { backgroundColor: orisColor }]} testID="oris-pill">
            <Text style={s.metaPillText}>ORIS {oris.code}/4 · {oris.label}</Text>
          </View>
          <View style={[s.metaPill, { backgroundColor: statusColor }]} testID="approval-status-pill">
            <Text style={s.metaPillText}>{approvalStatus.toUpperCase()}</Text>
          </View>
        </View>
      )}

      {expanded && (
        <View style={s.body}>
          {/* ZAGA */}
          <View style={s.row2}>
            <View style={{ flex: 1 }}>
              <Text style={s.label}>ZAGA Right</Text>
              <TextInput accessibilityLabel="ZAGA Right" style={s.input} value={state.zaga_confirmed_right || ''} editable={!readOnly}
                onChangeText={v => set('zaga_confirmed_right', v)} placeholder="0-4" placeholderTextColor={THEME.colors.placeholder} testID="adv-zaga-right" />
            </View>
            <View style={{ flex: 1, marginLeft: 8 }}>
              <Text style={s.label}>ZAGA Left</Text>
              <TextInput accessibilityLabel="ZAGA Left" style={s.input} value={state.zaga_confirmed_left || ''} editable={!readOnly}
                onChangeText={v => set('zaga_confirmed_left', v)} placeholder="0-4" placeholderTextColor={THEME.colors.placeholder} testID="adv-zaga-left" />
            </View>
          </View>

          {/* ORIS toggles */}
          <Text style={[s.label, { marginTop: 10 }]}>ORIS Success Criteria</Text>
          {[
            ['no_sinus_disease', 'D1 · No sinus disease'],
            ['no_oro_antral_communication', 'D1 · No oro-antral communication'],
            ['screw_retained_confirmed', 'D2 · Screw-retained prosthesis'],
            ['passive_fit_verified', 'D2 · Passive fit verified'],
            ['no_radiographic_peri_implant_lesion', 'D3 · No peri-implant lesion (radiograph)'],
          ].map(([k, label]) => (
            <TouchableOpacity accessibilityRole="checkbox" accessibilityState={{ checked: !!((state as any)[k]) }} key={k} style={s.toggleRow} disabled={readOnly}
              onPress={() => toggle(k as keyof AdvancedClinical)}
              testID={`adv-toggle-${k}`}>
              <Ionicons name={(state as any)[k] ? 'checkbox' : 'square-outline'} size={20}
                color={(state as any)[k] ? THEME.colors.success : THEME.colors.textMuted} />
              <Text style={s.toggleText}>{label}</Text>
            </TouchableOpacity>
          ))}

          {/* Immediate Loading — 3 centred calendar tiles with per-day pills */}
          <Text style={[s.label, { marginTop: 12 }]}>Immediate Loading Protocol</Text>
          <View style={s.dayRow}>
            {(['day0', 'day7', 'day30'] as const).map(day => {
              const key = `immediate_loading_${day}_at` as keyof AdvancedClinical;
              const dateStr = String(state[key] || '');
              const done = !!dateStr;
              return (
                <TouchableOpacity accessibilityRole="button" key={day} style={s.dayTile}
                  onPress={() => !readOnly && setPickerFor(day)}
                  testID={`adv-day-${day}`}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    <Text style={s.dayLabel}>{day === 'day0' ? 'Day 0' : day === 'day7' ? 'Day 7' : 'Day 30'}</Text>
                    {/* iter-Jun-2026 (v13, Chunk F, Ask 1): per-day "done" mini pill. */}
                    {done && (
                      <View style={s.dayDonePill} testID={`adv-day-${day}-done-pill`}>
                        <Ionicons name="checkmark" size={9} color={THEME.colors.textInverse} />
                        <Text style={s.dayDonePillText}>DONE</Text>
                      </View>
                    )}
                  </View>
                  <Ionicons name="calendar-outline" size={24} color={dateStr ? THEME.colors.purple : THEME.colors.iconMuted} />
                  <Text style={[s.dayDate, { color: dateStr ? THEME.colors.textBody : THEME.colors.textMuted }]}>{dateStr || 'Pick date'}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* iter-Jun-2026 (v13, Chunk F, Ask 1): Amber "Locking soon" hint
              — surfaces once we're past Phase 3 or 30 days since surgery.
              The section remains editable; the hint only prompts the
              Student to close it out via Send for Approval. */}
          {closeOutReady.ready && approvalStatus === 'draft' && (
            <View style={s.lockingSoonBanner} testID="adv-locking-soon">
              <Ionicons name="time-outline" size={16} color={THEME.colors.warning} />
              <Text style={s.lockingSoonText}>
                Locking soon — {closeOutReady.reason}. Please review the dates above and tap “Send Advanced Clinical for Approval” to close this section out.
              </Text>
            </View>
          )}

          {/* Approval workflow buttons */}
          <View style={s.actionsRow}>
            {approvalStatus === 'draft' && (day0Filled || closeOutReady.ready) && (
              <TouchableOpacity accessibilityRole="button"
                style={s.actionBtn}
                disabled={saving}
                onPress={sendForApproval}
                testID="adv-send-approval">
                {saving ? <ActivityIndicator color={THEME.colors.textInverse} size="small" /> : (
                  <>
                    <Ionicons name="paper-plane-outline" size={14} color={THEME.colors.textInverse} />
                    <Text style={s.actionBtnText}>Send Advanced Clinical for Approval</Text>
                  </>
                )}
              </TouchableOpacity>
            )}
            {canApprove && (
              <TouchableOpacity accessibilityRole="button" style={s.approveBtn} onPress={approve} disabled={saving} testID="adv-approve">
                {saving ? <ActivityIndicator color={THEME.colors.textInverse} size="small" /> : (
                  <>
                    <Ionicons name="checkmark-done-outline" size={14} color={THEME.colors.textInverse} />
                    <Text style={s.actionBtnText}>Approve Advanced Clinical</Text>
                  </>
                )}
              </TouchableOpacity>
            )}
            {/* iter-Jun-2026 (v13, Chunk F, Ask 1): Reopen for approvers. */}
            {canReopen && (
              <TouchableOpacity accessibilityRole="button" style={s.reopenBtn} onPress={reopen} disabled={saving} testID="adv-reopen">
                {saving ? <ActivityIndicator color={THEME.colors.textInverse} size="small" /> : (
                  <>
                    <Ionicons name="lock-open-outline" size={14} color={THEME.colors.textInverse} />
                    <Text style={s.actionBtnText}>Reopen for Edits</Text>
                  </>
                )}
              </TouchableOpacity>
            )}
          </View>
          {approvalStatus === 'draft' && !closeOutReady.ready && !day0Filled && (
            <Text style={s.hint}>Fill Day 0 to begin the Immediate Loading Protocol. Send for Approval will unlock once you have all three follow-ups (or 30 days from surgery / Phase 3 has proceeded).</Text>
          )}
          {approvalStatus === 'draft' && !closeOutReady.ready && day0Filled && !day30Filled && (
            <Text style={s.hint}>Continue filling Day 7 and Day 30 as follow-ups happen. Send for Approval becomes available once Phase 3 is proceeded to or 30 days have elapsed since surgery.</Text>
          )}
          {approvalStatus === 'draft' && !closeOutReady.ready && day30Filled && (
            <Text style={s.hint}>Day 30 recorded — you can now Send for Approval when ready.</Text>
          )}
        </View>
      )}

      {/* Calendar Modal */}
      <Modal visible={pickerFor !== null} transparent animationType="fade" onRequestClose={() => setPickerFor(null)}>
<ToastHost />
        <View style={s.modalBackdrop}>
          <View style={s.modalCard} testID="adv-calendar-modal">
            <Text accessibilityRole="header" style={s.modalTitle}>Pick date — {pickerFor === 'day0' ? 'Day 0' : pickerFor === 'day7' ? 'Day 7' : 'Day 30'}</Text>
            <Calendar
              onDayPress={(day: any) => {
                if (!pickerFor) return;
                const k = `immediate_loading_${pickerFor}_at` as keyof AdvancedClinical;
                setPickerFor(null);
                save({ [k]: day.dateString } as any);
              }}
              theme={{ selectedDayBackgroundColor: THEME.colors.purple, arrowColor: THEME.colors.purple, todayTextColor: THEME.colors.purple }}
            />
            <TouchableOpacity accessibilityRole="button" style={s.modalCancel} onPress={() => setPickerFor(null)}>
              <Text style={s.modalCancelText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const s = StyleSheet.create({
  card: { backgroundColor: THEME.colors.surface, borderRadius: 12, marginHorizontal: 12, marginTop: 8, padding: 12, borderLeftWidth: 4, borderLeftColor: THEME.colors.purple, borderWidth: 1, borderColor: THEME.colors.border, shadowColor: THEME.colors.black, shadowOpacity: 0.04, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
  icon: { width: 26, height: 26, borderRadius: 13, backgroundColor: THEME.colors.purple, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 14, fontWeight: '800', color: THEME.colors.purple },
  sub: { fontSize: 12, color: THEME.colors.purple, marginTop: 1 },
  metaRow: { flexDirection: 'row', gap: 6, marginTop: 10, flexWrap: 'wrap' },
  metaPill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  metaPillText: { color: THEME.colors.textInverse, fontSize: 11, fontWeight: '900', letterSpacing: 0.3 },
  body: { marginTop: 10 },
  row2: { flexDirection: 'row', marginBottom: 6 },
  label: { fontSize: 12, fontWeight: '700', color: THEME.colors.textBody, marginBottom: 4, marginTop: 4 },
  input: { backgroundColor: THEME.colors.background, borderRadius: 6, borderWidth: 1, borderColor: THEME.colors.borderStrong, paddingHorizontal: 10, paddingVertical: 8, fontSize: 13, color: THEME.colors.text },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 },
  toggleText: { fontSize: 12, color: THEME.colors.textBody },
  dayRow: { flexDirection: 'row', gap: 6, justifyContent: 'center', alignItems: 'stretch' },
  dayTile: { flex: 1, alignItems: 'center', paddingVertical: 12, borderRadius: 10, borderWidth: 1, borderColor: THEME.colors.purpleBorder, backgroundColor: THEME.colors.purpleLight, gap: 4 },
  dayLabel: { fontSize: 12, fontWeight: '800', color: THEME.colors.purple },
  dayDate: { fontSize: 12, fontWeight: '600' },
  actionsRow: { flexDirection: 'row', gap: 8, marginTop: 12 },
  actionBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 10, borderRadius: 8, backgroundColor: THEME.colors.purple },
  actionBtnDisabled: { backgroundColor: THEME.colors.iconMuted },
  approveBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 10, borderRadius: 8, backgroundColor: THEME.colors.success },
  reopenBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 10, borderRadius: 8, backgroundColor: THEME.colors.textMuted },
  actionBtnText: { color: THEME.colors.textInverse, fontWeight: '800', fontSize: 12 },
  hint: { fontSize: 12, color: THEME.colors.textMuted, fontStyle: 'italic', marginTop: 6, textAlign: 'center' },
  // iter-Jun-2026 (v13, Chunk F, Ask 1): amber "Locking soon" banner + per-day done pill.
  lockingSoonBanner: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 6,
    backgroundColor: THEME.colors.warningLight, borderColor: THEME.colors.warningBorder, borderWidth: 1,
    borderRadius: 8, padding: 8, marginTop: 10,
  },
  lockingSoonText: { flex: 1, fontSize: 12, color: THEME.colors.warning, fontWeight: '600', lineHeight: 15 },
  dayDonePill: {
    flexDirection: 'row', alignItems: 'center', gap: 2,
    backgroundColor: THEME.colors.success, paddingHorizontal: 5, paddingVertical: 2, borderRadius: 999,
  },
  dayDonePillText: { color: THEME.colors.textInverse, fontSize: 11, fontWeight: '900', letterSpacing: 0.3 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center', alignItems: 'center', padding: 12 },
  modalCard: { backgroundColor: THEME.colors.surface, borderRadius: 12, padding: 12, width: '100%', maxWidth: 380 },
  modalTitle: { fontSize: 13, fontWeight: '800', color: THEME.colors.purple, marginBottom: 8, textAlign: 'center' },
  modalCancel: { paddingVertical: 10, marginTop: 6, alignItems: 'center' },
  modalCancelText: { color: THEME.colors.purple, fontWeight: '700' },
});

export default AdvancedClinicalCard;
