/**
 * Dec 2026 — case-page view of per-site procedures, plus the Implant
 * In-Charge "Correct site details" editor.
 *
 *  • Phase 1 Site Plan: per tooth — site type, extraction-socket findings,
 *    sinus lift (Sinus Lift cases).
 *  • Phase 2 (once recorded): per implant — done as planned / changed, the
 *    extraction details, and where grafting was done.
 *  • Older cases (no stored plan) show the plan implied by the procedure type
 *    and are marked as such; a case-level graft on a multi-implant case is
 *    flagged "site not recorded". The In-Charge can correct both, with a
 *    mandatory reason; every correction is kept on the case (site_corrections
 *    + edit log).
 */
import { term } from '@/utils/clinic';
import { THEME } from '@/constants/theme';
import React, { useState } from 'react';
import { View, Text, TextInput, Modal, ScrollView, StyleSheet, ActivityIndicator } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { Ionicons } from '@expo/vector-icons';
import api from '../utils/api';
import SitePlanSection from './SitePlanSection';
import { ImplantSiteOutcomes, GraftSitesPicker, buildSiteOutcomesPayload, isFdi } from './Phase2SiteSections';
import {
  SitePlan,
  SiteType,
  SITE_TYPE_LABELS,
  SITE_TYPE_SHORT,
  SITE_TYPE_COLORS,
  isExtractionSite,
  sitePlanOf,
  sortTeeth,
  usesSitePlan,
  syncSitePlan,
} from '../constants/sitePlan';
import { notify } from '../utils/toast';
import ToastHost from './ToastHost';

const graftLine = (a: any): string => {
  if (!a) return '';
  const mats = [
    ...(a.autogenous_used === 'Yes' ? [`Autogenous${(a.autogenous_sites || []).length ? ` (${a.autogenous_sites.join(', ')})` : ''}`] : []),
    ...(a.allograft_used === 'Yes' ? ['Allograft'] : []),
    ...(a.other_graft_materials || []),
  ];
  const parts = [(a.procedures_performed || []).join(', ') || 'Augmentation'];
  if (mats.length) parts.push(mats.join(', '));
  if (a.membrane_used === 'Yes') parts.push(`Membrane: ${(a.membrane_types || []).join(', ') || 'Yes'}`);
  if ((a.fixation || []).length) parts.push(`Fixation: ${a.fixation.join(', ')}`);
  if (a.soft_tissue_graft === 'Yes') parts.push(`Soft tissue: ${(a.soft_tissue_types || []).join(', ') || 'Yes'}`);
  if (a.healing_protocol) parts.push(`Healing: ${a.healing_protocol === 'Custom' ? a.healing_custom_text : a.healing_protocol}`);
  return parts.join(' · ');
};

/** Phase 2 per-site grafting readback (used in the Phase 2 accordion). */
export function Phase2GraftBySite({ procedure }: { procedure: any }) {
  const p2 = procedure?.phase2_data || {};
  const bySite: Record<string, any> = p2.augmentation_by_site || {};
  const teeth = sortTeeth(Object.keys(bySite));
  if (!teeth.length && !p2.augmentation_site_unrecorded) return null;
  return (
    <View style={s.box} testID="phase2-graft-by-site">
      <Text style={s.boxTitle}>Bone & Soft Tissue Augmentation — by site</Text>
      {teeth.map((t) => (
        <View key={t} style={s.row}>
          <View style={[s.badge, { backgroundColor: THEME.colors.brown }]}><Text style={s.badgeText}>{t}</Text></View>
          <Text style={s.rowText}>
            {bySite[t]?.implant_site === false ? '(no implant) ' : ''}{graftLine(bySite[t])}
          </Text>
        </View>
      ))}
      {p2.augmentation_site_unrecorded && (
        <Text style={s.warn}>
          Grafting was recorded for the whole case ({graftLine(p2.augmentation)}{term("). The site was not recorded — the Implant In-Charge can assign it under Site Details.")}
        </Text>
      )}
    </View>
  );
}

export default function SiteDetailsCard({ procedure, canCorrect, onUpdated }: {
  procedure: any;
  canCorrect: boolean;
  onUpdated: (p: any) => void;
}) {
  const [editing, setEditing] = useState(false);
  if (!procedure || !usesSitePlan(procedure.implant_procedure_type)) return null;
  const plan = sitePlanOf(procedure);
  const teeth = sortTeeth(Object.keys(plan));
  if (!teeth.length) return null;
  const derived = !procedure.site_plan || procedure.site_plan_source === 'derived';
  const p2 = procedure.phase2_data || null;
  const outcomes = (p2 && p2.site_outcomes) || {};

  return (
    <View style={s.box} testID="site-details-card">
      <View style={s.head}>
        <Text style={s.boxTitle}>Site Plan</Text>
        {canCorrect && (
          <TouchableOpacity accessibilityRole="button" style={s.fixBtn} onPress={() => setEditing(true)} testID="correct-site-details-btn">
            <Ionicons name="create-outline" size={14} color={THEME.colors.textInverse} />
            <Text style={s.fixText}>Correct site details</Text>
          </TouchableOpacity>
        )}
      </View>
      {derived && (
        <Text style={s.note}>Recorded before per-site planning — shown as implied by the procedure type.</Text>
      )}
      {teeth.map((t) => {
        const e = plan[t] || {};
        const st = e.site_type as SiteType;
        const o = outcomes[t];
        const bits: string[] = [];
        if (st === 'early' && e.weeks_since_extraction) bits.push(`${e.weeks_since_extraction} weeks since extraction`);
        if (isExtractionSite(st)) {
          const cond = e.tooth_condition === 'Other' ? e.tooth_condition_other : e.tooth_condition;
          if (cond) bits.push(cond);
          if (e.socket_type) bits.push(`Socket ${e.socket_type}`);
          if (e.buccal_plate) bits.push(`Buccal plate: ${e.buccal_plate}`);
          if (e.infection) bits.push(`Infection: ${e.infection}`);
          if (e.roots) bits.push(e.roots);
        }
        if (e.sinus_lift === 'direct' || e.sinus_lift === 'indirect') bits.push(`${e.sinus_lift === 'direct' ? 'Direct' : 'Indirect'} sinus lift`);
        return (
          <View key={t} style={s.toothRow} testID={`site-detail-${t}`}>
            <View style={[s.badge, { backgroundColor: st ? SITE_TYPE_COLORS[st] : THEME.colors.iconMuted }]}><Text style={s.badgeText}>{t}</Text></View>
            <View style={{ flex: 1 }}>
              <Text style={s.rowTitle}>{st ? SITE_TYPE_LABELS[st] : '—'}</Text>
              {bits.length > 0 && <Text style={s.rowText}>{bits.join(' · ')}</Text>}
              {o && o.site_type_done && o.site_type_done !== o.site_type_planned && (
                <Text style={s.deviation}>
                  Surgery: {SITE_TYPE_SHORT[o.site_type_done as SiteType]} (planned {SITE_TYPE_SHORT[o.site_type_planned as SiteType]}) — {o.deviation_reason || 'no reason given'}
                </Text>
              )}
              {o && isExtractionSite(o.site_type_done) && (
                <Text style={s.rowText}>
                  Extraction: atraumatic {o.extraction_atraumatic || '—'} · buccal plate {o.buccal_plate_after_extraction || '—'} · gap {o.jumping_gap_mm || '—'} mm
                </Text>
              )}
            </View>
          </View>
        );
      })}
      {editing && (
        <SiteCorrectionModal procedure={procedure} onClose={() => setEditing(false)}
          onSaved={(p) => { setEditing(false); onUpdated(p); }} />
      )}
    </View>
  );
}

function SiteCorrectionModal({ procedure, onClose, onSaved }: { procedure: any; onClose: () => void; onSaved: (p: any) => void }) {
  const ptype = procedure.implant_procedure_type;
  const missing: string[] = procedure.missing_teeth || [];
  const positions: string[] = (procedure.implant_plans || []).map((p: any) => String(p.position)).filter(Boolean);
  const p2 = procedure.phase2_data || null;
  const [plan, setPlan] = useState<SitePlan>(() => syncSitePlan(sitePlanOf(procedure), ptype, missing));
  const [outcomes, setOutcomes] = useState<Record<string, any>>(p2?.site_outcomes || {});
  const [graftUsed, setGraftUsed] = useState<boolean>(!!p2?.bone_graft_used);
  const [bySite, setBySite] = useState<Record<string, any>>({ ...(p2?.augmentation_by_site || {}) });
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const legacy = p2?.augmentation;

  const save = async () => {
    if (reason.trim().length < 5) {
      notify('Reason required', 'Please give the reason for the correction (at least 5 characters).');
      return;
    }
    if (p2 && graftUsed && positions.some(isFdi) && Object.keys(bySite).length === 0) {
      notify('Grafting site', 'Select the site(s) where grafting was done, or set grafting to No.');
      return;
    }
    setSaving(true);
    try {
      const body: any = { site_plan: plan, reason: reason.trim() };
      if (p2) {
        body.site_outcomes = buildSiteOutcomesPayload(positions, plan, ptype, outcomes);
        body.bone_graft_used = graftUsed;
        if (positions.some(isFdi)) body.augmentation_by_site = graftUsed ? bySite : {};
      }
      const res = await api.put(`/procedures/${procedure.id || procedure._id}/site-details`, body);
      onSaved(res.data);
    } catch (e: any) {
      notify('Could not save', e?.response?.data?.detail || 'Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
<ToastHost />
      <View style={s.modalHead}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} testID="site-correction-close"><Ionicons name="close" size={24} color={THEME.colors.textBody} /></TouchableOpacity>
        <Text accessibilityRole="header" style={s.modalTitle}>Correct site details</Text>
        <View style={{ width: 24 }} />
      </View>
      <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 60 }}>
        <Text style={s.note}>
          {ptype} · {sortTeeth(missing).join(', ')}. Teeth themselves are not changed here.
        </Text>
        <SitePlanSection procedureType={ptype} missingTeeth={missing} value={plan} onChange={setPlan} />
        {p2 && (
          <>
            <ImplantSiteOutcomes positions={positions} sitePlan={plan} procedureType={ptype} value={outcomes} onChange={setOutcomes} />
            <View style={s.box}>
              <Text style={s.boxTitle}>Bone and Soft Tissue Augmentation (Phase 2)</Text>
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}>
                {[true, false].map((v) => (
                  <TouchableOpacity accessibilityRole="button" key={String(v)} style={[s.yn, graftUsed === v && s.ynOn]} onPress={() => setGraftUsed(v)} testID={`correct-graft-${v ? 'yes' : 'no'}`}>
                    <Text style={[s.ynText, graftUsed === v && { color: THEME.colors.textInverse }]}>{v ? 'Yes' : 'No'}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              {graftUsed && legacy && !Object.keys(bySite).length && (
                <Text style={s.warn}>Recorded for the whole case: {graftLine(legacy)}. Choose the site(s), then use the form (or “Same as”).</Text>
              )}
              {graftUsed && positions.some(isFdi) && (
                <GraftSitesPicker implantPositions={positions} value={bySite} onChange={setBySite} />
              )}
            </View>
          </>
        )}
        <Text style={s.label}>Reason for the correction <Text style={{ color: THEME.colors.danger }}>*</Text></Text>
        <TextInput accessibilityLabel="Reason for the correction" style={s.input} value={reason} onChangeText={(v) => setReason(v.slice(0, 500))} multiline
          placeholder="e.g. 46 was a root stump extracted at surgery; graft was placed only at 46" testID="site-correction-reason" />
        <TouchableOpacity accessibilityRole="button" style={[s.saveBtn, saving && { opacity: 0.6 }]} onPress={save} disabled={saving} testID="site-correction-save">
          {saving ? <ActivityIndicator color={THEME.colors.textInverse} /> : <Text style={s.saveText}>Save correction</Text>}
        </TouchableOpacity>
      </ScrollView>
    </Modal>
  );
}

const s = StyleSheet.create({
  box: { backgroundColor: THEME.colors.surface, borderRadius: 10, padding: 10, marginVertical: 8, borderWidth: 1, borderColor: THEME.colors.borderLight },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 },
  boxTitle: { fontSize: 14, fontWeight: '800', color: THEME.colors.primary },
  note: { fontSize: 12, color: THEME.colors.textMuted, marginBottom: 6 },
  warn: { fontSize: 12, color: THEME.colors.dangerDark, marginTop: 6 },
  toothRow: { flexDirection: 'row', gap: 8, paddingVertical: 6, borderTopWidth: 1, borderTopColor: THEME.colors.borderLight },
  row: { flexDirection: 'row', gap: 8, alignItems: 'flex-start', paddingVertical: 4 },
  badge: { borderRadius: 4, paddingHorizontal: 7, paddingVertical: 2, alignSelf: 'flex-start' },
  badgeText: { color: THEME.colors.textInverse, fontWeight: '800', fontSize: 12 },
  rowTitle: { fontSize: 13, fontWeight: '700', color: THEME.colors.text },
  rowText: { fontSize: 12, color: THEME.colors.textBody, flex: 1 },
  deviation: { fontSize: 12, color: THEME.colors.warning, fontWeight: '600' },
  fixBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: THEME.colors.purple, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14 },
  fixText: { color: THEME.colors.textInverse, fontSize: 12, fontWeight: '800' },
  modalHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 14, paddingTop: 50, borderBottomWidth: 1, borderBottomColor: THEME.colors.borderLight },
  modalTitle: { fontSize: 16, fontWeight: '800', color: THEME.colors.text },
  label: { fontSize: 12, fontWeight: '700', color: THEME.colors.textBody, marginTop: 12, marginBottom: 4 },
  input: { borderWidth: 1, borderColor: THEME.colors.borderStrong, borderRadius: 8, padding: 10, minHeight: 70, textAlignVertical: 'top', fontSize: 14 },
  saveBtn: { marginTop: 16, backgroundColor: THEME.colors.purple, borderRadius: 10, paddingVertical: 12, alignItems: 'center' },
  saveText: { color: THEME.colors.textInverse, fontWeight: '800', fontSize: 14 },
  yn: { borderWidth: 1, borderColor: THEME.colors.borderStrong, borderRadius: 16, paddingHorizontal: 16, paddingVertical: 6 },
  ynOn: { backgroundColor: THEME.colors.brown, borderColor: THEME.colors.brown },
  ynText: { fontSize: 13, color: THEME.colors.textBody, fontWeight: '700' },
});
