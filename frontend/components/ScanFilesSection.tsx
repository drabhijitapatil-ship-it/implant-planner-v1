import { term } from '@/utils/clinic';
import { THEME } from '@/constants/theme';
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, TextInput, Alert, ActivityIndicator, Modal, Linking, Platform } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import ScrollView from '@/components/KeyboardAwareScrollView';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import api from '../utils/api';
import { getToken } from '../utils/api';
import { useAuth } from '../contexts/AuthContext';
import { pickScanFiles, uploadScanFile, fmtBytes } from '../utils/scanUpload';
import { notify } from '../utils/toast';
import ToastHost from './ToastHost';

type Summary = { files: any[]; scan_portal_link: string; lab_share: any | null };

const EXT_ICON: Record<string, string> = { stl: 'cube-outline', ply: 'cube-outline', obj: 'cube-outline', zip: 'archive-outline', dcm: 'medical-outline', pdf: 'document-text-outline' };

/**
 * iter-Jun-2026: "Digital scan files" for the Lab Slip — attach STL/PLY/OBJ/ZIP
 * exports (chunked upload with progress), a scanner-portal link, and the secure
 * 30-day lab link (copy / revoke / Email lab). Used in Phase 4 Step 1 (when IOS
 * selected) and on the case-detail Lab Slip card.
 */
export default function ScanFilesSection({ procedureId, canEdit, compact = false, onChanged }: {
  procedureId: string; canEdit: boolean; compact?: boolean; onChanged?: () => void;
}) {
  const { user } = useAuth();
  const [data, setData] = useState<Summary | null>(null);
  const [uploads, setUploads] = useState<{ name: string; progress: number; error?: string }[]>([]);
  const [link, setLink] = useState('');
  const [editingLink, setEditingLink] = useState(false);
  const [savingLink, setSavingLink] = useState(false);
  const [labsOpen, setLabsOpen] = useState(false);
  const [labs, setLabs] = useState<any[]>([]);
  const [sending, setSending] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await api.get(`/procedures/${procedureId}/scan-files`);
      setData(r.data);
      setLink(r.data.scan_portal_link || '');
    } catch { /* not visible to this role */ }
  }, [procedureId]);
  useEffect(() => { load(); }, [load]);

  const attach = async () => {
    try {
      const picked = await pickScanFiles();
      if (!picked.length) return;
      for (const p of picked) {
        setUploads((u) => [...u, { name: p.name, progress: 0 }]);
        try {
          await uploadScanFile(procedureId, p, (frac) => setUploads((u) => u.map((x) => (x.name === p.name ? { ...x, progress: frac } : x))));
          setUploads((u) => u.filter((x) => x.name !== p.name));
        } catch (e: any) {
          const msg = e?.response?.data?.detail || e?.message || 'Upload failed';
          setUploads((u) => u.map((x) => (x.name === p.name ? { ...x, error: msg } : x)));
        }
      }
      await load();
      onChanged?.();
    } catch (e: any) {
      notify('Cannot attach', e?.message || 'Please try again.');
    }
  };

  const remove = (f: any) => {
    const go = async () => {
      try {
        const r = await api.delete(`/procedures/${procedureId}/scan-files/${f.file_id}`);
        setData(r.data); onChanged?.();
      } catch (e: any) { notify('Could not remove', e?.response?.data?.detail || 'Please try again.'); }
    };
    if (Platform.OS === 'web') { if ((globalThis as any).confirm?.(`Remove ${f.name}?`)) go(); return; }
    Alert.alert('Remove file', `Remove ${f.name} from this case?`, [{ text: 'Cancel', style: 'cancel' }, { text: 'Remove', style: 'destructive', onPress: go }]);
  };

  const openFile = async (f: any) => {
    const token = await getToken('access_token');
    const url = `${api.defaults.baseURL}/procedures/${procedureId}/scan-files/${f.file_id}/download?token=${token}`;
    Linking.openURL(url);
  };

  const saveLink = async () => {
    setSavingLink(true);
    try {
      const r = await api.put(`/procedures/${procedureId}/scan-link`, { url: link.trim() });
      setData(r.data); setEditingLink(false); onChanged?.();
    } catch (e: any) { notify('Invalid link', e?.response?.data?.detail || 'Please check the URL.'); }
    finally { setSavingLink(false); }
  };

  const createLink = async () => {
    setBusy(true);
    try { await api.post(`/procedures/${procedureId}/lab-share`); await load(); }
    catch (e: any) { notify('Could not create link', e?.response?.data?.detail || 'Please try again.'); }
    finally { setBusy(false); }
  };

  const revoke = async () => {
    setBusy(true);
    try { const r = await api.post(`/procedures/${procedureId}/lab-share/revoke`); setData(r.data); }
    finally { setBusy(false); }
  };

  const copy = async () => {
    if (!data?.lab_share?.url) return;
    await Clipboard.setStringAsync(data.lab_share.url);
    notify('Copied', 'Lab link copied to clipboard.');
  };

  const openLabs = async () => {
    try { const r = await api.get('/labs'); setLabs(r.data); setLabsOpen(true); }
    catch { notify('Lab directory unavailable'); }
  };

  const sendEmail = async (lab: any) => {
    setSending(lab.id);
    try {
      if (!data?.lab_share) await api.post(`/procedures/${procedureId}/lab-share`);
      await api.post(`/procedures/${procedureId}/lab-share/email`, { lab_id: lab.id });
      setLabsOpen(false); await load();
      notify('Email sent', `Lab slip link sent to ${lab.name} (${lab.email}).`);
    } catch (e: any) { notify('Email failed', e?.response?.data?.detail || 'Please try again.'); }
    finally { setSending(null); }
  };

  if (!data) return null;
  const files = data.files || [];
  const share = data.lab_share;
  const canShare = canEdit || user?.role === 'supervisor';

  return (
    <View style={[s.wrap, compact && { marginHorizontal: 0, marginTop: 10 }]} testID="scan-files-section">
      <View style={s.head}>
        <Ionicons name="cloud-upload-outline" size={18} color={THEME.colors.primary} />
        <Text style={s.title}>Digital scan files</Text>
        <Text style={s.count}>{files.length}</Text>
      </View>
      <Text style={s.hint}>STL · PLY · OBJ · ZIP · DCM · PDF — up to 500 MB each. Uploaded in chunks so large full-arch scans finish reliably.</Text>

      {files.map((f) => (
        <View key={f.file_id} style={s.fileRow} testID={`scan-file-${f.file_id}`}>
          <Ionicons name={(EXT_ICON[f.ext] || 'document-outline') as any} size={20} color={THEME.colors.textBody} />
          <TouchableOpacity accessibilityRole="button" style={{ flex: 1 }} onPress={() => openFile(f)}>
            <Text style={s.fileName} numberOfLines={1}>{f.name}</Text>
            <Text style={s.fileMeta}>{fmtBytes(f.size)} · {f.uploaded_by_name || ''} · {String(f.uploaded_at || '').slice(0, 10)}</Text>
          </TouchableOpacity>
          {canEdit ? (
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Delete" onPress={() => remove(f)} style={s.iconBtn} testID={`scan-file-remove-${f.file_id}`}>
              <Ionicons name="trash-outline" size={18} color={THEME.colors.danger} />
            </TouchableOpacity>
          ) : null}
        </View>
      ))}
      {uploads.map((u) => (
        <View key={u.name} style={s.fileRow} testID={`scan-upload-${u.name}`}>
          <ActivityIndicator size="small" color={THEME.colors.primary} />
          <View style={{ flex: 1 }}>
            <Text style={s.fileName} numberOfLines={1}>{u.name}</Text>
            {u.error ? <Text style={[s.fileMeta, { color: THEME.colors.danger }]}>{u.error}</Text> : (
              <View style={s.track}><View style={[s.fill, { width: `${Math.round(u.progress * 100)}%` }]} /></View>
            )}
          </View>
          {u.error ? <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close" onPress={() => setUploads((x) => x.filter((y) => y.name !== u.name))} style={s.iconBtn}><Ionicons name="close" size={18} color={THEME.colors.textMuted} /></TouchableOpacity> : <Text style={s.fileMeta}>{Math.round(u.progress * 100)}%</Text>}
        </View>
      ))}
      {canEdit ? (
        <TouchableOpacity accessibilityRole="button" style={s.attachBtn} onPress={attach} testID="scan-attach-btn">
          <Ionicons name="attach" size={18} color={THEME.colors.primary} />
          <Text style={s.attachTxt}>Attach scan files</Text>
        </TouchableOpacity>
      ) : null}

      {/* Portal link */}
      <View style={s.linkRow}>
        <Ionicons name="link-outline" size={18} color={THEME.colors.textBody} />
        {editingLink ? (
          <>
            <TextInput accessibilityLabel="Medit Link / 3Shape Communicate / iTero / Drive URL" style={s.linkInput} value={link} onChangeText={setLink} placeholder="Medit Link / 3Shape Communicate / iTero / Drive URL" placeholderTextColor={THEME.colors.placeholder} autoCapitalize="none" autoCorrect={false} testID="scan-link-input" />
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Save" onPress={saveLink} style={s.iconBtn} disabled={savingLink} testID="scan-link-save">{savingLink ? <ActivityIndicator size="small" /> : <Ionicons name="checkmark" size={20} color={THEME.colors.success} />}</TouchableOpacity>
          </>
        ) : (
          <>
            <TouchableOpacity accessibilityRole="button" style={{ flex: 1 }} onPress={() => data.scan_portal_link && Linking.openURL(data.scan_portal_link)} disabled={!data.scan_portal_link}>
              <Text style={[s.fileName, !data.scan_portal_link && { color: THEME.colors.textMuted, fontWeight: '400' }]} numberOfLines={1}>{data.scan_portal_link || 'No scanner portal link'}</Text>
            </TouchableOpacity>
            {canEdit ? <TouchableOpacity accessibilityRole="button" accessibilityLabel="Edit" onPress={() => setEditingLink(true)} style={s.iconBtn} testID="scan-link-edit"><Ionicons name="create-outline" size={18} color={THEME.colors.primary} /></TouchableOpacity> : null}
          </>
        )}
      </View>

      {/* Lab link */}
      {!compact && (
        <View style={s.shareBox} testID="lab-share-box">
          <View style={s.head}>
            <Ionicons name="qr-code-outline" size={18} color={THEME.colors.purple} />
            <Text style={[s.title, { color: THEME.colors.purple }]}>Secure lab link</Text>
          </View>
          {share ? (
            <>
              <Text style={s.shareUrl} numberOfLines={2} testID="lab-share-url">{share.url}</Text>
              <Text style={s.hint}>Valid until {String(share.expires_at).slice(0, 10)} · {share.downloads || 0} download(s) · slip {share.has_slip ? 'attached' : 'not attached yet — tap Generate Lab Slip'}</Text>
              {(share.emails_sent || []).length ? <Text style={s.hint}>Emailed to {share.emails_sent.map((e: any) => e.lab_name).join(', ')}</Text> : null}
              <View style={s.btnRow}>
                <TouchableOpacity accessibilityRole="button" style={s.smallBtn} onPress={copy} testID="lab-share-copy"><Ionicons name="copy-outline" size={15} color={THEME.colors.purple} /><Text style={s.smallTxt}>Copy</Text></TouchableOpacity>
                <TouchableOpacity accessibilityRole="button" style={s.smallBtn} onPress={() => Linking.openURL(share.url)} testID="lab-share-open"><Ionicons name="open-outline" size={15} color={THEME.colors.purple} /><Text style={s.smallTxt}>Preview</Text></TouchableOpacity>
                {canShare ? <TouchableOpacity accessibilityRole="button" style={[s.smallBtn, { backgroundColor: THEME.colors.purple }]} onPress={openLabs} testID="lab-email-btn"><Ionicons name="mail-outline" size={15} color={THEME.colors.textInverse} /><Text style={[s.smallTxt, { color: THEME.colors.textInverse }]}>Email lab</Text></TouchableOpacity> : null}
                {canEdit ? <TouchableOpacity accessibilityRole="button" style={[s.smallBtn, { backgroundColor: THEME.colors.dangerLight }]} onPress={revoke} disabled={busy} testID="lab-share-revoke"><Ionicons name="ban-outline" size={15} color={THEME.colors.danger} /><Text style={[s.smallTxt, { color: THEME.colors.danger }]}>Revoke</Text></TouchableOpacity> : null}
              </View>
            </>
          ) : (
            <>
              <Text style={s.hint}>Generating the Lab Slip creates a 30-day secure link + QR code so the lab can download the slip and scan files without logging in.</Text>
              {canShare ? (
                <View style={s.btnRow}>
                  <TouchableOpacity accessibilityRole="button" style={[s.smallBtn, { backgroundColor: THEME.colors.purple }]} onPress={createLink} disabled={busy} testID="lab-share-create">
                    {busy ? <ActivityIndicator size="small" color={THEME.colors.textInverse} /> : <Ionicons name="link" size={15} color={THEME.colors.textInverse} />}
                    <Text style={[s.smallTxt, { color: THEME.colors.textInverse }]}>Create lab link</Text>
                  </TouchableOpacity>
                </View>
              ) : null}
            </>
          )}
        </View>
      )}

      <Modal visible={labsOpen} transparent animationType="fade" onRequestClose={() => setLabsOpen(false)}>
<ToastHost />
        <View style={s.backdrop}>
          <View style={s.sheet}>
            <View style={s.head}>
              <Text style={s.title}>Email lab</Text>
              <View style={{ flex: 1 }} />
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close" onPress={() => setLabsOpen(false)} style={s.iconBtn}><Ionicons name="close" size={22} color={THEME.colors.textSecondary} /></TouchableOpacity>
            </View>
            <Text style={s.hint}>{term("The lab receives the secure link (slip + files). Labs are managed by the Implant In-Charge.")}</Text>
            <ScrollView style={{ maxHeight: 320 }}>
              {labs.length === 0 ? <Text style={[s.hint, { marginTop: 12 }]}>{term("No labs in the directory yet. Ask the Implant In-Charge to add one (Profile → Compliance → Lab directory).")}</Text> : labs.map((lab) => (
                <TouchableOpacity accessibilityRole="button" key={lab.id} style={s.labRow} onPress={() => sendEmail(lab)} disabled={!!sending} testID={`lab-pick-${lab.id}`}>
                  <Ionicons name="business-outline" size={20} color={THEME.colors.purple} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.fileName}>{lab.name}</Text>
                    <Text style={s.fileMeta}>{lab.email}{lab.contact_person ? ` · ${lab.contact_person}` : ''}</Text>
                  </View>
                  {sending === lab.id ? <ActivityIndicator size="small" color={THEME.colors.purple} /> : <Ionicons name="send-outline" size={18} color={THEME.colors.purple} />}
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { backgroundColor: THEME.colors.surfaceSubtle, borderRadius: 12, padding: 14, marginTop: 12, borderWidth: 1, borderColor: THEME.colors.border },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  title: { fontSize: 14, fontWeight: '700', color: THEME.colors.primary },
  count: { marginLeft: 'auto', fontSize: 12, fontWeight: '700', color: THEME.colors.primary, backgroundColor: THEME.colors.primaryLight, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10 },
  hint: { fontSize: 12, color: THEME.colors.textMuted, marginBottom: 8, lineHeight: 15 },
  fileRow: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: THEME.colors.surface, borderRadius: 10, padding: 10, marginBottom: 6, minHeight: 50, borderWidth: 1, borderColor: THEME.colors.borderLight },
  fileName: { fontSize: 13, fontWeight: '600', color: THEME.colors.text },
  fileMeta: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 2 },
  iconBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  track: { height: 6, backgroundColor: THEME.colors.primaryLight, borderRadius: 3, marginTop: 6, overflow: 'hidden' },
  fill: { height: 6, backgroundColor: THEME.colors.primary },
  attachBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 44, borderRadius: 10, borderWidth: 1.5, borderStyle: 'dashed', borderColor: THEME.colors.primary, backgroundColor: THEME.colors.surface },
  attachTxt: { fontSize: 14, fontWeight: '700', color: THEME.colors.primary },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10, backgroundColor: THEME.colors.surface, borderRadius: 10, paddingHorizontal: 10, minHeight: 46, borderWidth: 1, borderColor: THEME.colors.borderLight },
  linkInput: { flex: 1, fontSize: 13, color: THEME.colors.text, paddingVertical: 8 },
  shareBox: { marginTop: 12, backgroundColor: THEME.colors.purpleLight, borderRadius: 10, padding: 12, borderWidth: 1, borderColor: THEME.colors.purpleBorder },
  shareUrl: { fontSize: 12, color: THEME.colors.purple, marginBottom: 6 },
  btnRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  smallBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, minHeight: 36, borderRadius: 18, backgroundColor: THEME.colors.surface },
  smallTxt: { fontSize: 12, fontWeight: '700', color: THEME.colors.purple },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: THEME.colors.surface, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, paddingBottom: 32 },
  labRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: THEME.colors.borderLight, minHeight: 56 },
});
