import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Alert,
  Image,
  ActivityIndicator,
  Modal,
  TextInput,
  KeyboardAvoidingView,
  Keyboard,
  Platform,
  Switch,
} from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { requestAiConsent } from '../../utils/api';
import { saveAiConsent } from '../../components/AiConsentGate';
import ScrollView from '@/components/KeyboardAwareScrollView';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../../contexts/AuthContext';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import BackToDashboard from '../../components/BackToDashboard';
import * as ImagePicker from 'expo-image-picker';
import api from '../../utils/api';
import LogoutConfirmModal from '../../components/LogoutConfirmModal';
import { appVersionLabel } from '../../utils/appVersion';
import PhotoOptionsModal from '../../components/PhotoOptionsModal';
import PasswordRequirements, { isPasswordValid } from '../../components/PasswordRequirements';
import AssistantLogbookCard from '../../components/AssistantLogbookCard';
import InstitutionNameSetting from '../../components/InstitutionNameSetting';
import { HIDE_COMMERCE } from '../../utils/storePolicy';
import { TAB_BAR_CLEARANCE } from "../../constants/tabBar";
import { notify } from '../../utils/toast';
import ToastHost from '../../components/ToastHost';
import { replayTour } from '../../utils/tour';

const RESEND_COOLDOWN_SECONDS = 60;

export default function ProfileScreen() {
  const { user, logout, updateProfilePhoto, refreshUser } = useAuth();
  const [aiSaving, setAiSaving] = useState(false);
  // Profile → Privacy → AI features. Turning ON shows the full consent
  // screen (what is sent / to whom / why) before anything is allowed.
  const toggleAiConsent = async (next: boolean) => {
    setAiSaving(true);
    try {
      if (next) {
        await requestAiConsent();
      } else {
        await saveAiConsent(false);
        await refreshUser().catch(() => null);
      }
    } catch {
      notify('Error', 'Could not update your AI preference. Please try again.');
    } finally {
      setAiSaving(false);
    }
  };
  const router = useRouter();
  const [uploading, setUploading] = useState(false);
  const [org, setOrg] = useState<any>(null);
  const [showLogoutModal, setShowLogoutModal] = useState(false);
  const [showPhotoModal, setShowPhotoModal] = useState(false);
  const isIncharge = user?.role === 'implant_incharge';
  const isOrgAdmin = !!user?.is_admin;

  const fetchOrg = async () => {
    try {
      const res = await api.get('/organizations/me');
      setOrg(res.data?.organization || null);
    } catch {
      // Non-fatal: org section just won't render.
    }
  };
  useEffect(() => { fetchOrg(); }, []);

  // Department name — any org member can list departments (needed for the
  // assignment pickers elsewhere), so a student/supervisor tagged to a
  // department can see which one here even though the admin-only Users tab
  // (which already shows this per-user) is invisible to them.
  const [departmentName, setDepartmentName] = useState<string | null>(null);
  useEffect(() => {
    if (!user?.department_id) { setDepartmentName(null); return; }
    api.get('/departments')
      .then(res => {
        const match = (res.data?.departments || []).find((d: any) => d.id === user.department_id);
        setDepartmentName(match?.name || null);
      })
      .catch(() => setDepartmentName(null));
  }, [user?.department_id]);

  // Change password — same OTP-verify flow as forgot-password, just pinned
  // to the logged-in user's own email (no email-entry step needed).
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [pwStage, setPwStage] = useState<'sending' | 'code' | 'resetting'>('sending');
  const [pwOtp, setPwOtp] = useState('');
  const [pwNew, setPwNew] = useState('');
  const [pwConfirm, setPwConfirm] = useState('');
  const [pwShowNew, setPwShowNew] = useState(false);
  const [pwShowConfirm, setPwShowConfirm] = useState(false);
  const [pwErrors, setPwErrors] = useState<Record<string, string>>({});
  const [pwCooldown, setPwCooldown] = useState(0);
  const pwTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => () => { if (pwTimerRef.current) clearInterval(pwTimerRef.current); }, []);

  const startPwCooldown = () => {
    setPwCooldown(RESEND_COOLDOWN_SECONDS);
    if (pwTimerRef.current) clearInterval(pwTimerRef.current);
    pwTimerRef.current = setInterval(() => {
      setPwCooldown((c) => {
        if (c <= 1) {
          if (pwTimerRef.current) clearInterval(pwTimerRef.current);
          return 0;
        }
        return c - 1;
      });
    }, 1000);
  };

  const sendPasswordOtp = async () => {
    if (!user?.email) return;
    setPwStage('sending');
    try {
      await api.post('/auth/forgot-password', { email: user.email });
      setPwStage('code');
      startPwCooldown();
    } catch {
      notify('Error', 'Could not send verification code. Try again.');
      setShowPasswordModal(false);
    }
  };

  const openPasswordModal = () => {
    setPwOtp('');
    setPwNew('');
    setPwConfirm('');
    setPwErrors({});
    setShowPasswordModal(true);
    sendPasswordOtp();
  };

  const handleResendPwOtp = () => {
    if (pwCooldown > 0) return;
    sendPasswordOtp();
  };

  const handleUpdatePassword = async () => {
    const e: Record<string, string> = {};
    if (pwOtp.length !== 6) e.otp = 'Enter the 6-digit code';
    if (!pwNew) e.newPassword = 'Password is required';
    else if (!isPasswordValid(pwNew, user?.name)) e.newPassword = 'Password does not meet all requirements';
    if (pwNew !== pwConfirm) e.confirmPassword = 'Passwords do not match';
    setPwErrors(e);
    if (Object.keys(e).length > 0) return;

    setPwStage('resetting');
    try {
      await api.post('/auth/reset-password', {
        email: user?.email,
        otp: pwOtp,
        new_password: pwNew,
      });
      setShowPasswordModal(false);
      Alert.alert(
        'Password Updated',
        'Your password has been changed. Please sign in again with your new password.',
        [{ text: 'OK', onPress: async () => { await logout(); router.replace('/auth/login'); } }]
      );
    } catch (err: any) {
      const detail = err.response?.data?.detail;
      notify('Error', typeof detail === 'string' ? detail : 'Could not update password. Try again.');
      setPwStage('code');
    }
  };

  const handleLogout = () => {
    setShowLogoutModal(true);
  };

  const handlePickImage = async () => {
    // Request permission
    // System photo picker needs no media-library permission (Play policy: READ_MEDIA_* removed).

    // Pick image
    // allowsEditing intentionally omitted: chaining PHPicker → the native
    // crop screen hangs/blanks on iOS Simulator (Apple/Expo-side bug, not
    // fixable here — real devices are typically fine). Display-side square
    // crop (borderRadius + resizeMode cover) already handles non-square
    // source images.
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.5,
      base64: true,
    });

    console.log('[handlePickImage] result:', JSON.stringify({ canceled: result.canceled, hasAsset: !!result.assets?.[0], hasBase64: !!result.assets?.[0]?.base64 }));
    if (result.canceled) return;
    if (!result.assets?.[0]?.base64) {
      // Picker returned but no base64 came back — surface this instead of
      // silently no-op'ing, which looks identical to "the button does nothing".
      notify('Could not read photo', 'That photo could not be loaded. Please try a different one.');
      return;
    }
    setUploading(true);
    try {
      const base64Image = `data:image/jpeg;base64,${result.assets[0].base64}`;
      await updateProfilePhoto(base64Image);
      notify('Success', 'Profile photo updated successfully!');
    } catch (error: any) {
      notify('Error', error.message || 'Failed to upload photo');
    } finally {
      setUploading(false);
    }
  };

  const handleTakePhoto = async () => {
    // Request camera permission
    const permissionResult = await ImagePicker.requestCameraPermissionsAsync();
    
    if (!permissionResult.granted) {
      notify('Permission Required', 'Please allow access to your camera to take a profile picture.');
      return;
    }

    // Take photo
    const result = await ImagePicker.launchCameraAsync({
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.5,
      base64: true,
    });

    console.log('[handleTakePhoto] result:', JSON.stringify({ canceled: result.canceled, hasAsset: !!result.assets?.[0], hasBase64: !!result.assets?.[0]?.base64 }));
    if (result.canceled) return;
    if (!result.assets?.[0]?.base64) {
      notify('Could not read photo', 'That photo could not be loaded. Please try again.');
      return;
    }
    setUploading(true);
    try {
      const base64Image = `data:image/jpeg;base64,${result.assets[0].base64}`;
      await updateProfilePhoto(base64Image);
      notify('Success', 'Profile photo updated successfully!');
    } catch (error: any) {
      notify('Error', error.message || 'Failed to upload photo');
    } finally {
      setUploading(false);
    }
  };

  const showPhotoOptions = () => {
    setShowPhotoModal(true);
  };

  const getRoleLabel = (role: string) => {
    switch (role) {
      case 'student':
        return 'Postgraduate Student';
      case 'supervisor':
        return 'Supervisor';
      case 'administrator':
        return 'Administrator (Supervisor + Implant Incharge)';
      case 'implant_incharge':
        return 'Implant Incharge';
      case 'nurse':
        return 'Nurse';
      case 'super_admin':
        return 'Super Admin';
      default:
        return role;
    }
  };

  const getRoleColor = (role: string) => {
    switch (role) {
      case 'administrator':
        return '#9C27B0';
      case 'supervisor':
        return '#2196F3';
      case 'implant_incharge':
        return '#FF9800';
      case 'student':
        return '#4CAF50';
      case 'nurse':
        return '#E91E63';
      case 'super_admin':
        return '#212121';
      default:
        return '#757575';
    }
  };

  return (
    <View style={styles.container}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: TAB_BAR_CLEARANCE }}>
        {/* Header Block */}
        <View style={styles.profileHeader}>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Change profile photo" 
            style={styles.avatarContainer} 
            onPress={showPhotoOptions}
            disabled={uploading}
          >
            {uploading ? (
              <View style={styles.avatarPlaceholder}>
                <ActivityIndicator size="large" color="#007AFF" />
              </View>
            ) : user?.profile_photo ? (
              <Image 
                source={{ uri: user.profile_photo }} 
                style={styles.avatarImage}
              />
            ) : (
              <View style={styles.avatarPlaceholder}>
                <Ionicons name="person" size={54} color="#94A3B8" />
              </View>
            )}
            <View style={styles.cameraIconContainer}>
              <Ionicons name="camera" size={16} color="#FFF" />
            </View>
          </TouchableOpacity>
          
          <Text style={styles.userName}>{user?.name}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 }}>
            <View style={[styles.roleBadge, { backgroundColor: getRoleColor(user?.role || '') }]}>
              <Text style={styles.roleText}>{getRoleLabel(user?.role || '')}</Text>
            </View>
            {isOrgAdmin && (
              <View
                style={[styles.roleBadge, { backgroundColor: '#B8860B' }]}
                data-testid="profile-org-admin-badge"
              >
                <Text style={styles.roleText}>ORG ADMIN</Text>
              </View>
            )}
          </View>
        </View>

        {/* Section: Account Information */}
        <View style={styles.section}>
          <Text accessibilityRole="header" style={styles.sectionTitle}>Account Information</Text>
          
          <View style={styles.rowItem}>
            <View style={[styles.iconBadge, { backgroundColor: '#EFF6FF' }]}>
              <Ionicons name="mail" size={20} color="#1D4ED8" />
            </View>
            <View style={styles.rowContent}>
              <Text style={styles.rowLabel}>Email</Text>
              <Text style={styles.rowValue}>{user?.email}</Text>
            </View>
          </View>

          <View style={styles.rowItem}>
            <View style={[styles.iconBadge, { backgroundColor: '#EEF2F6' }]}>
              <Ionicons name="shield-checkmark" size={20} color="#475569" />
            </View>
            <View style={styles.rowContent}>
              <Text style={styles.rowLabel}>Role</Text>
              <Text style={styles.rowValue} data-testid="profile-role-value">
                {getRoleLabel(user?.role || '')}{isOrgAdmin ? ' (Org Admin)' : ''}
              </Text>
            </View>
          </View>

          {org && (
            <View style={(isIncharge || isOrgAdmin || departmentName) ? styles.rowItem : [styles.rowItem, styles.rowItemLast]}>
              <View style={[styles.iconBadge, { backgroundColor: '#E0F2F1' }]}>
                <Ionicons name="business" size={20} color="#00695C" />
              </View>
              <View style={styles.rowContent}>
                <Text style={styles.rowLabel}>Organization</Text>
                <Text style={styles.rowValue}>{org.name}</Text>
              </View>
              {org.logo ? (
                <Image source={{ uri: org.logo }} style={{ width: 36, height: 36, borderRadius: 8 }} />
              ) : null}
            </View>
          )}

          {departmentName && (
            <View style={(isIncharge || isOrgAdmin) ? styles.rowItem : [styles.rowItem, styles.rowItemLast]} data-testid="profile-department-row">
              <View style={[styles.iconBadge, { backgroundColor: '#EDE7F6' }]}>
                <Ionicons name="home-outline" size={20} color="#5E35B1" />
              </View>
              <View style={styles.rowContent}>
                <Text style={styles.rowLabel}>Department</Text>
                <Text style={styles.rowValue}>{departmentName}</Text>
              </View>
            </View>
          )}

          {/* Organization Settings (scheduling, logo, etc.) — Implant In-Charge only. */}
          {(isIncharge || isOrgAdmin) && (
            <TouchableOpacity accessibilityRole="button"
              style={isOrgAdmin ? styles.rowItem : [styles.rowItem, styles.rowItemLast]}
              onPress={() => router.push('/admin/scheduling-settings')}
              data-testid="profile-org-settings-btn"
            >
              <View style={[styles.iconBadge, { backgroundColor: '#EEF2F6' }]}>
                <Ionicons name="settings-outline" size={20} color="#475569" />
              </View>
              <View style={styles.rowContent}>
                <Text style={styles.rowLabel}>Settings</Text>
                <Text style={styles.rowValue}>
                  {isOrgAdmin ? 'Organization logo, scheduling, screenshots & more' : 'Organization logo, scheduling & more'}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
            </TouchableOpacity>
          )}

          {/* Departments — org admin only (the org founder, not every Implant In-Charge). */}
          {isOrgAdmin && (
            <TouchableOpacity accessibilityRole="button"
              style={styles.rowItem}
              onPress={() => router.push('/admin/departments' as any)}
              data-testid="profile-departments-btn"
            >
              <View style={[styles.iconBadge, { backgroundColor: '#E3F2FD' }]}>
                <Ionicons name="business-outline" size={20} color="#1565C0" />
              </View>
              <View style={styles.rowContent}>
                <Text style={styles.rowLabel}>Departments and Units</Text>
                <Text style={styles.rowValue}>Create departments or units &amp; assign Incharges</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
            </TouchableOpacity>
          )}

          {/* Subscription — org admin only, view-only (managing the plan itself is a
              super_admin action from the platform side). */}
          {isOrgAdmin && !HIDE_COMMERCE && (
            <TouchableOpacity accessibilityRole="button"
              style={[styles.rowItem, styles.rowItemLast]}
              onPress={() => router.push('/subscription' as any)}
              data-testid="profile-subscription-btn"
            >
              <View style={[styles.iconBadge, { backgroundColor: '#E0F2F1' }]}>
                <Ionicons name="card-outline" size={20} color="#00695C" />
              </View>
              <View style={styles.rowContent}>
                <Text style={styles.rowLabel}>Subscription</Text>
                <Text style={styles.rowValue}>Plan, trial status &amp; usage limits</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
            </TouchableOpacity>
          )}
        </View>

        {/* Section: Profile Photo */}
        <View style={styles.section}>
          <Text accessibilityRole="header" style={styles.sectionTitle}>Profile Photo</Text>

          <TouchableOpacity accessibilityRole="button" style={[styles.rowItem, styles.rowItemLast]} onPress={showPhotoOptions}>
            <View style={[styles.iconBadge, { backgroundColor: '#E8F5E9' }]}>
              <Ionicons name="image" size={20} color="#2E7D32" />
            </View>
            <Text style={styles.photoButtonText}>Change Profile Photo</Text>
            <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
          </TouchableOpacity>
        </View>

        {/* Section: Security */}
        <View style={styles.section}>
          <Text accessibilityRole="header" style={styles.sectionTitle}>Security</Text>

          <TouchableOpacity accessibilityRole="button" style={[styles.rowItem, styles.rowItemLast]} onPress={openPasswordModal} data-testid="change-password-btn">
            <View style={[styles.iconBadge, { backgroundColor: '#FFF8E1' }]}>
              <Ionicons name="key" size={20} color="#F57F17" />
            </View>
            <Text style={styles.photoButtonText}>Change Password</Text>
            <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
          </TouchableOpacity>
        </View>

        {user?.role === 'student' && (
          <View style={styles.section} testID="training-records-section" data-testid="training-records-section">
            <Text accessibilityRole="header" style={styles.sectionTitle}>Training Records</Text>
            <AssistantLogbookCard />
          </View>
        )}
        
        {/* Section: Help */}
        <View style={styles.section}>
          <Text accessibilityRole="header" style={styles.sectionTitle}>Help</Text>
          <TouchableOpacity accessibilityRole="button"
            style={styles.rowItem}
            onPress={() => router.push('/help-workflow?mode=review')}
            data-testid="link-how-it-works"
            testID="link-how-it-works"
          >
            <View style={[styles.iconBadge, { backgroundColor: '#E8EAF6' }]}>
              <Ionicons name="help-circle" size={20} color="#3F51B5" />
            </View>
            <Text style={styles.photoButtonText}>How it works</Text>
            <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
          </TouchableOpacity>
          <TouchableOpacity accessibilityRole="button"
            style={styles.rowItem}
            onPress={() => { router.push('/(tabs)/dashboard' as any); setTimeout(replayTour, 700); }}
            data-testid="link-replay-tour"
            testID="link-replay-tour"
          >
            <View style={[styles.iconBadge, { backgroundColor: '#E0F2F1' }]}>
              <Ionicons name="navigate-circle-outline" size={20} color="#00796B" />
            </View>
            <Text style={styles.photoButtonText}>Replay app tour</Text>
            <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
          </TouchableOpacity>
          <TouchableOpacity accessibilityRole="button"
            style={styles.rowItem}
            onPress={() => router.push('/notification-settings' as any)}
            testID="link-notification-settings"
          >
            <View style={[styles.iconBadge, { backgroundColor: '#FFF3E0' }]}>
              <Ionicons name="notifications-outline" size={20} color="#E65100" />
            </View>
            <Text style={styles.photoButtonText}>Notification settings</Text>
            <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
          </TouchableOpacity>
          <TouchableOpacity accessibilityRole="button"
            style={styles.rowItem}
            onPress={() => router.push('/analytics/guide')}
            data-testid="link-analytics-guide"
            testID="link-analytics-guide"
          >
            <View style={[styles.iconBadge, { backgroundColor: '#E3F2FD' }]}>
              <Ionicons name="stats-chart-outline" size={20} color="#1565C0" />
            </View>
            <Text style={styles.photoButtonText}>Analytics guide</Text>
            <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
          </TouchableOpacity>
          <TouchableOpacity accessibilityRole="button"
            style={[styles.rowItem, styles.rowItemLast]}
            onPress={() => router.push('/whatsnew?mode=history')}
            data-testid="link-whats-new"
            testID="link-whats-new"
          >
            <View style={[styles.iconBadge, { backgroundColor: '#FFF3E0' }]}>
              <Ionicons name="sparkles" size={20} color="#E65100" />
            </View>
            <Text style={styles.photoButtonText}>What's new</Text>
            <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
          </TouchableOpacity>
        </View>

        {/* Section: Compliance (Admins / Incharges) */}
        {(user?.role === 'implant_incharge' || user?.role === 'administrator' || user?.role === 'super_admin') && (
          <View style={styles.section}>
            <Text accessibilityRole="header" style={styles.sectionTitle}>Compliance</Text>
             <InstitutionNameSetting />
            <TouchableOpacity accessibilityRole="button"
              style={styles.rowItem}
              onPress={() => router.push('/admin/audit-log')}
              data-testid="link-audit-log"
              testID="link-audit-log"
            >
              <View style={[styles.iconBadge, { backgroundColor: '#F1F8E9' }]}>
                <Ionicons name="shield" size={20} color="#558B2F" />
              </View>
              <Text style={styles.photoButtonText}>Audit log</Text>
              <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button"
              style={styles.rowItem}
              onPress={() => router.push('/admin/backfill-timeline' as any)}
              data-testid="link-backfill-timeline"
              testID="link-backfill-timeline"
            >
              <View style={[styles.iconBadge, { backgroundColor: '#E3F2FD' }]}>
                <Ionicons name="calendar" size={20} color="#1565C0" />
              </View>
              <Text style={styles.photoButtonText}>Backfill treatment timeline</Text>
              <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button"
              style={styles.rowItem}
              onPress={() => router.push('/admin/scanner-suggestions' as any)}
              data-testid="link-scanner-suggestions"
              testID="link-scanner-suggestions"
            >
              <View style={[styles.iconBadge, { backgroundColor: '#E3F2FD' }]}>
                <Ionicons name="scan-outline" size={20} color="#1565C0" />
              </View>
              <Text style={styles.photoButtonText}>Intraoral scanner suggestions</Text>
              <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button"
              style={styles.rowItem}
              onPress={() => router.push('/admin/labs' as any)}
              data-testid="link-lab-directory"
              testID="link-lab-directory"
            >
              <View style={[styles.iconBadge, { backgroundColor: '#E3F2FD' }]}>
                <Ionicons name="business-outline" size={20} color="#1565C0" />
              </View>
              <Text style={styles.photoButtonText}>Lab directory</Text>
              <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button"
              style={styles.rowItem}
              onPress={() => router.push('/admin/photo-protocol' as any)}
              data-testid="link-photo-protocol"
              testID="link-photo-protocol"
            >
              <View style={[styles.iconBadge, { backgroundColor: '#E3F2FD' }]}>
                <Ionicons name="images-outline" size={20} color="#1565C0" />
              </View>
              <Text style={styles.photoButtonText}>Photo protocol & tabs</Text>
              <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button"
              style={[styles.rowItem, styles.rowItemLast]}
              onPress={() => router.push('/admin/survival-analytics' as any)}
              data-testid="link-survival-analytics"
              testID="link-survival-analytics"
            >
              <View style={[styles.iconBadge, { backgroundColor: '#E0F7FA' }]}>
                <Ionicons name="stats-chart" size={20} color="#00838F" />
              </View>
              <Text style={styles.photoButtonText}>Implant survival analytics</Text>
              <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
            </TouchableOpacity>
          </View>
        )}

        {/* Section: Learning (All except Nurse) */}
        {(user?.role || '').toLowerCase() !== 'nurse' && (
          <View style={styles.section}>
            <Text accessibilityRole="header" style={styles.sectionTitle}>Learning</Text>
            <TouchableOpacity accessibilityRole="button"
              style={[styles.rowItem, styles.rowItemLast]}
              onPress={() => router.push('/saved-tips' as any)}
              data-testid="link-saved-tips"
              testID="link-saved-tips"
            >
              <View style={[styles.iconBadge, { backgroundColor: '#FCE4EC' }]}>
                <Ionicons name="bookmark" size={20} color="#C2185B" />
              </View>
              <Text style={styles.photoButtonText}>Saved Smart Tips</Text>
              <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
            </TouchableOpacity>
          </View>
        )}

        {/* Section: Privacy — AI features consent (App Store 5.1.1 / 5.1.2) */}
        <View style={styles.section}>
          <Text accessibilityRole="header" style={styles.sectionTitle}>Privacy</Text>
          <View style={[styles.rowItem, styles.rowItemLast]} data-testid="ai-consent-row">
            <View style={[styles.iconBadge, { backgroundColor: '#E3F2FD' }]}>
              <Ionicons name="sparkles" size={20} color="#1565C0" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.photoButtonText}>AI features</Text>
              <Text style={{ fontSize: 12, color: '#64748B', marginTop: 2 }}>
                {user?.ai_consent
                  ? 'On — de-identified case data is used for AI answers'
                  : 'Off — no data is sent to AI providers'}
              </Text>
            </View>
            {aiSaving ? (
              <ActivityIndicator size="small" color="#1565C0" />
            ) : (
              <Switch
                value={!!user?.ai_consent}
                onValueChange={toggleAiConsent}
                testID="ai-consent-switch"
              />
            )}
          </View>
        </View>

        {/* Section: Legal */}
        <View style={styles.section}>
          <Text accessibilityRole="header" style={styles.sectionTitle}>Legal</Text>
          <TouchableOpacity accessibilityRole="button"
            style={styles.rowItem}
            onPress={() => router.push('/legal/privacy-policy')}
            data-testid="link-privacy-policy"
          >
            <View style={[styles.iconBadge, { backgroundColor: '#ECEFF1' }]}>
              <Ionicons name="shield-checkmark" size={20} color="#37474F" />
            </View>
            <Text style={styles.photoButtonText}>Privacy Policy</Text>
            <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
          </TouchableOpacity>
          <TouchableOpacity accessibilityRole="button"
            style={styles.rowItem}
            onPress={() => router.push('/report-issue?from=Profile' as any)}
            data-testid="link-report-issue"
          >
            <View style={[styles.iconBadge, { backgroundColor: '#FFEBEE' }]}>
              <Ionicons name="bug" size={20} color="#C62828" />
            </View>
            <Text style={styles.photoButtonText}>Report an Issue</Text>
            <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
          </TouchableOpacity>
          <TouchableOpacity accessibilityRole="button"
            style={[styles.rowItem, styles.rowItemLast]}
            onPress={() => router.push('/legal/terms')}
            data-testid="link-terms"
          >
            <View style={[styles.iconBadge, { backgroundColor: '#ECEFF1' }]}>
              <Ionicons name="document-text" size={20} color="#37474F" />
            </View>
            <Text style={styles.photoButtonText}>Terms of Service</Text>
            <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
          </TouchableOpacity>
        </View>

        <TouchableOpacity accessibilityRole="button" style={styles.logoutButton} onPress={handleLogout}>
          <Ionicons name="log-out" size={20} color="#DC2626" />
          <Text style={styles.logoutButtonText}>Logout</Text>
        </TouchableOpacity>

        {/* Self-service account deletion (App Store Guideline 5.1.1(v)). */}
        <TouchableOpacity accessibilityRole="button"
          style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: -16, marginBottom: 32, paddingVertical: 12 }}
          onPress={() => router.push('/delete-account' as any)}
          testID="profile-delete-account"
          data-testid="profile-delete-account"
        >
          <Ionicons name="trash-outline" size={16} color="#94A3B8" />
          <Text style={{ color: '#64748B', fontSize: 13, fontWeight: '600', textDecorationLine: 'underline' }}>
            Delete Account
          </Text>
        </TouchableOpacity>
        <Text style={{ textAlign: 'center', color: '#94A3B8', fontSize: 12, marginTop: -24, marginBottom: 24 }} testID="profile-app-version">
          Version {appVersionLabel()}
        </Text>
      </ScrollView>

      {/* Change Password Modal — OTP verify + set new password */}
      <Modal visible={showPasswordModal} animationType="slide" transparent>
<ToastHost />
        {/* KeyboardAvoidingView so the password fields aren't hidden behind the
            keyboard while typing the OTP / new password. */}
        <KeyboardAvoidingView
          style={pwStyles.overlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={pwStyles.card}>
            <View style={pwStyles.header}>
              <Text style={pwStyles.title}>Change Password</Text>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close" onPress={() => setShowPasswordModal(false)} data-testid="close-password-modal">
                <Ionicons name="close" size={24} color="#64748B" />
              </TouchableOpacity>
            </View>

            {pwStage === 'sending' ? (
              <View style={pwStyles.sendingBox}>
                <ActivityIndicator color="#007AFF" />
                <Text style={pwStyles.sendingTxt}>Sending verification code to {user?.email}…</Text>
              </View>
            ) : (
              <>
                <Text style={pwStyles.subtitle}>
                  Enter the 6-digit code sent to {user?.email} and choose a new password.
                </Text>

                <Text style={pwStyles.label}>Verification Code</Text>
                <TextInput
                  style={[pwStyles.input, pwStyles.otpInput, pwErrors.otp && pwStyles.inputErr]}
                  placeholder="000000"
                  value={pwOtp}
                  onChangeText={(t) => {
                    const v = t.replace(/[^0-9]/g, '').slice(0, 6);
                    setPwOtp(v);
                    // number-pad has no Done key on iOS — drop the keyboard once
                    // the full 6-digit code is in so the password fields show.
                    if (v.length === 6) Keyboard.dismiss();
                  }}
                  keyboardType="number-pad"
                  maxLength={6}
                  data-testid="change-password-otp"
                />
                {pwErrors.otp ? <Text style={pwStyles.err}>{pwErrors.otp}</Text> : null}

                <TouchableOpacity accessibilityRole="button" onPress={handleResendPwOtp} disabled={pwCooldown > 0} style={pwStyles.resendRow}>
                  <Text style={[pwStyles.resendTxt, pwCooldown > 0 && pwStyles.resendTxtDisabled]}>
                    {pwCooldown > 0 ? `Resend code in ${pwCooldown}s` : 'Resend code'}
                  </Text>
                </TouchableOpacity>

                <Text style={pwStyles.label}>New Password</Text>
                <View style={[pwStyles.pwRow, pwErrors.newPassword && pwStyles.inputErr]}>
                  <TextInput accessibilityLabel="New password"
                    style={pwStyles.pwInput}
                    placeholder="Min. 8 characters"
                    value={pwNew}
                    onChangeText={setPwNew}
                    secureTextEntry={!pwShowNew}
                    autoCapitalize="none"
                    data-testid="change-password-new"
                  />
                  <TouchableOpacity accessibilityRole="button" accessibilityLabel={pwShowNew ? "Hide" : "Show"} onPress={() => setPwShowNew(!pwShowNew)}>
                    <Ionicons name={pwShowNew ? 'eye-off-outline' : 'eye-outline'} size={20} color="#94A3B8" />
                  </TouchableOpacity>
                </View>
                {pwErrors.newPassword ? <Text style={pwStyles.err}>{pwErrors.newPassword}</Text> : null}
                <PasswordRequirements password={pwNew} fullName={user?.name} />

                <Text style={pwStyles.label}>Confirm New Password</Text>
                <View style={[pwStyles.pwRow, pwErrors.confirmPassword && pwStyles.inputErr]}>
                  <TextInput accessibilityLabel="Confirm password"
                    style={pwStyles.pwInput}
                    placeholder="Re-enter password"
                    value={pwConfirm}
                    onChangeText={setPwConfirm}
                    secureTextEntry={!pwShowConfirm}
                    autoCapitalize="none"
                    data-testid="change-password-confirm"
                  />
                  <TouchableOpacity accessibilityRole="button" accessibilityLabel={pwShowConfirm ? "Hide password" : "Show password"} onPress={() => setPwShowConfirm(!pwShowConfirm)}>
                    <Ionicons name={pwShowConfirm ? 'eye-off-outline' : 'eye-outline'} size={20} color="#94A3B8" />
                  </TouchableOpacity>
                </View>
                {pwErrors.confirmPassword ? <Text style={pwStyles.err}>{pwErrors.confirmPassword}</Text> : null}

                <TouchableOpacity accessibilityRole="button"
                  style={[pwStyles.submitBtn, pwStage === 'resetting' && pwStyles.btnDisabled]}
                  onPress={handleUpdatePassword}
                  disabled={pwStage === 'resetting'}
                  data-testid="change-password-submit"
                >
                  {pwStage === 'resetting' ? <ActivityIndicator color="#FFF" /> : <Text style={pwStyles.submitTxt}>Update Password</Text>}
                </TouchableOpacity>
              </>
            )}
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <LogoutConfirmModal
        visible={showLogoutModal} 
        onClose={() => setShowLogoutModal(false)} 
        onConfirm={async () => {
          setShowLogoutModal(false);
          await logout();
          router.replace('/auth/login');
        }}
      />

      <PhotoOptionsModal
        visible={showPhotoModal}
        onClose={() => setShowPhotoModal(false)}
        onTakePhoto={handleTakePhoto}
        onChooseLibrary={handlePickImage}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  profileHeader: {
    alignItems: 'center',
    paddingTop: 32,
    paddingBottom: 28,
    paddingHorizontal: 24,
    backgroundColor: '#0B1930',
    borderBottomLeftRadius: 32,
    borderBottomRightRadius: 32,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 6,
  },
  avatarContainer: {
    position: 'relative',
    marginBottom: 16,
  },
  avatarImage: {
    width: 110,
    height: 110,
    borderRadius: 55,
    borderWidth: 3,
    borderColor: '#FFF',
  },
  avatarPlaceholder: {
    width: 110,
    height: 110,
    borderRadius: 55,
    backgroundColor: '#334155',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 3,
    borderColor: '#FFF',
  },
  cameraIconContainer: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    backgroundColor: '#007AFF',
    width: 34,
    height: 34,
    borderRadius: 17,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 3,
    borderColor: '#0B1930',
  },
  userName: {
    fontSize: 22,
    fontWeight: '700',
    color: '#FFF',
    marginBottom: 8,
  },
  roleBadge: {
    paddingHorizontal: 14,
    paddingVertical: 5,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
  },
  roleText: {
    color: '#FFF',
    fontSize: 12,
    fontWeight: '600',
  },
  section: {
    backgroundColor: '#FFF',
    marginTop: 16,
    marginHorizontal: 16,
    borderRadius: 16,
    paddingVertical: 8,
    paddingHorizontal: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 8,
    elevation: 2,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#64748B',
    textTransform: 'uppercase',
    letterSpacing: 1.2,
    marginTop: 12,
    marginBottom: 8,
  },
  rowItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  rowItemLast: {
    borderBottomWidth: 0,
  },
  iconBadge: {
    width: 36,
    height: 36,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  rowContent: {
    flex: 1,
  },
  rowLabel: {
    fontSize: 12,
    color: '#64748B',
    fontWeight: '500',
    marginBottom: 2,
  },
  rowValue: {
    fontSize: 14,
    color: '#0F172A',
    fontWeight: '600',
  },
  photoButtonText: {
    flex: 1,
    fontSize: 14,
    color: '#0F172A',
    fontWeight: '600',
  },
  legalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  legalRowText: {
    flex: 1,
    fontSize: 14,
    color: '#0F172A',
    fontWeight: '600',
  },
  logoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FEF2F2',
    marginHorizontal: 16,
    marginTop: 20,
    marginBottom: 32,
    padding: 16,
    borderRadius: 16,
    gap: 8,
    borderWidth: 1,
    borderColor: '#FEE2E2',
  },
  logoutButtonText: {
    color: '#DC2626',
    fontSize: 16,
    fontWeight: '700',
  },
  legalFootnote: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    marginTop: 8,
  },
  legalFootnoteText: {
    fontSize: 12,
    color: '#94A3B8',
    fontStyle: 'italic',
  },
});

const pwStyles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.6)', justifyContent: 'flex-end' },
  card: { backgroundColor: '#FFF', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24, maxHeight: '90%', shadowColor: '#000', shadowOffset: { width: 0, height: -4 }, shadowOpacity: 0.1, shadowRadius: 16, elevation: 16 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  title: { fontSize: 20, fontWeight: '700', color: '#0F172A' },
  subtitle: { fontSize: 13, color: '#64748B', marginBottom: 12, lineHeight: 18 },
  sendingBox: { alignItems: 'center', paddingVertical: 40, gap: 12 },
  sendingTxt: { fontSize: 14, color: '#64748B', textAlign: 'center' },
  label: { fontSize: 12, fontWeight: '600', color: '#475569', marginBottom: 6, marginTop: 16, textTransform: 'uppercase', letterSpacing: 0.5 },
  input: { borderWidth: 1.5, borderColor: '#E2E8F0', borderRadius: 10, paddingHorizontal: 14, paddingVertical: 11, fontSize: 15, color: '#0F172A', backgroundColor: '#F8FAFC' },
  otpInput: { fontSize: 20, letterSpacing: 8, fontFamily: 'monospace', textAlign: 'center' },
  inputErr: { borderColor: '#FF3B30' },
  err: { fontSize: 12, color: '#FF3B30', marginTop: 3 },
  pwRow: { borderWidth: 1.5, borderColor: '#E2E8F0', borderRadius: 10, paddingHorizontal: 14, paddingVertical: 3, flexDirection: 'row', alignItems: 'center', backgroundColor: '#F8FAFC' },
  pwInput: { flex: 1, fontSize: 15, color: '#0F172A', paddingVertical: 8 },
  resendRow: { marginTop: 8, alignItems: 'flex-end' },
  resendTxt: { fontSize: 13, color: '#007AFF', fontWeight: '600' },
  resendTxtDisabled: { color: '#94A3B8' },
  submitBtn: { backgroundColor: '#007AFF', borderRadius: 14, paddingVertical: 14, alignItems: 'center', marginTop: 24, marginBottom: 8 },
  btnDisabled: { opacity: 0.6 },
  submitTxt: { color: '#FFF', fontSize: 16, fontWeight: '700' },
});
