import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, TextInput, ScrollView, Switch } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@react-native-vector-icons/ionicons';
import { useRouter } from 'expo-router';
import api from '../utils/api';
import { showAlert } from '../utils/showAlert';
import { styles } from '../components/torque/TorqueSection';

const EMPTY = { label: '', manufacturer: '', type: 'toggle', serial_number: '', last_calibrated_on: '', active: true };

/** T7 — torque wrench register (edited by supervisors and the Implant In-charge). */
export default function TorqueWrenches() {
  const router = useRouter();
  const [data, setData] = useState<any>(null);
  const [types, setTypes] = useState<any[]>([]);
  const [form, setForm] = useState<any>(null);
  const load = useCallback(async () => setData((await api.get('/torque-wrenches')).data), []);
  useEffect(() => { load().catch(() => {}); api.get('/screw-torque/meta').then((r) => setTypes(r.data.wrench_types)).catch(() => {}); }, [load]);
  const save = async () => {
    try {
      const body = { ...form, last_calibrated_on: form.last_calibrated_on || null };
      if (form.id) await api.put(`/torque-wrenches/${form.id}`, body); else await api.post('/torque-wrenches', body);
      setForm(null); await load();
    } catch (e: any) { showAlert('Could not save', e?.response?.data?.detail || 'Try again'); }
  };
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#F5F6FA' }} testID="torque-wrenches-screen">
      <View style={[styles.head, { paddingHorizontal: 12 }]}>
        <TouchableOpacity onPress={() => router.back()} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }} testID="wrenches-back"><Ionicons name="arrow-back" size={22} color="#263238" /></TouchableOpacity>
        <Text style={styles.title}>Torque wrench list</Text>
        {data?.can_edit && !form && <TouchableOpacity onPress={() => setForm({ ...EMPTY })} testID="wrench-add"><Text style={styles.linkText}>Add wrench</Text></TouchableOpacity>}
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
        <Text style={styles.small}>Calibration is shown as overdue {data?.calibration_interval_months || 12} months after the last calibration date.</Text>
        {form && (
          <View style={styles.card} testID="wrench-form">
            <TextInput style={styles.input} placeholder="Label (e.g. Clinic 2 – W-01)" value={form.label} onChangeText={(x) => setForm({ ...form, label: x })} testID="wrench-label" />
            <TextInput style={styles.input} placeholder="Manufacturer (optional)" value={form.manufacturer || ''} onChangeText={(x) => setForm({ ...form, manufacturer: x })} />
            <View style={styles.chips}>{types.map((t) => <TouchableOpacity key={t.key} style={[styles.chip, form.type === t.key && styles.chipOn]} onPress={() => setForm({ ...form, type: t.key })}><Text style={[styles.chipText, form.type === t.key && styles.chipTextOn]}>{t.label}</Text></TouchableOpacity>)}</View>
            <TextInput style={styles.input} placeholder="Serial number (optional)" value={form.serial_number || ''} onChangeText={(x) => setForm({ ...form, serial_number: x })} />
            <TextInput style={styles.input} placeholder="Last calibrated on (YYYY-MM-DD)" value={form.last_calibrated_on || ''} onChangeText={(x) => setForm({ ...form, last_calibrated_on: x })} testID="wrench-cal" />
            <View style={styles.rowBetween}><Text style={styles.small}>Active</Text><Switch value={form.active} onValueChange={(v) => setForm({ ...form, active: v })} /></View>
            <View style={styles.rowBetween}>
              <TouchableOpacity onPress={() => setForm(null)}><Text style={styles.linkText}>Cancel</Text></TouchableOpacity>
              <TouchableOpacity style={styles.saveBtn} onPress={save} testID="wrench-save"><Text style={styles.saveText}>Save</Text></TouchableOpacity>
            </View>
          </View>)}
        {(data?.wrenches || []).map((w: any) => (
          <TouchableOpacity key={w.id} style={styles.card} disabled={!data.can_edit} onPress={() => setForm({ ...w })} testID={`wrench-row-${w.label}`}>
            <Text style={styles.cardTitle}>{w.label}{w.active ? '' : ' (inactive)'}</Text>
            <Text style={styles.small}>{types.find((t) => t.key === w.type)?.label || w.type}{w.manufacturer ? ` · ${w.manufacturer}` : ''}{w.serial_number ? ` · SN ${w.serial_number}` : ''}</Text>
            <Text style={styles.small}>Last calibrated {w.last_calibrated_on || '—'}</Text>
            {w.calibration_hint && <Text style={styles.hint7}>{w.calibration_hint}</Text>}
          </TouchableOpacity>))}
        {data && !data.wrenches.length && <Text style={styles.small}>No wrenches yet.</Text>}
      </ScrollView>
    </SafeAreaView>
  );
}
