import { term } from '@/utils/clinic';
import { THEME } from '@/constants/theme';
import React, { useState } from 'react';
import { Modal, View, Text, StyleSheet, Switch, ActivityIndicator, Pressable } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { Ionicons } from '@expo/vector-icons';
import api from '../utils/api';
import ToastHost from './ToastHost';

interface Props {
  visible: boolean;
  onClose: () => void;
  procedureId: string;
  patientName?: string;
  onShared: (threadId: string) => void;
}

export default function ShareToForumModal({ visible, onClose, procedureId, patientName, onShared }: Props) {
  const [consent, setConsent] = useState(false);
  const [anonymous, setAnonymous] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reset = () => { setConsent(false); setAnonymous(false); setError(null); };

  const submit = async () => {
    setError(null);
    if (!consent) { setError('Please confirm patient consent before sharing.'); return; }
    setBusy(true);
    try {
      const res = await api.post('/forum/threads', {
        procedure_id: procedureId,
        consent_acknowledged: true,
        anonymous,
      });
      const tid = res.data?.thread?.id;
      if (tid) {
        reset();
        onShared(tid);
      }
    } catch (e: any) {
      setError(e?.response?.data?.detail || e?.message || 'Failed to share case.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
<ToastHost />
      <Pressable accessible={false} style={s.overlay} onPress={onClose}>
        <Pressable accessible={false} style={s.card} onPress={(e) => e.stopPropagation()}>
          <View style={s.headerRow}>
            <Ionicons name="chatbubbles" size={22} color={THEME.colors.primary} />
            <Text style={s.title}>Share to Discussion Forum</Text>
          </View>
          <Text style={s.subtitle}>{patientName || 'Case'}</Text>

          <View style={s.consentBlock}>
            <TouchableOpacity accessibilityRole="button" style={s.checkRow} onPress={() => setConsent(!consent)} data-testid="forum-consent-toggle">
              <View style={[s.check, consent && s.checkOn]}>
                {consent && <Ionicons name="checkmark" size={16} color={THEME.colors.textInverse} />}
              </View>
              <Text style={s.consentText}>
                I confirm that I have the patient's consent to share this de-identified case for educational discussion.
              </Text>
            </TouchableOpacity>
          </View>

          <View style={s.anonRow}>
            <View style={{ flex: 1 }}>
              <Text style={s.anonLabel}>Share Anonymously</Text>
              <Text style={s.anonHelp}>{term("Patient name shows as initials. Your name is hidden from students.")}</Text>
            </View>
            <Switch value={anonymous} onValueChange={setAnonymous} trackColor={{ false: THEME.colors.borderStrong, true: THEME.colors.primaryMuted }} thumbColor={anonymous ? THEME.colors.primary : THEME.colors.surfaceMuted} data-testid="forum-anonymous-toggle" />
          </View>

          {error && <Text style={s.error}>{error}</Text>}

          <View style={s.actionsRow}>
            <TouchableOpacity accessibilityRole="button" style={s.cancelBtn} onPress={onClose} disabled={busy}>
              <Text style={s.cancelTxt}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" style={[s.submitBtn, (!consent || busy) && { opacity: 0.5 }]} onPress={submit} disabled={!consent || busy} data-testid="forum-share-submit-btn">
              {busy ? <ActivityIndicator size="small" color={THEME.colors.textInverse} /> : <Text style={s.submitTxt}>Share Case</Text>}
            </TouchableOpacity>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const s = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'center', alignItems: 'center', padding: 20 },
  card: { backgroundColor: THEME.colors.surface, borderRadius: 14, padding: 20, width: '100%', maxWidth: 460 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 },
  title: { fontSize: 18, fontWeight: '700', color: THEME.colors.textBody },
  subtitle: { fontSize: 13, color: THEME.colors.textMuted, marginBottom: 16 },
  consentBlock: { backgroundColor: THEME.colors.goldLight, borderRadius: 10, padding: 12, borderWidth: 1, borderColor: THEME.colors.goldBorder, marginBottom: 14 },
  checkRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  check: { width: 22, height: 22, borderRadius: 5, borderWidth: 2, borderColor: THEME.colors.warningBorder, marginTop: 2, alignItems: 'center', justifyContent: 'center', backgroundColor: THEME.colors.surface },
  checkOn: { backgroundColor: THEME.colors.warning, borderColor: THEME.colors.warningBorder },
  consentText: { flex: 1, fontSize: 13, color: THEME.colors.brown, lineHeight: 18 },
  anonRow: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: THEME.colors.background, borderRadius: 10, padding: 12, marginBottom: 16 },
  anonLabel: { fontSize: 14, fontWeight: '600', color: THEME.colors.textBody },
  anonHelp: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 2 },
  error: { fontSize: 13, color: THEME.colors.danger, backgroundColor: THEME.colors.dangerLight, padding: 8, borderRadius: 6, marginBottom: 12 },
  actionsRow: { flexDirection: 'row', gap: 10 },
  cancelBtn: { flex: 1, paddingVertical: 12, borderRadius: 8, borderWidth: 1, borderColor: THEME.colors.borderStrong, alignItems: 'center' },
  cancelTxt: { fontSize: 14, fontWeight: '600', color: THEME.colors.textSecondary },
  submitBtn: { flex: 1.4, paddingVertical: 12, borderRadius: 8, backgroundColor: THEME.colors.primary, alignItems: 'center' },
  submitTxt: { fontSize: 14, fontWeight: '700', color: THEME.colors.textInverse },
});
