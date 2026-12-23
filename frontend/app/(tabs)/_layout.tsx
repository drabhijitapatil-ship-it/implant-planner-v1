import { clinicRoleLabel, isClinic, term } from '@/utils/clinic';
import { THEME } from '@/constants/theme';
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Tabs, useRouter, router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { View, Text, Modal, Pressable, StyleSheet, Platform, Image, useWindowDimensions, ScrollView } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import Animated, { FadeInDown, FadeIn } from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../../contexts/AuthContext';
import { usePushNotifications } from '../../utils/usePushNotifications';
import ImplantIcon from '../../components/ImplantIcon';
import api from '../../utils/api';
import LogoutConfirmModal from '../../components/LogoutConfirmModal';
import GlassTabBar from '../../components/GlassTabBar';
import { canUseTutor } from '../../utils/tutorApi';
import ToastHost from '../../components/ToastHost';
import CoachMarkTour from '../../components/CoachMarkTour';
import { tourTarget } from '../../utils/tour';

// Fixed-size icon box so every tab's icon lines up in the glass bar.
function GlassTabIcon({ focused, children }: { focused: boolean; children: React.ReactNode }) {
  return (
    <View
      style={{
        width: 32, height: 28,
        alignItems: 'center', justifyContent: 'center',
      }}
    >
      {children}
    </View>
  );
}


// ── Tile-Grid Menu ──────────────────────────────────────────
// Tactile-feedback helper: silent on web (Haptics is a no-op), light tap on
// iOS/Android. We swallow errors because some devices (older Androids,
// reduced-motion accessibility setting) reject the call.
const tapLight = () => {
  if (Platform.OS === 'web') return;
  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
};
const tapMedium = () => {
  if (Platform.OS === 'web') return;
  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
};

// Replaces the legacy side-drawer hamburger. Triggered by the 4-tile grid
// icon in the header — opens a top-half popover with a 2-column grid of
// pastel-blue tiles (one per menu destination), the user identity in the
// top-left, and a dedicated red logout pill at the bottom for clarity.
// Not on web: Reanimated positions elements with a custom entrance absolutely
// there, which left the tile list with no height and the menu looking empty.
const TILE_ENTERING = Platform.OS === 'web'
  ? undefined
  : FadeIn.duration(220).withInitialValues({ opacity: 0, transform: [{ translateY: 6 }] });

function DrawerMenu({
  visible,
  onClose,
  isAdmin,
  isNurse,
  isSuperAdmin,
  isOrgAdmin,
  hasMultipleDepartments,
  userName,
  userRole,
  profilePhoto,
  onNavigate,
  onLogout,
  hasUnseenWhatsNew,
  hasUnreadForum,
  tutorAllowed,
}: {
  visible: boolean;
  onClose: () => void;
  isAdmin: boolean;
  isNurse: boolean;
  isSuperAdmin: boolean;
  isOrgAdmin: boolean;
  hasMultipleDepartments: boolean;
  userName: string;
  userRole: string;
  profilePhoto: string | null;
  onNavigate: (route: string) => void;
  onLogout: () => void;
  hasUnseenWhatsNew: boolean;
  hasUnreadForum: boolean;
  tutorAllowed: boolean;
}) {
  const { width } = useWindowDimensions();
  const isTablet = width >= 768;
  const insets = useSafeAreaInsets();

  const t = useMemo(() => ({
    ...staticStyles,
    overlay: [staticStyles.overlay, isTablet && { justifyContent: 'center' as const, alignItems: 'center' as const }],
    sheet: [
      staticStyles.sheet,
      { paddingTop: insets.top + 14, paddingBottom: insets.bottom + 20 },
      isTablet && {
        maxHeight: '90%' as const,
        maxWidth: 600,
        width: '90%' as const,
        borderRadius: 28,
        borderTopLeftRadius: 28,
        borderTopRightRadius: 28,
        paddingTop: 24,
        paddingBottom: 24,
      },
    ],
  }), [isTablet, insets.top]);

  const forumAllowed = !!userRole && !isNurse;

  // When the popover opens AND the user has unread badges, fire a soft
  // "success" notification haptic (~80 ms after the open-tick from the header
  // tap) — feels like a gentle nudge toward the red-dotted tile without any
  // extra visual UI.
  useEffect(() => {
    if (!visible) return;
    if (!(hasUnseenWhatsNew || hasUnreadForum)) return;
    if (Platform.OS === 'web') return;
    const timer = setTimeout(() => {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    }, 220);
    return () => clearTimeout(timer);
  }, [visible, hasUnseenWhatsNew, hasUnreadForum]);

  // Each tile carries its own pastel-blue tint plus a slightly deeper accent
  // for the icon chip — keeps the grid colourful without leaving the brand
  // palette. Order is tuned so the most-used items land in the first row.
  type TileItem = {
    key: string;
    icon: keyof typeof Ionicons.glyphMap;
    label: string;
    route: string;
    bg: string;       // tile background (lightest)
    chip: string;     // icon-chip background (mid)
    iconColor: string; // icon stroke color (deepest)
    badge?: boolean;
  };
  const allItems: TileItem[] = [
    {
      key: 'profile', icon: 'person-circle' as const, label: 'My Profile', route: '/profile',
      bg: THEME.colors.tealLight, chip: THEME.colors.tealBorder, iconColor: THEME.colors.teal,
    },
    // Clinics have no departments or units, so nothing to refer between either.
    ...(isOrgAdmin && !isClinic()
      ? [{
          key: 'departments', icon: 'business-outline' as const, label: term('Departments and Units'), route: '/admin/departments',
          bg: THEME.colors.primaryLight, chip: THEME.colors.primaryBorder, iconColor: THEME.colors.primary,
        }]
      : []),
    ...(isSuperAdmin
      ? [{
          key: 'organizations', icon: 'business' as const, label: 'Organizations', route: '/admin/organizations',
          bg: THEME.colors.purpleLight, chip: THEME.colors.purpleBorder, iconColor: THEME.colors.purple,
        }]
      : []),
    ...(isAdmin
      ? [{
          key: 'users', icon: 'people' as const, label: 'Users', route: '/user-management',
          bg: THEME.colors.primaryLight, chip: THEME.colors.primaryBorder, iconColor: THEME.colors.primary,
        }]
      : []),
    // Referrals only make sense with 2+ departments to refer between —
    // hidden entirely for single-department (or department-less) orgs,
    // where the feature would just be a permanently-empty dead end.
    // Supervisors get the tile too (they manage the Approvals + Outgoing
    // tabs); students track their own outgoing referrals from inside the
    // case itself via the Refer button, no separate menu entry needed.
    ...((isAdmin || userRole === 'supervisor') && hasMultipleDepartments && !isClinic()
      ? [{
          key: 'referrals', icon: 'git-branch' as const, label: 'Referrals', route: '/referrals',
          bg: THEME.colors.purpleLight, chip: THEME.colors.purpleBorder, iconColor: THEME.colors.purple,
        }]
      : []),
    // iter-149: Implant Database tile — visible to ALL roles (read-only for
    // students / supervisors / nurses; edit-enabled for implant_incharge +
    // administrator at the catalog screen level via canEdit gate). Amber
    // palette per user choice — distinct from the peach What's-New tile.
    {
      key: 'implant-database', icon: 'library' as const, label: 'Implant Database', route: '/admin/implant-catalog',
      bg: THEME.colors.goldLight, chip: THEME.colors.goldBorder, iconColor: THEME.colors.warning,
    },
    ...(forumAllowed
      ? [{
          key: 'forum', icon: 'chatbubbles' as const, label: 'Forum', route: '/forum',
          bg: THEME.colors.primaryLight, chip: THEME.colors.primaryBorder, iconColor: THEME.colors.primary, badge: hasUnreadForum,
        }]
      : []),
    // 4th tile for Supervisors & Students — balances the 4-up grid (admins
    // already have 4 tiles via the Users entry; nurses get a single-tile
    // menu). The What's-New unseen-badge is attached here instead of the
    // Profile tile so the indicator lives on a semantically correct surface.
    ...(!isAdmin && !isNurse
      ? [{
          key: 'whatsnew', icon: 'sparkles' as const, label: "What's New", route: '/whatsnew?mode=history',
          bg: THEME.colors.warningLight, chip: THEME.colors.warningBorder, iconColor: THEME.colors.warning, badge: hasUnseenWhatsNew,
        }]
      : []),
    // iter-363: Procedure Analytics tile — visible to all clinical roles
    // (student / supervisor / implant_incharge / administrator). Nurses
    // are excluded via the isNurse guard below on the tile filter.
    ...(!isNurse
      ? [{
          key: 'procedure-analytics', icon: 'stats-chart' as const, label: 'Analytics', route: '/analytics/procedure-overview',
          bg: THEME.colors.successLight, chip: THEME.colors.successBorder, iconColor: THEME.colors.success,
        }]
      : []),
    // Implanr Tutor — students, supervisors, In-Charge and administrators in college accounts.
    ...(tutorAllowed
      ? [{
          key: 'tutor', icon: 'school' as const, label: 'Implanr Tutor', route: '/tutor',
          bg: THEME.colors.tealLight, chip: THEME.colors.tealBorder, iconColor: THEME.colors.teal,
        }]
      : []),
    // Research Module tile — all clinical roles except nurse; sits before Archived.
    ...(isNurse
      ? []
      : [{
          key: 'research', icon: 'flask' as const, label: 'Research', route: '/research',
          bg: THEME.colors.purpleLight, chip: THEME.colors.purpleBorder, iconColor: THEME.colors.purple,
        }]),
    ...(isNurse
      ? []
      : [{
          key: 'archived', icon: 'archive' as const, label: 'Archived', route: '/archived',
          bg: THEME.colors.primaryLight, chip: THEME.colors.primaryBorder, iconColor: THEME.colors.primary,
        }]),
    // Report an Issue — every role.
    {
      key: 'report-issue', icon: 'bug' as const, label: 'Report an Issue', route: '/report-issue',
      bg: THEME.colors.dangerLight, chip: THEME.colors.dangerBorder, iconColor: THEME.colors.danger,
    },
  ];

  return (
    <Modal
      visible={visible}
      animationType="fade"
      transparent
      onRequestClose={onClose}
      statusBarTranslucent
    >
<ToastHost />
      <Pressable accessible={false} style={t.overlay} onPress={onClose} testID="tile-menu-overlay">
        <Pressable accessible={false}
          style={t.sheet}
          onPress={(e) => e.stopPropagation()}
          testID="tile-menu-sheet"
          // @ts-ignore
          data-testid="tile-menu-sheet"
        >
          {/* Top row — user identity (left) + close (right). Drops in
              gracefully from the top so the eye lands on the user before the
              tiles cascade. */}
          <Animated.View
            entering={FadeInDown.duration(220)}
            style={t.identityRow}
          >
            <View style={t.identityLeft}>
              {profilePhoto ? (
                <Image source={{ uri: profilePhoto }} style={t.avatarImage} />
              ) : (
                <View style={t.avatar}>
                  <Ionicons name="person" size={22} color={THEME.colors.textInverse} />
                </View>
              )}
              <View style={{ marginLeft: 10, flexShrink: 1 }}>
                <Text style={t.userName} numberOfLines={1}>{userName}</Text>
                <Text style={t.userRole} numberOfLines={1}>{userRole}</Text>
              </View>
            </View>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close"
              onPress={onClose}
              style={t.closeBtn}
              hitSlop={{ top: 16, bottom: 16, left: 16, right: 16 }}
              testID="tile-menu-close"
              // @ts-ignore
              data-testid="tile-menu-close"
            >
              <Ionicons name="close" size={22} color={THEME.colors.textSecondary} />
            </TouchableOpacity>
          </Animated.View>

          <View style={t.divider} />

          {/* Tile grid — 2 per row, equal width via flexBasis. Tiles fade
              in with a soft 6-px slide-up (no stagger, no zoom) — reads as
              "information being placed" rather than a playful bounce. */}
          {/* Tiles scroll inside the sheet so Logout below always stays on
              screen, however many tiles a role has. */}
          <ScrollView style={{ flexShrink: 1 }} showsVerticalScrollIndicator={false} bounces={false}>
          <View style={t.grid}>
            {allItems.map((item) => (
              <Animated.View
                key={item.key}
                entering={TILE_ENTERING}
                style={{ flexBasis: '48%', flexGrow: 0, aspectRatio: 1.3 }}
              >
                <TouchableOpacity accessibilityRole="button"
                  style={[t.tile, { backgroundColor: item.bg }]}
                  onPress={() => { tapLight(); onClose(); onNavigate(item.route); }}
                  activeOpacity={0.75}
                  testID={`tile-${item.key}`}
                  accessibilityLabel={item.label}
                  // @ts-ignore
                  data-testid={`tile-${item.key}`}
                >
                  <View style={[t.tileChip, { backgroundColor: item.chip }]}>
                    <Ionicons name={item.icon} size={26} color={item.iconColor} />
                    {item.badge && <View style={t.tileBadge} />}
                  </View>
                  <Text style={t.tileLabel}>{item.label}</Text>
                </TouchableOpacity>
              </Animated.View>
            ))}
          </View>
          </ScrollView>

          {/* Logout — separate visual section; same soft reveal as tiles so
              the whole sheet lands with one coherent motion. */}
          <Animated.View
            entering={TILE_ENTERING}
            style={t.logoutWrap}
          >
            <TouchableOpacity accessibilityRole="button"
              style={t.logoutPill}
              onPress={() => { tapMedium(); onClose(); onLogout(); }}
              activeOpacity={0.8}
              testID="tile-menu-logout"
              accessibilityLabel="Log out"
              // @ts-ignore
              data-testid="tile-menu-logout"
            >
              <Ionicons name="log-out-outline" size={18} color={THEME.colors.danger} />
              <Text style={t.logoutTxt}>Logout</Text>
            </TouchableOpacity>
          </Animated.View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const staticStyles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 25, 40, 0.45)',
  },
  sheet: {
    maxHeight: '100%',
    backgroundColor: THEME.colors.surfaceSubtle,
    paddingHorizontal: 18,
    paddingBottom: 20,
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
    shadowColor: THEME.colors.black,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.18,
    shadowRadius: 18,
    elevation: 14,
  },
  identityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  identityLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    paddingRight: 8,
  },
  avatar: {
    width: 44, height: 44, borderRadius: 22,
    backgroundColor: THEME.colors.primary,
    alignItems: 'center', justifyContent: 'center',
  },
  avatarImage: {
    width: 44, height: 44, borderRadius: 22,
    borderWidth: 2, borderColor: THEME.colors.primary,
  },
  userName: { fontSize: 15, fontWeight: '700', color: THEME.colors.text },
  userRole: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 2, textTransform: 'capitalize' },
  closeBtn: {
    width: 36, height: 36, borderRadius: 18,
    backgroundColor: THEME.colors.background,
    alignItems: 'center', justifyContent: 'center',
  },
  divider: {
    height: 1,
    backgroundColor: THEME.colors.surfaceMuted,
    marginVertical: 14,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    justifyContent: 'center',
  },
  tile: {
    // Sizing handled by the surrounding Animated.View wrapper (flexBasis 48%
    // + aspectRatio 1.3). The TouchableOpacity stretches to fill that box.
    width: '100%',
    height: '100%',
    borderRadius: 18,
    paddingVertical: 16,
    paddingHorizontal: 14,
    justifyContent: 'space-between',
    overflow: 'hidden',
  },
  tileChip: {
    width: 48, height: 48, borderRadius: 14,
    alignItems: 'center', justifyContent: 'center',
  },
  tileBadge: {
    position: 'absolute',
    top: 4, right: 4,
    width: 9, height: 9, borderRadius: 5,
    backgroundColor: THEME.colors.danger,
    borderWidth: 1.5, borderColor: THEME.colors.surface,
  },
  tileLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: THEME.colors.text,
    letterSpacing: 0.2,
  },
  logoutWrap: {
    marginTop: 18,
    alignItems: 'center',
  },
  logoutPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: THEME.colors.dangerLight,
    paddingHorizontal: 22,
    paddingVertical: 11,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: THEME.colors.dangerBorder,
  },
  logoutTxt: {
    fontSize: 14,
    fontWeight: '700',
    color: THEME.colors.danger,
    letterSpacing: 0.3,
  },
});

const t = staticStyles;

const d = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', flexDirection: 'row' },
  drawer: { width: '75%', maxWidth: 300, backgroundColor: THEME.colors.surface, paddingHorizontal: 20, paddingBottom: 30 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 20 },
  avatar: { width: 46, height: 46, borderRadius: 23, backgroundColor: THEME.colors.primary, justifyContent: 'center', alignItems: 'center' },
  avatarImage: { width: 46, height: 46, borderRadius: 23, borderWidth: 2, borderColor: THEME.colors.primary },
  headerInfo: { flex: 1 },
  userName: { fontSize: 16, fontWeight: '700', color: THEME.colors.text },
  userRole: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 2, textTransform: 'capitalize' },
  divider: { height: 1, backgroundColor: THEME.colors.surfaceMuted, marginVertical: 12 },
  menuItem: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14, paddingHorizontal: 4 },
  menuLabel: { flex: 1, fontSize: 15, fontWeight: '500', color: THEME.colors.textBody },
  appName: { fontSize: 12, color: THEME.colors.textMuted, textAlign: 'center' },
});

// ── Tab Layout ─────────────────────────────────────────────
export default function TabsLayout() {
  const { user, logout } = useAuth();
  const router = useRouter();
  usePushNotifications();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [showLogoutModal, setShowLogoutModal] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  // iter-266: red-dot count of cases waiting for THIS user's faculty
  // approval (Supervisor / Implant In-Charge / Administrator). Rendered
  // as a badge on the "Cases" tab so reviewers spot pending work
  // without opening the tab. Refreshes alongside unread notifications.
  const [pendingApprovalCount, setPendingApprovalCount] = useState(0);
  // Red-dot indicator on the hamburger + "My Profile" row when the user has
  // unseen changelog entries. Cleared when they ack (/whatsnew GET returns 0).
  const [hasUnseenWhatsNew, setHasUnseenWhatsNew] = useState(false);
  // Red-dot indicator for Discussion Forum activity since user's last visit.
  const [hasUnreadForum, setHasUnreadForum] = useState(false);

  const role = user?.role;
  const isAdmin = role === 'administrator' || role === 'implant_incharge' || role === 'super_admin';
  const isNurse = role === 'nurse';
  const isSuperAdmin = role === 'super_admin';
  const isOrgAdmin = !!user?.is_admin;

  // Referrals only make sense once the org has 2+ departments to refer
  // between — drives hiding the drawer tile entirely otherwise.
  const [hasMultipleDepartments, setHasMultipleDepartments] = useState(false);
  useEffect(() => {
    if (isSuperAdmin || !user) return;
    api.get('/departments')
      .then((res) => setHasMultipleDepartments((res.data?.departments || []).length > 1))
      .catch(() => {});
  }, [isSuperAdmin, user]);

  const fetchUnreadCount = useCallback(async () => {
    try {
      const res = await api.get('/notifications/unread-count');
      setUnreadCount(res.data.count || 0);
    } catch {}
  }, []);

  // iter-266: pending-approval badge count for faculty roles.
  // Lightweight: re-uses the existing /procedures list. Filters for
  // pending_* statuses where the current user is the assigned
  // supervisor or implant in-charge. Skipped for nurses + students.
  const isFaculty = role === 'supervisor' || role === 'implant_incharge' || role === 'administrator' || role === 'super_admin';
  const fetchPendingApprovalCount = useCallback(async () => {
    if (!isFaculty) { setPendingApprovalCount(0); return; }
    try {
      const res = await api.get('/procedures');
      const list = Array.isArray(res.data) ? res.data : [];
      const PENDING = new Set(['pending_phase1', 'pending_phase2', 'pending_stage2_surgical', 'pending_phase4_step1', 'pending_phase4_step2']);
      const count = list.filter((p: any) =>
        PENDING.has(p.status) && (p.supervisor_id === user?.id || p.implant_incharge_id === user?.id)
      ).length;
      setPendingApprovalCount(count);
    } catch {
      setPendingApprovalCount(0);
    }
  }, [isFaculty, user?.id]);

  const fetchWhatsNewIndicator = useCallback(async () => {
    try {
      const res = await api.get('/whatsnew');
      setHasUnseenWhatsNew((res.data?.entries || []).length > 0);
    } catch {
      setHasUnseenWhatsNew(false);
    }
  }, []);

  const fetchForumUnread = useCallback(async () => {
    if (isNurse) { setHasUnreadForum(false); return; }
    try {
      const res = await api.get('/forum/unread-summary');
      setHasUnreadForum(!!res.data?.has_unread);
    } catch {
      setHasUnreadForum(false);
    }
  }, [isNurse]);

  useEffect(() => {
    fetchUnreadCount();
    fetchWhatsNewIndicator();
    fetchForumUnread();
    fetchPendingApprovalCount();
    const interval = setInterval(() => {
      fetchUnreadCount();
      fetchForumUnread();
      fetchPendingApprovalCount();
    }, 30000);
    return () => clearInterval(interval);
  }, [fetchUnreadCount, fetchWhatsNewIndicator, fetchForumUnread, fetchPendingApprovalCount]);

  // Re-check on drawer open (catches the case where user opens What's new from
  // Profile, taps "Got it" elsewhere, then returns).
  useEffect(() => {
    if (drawerOpen) { fetchWhatsNewIndicator(); fetchForumUnread(); }
  }, [drawerOpen, fetchWhatsNewIndicator, fetchForumUnread]);

  const roleName = clinicRoleLabel(role) || ((role || '').replace(/_/g, ' '));

  const handleNavigate = (route: string) => {
    setTimeout(() => router.push(route as any), 100);
  };

  const handleLogout = () => {
    setShowLogoutModal(true);
  };

  // Header menu button (hamburger) — red dot appears when there are unseen
  // What's-new entries (cleared on ack via GET /whatsnew returning empty).
  const HeaderLeft = () => (
    <View style={{ backgroundColor: THEME.colors.surface, paddingLeft: 8, height: '100%', justifyContent: 'center' }}>
      <TouchableOpacity accessibilityRole="button"
        ref={tourTarget('hamburger-btn')}
        onPress={() => { tapLight(); setDrawerOpen(true); }}
        style={{
          width: 44,
          height: 44,
          justifyContent: 'center',
          alignItems: 'center',
          backgroundColor: THEME.colors.surface,
          borderRadius: 22,
        }}
        testID="hamburger-btn"
        accessibilityLabel={(hasUnseenWhatsNew || hasUnreadForum) ? "Open menu, new updates" : "Open menu"}
        // @ts-ignore - RNW passes through
        data-testid="hamburger-btn"
      >
        <View>
          <Ionicons name="menu" size={28} color={THEME.colors.primary} />
          {(hasUnseenWhatsNew || hasUnreadForum) && (
            <View style={badgeStyles.reddot} data-testid="profile-whatsnew-reddot" />
          )}
        </View>
      </TouchableOpacity>
    </View>
  );

  const HeaderRight = () => (
    <View style={{ backgroundColor: THEME.colors.surface, paddingRight: 8, height: '100%', flexDirection: 'row', alignItems: 'center' }}>
      {/* UI/UX plan item 6: global case search */}
      <TouchableOpacity accessibilityRole="button"
        accessibilityLabel="Search cases"
        ref={tourTarget('header-search-btn')}
        onPress={() => { tapLight(); router.push('/search' as any); }}
        style={{ width: 44, height: 44, justifyContent: 'center', alignItems: 'center' }}
        testID="header-search-btn"
      >
        <Ionicons name="search-outline" size={24} color={THEME.colors.primary} />
      </TouchableOpacity>
      <TouchableOpacity accessibilityRole="button"
        ref={tourTarget('header-notification-btn')}
        onPress={() => { tapLight(); router.push('/(tabs)/notifications'); }}
        style={{
          width: 44,
          height: 44,
          justifyContent: 'center',
          alignItems: 'center',
          backgroundColor: THEME.colors.surface,
          borderRadius: 22,
        }}
        testID="header-notification-btn"
        accessibilityLabel={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : "Notifications"}
      >
        <View>
          <Ionicons name="notifications-outline" size={24} color={THEME.colors.primary} />
          {unreadCount > 0 && (
            <View style={[badgeStyles.badge, { top: -4, right: -4 }]} data-testid="header-alerts-badge">
              <Text style={badgeStyles.badgeText}>
                {unreadCount > 99 ? '99+' : unreadCount}
              </Text>
            </View>
          )}
        </View>
      </TouchableOpacity>
    </View>
  );

  return (
    <>
      {/* UI/UX plan item 7: first-login tour (once per user per device) */}
      <CoachMarkTour userId={user ? String((user as any).id || (user as any)._id || '') : null} />
      <DrawerMenu
        visible={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        isAdmin={isAdmin}
        isNurse={isNurse}
        isSuperAdmin={isSuperAdmin}
        isOrgAdmin={isOrgAdmin}
        hasMultipleDepartments={hasMultipleDepartments}
        userName={user?.name || user?.username || ''}
        userRole={roleName}
        profilePhoto={user?.profile_photo || null}
        onNavigate={handleNavigate}
        onLogout={handleLogout}
        hasUnseenWhatsNew={hasUnseenWhatsNew}
        hasUnreadForum={hasUnreadForum}
        tutorAllowed={canUseTutor(user)}
      />
      <Tabs
        tabBar={(props) => <GlassTabBar {...props} />}
        screenOptions={{
          tabBarActiveTintColor: THEME.colors.primary,
          tabBarInactiveTintColor: THEME.colors.textMuted,
          headerShown: true,
          headerLeftContainerStyle: { paddingLeft: 0, marginLeft: 0 },
          headerRightContainerStyle: { paddingRight: 0, marginRight: 0 },
          headerStyle: { backgroundColor: THEME.colors.surface },
          headerLeft: () => <HeaderLeft />,
          headerRight: () => <HeaderRight />,
          headerTitle: () => (
            <Text style={{ fontSize: 20, fontWeight: '900', color: THEME.colors.primary, letterSpacing: 0.6 }}>
              Implanr
            </Text>
          ),
          headerTitleAlign: 'center',
        }}
      >
        <Tabs.Screen
          name="dashboard"
          options={{
            title: 'Home',
            tabBarIcon: ({ color, focused }) => (
              <GlassTabIcon focused={focused}>
                <Ionicons name={focused ? 'home' : 'home-outline'} size={21} color={color} />
              </GlassTabIcon>
            ),
          }}
        />
        <Tabs.Screen
          name="new-procedure"
          options={{
            title: 'New Case',
            tabBarIcon: ({ color, focused }) => (
              <GlassTabIcon focused={focused}>
                <Ionicons name="document-text-outline" size={21} color={color} />
              </GlassTabIcon>
            ),
            href: isNurse ? null : '/new-procedure',
            headerShown: false,
            tabBarStyle: { display: 'none' },
          }}
        />
        <Tabs.Screen
          name="implant-selection"
          options={{
            title: 'Implant',
            tabBarIcon: ({ color, focused }) => (
              <GlassTabIcon focused={focused}>
                <ImplantIcon size={23} color={color} />
              </GlassTabIcon>
            ),
            href: isNurse ? null : '/implant-selection',
          }}
        />
        <Tabs.Screen
          name="procedures"
          options={{
            title: isNurse ? 'Cases' : 'My Cases',
            tabBarIcon: ({ color, focused }) => (
              <GlassTabIcon focused={focused}>
                <Ionicons name={focused ? 'folder-open' : 'folder-open-outline'} size={21} color={color} />
                {pendingApprovalCount > 0 && (
                  <View style={badgeStyles.badge} data-testid="cases-pending-badge">
                    <Text style={badgeStyles.badgeText}>
                      {pendingApprovalCount > 99 ? '99+' : pendingApprovalCount}
                    </Text>
                  </View>
                )}
              </GlassTabIcon>
            ),
          }}
          listeners={{
            tabPress: () => { setTimeout(fetchPendingApprovalCount, 1000); },
          }}
        />
        <Tabs.Screen
          name="notifications"
          options={{
            title: 'Alerts',
            href: null,
            headerRight: () => <View style={{ width: 48 }} />,
          }}
        />
        {/* Hidden from bottom bar — accessible via side drawer */}
        <Tabs.Screen
          name="user-management"
          options={{
            title: 'Users',
            href: null,
            headerShown: false,
            tabBarStyle: { display: 'none' },
          }}
        />
        <Tabs.Screen
          name="profile"
          options={{
            title: 'Profile',
            tabBarIcon: ({ color, focused }) => (
              <GlassTabIcon focused={focused}>
                <Ionicons name={focused ? 'person' : 'person-outline'} size={21} color={color} />
              </GlassTabIcon>
            ),
          }}
        />
        <Tabs.Screen
          name="archived"
          options={{
            title: 'Archived Cases',
            href: null,
          }}
        />
      </Tabs>

      <LogoutConfirmModal
        visible={showLogoutModal}
        onClose={() => setShowLogoutModal(false)}
        onConfirm={async () => {
          setShowLogoutModal(false);
          await logout();
          router.replace('/auth/login');
        }}
      />
    </>
  );
}

const badgeStyles = StyleSheet.create({
  badge: {
    position: 'absolute',
    top: -4,
    right: -8,
    backgroundColor: THEME.colors.danger,
    borderRadius: 10,
    minWidth: 18,
    height: 18,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 4,
    borderWidth: 1.5,
    borderColor: THEME.colors.surface,
  },
  badgeText: {
    color: THEME.colors.textInverse,
    fontSize: 11,
    fontWeight: '700',
  },
  reddot: {
    position: 'absolute',
    top: -2,
    right: -2,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: THEME.colors.danger,
    borderWidth: 1.5,
    borderColor: THEME.colors.surface,
  },
  reddotInline: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: THEME.colors.danger,
    marginLeft: 6,
  },
});
