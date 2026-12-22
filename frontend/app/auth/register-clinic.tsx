import { THEME } from '@/constants/theme';
import { Redirect } from 'expo-router';
import { HIDE_COMMERCE } from '../../utils/storePolicy';
import React, { useState, useEffect } from 'react';
import { View, Text, TextInput, StyleSheet, KeyboardAvoidingView, Platform, ActivityIndicator, Modal, Pressable, Keyboard, FlatList, Image } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import ScrollView from '@/components/KeyboardAwareScrollView';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import api from '../../utils/api';
import OtpEmailField from '../../components/OtpEmailField';
import { INDIAN_STATES } from '../../constants/indianStates';
import PasswordRequirements, { isPasswordValid } from '../../components/PasswordRequirements';
import { notify } from '../../utils/toast';
import ToastHost from '../../components/ToastHost';

const PREFIXES = ['Dr.', 'Mr.', 'Mrs.', 'Ms.', 'Prof.'];

function ClinicRegisterScreen() {
  const router = useRouter();

  const [logo, setLogo] = useState<string | null>(null);

  const [clinicName, setClinicName] = useState('');
  const [prefix, setPrefix] = useState('Dr.');
  const [chiefDentistName, setChiefDentistName] = useState('');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [checkingRegNumber, setCheckingRegNumber] = useState(false);
  const [stateOfRegistration, setStateOfRegistration] = useState('');
  const [stateOfPractice, setStateOfPractice] = useState('');
  const [numUsers, setNumUsers] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [showSuccess, setShowSuccess] = useState(false);
  const [emailVerified, setEmailVerified] = useState(false);
  const [showPrefixPicker, setShowPrefixPicker] = useState(false);
  const [statePicker, setStatePicker] = useState<'registration' | 'practice' | null>(null);
  const [infoModal, setInfoModal] = useState<'registration' | 'users' | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  const checkRegistrationNumber = async () => {
    const num = registrationNumber.trim();
    if (!num) return;
    setCheckingRegNumber(true);
    try {
      const res = await api.get('/organizations/check-registration-number', { params: { number: num } });
      if (res.data?.exists) {
        setErrors((e) => ({ ...e, registrationNumber: 'This registration number is already onboarded' }));
      } else {
        setErrors((e) => {
          const { registrationNumber: _drop, ...rest } = e;
          return rest;
        });
      }
    } catch {
    } finally {
      setCheckingRegNumber(false);
    }
  };

  const handlePickLogo = async () => {
    // System photo picker needs no media-library permission (Play policy: READ_MEDIA_* removed).
    // allowsEditing intentionally omitted: chaining PHPicker → the native
    // crop screen hangs/blanks on iOS Simulator (Apple/Expo-side bug, not
    // fixable here). Display-side square crop (borderRadius + resizeMode
    // cover) already handles non-square source images.
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.5,
      base64: true,
    });
    if (!result.canceled && result.assets[0].base64) {
      setLogo(`data:image/jpeg;base64,${result.assets[0].base64}`);
    }
  };

  useEffect(() => {
    const showSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
      (e) => setKeyboardHeight(e.endCoordinates.height)
    );
    const hideSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
      () => setKeyboardHeight(0)
    );
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const validate = () => {
    const e: Record<string, string> = {};
    if (!clinicName.trim()) e.clinicName = 'Clinic name is required';
    if (!chiefDentistName.trim()) e.chiefDentistName = 'Name is required';
    if (!registrationNumber.trim()) e.registrationNumber = 'Registration number is required';
    else if (errors.registrationNumber) e.registrationNumber = errors.registrationNumber;
    if (!stateOfRegistration.trim()) e.stateOfRegistration = 'State of registration is required';
    if (!stateOfPractice.trim()) e.stateOfPractice = 'State of practice is required';
    const n = Number(numUsers);
    if (!numUsers || isNaN(n) || n < 1 || n > 500) e.numUsers = 'Enter a valid number (1–500)';
    if (!email.trim()) e.email = 'Email is required';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) e.email = 'Invalid email address';
    else if (!emailVerified) e.email = 'Please verify your email';
    if (!password) e.password = 'Password is required';
    else if (!isPasswordValid(password, chiefDentistName)) e.password = 'Password does not meet all requirements';
    if (password !== confirmPassword) e.confirmPassword = 'Passwords do not match';
    if (!termsAccepted) e.terms = 'Please accept the Terms & Privacy Policy';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const handleSignup = async () => {
    if (!validate()) return;
    setLoading(true);
    try {
      await api.post('/auth/signup', {
        org_type: 'clinic',
        email: email.trim().toLowerCase(),
        password,
        logo,
        clinic_data: {
          clinic_name: clinicName.trim(),
          chief_dentist_name: chiefDentistName.trim(),
          chief_dentist_prefix: prefix,
          registration_number: registrationNumber.trim(),
          state_of_registration: stateOfRegistration.trim(),
          state_of_practice: stateOfPractice.trim(),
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
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={{ flex: 1 }}
          keyboardVerticalOffset={Platform.OS === 'ios' ? 64 : 0}
        >
          <ScrollView
            contentContainerStyle={[
              s.scroll,
              Platform.OS === 'android' && keyboardHeight > 0 ? { paddingBottom: keyboardHeight + 20 } : null
            ]}
            keyboardShouldPersistTaps="handled"
          >

            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back" style={s.backBtn} onPress={() => router.back()}>
              <Ionicons name="arrow-back" size={22} color={THEME.colors.success} />
            </TouchableOpacity>

            <View style={s.headerRow}>
              <Ionicons name="medkit" size={30} color={THEME.colors.success} />
              <Text style={s.title}>Set Up Clinic Workspace</Text>
            </View>
            <Text style={s.subtitle}>Create your dental clinic workspace on Implanr</Text>

            <View style={s.card}>

              {/* Logo (optional) */}
              <View style={s.logoRow}>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="Choose image" style={s.logoCircle} onPress={handlePickLogo}>
                  {logo ? (
                    <Image source={{ uri: logo }} style={s.logoImage} />
                  ) : (
                    <Ionicons name="image-outline" size={26} color={THEME.colors.iconMuted} />
                  )}
                </TouchableOpacity>
                <View style={{ flex: 1 }}>
                  <Text style={s.logoTitle}>Clinic Logo <Text style={s.optional}>(optional)</Text></Text>
                  <TouchableOpacity accessibilityRole="button" onPress={handlePickLogo}>
                    <Text style={s.logoAction}>{logo ? 'Change logo' : 'Upload logo'}</Text>
                  </TouchableOpacity>
                </View>
                {logo && (
                  <TouchableOpacity accessibilityRole="button" accessibilityLabel="Clear" onPress={() => setLogo(null)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                    <Ionicons name="close-circle" size={22} color={THEME.colors.iconMuted} />
                  </TouchableOpacity>
                )}
              </View>

              {/* Clinic Name */}
              <Text style={s.label}>Clinic Name *</Text>
              <TextInput accessibilityLabel="Clinic Name"
                style={[s.input, errors.clinicName && s.inputErr]}
                placeholder="e.g. Smile Dental Clinic"
                value={clinicName}
                onChangeText={setClinicName}
                autoCapitalize="words"
              />
              {errors.clinicName ? <Text style={s.err}>{errors.clinicName}</Text> : null}

              {/* Chief Dentist Name */}
              <Text style={s.label}>Chief Dentist / Owner *</Text>
              <View style={s.prefixRow}>
                <TouchableOpacity accessibilityRole="button" style={s.prefixBtn} onPress={() => setShowPrefixPicker(true)}>
                  <Text style={s.prefixTxt}>{prefix}</Text>
                  <Ionicons name="chevron-down" size={14} color={THEME.colors.textSecondary} />
                </TouchableOpacity>
                <TextInput accessibilityLabel="Full name"
                  style={[s.nameInput, errors.chiefDentistName && s.inputErr]}
                  placeholder="Full name"
                  value={chiefDentistName}
                  onChangeText={setChiefDentistName}
                  autoCapitalize="words"
                />
              </View>
              {errors.chiefDentistName ? <Text style={s.err}>{errors.chiefDentistName}</Text> : null}

              {/* Registration Number */}
              <View style={s.labelRow}>
                <Text style={s.label}>Registration Number *</Text>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="More information" onPress={() => setInfoModal('registration')}>
                  <Ionicons name="information-circle-outline" size={19} color={THEME.colors.success} />
                </TouchableOpacity>
              </View>
              <View style={[s.input, s.regNumberRow, errors.registrationNumber && s.inputErr]}>
                <TextInput
                  style={s.regNumberInput}
                  placeholder="e.g. DCI-12345"
                  value={registrationNumber}
                  onChangeText={(t) => { setRegistrationNumber(t); if (errors.registrationNumber) setErrors((e) => { const { registrationNumber: _d, ...rest } = e; return rest; }); }}
                  onBlur={checkRegistrationNumber}
                  autoCapitalize="characters"
                  autoCorrect={false}
                />
                {checkingRegNumber ? <ActivityIndicator size="small" color={THEME.colors.success} /> : null}
              </View>
              {errors.registrationNumber ? <Text style={s.err}>{errors.registrationNumber}</Text> : null}

              {/* State of Registration */}
              <Text style={s.label}>State of Registration *</Text>
              <TouchableOpacity accessibilityRole="button"
                style={[s.input, s.pickerRow, errors.stateOfRegistration && s.inputErr]}
                onPress={() => setStatePicker('registration')}
              >
                <Text style={stateOfRegistration ? s.pickerValueTxt : s.pickerPlaceholderTxt}>
                  {stateOfRegistration || 'Select state'}
                </Text>
                <Ionicons name="chevron-down" size={18} color={THEME.colors.textSecondary} />
              </TouchableOpacity>
              {errors.stateOfRegistration ? <Text style={s.err}>{errors.stateOfRegistration}</Text> : null}

              {/* State of Practice */}
              <Text style={s.label}>State of Practice *</Text>
              <TouchableOpacity accessibilityRole="button"
                style={[s.input, s.pickerRow, errors.stateOfPractice && s.inputErr]}
                onPress={() => setStatePicker('practice')}
              >
                <Text style={stateOfPractice ? s.pickerValueTxt : s.pickerPlaceholderTxt}>
                  {stateOfPractice || 'Select state'}
                </Text>
                <Ionicons name="chevron-down" size={18} color={THEME.colors.textSecondary} />
              </TouchableOpacity>
              {!stateOfPractice && stateOfRegistration ? (
                <TouchableOpacity accessibilityRole="button" style={s.sameAsBtn} onPress={() => setStateOfPractice(stateOfRegistration)}>
                  <Ionicons name="copy-outline" size={13} color={THEME.colors.success} />
                  <Text style={s.sameAsTxt}>Same as registration state</Text>
                </TouchableOpacity>
              ) : null}
              {errors.stateOfPractice ? <Text style={s.err}>{errors.stateOfPractice}</Text> : null}

              {/* Number of Users */}
              <View style={s.labelRow}>
                <Text style={s.label}>Number of People Using the App *</Text>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="More information" onPress={() => setInfoModal('users')}>
                  <Ionicons name="information-circle-outline" size={19} color={THEME.colors.success} />
                </TouchableOpacity>
              </View>
              <TextInput
                style={[s.input, errors.numUsers && s.inputErr]}
                placeholder="e.g. 8"
                value={numUsers}
                onChangeText={setNumUsers}
                keyboardType="number-pad"
              />
              {errors.numUsers ? <Text style={s.err}>{errors.numUsers}</Text> : null}

              {/* Email */}
              <Text style={s.label}>Email *</Text>
              <OtpEmailField
                value={email}
                onChangeText={setEmail}
                verified={emailVerified}
                onVerifiedChange={setEmailVerified}
                placeholder="doctor@clinic.com"
                error={errors.email}
              />

              {/* Password */}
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
              <PasswordRequirements password={password} fullName={chiefDentistName} />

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

              {/* Terms */}
              <TouchableOpacity accessibilityRole="checkbox" accessibilityState={{ checked: !!(termsAccepted) }} style={s.termsRow} onPress={() => setTermsAccepted(!termsAccepted)} activeOpacity={0.8}>
                <Ionicons
                  name={termsAccepted ? 'checkbox' : 'square-outline'}
                  size={22}
                  color={termsAccepted ? THEME.colors.success : THEME.colors.iconMuted}
                />
                <Text style={s.termsTxt}>
                  I agree to the{' '}
                  <Text style={s.link} onPress={() => router.push('/legal/terms')}>Terms of Service</Text>
                  {' '}and{' '}
                  <Text style={s.link} onPress={() => router.push('/legal/privacy-policy')}>Privacy Policy</Text>
                </Text>
              </TouchableOpacity>
              {errors.terms ? <Text style={s.err}>{errors.terms}</Text> : null}

              {/* Submit */}
              <TouchableOpacity accessibilityRole="button"
                style={[s.submitBtn, loading && s.btnDisabled]}
                onPress={handleSignup}
                disabled={loading}
              >
                {loading
                  ? <ActivityIndicator color={THEME.colors.textInverse} />
                  : <Text style={s.submitTxt}>Create Clinic Workspace</Text>
                }
              </TouchableOpacity>

              <TouchableOpacity accessibilityRole="button" style={s.loginLink} onPress={() => router.replace('/auth/login')}>
                <Text style={s.loginLinkTxt}>Already have an account? Sign In</Text>
              </TouchableOpacity>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>

      {/* Prefix Picker */}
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

      {/* State Picker */}
      <Modal visible={!!statePicker} animationType="slide" transparent>
<ToastHost />
        <View style={s.sheetOverlay}>
          <View style={s.sheet}>
            <View style={s.sheetHeader}>
              <Text style={s.sheetTitle}>
                {statePicker === 'registration' ? 'State of Registration' : 'State of Practice'}
              </Text>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close" onPress={() => setStatePicker(null)}>
                <Ionicons name="close" size={24} color={THEME.colors.text} />
              </TouchableOpacity>
            </View>
            <FlatList
              data={INDIAN_STATES}
              keyExtractor={(item) => item}
              renderItem={({ item }) => {
                const selected = statePicker === 'registration' ? stateOfRegistration === item : stateOfPractice === item;
                return (
                  <TouchableOpacity accessibilityRole="button"
                    style={[s.stateItem, selected && s.stateItemSel]}
                    onPress={() => {
                      if (statePicker === 'registration') setStateOfRegistration(item);
                      else setStateOfPractice(item);
                      setStatePicker(null);
                    }}
                  >
                    <Text style={[s.stateItemTxt, selected && s.stateItemTxtSel]}>{item}</Text>
                    {selected && <Ionicons name="checkmark-circle" size={18} color={THEME.colors.success} />}
                  </TouchableOpacity>
                );
              }}
            />
          </View>
        </View>
      </Modal>

      {/* Info Modal */}
      <Modal visible={!!infoModal} animationType="fade" transparent>
<ToastHost />
        <Pressable accessible={false} style={s.centeredOverlay} onPress={() => setInfoModal(null)}>
          <View style={s.infoCard}>
            <Ionicons name="information-circle" size={28} color={THEME.colors.success} style={{ marginBottom: 8 }} />
            {infoModal === 'registration' ? (
              <>
                <Text style={s.infoTitle}>Registration Number</Text>
                <Text style={s.infoBody}>
                  The dental registration number of the clinic, or of the Chief Dentist if the clinic itself isn't separately registered. This must be unique — each registration number can only be onboarded once.
                </Text>
              </>
            ) : (
              <>
                <Text style={s.infoTitle}>Number of Users</Text>
                <Text style={s.infoBody}>
                  Count everyone who will use the app — Chief Dentist, Dentists, and Dental Assistants.
                </Text>
              </>
            )}
            <TouchableOpacity accessibilityRole="button" style={s.infoCloseBtn} onPress={() => setInfoModal(null)}>
              <Text style={s.infoCloseTxt}>Got it</Text>
            </TouchableOpacity>
          </View>
        </Pressable>
      </Modal>

      {/* Success Modal */}
      <Modal visible={showSuccess} animationType="fade" transparent statusBarTranslucent>
<ToastHost />
        <View style={s.successOverlay}>
          <View style={s.successCard}>
            <View style={s.successIconWrap}>
              <Ionicons name="checkmark-circle" size={72} color={THEME.colors.success} />
            </View>
            <Text style={s.successTitle}>Workspace Created!</Text>
            <Text style={s.successBody}>
              Your clinic workspace has been set up successfully. Sign in with your credentials to get started.
            </Text>
            <TouchableOpacity accessibilityRole="button"
              style={s.successBtn}
              onPress={() => { setShowSuccess(false); router.replace('/auth/login'); }}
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
  optional: { fontWeight: '400', color: THEME.colors.textMuted },
  logoRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  logoCircle: { width: 56, height: 56, borderRadius: 28, backgroundColor: THEME.colors.background, borderWidth: 1.5, borderColor: THEME.colors.border, justifyContent: 'center', alignItems: 'center', overflow: 'hidden' },
  logoImage: { width: 56, height: 56, borderRadius: 28 },
  logoTitle: { fontSize: 13, fontWeight: '600', color: THEME.colors.textBody },
  logoAction: { fontSize: 13, color: THEME.colors.success, fontWeight: '600', marginTop: 3 },
  input: { borderWidth: 1.5, borderColor: THEME.colors.borderStrong, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 11, fontSize: 15, color: THEME.colors.text, backgroundColor: THEME.colors.surfaceSubtle },
  inputErr: { borderColor: THEME.colors.danger },
  err: { fontSize: 12, color: THEME.colors.danger, marginTop: 3 },
  labelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 14, marginBottom: 6 },
  regNumberRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 3 },
  regNumberInput: { flex: 1, fontSize: 15, color: THEME.colors.text, paddingVertical: 8 },
  sameAsBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 },
  sameAsTxt: { fontSize: 13, color: THEME.colors.success },
  pickerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  pickerValueTxt: { fontSize: 15, color: THEME.colors.text },
  pickerPlaceholderTxt: { fontSize: 15, color: THEME.colors.textMuted },
  sheetOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: THEME.colors.surface, borderTopLeftRadius: 20, borderTopRightRadius: 20, maxHeight: '75%', minHeight: '50%' },
  sheetHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: 1, borderBottomColor: THEME.colors.borderLight },
  sheetTitle: { fontSize: 17, fontWeight: '700', color: THEME.colors.text },
  stateItem: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: THEME.colors.borderLight },
  stateItemSel: { backgroundColor: THEME.colors.successLight },
  stateItemTxt: { fontSize: 15, color: THEME.colors.textBody },
  stateItemTxtSel: { color: THEME.colors.success, fontWeight: '700' },
  infoCard: { backgroundColor: THEME.colors.surface, borderRadius: 16, margin: 30, padding: 24, alignItems: 'center', maxWidth: 340 },
  infoTitle: { fontSize: 17, fontWeight: '700', color: THEME.colors.text, marginBottom: 10, textAlign: 'center' },
  infoBody: { fontSize: 14, color: THEME.colors.textSecondary, textAlign: 'center', lineHeight: 22 },
  infoCloseBtn: { marginTop: 18, backgroundColor: THEME.colors.success, borderRadius: 10, paddingHorizontal: 28, paddingVertical: 10 },
  infoCloseTxt: { color: THEME.colors.textInverse, fontWeight: '700', fontSize: 14 },
  prefixRow: { flexDirection: 'row', gap: 8 },
  prefixBtn: { borderWidth: 1.5, borderColor: THEME.colors.borderStrong, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 11, flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: THEME.colors.surfaceSubtle },
  prefixTxt: { fontSize: 15, color: THEME.colors.text, fontWeight: '600' },
  nameInput: { flex: 1, borderWidth: 1.5, borderColor: THEME.colors.borderStrong, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 11, fontSize: 15, color: THEME.colors.text, backgroundColor: THEME.colors.surfaceSubtle },
  pwRow: { borderWidth: 1.5, borderColor: THEME.colors.borderStrong, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 3, flexDirection: 'row', alignItems: 'center', backgroundColor: THEME.colors.surfaceSubtle },
  pwInput: { flex: 1, fontSize: 15, color: THEME.colors.text, paddingVertical: 8 },
  termsRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginTop: 18 },
  termsTxt: { flex: 1, fontSize: 13, color: THEME.colors.textSecondary, lineHeight: 20 },
  link: { color: THEME.colors.success, fontWeight: '600' },
  submitBtn: { backgroundColor: THEME.colors.success, borderRadius: 12, paddingVertical: 15, alignItems: 'center', marginTop: 20 },
  btnDisabled: { opacity: 0.6 },
  submitTxt: { color: THEME.colors.textInverse, fontSize: 16, fontWeight: '700' },
  loginLink: { alignItems: 'center', marginTop: 16 },
  loginLinkTxt: { color: THEME.colors.success, fontSize: 14 },
  centeredOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', alignItems: 'center' },
  prefixSheet: { backgroundColor: THEME.colors.surface, borderRadius: 14, padding: 8, minWidth: 150 },
  prefixItem: { paddingHorizontal: 20, paddingVertical: 12, borderRadius: 8 },
  prefixItemSel: { backgroundColor: THEME.colors.successLight },
  prefixItemTxt: { fontSize: 15, color: THEME.colors.textBody },
  prefixItemTxtSel: { color: THEME.colors.success, fontWeight: '700' },
  successOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', alignItems: 'center', padding: 32 },
  successCard: { backgroundColor: THEME.colors.surface, borderRadius: 24, padding: 32, alignItems: 'center', width: '100%', maxWidth: 360 },
  successIconWrap: { width: 100, height: 100, borderRadius: 50, backgroundColor: THEME.colors.successLight, justifyContent: 'center', alignItems: 'center', marginBottom: 20 },
  successTitle: { fontSize: 24, fontWeight: '800', color: THEME.colors.text, marginBottom: 12, textAlign: 'center' },
  successBody: { fontSize: 15, color: THEME.colors.textSecondary, textAlign: 'center', lineHeight: 24, marginBottom: 28 },
  successBtn: { backgroundColor: THEME.colors.success, borderRadius: 14, paddingVertical: 15, paddingHorizontal: 40, alignItems: 'center', width: '100%' },
  successBtnTxt: { color: THEME.colors.textInverse, fontSize: 16, fontWeight: '700' },
});

// iOS: no self-service signup / plans in the app (see utils/storePolicy).
export default function ClinicRegisterScreenGate() {
  if (HIDE_COMMERCE) return <Redirect href={'/auth/request-access' as any} />;
  return <ClinicRegisterScreen />;
}
