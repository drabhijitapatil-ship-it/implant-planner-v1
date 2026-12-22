/**
 * New systematic review — title, question, review type, dissertation + guide.
 */
import React, { useEffect, useState } from 'react';
import { View, Text, ScrollView, KeyboardAvoidingView, Platform, Switch } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import api from '../../../utils/api';
import { Card, Field, PillSelect, PrimaryButton, ScreenHeader, SectionTitle, errText, u, RC } from '../../../components/research/ResearchUI';
import { notify } from '../../../utils/toast';

const TYPES = [
  { key: 'intervention', label: 'Intervention' }, { key: 'observational', label: 'Exposure / observational' },
  { key: 'prognosis', label: 'Prognosis' }, { key: 'prevalence', label: 'Prevalence / survival' }, { key: 'diagnostic', label: 'Diagnostic accuracy' },
];

export default function NewReview() {
  const router = useRouter();
  const [title, setTitle] = useState('');
  const [code, setCode] = useState('');
  const [question, setQuestion] = useState('');
  const [type, setType] = useState('intervention');
  const [assist, setAssist] = useState(true);
  const [diss, setDiss] = useState(false);
  const [guides, setGuides] = useState<any[]>([]);
  const [guide, setGuide] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!diss) return;
    api.get('/research/users').then(r => setGuides((r.data || []).filter((x: any) => ['supervisor', 'implant_incharge', 'administrator'].includes(x.role)))).catch(() => {});
  }, [diss]);

  const create = async () => {
    setSaving(true);
    try {
      const r = await api.post('/research/reviews', { title, code: code.trim().toUpperCase(), question, review_type: type, use_suggestion: assist, is_dissertation: diss, guide_user_id: guide });
      router.replace(`/research/review/${r.data.id}/protocol`);
    } catch (e) { notify('Could not create', errText(e)); } finally { setSaving(false); }
  };

  return (
    <SafeAreaView style={u.container} edges={['bottom']}>
      <ScreenHeader title="New systematic review" testID="sr-new-title" />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ paddingBottom: 80 }} keyboardShouldPersistTaps="handled">
          <Card>
            <SectionTitle title="Review" icon="library-outline" />
            <Field label="Title" value={title} onChangeText={setTitle} placeholder="Platform switching vs platform matching: marginal bone loss" testID="sr-title" />
            <Field label="Code (optional)" value={code} onChangeText={setCode} placeholder="SR-PS-MBL" hint="3–20 capital letters, digits or hyphens. Left blank, one is generated." testID="sr-code" />
            <Field label="Review question" value={question} onChangeText={setQuestion} multiline testID="sr-question"
              placeholder="In partially edentulous adults, do platform-switched abutments compared with platform-matched abutments reduce marginal bone loss?"
              hint="Write it as: In [population], does [intervention] compared with [comparator] [change] [outcome]?" />
            <Text style={u.label}>Review type</Text>
            <PillSelect options={TYPES} value={type} onChange={setType} testID="sr-type" />
            <View style={[u.row, { marginTop: 14 }]}>
              <Text style={{ flex: 1, color: RC.text }}>Draft the eligibility criteria from my question</Text>
              <Switch value={assist} onValueChange={setAssist} testID="sr-assist" />
            </View>
          </Card>
          <Card>
            <SectionTitle title="Dissertation" icon="school-outline" />
            <View style={u.row}>
              <Text style={{ flex: 1, color: RC.text }}>This review is a dissertation</Text>
              <Switch value={diss} onValueChange={setDiss} testID="sr-diss" />
            </View>
            {diss && (
              <>
                <Text style={[u.kv, { marginVertical: 8 }]}>Dissertation reviews use two independent human screeners and dual extraction, and the guide approves the protocol before it is locked.</Text>
                <Text style={u.label}>Guide</Text>
                <PillSelect options={guides.map(g => ({ key: g.id, label: g.name }))} value={guide} onChange={setGuide} testID="sr-guide" />
              </>
            )}
          </Card>
          <View style={{ padding: 14 }}>
            <PrimaryButton label="Create review" onPress={create} loading={saving} disabled={!title || (diss && !guide)} testID="sr-create" />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
