/**
 * ZygomaImplantSelection.tsx — iter-Feb-2026 (v6)
 * ------------------------------------------------------------------------
 * Zygoma/Pterygoid-aware implant selection UI that replaces the standard
 * FDI-chart-driven picker inside `CaseImplantPlanning` when the case type
 * is one of the 5 Zygoma/Pterygoid procedure types.
 *
 * Key differences from the standard picker:
 *  - No global FDI chart for Zygoma/Pterygoid implants (they don't
 *    replace teeth; they anchor into zygomatic/pterygoid bone).
 *  - The "Add Implant" modal shows 1-3 large tappable cards based on the
 *    Phase 1 `zygoma_pterygoid_configuration` (Quad Zygoma → 1 card;
 *    Zygoma+Pterygoid → 2; Zygoma+Pterygoid+Conv → 3).
 *  - Zygoma/Pterygoid implants require a Side chip (Right / Left).
 *  - Conventional implants (in mixed cases) surface a full FDI chart with
 *    the Phase 1 `conventional_implant_locations` pre-highlighted.
 *  - Quad Zygoma auto-generates 4 empty rows (R#1, R#2, L#1, L#2).
 *
 * Persisted shape (per implant row on the case's `implant_plans`):
 *   { implant_type: 'zygoma'|'pterygoid'|'conventional',
 *     side?: 'Right'|'Left',           // required for zygoma/pterygoid
 *     tooth_position?: string,          // required for conventional (FDI)
 *     brand, system, diameter, length,
 *     row_label?: 'Right #1' | ... }
 */

import { THEME } from '@/constants/theme';
import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, Modal, TextInput, Platform, Alert } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import ScrollView from '@/components/KeyboardAwareScrollView';
import { Ionicons } from '@expo/vector-icons';
import { notify } from '../utils/toast';
import ToastHost from './ToastHost';

const YES_NO_SIDE = ['Right', 'Left'];

export type ZygImplantRow = {
  implant_type: 'zygoma' | 'pterygoid' | 'conventional';
  side?: 'Right' | 'Left' | '';
  tooth_position?: string;
  brand?: string;
  system?: string;
  diameter?: number | string;
  length?: number | string;
  row_label?: string;
};

type SystemEntry = { brand: string; system: string; diameters: number[]; lengths: number[]; implant_type?: string };

type Props = {
  procedureType: string;
  configuration: string; // Phase 1 zygoma_pterygoid_configuration
  conventionalLocations: string[]; // Phase 1 conventional_implant_locations (FDI codes)
  systems: SystemEntry[]; // fetched via /implant-library/systems?implant_type=all
  value: ZygImplantRow[];
  onChange: (rows: ZygImplantRow[]) => void;
  readOnly?: boolean;
};

const configAllowsType = (config: string, type: 'zygoma' | 'pterygoid'): boolean => {
  // iter-Jun-2026 (v7): Conventional implants in mixed cases are handled by
  // the parent CaseImplantPlanning FDI-chart flow (matches the Single/Multiple
  // Conventional experience). This component now only manages zygoma + pterygoid.
  const c = (config || '').toLowerCase();
  if (type === 'zygoma') return c.includes('zygoma');
  if (type === 'pterygoid') return c.includes('pterygoid');
  return false;
};

const ZygomaImplantSelection: React.FC<Props> = ({ procedureType, configuration, conventionalLocations, systems, value, onChange, readOnly }) => {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [editIdx, setEditIdx] = useState<number | null>(null);
  const [pendingType, setPendingType] = useState<'zygoma' | 'pterygoid' | 'conventional' | null>(null);
  const [draft, setDraft] = useState<ZygImplantRow>({} as any);

  // Quad Zygoma pre-populates 4 rows on first mount if the list is empty.
  useEffect(() => {
    if (readOnly) return;
    if (procedureType === 'Quad Zygoma Implants' && (!value || value.length === 0)) {
      onChange([
        { implant_type: 'zygoma', side: 'Right', row_label: 'Right #1' },
        { implant_type: 'zygoma', side: 'Right', row_label: 'Right #2' },
        { implant_type: 'zygoma', side: 'Left', row_label: 'Left #1' },
        { implant_type: 'zygoma', side: 'Left', row_label: 'Left #2' },
      ]);
    }
  }, [procedureType]);

  const openAdd = () => {
    setEditIdx(null); setPendingType(null); setDraft({} as any); setPickerOpen(true);
  };
  const openEdit = (idx: number) => {
    const row = value[idx] || {};
    setEditIdx(idx); setPendingType(row.implant_type || null); setDraft({ ...row }); setPickerOpen(true);
  };
  const removeRow = (idx: number) => {
    Alert.alert('Remove implant?', 'This will remove the row.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => onChange(value.filter((_, i) => i !== idx)) },
    ]);
  };

  const commit = () => {
    if (!pendingType) { notify('Pick a type'); return; }
    if (pendingType !== 'conventional' && !draft.side) { notify('Pick a side'); return; }
    if (pendingType === 'conventional' && !draft.tooth_position) { notify('Pick a tooth position'); return; }
    if (!draft.system || !draft.diameter || !draft.length) { notify('Complete System / Diameter / Length'); return; }
    const row: ZygImplantRow = { ...draft, implant_type: pendingType };
    if (editIdx !== null) {
      const next = [...value]; next[editIdx] = row; onChange(next);
    } else {
      onChange([...(value || []), row]);
    }
    setPickerOpen(false);
  };

  // System filter based on type
  const availableSystems = useMemo(() => {
    if (!pendingType) return [];
    return systems.filter(s => (s.implant_type || 'conventional') === pendingType);
  }, [pendingType, systems]);

  const selSystem = availableSystems.find(s => s.system === draft.system);

  return (
    <View style={st.wrap}>
      {/* Config line — wraps to multiple lines on small screens so it never clips. */}
      <View style={st.subRow}>
        <Text style={st.subLabel}>Configuration:</Text>
        <Text style={st.subValue}>{configuration || 'not set'}</Text>
      </View>

      {/* Implant list — iter-Jun-2026 (v8): redesigned to visually match
          the Conventional implant card (badge + title + status/type pills +
          Edit/Delete actions). */}
      {(value || []).map((row, idx) => {
        const isEmpty = !row.system;
        const typeColor = row.implant_type === 'zygoma'
          ? { bg: THEME.colors.warningLight, border: THEME.colors.warningBorder, fg: THEME.colors.warning, badgeBg: THEME.colors.warningBorder, badgeFg: THEME.colors.warning }
          : row.implant_type === 'pterygoid'
            ? { bg: THEME.colors.primaryLight, border: THEME.colors.primary, fg: THEME.colors.primary, badgeBg: THEME.colors.primaryBorder, badgeFg: THEME.colors.primaryDark }
            : { bg: THEME.colors.goldLight, border: THEME.colors.goldBorder, fg: THEME.colors.gold, badgeBg: THEME.colors.goldLight, badgeFg: THEME.colors.gold };
        const sideLetter = (row.side || '').charAt(0).toUpperCase() || '?';
        const rowNum = (() => {
          // Count same type+side in earlier rows to derive "#1/#2" numeric
          let n = 0;
          for (let i = 0; i <= idx; i++) {
            if ((value[i]?.implant_type || 'conv') === row.implant_type && value[i]?.side === row.side) n++;
          }
          return n;
        })();
        const titleLabel = row.implant_type === 'zygoma'
          ? `Zygoma ${row.side || 'TBD'}`
          : row.implant_type === 'pterygoid'
            ? `Pterygoid ${row.side || 'TBD'}`
            : row.tooth_position ? `Implant ${row.tooth_position}` : `Implant #${idx + 1}`;
        return (
          <View key={idx} style={[cardSt.card, isEmpty && cardSt.cardEmpty]} testID={`zyg-implant-row-${idx}`}>
            <View style={cardSt.header}>
              {/* Badge — orange/blue side-badge with initial+row number */}
              <View style={[cardSt.badge, { backgroundColor: typeColor.badgeBg }]}>
                <Text style={[cardSt.badgeText, { color: typeColor.badgeFg }]}>{sideLetter}{rowNum > 0 ? rowNum : ''}</Text>
              </View>
              <View style={cardSt.info}>
                <View style={cardSt.titleRow}>
                  <Text style={cardSt.title} numberOfLines={2}>{titleLabel}</Text>
                  {/* Active/Inactive chip — Zygoma cases default to Active. */}
                  <View style={[cardSt.statusChip, cardSt.statusChipActive]} testID={`zyg-status-${idx}`}>
                    <Text style={cardSt.statusChipText}>Active</Text>
                  </View>
                  {/* Type pill (orange/blue/yellow) */}
                  <View style={[cardSt.typePill, { backgroundColor: typeColor.bg, borderColor: typeColor.border }]}>
                    <Text style={[cardSt.typePillText, { color: typeColor.fg }]}>
                      {(row.implant_type || 'CONV').toUpperCase()}
                    </Text>
                  </View>
                </View>
                {isEmpty ? (
                  <Text style={cardSt.emptyHint}>Tap Edit to configure (side, brand, diameter, length)</Text>
                ) : (
                  <Text style={cardSt.specs}>{row.brand} · {row.system}</Text>
                )}
                {!isEmpty && (
                  <Text style={cardSt.specsDetail}>D: {row.diameter}mm | L: {row.length}mm</Text>
                )}
              </View>
            </View>
            {!readOnly ? (
              <View style={cardSt.actions}>
                <TouchableOpacity accessibilityRole="button" style={cardSt.editBtn} onPress={() => openEdit(idx)} testID={`zyg-edit-implant-${idx}`}>
                  <Ionicons name="pencil" size={16} color={THEME.colors.primary} />
                  <Text style={cardSt.editBtnText}>Edit</Text>
                </TouchableOpacity>
                <TouchableOpacity accessibilityRole="button" style={cardSt.deleteBtn} onPress={() => removeRow(idx)} testID={`zyg-delete-implant-${idx}`}>
                  <Ionicons name="trash-outline" size={16} color={THEME.colors.danger} />
                  <Text style={cardSt.deleteBtnText}>Remove</Text>
                </TouchableOpacity>
              </View>
            ) : null}
          </View>
        );
      })}

      {!readOnly ? (
        <View style={st.addBtnRow}>
          <TouchableOpacity accessibilityRole="button" style={st.addBtnCompact} onPress={openAdd} testID="zyg-add-implant-btn" accessibilityLabel="Add Zygoma or Pterygoid implant">
            <Ionicons name="add" size={22} color={THEME.colors.textInverse} />
          </TouchableOpacity>
        </View>
      ) : null}

      {/* Add / Edit modal */}
      <Modal visible={pickerOpen} animationType="slide" transparent onRequestClose={() => setPickerOpen(false)}>
<ToastHost />
        <View style={st.mBackdrop}>
          <View style={st.mCard}>
            <View style={st.mHeader}>
              <Text style={st.mTitle}>{editIdx !== null ? 'Edit Implant' : 'Add Implant'}</Text>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close" onPress={() => setPickerOpen(false)}><Ionicons name="close" size={24} color={THEME.colors.textBody} /></TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={{ padding: 12 }}>
              {/* Type selection cards */}
              {!pendingType ? (
                <>
                  <Text style={st.sectionLabel}>Select Implant Type</Text>
                  {(['zygoma', 'pterygoid'] as const).filter(t => configAllowsType(configuration, t)).map(t => (
                    <TouchableOpacity accessibilityRole="button" key={t} style={st.typeCard} onPress={() => setPendingType(t)} testID={`zyg-type-${t}`}>
                      <Ionicons name={t === 'zygoma' ? 'body-outline' : 'triangle-outline'} size={22} color={THEME.colors.purple} />
                      <View style={{ flex: 1, marginLeft: 10 }}>
                        <Text style={st.typeCardTitle}>Select {t.charAt(0).toUpperCase() + t.slice(1)} Implant</Text>
                        <Text style={st.typeCardSub}>
                          {t === 'zygoma' && 'Refirm Z-Series · 30-60 mm (Maxilla only)'}
                          {t === 'pterygoid' && 'Refirm P-Series · 18-25 mm  |  B&B 3P Long · 18-24 mm'}
                        </Text>
                      </View>
                      <Ionicons name="chevron-forward" size={22} color={THEME.colors.textMuted} />
                    </TouchableOpacity>
                  ))}
                </>
              ) : (
                <>
                  <View style={st.mTypeBadge}>
                    <Text style={st.mTypeBadgeText}>{pendingType.toUpperCase()}</Text>
                    <TouchableOpacity accessibilityRole="button" onPress={() => setPendingType(null)}><Text style={st.changeLink}>Change</Text></TouchableOpacity>
                  </View>

                  {/* Side for Zygoma/Pterygoid — always required now that conventional is handled by parent */}
                  <Text style={st.sectionLabel}>Side</Text>
                  <View style={st.chipRow}>
                    {YES_NO_SIDE.map(s => (
                      <TouchableOpacity accessibilityRole="button" key={s} onPress={() => setDraft({ ...draft, side: s as any })}
                        style={[st.chip, draft.side === s && st.chipOn]} testID={`zyg-side-${s}`}>
                        <Text style={[st.chipText, draft.side === s && st.chipTextOn]}>{s}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>

                  {/* System */}
                  <Text style={st.sectionLabel}>Implant System</Text>
                  <View style={st.chipRow}>
                    {availableSystems.map(s => (
                      <TouchableOpacity accessibilityRole="button" key={`${s.brand}|${s.system}`} onPress={() => setDraft({ ...draft, brand: s.brand, system: s.system, diameter: undefined, length: undefined })}
                        style={[st.chip, draft.system === s.system && st.chipOn]}>
                        <Text style={[st.chipText, draft.system === s.system && st.chipTextOn]}>{s.brand} · {s.system}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>

                  {/* Diameter */}
                  {selSystem ? (
                    <>
                      <Text style={st.sectionLabel}>Diameter (mm)</Text>
                      <View style={st.chipRow}>
                        {selSystem.diameters.map(d => (
                          <TouchableOpacity accessibilityRole="button" key={d} onPress={() => setDraft({ ...draft, diameter: d })}
                            style={[st.chip, draft.diameter === d && st.chipOn]}>
                            <Text style={[st.chipText, draft.diameter === d && st.chipTextOn]}>Ø {d}</Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                      <Text style={st.sectionLabel}>Length (mm)</Text>
                      <View style={st.chipRow}>
                        {selSystem.lengths.map(l => (
                          <TouchableOpacity accessibilityRole="button" key={l} onPress={() => setDraft({ ...draft, length: l })}
                            style={[st.chip, draft.length === l && st.chipOn]}>
                            <Text style={[st.chipText, draft.length === l && st.chipTextOn]}>L {l}</Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    </>
                  ) : null}

                  <TouchableOpacity accessibilityRole="button" style={st.saveBtn} onPress={commit} testID="zyg-modal-save">
                    <Text style={st.saveBtnText}>{editIdx !== null ? 'Update Implant' : 'Add Implant'}</Text>
                  </TouchableOpacity>
                </>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const st = StyleSheet.create({
  wrap: { marginTop: 6, width: '100%', maxWidth: 420, alignSelf: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', marginBottom: 4 },
  title: { fontSize: 14, fontWeight: '700', color: THEME.colors.purple, marginLeft: 6 },
  // iter-Jun-2026 (v7): Configuration line wraps to multiple lines to avoid
  // overflow on small phones (e.g. "Zygoma, pterygoid + conventional").
  subRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', marginBottom: 12, paddingHorizontal: 4 },
  subLabel: { fontSize: 12, color: THEME.colors.textSecondary, marginRight: 4 },
  subValue: { fontSize: 12, color: THEME.colors.textBody, fontWeight: '700', flexShrink: 1 },
  // Legacy `sub` kept in case referenced elsewhere.
  sub: { fontSize: 12, color: THEME.colors.textSecondary, marginBottom: 10, flexWrap: 'wrap' },
  card: { backgroundColor: THEME.colors.surface, borderRadius: 8, borderWidth: 1, borderColor: THEME.colors.borderLight, padding: 10, marginBottom: 8, alignSelf: 'center', width: '100%', maxWidth: 380 },
  cardEmpty: { borderStyle: 'dashed', backgroundColor: THEME.colors.background },
  cardRow: { flexDirection: 'row', alignItems: 'center' },
  pill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10 },
  pillText: { color: THEME.colors.textInverse, fontSize: 11, fontWeight: '700' },
  cardTitle: { fontSize: 13, fontWeight: '700', color: THEME.colors.textBody },
  cardBody: { fontSize: 12, color: THEME.colors.textSecondary, marginTop: 2 },
  emptyHint: { fontSize: 12, color: THEME.colors.textMuted, fontStyle: 'italic', marginTop: 2 },
  // iter-Jun-2026 (v7): compact centered "+" bubble instead of the wide purple bar.
  addBtnRow: { alignItems: 'center', marginTop: 8, marginBottom: 4 },
  addBtnCompact: { width: 40, height: 40, borderRadius: 20, backgroundColor: THEME.colors.purple, alignItems: 'center', justifyContent: 'center', shadowColor: THEME.colors.black, shadowOpacity: 0.15, shadowOffset: { width: 0, height: 2 }, shadowRadius: 3, elevation: 3 },
  addBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: THEME.colors.purple, paddingVertical: 12, borderRadius: 8, marginTop: 6 },
  addBtnText: { color: THEME.colors.textInverse, fontWeight: '700', marginLeft: 6 },
  mBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', alignItems: 'center', padding: 8 },
  mCard: { width: '100%', maxWidth: 420, maxHeight: '92%', backgroundColor: THEME.colors.surface, borderRadius: 12 },
  mHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 12, borderBottomWidth: 1, borderBottomColor: THEME.colors.borderLight },
  mTitle: { fontSize: 15, fontWeight: '700', color: THEME.colors.textBody },
  sectionLabel: { fontSize: 13, fontWeight: '700', color: THEME.colors.textBody, marginTop: 12, marginBottom: 6 },
  typeCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: THEME.colors.background, padding: 12, borderRadius: 8, marginBottom: 8, borderWidth: 1, borderColor: THEME.colors.border },
  typeCardTitle: { fontSize: 14, fontWeight: '700', color: THEME.colors.textBody },
  typeCardSub: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 2 },
  mTypeBadge: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: THEME.colors.purpleLight, padding: 8, borderRadius: 6 },
  mTypeBadgeText: { fontSize: 12, fontWeight: '700', color: THEME.colors.purple },
  changeLink: { fontSize: 12, color: THEME.colors.purple, fontWeight: '600' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 as any },
  chip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14, borderWidth: 1, borderColor: THEME.colors.borderStrong, backgroundColor: THEME.colors.surface },
  chipOn: { backgroundColor: THEME.colors.purple, borderColor: THEME.colors.purple },
  chipText: { fontSize: 12, color: THEME.colors.textBody },
  chipTextOn: { color: THEME.colors.textInverse, fontWeight: '700' },
  helper: { fontSize: 12, color: THEME.colors.textMuted, fontStyle: 'italic', marginTop: 4 },
  input: { backgroundColor: THEME.colors.background, borderRadius: 8, borderWidth: 1, borderColor: THEME.colors.borderStrong, paddingHorizontal: 10, paddingVertical: Platform.OS === 'ios' ? 10 : 6, fontSize: 14, color: THEME.colors.text },
  saveBtn: { backgroundColor: THEME.colors.purple, paddingVertical: 12, borderRadius: 8, alignItems: 'center', marginTop: 16 },
  saveBtnText: { color: THEME.colors.textInverse, fontWeight: '700', fontSize: 14 },
});

// iter-Jun-2026 (v8): Card styling designed to visually match the standard
// Conventional implant card (Edit/Delete/Active-Inactive pills, side-badge,
// specs, colored type pill).
const cardSt = StyleSheet.create({
  card: { backgroundColor: THEME.colors.surface, borderRadius: 10, borderWidth: 1, borderColor: THEME.colors.borderLight, padding: 14, marginBottom: 8, alignSelf: 'center', width: '100%', maxWidth: 380 },
  cardEmpty: { borderStyle: 'dashed', backgroundColor: THEME.colors.surfaceSubtle },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  badge: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontSize: 13, fontWeight: '800' },
  info: { flex: 1 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  title: { fontSize: 14, fontWeight: '600', color: THEME.colors.text },
  statusChip: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  statusChipActive: { backgroundColor: THEME.colors.success },
  statusChipText: { fontSize: 11, color: THEME.colors.textInverse, fontWeight: '700' },
  typePill: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 999, borderWidth: 1 },
  typePillText: { fontSize: 11, fontWeight: '800', letterSpacing: 0.3 },
  specs: { fontSize: 12, color: THEME.colors.textSecondary, marginTop: 3 },
  specsDetail: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 1 },
  emptyHint: { fontSize: 12, color: THEME.colors.textMuted, fontStyle: 'italic', marginTop: 4 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: 10, paddingLeft: 48 },
  editBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  editBtnText: { fontSize: 12, color: THEME.colors.primary, fontWeight: '600' },
  deleteBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  deleteBtnText: { fontSize: 12, color: THEME.colors.danger, fontWeight: '600' },
});

export default ZygomaImplantSelection;
