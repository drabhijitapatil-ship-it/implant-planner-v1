// Must run before any screen: makes Alert.alert confirmations work on web.
import '../utils/webAlertPolyfill';
import { useEffect } from 'react';
import AiConsentGate from '../components/AiConsentGate';
import { Stack, router, usePathname } from 'expo-router';
import { View } from 'react-native';
import * as SplashScreen from 'expo-splash-screen';
import { AuthProvider, useAuth } from '../contexts/AuthContext';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { TabletFrame } from '../components/TabletFrame';
import { useScreenCaptureProtection } from '../hooks/useScreenCaptureProtection';
import { useScreenshotPolicy } from '../hooks/useScreenshotPolicy';
import AttachPickerModalRoot from '../components/AttachPickerModal';
import UpdateBanner from '../components/UpdateBanner';
import OfflineBanner from '../components/OfflineBanner';
import ToastHost from '../components/ToastHost';
// Native splash hides as soon as the app mounts
SplashScreen.hideAsync().catch(() => {});

/**
 * ActivityTracker wraps the Stack and captures any touch anywhere in the app to
 * reset the session inactivity timer used by AuthContext. Also enables the
 * HIPAA screen-capture guard (FLAG_SECURE on Android / preventScreenCapture on
 * iOS) while the user is authenticated.
 *
 * iter-169: Touch/responder capture on the outer View doesn't fire when inner
 * ScrollView / TextInput consume the gesture, which caused mid-session
 * logouts. We now also record activity on every authenticated API call
 * (via `setOnActivity` in utils/api.ts). The inactivity auto-logout has since
 * been removed; recordActivity is kept as a harmless hook.
 */
function ActivityTracker({ children }: { children: React.ReactNode }) {
  const { recordActivity, user, loading } = useAuth();
  const pathname = usePathname();
  // Screenshot blocking follows the super admin's "Allow screenshots" switch
  // (on by default so users can attach screenshots to "Report an Issue").
  const screenshotsAllowed = useScreenshotPolicy(!!user);
  useScreenCaptureProtection(!!user && !screenshotsAllowed);

  useEffect(() => {
    SplashScreen.hideAsync().catch(() => {});
  }, []);

  useEffect(() => {
    if (loading) return;
    if (user) return;
    if (pathname === '/auth/login' || pathname.startsWith('/auth/')) return;
    router.replace('/auth/login');
  }, [loading, pathname, user]);

  return (
    <View
      style={{ flex: 1 }}
      onTouchStart={() => recordActivity()}
      onStartShouldSetResponderCapture={() => { recordActivity(); return false; }}
      onMoveShouldSetResponderCapture={() => { recordActivity(); return false; }}
    >
      {children}
    </View>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <AuthProvider>
        <TabletFrame>
          <ActivityTracker>
            <Stack screenOptions={{ headerShown: false }}>
              <Stack.Screen name="index" options={{ headerShown: false }} />
              <Stack.Screen name="auth/login" options={{ headerShown: false }} />
              <Stack.Screen name="search" options={{ headerShown: false, animation: 'fade' }} />
              <Stack.Screen name="notification-settings" options={{ headerShown: false }} />
              <Stack.Screen name="auth/register" options={{ headerShown: false }} />
              <Stack.Screen name="auth/request-access" options={{ headerShown: false }} />
              <Stack.Screen name="admin/access-requests" options={{ headerShown: false }} />
              <Stack.Screen name="admin/issue-reports" options={{ headerShown: false }} />
              <Stack.Screen name="admin/platform-analytics" options={{ headerShown: false }} />
              <Stack.Screen name="admin/ai-logs" options={{ headerShown: false }} />
              <Stack.Screen name="admin/torque-library" options={{ headerShown: false }} />
              <Stack.Screen name="report-issue" options={{ headerShown: false }} />
              <Stack.Screen name="admin/organizations/licences" options={{ headerShown: false }} />
              <Stack.Screen name="tutor/index" options={{ headerShown: false }} />
              <Stack.Screen name="tutor/[id]" options={{ headerShown: false }} />
              <Stack.Screen name="tutor/knowledge" options={{ headerShown: false }} />
              <Stack.Screen name="tutor/literature" options={{ headerShown: false }} />
              <Stack.Screen name="tutor/rulebook" options={{ headerShown: false }} />
              <Stack.Screen name="research/index" options={{ headerShown: false }} />
              <Stack.Screen name="research/new" options={{ headerShown: false }} />
              <Stack.Screen name="research/guide" options={{ headerShown: false }} />
              <Stack.Screen name="research/[id]/index" options={{ headerShown: false }} />
              <Stack.Screen name="research/[id]/eligibility" options={{ headerShown: false }} />
              <Stack.Screen name="research/[id]/variables" options={{ headerShown: false }} />
              <Stack.Screen name="research/[id]/schedule" options={{ headerShown: false }} />
              <Stack.Screen name="research/[id]/ethics" options={{ headerShown: false }} />
              <Stack.Screen name="research/[id]/team" options={{ headerShown: false }} />
              <Stack.Screen name="research/[id]/screening" options={{ headerShown: false }} />
              <Stack.Screen name="research/[id]/results" options={{ headerShown: false }} />
              <Stack.Screen name="research/[id]/queries" options={{ headerShown: false }} />
              <Stack.Screen name="research/[id]/synopsis" options={{ headerShown: false }} />
              <Stack.Screen name="research/[id]/blind-queue" options={{ headerShown: false }} />
              <Stack.Screen name="research/[id]/amendments" options={{ headerShown: false }} />
              <Stack.Screen name="research/[id]/audit" options={{ headerShown: false }} />
              <Stack.Screen name="research/inclusion/[rid]" options={{ headerShown: false }} />
              <Stack.Screen name="research/enrolment/[eid]" options={{ headerShown: false }} />
              <Stack.Screen name="research/review/index" options={{ headerShown: false }} />
              <Stack.Screen name="research/review/new" options={{ headerShown: false }} />
              <Stack.Screen name="research/review/access" options={{ headerShown: false }} />
              <Stack.Screen name="research/review/[rid]/index" options={{ headerShown: false }} />
              <Stack.Screen name="research/review/[rid]/protocol" options={{ headerShown: false }} />
              <Stack.Screen name="research/review/[rid]/search" options={{ headerShown: false }} />
              <Stack.Screen name="research/review/[rid]/dedup" options={{ headerShown: false }} />
              <Stack.Screen name="research/review/[rid]/screening" options={{ headerShown: false }} />
              <Stack.Screen name="research/review/[rid]/studies" options={{ headerShown: false }} />
              <Stack.Screen name="research/review/[rid]/study/[sid]" options={{ headerShown: false }} />
              <Stack.Screen name="research/review/[rid]/analysis" options={{ headerShown: false }} />
              <Stack.Screen name="research/review/[rid]/grade" options={{ headerShown: false }} />
              <Stack.Screen name="research/review/[rid]/report" options={{ headerShown: false }} />
              <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
              <Stack.Screen name="super-admin-dashboard" options={{ headerShown: false }} />
              <Stack.Screen name="procedures/album/[id]" options={{ headerShown: false }} />
              <Stack.Screen name="torque-wrenches" options={{ headerShown: false }} />
              <Stack.Screen name="admin/photo-protocol" options={{ headerShown: false }} />
              <Stack.Screen name="procedures/[id]" options={{ headerShown: false }} />
              <Stack.Screen name="procedures/submit-phase2/[id]" options={{ headerShown: false }} />
              <Stack.Screen name="procedures/submit-stage2-surgical/[id]" options={{ headerShown: false }} />
              <Stack.Screen name="procedures/submit-stage2-prosthetic/[id]" options={{ headerShown: false }} />
              <Stack.Screen name="procedures/submit-phase4-step2/[id]" options={{ headerShown: false }} />
              <Stack.Screen name="procedures/consent-sign/[id]" options={{ headerShown: false }} />
              <Stack.Screen name="legal/privacy-policy" options={{ headerShown: false }} />
              <Stack.Screen name="legal/terms" options={{ headerShown: false }} />
              <Stack.Screen name="onboarding" options={{ headerShown: false }} />
              <Stack.Screen name="help-workflow" options={{ headerShown: false }} />
              <Stack.Screen name="whatsnew" options={{ headerShown: false }} />
              <Stack.Screen name="delete-account" options={{ headerShown: false }} />
              <Stack.Screen name="maintenance" options={{ headerShown: false }} />
              <Stack.Screen name="admin/mark-left" options={{ headerShown: false }} />
              <Stack.Screen name="admin/case-id" options={{ headerShown: false }} />
              <Stack.Screen name="admin/audit-log" options={{ headerShown: false }} />
              <Stack.Screen name="admin/departments" options={{ headerShown: false }} />
              <Stack.Screen name="admin/department-stats" options={{ headerShown: false }} />
              <Stack.Screen name="subscription" options={{ headerShown: false }} />
              <Stack.Screen name="referrals" options={{ headerShown: false }} />
              <Stack.Screen name="admin/implant-catalog" options={{ headerShown: false }} />
              <Stack.Screen name="admin/implant-library" options={{ headerShown: false }} />
              <Stack.Screen name="admin/subscription-plans" options={{ headerShown: false }} />
              <Stack.Screen name="admin/implant-catalog-edit" options={{ headerShown: false }} />
              <Stack.Screen name="admin/implant-compare" options={{ headerShown: false }} />
              <Stack.Screen name="ask-implanr" options={{ headerShown: false }} />
              <Stack.Screen name="admin/student/[id]" options={{ headerShown: false }} />
              <Stack.Screen name="admin/supervisor/[id]" options={{ headerShown: false }} />
              <Stack.Screen name="forum/index" options={{ headerShown: false }} />
              <Stack.Screen name="forum/[threadId]" options={{ headerShown: false }} />
              <Stack.Screen name="forum/chat/index" options={{ headerShown: false }} />
              <Stack.Screen name="forum/chat/create" options={{ headerShown: false }} />
              <Stack.Screen name="forum/chat/[groupId]" options={{ headerShown: false }} />
              <Stack.Screen name="admin/survival-analytics" options={{ headerShown: false }} />
              <Stack.Screen name="procedures/survival-review/[id]" options={{ headerShown: false }} />
              <Stack.Screen name="admin/backfill-timeline" options={{ headerShown: false }} />
              <Stack.Screen name="analytics/procedure-overview" options={{ headerShown: false }} />
              <Stack.Screen name="analytics/advanced" options={{ headerShown: false }} />
              <Stack.Screen name="analytics/guide" options={{ headerShown: false }} />
            </Stack>
            <AttachPickerModalRoot />
            <AiConsentGate />
          </ActivityTracker>
          <UpdateBanner />
          <OfflineBanner />
          <ToastHost />
        </TabletFrame>
      </AuthProvider>
    </GestureHandlerRootView>
  );
}
