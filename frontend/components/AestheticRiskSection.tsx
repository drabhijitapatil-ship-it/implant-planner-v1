import { THEME } from '@/constants/theme';
import React, { useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import ScrollView from '@/components/KeyboardAwareScrollView';
import { Ionicons } from '@expo/vector-icons';
import RiskPill from './RiskPill';
import EraGuidance from './EraGuidance';
import {
  ERA_PATIENT_FACTORS, ERA_SITE_FACTORS, EraFactor, EraValues, EraSiteSummary, computeEra, eraValue, riskFor, RISK_COLORS,
} from '../utils/aestheticRisk';

interface Props {
  values: EraValues;
  anterior: boolean;                       // ≥1 of FDI 11–13 / 21–23 selected
  /** leader is set for site-scoped factors */
  onChange: (key: string, value: string, topLevel: boolean, leader?: string) => void;
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function FactorDropdown({ factor, value, onChange, required, tid }: { factor: EraFactor; value: string; onChange: (v: string) => void; required: boolean; tid: string }) {
  const [open, setOpen] = useState(false);
  const risk = riskFor(factor.key, value);
  return (
    <View style={styles.field}>
      <View style={styles.labelRow}>
        <Text style={styles.label}>{factor.label}{required && <Text style={{ color: THEME.colors.danger }}> *</Text>}</Text>
        <RiskPill level={risk} testID={`${tid}-pill`} />
      </View>
      <TouchableOpacity accessibilityRole="button" style={styles.dropdown} onPress={() => setOpen(!open)} testID={tid} data-testid={tid}>
        <Text style={[styles.dropdownText, !value && { color: THEME.colors.textMuted }]}>{value || `Select ${factor.label}`}</Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={THEME.colors.textSecondary} />
      </TouchableOpacity>
      {open && (
        <ScrollView style={styles.list} nestedScrollEnabled>
          {factor.options.map(opt => {
            const c = RISK_COLORS[opt.risk];
            return (
              <TouchableOpacity accessibilityRole="button" key={opt.value} style={[styles.item, value === opt.value && styles.itemActive]}
                onPress={() => { onChange(opt.value); setOpen(false); }}
                testID={`${tid}-option-${slug(opt.value)}`} data-testid={`${tid}-option-${slug(opt.value)}`}>
                <Text style={[styles.itemText, value === opt.value && styles.itemTextActive]}>{opt.value}</Text>
                <View style={[styles.miniDot, { backgroundColor: c.fg }]} />
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      )}
    </View>
  );
}

function OverallCard({ title, overall, assessed, total, counts, testID }: { title: string; overall: any; assessed: number; total: number; counts: Record<string, number>; testID: string }) {
  return (
    <View style={[styles.overall, overall && { borderColor: RISK_COLORS[overall as 'Low'].border, backgroundColor: RISK_COLORS[overall as 'Low'].bg }]}
      testID={testID} data-testid={testID}>
      <View style={{ flex: 1 }}>
        <Text style={styles.overallTitle}>{title}</Text>
        <Text style={styles.overallMeta} testID={`${testID}-meta`} data-testid={`${testID}-meta`}>
          {assessed}/{total} factors assessed · {counts.High} high · {counts.Medium} medium · {counts.Low} low
        </Text>
      </View>
      {overall ? <RiskPill level={overall} large testID={`${testID}-pill`} /> : <Text style={styles.pending}>Pending</Text>}
    </View>
  );
}

export default function AestheticRiskSection({ values, anterior, onChange }: Props) {
  const summary = computeEra(values);
  const multi = summary.sites.length > 1;

  const renderSite = (site: EraSiteSummary, idx: number) => {
    const sid = `era-site-${site.leader}`;
    return (
      <View key={site.leader} style={[styles.siteCard, multi && styles.siteCardMulti]} testID={sid} data-testid={sid}>
        {multi && (
          <View style={styles.siteHead}>
            <Ionicons name="location" size={14} color={THEME.colors.pink} />
            <Text style={styles.siteTitle}>Area {idx + 1} — {site.label}</Text>
            <RiskPill level={site.overall} testID={`${sid}-pill`} />
          </View>
        )}
        {ERA_SITE_FACTORS.map(f => {
          const tid = multi ? `era-${slug(f.key)}-${site.leader}` : `era-${slug(f.key)}`;
          if (f.derived) {
            const row = site.rows.find(r => r.key === f.key)!;
            return (
              <View key={f.key} style={styles.field} testID={tid} data-testid={tid}>
                <View style={styles.labelRow}>
                  <Text style={styles.label}>{f.label}</Text>
                  <RiskPill level={row.risk} testID={`${tid}-pill`} />
                </View>
                <View style={[styles.dropdown, styles.readonly]}>
                  <Text style={[styles.dropdownText, !row.value && { color: THEME.colors.textMuted }]}>
                    {row.value || (site.positions.length >= 2 ? 'Two or more teeth' : 'Awaiting Mesiodistal Space (mm) from Clinical Examination')}
                  </Text>
                  <Ionicons name="lock-closed-outline" size={16} color={THEME.colors.iconMuted} />
                </View>
                <Text style={styles.derivedNote}>
                  {site.positions.length >= 2
                    ? `Auto-filled from the FDI chart (${site.positions.length} adjacent teeth${site.spanMm != null ? `, ${site.spanMm} mm` : ''}).`
                    : 'Auto-filled from Mesiodistal Space (mm) in Clinical Examination → Edentulous Site. ≥ 7 mm = Low · < 7 mm = Medium.'}
                </Text>
              </View>
            );
          }
          return (
            <FactorDropdown key={f.key} factor={f} tid={tid} value={eraValue(values, f.key, site.leader)} required={anterior}
              onChange={v => onChange(f.key, v, false, site.leader)} />
          );
        })}
        <OverallCard title={multi ? `Aesthetic Risk — ${site.label}` : 'Overall Aesthetic Risk'} overall={site.overall} assessed={site.assessed}
          total={site.total} counts={site.counts} testID={multi ? `${sid}-overall` : 'era-overall'} />
        <EraGuidance rows={[...summary.patientRows, ...site.rows]} overall={site.overall} complete={site.assessed >= site.total}
          testID={multi ? `${sid}-guidance` : 'era-guidance'} />
      </View>
    );
  };

  const missingCount = summary.total - summary.assessed;

  return (
    <View testID="aesthetic-risk-section" data-testid="aesthetic-risk-section">
      <Text style={styles.title}>Aesthetic Risk Assessment</Text>
      {anterior && (
        <View style={styles.hint} testID="era-anterior-hint" data-testid="era-anterior-hint">
          <Ionicons name="sparkles" size={14} color={THEME.colors.pink} />
          <Text style={styles.hintText}>
            Anterior maxilla selected — complete all factors. Each factor is graded Low / Medium / High; the overall risk follows the highest grade.
            {multi ? ` ${summary.sites.length} separate anterior edentulous areas detected — site factors are assessed per area.` : ''}
          </Text>
        </View>
      )}

      {/* Patient-level factors (once per case) */}
      {ERA_PATIENT_FACTORS.filter(f => anterior || f.topLevel).map(f => (
        <FactorDropdown key={f.key} factor={f} tid={`era-${slug(f.key)}`} value={eraValue(values, f.key)} required={anterior}
          onChange={v => onChange(f.key, v, !!f.topLevel)} />
      ))}

      {/* Site-level factors — one block per anterior edentulous area */}
      {anterior && summary.sites.map(renderSite)}

      {anterior && multi && (
        <OverallCard title="Overall Aesthetic Risk (case — highest area)" overall={summary.overall} assessed={summary.assessed}
          total={summary.total} counts={summary.counts} testID="era-overall" />
      )}
      {anterior && missingCount > 0 && (
        <Text style={styles.incomplete} testID="era-incomplete" data-testid="era-incomplete">
          Incomplete — {missingCount} factor(s) still to grade.
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 14, fontWeight: '700', color: THEME.colors.primary, marginTop: 14, marginBottom: 10, paddingBottom: 8, borderBottomWidth: 1.5, borderBottomColor: THEME.colors.borderLight },
  hint: { flexDirection: 'row', gap: 8, alignItems: 'flex-start', backgroundColor: THEME.colors.pinkLight, borderRadius: 10, padding: 10, marginBottom: 12, borderWidth: 1, borderColor: THEME.colors.pinkBorder },
  hintText: { flex: 1, fontSize: 12, color: THEME.colors.pink, lineHeight: 17 },
  field: { marginBottom: 14 },
  labelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 6 },
  label: { flex: 1, fontSize: 13, fontWeight: '600', color: THEME.colors.primary, letterSpacing: 0.2 },
  dropdown: { borderWidth: 1.5, borderColor: THEME.colors.borderStrong, borderRadius: 10, padding: 12, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: THEME.colors.surfaceSubtle },
  readonly: { backgroundColor: THEME.colors.background, borderStyle: 'dashed' },
  dropdownText: { fontSize: 14, color: THEME.colors.text, flex: 1 },
  list: { maxHeight: 220, borderWidth: 1, borderColor: THEME.colors.borderStrong, borderRadius: 10, marginTop: 4, backgroundColor: THEME.colors.surface },
  item: { paddingVertical: 12, paddingHorizontal: 14, borderBottomWidth: 1, borderBottomColor: THEME.colors.borderLight, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  itemActive: { backgroundColor: THEME.colors.primaryLight },
  itemText: { fontSize: 14, color: THEME.colors.text, flex: 1 },
  itemTextActive: { color: THEME.colors.primary, fontWeight: '600' },
  miniDot: { width: 8, height: 8, borderRadius: 4, marginLeft: 8 },
  derivedNote: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 4 },
  siteCard: { marginBottom: 4 },
  siteCardMulti: { borderWidth: 1.5, borderColor: THEME.colors.pinkBorder, borderRadius: 14, padding: 12, marginBottom: 14, backgroundColor: THEME.colors.surfaceSubtle },
  siteHead: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 10 },
  siteTitle: { flex: 1, fontSize: 14, fontWeight: '700', color: THEME.colors.pink },
  overall: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1.5, borderColor: THEME.colors.borderStrong, borderRadius: 14, padding: 14, marginTop: 4, backgroundColor: THEME.colors.surfaceSubtle },
  overallTitle: { fontSize: 15, fontWeight: '700', color: THEME.colors.text },
  overallMeta: { fontSize: 12, color: THEME.colors.textSecondary, marginTop: 3 },
  pending: { fontSize: 13, fontWeight: '600', color: THEME.colors.textMuted },
  incomplete: { fontSize: 12, color: THEME.colors.danger, marginTop: 8, fontWeight: '600' },
});
