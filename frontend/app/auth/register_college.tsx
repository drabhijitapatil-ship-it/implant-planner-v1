import { THEME } from '@/constants/theme';
import { Redirect } from 'expo-router';
import { HIDE_COMMERCE } from '../../utils/storePolicy';
import React, { useState, useMemo } from 'react';
import { View, Text, TextInput, StyleSheet, KeyboardAvoidingView, Platform, ActivityIndicator, Modal, FlatList, Pressable } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import ScrollView from '@/components/KeyboardAwareScrollView';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import api from '../../utils/api';
import { DENTAL_COLLEGES, type DentalCollege } from '../../constants/dentalColleges';
import { notify } from '../../utils/toast';
import ToastHost from '../../components/ToastHost';

const PREFIXES = ['Dr.', 'Mr.', 'Mrs.', 'Ms.', 'Prof.'];

function CollegeRegisterScreen() {
  const router = useRouter();

  const [selectedCollege, setSelectedCollege] = useState<DentalCollege | null>(null);
  const [collegeSearch, setCollegeSearch] = useState('');
  const [showCollegePicker, setShowCollegePicker] = useState(false);
  const [manualCollegeName, setManualCollegeName] = useState('');
  const [useManual, setUseManual] = useState(false);

  const [state, setState] = useState('');
  const [prefix, setPrefix] = useState('Dr.');
  const [inchargeName, setInchargeName] = useState('');
  const [email, setEmail] = useState('');
  const [numUsers, setNumUsers] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [showSuccess, setShowSuccess] = useState(false);

  const [showPrefixPicker, setShowPrefixPicker] = useState(false);
  const [infoModal, setInfoModal] = useState<'incharge' | 'users' | 'email' | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const collegeName = useManual ? manualCollegeName : (selectedCollege?.name ?? '');

  const filteredColleges = useMemo(() => {
    const q = collegeSearch.trim().toLowerCase();
    if (!q) return DENTAL_COLLEGES;
    return DENTAL_COLLEGES.filter(
      c => c.name.toLowerCase().includes(q) || c.state.toLowerCase().includes(q)
    );
  }, [collegeSearch]);

  const handleSelectCollege = (c: DentalCollege) => {
    setSelectedCollege(c);
    setUseManual(false);
    setState(c.state);
    setCollegeSearch('');
    setShowCollegePicker(false);
  };

  const handleManualEntry = () => {
    setUseManual(true);
    setSelectedCollege(null);
    setCollegeSearch('');
    setShowCollegePicker(false);
  };

  const validate = () => {
    const e: Record<string, string> = {};
    if (!collegeName.trim()) e.collegeName = 'College name is required';
    if (!state) e.state = 'State is required';
    if (!inchargeName.trim()) e.inchargeName = 'Name is required';
    if (!email.trim()) e.email = 'Email is required';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) e.email = 'Invalid email address';
    const n = Number(numUsers);
    if (!numUsers || isNaN(n) || n < 1 || n > 500) e.numUsers = 'Enter a valid number (1–500)';
    if (!password) e.password = 'Password is required';
    else if (password.length < 8) e.password = 'Minimum 8 characters';
    if (password !== confirmPassword) e.confirmPassword = 'Passwords do not match';
    if (!termsAccepted) e.terms = 'Please accept the Terms & Privacy Policy';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const handleSignup = async () => {
    if (!validate()) return;
    setLoading(true);
    try {
      const res = await api.post('/auth/signup', {
        org_type: 'college',
        email: email.trim().toLowerCase(),
        password,
        college_data: {
          college_name: collegeName.trim(),
          state,
          incharge_name: inchargeName.trim(),
          incharge_prefix: prefix,
          num_users: Number(numUsers),
        },
      });
      setShowSuccess(true);
    } catch (err: any) {
      const detail = err.response?.data?.detail;
      notify('Signup Failed', typeof detail === 'string' ? detail : 'Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <LinearGradient colors={THEME.gradients.auth} style={{ flex: 1 }}>
      <SafeAreaView style={{ flex: 1 }}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
          <ScrollView contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled">

            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back" style={s.backBtn} onPress={() => router.back()}>
              <Ionicons name="arrow-back" size={22} color={THEME.colors.primary} />
            </TouchableOpacity>

            <View style={s.headerRow}>
              <Ionicons name="school" size={30} color={THEME.colors.primary} />
              <Text style={s.title}>Set Up College Workspace</Text>
            </View>
            <Text style={s.subtitle}>Create your dental college workspace on Implanr</Text>

            <View style={s.card}>

              {/* ── College Name (Searchable) ── */}
              <Text style={s.label}>College Name *</Text>

              {!useManual ? (
                <TouchableOpacity accessibilityRole="button"
                  style={[s.picker, errors.collegeName && s.inputErr]}
                  onPress={() => setShowCollegePicker(true)}
                >
                  {selectedCollege ? (
                    <View style={{ flex: 1 }}>
                      <Text style={s.pickerVal} numberOfLines={2}>{selectedCollege.name}</Text>
                      <Text style={s.pickerSub}>{selectedCollege.state} • {selectedCollege.type}</Text>
                    </View>
                  ) : (
                    <Text style={s.pickerPH}>Search college...</Text>
                  )}
                  <Ionicons name={selectedCollege ? 'checkmark-circle' : 'search'} size={20} color={selectedCollege ? THEME.colors.primary : THEME.colors.iconMuted} />
                </TouchableOpacity>
              ) : (
                <View>
                  <TextInput accessibilityLabel="Enter college name"
                    style={[s.input, errors.collegeName && s.inputErr]}
                    placeholder="Enter college name"
                    value={manualCollegeName}
                    onChangeText={setManualCollegeName}
                    autoCapitalize="words"
                  />
                  <TouchableOpacity accessibilityRole="button" style={s.switchBtn} onPress={() => { setUseManual(false); setManualCollegeName(''); }}>
                    <Ionicons name="search" size={14} color={THEME.colors.primary} />
                    <Text style={s.switchTxt}>Search from list instead</Text>
                  </TouchableOpacity>
                </View>
              )}
              {errors.collegeName ? <Text style={s.err}>{errors.collegeName}</Text> : null}

              {/* ── State (auto-filled or manual) ── */}
              <Text style={s.label}>State *</Text>
              <View style={[s.lockedRow, errors.state && s.inputErr]}>
                {!useManual && selectedCollege ? (
                  <Ionicons name="location" size={16} color={THEME.colors.primary} style={{ marginRight: 8 }} />
                ) : (
                  <Ionicons name="location-outline" size={16} color={THEME.colors.iconMuted} style={{ marginRight: 8 }} />
                )}
                <Text style={[s.lockedTxt, state ? s.lockedTxtFilled : null]}>{state || 'Auto-filled from college selection'}</Text>
                {state && (
                  <TouchableOpacity accessibilityRole="button" accessibilityLabel="Edit" onPress={() => setState('')}>
                    <Ionicons name="pencil-outline" size={16} color={THEME.colors.iconMuted} />
                  </TouchableOpacity>
                )}
              </View>
              {/* Manual state input if cleared */}
              {useManual || !state ? (
                <TextInput accessibilityLabel="Enter state"
                  style={[s.input, { marginTop: 6 }, errors.state && s.inputErr]}
                  placeholder="Enter state"
                  value={state}
                  onChangeText={setState}
                  autoCapitalize="words"
                />
              ) : null}
              {errors.state ? <Text style={s.err}>{errors.state}</Text> : null}

              {/* ── Implant In-Charge Name ── */}
              <View style={s.labelRow}>
                <Text style={s.label}>Implant In-Charge Name *</Text>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="More information" onPress={() => setInfoModal('incharge')}>
                  <Ionicons name="information-circle-outline" size={19} color={THEME.colors.primary} />
                </TouchableOpacity>
              </View>
              <View style={s.prefixRow}>
                <TouchableOpacity accessibilityRole="button" style={s.prefixBtn} onPress={() => setShowPrefixPicker(true)}>
                  <Text style={s.prefixTxt}>{prefix}</Text>
                  <Ionicons name="chevron-down" size={14} color={THEME.colors.textSecondary} />
                </TouchableOpacity>
                <TextInput accessibilityLabel="Full name"
                  style={[s.nameInput, errors.inchargeName && s.inputErr]}
                  placeholder="Full name"
                  value={inchargeName}
                  onChangeText={setInchargeName}
                  autoCapitalize="words"
                />
              </View>
              {errors.inchargeName ? <Text style={s.err}>{errors.inchargeName}</Text> : null}

              {/* ── Email ── */}
              <View style={s.labelRow}>
                <Text style={s.label}>Email *</Text>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="More information" onPress={() => setInfoModal('email')}>
                  <Ionicons name="information-circle-outline" size={19} color={THEME.colors.primary} />
                </TouchableOpacity>
              </View>
              <TextInput
                style={[s.input, errors.email && s.inputErr]}
                placeholder="official@dental.edu"
                value={email}
                onChangeText={setEmail}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
              />
              {errors.email ? <Text style={s.err}>{errors.email}</Text> : null}

              {/* ── Number of Users ── */}
              <View style={s.labelRow}>
                <Text style={s.label}>Number of People Using the App *</Text>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="More information" onPress={() => setInfoModal('users')}>
                  <Ionicons name="information-circle-outline" size={19} color={THEME.colors.primary} />
                </TouchableOpacity>
              </View>
              <TextInput
                style={[s.input, errors.numUsers && s.inputErr]}
                placeholder="e.g. 25"
                value={numUsers}
                onChangeText={setNumUsers}
                keyboardType="number-pad"
              />
              {errors.numUsers ? <Text style={s.err}>{errors.numUsers}</Text> : null}

              {/* ── Password ── */}
              <Text style={s.label}>Create Password *</Text>
              <View style={[s.pwRow, errors.password && s.inputErr]}>
                <TextInput accessibilityLabel="Password"
                  style={s.pwInput}
                  placeholder="Min. 8 characters"
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                />
                <TouchableOpacity accessibilityRole="button" accessibilityLabel={showPassword ? "Hide password" : "Show password"} onPress={() => setShowPassword(!showPassword)}>
                  <Ionicons name={showPassword ? 'eye-off-outline' : 'eye-outline'} size={20} color={THEME.colors.iconMuted} />
                </TouchableOpacity>
              </View>
              {errors.password ? <Text style={s.err}>{errors.password}</Text> : null}

              <Text style={s.label}>Confirm Password *</Text>
              <View style={[s.pwRow, errors.confirmPassword && s.inputErr]}>
                <TextInput accessibilityLabel="Confirm password"
                  style={s.pwInput}
                  placeholder="Re-enter password"
                  value={confirmPassword}
                  onChangeText={setConfirmPassword}
                  secureTextEntry={!showConfirm}
                  autoCapitalize="none"
                />
                <TouchableOpacity accessibilityRole="button" accessibilityLabel={showConfirm ? "Hide password" : "Show password"} onPress={() => setShowConfirm(!showConfirm)}>
                  <Ionicons name={showConfirm ? 'eye-off-outline' : 'eye-outline'} size={20} color={THEME.colors.iconMuted} />
                </TouchableOpacity>
              </View>
              {errors.confirmPassword ? <Text style={s.err}>{errors.confirmPassword}</Text> : null}

              {/* ── Terms ── */}
              <TouchableOpacity accessibilityRole="checkbox" accessibilityState={{ checked: !!(termsAccepted) }} style={s.termsRow} onPress={() => setTermsAccepted(!termsAccepted)} activeOpacity={0.8}>
                <Ionicons
                  name={termsAccepted ? 'checkbox' : 'square-outline'}
                  size={22}
                  color={termsAccepted ? THEME.colors.primary : THEME.colors.iconMuted}
                />
                <Text style={s.termsTxt}>
                  I agree to the{' '}
                  <Text style={s.link} onPress={() => router.push('/legal/terms')}>Terms of Service</Text>
                  {' '}and{' '}
                  <Text style={s.link} onPress={() => router.push('/legal/privacy-policy')}>Privacy Policy</Text>
                </Text>
              </TouchableOpacity>
              {errors.terms ? <Text style={s.err}>{errors.terms}</Text> : null}

              {/* ── Submit ── */}
              <TouchableOpacity accessibilityRole="button"
                style={[s.submitBtn, loading && s.btnDisabled]}
                onPress={handleSignup}
                disabled={loading}
              >
                {loading
                  ? <ActivityIndicator color={THEME.colors.textInverse} />
                  : <Text style={s.submitTxt}>Create College Workspace</Text>
                }
              </TouchableOpacity>

              <TouchableOpacity accessibilityRole="button" style={s.loginLink} onPress={() => router.replace('/auth/login')}>
                <Text style={s.loginLinkTxt}>Already have an account? Sign In</Text>
              </TouchableOpacity>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>

      {/* ── College Search Modal ── */}
      <Modal visible={showCollegePicker} animationType="slide" transparent>
<ToastHost />
        <View style={s.sheetOverlay}>
          <View style={s.sheet}>
            <View style={s.sheetHeader}>
              <Text style={s.sheetTitle}>Select Your College</Text>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close" onPress={() => { setShowCollegePicker(false); setCollegeSearch(''); }}>
                <Ionicons name="close" size={24} color={THEME.colors.text} />
              </TouchableOpacity>
            </View>

            {/* Search bar */}
            <View style={s.searchRow}>
              <Ionicons name="search-outline" size={18} color={THEME.colors.iconMuted} style={{ marginRight: 8 }} />
              <TextInput accessibilityLabel="Type college or state name"
                style={s.searchInput}
                placeholder="Type college or state name..."
                value={collegeSearch}
                onChangeText={setCollegeSearch}
                autoFocus
                autoCapitalize="none"
                clearButtonMode="while-editing"
              />
            </View>

            <FlatList
              data={filteredColleges}
              keyExtractor={item => item.name}
              keyboardShouldPersistTaps="handled"
              renderItem={({ item }) => (
                <TouchableOpacity accessibilityRole="button"
                  style={[s.collegeItem, selectedCollege?.name === item.name && s.collegeItemSel]}
                  onPress={() => handleSelectCollege(item)}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={[s.collegeName, selectedCollege?.name === item.name && s.collegeNameSel]} numberOfLines={2}>
                      {item.name}
                    </Text>
                    <Text style={s.collegeMeta}>{item.state} • {item.type}</Text>
                  </View>
                  {selectedCollege?.name === item.name && (
                    <Ionicons name="checkmark-circle" size={20} color={THEME.colors.primary} />
                  )}
                </TouchableOpacity>
              )}
              ListEmptyComponent={
                <View style={s.emptyList}>
                  <Ionicons name="search-outline" size={32} color={THEME.colors.borderStrong} />
                  <Text style={s.emptyTxt}>No colleges found</Text>
                </View>
              }
              ListFooterComponent={
                <TouchableOpacity accessibilityRole="button" style={s.manualBtn} onPress={handleManualEntry}>
                  <Ionicons name="pencil-outline" size={16} color={THEME.colors.primary} />
                  <Text style={s.manualTxt}>My college is not in this list</Text>
                </TouchableOpacity>
              }
            />
          </View>
        </View>
      </Modal>

      {/* ── Prefix Picker ── */}
      <Modal visible={showPrefixPicker} animationType="fade" transparent>
<ToastHost />
        <Pressable accessible={false} style={s.centeredOverlay} onPress={() => setShowPrefixPicker(false)}>
          <View style={s.prefixSheet}>
            {PREFIXES.map(p => (
              <TouchableOpacity accessibilityRole="button"
                key={p}
                style={[s.prefixItem, prefix === p && s.prefixItemSel]}
                onPress={() => { setPrefix(p); setShowPrefixPicker(false); }}
              >
                <Text style={[s.prefixItemTxt, prefix === p && s.prefixItemTxtSel]}>{p}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </Pressable>
      </Modal>

      {/* ── Info Modal ── */}
      <Modal visible={!!infoModal} animationType="fade" transparent>
<ToastHost />
        <Pressable accessible={false} style={s.centeredOverlay} onPress={() => setInfoModal(null)}>
          <View style={s.infoCard}>
            <Ionicons name="information-circle" size={28} color={THEME.colors.primary} style={{ marginBottom: 8 }} />
            {infoModal === 'incharge' ? (
              <>
                <Text style={s.infoTitle}>About Implant In-Charge</Text>
                <Text style={s.infoBody}>
                  The Implant In-Charge is the primary admin of your college workspace. They have full access to all cases, reports, and user management. They can add supervisors, students, and auxiliary staff. A maximum of 2 Implant In-Charges are allowed per college.
                </Text>
              </>
            ) : infoModal === 'email' ? (
              <>
                <Text style={s.infoTitle}>Which Email to Use</Text>
                <Text style={s.infoBody}>
                  Official institutional email is preferred. Use the email of the person who will be the Implant In-Charge.
                </Text>
              </>
            ) : (
              <>
                <Text style={s.infoTitle}>Number of Users</Text>
                <Text style={s.infoBody}>
                  Count everyone who will use the app — Implant In-Charges, Supervisors, Postgraduate Students, Undergraduate Students, Fellows, and Auxiliary Staff. This helps plan your workspace capacity.
                </Text>
              </>
            )}
            <TouchableOpacity accessibilityRole="button" style={s.infoCloseBtn} onPress={() => setInfoModal(null)}>
              <Text style={s.infoCloseTxt}>Got it</Text>
            </TouchableOpacity>
          </View>
        </Pressable>
      </Modal>

      {/* ── Success Modal ── */}
      <Modal visible={showSuccess} animationType="fade" transparent statusBarTranslucent>
<ToastHost />
        <View style={s.successOverlay}>
          <View style={s.successCard}>
            <View style={s.successIconWrap}>
              <Ionicons name="checkmark-circle" size={72} color={THEME.colors.primary} />
            </View>
            <Text style={s.successTitle}>Workspace Created!</Text>
            <Text style={s.successBody}>
              Your college workspace has been set up successfully. Sign in with your credentials to get started.
            </Text>
            <TouchableOpacity accessibilityRole="button"
              style={s.successBtn}
              onPress={() => {
                setShowSuccess(false);
                router.replace('/auth/login');
              }}
            >
              <Text style={s.successBtnTxt}>Go to Sign In</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </LinearGradient>
  );
}

const s = StyleSheet.create({
  scroll: { padding: 20, paddingBottom: 48 },
  backBtn: { marginBottom: 14 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 4 },
  title: { fontSize: 21, fontWeight: '700', color: THEME.colors.text, flex: 1 },
  subtitle: { fontSize: 13, color: THEME.colors.textSecondary, marginBottom: 20 },
  card: { backgroundColor: THEME.colors.surface, borderRadius: 16, padding: 20, shadowColor: THEME.colors.black, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.08, shadowRadius: 8, elevation: 3 },
  label: { fontSize: 13, fontWeight: '600', color: THEME.colors.textBody, marginBottom: 6, marginTop: 14 },
  labelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 14, marginBottom: 6 },
  input: { borderWidth: 1.5, borderColor: THEME.colors.borderStrong, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 11, fontSize: 15, color: THEME.colors.text, backgroundColor: THEME.colors.surfaceSubtle },
  inputErr: { borderColor: THEME.colors.danger },
  err: { fontSize: 12, color: THEME.colors.danger, marginTop: 3 },
  picker: { borderWidth: 1.5, borderColor: THEME.colors.borderStrong, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 11, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: THEME.colors.surfaceSubtle, minHeight: 48 },
  pickerVal: { fontSize: 15, color: THEME.colors.text, flex: 1, marginRight: 8 },
  pickerSub: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 2 },
  pickerPH: { fontSize: 15, color: THEME.colors.textMuted, flex: 1 },
  switchBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 },
  switchTxt: { fontSize: 13, color: THEME.colors.primary },
  lockedRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: THEME.colors.background, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 12, borderWidth: 1.5, borderColor: THEME.colors.border },
  lockedTxt: { flex: 1, fontSize: 14, color: THEME.colors.textMuted },
  lockedTxtFilled: { color: THEME.colors.text, fontWeight: '500' },
  prefixRow: { flexDirection: 'row', gap: 8 },
  prefixBtn: { borderWidth: 1.5, borderColor: THEME.colors.borderStrong, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 11, flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: THEME.colors.surfaceSubtle },
  prefixTxt: { fontSize: 15, color: THEME.colors.text, fontWeight: '600' },
  nameInput: { flex: 1, borderWidth: 1.5, borderColor: THEME.colors.borderStrong, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 11, fontSize: 15, color: THEME.colors.text, backgroundColor: THEME.colors.surfaceSubtle },
  pwRow: { borderWidth: 1.5, borderColor: THEME.colors.borderStrong, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 3, flexDirection: 'row', alignItems: 'center', backgroundColor: THEME.colors.surfaceSubtle },
  pwInput: { flex: 1, fontSize: 15, color: THEME.colors.text, paddingVertical: 8 },
  termsRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginTop: 18 },
  termsTxt: { flex: 1, fontSize: 13, color: THEME.colors.textSecondary, lineHeight: 20 },
  link: { color: THEME.colors.primary, fontWeight: '600' },
  submitBtn: { backgroundColor: THEME.colors.primary, borderRadius: 12, paddingVertical: 15, alignItems: 'center', marginTop: 20 },
  btnDisabled: { opacity: 0.6 },
  submitTxt: { color: THEME.colors.textInverse, fontSize: 16, fontWeight: '700' },
  loginLink: { alignItems: 'center', marginTop: 16 },
  loginLinkTxt: { color: THEME.colors.primary, fontSize: 14 },
  // Sheet
  sheetOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: THEME.colors.surface, borderTopLeftRadius: 20, borderTopRightRadius: 20, maxHeight: '90%', minHeight: '60%' },
  sheetHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: 1, borderBottomColor: THEME.colors.borderLight },
  sheetTitle: { fontSize: 17, fontWeight: '700', color: THEME.colors.text },
  searchRow: { flexDirection: 'row', alignItems: 'center', margin: 12, backgroundColor: THEME.colors.background, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, borderWidth: 1, borderColor: THEME.colors.border },
  searchInput: { flex: 1, fontSize: 15, color: THEME.colors.text },
  collegeItem: { paddingHorizontal: 16, paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: THEME.colors.borderLight, flexDirection: 'row', alignItems: 'center', gap: 8 },
  collegeItemSel: { backgroundColor: THEME.colors.primaryLight },
  collegeName: { fontSize: 14, color: THEME.colors.text, fontWeight: '500', lineHeight: 20 },
  collegeNameSel: { color: THEME.colors.primary, fontWeight: '700' },
  collegeMeta: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 2 },
  emptyList: { alignItems: 'center', paddingVertical: 40 },
  emptyTxt: { marginTop: 8, fontSize: 14, color: THEME.colors.textMuted },
  manualBtn: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 16, margin: 12, borderRadius: 10, borderWidth: 1.5, borderColor: THEME.colors.primary, borderStyle: 'dashed', justifyContent: 'center' },
  manualTxt: { color: THEME.colors.primary, fontSize: 14, fontWeight: '600' },
  // Centered overlays
  centeredOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', alignItems: 'center' },
  prefixSheet: { backgroundColor: THEME.colors.surface, borderRadius: 14, padding: 8, minWidth: 150 },
  prefixItem: { paddingHorizontal: 20, paddingVertical: 12, borderRadius: 8 },
  prefixItemSel: { backgroundColor: THEME.colors.primaryLight },
  prefixItemTxt: { fontSize: 15, color: THEME.colors.textBody },
  prefixItemTxtSel: { color: THEME.colors.primary, fontWeight: '700' },
  infoCard: { backgroundColor: THEME.colors.surface, borderRadius: 16, margin: 30, padding: 24, alignItems: 'center', maxWidth: 340 },
  infoTitle: { fontSize: 17, fontWeight: '700', color: THEME.colors.text, marginBottom: 10, textAlign: 'center' },
  infoBody: { fontSize: 14, color: THEME.colors.textSecondary, textAlign: 'center', lineHeight: 22 },
  infoCloseBtn: { marginTop: 18, backgroundColor: THEME.colors.primary, borderRadius: 10, paddingHorizontal: 28, paddingVertical: 10 },
  infoCloseTxt: { color: THEME.colors.textInverse, fontWeight: '700', fontSize: 14 },
  // Success modal
  successOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', alignItems: 'center', padding: 32 },
  successCard: { backgroundColor: THEME.colors.surface, borderRadius: 24, padding: 32, alignItems: 'center', width: '100%', maxWidth: 360, shadowColor: THEME.colors.black, shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.2, shadowRadius: 24, elevation: 12 },
  successIconWrap: { width: 100, height: 100, borderRadius: 50, backgroundColor: THEME.colors.primaryLight, justifyContent: 'center', alignItems: 'center', marginBottom: 20 },
  successTitle: { fontSize: 24, fontWeight: '800', color: THEME.colors.text, marginBottom: 12, textAlign: 'center' },
  successBody: { fontSize: 15, color: THEME.colors.textSecondary, textAlign: 'center', lineHeight: 24, marginBottom: 28 },
  successBtn: { backgroundColor: THEME.colors.primary, borderRadius: 14, paddingVertical: 15, paddingHorizontal: 40, alignItems: 'center', width: '100%' },
  successBtnTxt: { color: THEME.colors.textInverse, fontSize: 16, fontWeight: '700' },
});

// iOS: no self-service signup / plans in the app (see utils/storePolicy).
export default function CollegeRegisterScreenGate() {
  if (HIDE_COMMERCE) return <Redirect href={'/auth/request-access' as any} />;
  return <CollegeRegisterScreen />;
}
