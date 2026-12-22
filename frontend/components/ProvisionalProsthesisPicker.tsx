/** Provisional prosthesis dropdown — same option sets as Phase 1 / Phase 2 (driven by the implant procedure type). */
import { THEME } from '@/constants/theme';
import React from 'react';
import { TextInput, StyleSheet } from 'react-native';
import GroupedDescDropdown from './GroupedDescDropdown';
import { PROVISIONAL_GROUPED_OPTIONS } from '../constants/singleConventional';
import { GROUP_A_PROVISIONAL_OPTIONS, GROUP_B_PROVISIONAL_OPTIONS, GROUP_C_PROVISIONAL_OPTIONS, getEffectiveWorkflow } from '../constants/prosthesisWorkflows';

const OVERLAP = new Set(['Immediate Implant', 'Partial Extraction Therapy', 'Implant Placement with Guided Bone Regeneration', 'Guided Surgery']);
const FULL_ARCH = new Set(['All on 4', 'All on 6', 'All on X', 'Implant Overdenture']);

function flatOptions(procedureType: string, teethCount: number): string[] {
  if (FULL_ARCH.has(procedureType)) return [
    'Full Arch Temporary Prosthesis with Multiunit Abutments and Temporary Cylinders',
    'Temporary PMMA CAD Prosthesis with Multiunit Abutments and Temporary Cylinders',
    'Temporary PMMA CAD Prosthesis on Ti-Base',
  ];
  const single = procedureType === 'Single Conventional Implant' || (OVERLAP.has(procedureType) && teethCount <= 1);
  return single ? ['PMMA Crown with Temporary Abutment', 'PMMA Crown with Ti-Base', 'Other']
    : ['PMMA Crowns with Temporary Abutment', 'PMMA Crowns with Ti-Base', 'PMMA Bridge with Temporary Abutment', 'Other'];
}

interface Props { procedureType: string; numImplants: string; teethCount: number; value: string; other: string;
  onChange: (v: string) => void; onOtherChange: (v: string) => void; testID: string }

export default function ProvisionalProsthesisPicker({ procedureType, numImplants, teethCount, value, other, onChange, onOtherChange, testID }: Props) {
  const g = getEffectiveWorkflow(procedureType, numImplants);
  const groups = g === 'SC' ? PROVISIONAL_GROUPED_OPTIONS : g === 'A' ? GROUP_A_PROVISIONAL_OPTIONS : g === 'B' ? GROUP_B_PROVISIONAL_OPTIONS : g === 'C' ? GROUP_C_PROVISIONAL_OPTIONS : null;
  return (
    <>
      {groups
        ? <GroupedDescDropdown value={value} onChange={onChange} groups={groups} placeholder="Select a provisional…" testID={testID} />
        : <GroupedDescDropdown value={value} onChange={onChange} options={flatOptions(procedureType, teethCount).map((label) => ({ label, description: '' }))} placeholder="Select a provisional…" testID={testID} />}
      {value === 'Other' && (
        <TextInput accessibilityLabel="Describe the provisional prosthesis" style={styles.input} value={other} onChangeText={onOtherChange} placeholder="Describe the provisional prosthesis..." multiline testID={`${testID}-other`} />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  input: { borderWidth: 1, borderColor: THEME.colors.borderStrong, borderRadius: 8, padding: 10, marginTop: 8, minHeight: 60, fontSize: 14, color: THEME.colors.text, backgroundColor: THEME.colors.surface, textAlignVertical: 'top' },
});
