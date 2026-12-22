import { THEME } from '@/constants/theme';
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, TextInput, ScrollView, Switch } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import api from '../utils/api';

import { styles } from '../components/torque/TorqueSection';
import { notify } from '../utils/toast';
import { EmptyState, ErrorState, ListSkeleton } from '../components/ListState';
import { loadErrorText } from '../utils/loadError';

const EMPTY = { label: '', manufacturer: '', type: 'toggle', serial_number: '', last_calibrated_on: '', active: true };

/** T7 — torque wrench register (edited by supervisors and the Implant In-charge). */
export default function TorqueWrenches() {
  const router = useRouter();
  const [data, setData] = useState<any>(null);
  const [types, setTypes] = useState<any[]>([]);
  const [form, setForm] = useState<any>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const load = useCallback(async () => setData((await api.get('/torque-wrenches')).data), []);
  const firstLoad = useCallback(() => { setLoadError(null); load().catch((e) => setLoadError(loadErrorText(e))); }, [load]);
  useEffect(() => { firstLoad(); api.get('/screw-torque/meta').then((r) => setTypes(r.data.wrench_types)).catch(() => {}); }, [firstLoad]);
  const [interval, setInterval_] = useState<string | null>(null);
  const saveInterval = async () => {
    const months = parseInt(interval || '', 10);
    if (!months || months < 1 || months > 60) return notify('Calibration interval', 'Enter a number of months from 1 to 60');
    try { await api.put('/torque-wrenches/calibration-interval', { months }); setInterval_(null); await load(); }
    catch (e: any) { notify('Could not save', e?.response?.data?.detail || 'Try again'); }
  };
  const save = async () => {
    try {
      const body = { ...form, last_calibrated_on: form.last_calibrated_on || null };
      if (form.id) await api.put(`/torque-wrenches/${form.id}`, body); else await api.post('/torque-wrenches', body);
      setForm(null); await load();
    } catch (e: any) { notify('Could not save', e?.response?.data?.detail || 'Try again'); }
  };
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: THEME.colors.background }} testID="torque-wrenches-screen">
      <View style={[styles.head, { paddingHorizontal: 12 }]}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back" onPress={() => router.back()} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }} testID="wrenches-back"><Ionicons name="arrow-back" size={22} color={THEME.colors.text} /></TouchableOpacity>
        <Text style={styles.title}>Torque wrench list</Text>
        {data?.can_edit && !form && <TouchableOpacity accessibilityRole="button" onPress={() => setForm({ ...EMPTY })} testID="wrench-add"><Text style={styles.linkText}>Add wrench</Text></TouchableOpacity>}
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
        <View style={styles.rowBetween}>
          <Text style={[styles.small, { flex: 1 }]}>Calibration is shown as overdue {data?.calibration_interval_months || 12} months after the last calibration date.</Text>
          {data?.can_edit && interval === null && <TouchableOpacity accessibilityRole="button" onPress={() => setInterval_(String(data?.calibration_interval_months || 12))} testID="wrench-interval-edit"><Text style={styles.linkText}>Change</Text></TouchableOpacity>}
        </View>
        {interval !== null && (
          <View style={[styles.rowBetween, { gap: 8 }]} testID="wrench-interval-form">
            <TextInput accessibilityLabel="Months (1–60)" style={[styles.input, { flex: 1 }]} keyboardType="number-pad" value={interval} onChangeText={(x) => setInterval_(x.replace(/[^0-9]/g, '').slice(0, 2))} placeholder="Months (1–60)" testID="wrench-interval-input" />
            <TouchableOpacity accessibilityRole="button" onPress={() => setInterval_(null)}><Text style={styles.linkText}>Cancel</Text></TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" style={styles.saveBtn} onPress={saveInterval} testID="wrench-interval-save"><Text style={styles.saveText}>Save</Text></TouchableOpacity>
          </View>)}
        {form && (
          <View style={styles.card} testID="wrench-form">
            <TextInput accessibilityLabel="Label (e.g. Clinic 2 – W-01)" style={styles.input} placeholder="Label (e.g. Clinic 2 – W-01)" value={form.label} onChangeText={(x) => setForm({ ...form, label: x })} testID="wrench-label" />
            <TextInput accessibilityLabel="Manufacturer (optional)" style={styles.input} placeholder="Manufacturer (optional)" value={form.manufacturer || ''} onChangeText={(x) => setForm({ ...form, manufacturer: x })} />
            <View style={styles.chips}>{types.map((t) => <TouchableOpacity accessibilityRole="button" key={t.key} style={[styles.chip, form.type === t.key && styles.chipOn]} onPress={() => setForm({ ...form, type: t.key })}><Text style={[styles.chipText, form.type === t.key && styles.chipTextOn]}>{t.label}</Text></TouchableOpacity>)}</View>
            <TextInput accessibilityLabel="Serial number (optional)" style={styles.input} placeholder="Serial number (optional)" value={form.serial_number || ''} onChangeText={(x) => setForm({ ...form, serial_number: x })} />
            <TextInput accessibilityLabel="Last calibrated on (YYYY-MM-DD)" style={styles.input} placeholder="Last calibrated on (YYYY-MM-DD)" value={form.last_calibrated_on || ''} onChangeText={(x) => setForm({ ...form, last_calibrated_on: x })} testID="wrench-cal" />
            <View style={styles.rowBetween}><Text style={styles.small}>Active</Text><Switch value={form.active} onValueChange={(v) => setForm({ ...form, active: v })} /></View>
            <View style={styles.rowBetween}>
              <TouchableOpacity accessibilityRole="button" onPress={() => setForm(null)}><Text style={styles.linkText}>Cancel</Text></TouchableOpacity>
              <TouchableOpacity accessibilityRole="button" style={styles.saveBtn} onPress={save} testID="wrench-save"><Text style={styles.saveText}>Save</Text></TouchableOpacity>
            </View>
          </View>)}
        {(data?.wrenches || []).map((w: any) => (
          <TouchableOpacity accessibilityRole="button" key={w.id} style={styles.card} disabled={!data.can_edit} onPress={() => setForm({ ...w })} testID={`wrench-row-${w.label}`}>
            <Text accessibilityRole="header" style={styles.cardTitle}>{w.label}{w.active ? '' : ' (inactive)'}</Text>
            <Text style={styles.small}>{types.find((t) => t.key === w.type)?.label || w.type}{w.manufacturer ? ` · ${w.manufacturer}` : ''}{w.serial_number ? ` · SN ${w.serial_number}` : ''}</Text>
            <Text style={styles.small}>Last calibrated {w.last_calibrated_on || '—'}</Text>
            {w.calibration_hint && <Text style={styles.hint7}>{w.calibration_hint}</Text>}
          </TouchableOpacity>))}
        {!data && (loadError ? <ErrorState message={loadError} onRetry={firstLoad} /> : <ListSkeleton rows={3} />)}
        {data && !data.wrenches.length && !form && (
          <EmptyState icon="construct-outline" title="No wrenches yet" hint="Add each torque wrench with its last calibration date."
            actionLabel={data.can_edit ? 'Add wrench' : undefined} onAction={() => setForm({ ...EMPTY })} />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
