import { serverTerm } from '@/utils/clinic';
import { THEME } from '@/constants/theme';
import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  RefreshControl,
  TextInput,
  Alert,
} from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import api from '../../utils/api';
import { useRouter } from 'expo-router';
import { format } from 'date-fns';
import { useAuth } from '../../contexts/AuthContext';
import { TAB_BAR_CLEARANCE } from "../../constants/tabBar";
import { CARD_ROLE } from '../../utils/a11y';
import { groupByCase } from '../../utils/notificationGroups';
import { EmptyState, ErrorState, ListSkeleton } from '../../components/ListState';
import { loadErrorText } from '../../utils/loadError';

export default function NotificationsScreen() {
  const { user } = useAuth();
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  // UI/UX plan item 11: case groups whose earlier updates are shown
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const router = useRouter();

  useEffect(() => {
    loadNotifications();
  }, [user?.id]);

  const loadNotifications = async () => {
    if (!user) return;
    try {
      const response = await api.get('/notifications');
      setNotifications(response.data);
      setLoadError(null);
    } catch (error: any) {
      setLoadError(loadErrorText(error));
      if (error?.response?.status !== 401 && error?.response?.status !== 403) {
        console.error('Failed to load notifications:', error);
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const onRefresh = () => {
    setRefreshing(true);
    loadNotifications();
  };

  const markAsRead = async (notificationId: string) => {
    try {
      await api.put(`/notifications/${notificationId}/read`);
      setNotifications((prev) =>
        prev.map((notif: any) =>
          notif.id === notificationId ? { ...notif, read: true } : notif
        )
      );
    } catch (error) {
      console.error('Failed to mark notification as read:', error);
    }
  };

  const handleNotificationPress = async (notification: any) => {
    if (!notification.read) {
      await markAsRead(notification.id);
    }
    // Referral notifications point at a case the recipient hasn't accepted
    // into their own case list yet — /procedures/{id} works on the backend,
    // but the case isn't actionable there until accepted. The Referrals
    // screen (Incoming tab, where implant_incharge lands by default) is
    // where they actually accept/act on it.
    if (typeof notification.type === 'string' && notification.type.startsWith('referral_')) {
      router.push('/referrals');
      return;
    }
    // Research module notifications deep-link into the study / visit form.
    const t = String(notification.type || '');
    if (t === 'research_visit' || t === 'research_query') {
      if (notification.research_enrolment_id) {
        router.push(`/research/enrolment/${notification.research_enrolment_id}${notification.timepoint_key ? `?tp=${notification.timepoint_key}` : ''}` as any);
      } else if (notification.research_study_id) router.push(`/research/${notification.research_study_id}` as any);
      else router.push('/research' as any);
      return;
    }
    if (t === 'research_inclusion') {
      router.push((notification.inclusion_request_id ? `/research/inclusion/${notification.inclusion_request_id}` : '/research') as any);
      return;
    }
    if (t === 'research_study') {
      router.push((notification.research_study_id ? `/research/${notification.research_study_id}` : '/research') as any);
      return;
    }
    if (t === 'recall_digest' || (t === 'assigned_handover' && !notification.procedure_id)) {
      router.push('/maintenance' as any);
      return;
    }
    if (t === 'issue_report') {
      const isPlatformAdmin = user?.role === 'super_admin' || (user as any)?.is_super_admin;
      router.push((isPlatformAdmin ? '/admin/issue-reports' : '/report-issue') as any);
      return;
    }
    router.push(`/procedures/${notification.procedure_id}`);
  };

  const getNotificationIcon = (type: string) => {
    switch (type) {
      case 'approval_request':
        return 'time';
      case 'approved':
        return 'checkmark-circle';
      case 'rejected':
        return 'close-circle';
      case 'referral_incoming':
      case 'referral_approval':
        return 'swap-horizontal';
      case 'referral_status':
        return 'git-branch-outline';
      case 'research_visit':
        return 'alarm';
      case 'research_query':
        return 'flag';
      case 'research_study':
        return 'flask';
      case 'research_inclusion':
        return 'paper-plane';
      case 'issue_report':
        return 'bug';
      default:
        return 'information-circle';
    }
  };

  const getNotificationColor = (type: string) => {
    switch (type) {
      case 'approval_request':
        return THEME.colors.gold;
      case 'approved':
        return THEME.colors.success;
      case 'rejected':
        return THEME.colors.danger;
      case 'referral_incoming':
      case 'referral_approval':
      case 'referral_status':
        return THEME.colors.purple;
      case 'issue_report':
        return THEME.colors.danger;
      default:
        return THEME.colors.primary;
    }
  };

  const renderNotification = ({ item }: any) => {
    const isIncharge = user?.role === 'implant_incharge';
    const isNurse = user?.role === 'nurse';
    const isOpen = menuOpenId === item.id;
    // Nurse: display-only card (no tap navigation, no action menu)
    if (isNurse) {
      return (
        <View
          style={[styles.notificationCard, !item.read && styles.unreadCard]}
          testID={`nurse-alert-${item.id}`}
        >
          <View style={[styles.iconContainer, { backgroundColor: getNotificationColor(item.type) }]}>
            <Ionicons name={getNotificationIcon(item.type)} size={24} color={THEME.colors.textInverse} />
          </View>
          <View style={styles.notificationContent}>
            <Text style={styles.notificationMessage}>{serverTerm(item.message)}</Text>
            {item.procedure_details && (
              <Text style={styles.procedureInfo}>
                {item.procedure_details.patient_name} •{' '}
                {format(new Date(item.procedure_details.procedure_date), 'MMM dd, yyyy')}
              </Text>
            )}
            <Text style={styles.timestamp}>
              {format(new Date(item.created_at), 'MMM dd, yyyy HH:mm')}
            </Text>
          </View>
          {!item.read && <View style={styles.unreadDot} />}
        </View>
      );
    }
    return (
      <TouchableOpacity accessibilityRole={CARD_ROLE}
        style={[styles.notificationCard, !item.read && styles.unreadCard]}
        onPress={() => { setMenuOpenId(null); handleNotificationPress(item); }}
      >
        <View style={[styles.iconContainer, { backgroundColor: getNotificationColor(item.type) }]}>
          <Ionicons name={getNotificationIcon(item.type)} size={24} color={THEME.colors.textInverse} />
        </View>
        <View style={styles.notificationContent}>
          <Text style={styles.notificationMessage}>{serverTerm(item.message)}</Text>
          {item.procedure_details && (
            <Text style={styles.procedureInfo}>
              {item.procedure_details.patient_name} •{' '}
              {format(new Date(item.procedure_details.procedure_date), 'MMM dd, yyyy')}
            </Text>
          )}
          <Text style={styles.timestamp}>
            {format(new Date(item.created_at), 'MMM dd, yyyy HH:mm')}
          </Text>
        </View>
        {!item.read && <View style={styles.unreadDot} />}
        {isIncharge && item.procedure_id && item.procedure_details?.status !== 'completed' && (
          <View style={{ position: 'relative' }}>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="More options" onPress={(e) => { e.stopPropagation(); setMenuOpenId(isOpen ? null : item.id); }} style={{ padding: 4 }} data-testid={`alert-menu-${item.id}`}>
              <Ionicons name="ellipsis-vertical" size={18} color={THEME.colors.textSecondary} />
            </TouchableOpacity>
            {isOpen && (
              <View style={styles.alertPopup} data-testid={`alert-popup-${item.id}`}>
                <TouchableOpacity accessibilityRole="button" style={styles.alertPopupItem} onPress={(e) => { e.stopPropagation(); setMenuOpenId(null); router.push(`/procedures/${item.procedure_id}?edit=true`); }}>
                  <Ionicons name="create-outline" size={16} color={THEME.colors.primary} />
                  <Text style={{ fontSize: 13, fontWeight: '600', color: THEME.colors.primary }}>Edit Phase</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        )}
      </TouchableOpacity>
    );
  };

  const filteredNotifications = searchQuery.trim()
    ? notifications.filter((n: any) => {
        const q = searchQuery.toLowerCase();
        return (
          (n.message || '').toLowerCase().includes(q) ||
          (n.procedure_details?.patient_name || '').toLowerCase().includes(q)
        );
      })
    : notifications;

  if (loading) {
    return (
      <ListSkeleton />
    );
  }

  return (
    <View style={styles.container}>

      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: 12, paddingTop: 8 }}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Notification settings"
          onPress={() => router.push('/notification-settings' as any)}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, paddingHorizontal: 10 }}
          testID="notification-settings-btn">
          <Ionicons name="settings-outline" size={18} color={THEME.colors.primary} />
          <Text style={{ color: THEME.colors.primary, fontWeight: '700', fontSize: 14 }}>Settings</Text>
        </TouchableOpacity>
      </View>

      {/* Search bar — hidden for nurse (display-only alerts feed) */}
      {user?.role !== 'nurse' && (
      <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: THEME.colors.surface, margin: 12, marginBottom: 4, borderRadius: 12, borderWidth: 1, borderColor: THEME.colors.border, paddingHorizontal: 10 }}>
        <Ionicons name="search" size={18} color={THEME.colors.textMuted} />
        <TextInput accessibilityLabel="Search alerts by patient name"
          style={{ flex: 1, paddingVertical: 10, paddingHorizontal: 8, fontSize: 14 }}
          placeholder="Search alerts by patient name..."
          placeholderTextColor={THEME.colors.placeholder}
          value={searchQuery}
          onChangeText={setSearchQuery}
          autoCorrect={false}
          data-testid="alerts-search-input"
        />
        {searchQuery.length > 0 && (
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Clear" onPress={() => setSearchQuery('')} style={{ padding: 4 }}>
            <Ionicons name="close-circle" size={20} color={THEME.colors.textMuted} />
          </TouchableOpacity>
        )}
      </View>
      )}

      {loadError && notifications.length === 0 ? (
        <ErrorState message={loadError} onRetry={() => { setLoading(true); loadNotifications(); }} />
      ) : filteredNotifications.length === 0 ? (
        <EmptyState icon="notifications-outline" title={searchQuery ? 'No notification matches your search' : 'No notifications yet'}
          hint={searchQuery ? undefined : 'Approvals, returned cases and reminders will appear here.'} />
      ) : (
        <FlatList
          // Grouped by case unless searching (then every match is listed).
          data={searchQuery.trim() ? filteredNotifications.map((n: any) => ({ key: `one:${n.id}`, latest: n, earlier: [], unread: n.read ? 0 : 1 })) : groupByCase(filteredNotifications as any[])}
          renderItem={({ item: g }: any) => (
            <View>
              {renderNotification({ item: g.latest })}
              {g.earlier.length > 0 && (
                <TouchableOpacity accessibilityRole="button"
                  accessibilityState={{ expanded: !!openGroups[g.key] }}
                  accessibilityLabel={`${g.earlier.length} earlier ${g.earlier.length === 1 ? 'update' : 'updates'} about this case${g.unread > (g.latest.read ? 0 : 1) ? ', some unread' : ''}`}
                  onPress={() => setOpenGroups((o) => ({ ...o, [g.key]: !o[g.key] }))}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: -6, marginBottom: 10, marginLeft: 16, minHeight: 36 }}
                  testID={`notif-group-toggle-${g.key}`}>
                  <Ionicons name={openGroups[g.key] ? 'chevron-up' : 'chevron-down'} size={16} color={THEME.colors.primary} />
                  <Text style={{ color: THEME.colors.primary, fontWeight: '700', fontSize: 13 }}>
                    {openGroups[g.key] ? 'Hide' : 'Show'} {g.earlier.length} earlier {g.earlier.length === 1 ? 'update' : 'updates'} about this case
                  </Text>
                </TouchableOpacity>
              )}
              {openGroups[g.key] && g.earlier.map((n: any) => (
                <View key={n.id} style={{ marginLeft: 16 }}>{renderNotification({ item: n })}</View>
              ))}
            </View>
          )}
          keyExtractor={(g: any) => g.key}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
          contentContainerStyle={[styles.listContainer, { paddingBottom: TAB_BAR_CLEARANCE }]}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: THEME.colors.background,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    backgroundColor: THEME.colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.border,
    gap: 8,
  },
  backButtonText: {
    fontSize: 16,
    color: THEME.colors.primary,
    fontWeight: '500',
  },
  emptyState: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32,
  },
  emptyText: {
    fontSize: 16,
    color: THEME.colors.textMuted,
    marginTop: 16,
  },
  listContainer: {
    padding: 16,
  },
  notificationCard: {
    flexDirection: 'row',
    backgroundColor: THEME.colors.surface,
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
    shadowColor: THEME.colors.black,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 3,
    elevation: 2,
  },
  unreadCard: {
    borderLeftWidth: 4,
    borderLeftColor: THEME.colors.primary,
  },
  iconContainer: {
    width: 48,
    height: 48,
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  notificationContent: {
    flex: 1,
  },
  notificationMessage: {
    fontSize: 14,
    color: THEME.colors.text,
    marginBottom: 4,
  },
  procedureInfo: {
    fontSize: 12,
    color: THEME.colors.textSecondary,
    marginBottom: 4,
  },
  timestamp: {
    fontSize: 12,
    color: THEME.colors.textMuted,
  },
  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: THEME.colors.primary,
    marginLeft: 8,
  },
  alertPopup: {
    position: 'absolute',
    top: 28,
    right: 0,
    backgroundColor: THEME.colors.surface,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: THEME.colors.primary,
    paddingVertical: 4,
    minWidth: 130,
    shadowColor: THEME.colors.black,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 8,
    zIndex: 100,
  },
  alertPopupItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
});
