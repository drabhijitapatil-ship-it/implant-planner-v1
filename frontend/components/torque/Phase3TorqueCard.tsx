/** Phase 3 screw torque in one card: the provisional placed in Phase 2, and the delayed provisional. */
import { THEME } from '@/constants/theme';
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import api from '../../utils/api';
import TorqueSection, { styles } from './TorqueSection';
import DelayedTemporarySection from './DelayedTemporarySection';

const INNER = { marginHorizontal: 0, marginBottom: 0, padding: 0, paddingBottom: 0, borderLeftWidth: 0 };

export default function Phase3TorqueCard({ procedureId, onSaved, style }: { procedureId: string; onSaved?: () => void; style?: any }) {
  const [info, setInfo] = useState<{ loaded: string[]; unloaded: string[]; delayed: number } | null>(null);
  const [err, setErr] = useState(false);
  const [tab, setTab] = useState<'loaded' | 'delayed' | null>(null);
  const load = useCallback(async () => {
    const [a, b] = await Promise.all([
      api.get(`/procedures/${procedureId}/screw-torque`, { params: { context: 'phase3_second_stage' } }),
      api.get(`/procedures/${procedureId}/delayed-temporaries`),
    ]);
    setInfo({ loaded: a.data.implants.map((i: any) => i.fdi), unloaded: b.data.implants.map((i: any) => i.fdi), delayed: b.data.items.length });
  }, [procedureId]);
  useEffect(() => { load().catch(() => setErr(true)); }, [load]);
  const saved = () => { load().catch(() => {}); onSaved?.(); };

  if (err && !info) return <TouchableOpacity accessibilityRole="button" style={[styles.wrap, style]} onPress={() => { setErr(false); load().catch(() => setErr(true)); }} testID="phase3-torque-retry"><Text style={styles.warn}>Could not load Phase 3 torque. Tap to retry.</Text></TouchableOpacity>;
  if (!info) return null;
  const hasDelayed = info.unloaded.length > 0 || info.delayed > 0;
  if (!info.loaded.length && !hasDelayed) return null;
  const both = info.loaded.length > 0 && hasDelayed;
  const show = both ? tab ?? 'loaded' : info.loaded.length ? 'loaded' : 'delayed';
  return (
    <View style={[styles.wrap, style]} testID="phase3-torque-card">
      {both && (
        <View style={[styles.tabs, { marginTop: 0, marginBottom: 6 }]}>{([['loaded', 'Placed in Phase 2'], ['delayed', info.delayed ? `Delayed (${info.delayed})` : 'Delayed']] as const).map(([v, l]) => (
          <TouchableOpacity accessibilityRole="button" accessibilityState={{ selected: show === v }} key={v} style={[styles.tab, show === v && styles.tabOn]} onPress={() => setTab(v)} testID={`phase3-tab-${v}`}>
            <Text style={[styles.tabText, show === v && styles.tabTextOn]}>{l}</Text></TouchableOpacity>))}</View>)}
      {show === 'loaded'
        ? <TorqueSection lockable procedureId={procedureId} context="phase3_second_stage" title="Provisional prosthesis screw torque" showHealingToggle onSaved={saved} style={INNER} />
        : <DelayedTemporarySection procedureId={procedureId} onTorqueSaved={saved} style={INNER} />}
      {show === 'loaded' && info.unloaded.length > 0 && <Text style={[styles.small, { color: THEME.colors.textSecondary }]}>Not loaded in Phase 2: {info.unloaded.join(', ')}</Text>}
    </View>
  );
}
