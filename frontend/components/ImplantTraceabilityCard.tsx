/**
 * ImplantTraceabilityCard — "Implant Traceability" block for the
 * Case Details Phase 2 review (students, supervisors, in-charge) listing the
 * GS1 box-code data captured per implant, with the label-photo thumbnail.
 */
import { THEME } from '@/constants/theme';
import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, Image, Linking } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { Ionicons } from '@expo/vector-icons';
import api, { getAuthFileUrl } from '../utils/api';
import ImplantScanSheet from './ImplantScanSheet';
import { notify } from '../utils/toast';

type Trace = {
  gtin?: string; lot?: string; serial?: string; expiry?: string; mfg_date?: string;
  model_label?: string; label_photo?: string; source?: string; recorded_by?: string; recorded_at?: string;
};

function Thumb({ filename }: { filename: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => { getAuthFileUrl(filename).then(setUrl).catch(() => setUrl(null)); }, [filename]);
  if (!url) return null;
  return (
    <TouchableOpacity accessibilityRole="button" onPress={() => Linking.openURL(url)} testID="trace-photo-thumb">
      <Image source={{ uri: url }} style={st.thumb} />
    </TouchableOpacity>
  );
}

type Plan = { position?: string; brand?: string; system?: string };

export default function ImplantTraceabilityCard({ traceability, labelFor, plans, procedureId, canEdit, onChanged }: {
  traceability: Record<string, Trace> | null | undefined;
  labelFor?: (pos: string) => string;
  /** Planned implants — every one gets a row, so a missing box code can be added after Phase 2. */
  plans?: Plan[];
  procedureId?: string;
  canEdit?: boolean;
  onChanged?: () => void;
}) {
  const [editPos, setEditPos] = useState<string | null>(null);
  const recorded = Object.fromEntries(Object.entries(traceability || {}).filter(([, t]) => t && typeof t === 'object')) as Record<string, Trace>;
  const planPositions = (plans || []).map((p) => String(p.position || '')).filter(Boolean);
  const positions = [...planPositions, ...Object.keys(recorded).filter((k) => !planPositions.includes(k))];
  const editable = !!canEdit && !!procedureId;
  if (!positions.length || (!editable && !Object.keys(recorded).length)) return null;
  const posLabel = (pos: string) => pos.startsWith('idx') ? `Implant ${parseInt(pos.slice(3), 10) + 1}` : (labelFor ? labelFor(pos) : pos);
  const planFor = (pos: string) => (plans || []).find((p) => String(p.position) === pos);

  const save = async (pos: string, t: any) => {
    try {
      await api.put(`/procedures/${procedureId}/implant-traceability/${encodeURIComponent(pos)}`, { trace: t });
      onChanged?.();
    } catch (e: any) {
      notify('Could not save', e?.response?.data?.detail || e?.message || 'Try again');
    }
  };

  return (
    <View style={st.card} testID="implant-traceability-card">
      <View style={st.head}>
        <Ionicons name="qr-code-outline" size={20} color={THEME.colors.teal} />
        <Text style={st.title}>Implant Traceability</Text>
      </View>
      {positions.map((pos) => {
        const t = recorded[pos];
        const expired = !!t?.expiry && /^\d{4}-\d{2}-\d{2}$/.test(t.expiry) && new Date(t.expiry) < new Date();
        return (
          <View key={pos} style={st.row} testID={`trace-row-${pos}`}>
            <View style={{ flex: 1 }}>
              <View style={st.rowHead}>
                <Text style={st.pos}>{posLabel(pos)}</Text>
                {!!t && (
                  <View style={[st.badge, t.source === 'scan' ? st.badgeScan : st.badgeManual]}>
                    <Text style={st.badgeText}>{t.source === 'scan' ? 'Scanned' : 'Manual'}</Text>
                  </View>
                )}
              </View>
              {t ? (<>
                <Text style={st.model}>{t.model_label || 'Model not recorded'}</Text>
                <Text style={st.meta}>GTIN {t.gtin || '—'}</Text>
                <Text style={st.meta}>Lot {t.lot || '—'}  ·  SN {t.serial || '—'}</Text>
                <Text style={[st.meta, expired && st.expired]}>Expiry {t.expiry || '—'}{expired ? '  (expired)' : ''}</Text>
                {!!t.recorded_by && <Text style={st.by}>Recorded by {t.recorded_by}</Text>}
              </>) : <Text style={st.missing}>Lot / box code not recorded</Text>}
              {editable && (
                <TouchableOpacity accessibilityRole="button" style={[st.btn, !!t && st.btnDone]} onPress={() => setEditPos(pos)} testID={`trace-edit-${pos}`}>
                  <Ionicons name={t ? 'create-outline' : 'scan-outline'} size={15} color={t ? THEME.colors.teal : THEME.colors.textInverse} />
                  <Text style={[st.btnText, !!t && st.btnTextDone]}>{t ? 'Edit' : 'Add lot / scan box'}</Text>
                </TouchableOpacity>
              )}
            </View>
            {!!t?.label_photo && <Thumb filename={t.label_photo} />}
          </View>
        );
      })}
      {editable && (
        <ImplantScanSheet
          visible={editPos !== null}
          onClose={() => setEditPos(null)}
          positionLabel={editPos ? posLabel(editPos) : ''}
          initial={editPos ? (recorded[editPos] as any) || null : null}
          suggestedBrand={editPos ? planFor(editPos)?.brand : undefined}
          suggestedSystem={editPos ? planFor(editPos)?.system : undefined}
          onSave={(t) => { if (editPos) save(editPos, t); }}
        />
      )}
    </View>
  );
}

const st = StyleSheet.create({
  // Matches the case screen's `styles.section` cards (margins, padding, border,
  // shadow) so it lines up with its neighbours instead of running edge-to-edge.
  card: {
    backgroundColor: THEME.colors.surface, borderRadius: 16, padding: 18, marginHorizontal: 12, marginBottom: 12,
    borderWidth: 1, borderColor: THEME.colors.border, borderLeftWidth: 4, borderLeftColor: THEME.colors.teal,
    shadowColor: THEME.colors.primary, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.05, shadowRadius: 8, elevation: 3,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  title: { fontSize: 16, fontWeight: '700', color: THEME.colors.teal },
  row: { flexDirection: 'row', gap: 12, paddingVertical: 10, borderTopWidth: 1, borderTopColor: THEME.colors.borderLight },
  rowHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 2 },
  pos: { fontSize: 14, fontWeight: '700', color: THEME.colors.text },
  badge: { borderRadius: 8, paddingHorizontal: 8, paddingVertical: 2 },
  badgeScan: { backgroundColor: THEME.colors.successLight },
  badgeManual: { backgroundColor: THEME.colors.warningLight },
  badgeText: { fontSize: 11, fontWeight: '700', color: THEME.colors.textBody },
  model: { fontSize: 14, fontWeight: '600', color: THEME.colors.primaryDark, marginBottom: 2 },
  meta: { fontSize: 12, color: THEME.colors.textSecondary },
  expired: { color: THEME.colors.danger, fontWeight: '600' },
  by: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 4 },
  missing: { fontSize: 12, color: THEME.colors.warning, fontWeight: '600', marginTop: 2 },
  btn: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', marginTop: 8, backgroundColor: THEME.colors.teal, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 7 },
  btnDone: { backgroundColor: THEME.colors.tealLight },
  btnText: { fontSize: 12.5, fontWeight: '700', color: THEME.colors.textInverse },
  btnTextDone: { color: THEME.colors.teal },
  thumb: { width: 72, height: 72, borderRadius: 10, backgroundColor: THEME.colors.surfaceMuted },
});
