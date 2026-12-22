/**
 * Dec 2026 — Phase 1 "Site Plan": one card per tooth marked on the FDI chart.
 *
 *  • Site type — Healed / Early placement / Immediate (extract & place) / PET,
 *    limited to what the chosen Type of Implant Procedure allows.
 *  • Extraction-socket findings for teeth that will be extracted at surgery
 *    (Immediate / PET): tooth condition, Elian socket type, buccal plate,
 *    infection, roots. These replace the healed-ridge measurements for that
 *    tooth in the Clinical Examination.
 *  • Sinus Lift cases: sinus lift per site (none / indirect / direct), since
 *    not every marked maxillary-posterior site needs one.
 *
 * Grafting is NOT planned here — it is recorded per site in Phase 2.
 * Controlled component: the parent owns `value` (formData.site_plan).
 */
import { THEME } from '@/constants/theme';
import React from 'react';
import { View, Text, TextInput, StyleSheet } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import {
  SitePlan,
  SitePlanEntry,
  SiteType,
  allowedSiteTypes,
  isExtractionSite,
  normalizeProcedureType,
  sortTeeth,
  SITE_TYPE_LABELS,
  SITE_TYPE_SHORT,
  SITE_TYPE_COLORS,
  SINUS_LIFT_OPTIONS,
  SINUS_LIFT_TEETH,
  TOOTH_CONDITIONS,
  SOCKET_TYPES,
  BUCCAL_PLATE_OPTIONS,
  INFECTION_OPTIONS,
  ROOT_OPTIONS,
} from '../constants/sitePlan';

interface Props {
  procedureType: string;
  missingTeeth: string[];
  value: SitePlan;
  onChange: (next: SitePlan) => void;
  readOnly?: boolean;
  /** Hide the section heading (when embedded in another card). */
  compact?: boolean;
}

const Chips = ({
  options, value, onPick, testPrefix, disabled, color,
}: {
  options: { value: string; label: string }[];
  value?: string;
  onPick: (v: string) => void;
  testPrefix: string;
  disabled?: boolean;
  color?: string;
}) => (
  <View style={s.chipRow}>
    {options.map((o) => {
      const on = value === o.value;
      return (
        <TouchableOpacity accessibilityRole="button"
          key={o.value}
          disabled={disabled}
          style={[s.chip, on && { backgroundColor: color || THEME.colors.primary, borderColor: color || THEME.colors.primary }]}
          onPress={() => onPick(o.value)}
          testID={`${testPrefix}-${o.value.replace(/[^A-Za-z0-9]+/g, '-')}`}
          /* @ts-ignore */ data-testid={`${testPrefix}-${o.value.replace(/[^A-Za-z0-9]+/g, '-')}`}
        >
          <Text style={[s.chipText, on && s.chipTextOn]}>{o.label}</Text>
        </TouchableOpacity>
      );
    })}
  </View>
);

const opts = (list: string[]) => list.map((v) => ({ value: v, label: v }));

export default function SitePlanSection({ procedureType, missingTeeth, value, onChange, readOnly, compact }: Props) {
  const allowed = allowedSiteTypes(procedureType);
  const teeth = sortTeeth(missingTeeth || []);
  const isSinus = normalizeProcedureType(procedureType) === 'Sinus Lift';
  if (!allowed.length || teeth.length === 0) return null;

  const setTooth = (t: string, patch: Partial<SitePlanEntry>) => {
    const prev = value?.[t] || {};
    onChange({ ...(value || {}), [t]: { ...prev, ...patch } });
  };

  return (
    <View style={compact ? undefined : s.section} testID="site-plan-section" /* @ts-ignore */ data-testid="site-plan-section">
      {!compact && (
        <>
          <Text style={s.title}>
            Site Plan <Text style={{ color: THEME.colors.danger }}>*</Text>
          </Text>
          <Text style={s.sub}>
            What is planned at each marked tooth. Grafting is recorded per site in Phase 2.
          </Text>
        </>
      )}
      {teeth.map((t) => {
        const e = value?.[t] || {};
        const st = (e.site_type || '') as SiteType | '';
        const color = st ? SITE_TYPE_COLORS[st as SiteType] : THEME.colors.textMuted;
        return (
          <View key={t} style={[s.card, { borderLeftColor: color }]} testID={`site-card-${t}`}>
            <View style={s.cardHead}>
              <View style={[s.badge, { backgroundColor: color }]}>
                <Text style={s.badgeText}>{t}</Text>
              </View>
              <Text accessibilityRole="header" style={s.cardTitle}>{st ? SITE_TYPE_LABELS[st as SiteType] : 'Choose the site type'}</Text>
            </View>

            {allowed.length > 1 ? (
              <>
                <Text style={s.label}>Site type <Text style={{ color: THEME.colors.danger }}>*</Text></Text>
                <Chips
                  options={allowed.map((a) => ({ value: a, label: SITE_TYPE_SHORT[a] }))}
                  value={st}
                  onPick={(v) => setTooth(t, { site_type: v as SiteType })}
                  testPrefix={`site-type-${t}`}
                  disabled={readOnly}
                  color={color}
                />
              </>
            ) : null}

            {st === 'early' && (
              <View style={{ marginTop: 8 }}>
                <Text style={s.label}>Weeks since extraction (optional)</Text>
                <TextInput accessibilityLabel="Weeks since extraction (optional)"
                  style={s.input}
                  value={e.weeks_since_extraction || ''}
                  onChangeText={(v) => setTooth(t, { weeks_since_extraction: v.replace(/[^0-9.]/g, '').slice(0, 5) })}
                  keyboardType="decimal-pad"
                  placeholder="e.g. 8"
                  editable={!readOnly}
                  testID={`site-weeks-${t}`}
                />
              </View>
            )}

            {isExtractionSite(st) && (
              <View style={s.socketBox} testID={`socket-findings-${t}`}>
                <Text style={s.socketTitle}>Tooth to be extracted — socket findings</Text>
                <Text style={s.label}>Tooth condition <Text style={{ color: THEME.colors.danger }}>*</Text></Text>
                <Chips options={opts(TOOTH_CONDITIONS)} value={e.tooth_condition} disabled={readOnly}
                  onPick={(v) => setTooth(t, { tooth_condition: v })} testPrefix={`tooth-cond-${t}`} />
                {e.tooth_condition === 'Other' && (
                  <TextInput accessibilityLabel="Describe the tooth condition" style={[s.input, { marginTop: 6 }]} value={e.tooth_condition_other || ''}
                    onChangeText={(v) => setTooth(t, { tooth_condition_other: v.slice(0, 150) })}
                    placeholder="Describe the tooth condition" editable={!readOnly} testID={`tooth-cond-other-${t}`} />
                )}
                <Text style={s.label}>Socket type (Elian) <Text style={{ color: THEME.colors.danger }}>*</Text></Text>
                <Text style={s.hint}>
                  Type I: facial plate and soft tissue intact · Type II: soft tissue intact, facial plate lost · Type III: both lost
                </Text>
                <Chips options={opts(SOCKET_TYPES)} value={e.socket_type} disabled={readOnly}
                  onPick={(v) => setTooth(t, { socket_type: v })} testPrefix={`socket-type-${t}`} />
                <Text style={s.label}>Buccal plate (on CBCT) <Text style={{ color: THEME.colors.danger }}>*</Text></Text>
                <Chips options={opts(BUCCAL_PLATE_OPTIONS)} value={e.buccal_plate} disabled={readOnly}
                  onPick={(v) => setTooth(t, { buccal_plate: v })} testPrefix={`buccal-plate-${t}`} />
                <Text style={s.label}>Infection <Text style={{ color: THEME.colors.danger }}>*</Text></Text>
                <Chips options={opts(INFECTION_OPTIONS)} value={e.infection} disabled={readOnly}
                  onPick={(v) => setTooth(t, { infection: v })} testPrefix={`infection-${t}`} />
                <Text style={s.label}>Roots</Text>
                <Chips options={opts(ROOT_OPTIONS)} value={e.roots} disabled={readOnly}
                  onPick={(v) => setTooth(t, { roots: v })} testPrefix={`roots-${t}`} />
              </View>
            )}

            {isSinus && (
              <View style={{ marginTop: 8 }}>
                <Text style={s.label}>Sinus lift at this site</Text>
                {SINUS_LIFT_TEETH.has(t) ? (
                  <Chips
                    options={SINUS_LIFT_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
                    value={e.sinus_lift || 'none'}
                    onPick={(v) => setTooth(t, { sinus_lift: v as SitePlanEntry['sinus_lift'] })}
                    testPrefix={`sinus-lift-${t}`}
                    disabled={readOnly}
                    color={THEME.colors.success}
                  />
                ) : (
                  <Text style={s.hint}>Sinus lift is only possible at 14–17 and 24–27.</Text>
                )}
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}

const s = StyleSheet.create({
  section: { backgroundColor: THEME.colors.surface, borderRadius: 12, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: THEME.colors.borderLight },
  title: { fontSize: 16, fontWeight: '800', color: THEME.colors.primary },
  sub: { fontSize: 12, color: THEME.colors.textSecondary, marginTop: 2, marginBottom: 10 },
  card: { backgroundColor: THEME.colors.surfaceSubtle, borderRadius: 10, padding: 10, marginBottom: 10, borderWidth: 1, borderColor: THEME.colors.borderLight, borderLeftWidth: 4 },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  badge: { borderRadius: 4, paddingHorizontal: 7, paddingVertical: 2 },
  badgeText: { color: THEME.colors.textInverse, fontWeight: '800', fontSize: 12 },
  cardTitle: { fontSize: 13, fontWeight: '700', color: THEME.colors.text, flex: 1 },
  label: { fontSize: 12, fontWeight: '700', color: THEME.colors.textBody, marginTop: 8, marginBottom: 4 },
  hint: { fontSize: 12, color: THEME.colors.textMuted, marginBottom: 4 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { borderWidth: 1, borderColor: THEME.colors.borderStrong, borderRadius: 16, paddingHorizontal: 10, paddingVertical: 6, backgroundColor: THEME.colors.surface },
  chipText: { fontSize: 12, color: THEME.colors.textBody },
  chipTextOn: { color: THEME.colors.textInverse, fontWeight: '700' },
  input: { borderWidth: 1, borderColor: THEME.colors.borderStrong, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, fontSize: 14, backgroundColor: THEME.colors.surface },
  socketBox: { marginTop: 8, padding: 8, borderRadius: 8, backgroundColor: THEME.colors.warningLight },
  socketTitle: { fontSize: 12, fontWeight: '800', color: THEME.colors.warning },
});
