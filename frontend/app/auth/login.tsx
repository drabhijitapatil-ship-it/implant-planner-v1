import { THEME } from '@/constants/theme';
import React, { useState, useEffect, useRef } from "react";
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  Animated,
  Pressable,
  Image,
  Keyboard,
} from "react-native";
import { TouchableOpacity } from "@/components/Touchable";
import ScrollView from "@/components/KeyboardAwareScrollView";
import { LinearGradient } from "expo-linear-gradient";
import { useAuth } from "../../contexts/AuthContext";
import { useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { ONBOARDING_VERSION } from "../../components/onboarding/content/onboardingContent";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import Constants from "expo-constants";
import { HIDE_COMMERCE } from "../../utils/storePolicy";
import { appVersionLabel } from "../../utils/appVersion";

export default function LoginScreen() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  const [emailFocus, setEmailFocus] = useState(false);
  const [passwordFocus, setPasswordFocus] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [generalError, setGeneralError] = useState<string | null>(null);

  const emailInputRef = useRef<TextInput>(null);
  const passwordInputRef = useRef<TextInput>(null);

  const { login, refreshUser } = useAuth();
  const router = useRouter();
  const appVersion = Constants.expoConfig?.version || "1.2.9";

  const logoAnim = useRef(new Animated.Value(0)).current;
  const buttonScale = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    Animated.loop(
      Animated.sequence([
        Animated.timing(logoAnim, {
          toValue: 1,
          duration: 1800,
          useNativeDriver: true,
        }),
        Animated.timing(logoAnim, {
          toValue: 0,
          duration: 1800,
          useNativeDriver: true,
        }),
      ]),
    ).start();
  }, []);

  const handlePressIn = () => {
    Animated.spring(buttonScale, {
      toValue: 0.97,
      useNativeDriver: true,
    }).start();
  };
  const handlePressOut = () => {
    Animated.spring(buttonScale, {
      toValue: 1,
      friction: 3,
      useNativeDriver: true,
    }).start();
  };

  const handleLogin = async () => {
    setEmailError(null);
    setPasswordError(null);
    setGeneralError(null);

    let hasError = false;

    if (!email) {
      setEmailError("Email address is required");
      hasError = true;
    } else {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(email.trim())) {
        setEmailError("Please enter a valid email address");
        hasError = true;
      }
    }

    if (!password) {
      setPasswordError("Password is required");
      hasError = true;
    }

    if (hasError) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(
        () => {},
      );
      return;
    }

    setLoading(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});

    try {
      await login(email.trim(), password.trim());
      const me = await refreshUser();
      const seenVersion = (me as any)?.workflow_seen_version || 0;

      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
        () => {},
      );

      if (me?.role === "super_admin") {
        router.replace("/super-admin-dashboard");
        return;
      }

      if (!me?.workflow_seen_at || seenVersion < ONBOARDING_VERSION) {
        router.replace("/onboarding");
        return;
      }
      router.replace("/(tabs)/dashboard");
    } catch (error: any) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(
        () => {},
      );
      const detail =
        error.response?.data?.detail ||
        error.response?.data?.error ||
        error.message ||
        "Authentication failed. Please try again.";
      setGeneralError(
        typeof detail === "string" ? detail : JSON.stringify(detail),
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <LinearGradient
      colors={THEME.gradients.auth}
      style={styles.container}
    >
      <SafeAreaView style={{ flex: 1 }}>
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={{ flex: 1 }}
        >
          <ScrollView
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            // Extra room so the "Log In" button below the password field stays
            // visible with the keyboard open, not just the focused field.
            keyboardBottomOffset={140}
          >
            <View style={styles.innerContainer}>
              <View style={styles.bgWaveBottom} />

              <Image
                source={require("../../assets/images/icon_2.png")}
                style={styles.logo}
                resizeMode="contain"
                data-testid="hero-image"
              />

              <Text style={styles.appName} data-testid="app-title">
                Implanr
              </Text>
              <Text style={styles.tagline}>Implant Planning Assistant</Text>

              <View style={styles.features}>
                <Text style={styles.feature}>Plan</Text>
                <Text style={styles.featureDot}>&bull;</Text>
                <Text style={styles.feature}>Visualize</Text>
                <Text style={styles.featureDot}>&bull;</Text>
                <Text style={styles.feature}>Restore</Text>
              </View>

              <View style={styles.card}>
                <Text style={styles.welcomeText}>Welcome Back</Text>
                <Text style={styles.welcomeSubtext}>
                  Sign in to continue planning with confidence.
                </Text>

                {generalError && (
                  <View style={styles.errorBanner}>
                    <Ionicons
                      name="alert-circle"
                      size={20}
                      color={THEME.colors.danger}
                      style={styles.errorBannerIcon}
                    />
                    <Text style={styles.errorBannerText}>{generalError}</Text>
                  </View>
                )}

                {/* Email */}
                <Pressable accessible={false}
                  onPress={() => emailInputRef.current?.focus()}
                  style={[
                    styles.inputContainer,
                    emailFocus && styles.inputContainerActive,
                    emailError ? styles.inputContainerError : null,
                  ]}
                >
                  <View style={styles.iconBox} pointerEvents="none">
                    <Ionicons
                      name="person-outline"
                      size={22}
                      color={
                        emailFocus
                          ? THEME.colors.primary
                          : emailError
                            ? THEME.colors.danger
                            : THEME.colors.textBody
                      }
                    />
                  </View>
                  <View style={styles.textInputWrapper}>
                    <Text
                      pointerEvents="none"
                      style={[
                        styles.inputLabel,
                        emailFocus && styles.inputLabelActive,
                        emailError ? styles.inputLabelError : null,
                      ]}
                    >
                      Login ID
                    </Text>
                    <TextInput accessibilityLabel="Login ID"
                      ref={emailInputRef}
                      placeholder="e.g. Name.surname@dental.edu"
                      placeholderTextColor={THEME.colors.placeholder}
                      value={email}
                      onChangeText={(text) => {
                        // Autofill (password manager / keychain) fills in one
                        // jump; if the password is already there too, close the
                        // keyboard so the Log In button isn't hidden behind it.
                        if (text.length - email.length > 1 && password) Keyboard.dismiss();
                        setEmail(text);
                        if (emailError) setEmailError(null);
                        if (generalError) setGeneralError(null);
                      }}
                      style={styles.inputField}
                      onFocus={() => {
                        setEmailFocus(true);
                        Haptics.impactAsync(
                          Haptics.ImpactFeedbackStyle.Light,
                        ).catch(() => {});
                      }}
                      onBlur={() => setEmailFocus(false)}
                      keyboardType="email-address"
                      autoCapitalize="none"
                      autoCorrect={false}
                      autoComplete="username"
                      textContentType="username"
                      importantForAutofill="yes"
                      returnKeyType="next"
                      blurOnSubmit={false}
                      onSubmitEditing={() => passwordInputRef.current?.focus()}
                      data-testid="login-email-input"
                    />
                  </View>
                </Pressable>
                {emailError && (
                  <Text style={styles.fieldErrorText}>{emailError}</Text>
                )}

                {/* Password */}
                <Pressable accessible={false}
                  onPress={() => passwordInputRef.current?.focus()}
                  style={[
                    styles.inputContainer,
                    styles.passwordSpacing,
                    passwordFocus && styles.inputContainerActive,
                    passwordError ? styles.inputContainerError : null,
                  ]}
                >
                  <View style={styles.iconBox} pointerEvents="none">
                    <Ionicons
                      name="lock-closed-outline"
                      size={22}
                      color={
                        passwordFocus
                          ? THEME.colors.primary
                          : passwordError
                            ? THEME.colors.danger
                            : THEME.colors.textBody
                      }
                    />
                  </View>
                  <View style={styles.textInputWrapper}>
                    <Text
                      pointerEvents="none"
                      style={[
                        styles.inputLabel,
                        passwordFocus && styles.inputLabelActive,
                        passwordError ? styles.inputLabelError : null,
                      ]}
                    >
                      Password
                    </Text>
                    <TextInput accessibilityLabel="Password"
                      ref={passwordInputRef}
                      placeholder="Enter password"
                      secureTextEntry={!showPassword}
                      placeholderTextColor={THEME.colors.placeholder}
                      value={password}
                      onChangeText={(text) => {
                        // Autofilled in one jump (not typed) → close the keyboard
                        // so the Log In button is visible.
                        if (text.length - password.length > 1) Keyboard.dismiss();
                        setPassword(text);
                        if (passwordError) setPasswordError(null);
                        if (generalError) setGeneralError(null);
                      }}
                      style={styles.inputField}
                      onFocus={() => {
                        setPasswordFocus(true);
                        Haptics.impactAsync(
                          Haptics.ImpactFeedbackStyle.Light,
                        ).catch(() => {});
                      }}
                      onBlur={() => setPasswordFocus(false)}
                      autoCapitalize="none"
                      autoCorrect={false}
                      autoComplete="password"
                      textContentType="password"
                      importantForAutofill="yes"
                      returnKeyType="go"
                      onSubmitEditing={() => {
                        Keyboard.dismiss();
                        handleLogin();
                      }}
                      data-testid="login-password-input"
                    />
                  </View>
                  <TouchableOpacity accessibilityRole="button" accessibilityLabel={showPassword ? "Hide password" : "Show password"}
                    onPress={() => {
                      setShowPassword(!showPassword);
                      Haptics.impactAsync(
                        Haptics.ImpactFeedbackStyle.Light,
                      ).catch(() => {});
                    }}
                    style={styles.eyeButton}
                  >
                    <Ionicons
                      name={showPassword ? "eye-off-outline" : "eye-outline"}
                      size={20}
                      color={THEME.colors.iconMuted}
                    />
                  </TouchableOpacity>
                </Pressable>
                {passwordError && (
                  <Text style={styles.fieldErrorText}>{passwordError}</Text>
                )}
                <TouchableOpacity accessibilityRole="button"
                  style={styles.forgotBtn}
                  onPress={() => router.push('/auth/forgot-password')}
                  data-testid="forgot-password-link"
                >
                  <Text style={styles.forgotText}>Forgot Password?</Text>
                </TouchableOpacity>

                <Animated.View
                  style={{ transform: [{ scale: buttonScale }], marginTop: 12 }}
                >
                  <Pressable accessibilityRole="button"
                    onPressIn={handlePressIn}
                    onPressOut={handlePressOut}
                    onPress={handleLogin}
                    disabled={loading}
                    style={[
                      styles.loginButton,
                      loading && styles.buttonDisabled,
                    ]}
                    testID="login-submit-btn"
                    data-testid="login-submit-btn"
                  >
                    {loading ? (
                      <ActivityIndicator color={THEME.colors.textInverse} />
                    ) : (
                      <View style={styles.buttonContent}>
                        <Text style={styles.loginText}>Log In</Text>
                        <Ionicons
                          name="arrow-forward"
                          size={18}
                          color={THEME.colors.textInverse}
                          style={styles.arrowIcon}
                        />
                      </View>
                    )}
                  </Pressable>
                </Animated.View>

                <View style={styles.dividerRow}>
                  <View style={styles.dividerLine} />
                  <Text style={styles.dividerText}>OR</Text>
                  <View style={styles.dividerLine} />
                </View>

                <TouchableOpacity accessibilityRole="button"
                  onPress={() => router.push((HIDE_COMMERCE ? "/auth/request-access" : "/auth/register") as any)}
                  disabled={loading}
                  style={styles.registerButton}
                  data-testid="register-link"
                >
                  <Ionicons
                    name={HIDE_COMMERCE ? "mail-outline" : "person-add-outline"}
                    size={18}
                    color={THEME.colors.primary}
                    style={styles.registerIcon}
                  />
                  <Text style={styles.registerText}>{HIDE_COMMERCE ? "Request Access for Your Institution" : "Create Account"}</Text>
                </TouchableOpacity>

                <Text style={styles.versionText} data-testid="app-version">
                  Version {appVersionLabel() || appVersion}
                </Text>
              </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scrollContent: { flexGrow: 1 },
  innerContainer: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
    width: "100%",
  },
  bgWaveBottom: {
    position: "absolute",
    width: 320,
    height: 320,
    borderRadius: 160,
    backgroundColor: "rgba(255, 255, 255, 0.52)",
    top: 220,
    left: -140,
  },
  logoBadge: {
    width: 120,
    height: 120,
    borderRadius: 24,
    backgroundColor: THEME.colors.surface,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: THEME.colors.black,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.08,
    shadowRadius: 16,
    elevation: 5,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.8)",
  },
  logo: { width: 120, height: 120 },
  appName: {
    fontSize: 42,
    fontWeight: "700",
    color: THEME.colors.text,
    letterSpacing: 0.5,
    textAlign: "center",
    marginTop: 16,
  },
  tagline: {
    fontSize: 16,
    fontWeight: "500",
    color: "#7d8ca6ff",
    marginBottom: 8,
    textAlign: "center",
  },
  features: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 28,
  },
  feature: { color: "#0053a6ff", fontSize: 14, fontWeight: "700" },
  featureDot: { color: "rgba(0, 122, 255, 0.4)", fontSize: 14 },
  card: {
    width: "100%",
    maxWidth: 500,
    borderRadius: 28,
    padding: 24,
    backgroundColor: THEME.colors.surface,
    shadowColor: THEME.colors.surfaceDark,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.06,
    shadowRadius: 20,
    elevation: 8,
    borderWidth: 1,
    borderColor: "rgba(0, 0, 0, 0.03)",
  },
  welcomeText: {
    fontSize: 22,
    fontWeight: "800",
    color: THEME.colors.text,
    marginBottom: 4,
  },
  welcomeSubtext: { fontSize: 14, color: THEME.colors.textMuted, marginBottom: 20 },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: THEME.colors.background,
    borderWidth: 1,
    borderColor: THEME.colors.dangerBorder,
    borderRadius: 14,
    padding: 12,
    marginBottom: 16,
  },
  errorBannerIcon: { marginRight: 8 },
  errorBannerText: {
    flex: 1,
    color: THEME.colors.danger,
    fontSize: 13,
    fontWeight: "600",
    lineHeight: 18,
  },
  inputContainer: {
    flexDirection: "row",
    alignItems: "center",
    height: 66,
    borderRadius: 16,
    backgroundColor: THEME.colors.surface,
    borderWidth: 1,
    borderColor: THEME.colors.border,
    paddingHorizontal: 10,
  },
  passwordSpacing: { marginTop: 16 },
  inputContainerActive: {
    borderColor: THEME.colors.primary,
    shadowColor: THEME.colors.primary,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.1,
    shadowRadius: 6,
  },
  inputContainerError: { borderColor: THEME.colors.danger },
  iconBox: {
    width: 46,
    height: 46,
    borderRadius: 12,
    backgroundColor: THEME.colors.primaryLight,
    justifyContent: "center",
    alignItems: "center",
  },
  textInputWrapper: { flex: 1, paddingLeft: 12, justifyContent: "center" },
  inputLabel: {
    fontSize: 12,
    fontWeight: "700",
    color: THEME.colors.textMuted,
    textTransform: "uppercase",
    letterSpacing: 0.5,
    marginBottom: 1,
  },
  inputLabelActive: { color: THEME.colors.primary },
  inputLabelError: { color: THEME.colors.danger },
  inputField: {
    fontSize: 15,
    color: THEME.colors.text,
    fontWeight: "500",
    height: 30,
    padding: 0,
  },
  eyeButton: { padding: 8 },
  fieldErrorText: {
    color: THEME.colors.danger,
    fontSize: 12,
    fontWeight: "600",
    marginTop: 6,
    marginLeft: 12,
  },
  forgotBtn: { alignSelf: "flex-end", marginTop: 10, marginBottom: 18 },
  forgotText: { fontSize: 13, color: THEME.colors.primary, fontWeight: "600" },
  loginButton: {
    height: 54,
    borderRadius: 14,
    backgroundColor: THEME.colors.primary,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: THEME.colors.primary,
    shadowOpacity: 0.25,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 5 },
    elevation: 4,
  },
  buttonContent: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    width: "100%",
    paddingHorizontal: 20,
  },
  arrowIcon: { position: "absolute", right: 20 },
  buttonDisabled: { opacity: 0.5 },
  loginText: { color: THEME.colors.textInverse, fontSize: 16, fontWeight: "700" },
  dividerRow: {
    flexDirection: "row",
    alignItems: "center",
    marginVertical: 20,
    gap: 10,
  },
  dividerLine: { flex: 1, height: 1, backgroundColor: THEME.colors.surfaceMuted },
  dividerText: { color: THEME.colors.textMuted, fontSize: 12, fontWeight: "700" },
  registerButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    height: 54,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: THEME.colors.primary,
    backgroundColor: "transparent",
  },
  registerIcon: { marginRight: 8 },
  registerText: { color: THEME.colors.primary, fontSize: 16, fontWeight: "700" },
  versionText: {
    textAlign: "center",
    fontSize: 12,
    color: THEME.colors.textMuted,
    marginTop: 18,
    fontWeight: "500",
    letterSpacing: 0.5,
  },
});

