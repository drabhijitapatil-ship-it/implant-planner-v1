/**
 * iter-388 — Phase 5: Follow-up & Maintenance section on the case detail.
 * Renders only for completed cases: start-next-appointment button (owner),
 * approval actions (assigned faculty, combined rule when sup == in-charge)
 * and expandable read-only tabs for every appointment.
 */
import { term } from '@/utils/clinic';
import { THEME } from '@/constants/theme';
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, TextInput, StyleSheet, Alert, Modal, ActivityIndicator } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import api from '../utils/api';
import { useAuth } from '../contexts/AuthContext';
import RadiographCompare from './RadiographCompare';
import { notify } from '../utils/toast';
import CaseTeamModal from './CaseTeamModal';
import ToastHost from './ToastHost';

const ORDINALS = ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Ninth', 'Tenth'];
const ord = (n: number) => `${n}${n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
const nextLabel = (n: number) => `${ORDINALS[n - 1] || ord(n)} Follow up Appointment`;

const STATUS_META: Record<string, { txt: string; bg: string; fg: string }> = {
  pending_supervisor: { get txt() { return term('Awaiting Supervisor'); }, bg: THEME.colors.warningLight, fg: THEME.colors.warning },
  pending_incharge: { get txt() { return term('Awaiting In-Charge'); }, bg: THEME.colors.warningLight, fg: THEME.colors.warning },
  approved: { txt: 'Approved', bg: THEME.colors.successLight, fg: THEME.colors.successDark },
  rejected: { txt: 'Returned for Revision', bg: THEME.colors.dangerLight, fg: THEME.colors.dangerDark },
};

const Row = ({ label, value }: { label: string; value?: any }) => {
  if (value === undefined || value === null || value === '') return null;
  return (
    <View style={st.row}>
      <Text style={st.rowLabel}>{label}</Text>
      <Text style={st.rowValue}>{String(value)}</Text>
    </View>
  );
};

const PROBING_SITES: [string, string][] = [
  ['kgw', 'KGW'], ['vestibular', 'V'], ['distal', 'D'], ['mesial', 'M'], ['lingual', 'L'],
];

const SOFT_TISSUE_KEYS: [string, string][] = [
  ['bleeding_on_probing', 'Bleeding on probing'],
  ['soft_tissue_inflammation', 'Inflammation'],
  ['ulceration', 'Ulceration'],
  ['swelling', 'Swelling'],
];

function FollowUpDetails({ fu, procedure }: { fu: any; procedure: any }) {
  const g = fu.general || {}; const h = fu.oral_hygiene || {}; const po = fu.prosthesis_occlusion || {};
  const stt = fu.soft_tissue || {}; const od = fu.overdenture;
  const fmt = (o: any) => o?.status ? `${o.status}${o.details ? ` — ${o.details}` : ''}` : undefined;
  // iter-389: old (case-level) vs new (per-implant) soft-tissue / mobility shapes
  const sttIsPerImplant = !stt.bleeding_on_probing;
  const mobIsPerImplant = po.implant_mobility && typeof po.implant_mobility === 'object';
  // Phase 4 radiographs for the 3-way comparison readback
  const phase4ByTooth: Record<string, string> = {};
  Object.entries((procedure?.phase4_step2_iopa_uploads || {}) as Record<string, any>).forEach(([t, u]) => {
    if (u?.filename) phase4ByTooth[t] = String(u.filename);
  });
  const phase4Opg: string | null = procedure?.phase4_step2_opg_upload?.filename || null;
  const hasRadiographs = !!fu.opg_upload || Object.keys(fu.iopa_uploads || {}).length > 0;
  return (
    <View style={{ marginTop: 8 }}>
      <Row label="Date" value={fu.date} />
      {fu.preexisting_condition_review?.status ? <Row label="Pre-existing condition" value={fmt(fu.preexisting_condition_review)} /> : null}
      <Row label="New systemic condition" value={fu.new_systemic_condition?.answer ? `${fu.new_systemic_condition.answer}${fu.new_systemic_condition.details ? ` — ${fu.new_systemic_condition.details}` : ''}` : undefined} />
      {Object.entries(fu.survival_review || {}).map(([tooth, v]: any) => {
        const reason = v.reason ? ` — ${v.reason === 'Other' ? (v.reason_other_text || 'Other') : v.reason}` : '';
        return <Row key={tooth} label={`Implant ${tooth} survival`} value={`${v.status}${reason}${v.details ? ` — ${v.details}` : ''}`} />;
      })}
      <Row label="Comfort" value={g.comfort === 'No' ? `No — ${g.comfort_details}` : g.comfort} />
      <Row label="Pain" value={g.pain === 'Yes' ? `Yes — ${g.pain_details}` : g.pain} />
      <Row label="Chewing ability" value={g.chewing_ability} />
      <Row label="Speech" value={g.speech} />
      <Row label="Esthetics" value={g.esthetics} />
      <Row label="Lindquist Plaque index" value={h.plaque_index} />
      <Row label="Hygiene — prosthesis" value={h.hygiene_prosthesis} />
      <Row label="Hygiene — implant components" value={h.hygiene_components} />
      <Row label="Access for cleaning" value={h.access_cleaning} />
      {Object.entries(fu.probing_depths || {}).map(([tooth, v]: any) => {
        // iter-390: longitudinal deltas — vs Phase 4 Step 2 baseline + vs previous follow-up.
        const bp = procedure?.baseline_probing_depths || {};
        const base = bp[tooth] || bp['case'] || null;
        const priors = (procedure?.followups || []).filter((f: any) => f.number < fu.number && f.status !== 'rejected');
        const prevFU = priors.length ? priors[priors.length - 1] : null;
        const prevVals = prevFU?.probing_depths?.[tooth] || null;
        const deltaLine = (ref: any) => PROBING_SITES.map(([k, sh]) => {
          const c = parseFloat(String(v?.[k] ?? '')); const r = parseFloat(String(ref?.[k] ?? ''));
          if (isNaN(c) || isNaN(r)) return `${sh} —`;
          const d = +(c - r).toFixed(1);
          return `${sh} ${d > 0 ? '+' : ''}${d}`;
        }).join(' · ');
        const prevOrd = prevFU ? `${['1st', '2nd', '3rd'][prevFU.number - 1] || `${prevFU.number}th`} FU` : '';
        return (
          <React.Fragment key={`pd-${tooth}`}>
            <Row label={`Probing ${tooth} (KGW/V/D/M/L mm)`}
              value={`${v.kgw || '—'} / ${v.vestibular || '—'} / ${v.distal || '—'} / ${v.mesial || '—'} / ${v.lingual || '—'}`} />
            {base ? <Row label={`Δ vs baseline (${tooth})`} value={deltaLine(base)} /> : null}
            {prevVals ? <Row label={`Δ vs ${prevOrd} (${tooth})`} value={deltaLine(prevVals)} /> : null}
          </React.Fragment>
        );
      })}
      {sttIsPerImplant ? (
        Object.entries(stt).map(([tooth, params]: any) => (
          <Row key={`stt-${tooth}`} label={`Soft tissue — ${tooth}`}
            value={SOFT_TISSUE_KEYS.map(([k, lbl]) => {
              const e = params?.[k];
              return `${lbl}: ${e?.status || '—'}${e?.status === 'Present' && e?.details ? ` (${e.details})` : ''}`;
            }).join(' · ')} />
        ))
      ) : (
        <>
          <Row label="Bleeding on probing" value={fmt(stt.bleeding_on_probing)} />
          <Row label="Soft tissue inflammation" value={fmt(stt.soft_tissue_inflammation)} />
          <Row label="Ulceration" value={fmt(stt.ulceration)} />
          <Row label="Swelling" value={fmt(stt.swelling)} />
        </>
      )}
      {mobIsPerImplant ? (
        Object.entries(po.implant_mobility || {}).map(([tooth, v]: any) => (
          <Row key={`mob-${tooth}`} label={`Implant ${tooth} mobility`} value={v} />
        ))
      ) : (
        <Row label="Implant mobility" value={po.implant_mobility} />
      )}
      <Row label="Prosthesis stability" value={po.prosthesis_stability === 'Mobile' ? `Mobile — ${po.prosthesis_stability_details}` : po.prosthesis_stability} />
      <Row label="Prosthesis integrity" value={po.prosthesis_integrity} />
      <Row label="Component integrity" value={po.component_integrity} />
      <Row label="Occlusion" value={po.occlusion} />
      {od ? (<>
        <Row label="Pressure areas (overdenture)" value={od.pressure_areas} />
        <Row label="Occlusion / balanced contact" value={od.occlusion_balanced} />
        <Row label="Attachment integrity" value={od.attachment_integrity} />
        <Row label="Denture hygiene" value={od.denture_hygiene} />
      </>) : null}
      <Row label="Patient feedback" value={fu.patient_feedback} />
      {(fu.faculty_comments || []).map((c: any, i: number) => (
        <Row key={i} label={`${c.role === 'supervisor' ? term('Supervisor') : term('In-Charge')} remark`} value={c.comment} />
      ))}
      {fu.rejection_reason ? <Row label="Rejection reason" value={`${fu.rejection_reason} (${fu.rejected_by})`} /> : null}
      {/* iter-389: 3-way radiograph comparison — Phase 2 → Phase 4 → this follow-up */}
      {hasRadiographs && (
        <View style={{ marginHorizontal: -16 }}>
          <RadiographCompare
            procedure={procedure}
            iopaUploads={fu.iopa_uploads || {}}
            opgUpload={fu.opg_upload || null}
            followupMode={{ phase4ByTooth, phase4Opg, currentLabel: `Current — ${fu.label}` }}
          />
        </View>
      )}
    </View>
  );
}

export default function FollowUpSection({ procedure, onChanged }: { procedure: any; onChanged: () => void }) {
  const { user } = useAuth();
  const router = useRouter();
  const [expanded, setExpanded] = useState<number | null>(null);
  const [acting, setActing] = useState(false);
  const [rejectFor, setRejectFor] = useState<number | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const [info, setInfo] = useState<any>(null);
  const [oldServer, setOldServer] = useState(false);
  const [teamOpen, setTeamOpen] = useState(false);
  const [askIncharge, setAskIncharge] = useState(false);
  const pid = String(procedure?.id || procedure?._id || '');
  const completed = procedure?.status === 'completed';
  const orphan = !completed && Object.values(procedure?.continuity_flags || {}).some(Boolean);
  const loadTeam = useCallback(() => {
    if (!pid || !(completed || orphan) || user?.role === 'nurse') return;
    api.get(`/continuity/cases/${pid}`).then((r) => { setInfo(r.data); setOldServer(false); })
      .catch((e) => { if (e?.response?.status === 404) setOldServer(true); });
  }, [pid, completed, orphan, user?.role]);
  useEffect(() => { loadTeam(); }, [loadTeam, procedure?.followups?.length]);

  if (orphan && info?.can_change_faculty) {
    return (
      <View style={[st.section, { borderColor: THEME.colors.warningBorder }]} testID="case-needs-people">
        <Text style={st.title}>{term('This case needs a new person')}</Text>
        <Text style={st.teamLine}>{term('Someone on the team has left. Choose who takes over so treatment can continue.')}</Text>
        <TouchableOpacity accessibilityRole="button" style={[st.startBtn, { marginTop: 10 }]} onPress={() => setTeamOpen(true)} testID="assign-case-btn">
          <Text style={st.btnTxt}>Assign</Text>
        </TouchableOpacity>
        {teamOpen && <CaseTeamModal procedureId={pid} onClose={() => setTeamOpen(false)} onSaved={onChanged} />}
      </View>
    );
  }
  if (!completed) return null;
  const followups: any[] = procedure.followups || [];
  const uid = String(user?.id || (user as any)?._id || '');
  const role = user?.role;
  // The people looking after the case today; the server decides (case_continuity.py).
  const team = info?.team;
  // A server without case continuity answers 404: fall back to the people named on the case.
  const isOwner = oldServer && ((role === 'student' && String(procedure.student_id) === uid) || String(procedure.created_by_id) === uid);
  const isSup = !!uid && (oldServer ? procedure.supervisor_id : team?.clinician?.id) === uid;
  const isInc = !!uid && (oldServer ? procedure.implant_incharge_id : team?.incharge?.id) === uid;
  const samePerson = oldServer ? !!procedure.supervisor_id && procedure.supervisor_id === procedure.implant_incharge_id
    : !!team?.clinician && team.clinician.id === team.incharge?.id;

  const last = followups[followups.length - 1];
  const nextNum = last ? (last.status === 'rejected' ? last.number : last.number + 1) : 1;
  const canSubmit = info?.can_submit || isOwner;
  const canStartNext = canSubmit && (!last || last.status === 'approved');
  const canResubmit = canSubmit && last?.status === 'rejected';

  const canApprove = (fu: any) => {
    if (fu.submitted_by_id === uid && !samePerson) return false;
    if (fu.status === 'pending_supervisor') return isSup;
    if (fu.status === 'pending_incharge') return isInc;
    return false;
  };

  const doApprove = async (fu: any) => {
    setActing(true);
    try {
      const res = await api.post(`/procedures/${procedure.id || procedure._id}/followups/${fu.number}/approve`, { action: 'approve', comment: '', escalate: askIncharge });
      setAskIncharge(false);
      Alert.alert('Approved', res.data?.message || 'Follow-up approved.', [{ text: 'OK', onPress: onChanged }]);
    } catch (e: any) {
      notify('Error', e?.response?.data?.detail || 'Approval failed');
    } finally { setActing(false); }
  };

  const doReject = async () => {
    if (!rejectReason.trim()) { notify('Reason required', 'Please provide a reason for returning this follow-up.'); return; }
    setActing(true);
    try {
      await api.post(`/procedures/${procedure.id || procedure._id}/followups/${rejectFor}/approve`, { action: 'reject', rejection_reason: rejectReason.trim() });
      setRejectFor(null); setRejectReason('');
      Alert.alert('Returned', 'Follow-up returned for revision.', [{ text: 'OK', onPress: onChanged }]);
    } catch (e: any) {
      notify('Error', e?.response?.data?.detail || 'Rejection failed');
    } finally { setActing(false); }
  };

  return (
    <View style={st.section} data-testid="followup-section" testID="followup-section">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 }}>
        <Ionicons name="repeat" size={20} color={THEME.colors.teal} />
        <Text style={st.title}>Phase 5 — Follow-up &amp; Maintenance</Text>
      </View>

      {info && (
        <View style={st.team} testID="followup-team">
          <Text style={st.teamLine}><Text style={st.teamKey}>Follow-up clinician: </Text>{team.clinician?.name || 'Nobody'}</Text>
          {!!team.pg && <Text style={st.teamLine}><Text style={st.teamKey}>{term('PG student')}: </Text>{team.pg.name}</Text>}
          <Text style={st.teamLine}><Text style={st.teamKey}>{term('In-Charge')}: </Text>{team.incharge?.name || 'Nobody'}</Text>
          {!!info.recall?.next_due && (
            <Text style={[st.teamLine, info.recall.recall_status === 'overdue' && { color: THEME.colors.danger, fontWeight: '700' }]}>
              <Text style={st.teamKey}>Next recall: </Text>{info.recall.next_due.split('-').reverse().join('-')}{info.recall.recall_status === 'overdue' ? ' (overdue)' : ''}
            </Text>
          )}
          {team.needs_clinician && <Text style={[st.teamLine, { color: THEME.colors.warning, fontWeight: '700' }]}>{term('The In-Charge is standing in. Choose a follow-up clinician.')}</Text>}
          {info.can_manage && (
            <TouchableOpacity accessibilityRole="button" style={st.teamBtn} onPress={() => setTeamOpen(true)} testID="manage-followup-team">
              <Text style={st.teamBtnTxt}>Change team or recall</Text>
            </TouchableOpacity>
          )}
        </View>
      )}
      {teamOpen && <CaseTeamModal procedureId={pid} onClose={() => setTeamOpen(false)} onSaved={(d) => { setInfo(d); onChanged(); }} />}

      {followups.length === 0 && (
        <Text style={st.emptyTxt}>No follow-up appointments recorded yet. Every appointment starts with an Implant Survival Review.</Text>
      )}

      {followups.map(fu => {
        const meta = STATUS_META[fu.status] || STATUS_META.approved;
        const open = expanded === fu.number;
        return (
          <View key={fu.number} style={st.fuCard} data-testid={`followup-card-${fu.number}`}>
            <TouchableOpacity accessibilityRole="button" style={st.fuHeader} onPress={() => setExpanded(open ? null : fu.number)} testID={`followup-toggle-${fu.number}`}>
              <Text style={st.fuLabel}>{fu.label}</Text>
              <View style={[st.pill, { backgroundColor: meta.bg }]}>
                <Text style={[st.pillTxt, { color: meta.fg }]}>{meta.txt}</Text>
              </View>
              <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={THEME.colors.iconMuted} />
            </TouchableOpacity>
            {open && <FollowUpDetails fu={fu} procedure={procedure} />}
            {canApprove(fu) && fu.status === 'pending_supervisor' && !samePerson && !fu.incharge_approved_at && (
              fu.complications?.length ? (
                <Text style={st.goesOn} testID={`followup-complications-${fu.number}`}>{term(`Goes to the In-Charge after you approve: ${fu.complications.join(', ')}.`)}</Text>
              ) : (
                <TouchableOpacity accessibilityRole="checkbox" accessibilityState={{ checked: askIncharge }} style={st.escalate} onPress={() => setAskIncharge(!askIncharge)} testID={`followup-escalate-${fu.number}`}>
                  <Ionicons name={askIncharge ? 'checkbox' : 'square-outline'} size={20} color={THEME.colors.primary} />
                  <Text style={st.teamLine}>{term('Also send to the In-Charge')}</Text>
                </TouchableOpacity>
              )
            )}
            {canApprove(fu) && (
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
                <TouchableOpacity accessibilityRole="button" style={[st.btn, { backgroundColor: THEME.colors.successDark }]} disabled={acting} onPress={() => doApprove(fu)} testID={`followup-approve-${fu.number}`}>
                  {acting ? <ActivityIndicator color={THEME.colors.textInverse} size="small" /> : <Text style={st.btnTxt}>{samePerson ? term('Approve (Supervisor & In-Charge)') : 'Approve'}</Text>}
                </TouchableOpacity>
                <TouchableOpacity accessibilityRole="button" style={[st.btn, { backgroundColor: THEME.colors.dangerDark }]} disabled={acting} onPress={() => setRejectFor(fu.number)} testID={`followup-reject-${fu.number}`}>
                  <Text style={st.btnTxt}>Reject</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        );
      })}

      {(canStartNext || canResubmit) && (
        <TouchableOpacity accessibilityRole="button"
          style={st.startBtn}
          onPress={() => router.push(`/procedures/followup/${procedure.id || procedure._id}?n=${nextNum}`)}
          data-testid="start-followup-btn" testID="start-followup-btn"
        >
          <Ionicons name={canResubmit ? 'refresh' : 'add-circle'} size={18} color={THEME.colors.textInverse} />
          <Text style={st.btnTxt}>
            {canResubmit ? `Revise & Resubmit ${nextLabel(nextNum)}` : `Start ${nextLabel(nextNum)}`}
          </Text>
        </TouchableOpacity>
      )}

      <Modal visible={rejectFor !== null} transparent animationType="fade" onRequestClose={() => setRejectFor(null)}>
<ToastHost />
        <View style={st.modalOverlay}>
          <View style={st.modalCard}>
            <Text style={{ fontSize: 15, fontWeight: '800', color: THEME.colors.text, marginBottom: 10 }}>Return Follow-up for Revision</Text>
            <TextInput accessibilityLabel="Return Follow-up for Revision" style={st.reasonInput} multiline placeholder="Reason for rejection..."
              value={rejectReason} onChangeText={setRejectReason} testID="followup-reject-reason" />
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
              <TouchableOpacity accessibilityRole="button" style={[st.btn, { backgroundColor: THEME.colors.iconMuted }]} onPress={() => setRejectFor(null)}>
                <Text style={st.btnTxt}>Back</Text>
              </TouchableOpacity>
              <TouchableOpacity accessibilityRole="button" style={[st.btn, { backgroundColor: THEME.colors.dangerDark }]} disabled={acting} onPress={doReject} testID="followup-reject-confirm">
                {acting ? <ActivityIndicator color={THEME.colors.textInverse} size="small" /> : <Text style={st.btnTxt}>Confirm Reject</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const st = StyleSheet.create({
  section: { backgroundColor: THEME.colors.surface, borderRadius: 12, padding: 16, marginTop: 16, borderWidth: 1, borderColor: THEME.colors.tealBorder },
  title: { fontSize: 16, fontWeight: '700', color: THEME.colors.teal, flex: 1 },
  emptyTxt: { fontSize: 12.5, color: THEME.colors.textMuted, fontStyle: 'italic', marginBottom: 10 },
  team: { padding: 12, borderRadius: 10, backgroundColor: THEME.colors.tealLight, marginBottom: 12, gap: 3 },
  teamLine: { fontSize: 13, lineHeight: 19, color: THEME.colors.textBody },
  teamKey: { fontWeight: '700', color: THEME.colors.text },
  teamBtn: { minHeight: 40, justifyContent: 'center', alignSelf: 'flex-start' },
  teamBtnTxt: { fontSize: 13, fontWeight: '800', color: THEME.colors.teal },
  goesOn: { fontSize: 13, lineHeight: 19, color: THEME.colors.warning, fontWeight: '600', marginTop: 10 },
  escalate: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, marginTop: 6 },
  fuCard: { borderWidth: 1, borderColor: THEME.colors.border, borderRadius: 10, padding: 12, marginBottom: 10, backgroundColor: THEME.colors.surfaceSubtle },
  fuHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  fuLabel: { flex: 1, fontSize: 13.5, fontWeight: '700', color: THEME.colors.text },
  pill: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999 },
  pillTxt: { fontSize: 11, fontWeight: '800' },
  row: { flexDirection: 'row', paddingVertical: 4, borderBottomWidth: 1, borderBottomColor: THEME.colors.borderLight, gap: 8 },
  rowLabel: { width: 150, fontSize: 12, color: THEME.colors.textMuted, fontWeight: '600' },
  rowValue: { flex: 1, fontSize: 12, color: THEME.colors.text },
  btn: { flex: 1, borderRadius: 10, paddingVertical: 12, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6 },
  btnTxt: { color: THEME.colors.textInverse, fontSize: 13, fontWeight: '800' },
  startBtn: { flexDirection: 'row', gap: 8, backgroundColor: THEME.colors.teal, borderRadius: 10, paddingVertical: 13, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'center', padding: 24 },
  modalCard: { backgroundColor: THEME.colors.surface, borderRadius: 14, padding: 16 },
  reasonInput: { borderWidth: 1, borderColor: THEME.colors.borderStrong, borderRadius: 10, padding: 10, fontSize: 13, color: THEME.colors.text, minHeight: 88, textAlignVertical: 'top' },
});
