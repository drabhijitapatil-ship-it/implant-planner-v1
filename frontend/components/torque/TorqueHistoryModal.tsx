import { THEME } from '@/constants/theme';
import React, { useEffect, useState } from 'react';
import { Modal, View, Text, ScrollView, ActivityIndicator } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { Ionicons } from '@expo/vector-icons';
import api from '../../utils/api';
import { styles } from './TorqueSection';
import ToastHost from '../ToastHost';

const CTX: Record<string, string> = { phase2_temporary: 'Phase 2 · Temporary', phase3_second_stage: 'Phase 3 · Second stage', phase3_delayed_temporary: 'Phase 3 · Delayed temporary',
  phase4_final: 'Phase 4 · Final delivery', phase5_recall: 'Phase 5 · Recall' };
const DEV: Record<string, string> = { none: 'Within recommendation', below: 'Below recommendation', above: 'Above recommendation', not_assessed: 'Not assessed' };
const REASON: Record<string, string> = { low_primary_stability: 'Low primary stability', temporary_reduced: 'Temporary – reduced on purpose', hand_tightened: 'Hand-tightened',
  wrench_unavailable: 'Wrench or driver not available', access_limited: 'Limited access / angulated channel', screw_or_driver_damaged: 'Screw or driver damaged',
  patient_discomfort: 'Patient discomfort', supervisor_instruction: 'As instructed by supervising faculty', not_applicable: 'No torque applicable', other: 'Other' };

/** T6 — read-only screw torque timeline per implant. */
export default function TorqueHistoryModal({ visible, procedureId, onClose }: { visible: boolean; procedureId: string; onClose: () => void }) {
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState(false);
  const load = () => { setErr(false); api.get(`/procedures/${procedureId}/screw-torque/history`).then((r) => setData(r.data)).catch(() => setErr(true)); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (visible) load(); }, [visible, procedureId]);
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
<ToastHost />
      <View style={{ flex: 1, backgroundColor: THEME.colors.background, paddingTop: 40 }} testID="torque-history">
        <View style={[styles.head, { paddingHorizontal: 16 }]}>
          <Text style={styles.title}>Screw Torque History</Text>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} testID="torque-history-close" style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="close" size={24} color={THEME.colors.text} /></TouchableOpacity>
        </View>
        {err ? <TouchableOpacity accessibilityRole="button" onPress={load} testID="torque-history-retry"><Text style={[styles.warn, { padding: 16 }]}>Could not load history — tap to retry</Text></TouchableOpacity> : !data ? <ActivityIndicator style={{ marginTop: 24 }} /> : (
          <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
            {data.implants.map((imp: any) => {
              const items = [...imp.records.map((r: any) => ({ ...r, _t: 'r' })), ...imp.events.map((e: any) => ({ ...e, _t: 'e' })), ...(imp.cements || []).map((c: any) => ({ ...c, _t: 'c' }))]
                .sort((a, b) => String(a.visit_date || a.recorded_at).localeCompare(String(b.visit_date || b.recorded_at)));
              const ld = data.loading?.[imp.fdi];
              return (
                <View key={imp.fdi} style={styles.card}>
                  <Text accessibilityRole="header" style={styles.cardTitle}>FDI {imp.fdi} {imp.system ? `· ${imp.system}` : ''}</Text>
                  {ld?.label && <Text style={styles.loadText}>{ld.label} · {ld.loading_date}{ld.final_loading_date ? `\nFinal loading · ${ld.final_loading_date}` : ''}</Text>}
                  {items.length === 0 && <Text style={styles.small}>No torque recorded yet.</Text>}
                  {items.map((x: any) => x._t === 'c' ? (
                    <View key={x.id} style={styles.joint} testID={`history-cement-${imp.fdi}`}>
                      <Text style={styles.jointLabel}>{x.visit_date} · {CTX[x.context]} · Cement</Text>
                      <Text style={styles.small}>{x.cement_type}{x.cement_other_name ? ` (${x.cement_other_name})` : ''}{x.product_name ? ` · ${x.product_name}` : ''}</Text>
                      <Text style={styles.tiny}>{x.recorded_by_name}</Text>
                    </View>
                  ) : x._t === 'r' ? (
                    <View key={x.id} style={[styles.joint, x.superseded_by && { opacity: 0.55 }]}>
                      <Text style={styles.jointLabel}>{x.visit_date} · {CTX[x.context]}{x.prosthesis_stage === 'final' && x.context !== 'phase4_final' ? ' · final prosthesis' : ''}</Text>
                      <Text style={styles.small}>{({ prosthetic_screw_direct: 'Prosthetic screw', abutment_screw: 'Abutment screw', multi_unit_abutment: 'Multi-unit abutment', attachment_abutment: 'Attachment abutment', bar_screw: 'Bar screw', prosthetic_screw_on_mua: 'Prosthetic screw (on MUA)' } as any)[x.joint_kind]}: {x.applied_ncm != null ? `${x.applied_ncm} Ncm` : x.method.replace('_', '-')}{x.carried_forward ? ' (carried forward)' : ''} · {x.recommendation_text} · {DEV[x.deviation]}</Text>
                      {!!x.reason_code && <Text style={styles.small}>Reason: {REASON[x.reason_code] || x.reason_code}{x.reason_note ? ` — ${x.reason_note}` : ''}{x.pending_final_torque ? (x.resolved_by_record_id ? ' · pending → resolved' : ' · pending final torque') : ''}</Text>}
                      <Text style={styles.tiny}>{x.recorded_by_name}{x.wrench_label_at_save ? ` · ${x.wrench_label_at_save}` : ''}{x.retorqued_10min ? ' · re-tightened after 10 min' : ''}{x.new_screw ? ' · new screw' : ''}{x.prosthesis_changed ? ' · prosthesis changed in Phase 4 Step 1' : x.superseded_by ? ' · superseded' : ''}</Text>
                    </View>
                  ) : (
                    <View key={x.id} style={styles.joint}>
                      <Text style={styles.jointLabel}>{x.visit_date} · Phase 5 screw check</Text>
                      <Text style={styles.small}>{x.joint_label}: {x.finding_label}{x.applied_ncm ? ` · ${x.applied_ncm} Ncm` : ''}{x.complication ? ' · complication logged' : ''}</Text>
                    </View>
                  ))}
                </View>);
            })}
          </ScrollView>)}
      </View>
    </Modal>
  );
}
