import { matchesCaseId } from '@/utils/caseId';
import { term } from '@/utils/clinic';
import { THEME } from '@/constants/theme';
import React, { useState, useCallback } from 'react';
import { View, Text, StyleSheet, FlatList, Alert, RefreshControl, TextInput } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { useAuth } from '../../contexts/AuthContext';
import api from '../../utils/api';
import SafeDeleteModal from '../../components/SafeDeleteModal';
import { TAB_BAR_CLEARANCE } from "../../constants/tabBar";
import { notify } from '../../utils/toast';
import { EmptyState, ErrorState, ListSkeleton } from '../../components/ListState';
import { loadErrorText } from '../../utils/loadError';

export default function ArchivedScreen() {
  const { user } = useAuth();
  const [procedures, setProcedures] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [safeDeleteCase, setSafeDeleteCase] = useState<{
    id: string;
    registrationNumber?: string;
    patientName?: string;
  } | null>(null);

  useFocusEffect(useCallback(() => {
    loadArchived();
  }, []));

  const loadArchived = async () => {
    setLoading(true);
    try {
      const res = await api.get('/procedures/archived');
      setProcedures(res.data);
      setLoadError(null);
    } catch (e) { setLoadError(loadErrorText(e)); } finally { setLoading(false); }
  };

  const handleUnarchive = async (id: string) => {
    Alert.alert('Unarchive', 'Move this case back to active cases?', [
      { text: 'Cancel' },
      { text: 'Unarchive', onPress: async () => {
        try {
          await api.post(`/procedures/${id}/unarchive`);
          setProcedures(prev => prev.filter(p => (p.id || p._id) !== id));
          notify('Done', 'Case has been unarchived');
        } catch (e: any) { notify('Error', e.response?.data?.detail || 'Failed'); }
      }}
    ]);
  };

  const handleDelete = (id: string, registrationNumber?: string, patientName?: string) => {
    setSafeDeleteCase({
      id,
      registrationNumber: registrationNumber || '',
      patientName: patientName || '',
    });
  };

  const filtered = procedures.filter(p => {
    if (!search.trim()) return true;
    const s = search.toLowerCase();
    return (p.patient_name || '').toLowerCase().includes(s) || (p.registration_number || '').toLowerCase().includes(s) || matchesCaseId(p.case_number, s);
  });

  const renderItem = ({ item }: { item: any }) => (
    <View style={s.card} data-testid={`archived-card-${item.id}`}>
      <View style={s.cardHeader}>
        <View style={{ flex: 1 }}>
          <Text style={s.patientName}>{item.patient_name}</Text>
          <Text style={s.regNum}>{[`#${item.registration_number}`, item.case_number].filter(Boolean).join('  ·  ')}</Text>
        </View>
        <View style={s.badge}>
          <Text style={s.badgeText}>Archived</Text>
        </View>
      </View>
      <View style={s.cardInfo}>
        {item.student_name ? <Text style={s.infoText}>{term("Student: ")}{item.student_name}</Text> : null}
        {item.supervisor_name ? <Text style={s.infoText}>{term("Supervisor: ")}{item.supervisor_name}</Text> : null}
        <Text style={s.infoText}>Status: {(item.status || '').replace(/_/g, ' ').replace(/\b\w/g, (c: string) => c.toUpperCase())}</Text>
      </View>
      <View style={s.cardActions}>
        <TouchableOpacity accessibilityRole="button" style={s.actionBtn} onPress={() => handleUnarchive(item.id || item._id)} data-testid={`unarchive-btn-${item.id}`}>
          <Ionicons name="arrow-undo-outline" size={18} color={THEME.colors.primary} />
          <Text style={s.actionText}>Unarchive</Text>
        </TouchableOpacity>
        {user?.role === 'implant_incharge' && (
          <TouchableOpacity accessibilityRole="button"
            style={[s.actionBtn, { borderColor: THEME.colors.danger }]}
            onPress={() => handleDelete(item.id || item._id, item.registration_number, item.patient_name)}
            data-testid={`delete-archived-btn-${item.id}`}
          >
            <Ionicons name="trash-outline" size={18} color={THEME.colors.danger} />
            <Text style={[s.actionText, { color: THEME.colors.danger }]}>Delete</Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );

  return (
    <View style={s.container}>
      <TextInput accessibilityLabel="Search archived cases"
        style={s.searchBar}
        placeholder="Search archived cases..."
        placeholderTextColor={THEME.colors.placeholder}
        value={search}
        onChangeText={setSearch}
        data-testid="archived-search-input"
      />
      {loading ? (
        <ListSkeleton />
      ) : loadError && procedures.length === 0 ? (
        <ErrorState message={loadError} onRetry={loadArchived} />
      ) : filtered.length === 0 ? (
        <EmptyState icon="archive-outline" title={search ? 'No archived case matches your search' : 'No archived cases'}
          hint={search ? undefined : 'Cases you archive from My Cases are kept here. You can restore them at any time.'} />
      ) : (
        <FlatList data={filtered} renderItem={renderItem} keyExtractor={item => item.id || item._id || Math.random().toString()} contentContainerStyle={{ padding: 16, paddingBottom: TAB_BAR_CLEARANCE }}
          refreshControl={<RefreshControl refreshing={loading} onRefresh={loadArchived} />} />
      )}
      {safeDeleteCase && (
        <SafeDeleteModal
          visible={!!safeDeleteCase}
          procedureId={safeDeleteCase.id}
          registrationNumber={safeDeleteCase.registrationNumber}
          patientName={safeDeleteCase.patientName}
          onClose={() => setSafeDeleteCase(null)}
          onSuccess={(deletedId) => {
            setProcedures(prev => prev.filter(p => (p.id || p._id) !== deletedId));
            setSafeDeleteCase(null);
          }}
        />
      )}
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: THEME.colors.background },
  searchBar: { backgroundColor: THEME.colors.surface, margin: 16, marginBottom: 0, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, fontSize: 14, borderWidth: 1, borderColor: THEME.colors.border },
  card: { backgroundColor: THEME.colors.surface, borderRadius: 12, padding: 16, marginBottom: 12, borderWidth: 1, borderColor: THEME.colors.border },
  cardHeader: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 8 },
  patientName: { fontSize: 17, fontWeight: '700', color: THEME.colors.text },
  regNum: { fontSize: 13, color: THEME.colors.textSecondary, marginTop: 2 },
  badge: { backgroundColor: THEME.colors.iconMuted, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3 },
  badgeText: { color: THEME.colors.textInverse, fontSize: 11, fontWeight: '700' },
  cardInfo: { marginBottom: 10 },
  infoText: { fontSize: 13, color: THEME.colors.textSecondary, marginBottom: 2 },
  cardActions: { flexDirection: 'row', gap: 10, borderTopWidth: 1, borderTopColor: THEME.colors.borderLight, paddingTop: 10 },
  actionBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderColor: THEME.colors.primary, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 6 },
  actionText: { fontSize: 13, fontWeight: '600', color: THEME.colors.primary },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  emptyText: { fontSize: 16, color: THEME.colors.textMuted, marginTop: 10 },
});
