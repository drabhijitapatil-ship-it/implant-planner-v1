import { THEME } from '@/constants/theme';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, TextInput, ActivityIndicator, Alert, Image, Platform, KeyboardAvoidingView, Modal, Pressable } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import ScrollView from '@/components/KeyboardAwareScrollView';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams, useFocusEffect } from 'expo-router';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import { useAuth } from '../../../contexts/AuthContext';
import api, { getToken } from '../../../utils/api';
import { BACKEND_URL } from '../../../utils/config';
import { safeDocumentPick, safeLaunchCamera, safeLaunchLibrary } from '../../../utils/safePicker';
import { showUploadPicker } from '../../../utils/uploadPicker';
import CenteredHeader from '../../../components/CenteredHeader';
import { notify } from '../../../utils/toast';

interface Message {
  id: string; author_id: string; author_name: string; author_role: string;
  body: string; attachments: any[]; created_at: string; deleted_at?: string;
  reactions_summary: Record<string, number>; reactions_mine: Record<string, boolean>;
  system?: boolean;
}
interface Group { id: string; name: string; kind: string; description?: string; members: string[]; admins: string[]; is_admin?: boolean; locked?: boolean; member_details?: any[]; typing_users?: { user_id: string; name: string }[]; }

const REACTIONS: { k: string; i: keyof typeof Ionicons.glyphMap; c: string; label: string }[] = [
  { k: 'thumbs', i: 'thumbs-up', c: THEME.colors.primary, label: 'Thumbs up' },
  { k: 'heart', i: 'heart', c: THEME.colors.danger, label: 'Heart' },
  { k: 'think', i: 'bulb', c: THEME.colors.warning, label: 'Think' },
  { k: 'check', i: 'checkmark-circle', c: THEME.colors.success, label: 'Verified' },
];

async function signedUrl(url: string) { const t = await getToken('access_token'); return `${BACKEND_URL}${url}${t ? `?token=${t}` : ''}`; }

export default function ChatRoomScreen() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const { user } = useAuth();
  const [group, setGroup] = useState<Group | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const [composer, setComposer] = useState('');
  const [attachments, setAttachments] = useState<any[]>([]);
  const [sending, setSending] = useState(false);
  const [attaching, setAttaching] = useState(false);
  const pickingInProgressRef = useRef(false);
  const [previewUrls, setPreviewUrls] = useState<Record<string, string>>({});
  const scrollRef = useRef<ScrollView | null>(null);
  const prevCountRef = useRef(0);
  const lastTypingSentRef = useRef<number>(0);

  const load = useCallback(async () => {
    if (!groupId) return;
    try {
      const [g, m] = await Promise.all([api.get(`/chat/groups/${groupId}`), api.get(`/chat/groups/${groupId}/messages`, { params: { limit: 100 } })]);
      setGroup(g.data);
      setMessages(m.data?.items || []);
    } catch (e: any) {
      console.error('[chat] load failed', e);
    } finally { setLoading(false); }
  }, [groupId]);

  useFocusEffect(useCallback(() => { load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, [load]));

  // Mark this group as read on mount + whenever messages change — clears the
  // unread badge on the group list next time it re-fetches.
  useEffect(() => {
    if (!groupId || loading) return;
    api.post(`/chat/groups/${groupId}/mark-read`).catch(() => {});
  }, [groupId, loading, messages.length]);

  // Debounced typing ping: fires at most every 3 s while user has non-empty
  // composer text. The server entry auto-expires after 5 s so it naturally
  // clears when the user stops typing.
  const onComposerChange = (text: string) => {
    setComposer(text);
    if (!groupId || !text.trim()) return;
    const now = Date.now();
    if (now - lastTypingSentRef.current < 3000) return;
    lastTypingSentRef.current = now;
    api.post(`/chat/groups/${groupId}/typing`).catch(() => {});
  };

  useEffect(() => {
    if (messages.length > prevCountRef.current) setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
    prevCountRef.current = messages.length;
  }, [messages.length]);

  useEffect(() => {
    (async () => {
      const urls: Record<string, string> = {};
      for (const m of messages) for (const a of m.attachments || []) if (!urls[a.url]) urls[a.url] = await signedUrl(a.url);
      setPreviewUrls(urls);
    })();
  }, [messages]);

  const compressImg = async (uri: string) => {
    try { const r = await ImageManipulator.manipulateAsync(uri, [{ resize: { width: 1600 } }], { compress: 0.8, format: ImageManipulator.SaveFormat.JPEG }); return r.uri; } catch { return uri; }
  };

  const upload = async (uri: string, name: string, mime: string, size?: number) => {
    if ((size || 0) > 10 * 1024 * 1024) { notify('Too large', 'Max 10 MB.'); return; }
    const form = new FormData();
    if (Platform.OS === 'web') { const blob = await fetch(uri).then(r => r.blob()); form.append('file', blob, name); }
    else form.append('file', { uri, name, type: mime } as any);
    const up = await api.post('/chat/upload', form, { headers: { 'Content-Type': 'multipart/form-data' } });
    setAttachments(prev => [...prev, up.data]);
  };

  const pickAttachment = async () => {
    if (pickingInProgressRef.current) return;
    pickingInProgressRef.current = true;
    try {
      const picked = await showUploadPicker(['application/pdf', 'image/*']);
      if (!picked) return;
      setAttaching(true);
      const isImg = (picked.type || '').startsWith('image/');
      const uri = isImg ? await compressImg(picked.uri) : picked.uri;
      await upload(uri, picked.name, isImg ? 'image/jpeg' : (picked.type || 'application/octet-stream'));
    } catch (e: any) {
      console.error('[chat] attach upload failed:', e);
      notify('Attach failed', e?.response?.data?.detail || e?.message || 'Unknown error');
    } finally {
      setAttaching(false);
      pickingInProgressRef.current = false;
    }
  };

  const send = async () => {
    const body = composer.trim();
    if (!body && attachments.length === 0) return;
    setSending(true);
    try {
      await api.post(`/chat/groups/${groupId}/messages`, { body: body || ' ', attachments });
      setComposer(''); setAttachments([]); await load();
    } catch (e: any) { notify('Send failed', e?.response?.data?.detail || e?.message); } finally { setSending(false); }
  };

  const toggleReaction = async (mid: string, reaction: string) => {
    try {
      const r = await api.post(`/chat/messages/${mid}/reactions`, { reaction });
      setMessages(prev => prev.map(m => m.id === mid ? { ...m, reactions_summary: r.data.reactions_summary, reactions_mine: r.data.reactions_mine } : m));
    } catch {}
  };

  const leaveGroup = () => {
    if (group?.locked) { notify('Cannot leave', 'You cannot leave this group.'); return; }
    Alert.alert('Leave group?', 'You will need to be re-added to return.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Leave', style: 'destructive', onPress: async () => {
        try { await api.delete(`/chat/groups/${groupId}/members/${user?.id}`); router.back(); }
        catch (e: any) { notify('Failed', e?.response?.data?.detail); }
      }},
    ]);
  };

  if (loading) return <SafeAreaView style={s.screen}><ActivityIndicator size="large" color={THEME.colors.primary} style={{ marginTop: 40 }} /></SafeAreaView>;
  if (!group) return <SafeAreaView style={s.screen}><View style={s.empty}><Text>Group not found</Text></View></SafeAreaView>;

  return (
    <SafeAreaView style={s.screen} edges={['top', 'bottom']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <CenteredHeader
          title={group.name}
          subtitle={`${(group.members || []).length} members${group.locked ? ' • locked' : ''}`}
          fallback="/forum/chat"
          rightAction={!group.locked ? (
            <TouchableOpacity accessibilityRole="button" onPress={leaveGroup} hitSlop={{top:12,bottom:12,left:12,right:12}} testID="leave-group-btn" accessibilityLabel="Leave group" /* @ts-ignore */ data-testid="leave-group-btn">
              <Ionicons name="exit-outline" size={22} color={THEME.colors.danger} />
            </TouchableOpacity>
          ) : undefined}
        />

        <View style={s.phiBanner}>
          <Ionicons name="shield-checkmark" size={14} color={THEME.colors.success} />
          <Text style={s.phiTxt}>Do not share patient PII. Use initials only for HIPAA compliance.</Text>
        </View>

        <ScrollView ref={scrollRef} style={{ flex: 1 }} contentContainerStyle={{ padding: 12 }}>
          {messages.length === 0 ? <Text style={s.noMsg}>No messages yet. Say hi.</Text> :
            messages.map(m => {
              if (m.system) return <Text key={m.id} style={s.systemMsg}>{m.body}</Text>;
              const mine = m.author_id === user?.id;
              return (
                <View key={m.id} style={[s.msgRow, mine && { alignItems: 'flex-end' }]}>
                  {!mine && <Text style={s.msgAuthor}>{m.author_name}</Text>}
                  <View style={[s.bubble, mine ? s.bubbleMine : s.bubbleOther]}>
                    <Text style={[s.msgBody, mine && { color: THEME.colors.textInverse }, m.deleted_at && s.deleted]}>{m.body}</Text>
                    {(m.attachments || []).map((a, i) => (
                      <View key={i} style={{ marginTop: 6 }}>
                        {a.type === 'image' ? (
                          <Image source={{ uri: previewUrls[a.url] || '' }} style={s.attachImg} resizeMode="cover" />
                        ) : (
                          <TouchableOpacity accessibilityRole="button" style={s.pdfChip} onPress={() => Platform.OS === 'web' && previewUrls[a.url] && window.open(previewUrls[a.url], '_blank')}>
                            <Ionicons name="document" size={18} color={THEME.colors.danger} />
                            <Text style={s.pdfChipTxt} numberOfLines={1}>{a.filename}</Text>
                          </TouchableOpacity>
                        )}
                      </View>
                    ))}
                    <Text style={[s.msgTime, mine && { color: 'rgba(255,255,255,0.7)' }]}>{new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</Text>
                  </View>
                  <View style={s.rxRow}>
                    {REACTIONS.map(r => {
                      const c = m.reactions_summary[r.k] || 0;
                      const mineR = !!m.reactions_mine[r.k];
                      return (
                        <TouchableOpacity accessibilityRole="button" key={r.k} accessibilityLabel={`${r.label}${c > 0 ? `, ${c}` : ""}`} accessibilityState={{ selected: mineR }} onPress={() => toggleReaction(m.id, r.k)} style={[s.rxChip, mineR && s.rxChipOn]}>
                          <Ionicons name={r.i} size={15} color={r.c} />
                          {c > 0 && <Text style={[s.rxCount, mineR && { color: THEME.colors.primary }]}>{c}</Text>}
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              );
            })
          }
        </ScrollView>

        <View style={s.composer}>
          {(group.typing_users || []).length > 0 && (
            <View style={s.typingRow} testID="chat-typing-indicator" /* @ts-ignore */ data-testid="chat-typing-indicator">
              <View style={s.typingDots}>
                <View style={[s.typingDot, { opacity: 0.4 }]} />
                <View style={[s.typingDot, { opacity: 0.7 }]} />
                <View style={s.typingDot} />
              </View>
              <Text style={s.typingTxt} numberOfLines={1}>
                {(group.typing_users || []).length === 1
                  ? `${(group.typing_users || [])[0].name} is typing…`
                  : `${(group.typing_users || []).length} people are typing…`}
              </Text>
            </View>
          )}
          {(attachments.length > 0 || attaching) && (
            <View style={s.attRow}>
              {attachments.map((a, i) => (
                <View key={i} style={s.attChip}>
                  <Ionicons name={a.type === 'pdf' ? 'document' : 'image'} size={12} color={THEME.colors.primary} />
                  <Text style={s.attChipTxt} numberOfLines={1}>{a.filename}</Text>
                  <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close" onPress={() => setAttachments(p => p.filter((_, ii) => ii !== i))}><Ionicons name="close" size={14} color={THEME.colors.iconMuted} /></TouchableOpacity>
                </View>
              ))}
              {attaching && <View style={[s.attChip, { backgroundColor: THEME.colors.goldLight }]}><ActivityIndicator size="small" color={THEME.colors.warning} /><Text style={[s.attChipTxt, { color: THEME.colors.warning }]}>Attaching…</Text></View>}
            </View>
          )}
          <View style={s.composerRow}>
            <TouchableOpacity accessibilityRole="button" onPress={pickAttachment} disabled={attaching} style={[s.iconBtn, attaching && { opacity: 0.4 }]} testID="chat-attach-btn" accessibilityLabel="Attach file" /* @ts-ignore */ data-testid="chat-attach-btn"><Ionicons name="attach" size={24} color={THEME.colors.primary} /></TouchableOpacity>
            <TextInput style={s.input} placeholder="Type a message..." value={composer} onChangeText={onComposerChange} multiline testID="chat-input" accessibilityLabel="Message" /* @ts-ignore */ data-testid="chat-input" />
            <TouchableOpacity accessibilityRole="button" onPress={send} disabled={sending || (!composer.trim() && attachments.length === 0)} style={[s.sendBtn, (sending || (!composer.trim() && attachments.length === 0)) && { opacity: 0.4 }]} testID="chat-send-btn" accessibilityLabel="Send message" /* @ts-ignore */ data-testid="chat-send-btn">
              {sending ? <ActivityIndicator size="small" color={THEME.colors.textInverse} /> : <Ionicons name="send" size={18} color={THEME.colors.textInverse} />}
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>

      {/* Attach picker is now provided globally by <AttachPickerModalRoot />
          in app/_layout.tsx. pickAttachment() above awaits showUploadPicker()
          and processes the returned file directly. */}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: THEME.colors.background },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, backgroundColor: THEME.colors.surface, borderBottomWidth: 1, borderBottomColor: THEME.colors.borderLight },
  headerName: { fontSize: 16, fontWeight: '700', color: THEME.colors.textBody },
  headerSub: { fontSize: 12, color: THEME.colors.textMuted },
  phiBanner: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: THEME.colors.successLight, paddingHorizontal: 12, paddingVertical: 6 },
  phiTxt: { fontSize: 12, color: THEME.colors.success, flex: 1 },
  noMsg: { textAlign: 'center', color: THEME.colors.textMuted, marginTop: 40 },
  systemMsg: { textAlign: 'center', fontSize: 12, color: THEME.colors.textMuted, fontStyle: 'italic', marginVertical: 6 },
  msgRow: { marginBottom: 8, alignItems: 'flex-start' },
  msgAuthor: { fontSize: 12, color: THEME.colors.textMuted, marginBottom: 2, marginLeft: 6 },
  bubble: { padding: 10, borderRadius: 12, maxWidth: '80%' },
  bubbleMine: { backgroundColor: THEME.colors.primary, borderBottomRightRadius: 2 },
  bubbleOther: { backgroundColor: THEME.colors.surface, borderBottomLeftRadius: 2, borderWidth: 1, borderColor: THEME.colors.borderLight },
  msgBody: { fontSize: 14, color: THEME.colors.textBody, lineHeight: 19 },
  deleted: { fontStyle: 'italic', color: THEME.colors.textMuted },
  msgTime: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 4 },
  attachImg: { width: 200, height: 160, borderRadius: 8, backgroundColor: THEME.colors.surfaceMuted },
  pdfChip: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: THEME.colors.dangerLight, paddingHorizontal: 8, paddingVertical: 5, borderRadius: 6 },
  pdfChipTxt: { fontSize: 11, color: THEME.colors.danger, fontWeight: '600', maxWidth: 160 },
  rxRow: { flexDirection: 'row', gap: 4, marginTop: 4, flexWrap: 'wrap' },
  rxChip: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 10, backgroundColor: THEME.colors.background },
  rxChipOn: { backgroundColor: THEME.colors.primaryLight },
  rxCount: { fontSize: 11, color: THEME.colors.textSecondary },
  composer: { backgroundColor: THEME.colors.surface, padding: 8, borderTopWidth: 1, borderTopColor: THEME.colors.borderLight },
  typingRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 6, paddingVertical: 4, marginBottom: 4 },
  typingDots: { flexDirection: 'row', gap: 3 },
  typingDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: THEME.colors.primary },
  typingTxt: { fontSize: 12, color: THEME.colors.textSecondary, fontStyle: 'italic', flex: 1 },
  attRow: { flexDirection: 'row', gap: 6, flexWrap: 'wrap', marginBottom: 6 },
  attChip: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: THEME.colors.primaryLight, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 10 },
  attChipTxt: { fontSize: 11, color: THEME.colors.primary, maxWidth: 120 },
  composerRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 6 },
  iconBtn: { padding: 6 },
  input: { flex: 1, maxHeight: 100, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: THEME.colors.background, borderRadius: 18, fontSize: 14, color: THEME.colors.textBody, outlineWidth: 0 as any },
  sendBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: THEME.colors.primary, alignItems: 'center', justifyContent: 'center' },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 40 },
  sheetOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: THEME.colors.surface, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 24, borderTopLeftRadius: 16, borderTopRightRadius: 16 },
  sheetTitle: { fontSize: 13, fontWeight: '700', color: THEME.colors.textMuted, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 12, paddingHorizontal: 4 },
  sheetOption: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14, paddingHorizontal: 6, borderBottomWidth: 1, borderBottomColor: THEME.colors.borderLight },
  sheetOptionTxt: { fontSize: 16, color: THEME.colors.textBody, fontWeight: '500' },
  sheetCancel: { paddingVertical: 14, alignItems: 'center', marginTop: 6 },
  sheetCancelTxt: { fontSize: 15, color: THEME.colors.textMuted, fontWeight: '600' },
});
