/**
 * Dec 2026 — Phase 2 per-site sections.
 *
 * <ImplantSiteOutcomes>  one row per implant: the Phase 1 planned site type,
 *   "Done as planned?" (if not: actual site type + reason), and for any tooth
 *   extracted at surgery (Immediate / PET): atraumatic extraction, buccal
 *   plate after extraction, jumping gap (mm).
 *
 * <GraftSitesPicker>  replaces the single case-level graft form: choose the
 *   site(s) where Bone and Soft Tissue Augmentation was done — any implant
 *   site, plus teeth without an implant (e.g. socket preservation at a pontic
 *   site) — and fill the structured graft form for each, with "Same as …"
 *   copy buttons.
 */
import { THEME } from '@/constants/theme';
import React, { useState } from 'react';
import { View, Text, TextInput, StyleSheet } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { Ionicons } from '@expo/vector-icons';
import AugStep2Form, { emptyAugStep2 } from './AugStep2Form';
import FdiAnatomicalChart from './FdiAnatomicalChart';
import {
  SitePlan,
  SiteOutcomes,
  SiteType,
  SITE_TYPES,
  SITE_TYPE_SHORT,
  SITE_TYPE_LABELS,
  SITE_TYPE_COLORS,
  BUCCAL_PLATE_AFTER_OPTIONS,
  defaultSiteType,
  isExtractionSite,
  sortTeeth,
} from '../constants/sitePlan';

export const isFdi = (p: string) => /^[1-4][1-8]$/.test(String(p));

const Chips = ({ options, value, onPick, testPrefix, color }: {
  options: { value: string; label: string }[]; value?: string; onPick: (v: string) => void; testPrefix: string; color?: string;
}) => (
  <View style={s.chipRow}>
    {options.map((o) => {
      const on = value === o.value;
      return (
        <TouchableOpacity accessibilityRole="button" key={o.value} onPress={() => onPick(o.value)}
          style={[s.chip, on && { backgroundColor: color || THEME.colors.primary, borderColor: color || THEME.colors.primary }]}
          testID={`${testPrefix}-${o.value.replace(/[^A-Za-z0-9]+/g, '-')}`}
          /* @ts-ignore */ data-testid={`${testPrefix}-${o.value.replace(/[^A-Za-z0-9]+/g, '-')}`}>
          <Text style={[s.chipText, on && s.chipTextOn]}>{o.label}</Text>
        </TouchableOpacity>
      );
    })}
  </View>
);

// ── Implant site outcomes ─────────────────────────────────────────────────
export function ImplantSiteOutcomes({ positions, sitePlan, procedureType, value, onChange }: {
  positions: string[];
  sitePlan: SitePlan;
  procedureType: string;
  value: SiteOutcomes;
  onChange: (next: SiteOutcomes) => void;
}) {
  const fdi = positions.filter(isFdi);
  if (fdi.length === 0) return null;
  const set = (pos: string, patch: Record<string, any>) =>
    onChange({ ...(value || {}), [pos]: { ...((value || {})[pos] || {}), ...patch } });

  return (
    <View style={s.box} testID="implant-site-outcomes">
      <Text style={s.title}>Implant Sites — done as planned?</Text>
      <Text style={s.sub}>Planned in Phase 1 (Site Plan). Change it only if the surgery differed.</Text>
      {fdi.map((pos) => {
        const planned = (sitePlan?.[pos]?.site_type as SiteType) || defaultSiteType(procedureType);
        const o = (value || {})[pos] || {};
        const done = (o.site_type_done as SiteType) || planned;
        const asPlanned = done === planned;
        const color = SITE_TYPE_COLORS[done];
        return (
          <View key={pos} style={[s.card, { borderLeftColor: color }]} testID={`site-outcome-${pos}`}>
            <View style={s.head}>
              <View style={[s.badge, { backgroundColor: color }]}><Text style={s.badgeText}>{pos}</Text></View>
              <Text accessibilityRole="header" style={s.cardTitle}>Planned: {SITE_TYPE_LABELS[planned]}</Text>
            </View>
            <Chips
              options={[{ value: 'yes', label: 'Done as planned' }, { value: 'no', label: 'Changed at surgery' }]}
              value={asPlanned && !o.deviation_reason ? 'yes' : 'no'}
              onPick={(v) => v === 'yes'
                ? set(pos, { site_type_done: planned, deviation_reason: '' })
                : set(pos, { site_type_done: done === planned ? SITE_TYPES.find((t) => t !== planned) : done })}
              testPrefix={`as-planned-${pos}`}
              color={THEME.colors.textBody}
            />
            {!(asPlanned && !o.deviation_reason) && (
              <View style={{ marginTop: 6 }}>
                <Text style={s.label}>Site type actually done</Text>
                <Chips options={SITE_TYPES.map((t) => ({ value: t, label: SITE_TYPE_SHORT[t] }))} value={done}
                  onPick={(v) => set(pos, { site_type_done: v })} testPrefix={`done-type-${pos}`} color={color} />
                <Text style={s.label}>Reason for the change <Text style={{ color: THEME.colors.danger }}>*</Text></Text>
                <TextInput accessibilityLabel="Reason for the change" style={s.input} value={o.deviation_reason || ''} placeholder="e.g. tooth extracted 6 weeks earlier"
                  onChangeText={(v) => set(pos, { deviation_reason: v.slice(0, 300) })} testID={`deviation-reason-${pos}`} />
              </View>
            )}
            {isExtractionSite(done) && (
              <View style={s.extract} testID={`extraction-details-${pos}`}>
                <Text style={s.extractTitle}>Extraction at surgery</Text>
                <Text style={s.label}>Atraumatic extraction <Text style={{ color: THEME.colors.danger }}>*</Text></Text>
                <Chips options={[{ value: 'Yes', label: 'Yes' }, { value: 'No', label: 'No' }]} value={o.extraction_atraumatic}
                  onPick={(v) => set(pos, { extraction_atraumatic: v })} testPrefix={`atraumatic-${pos}`} />
                <Text style={s.label}>Buccal plate after extraction <Text style={{ color: THEME.colors.danger }}>*</Text></Text>
                <Chips options={BUCCAL_PLATE_AFTER_OPTIONS.map((v) => ({ value: v, label: v }))} value={o.buccal_plate_after_extraction}
                  onPick={(v) => set(pos, { buccal_plate_after_extraction: v })} testPrefix={`buccal-after-${pos}`} />
                <Text style={s.label}>Jumping gap (mm) <Text style={{ color: THEME.colors.danger }}>*</Text></Text>
                <TextInput accessibilityLabel="Jumping gap (mm)" style={[s.input, { width: 110 }]} value={o.jumping_gap_mm || ''} keyboardType="decimal-pad" placeholder="e.g. 2"
                  onChangeText={(v) => set(pos, { jumping_gap_mm: v.replace(/[^0-9.]/g, '').slice(0, 4) })} testID={`jumping-gap-${pos}`} />
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}

/** Payload for submit-phase2: every FDI implant gets an entry. */
export function buildSiteOutcomesPayload(positions: string[], sitePlan: SitePlan, procedureType: string, value: SiteOutcomes): SiteOutcomes {
  const out: SiteOutcomes = {};
  for (const pos of positions.filter(isFdi)) {
    const planned = (sitePlan?.[pos]?.site_type as SiteType) || defaultSiteType(procedureType);
    const o = (value || {})[pos] || {};
    const done = (o.site_type_done as SiteType) || planned;
    out[pos] = { site_type_done: done };
    if (done !== planned || o.deviation_reason) out[pos].deviation_reason = o.deviation_reason || '';
    if (isExtractionSite(done)) {
      out[pos].extraction_atraumatic = o.extraction_atraumatic;
      out[pos].buccal_plate_after_extraction = o.buccal_plate_after_extraction;
      out[pos].jumping_gap_mm = o.jumping_gap_mm;
    }
  }
  return out;
}

// ── Graft sites picker ────────────────────────────────────────────────────
export function GraftSitesPicker({ implantPositions, value, onChange }: {
  implantPositions: string[];
  value: Record<string, any>;
  onChange: (next: Record<string, any>) => void;
}) {
  const [addingOther, setAddingOther] = useState(false);
  const implants = implantPositions.filter(isFdi);
  const selected = sortTeeth(Object.keys(value || {}));
  const others = selected.filter((t) => !implants.includes(t));

  const toggle = (t: string) => {
    const next = { ...(value || {}) };
    if (next[t]) delete next[t];
    else next[t] = emptyAugStep2();
    onChange(next);
  };

  return (
    <View testID="graft-sites-picker">
      <Text style={s.label}>Where was it done? <Text style={{ color: THEME.colors.danger }}>*</Text></Text>
      <View style={s.chipRow}>
        {implants.map((t) => {
          const on = !!value?.[t];
          return (
            <TouchableOpacity accessibilityRole="button" key={t} style={[s.chip, on && s.chipOnGraft]} onPress={() => toggle(t)}
              testID={`graft-site-${t}`} /* @ts-ignore */ data-testid={`graft-site-${t}`}>
              <Text style={[s.chipText, on && s.chipTextOn]}>{t}</Text>
            </TouchableOpacity>
          );
        })}
        {others.map((t) => (
          <TouchableOpacity accessibilityRole="button" key={t} style={[s.chip, s.chipOnGraft]} onPress={() => toggle(t)} testID={`graft-site-${t}`}>
            <Text style={[s.chipText, s.chipTextOn]}>{t} (no implant) <Ionicons name="close" size={13} color={THEME.colors.textInverse} /></Text>
          </TouchableOpacity>
        ))}
        <TouchableOpacity accessibilityRole="button" style={[s.chip, { borderStyle: 'dashed' }]} onPress={() => setAddingOther((v) => !v)} testID="graft-add-other">
          <Text style={s.chipText}>{addingOther ? 'Done' : '+ Site without an implant'}</Text>
        </TouchableOpacity>
      </View>
      {addingOther && (
        <View style={{ marginTop: 8 }}>
          <Text style={s.sub}>Tap the tooth where grafting was done without an implant (e.g. socket preservation at a pontic site).</Text>
          <FdiAnatomicalChart
            mode="multi"
            value={others}
            onChange={(next) => {
              const list = (next as string[]).filter((t) => !implants.includes(t));
              const nv: Record<string, any> = {};
              for (const t of Object.keys(value || {})) if (implants.includes(t)) nv[t] = value[t];
              for (const t of list) nv[t] = value?.[t] || emptyAugStep2();
              onChange(nv);
            }}
            selectedLabel="Grafted (no implant)"
            selectedColor={THEME.colors.brown}
            testIDPrefix="graft-fdi"
          />
        </View>
      )}
      {selected.map((t) => {
        const copyFrom = selected.filter((x) => x !== t && (value[x]?.procedures_performed || []).length > 0);
        return (
          <View key={t} style={s.graftCard} testID={`graft-form-${t}`}>
            <View style={s.head}>
              <Ionicons name="medkit-outline" size={16} color={THEME.colors.brown} />
              <Text accessibilityRole="header" style={[s.cardTitle, { color: THEME.colors.brown }]}>
                Site {t}{implants.includes(t) ? '' : ' — no implant'}
              </Text>
            </View>
            {copyFrom.length > 0 && (
              <View style={[s.chipRow, { marginBottom: 6 }]}>
                {copyFrom.map((x) => (
                  <TouchableOpacity accessibilityRole="button" key={x} style={s.copyChip}
                    onPress={() => onChange({ ...value, [t]: JSON.parse(JSON.stringify(value[x])) })}
                    testID={`graft-copy-${t}-from-${x}`}>
                    <Text style={s.copyText}>Same as {x}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}
            <AugStep2Form value={value[t]} onChange={(v: any) => onChange({ ...value, [t]: v })} testPrefix={`p2aug-${t}`} />
          </View>
        );
      })}
    </View>
  );
}

const s = StyleSheet.create({
  box: { backgroundColor: THEME.colors.surface, borderRadius: 10, padding: 10, marginVertical: 8, borderWidth: 1, borderColor: THEME.colors.borderLight },
  title: { fontSize: 15, fontWeight: '700', color: THEME.colors.text },
  sub: { fontSize: 12, color: THEME.colors.textMuted, marginBottom: 6 },
  card: { backgroundColor: THEME.colors.surfaceSubtle, borderRadius: 8, padding: 8, marginTop: 8, borderWidth: 1, borderColor: THEME.colors.borderLight, borderLeftWidth: 4 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  badge: { borderRadius: 4, paddingHorizontal: 7, paddingVertical: 2 },
  badgeText: { color: THEME.colors.textInverse, fontWeight: '800', fontSize: 12 },
  cardTitle: { fontSize: 13, fontWeight: '700', color: THEME.colors.text, flex: 1 },
  label: { fontSize: 12, fontWeight: '700', color: THEME.colors.textBody, marginTop: 8, marginBottom: 4 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { borderWidth: 1, borderColor: THEME.colors.borderStrong, borderRadius: 16, paddingHorizontal: 10, paddingVertical: 6, backgroundColor: THEME.colors.surface },
  chipOnGraft: { backgroundColor: THEME.colors.brown, borderColor: THEME.colors.brown },
  chipText: { fontSize: 12, color: THEME.colors.textBody },
  chipTextOn: { color: THEME.colors.textInverse, fontWeight: '700' },
  input: { borderWidth: 1, borderColor: THEME.colors.borderStrong, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, fontSize: 14, backgroundColor: THEME.colors.surface },
  extract: { marginTop: 8, padding: 8, borderRadius: 8, backgroundColor: THEME.colors.warningLight },
  extractTitle: { fontSize: 12, fontWeight: '800', color: THEME.colors.warning },
  graftCard: { marginTop: 10, padding: 8, borderRadius: 8, backgroundColor: THEME.colors.surfaceMuted },
  copyChip: { borderRadius: 14, paddingHorizontal: 10, paddingVertical: 4, backgroundColor: THEME.colors.borderStrong },
  copyText: { fontSize: 12, fontWeight: '700', color: THEME.colors.brown },
});
