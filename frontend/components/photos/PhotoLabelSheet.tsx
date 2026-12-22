import { THEME } from '@/constants/theme';
import React, { useEffect, useState } from 'react';
import { Modal, View, Text, StyleSheet, ScrollView, TextInput, Image, Switch, Platform, KeyboardAvoidingView } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CasePhoto, SectionTab, photoApi, photoFileUrl, editSignature, fmtDate } from '../../utils/casePhotos';
import { notify } from '../../utils/toast';
import ToastHost from '../ToastHost';

interface Props {
  visible: boolean;
  procedureId: string;
  photo: CasePhoto | null;
  tabs: SectionTab[];
  token: string;
  views: Record<string, string>;
  recallVisits: { id: string; label: string }[];
  canEdit: boolean;
  queueInfo?: { index: number; total: number } | null;
  onClose: () => void;
  onSaved: (p: CasePhoto) => void;
  onRemoved: (id: string) => void;
  onOpenViewer: (p: CasePhoto) => void;
}

/** S4 — per-photograph label sheet: protocol label pick list, own label, tab move, key photo, date, remove. */
export default function PhotoLabelSheet({ visible, procedureId, photo, tabs, token, views, recallVisits, canEdit, queueInfo, onClose, onSaved, onRemoved, onOpenViewer }: Props) {
  const insets = useSafeAreaInsets();
  const [mode, setMode] = useState<'protocol' | 'own'>('protocol');
  const [protocolKey, setProtocolKey] = useState<string | null>(null);
  const [ownLabel, setOwnLabel] = useState('');
  const [view, setView] = useState<string>('');
  const [tab, setTab] = useState<string>('occ');
  const [isKey, setIsKey] = useState(false);
  const [date, setDate] = useState('');
  const [visitId, setVisitId] = useState<string>('');
  const [saving, setSaving] = useState(false);
  const [removeReason, setRemoveReason] = useState('');
  const [showRemove, setShowRemove] = useState(false);

  useEffect(() => {
    if (!photo) return;
    setMode(photo.protocol_key ? 'protocol' : (photo.label_text ? 'own' : 'protocol'));
    setProtocolKey(photo.protocol_key);
    setOwnLabel(photo.protocol_key ? '' : photo.label_text || '');
    setView(photo.view || '');
    setTab(photo.tab);
    setIsKey(!!photo.is_key);
    setDate(photo.captured_at ? String(photo.captured_at).slice(0, 10) : '');
    setVisitId(photo.recall_visit_id || '');
    setShowRemove(false);
    setRemoveReason('');
  }, [photo?.id, visible]);

  if (!photo) return null;
  const currentTab = tabs.find((t) => t.key === tab) || tabs[0];
  const labels = currentTab?.labels || [];
  const suggested = photo.suggested_key ? labels.find((l) => l.key === photo.suggested_key) : null;

  const save = async () => {
    if (!canEdit) return onClose();
    setSaving(true);
    try {
      const body: Record<string, any> = {};
      if (tab !== photo.tab) body.tab = tab;
      if (mode === 'protocol') {
        body.protocol_key = protocolKey || '';
      } else {
        body.protocol_key = '';
        body.label_text = ownLabel.trim();
        if (view) body.view = view;
      }
      body.is_key = isKey;
      if (date && date !== String(photo.captured_at || '').slice(0, 10)) body.captured_at = `${date}T12:00:00Z`;
      if (photo.phase === 5 && visitId && visitId !== photo.recall_visit_id) body.recall_visit_id = visitId;
      const updated = await photoApi.patch(procedureId, photo.id, body);
      onSaved(updated);
    } catch (e: any) {
      notify('Could not save', e?.response?.data?.detail || 'Try again');
    } finally {
      setSaving(false);
    }
  };

  const doRemove = async () => {
    if (removeReason.trim().length < 2) return notify('Reason required', 'Say briefly why this photograph is being removed.');
    setSaving(true);
    try {
      await photoApi.remove(procedureId, photo.id, removeReason.trim());
      onRemoved(photo.id);
    } catch (e: any) {
      notify('Could not remove', e?.response?.data?.detail || 'Try again');
    } finally {
      setSaving(false);
    }
  };

  const allowedViews = currentTab?.allowed_views || [];

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
<ToastHost />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.backdrop}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Dismiss" style={{ flex: 1 }} onPress={onClose} activeOpacity={1} />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 12 }]} testID="photo-label-sheet">
          <View style={styles.handle} />
          <View style={styles.headRow}>
            <Text style={styles.title}>{queueInfo ? `Label photo ${queueInfo.index} of ${queueInfo.total}` : 'Photograph details'}</Text>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={styles.closeBtn} testID="label-sheet-close"><Ionicons name="close" size={22} color={THEME.colors.textSecondary} /></TouchableOpacity>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <TouchableOpacity accessibilityRole="button" style={styles.previewRow} onPress={() => onOpenViewer(photo)} testID="label-sheet-open-viewer">
              <Image source={{ uri: photoFileUrl(photo, procedureId, 'thumb', token, editSignature(photo)) }} style={styles.preview} resizeMode="cover" />
              <View style={{ flex: 1 }}>
                <Text style={styles.previewLabel} numberOfLines={2}>{photo.label_text || 'Add a label'}</Text>
                <Text style={styles.previewMeta}>{fmtDate(photo.captured_at)}{photo.view ? ` · ${views[photo.view] || photo.view}` : ''}</Text>
                <Text style={styles.previewLink}>Open viewer · rotate, mirror{photo.tab === 'eo' ? ', mask eyes' : ''}</Text>
              </View>
              <Ionicons name="expand-outline" size={20} color={THEME.colors.primary} />
            </TouchableOpacity>

            {suggested && canEdit && (
              <TouchableOpacity accessibilityRole="button" style={styles.suggestChip} onPress={() => { setMode('protocol'); setProtocolKey(suggested.key); }} testID="label-sheet-suggestion">
                <Ionicons name="sparkles-outline" size={14} color={THEME.colors.purple} />
                <Text style={styles.suggestText}>Suggested: {suggested.label} — tap to use</Text>
              </TouchableOpacity>
            )}

            <Text style={styles.sectionLabel}>Label</Text>
            <View style={styles.modeRow}>
              {(['protocol', 'own'] as const).map((m) => (
                <TouchableOpacity accessibilityRole="button" key={m} style={[styles.modeBtn, mode === m && styles.modeBtnActive]} onPress={() => canEdit && setMode(m)} testID={`label-mode-${m}`}>
                  <Text style={[styles.modeText, mode === m && styles.modeTextActive]}>{m === 'protocol' ? 'Pick from protocol' : 'Type my own label'}</Text>
                </TouchableOpacity>
              ))}
            </View>
            {mode === 'protocol' ? (
              <View>
                {labels.length === 0 && <Text style={styles.empty}>No protocol labels for this tab in Phase {photo.phase}.</Text>}
                {labels.map((l, i) => {
                  const active = protocolKey === l.key;
                  return (
                    <TouchableOpacity accessibilityRole="radio" accessibilityState={{ checked: !!(active) }} key={l.key} style={[styles.labelRow, active && styles.labelRowActive]} onPress={() => canEdit && setProtocolKey(active ? null : l.key)} testID={`label-option-${l.key}`}>
                      <Text style={styles.labelNum}>{i + 1}.</Text>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.labelText, active && { color: THEME.colors.primaryDark }]}>{l.label}{l.required ? ' *' : ''}</Text>
                        {!!l.capture_hint && <Text style={styles.labelHint}>{l.capture_hint}</Text>}
                      </View>
                      <Ionicons name={active ? 'radio-button-on' : 'radio-button-off'} size={20} color={active ? THEME.colors.primaryDark : THEME.colors.iconMuted} />
                    </TouchableOpacity>
                  );
                })}
              </View>
            ) : (
              <View>
                <TextInput value={ownLabel} onChangeText={setOwnLabel} placeholder="e.g. Soft-tissue thickness gauge" placeholderTextColor={THEME.colors.placeholder} style={styles.input} maxLength={80} editable={canEdit} testID="own-label-input" />
                <Text style={styles.sectionLabel}>What does it show?</Text>
                <View style={styles.chipWrap}>
                  {allowedViews.map((v) => (
                    <TouchableOpacity accessibilityRole="button" key={v} style={[styles.chip, view === v && styles.chipActive]} onPress={() => canEdit && setView(v)} testID={`view-chip-${v}`}>
                      <Text style={[styles.chipText, view === v && styles.chipTextActive]}>{views[v] || v}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            )}

            <Text style={styles.sectionLabel}>Tab</Text>
            <View style={styles.chipWrap}>
              {tabs.map((t) => (
                <TouchableOpacity accessibilityRole="button" key={t.key} style={[styles.chip, tab === t.key && styles.chipActive]} onPress={() => { if (!canEdit) return; setTab(t.key); if (t.key !== photo.tab) { setProtocolKey(null); setView(''); setIsKey(false); } else { setIsKey(!!photo.is_key); } }} testID={`move-tab-${t.key}`}>
                  <Text style={[styles.chipText, tab === t.key && styles.chipTextActive]}>{t.name}</Text>
                </TouchableOpacity>
              ))}
            </View>
            {tab !== photo.tab && <Text style={styles.warn}>Moving tabs clears the protocol label and the key-photo mark.</Text>}

            {photo.phase === 5 && recallVisits.length > 0 && (
              <View>
                <Text style={styles.sectionLabel}>Recall visit</Text>
                <View style={styles.chipWrap}>
                  {recallVisits.map((v) => (
                    <TouchableOpacity accessibilityRole="button" key={v.id} style={[styles.chip, visitId === v.id && styles.chipActive]} onPress={() => canEdit && setVisitId(v.id)}>
                      <Text style={[styles.chipText, visitId === v.id && styles.chipTextActive]}>{v.label}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            )}

            <View style={styles.rowBetween}>
              <View style={{ flex: 1 }}>
                <Text style={styles.sectionLabel}>Key photo for this tab <Ionicons name="star" size={12} /></Text>
                <Text style={styles.hint}>Used by single-photo album layouts</Text>
              </View>
              <Switch value={isKey} onValueChange={setIsKey} disabled={!canEdit || tab !== photo.tab} testID="key-photo-switch" />
            </View>

            <Text style={styles.sectionLabel}>Date taken (YYYY-MM-DD)</Text>
            <TextInput accessibilityLabel="Date taken (YYYY-MM-DD)" value={date} onChangeText={setDate} placeholder="2026-04-06" placeholderTextColor={THEME.colors.placeholder} style={styles.input} maxLength={10} editable={canEdit} testID="captured-date-input" />

            {canEdit && (
              showRemove ? (
                <View style={styles.removeBox}>
                  <Text style={styles.removeTitle}>Why is this photograph being removed?</Text>
                  <TextInput accessibilityLabel="Why is this photograph being removed?" value={removeReason} onChangeText={setRemoveReason} placeholder="Reason (required)" placeholderTextColor={THEME.colors.placeholder} style={styles.input} maxLength={300} testID="remove-reason-input" />
                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    <TouchableOpacity accessibilityRole="button" style={[styles.secondaryBtn, { flex: 1 }]} onPress={() => setShowRemove(false)}><Text style={styles.secondaryText}>Keep it</Text></TouchableOpacity>
                    <TouchableOpacity accessibilityRole="button" style={[styles.dangerBtn, { flex: 1 }]} onPress={doRemove} disabled={saving} testID="remove-confirm-btn"><Text style={styles.dangerText}>Remove</Text></TouchableOpacity>
                  </View>
                </View>
              ) : (
                <TouchableOpacity accessibilityRole="button" style={styles.removeLink} onPress={() => setShowRemove(true)} testID="remove-photo-link">
                  <Ionicons name="trash-outline" size={16} color={THEME.colors.danger} />
                  <Text style={styles.removeLinkText}>Remove photograph</Text>
                </TouchableOpacity>
              )
            )}
          </ScrollView>
          {canEdit && (
            <TouchableOpacity accessibilityRole="button" style={[styles.primaryBtn, saving && { opacity: 0.6 }]} onPress={save} disabled={saving} testID="label-sheet-save">
              <Text style={styles.primaryText}>{saving ? 'Saving…' : queueInfo && queueInfo.index < queueInfo.total ? 'Save & next' : 'Save'}</Text>
            </TouchableOpacity>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: THEME.colors.surface, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingHorizontal: 16, paddingTop: 8, maxHeight: '88%' },
  handle: { width: 40, height: 4, borderRadius: 2, backgroundColor: THEME.colors.borderStrong, alignSelf: 'center', marginBottom: 8 },
  headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  title: { fontSize: 17, fontWeight: '700', color: THEME.colors.text },
  closeBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  previewRow: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: THEME.colors.surfaceSubtle, borderRadius: 12, padding: 10, marginBottom: 10 },
  preview: { width: 72, height: 72, borderRadius: 8, backgroundColor: THEME.colors.surfaceMuted },
  previewLabel: { fontSize: 14, fontWeight: '700', color: THEME.colors.text },
  previewMeta: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 2 },
  previewLink: { fontSize: 12, color: THEME.colors.primary, marginTop: 4, fontWeight: '600' },
  suggestChip: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: THEME.colors.purpleLight, borderRadius: 8, padding: 10, marginBottom: 8 },
  suggestText: { fontSize: 12, color: THEME.colors.purple, fontWeight: '600', flex: 1 },
  sectionLabel: { fontSize: 12, fontWeight: '700', color: THEME.colors.textSecondary, marginTop: 12, marginBottom: 6, letterSpacing: 0.3 },
  hint: { fontSize: 12, color: THEME.colors.textMuted },
  modeRow: { flexDirection: 'row', backgroundColor: THEME.colors.surfaceMuted, borderRadius: 10, padding: 3, marginBottom: 8 },
  modeBtn: { flex: 1, paddingVertical: 10, alignItems: 'center', borderRadius: 8, minHeight: 44, justifyContent: 'center' },
  modeBtnActive: { backgroundColor: THEME.colors.surface },
  modeText: { fontSize: 13, fontWeight: '600', color: THEME.colors.textMuted },
  modeTextActive: { color: THEME.colors.primaryDark },
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, paddingHorizontal: 10, borderRadius: 10, minHeight: 48 },
  labelRowActive: { backgroundColor: THEME.colors.primaryLight },
  labelNum: { width: 22, fontSize: 13, color: THEME.colors.textMuted, fontWeight: '700' },
  labelText: { fontSize: 14, color: THEME.colors.text, fontWeight: '600' },
  labelHint: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 2 },
  empty: { fontSize: 12, color: THEME.colors.textMuted, fontStyle: 'italic', paddingVertical: 8 },
  input: { borderWidth: 1, borderColor: THEME.colors.borderStrong, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, color: THEME.colors.text, minHeight: 44 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16, backgroundColor: THEME.colors.background, minHeight: 36, justifyContent: 'center' },
  chipActive: { backgroundColor: THEME.colors.primaryDark },
  chipText: { fontSize: 12, color: THEME.colors.textSecondary, fontWeight: '600' },
  chipTextActive: { color: THEME.colors.textInverse },
  warn: { fontSize: 12, color: THEME.colors.warning, marginTop: 6 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  removeLink: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 14, minHeight: 44 },
  removeLinkText: { color: THEME.colors.danger, fontWeight: '600', fontSize: 13 },
  removeBox: { backgroundColor: THEME.colors.dangerLight, borderRadius: 10, padding: 12, marginTop: 14, gap: 10 },
  removeTitle: { fontSize: 13, fontWeight: '700', color: THEME.colors.dangerDark },
  primaryBtn: { backgroundColor: THEME.colors.primaryDark, borderRadius: 12, paddingVertical: 14, alignItems: 'center', marginTop: 8, minHeight: 48 },
  primaryText: { color: THEME.colors.textInverse, fontWeight: '700', fontSize: 15 },
  secondaryBtn: { borderWidth: 1, borderColor: THEME.colors.borderStrong, borderRadius: 10, paddingVertical: 12, alignItems: 'center', minHeight: 44 },
  secondaryText: { color: THEME.colors.textSecondary, fontWeight: '600' },
  dangerBtn: { backgroundColor: THEME.colors.danger, borderRadius: 10, paddingVertical: 12, alignItems: 'center', minHeight: 44 },
  dangerText: { color: THEME.colors.textInverse, fontWeight: '700' },
});
