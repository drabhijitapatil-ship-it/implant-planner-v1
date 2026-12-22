/**
 * Delete Account — self-service, permanent account deletion
 * (App Store Review Guideline 5.1.1(v)). Reached from Profile → Delete Account.
 *
 * Flow: explanation of what is deleted / retained → re-enter password →
 * type DELETE → POST /auth/delete-account → signed out → confirmation alert →
 * login screen.
 */
import { THEME } from '@/constants/theme';
import React, { useState } from 'react';
import { View, Text, TextInput, StyleSheet, ActivityIndicator, Alert } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import ScrollView from '@/components/KeyboardAwareScrollView';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import api from '../utils/api';
import { useAuth } from '../contexts/AuthContext';
import { notify } from '../utils/toast';

export default function DeleteAccountScreen() {
  const { user, logout } = useAuth();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const canSubmit = !!password && confirm.trim().toUpperCase() === 'DELETE' && !busy;

  const doDelete = async () => {
    setBusy(true);
    try {
      await api.post('/auth/delete-account', { password, confirm: confirm.trim() });
      // The account no longer exists — clear the local session.
      try { await logout(); } catch {}
      router.replace('/auth/login');
      setTimeout(() => {
        notify('Account deleted', 'Your Implanr account and personal data have been permanently deleted.');
      }, 300);
    } catch (e: any) {
      notify('Could not delete account', e?.response?.data?.detail || 'Please try again.');
      setBusy(false);
    }
  };

  const onPress = () => {
    if (!canSubmit) return;
    Alert.alert(
      'Delete your account?',
      'This permanently deletes your Implanr account. It cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete permanently', style: 'destructive', onPress: doDelete },
      ],
    );
  };

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back" onPress={() => router.back()} style={s.backBtn} testID="delete-account-back">
          <Ionicons name="arrow-back" size={22} color={THEME.colors.text} />
        </TouchableOpacity>
        <Text style={s.title}>Delete Account</Text>
      </View>

      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        <View style={s.warnCard}>
          <Ionicons name="warning" size={22} color={THEME.colors.danger} />
          <Text style={s.warnText}>
            Deleting your account is permanent and cannot be undone.
            {user?.email ? `\nAccount: ${user.email}` : ''}
          </Text>
        </View>

        <View style={s.card}>
          <Text accessibilityRole="header" style={s.cardTitle}>What will be deleted</Text>
          {[
            'Your profile — name, email, username, password and photo',
            'Your sign-in sessions on all devices',
            'Your notifications, saved tips and app preferences',
            'Your name on forum and chat messages (shown as "Deleted user")',
          ].map((t) => (
            <View key={t} style={s.row}>
              <Ionicons name="trash-outline" size={16} color={THEME.colors.danger} />
              <Text style={s.rowText}>{t}</Text>
            </View>
          ))}
        </View>

        <View style={s.card}>
          <Text accessibilityRole="header" style={s.cardTitle}>What your institution keeps</Text>
          <View style={s.row}>
            <Ionicons name="document-text-outline" size={16} color={THEME.colors.textBody} />
            <Text style={s.rowText}>
              Patient case records you worked on belong to your college / clinic and are kept as
              required by medical-record retention laws. They are not deleted with your account.
            </Text>
          </View>
        </View>

        <View style={s.card}>
          <Text style={s.label}>Enter your password</Text>
          <TextInput accessibilityLabel="Enter your password"
            style={s.input}
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            textContentType="password"
            autoComplete="password"
            placeholder="Password"
            placeholderTextColor={THEME.colors.placeholder}
            testID="delete-account-password"
          />
          <Text style={[s.label, { marginTop: 14 }]}>Type DELETE to confirm</Text>
          <TextInput accessibilityLabel="Type DELETE to confirm"
            style={s.input}
            value={confirm}
            onChangeText={setConfirm}
            autoCapitalize="characters"
            autoCorrect={false}
            placeholder="DELETE"
            placeholderTextColor={THEME.colors.placeholder}
            testID="delete-account-confirm"
          />
        </View>

        <TouchableOpacity
          style={[s.deleteBtn, !canSubmit && s.deleteBtnDisabled]}
          onPress={onPress}
          disabled={!canSubmit}
          testID="delete-account-submit"
          accessibilityRole="button"
        >
          {busy ? (
            <ActivityIndicator color={THEME.colors.textInverse} />
          ) : (
            <>
              <Ionicons name="trash" size={18} color={THEME.colors.textInverse} />
              <Text style={s.deleteText}>Delete my account permanently</Text>
            </>
          )}
        </TouchableOpacity>
        <TouchableOpacity accessibilityRole="button" style={s.cancelBtn} onPress={() => router.back()} testID="delete-account-cancel">
          <Text style={s.cancelText}>Cancel</Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: THEME.colors.background },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 10, backgroundColor: THEME.colors.surface, borderBottomWidth: 1, borderBottomColor: THEME.colors.border },
  backBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 18, fontWeight: '700', color: THEME.colors.text },
  warnCard: { flexDirection: 'row', gap: 10, alignItems: 'flex-start', backgroundColor: THEME.colors.dangerLight, borderColor: THEME.colors.dangerBorder, borderWidth: 1, borderRadius: 14, padding: 14, marginBottom: 12 },
  warnText: { flex: 1, color: THEME.colors.dangerDark, fontSize: 14, fontWeight: '600', lineHeight: 20 },
  card: { backgroundColor: THEME.colors.surface, borderRadius: 14, padding: 16, marginBottom: 12, borderWidth: 1, borderColor: THEME.colors.border },
  cardTitle: { fontSize: 15, fontWeight: '700', color: THEME.colors.text, marginBottom: 10 },
  row: { flexDirection: 'row', gap: 8, alignItems: 'flex-start', marginBottom: 8 },
  rowText: { flex: 1, fontSize: 13, color: THEME.colors.textBody, lineHeight: 19 },
  label: { fontSize: 13, fontWeight: '600', color: THEME.colors.textBody, marginBottom: 6 },
  input: { borderWidth: 1, borderColor: THEME.colors.borderStrong, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, color: THEME.colors.text, backgroundColor: THEME.colors.surfaceSubtle },
  deleteBtn: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: THEME.colors.danger, borderRadius: 14, paddingVertical: 15, marginTop: 4 },
  deleteBtnDisabled: { backgroundColor: THEME.colors.dangerBorder },
  deleteText: { color: THEME.colors.textInverse, fontSize: 15, fontWeight: '700' },
  cancelBtn: { alignItems: 'center', paddingVertical: 14 },
  cancelText: { color: THEME.colors.textSecondary, fontSize: 14, fontWeight: '600' },
});
