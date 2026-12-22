/**
 * Notification settings (UI/UX plan item 11): which kinds of alert reach the
 * phone, and an optional once-a-day summary. In-app notifications are always
 * kept; these switches only change what is pushed to the phone.
 */
import React, { useEffect, useState } from 'react';
import { View, Text, Switch, ScrollView, StyleSheet, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import api from '../utils/api';
import { notify } from '../utils/toast';
import BackButton from '../components/BackButton';
import { THEME } from '../constants/theme';

type Prefs = { push: Record<string, boolean>; daily_summary: boolean };

export default function NotificationSettings() {
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [cats, setCats] = useState<{ key: string; label: string }[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.get('/notifications/preferences')
      .then((r) => { setPrefs(r.data.prefs); setCats(r.data.categories || []); })
      .catch(() => notify('Could not load', 'Your notification settings could not be loaded. Try again.'));
  }, []);

  const save = async (next: Prefs, patch: Partial<Prefs> & { push?: Record<string, boolean> }) => {
    const prev = prefs;
    setPrefs(next);
    setSaving(true);
    try {
      const r = await api.put('/notifications/preferences', patch);
      setPrefs(r.data.prefs);
    } catch {
      setPrefs(prev);
      notify('Not saved', 'The change was not saved. Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      <View style={s.bar}>
        <BackButton />
        <Text style={s.h1} accessibilityRole="header">Notification settings</Text>
        {saving && <ActivityIndicator size="small" color={THEME.colors.primary} />}
      </View>
      {!prefs ? (
        <ActivityIndicator color={THEME.colors.primary} style={{ marginTop: 40 }} />
      ) : (
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 60, gap: 16 }}>
          <View style={s.card}>
            <View style={s.row}>
              <View style={{ flex: 1 }}>
                <Text style={s.label}>Daily summary</Text>
                <Text style={s.help}>One push each morning (8 AM India time) with your unread updates. Approvals still arrive straight away.</Text>
              </View>
              <Switch
                accessibilityLabel="Daily summary"
                value={prefs.daily_summary}
                onValueChange={(v) => save({ ...prefs, daily_summary: v }, { daily_summary: v })}
                testID="pref-daily-summary"
              />
            </View>
          </View>

          <Text style={s.section} accessibilityRole="header">Send to my phone</Text>
          <View style={s.card}>
            {cats.map((c, i) => (
              <View key={c.key} style={[s.row, i > 0 && s.divider]}>
                <Text style={[s.label, { flex: 1 }]}>{c.label}</Text>
                <Switch
                  accessibilityLabel={c.label}
                  value={prefs.push[c.key] !== false}
                  onValueChange={(v) => save({ ...prefs, push: { ...prefs.push, [c.key]: v } }, { push: { [c.key]: v } })}
                  testID={`pref-push-${c.key}`}
                />
              </View>
            ))}
          </View>
          <Text style={s.note}>
            Everything still appears in Notifications inside the app. When several updates about one case arrive together, your phone gets one alert, not a burst.
          </Text>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: THEME.colors.background },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: THEME.colors.surface, borderBottomWidth: 1, borderBottomColor: THEME.colors.border },
  h1: { flex: 1, fontSize: 18, fontWeight: '800', color: THEME.colors.text },
  section: { fontSize: 13, fontWeight: '700', color: THEME.colors.textSecondary, letterSpacing: 0.3, marginBottom: -6 },
  card: { backgroundColor: THEME.colors.surface, borderRadius: THEME.radii.lg, borderWidth: 1, borderColor: THEME.colors.border, paddingHorizontal: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 10 },
  divider: { borderTopWidth: 1, borderTopColor: THEME.colors.border },
  label: { fontSize: 15, fontWeight: '600', color: THEME.colors.text },
  help: { fontSize: 13, color: THEME.colors.textSecondary, marginTop: 3, lineHeight: 18 },
  note: { fontSize: 13, color: THEME.colors.textSecondary, lineHeight: 19 },
});
