import { term } from '@/utils/clinic';
import { THEME } from '@/constants/theme';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, TextInput, ActivityIndicator, Alert, Image, Platform, Modal, Pressable, KeyboardAvoidingView } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import ScrollView from '@/components/KeyboardAwareScrollView';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams, useFocusEffect } from 'expo-router';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import { useAuth } from '../../contexts/AuthContext';
import api, { getToken } from '../../utils/api';
import { BACKEND_URL } from '../../utils/config';
import { safeDocumentPick, safeLaunchCamera, safeLaunchLibrary } from '../../utils/safePicker';
import { showUploadPicker } from '../../utils/uploadPicker';
import CenteredHeader from '../../components/CenteredHeader';
import { notify } from '../../utils/toast';
import ToastHost from '../../components/ToastHost';

interface Thread {
  id: string;
  procedure_id: string;
  patient_name_display: string;
  shared_by_display?: string;
  shared_by_role?: string;
  shared_by_id?: string;
  shared_at?: string;
  status: 'open' | 'closed' | 'removed';
  close_reason?: string;
  close_note?: string;
  closed_by_name?: string;
  student_name?: string;
  supervisor_name?: string;
  implant_procedure_type?: string;
  case_status?: string;
  tags: string[];
  bookmarked?: boolean;
  watching?: boolean;
  anonymous: boolean;
  is_my_thread?: boolean;
  reply_count: number;
}

interface Post {
  id: string;
  author_id: string;
  author_name: string;
  author_role: string;
  body: string;
  attachments: { url: string; filename: string; type: string; size: number }[];
  created_at: string;
  edited_at?: string;
  deleted_at?: string;
  verified_by_id?: string;
  verified_by_name?: string;
  verified_at?: string;
  reactions_summary: Record<string, number>;
  reactions_mine: Record<string, boolean>;
  mentions: string[];
}

const REACTIONS: { key: string; icon: keyof typeof Ionicons.glyphMap; color: string; label: string }[] = [
  { key: 'thumbs', icon: 'thumbs-up', color: THEME.colors.primary, label: 'thumbs-up' },
  { key: 'heart', icon: 'heart', color: THEME.colors.danger, label: 'heart' },
  { key: 'think', icon: 'bulb', color: THEME.colors.warning, label: 'think' },
  { key: 'check', icon: 'checkmark-circle', color: THEME.colors.success, label: 'verified' },
];

const CLOSE_REASONS = [
  { key: 'resolved', label: 'Resolved — answer verified' },
  { key: 'off_topic', label: 'Off-topic' },
  { key: 'privacy', label: 'Patient privacy concern' },
  { key: 'other', label: 'Other' },
];

async function getForumFileUrl(url: string): Promise<string> {
  const token = await getToken('access_token');
  // url is like /api/uploads/forum/<filename>
  return `${BACKEND_URL}${url}${token ? `?token=${token}` : ''}`;
}

export default function ForumThreadScreen() {
  const { threadId } = useLocalSearchParams<{ threadId: string }>();
  const { user } = useAuth();
  const [thread, setThread] = useState<Thread | null>(null);
  const [procedure, setProcedure] = useState<any>(null);
  const [posts, setPosts] = useState<Post[]>([]);
  const [canModerate, setCanModerate] = useState(false);
  const [canRemove, setCanRemove] = useState(false);
  const [canVerify, setCanVerify] = useState(false);
  const [loading, setLoading] = useState(true);
  const [composer, setComposer] = useState('');
  const [attachments, setAttachments] = useState<{ url: string; filename: string; type: string; size: number }[]>([]);
  const [sending, setSending] = useState(false);
  const [showClose, setShowClose] = useState(false);
  const [closeReason, setCloseReason] = useState('resolved');
  const [closeNote, setCloseNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [attachPreviewUrls, setAttachPreviewUrls] = useState<Record<string, string>>({});
  const [attaching, setAttaching] = useState(false);
  // Guard against the iOS "Different document picking in progress" error when
  // the previous picker hasn't fully released native state. Set true while a
  // picker (camera / library / document) is active, cleared in finally.
  const pickingInProgressRef = useRef(false);
  // Jump-to-bottom pill state ─ tracks unread replies that arrived while the
  // user was scrolled up from the bottom of the thread.
  const scrollRef = useRef<ScrollView | null>(null);
  const [newPostsCount, setNewPostsCount] = useState(0);
  const prevPostCountRef = useRef(0);
  const isAtBottomRef = useRef(true);

  // Auto-scroll on first load + auto-follow when user is at bottom.
  // When user scrolled up and a new post arrives, increment the pill count.
  useEffect(() => {
    const prev = prevPostCountRef.current;
    if (posts.length > prev) {
      if (isAtBottomRef.current) {
        // User is reading at the bottom — keep them there.
        setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 50);
      } else {
        // User scrolled up — show pill with delta count
        setNewPostsCount(c => c + (posts.length - prev));
      }
    }
    prevPostCountRef.current = posts.length;
  }, [posts.length]);

  // ── Attachment helpers ─────────────────────────────────────────
  /**
   * Resize images to max 1600 px on the longer side and re-encode at 80 % JPEG.
   * A 4-megapixel iPhone photo (~3-4 MB) compresses to ~400-700 KB — about
   * 5× smaller, which makes threads load faster and keeps attachments well
   * under the 10 MB upload cap. Non-image files are returned unchanged.
   */
  const compressImageIfPossible = async (uri: string): Promise<{ uri: string; size?: number }> => {
    try {
      const result = await ImageManipulator.manipulateAsync(
        uri,
        [{ resize: { width: 1600 } }],
        { compress: 0.8, format: ImageManipulator.SaveFormat.JPEG }
      );
      return { uri: result.uri };
    } catch (e) {
      // Manipulator may fail on web for some formats; fall back to original.
      console.warn('[forum] image compression skipped:', e);
      return { uri };
    }
  };

  const uploadAsset = async (asset: { uri: string; name: string; mimeType?: string; size?: number }) => {
    if ((asset.size || 0) > 10 * 1024 * 1024) {
      notify('Too large', 'Attachment must be 10 MB or smaller.');
      return;
    }
    const form = new FormData();
    if (Platform.OS === 'web') {
      const blob = await fetch(asset.uri).then(r => r.blob());
      form.append('file', blob, asset.name || 'file');
    } else {
      form.append('file', { uri: asset.uri, name: asset.name || 'file', type: asset.mimeType || 'application/octet-stream' } as any);
    }
    const up = await api.post('/forum/upload', form, { headers: { 'Content-Type': 'multipart/form-data' } });
    setAttachments(prev => [...prev, up.data]);
  };

  // NOTE: attach source picking (camera / library / files) is now handled
  // globally by <AttachPickerModalRoot />. pickAttachment() above awaits
  // showUploadPicker() and uploads the returned file in one pass.

  const load = useCallback(async () => {
    if (!threadId) return;
    try {
      const res = await api.get(`/forum/threads/${threadId}`);
      setThread(res.data?.thread);
      setProcedure(res.data?.procedure || null);
      setCanModerate(!!res.data?.can_moderate);
      setCanRemove(!!res.data?.can_remove);
      setCanVerify(!!res.data?.can_verify);
      const pr = await api.get(`/forum/threads/${threadId}/posts`, { params: { limit: 100 } });
      setPosts(pr.data?.items || []);
      setError(null);
    } catch (e: any) {
      setError(e?.response?.data?.detail || 'Failed to load discussion.');
    } finally {
      setLoading(false);
    }
  }, [threadId]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  useEffect(() => {
    // Build signed preview URLs for attachments
    (async () => {
      const urls: Record<string, string> = {};
      for (const p of posts) {
        for (const a of p.attachments || []) {
          if (!urls[a.url]) urls[a.url] = await getForumFileUrl(a.url);
        }
      }
      setAttachPreviewUrls(urls);
    })();
  }, [posts]);

  // Unified attach flow — delegates to the global <AttachPickerModalRoot />.
  // Ensures consistent iOS-safe picker UX (no double-modal conflicts) and
  // identical blue-outlined UI across Forum, Chat, and Phase 1-4 uploads.
  const pickAttachment = async () => {
    if (pickingInProgressRef.current) return;
    pickingInProgressRef.current = true;
    try {
      const picked = await showUploadPicker(['application/pdf', 'image/*']);
      if (!picked) return;
      setAttaching(true);
      const isImage = (picked.type || '').startsWith('image/');
      const uri = isImage ? (await compressImageIfPossible(picked.uri)).uri : picked.uri;
      const mime = isImage ? 'image/jpeg' : (picked.type || 'application/octet-stream');
      const name = isImage ? (picked.name || `image_${Date.now()}.jpg`) : (picked.name || 'file');
      await uploadAsset({ uri, name, mimeType: mime });
    } catch (e: any) {
      console.error('[forum] attach upload failed:', e);
      notify('Attach failed', e?.response?.data?.detail || e?.message || 'Unknown error');
    } finally {
      setAttaching(false);
      pickingInProgressRef.current = false;
    }
  };

  const submitPost = async () => {
    const body = composer.trim();
    if (!body && attachments.length === 0) return;
    setSending(true);
    try {
      await api.post(`/forum/threads/${threadId}/posts`, { body: body || ' ', attachments });
      setComposer('');
      setAttachments([]);
      await load();
    } catch (e: any) {
      notify('Could not post reply', e?.response?.data?.detail || 'Unknown error');
    } finally {
      setSending(false);
    }
  };

  const toggleReaction = async (postId: string, reaction: string) => {
    try {
      const res = await api.post(`/forum/posts/${postId}/reactions`, { reaction });
      setPosts(prev => prev.map(p => (p.id === postId ? { ...p, reactions_summary: res.data.reactions_summary, reactions_mine: res.data.reactions_mine } : p)));
    } catch (e: any) {
      notify('Reaction failed', e?.response?.data?.detail || 'Unknown error');
    }
  };

  const toggleVerify = async (post: Post) => {
    try {
      if (post.verified_by_id) {
        await api.delete(`/forum/posts/${post.id}/verify`);
      } else {
        await api.post(`/forum/posts/${post.id}/verify`);
      }
      await load();
    } catch (e: any) {
      notify('Verification failed', e?.response?.data?.detail || 'Unknown error');
    }
  };

  const deletePost = async (post: Post) => {
    Alert.alert('Delete post?', 'This action cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => {
        try { await api.delete(`/forum/posts/${post.id}`); await load(); }
        catch (e: any) { notify('Delete failed', e?.response?.data?.detail || 'Unknown error'); }
      } },
    ]);
  };

  const closeThread = async () => {
    try {
      await api.post(`/forum/threads/${threadId}/close`, { reason: closeReason, note: closeNote });
      setShowClose(false);
      await load();
    } catch (e: any) {
      notify('Close failed', e?.response?.data?.detail || 'Unknown error');
    }
  };

  const reopenThread = async () => {
    try { await api.post(`/forum/threads/${threadId}/reopen`); await load(); }
    catch (e: any) { notify('Reopen failed', e?.response?.data?.detail || 'Unknown error'); }
  };

  const removeThread = async () => {
    Alert.alert('Remove case from forum?', 'This hides the thread from all users except moderators.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: async () => {
        try { await api.delete(`/forum/threads/${threadId}`); router.back(); }
        catch (e: any) { notify('Remove failed', e?.response?.data?.detail || 'Unknown error'); }
      } },
    ]);
  };

  const toggleBookmark = async () => {
    try {
      const res = await api.post(`/forum/threads/${threadId}/bookmark`);
      setThread(t => t ? { ...t, bookmarked: !!res.data?.bookmarked } : t);
    } catch {}
  };

  if (loading) {
    return <SafeAreaView style={s.screen}><ActivityIndicator size="large" color={THEME.colors.primary} style={{ marginTop: 40 }} /></SafeAreaView>;
  }
  if (error || !thread) {
    return <SafeAreaView style={s.screen}><View style={s.empty}><Ionicons name="warning-outline" size={40} color={THEME.colors.danger} /><Text style={s.errorTxt}>{error || 'Thread not found'}</Text></View></SafeAreaView>;
  }

  const isOpen = thread.status === 'open';

  return (
    <SafeAreaView style={s.screen} edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 0}
      >
      <View>
        <CenteredHeader
          title={thread.patient_name_display}
          fallback="/forum"
          rightAction={(
            <TouchableOpacity accessibilityRole="button" accessibilityLabel={thread.bookmarked ? "Saved" : "Save"} onPress={toggleBookmark} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }} data-testid="forum-bookmark-btn">
              <Ionicons name={thread.bookmarked ? 'bookmark' : 'bookmark-outline'} size={22} color={thread.bookmarked ? THEME.colors.gold : THEME.colors.textBody} />
            </TouchableOpacity>
          )}
        />
      </View>

      <ScrollView
        ref={scrollRef}
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: 20 }}
        keyboardShouldPersistTaps="handled"
        onScroll={(e) => {
          const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
          const distanceFromBottom = contentSize.height - (contentOffset.y + layoutMeasurement.height);
          const atBottom = distanceFromBottom < 80;
          isAtBottomRef.current = atBottom;
          if (atBottom && newPostsCount > 0) setNewPostsCount(0);
        }}
        scrollEventThrottle={120}
      >
        {/* Case Summary */}
        <View style={s.summaryCard}>
          <View style={s.summaryHeader}>
            <Ionicons name="medical" size={16} color={THEME.colors.primary} />
            <Text style={s.summaryTitle}>Case Summary</Text>
          </View>
          {thread.implant_procedure_type && <Text style={s.summaryKV}><Text style={s.k}>Procedure: </Text>{thread.implant_procedure_type}</Text>}
          {thread.student_name && <Text style={s.summaryKV}><Text style={s.k}>{term("Student: ")}</Text>{thread.student_name}</Text>}
          {thread.supervisor_name && <Text style={s.summaryKV}><Text style={s.k}>{term("Supervisor: ")}</Text>{thread.supervisor_name}</Text>}
          {procedure?.missing_teeth?.length > 0 && <Text style={s.summaryKV}><Text style={s.k}>Missing teeth: </Text>{procedure.missing_teeth.join(', ')}</Text>}
          {procedure?.arch && <Text style={s.summaryKV}><Text style={s.k}>Arch: </Text>{procedure.arch}</Text>}
          <View style={s.tagsRow}>
            {thread.tags.map(t => <View key={t} style={s.tag}><Text style={s.tagTxt}>{t}</Text></View>)}
          </View>
          {/* Everyone can open the full case now — the backend redacts patient
              + operator identity for anonymous shares unless the viewer is
              the sharer, the case supervisor, or an in-charge/admin (who
              always see the unredacted case). */}
          <View style={s.summaryActionsRow}>
            <TouchableOpacity accessibilityRole="button" style={s.summaryBtn} onPress={() => router.push(`/procedures/${thread.procedure_id}` as any)} data-testid="forum-open-case-btn">
              <Ionicons name="document-text" size={14} color={THEME.colors.primary} />
              <Text style={s.summaryBtnTxt}>Open Full Case Report</Text>
            </TouchableOpacity>
          </View>
          {thread.anonymous && !thread.is_my_thread && !canModerate && (
            <View style={s.anonCaseHint} data-testid="forum-anon-case-hint">
              <Ionicons name="eye-off-outline" size={14} color={THEME.colors.iconMuted} />
              <Text style={s.anonCaseHintTxt}>Shared anonymously — patient and operator details are hidden in the full case view.</Text>
            </View>
          )}
          <Text style={s.sharedBy}>Shared by {thread.shared_by_display || 'Unknown'} • {thread.shared_by_role}</Text>
        </View>

        {thread.status === 'closed' && (
          <View style={s.closedBanner}>
            <Ionicons name="lock-closed" size={16} color={THEME.colors.warning} />
            <Text style={s.closedTxt}>
              Discussion closed by {thread.closed_by_name || 'moderator'}
              {thread.close_reason ? ` — ${CLOSE_REASONS.find(r => r.key === thread.close_reason)?.label || thread.close_reason}` : ''}
              {thread.close_note ? `: ${thread.close_note}` : ''}
            </Text>
          </View>
        )}
        {thread.status === 'removed' && (
          <View style={[s.closedBanner, { backgroundColor: THEME.colors.dangerLight }]}>
            <Ionicons name="trash" size={16} color={THEME.colors.dangerDark} />
            <Text style={[s.closedTxt, { color: THEME.colors.dangerDark }]}>This thread has been removed. Only moderators can see it.</Text>
          </View>
        )}

        {/* Mod actions */}
        {(canModerate || canRemove) && (
          <View style={s.modRow}>
            {canModerate && isOpen && (
              <TouchableOpacity accessibilityRole="button" style={[s.modBtn, { backgroundColor: THEME.colors.warningLight }]} onPress={() => setShowClose(true)} data-testid="forum-close-btn">
                <Ionicons name="lock-closed-outline" size={14} color={THEME.colors.warning} />
                <Text style={[s.modBtnTxt, { color: THEME.colors.warning }]}>Close Discussion</Text>
              </TouchableOpacity>
            )}
            {canRemove && !isOpen && thread.status === 'closed' && (
              <TouchableOpacity accessibilityRole="button" style={[s.modBtn, { backgroundColor: THEME.colors.successLight }]} onPress={reopenThread} data-testid="forum-reopen-btn">
                <Ionicons name="lock-open-outline" size={14} color={THEME.colors.success} />
                <Text style={[s.modBtnTxt, { color: THEME.colors.success }]}>Reopen</Text>
              </TouchableOpacity>
            )}
            {canRemove && thread.status !== 'removed' && (
              <TouchableOpacity accessibilityRole="button" style={[s.modBtn, { backgroundColor: THEME.colors.dangerLight }]} onPress={removeThread} data-testid="forum-remove-btn">
                <Ionicons name="trash-outline" size={14} color={THEME.colors.danger} />
                <Text style={[s.modBtnTxt, { color: THEME.colors.danger }]}>Remove from Forum</Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        {/* Posts */}
        <View style={{ padding: 14 }}>
          {posts.length === 0 ? (
            <Text style={s.noReplies}>No replies yet. Be the first to contribute.</Text>
          ) : posts.map(p => (
            <View key={p.id} style={[s.post, p.verified_by_id && s.postVerified]}>
              {p.verified_by_id && (
                <View style={s.verifiedBanner}>
                  <Ionicons name="checkmark-circle" size={14} color={THEME.colors.success} />
                  <Text style={s.verifiedTxt}>Verified Answer — by {p.verified_by_name}</Text>
                </View>
              )}
              <View style={s.postHeader}>
                <View style={s.avatar}><Text style={s.avatarTxt}>{(p.author_name || '?')[0]?.toUpperCase()}</Text></View>
                <View style={{ flex: 1 }}>
                  <Text style={s.authorName}>{p.author_name}</Text>
                  <Text style={s.authorRole}>{p.author_role} • {new Date(p.created_at).toLocaleString()}{p.edited_at ? ' (edited)' : ''}</Text>
                </View>
                {(p.author_id === user?.id || canRemove) && !p.deleted_at && (
                  <TouchableOpacity accessibilityRole="button" accessibilityLabel="Delete" onPress={() => deletePost(p)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                    <Ionicons name="trash-outline" size={16} color={THEME.colors.textMuted} />
                  </TouchableOpacity>
                )}
              </View>
              <Text style={[s.postBody, p.deleted_at && s.postDeleted]}>{p.body}</Text>
              {(p.attachments || []).map((a, idx) => (
                <View key={idx} style={s.attachment}>
                  {a.type === 'image' ? (
                    <Image source={{ uri: attachPreviewUrls[a.url] || '' }} style={s.attachmentImg} resizeMode="contain" />
                  ) : (
                    <TouchableOpacity accessibilityRole="button" style={s.pdfAttach} onPress={() => {
                      const url = attachPreviewUrls[a.url];
                      if (url && Platform.OS === 'web') window.open(url, '_blank');
                    }}>
                      <Ionicons name="document" size={20} color={THEME.colors.danger} />
                      <Text style={s.pdfAttachTxt} numberOfLines={1}>{a.filename}</Text>
                    </TouchableOpacity>
                  )}
                </View>
              ))}
              {!p.deleted_at && (
                <View style={s.reactionsRow}>
                  {REACTIONS.map(r => {
                    const count = p.reactions_summary[r.key] || 0;
                    const mine = !!p.reactions_mine[r.key];
                    return (
                      <TouchableOpacity accessibilityRole="button" key={r.key} onPress={() => toggleReaction(p.id, r.key)} style={[s.reactChip, mine && s.reactChipOn]} data-testid={`reaction-${r.key}-${p.id}`}>
                        <Ionicons name={r.icon} size={16} color={r.color} />
                        {count > 0 && <Text style={[s.reactCount, mine && { color: THEME.colors.primary }]}>{count}</Text>}
                      </TouchableOpacity>
                    );
                  })}
                  {canVerify && (
                    <TouchableOpacity accessibilityRole="button" onPress={() => toggleVerify(p)} style={[s.verifyBtn, p.verified_by_id && s.verifyBtnOn]} data-testid={`verify-${p.id}`}>
                      <Ionicons name={p.verified_by_id ? 'checkmark-circle' : 'checkmark-circle-outline'} size={14} color={p.verified_by_id ? THEME.colors.success : THEME.colors.textMuted} />
                      <Text style={[s.verifyBtnTxt, p.verified_by_id && { color: THEME.colors.success }]}>{p.verified_by_id ? 'Verified' : 'Verify'}</Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}
            </View>
          ))}
        </View>
      </ScrollView>

      {/* Jump-to-bottom pill — shown when user has scrolled up & new replies arrived */}
      {newPostsCount > 0 && (
        <TouchableOpacity accessibilityRole="button"
          style={s.jumpPill}
          onPress={() => {
            scrollRef.current?.scrollToEnd({ animated: true });
            setNewPostsCount(0);
          }}
          data-testid="forum-jump-to-bottom-btn"
          activeOpacity={0.85}
        >
          <Ionicons name="arrow-down" size={14} color={THEME.colors.textInverse} />
          <Text style={s.jumpPillTxt}>{newPostsCount} new {newPostsCount === 1 ? 'reply' : 'replies'}</Text>
        </TouchableOpacity>
      )}

      {/* Composer */}
      {isOpen && user?.role !== 'nurse' && (
        <View style={s.composer}>
          {(attachments.length > 0 || attaching) && (
            <View style={s.attachedRow}>
              {attachments.map((a, idx) => (
                <View key={idx} style={s.attachedChip}>
                  <Ionicons name={a.type === 'pdf' ? 'document' : 'image'} size={12} color={THEME.colors.primary} />
                  <Text style={s.attachedTxt} numberOfLines={1}>{a.filename}</Text>
                  <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close" onPress={() => setAttachments(prev => prev.filter((_, i) => i !== idx))}>
                    <Ionicons name="close" size={14} color={THEME.colors.iconMuted} />
                  </TouchableOpacity>
                </View>
              ))}
              {attaching && (
                <View style={[s.attachedChip, { backgroundColor: THEME.colors.goldLight, borderColor: THEME.colors.goldBorder, borderWidth: 1 }]} data-testid="forum-attaching-spinner">
                  <ActivityIndicator size="small" color={THEME.colors.warning} />
                  <Text style={[s.attachedTxt, { color: THEME.colors.warning, fontStyle: 'italic' }]}>Attaching…</Text>
                </View>
              )}
            </View>
          )}
          <View style={s.composerRow}>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Attach" onPress={pickAttachment} disabled={attaching} style={[s.attachBtn, attaching && { opacity: 0.4 }]} data-testid="forum-attach-btn">
              <Ionicons name="attach" size={22} color={THEME.colors.primary} />
            </TouchableOpacity>
            <TextInput
              style={s.input}
              placeholder="Share your thoughts... use @name to mention"
              value={composer}
              onChangeText={setComposer}
              multiline
              data-testid="forum-reply-input"
            />
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Send" onPress={submitPost} disabled={sending || (!composer.trim() && attachments.length === 0)} style={[s.sendBtn, (sending || (!composer.trim() && attachments.length === 0)) && { opacity: 0.4 }]} data-testid="forum-reply-send-btn">
              {sending ? <ActivityIndicator size="small" color={THEME.colors.textInverse} /> : <Ionicons name="send" size={18} color={THEME.colors.textInverse} />}
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* Close-reason modal */}
      <Modal visible={showClose} transparent animationType="fade" onRequestClose={() => setShowClose(false)}>
<ToastHost />
        <Pressable accessible={false} style={s.overlay} onPress={() => setShowClose(false)}>
          <Pressable accessible={false} style={s.modalCard} onPress={(e) => e.stopPropagation()}>
            <ScrollView contentContainerStyle={{ flexGrow: 1 }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              <Text accessibilityRole="header" style={s.modalTitle}>Close Discussion</Text>
              <Text style={s.modalSub}>Choose a reason:</Text>
              {CLOSE_REASONS.map(r => (
                <TouchableOpacity accessibilityRole="button" key={r.key} style={[s.reasonRow, closeReason === r.key && s.reasonRowOn]} onPress={() => setCloseReason(r.key)}>
                  <View style={[s.radio, closeReason === r.key && s.radioOn]}>
                    {closeReason === r.key && <View style={s.radioDot} />}
                  </View>
                  <Text style={s.reasonTxt}>{r.label}</Text>
                </TouchableOpacity>
              ))}
              <TextInput accessibilityLabel="Choose a reason"
                style={s.closeNoteInput}
                placeholder="Optional note (visible to participants)"
                placeholderTextColor={THEME.colors.placeholder}
                value={closeNote}
                onChangeText={setCloseNote}
                multiline
              />
              <View style={s.modalActionsRow}>
                <TouchableOpacity accessibilityRole="button" style={s.cancelBtn} onPress={() => setShowClose(false)}>
                  <Text style={s.cancelTxt}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity accessibilityRole="button" style={s.confirmCloseBtn} onPress={closeThread} data-testid="forum-close-confirm-btn">
                  <Text style={s.confirmCloseTxt}>Close Discussion</Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Attachment-source action sheet is now provided globally by
          <AttachPickerModalRoot /> in app/_layout.tsx. pickAttachment() above
          awaits showUploadPicker() and processes the returned file directly. */}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: THEME.colors.background },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12, backgroundColor: THEME.colors.surface, borderBottomWidth: 1, borderBottomColor: THEME.colors.borderLight, gap: 12 },
  headerTitle: { flex: 1, fontSize: 17, fontWeight: '700', color: THEME.colors.textBody },
  summaryCard: { backgroundColor: THEME.colors.surface, margin: 14, marginBottom: 0, borderRadius: 12, padding: 14, borderLeftWidth: 3, borderLeftColor: THEME.colors.primary },
  summaryHeader: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 },
  summaryTitle: { fontSize: 13, fontWeight: '700', color: THEME.colors.primary, textTransform: 'uppercase', letterSpacing: 0.5 },
  summaryKV: { fontSize: 13, color: THEME.colors.textBody, marginBottom: 4, lineHeight: 18 },
  k: { fontWeight: '700', color: THEME.colors.textSecondary },
  sharedBy: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 8, fontStyle: 'italic' },
  tagsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 4 },
  tag: { backgroundColor: THEME.colors.primaryLight, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10 },
  tagTxt: { fontSize: 11, color: THEME.colors.primary, fontWeight: '600' },
  summaryActionsRow: { flexDirection: 'row', marginTop: 10, gap: 8 },
  summaryBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 7, borderRadius: 8, backgroundColor: THEME.colors.primaryLight },
  summaryBtnTxt: { fontSize: 12, fontWeight: '600', color: THEME.colors.primary },
  anonCaseHint: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10 },
  anonCaseHintTxt: { flex: 1, fontSize: 12, color: THEME.colors.textMuted, fontStyle: 'italic' },
  closedBanner: { margin: 14, padding: 12, backgroundColor: THEME.colors.warningLight, borderRadius: 10, flexDirection: 'row', alignItems: 'center', gap: 8 },
  closedTxt: { flex: 1, fontSize: 13, color: THEME.colors.warning },
  modRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 14, marginBottom: 4, flexWrap: 'wrap' },
  modBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
  modBtnTxt: { fontSize: 12, fontWeight: '600' },
  noReplies: { textAlign: 'center', fontSize: 13, color: THEME.colors.textMuted, paddingVertical: 20 },
  post: { backgroundColor: THEME.colors.surface, borderRadius: 12, padding: 12, marginBottom: 10, borderWidth: 1, borderColor: THEME.colors.borderLight },
  postVerified: { borderColor: THEME.colors.successBorder, backgroundColor: THEME.colors.successLight },
  verifiedBanner: { flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 8, paddingBottom: 6, borderBottomWidth: 1, borderBottomColor: THEME.colors.successBorder },
  verifiedTxt: { fontSize: 12, fontWeight: '700', color: THEME.colors.success },
  postHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  avatar: { width: 32, height: 32, borderRadius: 16, backgroundColor: THEME.colors.primary, alignItems: 'center', justifyContent: 'center' },
  avatarTxt: { fontSize: 14, fontWeight: '700', color: THEME.colors.textInverse },
  authorName: { fontSize: 14, fontWeight: '700', color: THEME.colors.textBody },
  authorRole: { fontSize: 12, color: THEME.colors.textMuted },
  postBody: { fontSize: 14, color: THEME.colors.textBody, lineHeight: 20, marginBottom: 6 },
  postDeleted: { fontStyle: 'italic', color: THEME.colors.textMuted },
  attachment: { marginTop: 6, marginBottom: 2 },
  attachmentImg: { width: '100%', maxWidth: 320, height: 200, borderRadius: 8, backgroundColor: THEME.colors.surfaceMuted },
  pdfAttach: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: THEME.colors.dangerLight, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8, alignSelf: 'flex-start' },
  pdfAttachTxt: { fontSize: 12, color: THEME.colors.danger, fontWeight: '600', maxWidth: 220 },
  reactionsRow: { flexDirection: 'row', gap: 6, marginTop: 6, flexWrap: 'wrap' },
  reactChip: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 14, backgroundColor: THEME.colors.background },
  reactChipOn: { backgroundColor: THEME.colors.primaryLight },
  reactCount: { fontSize: 11, fontWeight: '600', color: THEME.colors.textSecondary },
  verifyBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 14, backgroundColor: THEME.colors.background },
  verifyBtnOn: { backgroundColor: THEME.colors.successBorder },
  verifyBtnTxt: { fontSize: 12, fontWeight: '700', color: THEME.colors.textMuted },
  composer: { backgroundColor: THEME.colors.surface, padding: 10, borderTopWidth: 1, borderTopColor: THEME.colors.borderLight },
  jumpPill: { position: 'absolute', alignSelf: 'center', bottom: 110, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, backgroundColor: THEME.colors.primary, shadowColor: THEME.colors.black, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.18, shadowRadius: 4, elevation: 4, zIndex: 50 },
  jumpPillTxt: { color: THEME.colors.textInverse, fontSize: 13, fontWeight: '700' },
  attachedRow: { flexDirection: 'row', gap: 6, flexWrap: 'wrap', marginBottom: 8 },
  attachedChip: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: THEME.colors.primaryLight, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 12, maxWidth: 200 },
  attachedTxt: { fontSize: 12, color: THEME.colors.primary, flex: 1 },
  composerRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  attachBtn: { paddingVertical: 8, paddingHorizontal: 4 },
  input: { flex: 1, maxHeight: 100, paddingHorizontal: 12, paddingVertical: 10, backgroundColor: THEME.colors.background, borderRadius: 20, fontSize: 14, color: THEME.colors.textBody, outlineWidth: 0 as any },
  sendBtn: { width: 38, height: 38, borderRadius: 19, backgroundColor: THEME.colors.primary, alignItems: 'center', justifyContent: 'center' },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 40 },
  errorTxt: { fontSize: 14, color: THEME.colors.danger, marginTop: 10, textAlign: 'center' },
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', alignItems: 'center', justifyContent: 'center', padding: 20 },
  modalCard: { backgroundColor: THEME.colors.surface, borderRadius: 14, padding: 20, width: '100%', maxWidth: 440, maxHeight: '85%' },
  modalTitle: { fontSize: 17, fontWeight: '700', color: THEME.colors.textBody, marginBottom: 4 },
  modalSub: { fontSize: 13, color: THEME.colors.textMuted, marginBottom: 14 },
  reasonRow: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: 8, marginBottom: 6 },
  reasonRowOn: { backgroundColor: THEME.colors.primaryLight },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: THEME.colors.borderStrong, alignItems: 'center', justifyContent: 'center' },
  radioOn: { borderColor: THEME.colors.primary },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: THEME.colors.primary },
  reasonTxt: { fontSize: 13, color: THEME.colors.textBody, flex: 1 },
  closeNoteInput: { borderWidth: 1, borderColor: THEME.colors.borderStrong, marginTop: 10, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 8, minHeight: 60, fontSize: 14, color: THEME.colors.textBody, backgroundColor: THEME.colors.surfaceSubtle, textAlignVertical: 'top' },
  modalActionsRow: { flexDirection: 'row', gap: 10, marginTop: 16 },
  cancelBtn: { flex: 1, paddingVertical: 12, borderRadius: 8, borderWidth: 1, borderColor: THEME.colors.borderStrong, alignItems: 'center' },
  cancelTxt: { fontSize: 14, fontWeight: '600', color: THEME.colors.textSecondary },
  confirmCloseBtn: { flex: 1.4, paddingVertical: 12, borderRadius: 8, backgroundColor: THEME.colors.warning, alignItems: 'center' },
  confirmCloseTxt: { fontSize: 14, fontWeight: '700', color: THEME.colors.textInverse },
  // ── Attachment action sheet ─────────────────────────────────
  sheetCard: { backgroundColor: THEME.colors.surface, borderRadius: 16, padding: 18, width: '100%', maxWidth: 440 },
  sheetTitle: { fontSize: 17, fontWeight: '700', color: THEME.colors.textBody },
  sheetSub: { fontSize: 12, color: THEME.colors.textMuted, marginBottom: 14, marginTop: 2 },
  sheetOption: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingHorizontal: 4, borderTopWidth: 1, borderTopColor: THEME.colors.borderLight },
  sheetIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  sheetLabel: { fontSize: 14, fontWeight: '700', color: THEME.colors.textBody },
  sheetHelp: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 2 },
  sheetCancel: { marginTop: 14, paddingVertical: 12, borderRadius: 8, borderWidth: 1, borderColor: THEME.colors.borderStrong, alignItems: 'center' },
  sheetCancelTxt: { fontSize: 14, fontWeight: '600', color: THEME.colors.textSecondary },
});
