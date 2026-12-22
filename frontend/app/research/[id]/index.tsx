/**
 * Research Module — study detail (S8/S9 hub): overview, protocol summary,
 * enrolled cases, team. Deeper editors live on sibling routes.
 */
import { THEME } from '@/constants/theme';
import React, { useCallback, useState } from 'react';
import { View, Text, ScrollView, Alert, StyleSheet, RefreshControl, TextInput, Switch } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps as IonProps } from 'react';
type IoniconsIconName = IonProps<typeof Ionicons>['name'];
import api from '../../../utils/api';
import { useAuth } from '../../../contexts/AuthContext';
import {
  RC, Card, Chip, Empty, Loading, PrimaryButton, ScreenHeader, SectionTitle, Segmented, Study,
  studyStatusStyle, STATUS_LABEL, STUDY_TYPE_LABEL, FORM_STATUS, ANCHOR_LABEL, MEMBER_ROLE_LABEL, errText, u,
} from '../../../components/research/ResearchUI';
import { notify } from '../../../utils/toast';

type Tab = 'overview' | 'protocol' | 'cases' | 'team';

export default function StudyDetail() {
  const { id, tab: tabParam } = useLocalSearchParams<{ id: string; tab?: string }>();
  const router = useRouter();
  const { user } = useAuth();
  const [study, setStudy] = useState<Study | null>(null);
  const [enrolments, setEnrolments] = useState<any[]>([]);
  const [tab, setTab] = useState<Tab>((tabParam as Tab) || 'overview');
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [guideComments, setGuideComments] = useState('');

  const load = useCallback(async () => {
    try {
      const [s, e] = await Promise.all([api.get(`/research/studies/${id}`), api.get(`/research/studies/${id}/enrolments`)]);
      setStudy(s.data); setEnrolments(e.data);
    } catch (e) { notify('Error', errText(e)); } finally { setRefreshing(false); }
  }, [id]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  if (!study) return <Loading />;
  const isPI = study.my_roles.includes('pi');
  const isObserver = study.my_roles.length === 1 && study.my_roles[0] === 'observer';
  const isCollabOnly = study.my_roles.length === 1 && study.my_roles[0] === 'case_collaborator';
  const guideCanEdit = study.my_roles.includes('guide') && study.status === 'draft';
  const canEnterData = isPI || study.my_roles.includes('co_investigator') || study.my_roles.includes('data_collector');
  const canExport = isPI || study.my_roles.includes('guide') || study.my_roles.includes('statistician');
  const protocolEditable = (isPI || guideCanEdit) && !['data_locked', 'archived'].includes(study.status);
  const st = studyStatusStyle(study.status);

  const setStatus = (status: string, confirmTitle: string, confirmBody: string) => {
    Alert.alert(confirmTitle, confirmBody, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Confirm', onPress: async () => {
        setBusy(true);
        try { const r = await api.post(`/research/studies/${id}/status`, { status }); setStudy(r.data); }
        catch (e) { notify('Not allowed', errText(e)); } finally { setBusy(false); }
      } },
    ]);
  };

  const deleteDraft = () => Alert.alert('Delete draft study?', 'This removes the draft protocol. Enrolled data cannot exist for drafts.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: async () => {
      try { await api.delete(`/research/studies/${id}`); router.replace('/research'); } catch (e) { notify('Error', errText(e)); }
    } },
  ]);

  const submitToGuide = async () => {
    setBusy(true);
    try { const r = await api.post(`/research/studies/${id}/submit-to-guide`); setStudy(r.data); notify('Sent', `Protocol sent to ${r.data.guide_name} for approval.`); }
    catch (e) { notify('Cannot submit', errText(e)); } finally { setBusy(false); }
  };
  const guideReview = async (action: 'approve' | 'request_changes') => {
    setBusy(true);
    try { const r = await api.post(`/research/studies/${id}/guide-review`, { action, comments: guideComments }); setStudy(r.data); setGuideComments(''); }
    catch (e) { notify('Error', errText(e)); } finally { setBusy(false); }
  };
  const gr: any = (study as any).guide_review || {};
  const isGuide = (study as any).guide_user_id === user?.id;
  const needsGuide = (study as any).needs_guide_approval;
  const otherChecklistOk = study.activation_checklist.filter(i => i.label !== 'Guide approval recorded').every(i => i.ok);
  const protocolVersion: string = (study as any).protocol_version || '1.0';
  const pendingChanges: string[] = (study as any).protocol_pending_changes || [];
  const reminders = (study as any).reminders || { enabled: true, days_before: 3, overdue_repeat_days: 7, notify_guide_overdue: false };
  const saveReminders = async (patch: any) => {
    const next = { ...reminders, ...patch };
    setStudy(st => (st ? { ...st, reminders: next } as any : st));
    try { const r = await api.put(`/research/studies/${id}`, { reminders: next }); setStudy(r.data); }
    catch (e) { notify('Not saved', errText(e)); load(); }
  };

  const NavRow = ({ icon, label, sub, route, count }: { icon: IoniconsIconName; label: string; sub: string; route: string; count?: number }) => (
    <TouchableOpacity accessibilityRole="button" style={s.navRow} onPress={() => router.push(route as any)} testID={`nav-${label.toLowerCase().replace(/\s+/g, '-')}`}>
      <View style={s.navIcon}><Ionicons name={icon} size={18} color={RC.primary} /></View>
      <View style={{ flex: 1 }}>
        <Text style={u.strong}>{label}{count !== undefined ? <Text style={{ color: RC.sub, fontWeight: '600' }}>  ·  {count}</Text> : null}</Text>
        <Text style={u.kv} numberOfLines={2}>{sub}</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={RC.muted} />
    </TouchableOpacity>
  );

  return (
    <SafeAreaView style={u.container} edges={['bottom']}>
      <ScreenHeader title={study.code} subtitle={study.title} testID="study-detail-title"
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/research'))}
        right={<Chip label={STATUS_LABEL[study.status] || study.status} color={st.color} bg={st.bg} testID="study-status-chip" />} />
      <View style={{ paddingHorizontal: 14, paddingTop: 10 }}>
        <Segmented value={tab} onChange={setTab} testID="study-tab"
          options={[{ key: 'overview', label: 'Overview' }, { key: 'protocol', label: 'Protocol' }, { key: 'cases', label: `Cases (${enrolments.length})` }, { key: 'team', label: 'Team' }]} />
      </View>
      {isCollabOnly && (
        <View style={s.observerBar} testID="collaborator-banner">
          <Ionicons name="medkit-outline" size={16} color={RC.purple} />
          <Text style={s.observerTxt}>You treat case(s) included in this study. You can enter visit data and radiographs for your own cases (Cases tab) — study-wide screening, results and exports stay with the study team (PI {study.pi_name}).</Text>
        </View>
      )}
      {isObserver && (
        <View style={s.observerBar} testID="observer-banner">
          <Ionicons name="eye-outline" size={16} color={RC.sub} />
          <Text style={s.observerTxt}>View only — oversight access. You are not on this study's team, so editing, enrolment and data entry are disabled. Ask the PI ({study.pi_name}) to add you as guide or co-investigator.</Text>
        </View>
      )}
      <ScrollView contentContainerStyle={{ paddingBottom: 60 }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} />}>
        {tab === 'overview' && (
          <>
            <Card>
              <Text style={s.question}>{study.research_question || 'No research question written yet.'}</Text>
              <View style={[u.row, { flexWrap: 'wrap', gap: 6, marginTop: 10 }]}>
                <Chip label={STUDY_TYPE_LABEL[study.study_type] || study.study_type} color={RC.sub} bg={RC.greySoft} small />
                <Chip label={`Unit: ${((study as any).primary_units || [study.primary_unit]).join(', ')}`} color={RC.sub} bg={RC.greySoft} small />
                <Chip label={`PI: ${study.pi_name}`} color={RC.sub} bg={RC.greySoft} small />
                {study.is_dissertation && <Chip label="Dissertation" color={RC.purple} bg={RC.purpleSoft} small />}
              </View>
              <View style={s.kpiRow}>
                <KPI label="Enrolled" value={`${study.counts?.enrolled ?? 0}/${study.target_n}`} />
                <KPI label="Due now" value={String(study.counts?.in_window ?? 0)} color={RC.primary} />
                <KPI label="Overdue" value={String(study.counts?.overdue ?? 0)} color={study.counts?.overdue ? RC.amber : RC.text} />
                <KPI label="Variables" value={String(study.variables.length)} />
              </View>
            </Card>

            {study.status === 'draft' && (
              <Card testID="activation-checklist">
                <SectionTitle title="Activation checklist" icon="checkmark-done-outline" />
                {study.activation_checklist.map(i => (
                  <View key={i.label} style={[u.row, { paddingVertical: 5 }]}>
                    <Ionicons name={i.ok ? 'checkmark-circle' : 'ellipse-outline'} size={18} color={i.ok ? RC.green : RC.muted} />
                    <Text style={[s.checkTxt, !i.ok && { color: RC.sub }]}>{i.label}</Text>
                  </View>
                ))}
                {study.protocol_errors.length > 0 && (
                  <View style={s.errBox}>{study.protocol_errors.map((e, i) => <Text key={i} style={s.errTxt}>• {e}</Text>)}</View>
                )}
                {needsGuide && (
                  <View style={s.guideBox} testID="guide-review-box">
                    <View style={u.row}>
                      <Ionicons name="ribbon-outline" size={16} color={RC.purple} />
                      <Text style={[u.strong, { marginLeft: 6, flex: 1 }]}>Guide approval{(study as any).guide_name ? ` · ${(study as any).guide_name}` : ''}</Text>
                      <Chip label={({ not_submitted: 'Not submitted', pending: 'Awaiting guide', changes_requested: 'Changes requested', approved: 'Approved' } as any)[gr.status] || gr.status}
                        color={gr.status === 'approved' ? RC.green : gr.status === 'changes_requested' ? RC.red : gr.status === 'pending' ? RC.amber : RC.grey}
                        bg={gr.status === 'approved' ? RC.greenSoft : gr.status === 'changes_requested' ? RC.redSoft : gr.status === 'pending' ? RC.amberSoft : RC.greySoft} small testID="guide-status-chip" />
                    </View>
                    {!!gr.comments && gr.status !== 'approved' && <Text style={s.guideComment}>Guide: “{gr.comments}”</Text>}
                    {!!gr.reset_reason && gr.status === 'not_submitted' && <Text style={u.kv}>{gr.reset_reason} — resubmit when ready.</Text>}
                    {isPI && !(study as any).guide_user_id && <Text style={[u.kv, { marginTop: 4 }]}>Choose a Supervisor or Implant In-charge as Guide in the Team tab.</Text>}
                    {isPI && (study as any).guide_user_id && ['not_submitted', 'changes_requested'].includes(gr.status) && (
                      <PrimaryButton label={gr.status === 'changes_requested' ? 'Resubmit to guide' : 'Submit to guide for approval'} icon="send-outline" variant="outline"
                        onPress={submitToGuide} loading={busy} disabled={!otherChecklistOk} style={{ marginTop: 8 }} testID="submit-to-guide-btn" />
                    )}
                    {isPI && !otherChecklistOk && gr.status !== 'approved' && <Text style={u.hint}>Complete the other checklist items first.</Text>}
                    {isGuide && gr.status === 'pending' && (
                      <View style={{ marginTop: 8 }}>
                        <TextInput accessibilityLabel="Comments for the student (required when requesting changes)" value={guideComments} onChangeText={setGuideComments} placeholder="Comments for the student (required when requesting changes)" placeholderTextColor={RC.muted} style={[u.input, { minHeight: 70 }]} multiline testID="guide-comments" />
                        <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                          <PrimaryButton label="Request changes" variant="danger" onPress={() => guideReview('request_changes')} loading={busy} style={{ flex: 1 }} testID="guide-request-changes" />
                          <PrimaryButton label="Approve protocol" icon="checkmark" onPress={() => guideReview('approve')} loading={busy} style={{ flex: 1 }} testID="guide-approve-btn" />
                        </View>
                      </View>
                    )}
                  </View>
                )}
                {isPI && (
                  <PrimaryButton label="Activate study" icon="rocket-outline" loading={busy} style={{ marginTop: 12 }} testID="activate-btn"
                    disabled={!study.activation_checklist.every(i => i.ok)}
                    onPress={() => setStatus('active', 'Activate study?', 'Protocol v1.0 becomes active. Variable and timepoint keys are then locked; you can add but not remove them.')} />
                )}
              </Card>
            )}

            <Card>
              <SectionTitle title="Work on this study" icon="compass-outline" />
              {study.status === 'active' && canEnterData && (
                <NavRow icon="search-outline" label="Screen & enrol cases" sub="Retrospective pull of your cases with per-rule pass / fail / needs-review." route={`/research/${id}/screening`} />
              )}
              {!isCollabOnly && <NavRow icon="flag-outline" label="Data queries" sub="Flagged values and their resolution threads." route={`/research/${id}/queries`} />}
              {study.status !== 'draft' && canEnterData && (
                <NavRow icon="eye-off-outline" label="Blinded measurement" sub="Shuffled radiographs without patient or timepoint labels — measure bone levels without bias." route={`/research/${id}/blind-queue`} />
              )}
              {study.status !== 'draft' && !isCollabOnly && (
                <NavRow icon="git-compare-outline" label="Protocol amendments" sub={pendingChanges.length ? `${pendingChanges.length} unpublished change${pendingChanges.length === 1 ? '' : 's'} since v${protocolVersion} — publish v${nextMinor(protocolVersion)} with a reason.` : `Protocol v${protocolVersion} · version history and change notes.`} route={`/research/${id}/amendments`} count={pendingChanges.length || undefined} />
              )}
              {!isCollabOnly && <NavRow icon="school-outline" label="Synopsis / dissertation" sub="University-format DOCX & PDF with methods and criteria generated from the protocol." route={`/research/${id}/synopsis`} />}
              {!isCollabOnly && <NavRow icon="stats-chart-outline" label="Results & export" sub="Recruitment flow, follow-up compliance, descriptive statistics, de-identified CSV." route={`/research/${id}/results`} />}
              {!isCollabOnly && <NavRow icon="receipt-outline" label="Audit trail" sub="Every change by every user — protocol, team, data, queries, exports — with before/after values. CSV download." route={`/research/${id}/audit`} />}
              {(isPI || guideCanEdit) && (
                <NavRow icon="shield-checkmark-outline" label="Ethics & consent" sub={study.iec_ref ? `IEC ${study.iec_ref} · consent ${study.consent_form_version || '—'}` : 'IEC reference, approval date, consent form version, CTRI.'} route={`/research/${id}/ethics`} />
              )}
            </Card>

            {isPI && study.status !== 'draft' && (
              <Card testID="reminders-card">
                <SectionTitle title="Visit reminders" icon="alarm-outline" right={<Switch value={!!reminders.enabled} onValueChange={v => saveReminders({ enabled: v })} testID="reminders-enabled" />} />
                <Text style={u.kv}>Data collectors are alerted when a visit window is about to open and while it is open; you{reminders.notify_guide_overdue ? ' and the guide' : ''} are alerted when forms go overdue (repeated every {reminders.overdue_repeat_days} days until done).</Text>
                {reminders.enabled && (
                  <>
                    <Text style={[u.label, { marginTop: 10 }]}>Alert collectors before the window opens</Text>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                      {[0, 1, 3, 7, 14].map(d => (
                        <TouchableOpacity accessibilityRole="button" key={d} onPress={() => saveReminders({ days_before: d })} style={[u.pill, reminders.days_before === d && { backgroundColor: RC.primary, borderColor: RC.primary }]} testID={`reminder-days-${d}`}>
                          <Text style={[u.pillTxt, reminders.days_before === d && { color: THEME.colors.textInverse }]}>{d === 0 ? 'On the day' : `${d} day${d === 1 ? '' : 's'}`}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                    <Text style={[u.label, { marginTop: 10 }]}>Repeat overdue alerts every</Text>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                      {[3, 7, 14, 30].map(d => (
                        <TouchableOpacity accessibilityRole="button" key={d} onPress={() => saveReminders({ overdue_repeat_days: d })} style={[u.pill, reminders.overdue_repeat_days === d && { backgroundColor: RC.primary, borderColor: RC.primary }]} testID={`reminder-repeat-${d}`}>
                          <Text style={[u.pillTxt, reminders.overdue_repeat_days === d && { color: THEME.colors.textInverse }]}>{d} days</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                    {!!(study as any).guide_user_id && (
                      <TouchableOpacity accessibilityRole="checkbox" accessibilityState={{ checked: !!(reminders.notify_guide_overdue) }} style={[u.row, { marginTop: 10 }]} onPress={() => saveReminders({ notify_guide_overdue: !reminders.notify_guide_overdue })} testID="reminder-guide-toggle">
                        <Ionicons name={reminders.notify_guide_overdue ? 'checkbox' : 'square-outline'} size={20} color={RC.primary} />
                        <Text style={[u.kv, { marginLeft: 6, marginTop: 0 }]}>Also notify the guide ({(study as any).guide_name}) about overdue forms</Text>
                      </TouchableOpacity>
                    )}
                  </>
                )}
                {!!(study as any).last_reminder_run && <Text style={[u.hint, { marginTop: 8 }]}>Last reminder check: {String((study as any).last_reminder_run).slice(0, 16).replace('T', ' ')} UTC · runs every 6 hours.</Text>}
              </Card>
            )}

            {isPI && (
              <Card>
                <SectionTitle title="Study status" icon="git-branch-outline" />
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {study.status === 'active' && <PrimaryButton label="Close recruitment" variant="outline" onPress={() => setStatus('recruitment_closed', 'Close recruitment?', 'No new enrolments; follow-up continues.')} testID="close-recruitment-btn" />}
                  {study.status === 'recruitment_closed' && <PrimaryButton label="Reopen recruitment" variant="outline" onPress={() => setStatus('active', 'Reopen recruitment?', 'Enrolment resumes.')} />}
                  {['active', 'recruitment_closed', 'follow_up_complete'].includes(study.status) && <PrimaryButton label="Lock dataset" variant="outline" icon="lock-closed-outline" onPress={() => setStatus('data_locked', 'Lock dataset?', 'Freezes all data entry. Only reversible by the PI with a reason.')} testID="lock-dataset-btn" />}
                  {study.status === 'data_locked' && <PrimaryButton label="Unlock dataset" variant="outline" onPress={() => setStatus('follow_up_complete', 'Unlock dataset?', 'Data entry resumes. This is audit-logged.')} />}
                  {study.status !== 'archived' && study.status !== 'draft' && <PrimaryButton label="Archive" variant="ghost" onPress={() => setStatus('archived', 'Archive study?', 'Hidden from the active list. Nothing is deleted.')} />}
                  {study.status === 'draft' && <PrimaryButton label="Delete draft" variant="danger" onPress={deleteDraft} testID="delete-draft-btn" />}
                </View>
              </Card>
            )}
          </>
        )}

        {tab === 'protocol' && (
          <>
            {!protocolEditable && <Text style={s.notice}>{isPI ? 'Protocol is locked.' : study.my_roles.includes('guide') ? 'Guide edits are allowed only while the protocol is in draft — after activation the PI publishes amendments.' : 'Only the PI (and the guide, in draft) edit the protocol — read-only view.'}</Text>}
            {guideCanEdit && !isPI && <Text style={s.notice}>As guide you can edit the protocol and ethics while it is in draft; your edits are audited and do not reset the approval status.</Text>}
            {study.status === 'active' && protocolEditable && <Text style={s.notice}>Active protocol: you can add variables/timepoints but not remove or rename them (BR-06).</Text>}
            {study.status !== 'draft' && (
              <TouchableOpacity accessibilityRole="button" style={[s.versionBar, pendingChanges.length > 0 && { backgroundColor: RC.amberSoft, borderColor: THEME.colors.warningBorder }]} onPress={() => router.push(`/research/${id}/amendments`)} testID="protocol-version-bar">
                <Ionicons name="git-compare-outline" size={16} color={pendingChanges.length ? RC.amber : RC.primary} />
                <Text style={[s.versionTxt, pendingChanges.length > 0 && { color: RC.amber }]}>
                  Protocol v{protocolVersion}{pendingChanges.length ? ` · ${pendingChanges.length} unpublished change${pendingChanges.length === 1 ? '' : 's'} — publish amendment` : ' · published'}
                </Text>
                <Ionicons name="chevron-forward" size={16} color={RC.muted} />
              </TouchableOpacity>
            )}
            <Card>
              <SectionTitle title="Eligibility" icon="funnel-outline" right={protocolEditable ? <EditBtn onPress={() => router.push(`/research/${id}/eligibility`)} testID="edit-eligibility" /> : null} />
              {study.eligibility.length === 0 ? <Text style={u.kv}>No rules yet.</Text> : study.eligibility.map((r, i) => (
                <View key={i} style={[u.row, { paddingVertical: 4, alignItems: 'flex-start' }]}>
                  <Chip label={r.kind === 'include' ? 'IN' : 'EX'} color={r.kind === 'include' ? RC.green : RC.red} bg={r.kind === 'include' ? RC.greenSoft : RC.redSoft} small />
                  <Text style={[s.ruleTxt, { flex: 1 }]}>{r.mode === 'checklist' ? `Checklist: ${r.checklist_text}` : describeQuery(r.query, study)}</Text>
                </View>
              ))}
            </Card>
            <Card>
              <SectionTitle title={`Variables (${study.variables.length})`} icon="list-outline" right={protocolEditable ? <EditBtn onPress={() => router.push(`/research/${id}/variables`)} testID="edit-variables" /> : null} />
              {(['patient', 'implant', 'site'] as const).map(level => {
                const vs = study.variables.filter(v => v.level === level);
                if (!vs.length) return null;
                return (
                  <View key={level} style={{ marginBottom: 8 }}>
                    <Text style={s.levelHdr}>{level.toUpperCase()} LEVEL</Text>
                    {vs.map(v => (
                      <View key={v.key} style={[u.row, { paddingVertical: 3 }]}>
                        <Chip label={v.source} color={sourceColor(v.source).c} bg={sourceColor(v.source).b} small />
                        <Text style={[s.ruleTxt, { flex: 1 }]} numberOfLines={1}>{v.label}{v.unit ? ` (${v.unit})` : ''}{v.required ? ' *' : ''}</Text>
                        <Text style={s.keyTxt}>{v.key}</Text>
                      </View>
                    ))}
                  </View>
                );
              })}
            </Card>
            <Card>
              <SectionTitle title={`Schedule (${study.timepoints.length})`} icon="calendar-outline" right={protocolEditable ? <EditBtn onPress={() => router.push(`/research/${id}/schedule`)} testID="edit-schedule" /> : null} />
              {study.timepoints.map(t => (
                <View key={t.key} style={{ paddingVertical: 5 }}>
                  <View style={u.row}>
                    <Text style={u.strong}>{t.label}</Text>
                    {t.is_baseline && <View style={{ marginLeft: 6 }}><Chip label="Baseline" color={RC.primary} bg={RC.primarySoft} small /></View>}
                  </View>
                  <Text style={u.kv}>{ANCHOR_LABEL[t.anchor_event]}{t.offset_days ? ` + ${t.offset_days} d` : ''} · window −{t.window_before_days}/+{t.window_after_days} d · {t.variables.length} variables</Text>
                </View>
              ))}
            </Card>
            {isPI && study.status === 'draft' && (
              <View style={{ marginHorizontal: 14, marginTop: 12 }}>
                <PrimaryButton label="Clone into a new study" variant="outline" icon="copy-outline" onPress={() => router.push(`/research/new?clone_from=${id}`)} />
              </View>
            )}
          </>
        )}

        {tab === 'cases' && (
          <>
            {study.status === 'active' && canEnterData && (
              <View style={{ marginHorizontal: 14, marginTop: 12 }}>
                <PrimaryButton label="Screen & enrol cases" icon="person-add-outline" onPress={() => router.push(`/research/${id}/screening`)} testID="go-screening-btn" />
              </View>
            )}
            {enrolments.length === 0 ? <Empty icon="people-outline" title="No cases enrolled" body={study.status === 'draft' ? 'Activate the study to start enrolling.' : 'Use Screen & enrol to pull matching cases.'} /> :
              enrolments.map(e => (
                <TouchableOpacity accessibilityRole="button" key={e.id} style={s.enrolCard} onPress={() => router.push(`/research/enrolment/${e.id}`)} testID={`enrolment-${e.subject_code}`}>
                  <View style={u.row}>
                    <Text style={s.subjectCode}>{e.subject_code}</Text>
                    <View style={{ flex: 1 }} />
                    <Chip label={e.status.replace(/_/g, ' ')} color={e.status === 'withdrawn' || e.status.startsWith('lost') ? RC.red : RC.green} bg={e.status === 'withdrawn' || e.status.startsWith('lost') ? RC.redSoft : RC.greenSoft} small />
                  </View>
                  <Text style={u.kv}>{e.patient_name ? `${e.patient_name} · ` : ''}Tooth {e.tooth_number} · enrolled {String(e.enrolled_at).slice(0, 10)}</Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                    {e.forms.map((f: any) => {
                      const fs = FORM_STATUS[f.status] || FORM_STATUS.not_due;
                      return <Chip key={f.timepoint_key} label={`${f.label}: ${fs.label}`} color={fs.color} bg={fs.bg} small />;
                    })}
                  </View>
                </TouchableOpacity>
              ))}
          </>
        )}

        {tab === 'team' && (
          <Card>
            <SectionTitle title="Study team" icon="people-outline" right={isPI ? <EditBtn onPress={() => router.push(`/research/${id}/team`)} testID="edit-team" /> : null} />
            {study.members.map((m, i) => (
              <View key={`${m.user_id}-${m.role}-${i}`} style={[u.row, { paddingVertical: 8, borderTopWidth: i ? 1 : 0, borderTopColor: THEME.colors.borderLight }]}>
                <View style={s.avatar}><Text style={s.avatarTxt}>{(m.name || '?').slice(0, 1).toUpperCase()}</Text></View>
                <View style={{ flex: 1, marginLeft: 10 }}>
                  <Text style={u.strong}>{m.name}</Text>
                  <Text style={u.kv}>{MEMBER_ROLE_LABEL[m.role] || m.role}{m.user_role ? ` · ${m.user_role.replace('_', ' ')}` : ''}</Text>
                </View>
              </View>
            ))}
            <Text style={[u.kv, { marginTop: 10 }]}>PI edits protocol, enrols, enters and locks data. Co-investigators and data collectors enrol and enter data. Guide approves dissertation protocols and may export. Statisticians may export.</Text>
            {canExport && null}
          </Card>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function KPI({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <View style={s.kpi}>
      <Text style={[s.kpiVal, color ? { color } : null]}>{value}</Text>
      <Text style={s.kpiLbl}>{label}</Text>
    </View>
  );
}
function EditBtn({ onPress, testID }: { onPress: () => void; testID?: string }) {
  return (
    <TouchableOpacity accessibilityRole="button" onPress={onPress} style={s.editBtn} testID={testID} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
      <Ionicons name="create-outline" size={14} color={RC.primary} />
      <Text style={s.editTxt}>Edit</Text>
    </TouchableOpacity>
  );
}
export function sourceColor(src: string) {
  if (src === 'linked') return { c: RC.primary, b: RC.primarySoft };
  if (src === 'derived') return { c: RC.purple, b: RC.purpleSoft };
  return { c: RC.green, b: RC.greenSoft };
}
function nextMinor(v: string) {
  const [a, b] = (v || '1.0').split('.');
  return `${Number(a) || 1}.${(Number(b) || 0) + 1}`;
}
export function describeQuery(q: any, study?: { variables: any[] }, registry?: Record<string, string>): string {
  if (!q || typeof q !== 'object') return '';
  if (q.all) return '(' + q.all.map((c: any) => describeQuery(c, study, registry)).join(' AND ') + ')';
  if (q.any) return '(' + q.any.map((c: any) => describeQuery(c, study, registry)).join(' OR ') + ')';
  if (q.not) return 'NOT ' + describeQuery(q.not, study, registry);
  const label = registry?.[q.field] || q.field;
  const ops: Record<string, string> = { eq: '=', neq: '≠', in: 'in', not_in: 'not in', gt: '>', gte: '≥', lt: '<', lte: '≤', between: 'between', exists: 'is recorded', not_exists: 'is not recorded', contains: 'contains' };
  const v = Array.isArray(q.value) ? q.value.join(', ') : (q.value ?? '');
  return `${label} ${ops[q.op] || q.op} ${v}`.trim();
}

const s = StyleSheet.create({
  observerBar: { flexDirection: 'row', alignItems: 'flex-start', marginHorizontal: 14, marginTop: 10, backgroundColor: RC.greySoft, borderRadius: 10, padding: 10, borderWidth: 1, borderColor: RC.border },
  observerTxt: { flex: 1, marginLeft: 8, fontSize: 12, color: RC.sub, lineHeight: 16 },
  versionBar: { flexDirection: 'row', alignItems: 'center', marginHorizontal: 14, marginTop: 12, backgroundColor: RC.primarySoft, borderRadius: 10, padding: 10, borderWidth: 1, borderColor: THEME.colors.primaryBorder, minHeight: 44 },
  versionTxt: { flex: 1, marginLeft: 8, fontSize: 12, fontWeight: '700', color: RC.primary },
  guideBox: { backgroundColor: THEME.colors.background, borderRadius: 10, padding: 10, marginTop: 10, borderWidth: 1, borderColor: THEME.colors.purpleBorder },
  guideComment: { fontSize: 12, color: RC.red, marginTop: 6, fontStyle: 'italic' },
  question: { fontSize: 14, color: RC.text, lineHeight: 20, fontStyle: 'italic' },
  kpiRow: { flexDirection: 'row', marginTop: 14, gap: 8 },
  kpi: { flex: 1, backgroundColor: THEME.colors.surfaceSubtle, borderRadius: 10, paddingVertical: 10, alignItems: 'center' },
  kpiVal: { fontSize: 16, fontWeight: '800', color: RC.text },
  kpiLbl: { fontSize: 12, color: RC.sub, marginTop: 2, textTransform: 'uppercase', letterSpacing: 0.3 },
  checkTxt: { marginLeft: 8, fontSize: 13, color: RC.text },
  errBox: { backgroundColor: RC.redSoft, borderRadius: 8, padding: 8, marginTop: 8 },
  errTxt: { fontSize: 12, color: RC.red },
  navRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderTopWidth: 1, borderTopColor: THEME.colors.borderLight, minHeight: 56 },
  navIcon: { width: 34, height: 34, borderRadius: 17, backgroundColor: RC.primarySoft, alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  notice: { marginHorizontal: 14, marginTop: 12, fontSize: 12, color: RC.sub, backgroundColor: THEME.colors.goldLight, padding: 10, borderRadius: 10 },
  ruleTxt: { fontSize: 13, color: RC.text, marginLeft: 8 },
  keyTxt: { fontSize: 12, color: RC.muted, fontFamily: 'monospace' as any, marginLeft: 6 },
  levelHdr: { fontSize: 12, fontWeight: '800', color: RC.muted, letterSpacing: 0.6, marginBottom: 4 },
  editBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: RC.primary, minHeight: 30 },
  editTxt: { fontSize: 12, fontWeight: '700', color: RC.primary },
  enrolCard: { backgroundColor: THEME.colors.surface, marginHorizontal: 14, marginTop: 10, borderRadius: 14, padding: 14, borderWidth: 1, borderColor: RC.border },
  subjectCode: { fontSize: 13, fontWeight: '800', color: RC.primary, letterSpacing: 0.4 },
  avatar: { width: 34, height: 34, borderRadius: 17, backgroundColor: RC.primarySoft, alignItems: 'center', justifyContent: 'center' },
  avatarTxt: { fontWeight: '800', color: RC.primary },
});
