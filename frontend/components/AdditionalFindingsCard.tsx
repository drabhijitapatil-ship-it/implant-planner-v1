// Optional "Additional diagnostic findings" card (Phase 1 Step 1).
// Atlas items that the routine examination does not capture. Every field is
// optional; filled values are graded by the Phase 1 Clinical Diagnosis.
import React, { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

export type AdditionalFindings = {
  plaque_pct?: string | number; bop_pct?: string | number;
  perio_stage?: string; perio_grade?: string; bruxism?: string; dexterity?: string;
  ap_spread_mm?: string | number; inter_implant_mm?: string | number;
  lip_support?: string; transition_line?: string;
  perio_na?: boolean; occlusion_na?: boolean;
  sites?: Record<string, { ian_mm?: string | number; rbh_mm?: string | number; buccal_mm?: string | number; sagittal?: string }>;
};

const ANT_MAX = ['11', '12', '13', '21', '22', '23'];
const POST_MAX = ['14', '15', '16', '17', '18', '24', '25', '26', '27', '28'];
const POST_MAN = ['34', '35', '36', '37', '38', '44', '45', '46', '47', '48'];
const ZYGOMA = ['Quad Zygoma Implants', 'Zygoma and Pterygoid Implants', 'Pterygoid and Conventional Implants',
  'Zygoma and Conventional Implants', 'Zygoma, Pterygoid and Conventional Implants'];
// Completely edentulous case types — Periodontal & hygiene / Occlusion can be marked Not applicable (mirrors backend EDENTULOUS_NA_TYPES)
const EDENTULOUS_NA = ['All on 4', 'All on 6', 'All on X', 'Implant Overdenture', 'Quad Zygoma Implants',
  'Zygoma and Conventional Implants', 'Zygoma, Pterygoid and Conventional Implants', 'Zygoma and Pterygoid Implants'];
const NA_KEYS = { perio_na: ['plaque_pct', 'bop_pct', 'perio_stage', 'perio_grade'], occlusion_na: ['bruxism'] } as const;

function NaTick({ on, onToggle, tid }: { on: boolean; onToggle: () => void; tid: string }) {
  return (
    <TouchableOpacity style={styles.naRow} onPress={onToggle} testID={tid} accessibilityRole="checkbox" accessibilityState={{ checked: on }}>
      <Ionicons name={on ? 'checkbox' : 'square-outline'} size={22} color={on ? '#1565C0' : '#78909C'} />
      <Text style={styles.naText}>Not applicable — completely edentulous</Text>
    </TouchableOpacity>
  );
}

// Mirrors backend diagnosis_engine.modality()
export function dxModality(t: string): string {
  if (t === 'Existing Implant') return 'existing';
  if (ZYGOMA.includes(t)) return 'zygoma';
  if (['All on 4', 'All on 6', 'All on X'].includes(t)) return 'full_arch_fixed';
  if (t === 'Implant Overdenture') return 'overdenture';
  if (t === 'Sinus Lift') return 'sinus';
  if (t === 'Immediate Implant' || t === 'Partial Extraction Therapy') return 'immediate';
  if (t === 'Implant Placement with Guided Bone Regeneration') return 'gbr';
  if (t === 'Multiple Conventional Implants' || t === 'Multiple Implants') return 'multiple';
  return 'single';
}

type SiteKey = 'ian_mm' | 'rbh_mm' | 'buccal_mm' | 'sagittal';
function siteFields(tooth: string): SiteKey[] {
  if (POST_MAN.includes(tooth)) return ['ian_mm'];
  if (POST_MAX.includes(tooth)) return ['rbh_mm'];
  if (ANT_MAX.includes(tooth)) return ['buccal_mm', 'sagittal'];
  return [];
}
const SITE_LABEL: Record<SiteKey, string> = {
  ian_mm: 'Clearance to inferior alveolar canal (mm)', rbh_mm: 'Residual bone height below sinus (mm)',
  buccal_mm: 'Buccal plate thickness (mm)', sagittal: 'Sagittal root position',
};

const filled = (v: any) => v !== undefined && v !== null && String(v).trim() !== '';

function Chips({ options, value, onChange, tid }: { options: string[]; value?: string; onChange: (v: string) => void; tid: string }) {
  return (
    <View style={styles.chips}>
      {options.map(o => {
        const on = value === o;
        return (
          <TouchableOpacity key={o} style={[styles.chip, on && styles.chipOn]} onPress={() => onChange(on ? '' : o)}
            testID={`${tid}-${o.replace(/[^A-Za-z0-9]+/g, '-')}`} data-testid={`${tid}-${o.replace(/[^A-Za-z0-9]+/g, '-')}`}>
            <Text style={[styles.chipText, on && styles.chipTextOn]}>{o}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

function NumField({ label, value, onChange, tid, hint }: { label: string; value: any; onChange: (v: string) => void; tid: string; hint?: string }) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      {!!hint && <Text style={styles.hint}>{hint}</Text>}
      <TextInput style={styles.input} value={value === undefined || value === null ? '' : String(value)}
        onChangeText={t => onChange(t.replace(/[^0-9.]/g, ''))} keyboardType="decimal-pad" placeholder="—"
        placeholderTextColor="#999" testID={tid} data-testid={tid} />
    </View>
  );
}

interface Props {
  procedureType: string;
  missingTeeth: string[];
  value: AdditionalFindings;
  onChange: (v: AdditionalFindings) => void;
}

export default function AdditionalFindingsCard({ procedureType, missingTeeth, value, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const mod = dxModality(procedureType || '');
  if (!procedureType || mod === 'existing') return null;
  const v = value || {};
  const set = (k: keyof AdditionalFindings, x: any) => onChange({ ...v, [k]: x });
  const setSite = (tooth: string, k: SiteKey, x: string) => {
    const sites = { ...(v.sites || {}) };
    sites[tooth] = { ...(sites[tooth] || {}), [k]: x };
    onChange({ ...v, sites });
  };

  const siteMod = ['single', 'multiple', 'immediate', 'gbr', 'sinus'].includes(mod);
  const archMod = ['full_arch_fixed', 'overdenture', 'zygoma'].includes(mod);
  const lipMod = mod === 'full_arch_fixed' || mod === 'overdenture';
  const siteRows = siteMod ? (missingTeeth || []).map(t => ({ tooth: String(t), keys: siteFields(String(t)) })).filter(r => r.keys.length) : [];

  // Progress: count applicable fields and those filled
  const keys: (keyof AdditionalFindings)[] = [];
  const canNa = EDENTULOUS_NA.includes(procedureType);
  const perioNa = canNa && !!v.perio_na, occlNa = canNa && !!v.occlusion_na;
  const toggleNa = (flag: 'perio_na' | 'occlusion_na') => {
    const next: AdditionalFindings = { ...v, [flag]: !v[flag] };
    if (next[flag]) NA_KEYS[flag].forEach((k) => { delete (next as any)[k]; });
    else delete next[flag];
    onChange(next);
  };
  if (perioNa) keys.push('perio_na'); else keys.push('plaque_pct', 'bop_pct', 'perio_stage');
  if (occlNa) keys.push('occlusion_na'); else keys.push('bruxism');
  if (mod === 'multiple') keys.push('inter_implant_mm');
  if (archMod) keys.push('dexterity', 'ap_spread_mm');
  if (lipMod) keys.push('lip_support', 'transition_line');
  let total = keys.length, done = keys.filter(k => filled(v[k])).length;
  siteRows.forEach(r => r.keys.forEach(k => { total += 1; if (filled(v.sites?.[r.tooth]?.[k])) done += 1; }));

  return (
    <View style={styles.card} testID="additional-findings-card" data-testid="additional-findings-card">
      <TouchableOpacity style={styles.header} onPress={() => setOpen(!open)} testID="additional-findings-toggle" data-testid="additional-findings-toggle">
        <Ionicons name="clipboard-outline" size={20} color="#1565C0" />
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Additional diagnostic findings</Text>
          <Text style={styles.sub}>Optional · {done} of {total} recorded · graded in the Clinical Diagnosis</Text>
        </View>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={20} color="#546E7A" />
      </TouchableOpacity>

      {open && (
        <View style={styles.body}>
          {canNa && (
            <TouchableOpacity style={[styles.naRow, styles.edentRow]} onPress={() => {
              const next: AdditionalFindings = { ...v };
              if (perioNa && occlNa) { delete next.perio_na; delete next.occlusion_na; }
              else { next.perio_na = true; next.occlusion_na = true; [...NA_KEYS.perio_na, ...NA_KEYS.occlusion_na].forEach((k) => { delete (next as any)[k]; }); }
              onChange(next);
            }} testID="af-edentulous" accessibilityRole="checkbox" accessibilityState={{ checked: perioNa && occlNa }}>
              <Ionicons name={perioNa && occlNa ? 'checkbox' : 'square-outline'} size={22} color={perioNa && occlNa ? '#1565C0' : '#78909C'} />
              <View style={{ flex: 1 }}>
                <Text style={styles.naText}>Patient is completely edentulous</Text>
                <Text style={styles.hint}>Marks Periodontal & hygiene and Occlusion as Not applicable</Text>
              </View>
            </TouchableOpacity>
          )}
          <Text style={styles.group}>Periodontal & hygiene</Text>
          {canNa && <NaTick on={perioNa} onToggle={() => toggleNa('perio_na')} tid="af-perio-na" />}
          {!perioNa && (<>
          <View style={styles.row2}>
            <NumField label="Plaque score (%)" value={v.plaque_pct} onChange={x => set('plaque_pct', x)} tid="af-plaque" />
            <NumField label="Bleeding score (%)" value={v.bop_pct} onChange={x => set('bop_pct', x)} tid="af-bop" />
          </View>
          <Text style={styles.label}>Periodontitis stage</Text>
          <Chips options={['No periodontitis', 'Stage I', 'Stage II', 'Stage III', 'Stage IV']} value={v.perio_stage}
            onChange={x => onChange({ ...v, perio_stage: x, ...(x === 'No periodontitis' || !x ? { perio_grade: '' } : {}) })} tid="af-stage" />
          {!!v.perio_stage && v.perio_stage !== 'No periodontitis' && (
            <>
              <Text style={styles.label}>Grade</Text>
              <Chips options={['Grade A', 'Grade B', 'Grade C']} value={v.perio_grade} onChange={x => set('perio_grade', x)} tid="af-grade" />
            </>
          )}
          </>)}

          <Text style={styles.group}>Occlusion</Text>
          {canNa && <NaTick on={occlNa} onToggle={() => toggleNa('occlusion_na')} tid="af-occlusion-na" />}
          {!occlNa && (<>
          <Text style={styles.label}>Bruxism</Text>
          <Text style={styles.hint}>Possible = self-report · Probable = clinical signs · Definite = instrumental</Text>
          <Chips options={['None', 'Possible', 'Probable', 'Definite']} value={v.bruxism} onChange={x => set('bruxism', x)} tid="af-bruxism" />
          </>)}
          {mod === 'multiple' && (
            <NumField label="Inter-implant distance (mm)" hint="Planned distance between adjacent implant platforms"
              value={v.inter_implant_mm} onChange={x => set('inter_implant_mm', x)} tid="af-iid" />
          )}

          {archMod && (
            <>
              <Text style={styles.group}>Full-arch</Text>
              <Text style={styles.label}>Hygiene capability / dexterity</Text>
              <Chips options={['Good', 'Limited', 'Poor']} value={v.dexterity} onChange={x => set('dexterity', x)} tid="af-dexterity" />
              <NumField label="Antero-posterior spread (mm)" value={v.ap_spread_mm} onChange={x => set('ap_spread_mm', x)} tid="af-aps" />
              {lipMod && (
                <>
                  <Text style={styles.label}>Lip support (flange test)</Text>
                  <Chips options={['Adequate without flange', 'Deficient — flange required']} value={v.lip_support} onChange={x => set('lip_support', x)} tid="af-lip" />
                  <Text style={styles.label}>Transition line</Text>
                  <Chips options={['Hidden at full smile', 'Visible at full smile']} value={v.transition_line} onChange={x => set('transition_line', x)} tid="af-trl" />
                </>
              )}
            </>
          )}

          {siteRows.length > 0 && (
            <>
              <Text style={styles.group}>Site measurements (CBCT)</Text>
              {siteRows.map(r => (
                <View key={r.tooth} style={styles.site} testID={`af-site-${r.tooth}`} data-testid={`af-site-${r.tooth}`}>
                  <Text style={styles.siteTitle}>Tooth {r.tooth}</Text>
                  {r.keys.map(k => k === 'sagittal' ? (
                    <View key={k}>
                      <Text style={styles.label}>{SITE_LABEL[k]}</Text>
                      <Chips options={['Class I', 'Class II', 'Class III', 'Class IV']} value={v.sites?.[r.tooth]?.sagittal as string}
                        onChange={x => setSite(r.tooth, k, x)} tid={`af-${r.tooth}-sagittal`} />
                    </View>
                  ) : (
                    <NumField key={k} label={SITE_LABEL[k]} value={v.sites?.[r.tooth]?.[k]} onChange={x => setSite(r.tooth, k, x)} tid={`af-${r.tooth}-${k}`} />
                  ))}
                </View>
              ))}
            </>
          )}
          {siteMod && siteRows.length === 0 && (
            <Text style={styles.hint}>Select missing teeth to record canal clearance, sinus bone height or buccal plate per site.</Text>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: '#FFF', borderRadius: 12, borderWidth: 1, borderColor: '#CFD8DC', marginHorizontal: 16, marginBottom: 16, overflow: 'hidden' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, minHeight: 56 },
  title: { fontSize: 15, fontWeight: '700', color: '#1565C0' },
  naRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, marginBottom: 4 },
  naText: { fontSize: 13, fontWeight: '600', color: '#37474F', flex: 1 },
  edentRow: { backgroundColor: '#E3F2FD', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6, marginBottom: 8 },
  sub: { fontSize: 12, color: '#607D8B', marginTop: 2 },
  body: { paddingHorizontal: 16, paddingBottom: 16, borderTopWidth: 1, borderTopColor: '#ECEFF1' },
  group: { fontSize: 13, fontWeight: '800', color: '#37474F', marginTop: 16, marginBottom: 4, textTransform: 'uppercase', letterSpacing: 0.4 },
  field: { flex: 1, marginTop: 8 },
  row2: { flexDirection: 'row', gap: 12 },
  label: { fontSize: 13, fontWeight: '600', color: '#455A64', marginTop: 8, marginBottom: 4 },
  hint: { fontSize: 11.5, color: '#78909C', marginBottom: 4 },
  input: { borderWidth: 1, borderColor: '#CFD8DC', borderRadius: 8, paddingHorizontal: 12, minHeight: 44, fontSize: 15, color: '#263238', backgroundColor: '#FAFAFA' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 14, minHeight: 44, justifyContent: 'center', borderRadius: 22, borderWidth: 1, borderColor: '#B0BEC5', backgroundColor: '#FFF' },
  chipOn: { backgroundColor: '#1565C0', borderColor: '#1565C0' },
  chipText: { fontSize: 13, color: '#455A64' },
  chipTextOn: { color: '#FFF', fontWeight: '700' },
  site: { marginTop: 8, padding: 12, borderRadius: 10, backgroundColor: '#F5F8FA', borderWidth: 1, borderColor: '#E3EAEF' },
  siteTitle: { fontSize: 14, fontWeight: '700', color: '#263238' },
});

/** Read-only label/value rows for the filled Additional diagnostic findings
 *  (case detail). Empty fields are skipped. */
export function additionalFindingsRows(v?: AdditionalFindings | null): Array<{ label: string; value: string }> {
  const out: Array<{ label: string; value: string }> = [];
  if (!v || typeof v !== 'object') return out;
  const add = (label: string, x: any, unit = '') => { if (filled(x)) out.push({ label, value: `${String(x).trim()}${unit}` }); };
  if (v.perio_na) out.push({ label: 'Periodontal & hygiene', value: 'Not applicable — completely edentulous' });
  add('Plaque score', v.plaque_pct, '%');
  add('Bleeding score', v.bop_pct, '%');
  add('Periodontitis stage', v.perio_stage);
  add('Periodontitis grade', v.perio_grade);
  if (v.occlusion_na) out.push({ label: 'Occlusion', value: 'Not applicable — completely edentulous' });
  add('Bruxism', v.bruxism);
  add('Inter-implant distance', v.inter_implant_mm, ' mm');
  add('Hygiene capability / dexterity', v.dexterity);
  add('Antero-posterior spread', v.ap_spread_mm, ' mm');
  add('Lip support (flange test)', v.lip_support);
  add('Transition line', v.transition_line);
  const sites = v.sites || {};
  Object.keys(sites).sort().forEach((tooth) => {
    const s = sites[tooth] || {};
    (Object.keys(SITE_LABEL) as SiteKey[]).forEach((k) => {
      if (filled(s[k])) out.push({ label: `${tooth} — ${SITE_LABEL[k].replace(' (mm)', '')}`, value: `${String(s[k]).trim()}${k.endsWith('_mm') ? ' mm' : ''}` });
    });
  });
  return out;
}
