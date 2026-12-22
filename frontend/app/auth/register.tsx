import { THEME } from '@/constants/theme';
import { Redirect } from 'expo-router';
import { HIDE_COMMERCE } from '../../utils/storePolicy';
import React from "react";
import {
  View,
  Text,
  StyleSheet,
} from "react-native";
import { TouchableOpacity } from "@/components/Touchable";
import ScrollView from "@/components/KeyboardAwareScrollView";
import { LinearGradient } from "expo-linear-gradient";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";

const OPTIONS = [
  {
    route: "/auth/register-college",
    icon: "school-outline" as const,
    title: "Dental College",
    description: "Set up a workspace for your institution. Manage supervisors, postgrad students, and cases under one roof.",
    tag: "For institutions",
    tagColor: THEME.colors.primary,
    tagBg: THEME.colors.primaryLight,
    iconBg: THEME.colors.primaryLight,
    iconColor: THEME.colors.primary,
    borderColor: THEME.colors.primaryBorder,
  },
  {
    route: "/auth/register-clinic",
    icon: "medkit-outline" as const,
    title: "Dental Clinic",
    description: "Set up a workspace for your private practice. Plan implant cases and manage clinical workflows.",
    tag: "For practitioners",
    tagColor: THEME.colors.success,
    tagBg: THEME.colors.successLight,
    iconBg: THEME.colors.successLight,
    iconColor: THEME.colors.success,
    borderColor: THEME.colors.successBorder,
  },
];

function RegisterScreen() {
  const router = useRouter();

  return (
    <LinearGradient colors={THEME.gradients.auth} style={styles.container}>
      <SafeAreaView style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>

          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back" style={styles.backBtn} onPress={() => router.back()}>
            <Ionicons name="arrow-back" size={22} color={THEME.colors.primary} />
          </TouchableOpacity>

          <View style={styles.header}>
            <Text style={styles.title}>Create Account</Text>
            <Text style={styles.subtitle}>Choose your workspace type to get started with Implanr</Text>
          </View>

          <View style={styles.cards}>
            {OPTIONS.map((opt) => (
              <TouchableOpacity accessibilityRole="button"
                key={opt.route}
                style={[styles.card, { borderColor: opt.borderColor }]}
                onPress={() => router.push(opt.route as any)}
                activeOpacity={0.85}
              >
                <View style={styles.cardTop}>
                  <View style={[styles.iconWrap, { backgroundColor: opt.iconBg }]}>
                    <Ionicons name={opt.icon} size={32} color={opt.iconColor} />
                  </View>
                  <View style={[styles.tag, { backgroundColor: opt.tagBg }]}>
                    <Text style={[styles.tagText, { color: opt.tagColor }]}>{opt.tag}</Text>
                  </View>
                </View>

                <Text accessibilityRole="header" style={styles.cardTitle}>{opt.title}</Text>
                <Text style={styles.cardDesc}>{opt.description}</Text>

                <View style={styles.cardFooter}>
                  <Text style={[styles.selectText, { color: opt.iconColor }]}>Get started</Text>
                  <Ionicons name="arrow-forward" size={16} color={opt.iconColor} />
                </View>
              </TouchableOpacity>
            ))}
          </View>

          <TouchableOpacity accessibilityRole="button" style={styles.loginRow} onPress={() => router.replace("/auth/login")}>
            <Text style={styles.loginText}>
              Already have an account?{" "}
              <Text style={styles.loginLink}>Sign In</Text>
            </Text>
          </TouchableOpacity>

        </ScrollView>
      </SafeAreaView>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { padding: 24, paddingBottom: 48 },
  backBtn: { marginBottom: 20 },
  header: { marginBottom: 28 },
  title: { fontSize: 28, fontWeight: "800", color: THEME.colors.text, marginBottom: 8 },
  subtitle: { fontSize: 15, color: THEME.colors.textMuted, lineHeight: 22 },
  cards: { gap: 16 },
  card: {
    backgroundColor: THEME.colors.surface,
    borderRadius: 20,
    padding: 22,
    borderWidth: 1.5,
    shadowColor: THEME.colors.surfaceDark,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.06,
    shadowRadius: 12,
    elevation: 3,
  },
  cardTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 14,
  },
  iconWrap: {
    width: 58,
    height: 58,
    borderRadius: 16,
    justifyContent: "center",
    alignItems: "center",
  },
  tag: {
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 4,
    alignSelf: "flex-start",
  },
  tagText: { fontSize: 11, fontWeight: "700" },
  cardTitle: { fontSize: 19, fontWeight: "800", color: THEME.colors.text, marginBottom: 8 },
  cardDesc: { fontSize: 14, color: THEME.colors.textMuted, lineHeight: 21, marginBottom: 18 },
  cardFooter: { flexDirection: "row", alignItems: "center", gap: 6 },
  selectText: { fontSize: 14, fontWeight: "700" },
  loginRow: { alignItems: "center", marginTop: 36 },
  loginText: { fontSize: 14, color: THEME.colors.textMuted },
  loginLink: { color: THEME.colors.primary, fontWeight: "700" },
});

// iOS: no self-service signup / plans in the app (see utils/storePolicy).
export default function RegisterScreenGate() {
  if (HIDE_COMMERCE) return <Redirect href={'/auth/request-access' as any} />;
  return <RegisterScreen />;
}
