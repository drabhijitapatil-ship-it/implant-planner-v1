import { THEME } from '@/constants/theme';
import React, { useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, Platform, Linking } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import ScrollView from '@/components/KeyboardAwareScrollView';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import BackButton from './BackButton';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import api from '../utils/api';
import ExportPrintMenu from './ExportPrintMenu';
import { notify } from '../utils/toast';

type DrillStep = {
  step: number; drill_type: string; code: string;
  diameter: number; depth: number | string; rpm: string; irrigation: boolean;
  cortical_only?: boolean;
  cortical_depth_mm?: number;
  note?: string;
};

type ProtocolData = {
  system_name: string;
  implant: { brand: string; system: string; diameter: number; length: number };
  bone_density: string;
  protocol_type: string;
  tooth: string;
  steps: DrillStep[];
  total_steps: number;
  notes: string[];
};

const DRILL_COLORS: Record<string, string> = {
  'Pilot Drill': '#1E88E5',
  'Short Pilot Drill': '#1E88E5',
  'Dense Bone Drill': '#546E7A',
  'Soft Bone Drill': '#43A047',
  'Crestal Bone Drill': '#F9A825',
  'Implant Placement': '#E65100',
};

const DRILL_BG: Record<string, string> = {
  'Pilot Drill': THEME.colors.primaryLight,
  'Short Pilot Drill': THEME.colors.primaryLight,
  'Dense Bone Drill': THEME.colors.surfaceMuted,
  'Soft Bone Drill': THEME.colors.successLight,
  'Crestal Bone Drill': THEME.colors.goldLight,
  'Implant Placement': THEME.colors.warningLight,
};

export default function DrillingProtocolScreen({
  implant,
  tooth,
  onClose,
  patientName,
  patientId,
  procedureDate,
  procedureId,
}: {
  implant: { brand: string; system: string; diameter: number; length: number };
  tooth: string;
  onClose: () => void;
  /** Optional patient context printed on the A4 PDF header banner. */
  patientName?: string;
  patientId?: string;
  procedureDate?: string;
  procedureId?: string;
}) {
  const [boneType, setBoneType] = useState('');
  const [protocol, setProtocol] = useState<ProtocolData | null>(null);
  const [loading, setLoading] = useState(false);
  const [currentStep, setCurrentStep] = useState(0);
  const [exporting, setExporting] = useState(false);

  const handleGenerate = async () => {
    if (!boneType) return;
    setLoading(true);
    try {
      const res = await api.post('/drilling-protocols/generate', {
        brand: implant.brand, system: implant.system,
        diameter: implant.diameter, length: implant.length,
        bone_density: boneType, tooth, patient_name: patientName, patient_id: patientId, procedure_date: procedureDate, procedure_id: procedureId,
      });
      setProtocol(res.data);
      setCurrentStep(0);
    } catch (err: any) {
      const msg = err?.response?.data?.detail || 'No drilling protocol available for this system.';
      notify('Not Available', msg);
    } finally { setLoading(false); }
  };

  const buildDrillingHtml = (): string => {
    if (!protocol) return '';
    const stepsHtml = protocol.steps.map((s, i) => `
      <tr style="background:${i % 2 === 0 ? THEME.colors.surfaceSubtle : THEME.colors.surface}">
        <td style="padding:8px;text-align:center;font-weight:700;color:#1565C0">${s.step}</td>
        <td style="padding:8px;font-weight:600">${s.drill_type}</td>
        <td style="padding:8px;text-align:center">${s.diameter} mm</td>
        <td style="padding:8px;text-align:center">${s.cortical_only ? `${s.cortical_depth_mm ?? s.depth} mm — cortical only` : (typeof s.depth === 'number' ? `${s.depth} mm` : s.depth)}</td>
        <td style="padding:8px;text-align:center">${s.code || '—'}</td>
        <td style="padding:8px;text-align:center">${s.rpm}</td>
        <td style="padding:8px;text-align:center">${s.irrigation ? 'Yes' : 'No'}</td>
      </tr>
    `).join('');
    const notesHtml = protocol.notes?.length
      ? protocol.notes.map(n => `<li style="padding:4px 0;color:#555">${n}</li>`).join('')
      : '<li style="color:#999">No additional notes</li>';
    return `
      <!DOCTYPE html>
      <html>
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <style>
          body { font-family: 'Helvetica','Arial',sans-serif; padding:24px; font-size:12px; color:#263238; }
          .header { text-align:center; border-bottom:3px solid #1565C0; padding-bottom:16px; margin-bottom:20px; }
          .header h1 { margin:0; color:#1565C0; font-size:22px; }
          .header p { margin:4px 0; color:#666; font-size:11px; }
          .info-box { background:#E3F2FD; border-radius:8px; padding:14px; margin-bottom:18px; }
          .info-row { display:flex; justify-content:space-between; margin:4px 0; }
          .info-label { font-weight:700; color:#333; }
          .info-value { color:#1565C0; }
          table { width:100%; border-collapse:collapse; margin-bottom:18px; }
          th { background:#1565C0; color:#FFF; padding:10px 8px; text-align:center; font-size:11px; }
          td { border-bottom:1px solid #E0E0E0; font-size:11px; }
          .notes { background:#FFF8E1; border-radius:8px; padding:14px; }
          .notes h3 { margin:0 0 8px; color:#F57F17; font-size:14px; }
          .footer { text-align:center; margin-top:24px; padding-top:12px; border-top:1px solid #E0E0E0; color:#999; font-size:10px; }
        </style>
      </head>
      <body>
        <div class="header">
          <h1>Drilling Protocol</h1>
          <p>${implant.brand} – ${implant.system}</p>
          <p>${implant.diameter} × ${implant.length} mm  ·  Bone: ${boneType}${tooth ? '  ·  Tooth: ' + tooth : ''}</p>
        </div>
        <table>
          <tr><th>Step</th><th>Drill</th><th>Ø</th><th>Depth</th><th>Code</th><th>RPM</th><th>Irrigation</th></tr>
          ${stepsHtml}
        </table>
        <div class="notes"><h3>Clinical Notes</h3><ul>${notesHtml}</ul></div>
        <div class="footer"><p>Implanr — Implant Planning Assistant</p></div>
      </body>
      </html>
    `;
  };

  const handlePrintPDF = async () => {
    if (!protocol) return;
    setExporting(true);
    try {
      if (Platform.OS === 'web') {
        const res = await api.post('/drilling-protocols/export-pdf', {
          brand: implant.brand, system: implant.system,
          diameter: implant.diameter, length: implant.length,
          bone_density: boneType, tooth, patient_name: patientName, patient_id: patientId, procedure_date: procedureDate, procedure_id: procedureId,
        }, { responseType: 'blob' });
        const blob = new Blob([res.data], { type: 'application/pdf' });
        const url = URL.createObjectURL(blob);
        const iframe = document.createElement('iframe');
        iframe.style.position = 'fixed';
        iframe.style.right = '0';
        iframe.style.bottom = '0';
        iframe.style.width = '0';
        iframe.style.height = '0';
        iframe.style.border = '0';
        iframe.src = url;
        document.body.appendChild(iframe);
        iframe.onload = () => {
          try { iframe.contentWindow?.focus(); iframe.contentWindow?.print(); }
          catch { window.open(url, '_blank'); }
        };
        setTimeout(() => {
          try { document.body.removeChild(iframe); } catch {}
          URL.revokeObjectURL(url);
        }, 60000);
      } else {
        await Print.printAsync({ html: buildDrillingHtml() });
      }
    } catch { notify('Error', 'Failed to open print dialog.'); }
    finally { setExporting(false); }
  };

  const handleExportPDF = async () => {
    if (!protocol) return;
    setExporting(true);
    try {
      if (Platform.OS === 'web') {
        const res = await api.post('/drilling-protocols/export-pdf', {
          brand: implant.brand, system: implant.system,
          diameter: implant.diameter, length: implant.length,
          bone_density: boneType, tooth, patient_name: patientName, patient_id: patientId, procedure_date: procedureDate, procedure_id: procedureId,
        }, { responseType: 'blob' });
        const blob = new Blob([res.data], { type: 'application/pdf' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `DrillingProtocol_${implant.brand}_${implant.diameter}x${implant.length}_${boneType}.pdf`;
        a.click();
        URL.revokeObjectURL(url);
      } else {
        // Mobile: generate PDF locally using expo-print + expo-sharing
        const stepsHtml = protocol.steps.map((s, i) => `
          <tr style="background:${i % 2 === 0 ? THEME.colors.surfaceSubtle : THEME.colors.surface}">
            <td style="padding:8px;text-align:center;font-weight:700;color:#1565C0">${s.step}</td>
            <td style="padding:8px;font-weight:600">${s.drill_type}</td>
            <td style="padding:8px;text-align:center">${s.diameter} mm</td>
            <td style="padding:8px;text-align:center">${s.cortical_only ? `${s.cortical_depth_mm ?? s.depth} mm — cortical only` : (typeof s.depth === 'number' ? `${s.depth} mm` : s.depth)}</td>
            <td style="padding:8px;text-align:center">${s.code || '—'}</td>
            <td style="padding:8px;text-align:center">${s.rpm}</td>
            <td style="padding:8px;text-align:center">${s.irrigation ? 'Yes' : 'No'}</td>
          </tr>
        `).join('');

        const notesHtml = protocol.notes?.length
          ? protocol.notes.map(n => `<li style="padding:4px 0;color:#555">${n}</li>`).join('')
          : '<li style="color:#999">No additional notes</li>';

        const html = `
          <!DOCTYPE html>
          <html>
          <head>
            <meta name="viewport" content="width=device-width, initial-scale=1.0" />
            <style>
              body { font-family: 'Helvetica','Arial',sans-serif; padding:24px; font-size:12px; color:#263238; }
              .header { text-align:center; border-bottom:3px solid #1565C0; padding-bottom:16px; margin-bottom:20px; }
              .header h1 { margin:0; color:#1565C0; font-size:22px; }
              .header p { margin:4px 0; color:#666; font-size:11px; }
              .info-box { background:#E3F2FD; border-radius:8px; padding:14px; margin-bottom:18px; }
              .info-row { display:flex; justify-content:space-between; margin:4px 0; }
              .info-label { font-weight:700; color:#333; }
              .info-value { color:#1565C0; }
              table { width:100%; border-collapse:collapse; margin-bottom:18px; }
              th { background:#1565C0; color:#FFF; padding:10px 8px; text-align:center; font-size:11px; }
              td { border-bottom:1px solid #E0E0E0; font-size:11px; }
              .notes { background:#FFF8E1; border-radius:8px; padding:14px; }
              .notes h3 { margin:0 0 8px; color:#F57F17; font-size:14px; }
              .footer { text-align:center; margin-top:24px; padding-top:12px; border-top:1px solid #E0E0E0; color:#999; font-size:10px; }
            </style>
          </head>
          <body>
            <div class="header">
              <h1>Drilling Protocol</h1>
              <p>${implant.brand} — ${implant.system}</p>
            </div>
            <div class="info-box">
              <div class="info-row"><span class="info-label">Implant:</span><span class="info-value">${implant.diameter} x ${implant.length} mm</span></div>
              <div class="info-row"><span class="info-label">Bone Density:</span><span class="info-value">${boneType.toUpperCase()}</span></div>
              <div class="info-row"><span class="info-label">Tooth Position:</span><span class="info-value">${tooth || 'N/A'}</span></div>
              <div class="info-row"><span class="info-label">Total Steps:</span><span class="info-value">${protocol.total_steps}</span></div>
            </div>
            <table>
              <thead>
                <tr><th>#</th><th>Drill Type</th><th>Diameter</th><th>Depth</th><th>Code</th><th>Speed</th><th>Irrigation</th></tr>
              </thead>
              <tbody>${stepsHtml}</tbody>
            </table>
            <div class="notes">
              <h3>Clinical Notes</h3>
              <ul>${notesHtml}</ul>
            </div>
            <div class="footer">
              <p>Generated on ${new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</p>
              <p>Implanr — Implant Planning Assistant</p>
            </div>
          </body>
          </html>
        `;

        const { uri } = await Print.printToFileAsync({ html });
        const isAvailable = await Sharing.isAvailableAsync();
        if (isAvailable) {
          await Sharing.shareAsync(uri, {
            mimeType: 'application/pdf',
            dialogTitle: `DrillingProtocol_${implant.brand}_${implant.diameter}x${implant.length}.pdf`,
            UTI: 'com.adobe.pdf',
          });
        } else {
          notify('Success', 'PDF generated but sharing is not available on this device.');
        }
      }
    } catch { notify('Error', 'Failed to export PDF.'); }
    finally { setExporting(false); }
  };

  const step = protocol?.steps[currentStep];
  const nextStep = protocol?.steps[currentStep + 1];

  return (
    <SafeAreaView style={p.container} edges={['bottom']}>
      <ScrollView contentContainerStyle={p.scroll} showsVerticalScrollIndicator={false}>
        {/* Header */}
        <View style={p.headerRow}>
          <BackButton onPress={onClose} testID="protocol-back-btn" />
          <Text accessibilityRole="header" style={p.headerTitle}>Drilling Protocol</Text>
          <View style={{ width: 24 }} />
        </View>

        {/* Implant Info Card */}
        <View style={p.infoCard}>
          <Ionicons name="medical" size={22} color={THEME.colors.textInverse} />
          <View style={{ flex: 1 }}>
            <Text style={p.infoSystem}>{implant.brand} – {implant.system}</Text>
            <Text style={p.infoSize}>Implant: {implant.diameter} x {implant.length} mm</Text>
            {tooth ? <Text style={p.infoTooth}>Tooth: {tooth}</Text> : null}
          </View>
        </View>

        {/* Bone Density Selector */}
        <View style={p.card}>
          <Text accessibilityRole="header" style={p.cardTitle}>Select Bone Density</Text>
          <View style={p.boneRow}>
            {['D1', 'D2', 'D3', 'D4'].map((bt) => (
              <TouchableOpacity accessibilityRole="button" key={bt}
                style={[p.boneBtn, boneType === bt && p.boneBtnActive]}
                onPress={() => { setBoneType(bt); setProtocol(null); }}
                data-testid={`protocol-bone-${bt}`}>
                <Text style={[p.boneBtnText, boneType === bt && p.boneBtnTextActive]}>{bt}</Text>
                <Text style={[p.boneBtnSub, boneType === bt && { color: THEME.colors.textInverse }]}>
                  {bt === 'D1' ? 'Dense' : bt === 'D2' ? 'Thick' : bt === 'D3' ? 'Porous' : 'Soft'}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
          {boneType === 'D4' && (
            <View style={p.noteBox}>
              <Ionicons name="information-circle" size={14} color={THEME.colors.warning} />
              <Text style={p.noteText}>D4: Reduced drilling protocol will be generated</Text>
            </View>
          )}
          <TouchableOpacity accessibilityRole="button" style={[p.genBtn, !boneType && p.btnOff]}
            onPress={handleGenerate} disabled={!boneType || loading}
            data-testid="generate-protocol-btn">
            {loading ? <ActivityIndicator color={THEME.colors.textInverse} size="small" /> : (
              <><Ionicons name="construct" size={18} color={THEME.colors.textInverse} /><Text style={p.genBtnText}>Generate Protocol</Text></>
            )}
          </TouchableOpacity>
        </View>

        {/* Protocol Display */}
        {protocol && step && (
          <>
            {/* Protocol Type Badge */}
            <View style={[p.typeBadge, boneType === 'D4' ? { backgroundColor: THEME.colors.warningLight } : {}]}>
              <Text style={[p.typeText, boneType === 'D4' ? { color: THEME.colors.warning } : {}]}>
                {protocol.protocol_type} | {protocol.total_steps} Steps | Bone {boneType}
              </Text>
            </View>

            {/* Timeline */}
            <View style={p.card}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View style={p.timeline}>
                  {protocol.steps.map((s, i) => {
                    const isActive = i === currentStep;
                    const isDone = i < currentStep;
                    const isImplant = s.drill_type === 'Implant Placement';
                    const color = DRILL_COLORS[s.drill_type] || THEME.colors.textSecondary;
                    return (
                      <React.Fragment key={i}>
                        {i > 0 && <View style={[p.tlLine, isDone && { backgroundColor: THEME.colors.success }]} />}
                        <TouchableOpacity accessibilityRole="button" style={[
                          p.tlNode,
                          isDone && { backgroundColor: THEME.colors.success, borderColor: THEME.colors.success },
                          isActive && { backgroundColor: color, borderColor: color, transform: [{ scale: 1.2 }] },
                          !isDone && !isActive && { borderColor: THEME.colors.borderStrong },
                        ]} onPress={() => setCurrentStep(i)}>
                          {isDone ? <Ionicons name="checkmark" size={10} color={THEME.colors.textInverse} /> :
                           isImplant ? <Ionicons name="star" size={10} color={isActive ? THEME.colors.textInverse : THEME.colors.iconMuted} /> :
                           <Text style={[p.tlNum, isActive && { color: THEME.colors.textInverse }]}>{s.step}</Text>}
                        </TouchableOpacity>
                      </React.Fragment>
                    );
                  })}
                </View>
              </ScrollView>
              <View style={p.tlLabels}>
                <Text style={p.tlLabelDone}>Done</Text>
                <Text style={p.tlLabelCur}>Current</Text>
                <Text style={p.tlLabelNext}>Upcoming</Text>
              </View>
            </View>

            {/* Active Drill Card */}
            <View style={[p.drillCard, { borderLeftColor: DRILL_COLORS[step.drill_type] || THEME.colors.textMuted }]}>
              <View style={p.drillHeader}>
                <Text style={p.drillStep}>Step {step.step} of {protocol.total_steps}</Text>
                <View style={[p.drillTypeBadge, { backgroundColor: DRILL_BG[step.drill_type] || THEME.colors.background }]}>
                  <Text style={[p.drillTypeText, { color: DRILL_COLORS[step.drill_type] || THEME.colors.textSecondary }]}>
                    {step.drill_type}
                  </Text>
                </View>
              </View>
              <View style={p.drillBody}>
                <View style={p.drillRow}><Text style={p.drillLabel}>Diameter</Text><Text style={p.drillVal}>{step.diameter} mm</Text></View>
                <View style={p.drillRow}>
                  <Text style={p.drillLabel}>Depth</Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1, justifyContent: 'flex-end' }}>
                    {step.cortical_only ? (
                      <>
                        <Text style={p.drillVal}>{step.cortical_depth_mm ?? step.depth} mm</Text>
                        <View style={p.cortBadge} data-testid={`cortical-badge-${step.step}`}>
                          <Ionicons name="warning" size={11} color={THEME.colors.warning} />
                          <Text style={p.cortBadgeTxt}>Cortical only · {step.cortical_depth_mm ?? step.depth} mm</Text>
                        </View>
                      </>
                    ) : (
                      <Text style={p.drillVal}>{typeof step.depth === 'number' ? `${step.depth} mm` : step.depth}</Text>
                    )}
                  </View>
                </View>
                <View style={p.drillRow}><Text style={p.drillLabel}>Drill Code</Text><Text style={p.drillVal}>{step.code}</Text></View>
                <View style={p.drillRow}><Text style={p.drillLabel}>Speed</Text><Text style={p.drillVal}>{step.rpm} RPM</Text></View>
                <View style={p.drillRow}><Text style={p.drillLabel}>Irrigation</Text><Text style={[p.drillVal, { color: step.irrigation ? THEME.colors.success : THEME.colors.warning }]}>{step.irrigation ? 'YES' : 'NO'}</Text></View>
              </View>
            </View>

            {/* Next Step Preview */}
            {nextStep && (
              <View style={p.nextCard}>
                <Text style={p.nextLabel}>Next Step</Text>
                <Text style={p.nextVal}>{nextStep.drill_type} {nextStep.diameter} mm</Text>
              </View>
            )}

            {/* Navigation */}
            <View style={p.navRow}>
              <TouchableOpacity accessibilityRole="button" style={[p.navBtn, currentStep === 0 && p.navBtnOff]}
                onPress={() => setCurrentStep(Math.max(0, currentStep - 1))}
                disabled={currentStep === 0} data-testid="protocol-prev-btn">
                <Ionicons name="chevron-back" size={20} color={currentStep === 0 ? THEME.colors.iconMuted : THEME.colors.primary} />
                <Text style={[p.navBtnText, currentStep === 0 && { color: THEME.colors.textMuted }]}>Previous</Text>
              </TouchableOpacity>
              <Text style={p.navCount}>{currentStep + 1} / {protocol.total_steps}</Text>
              <TouchableOpacity accessibilityRole="button" style={[p.navBtn, currentStep >= protocol.total_steps - 1 && p.navBtnOff]}
                onPress={() => setCurrentStep(Math.min(protocol.total_steps - 1, currentStep + 1))}
                disabled={currentStep >= protocol.total_steps - 1} data-testid="protocol-next-btn">
                <Text style={[p.navBtnText, currentStep >= protocol.total_steps - 1 && { color: THEME.colors.textMuted }]}>Next</Text>
                <Ionicons name="chevron-forward" size={20} color={currentStep >= protocol.total_steps - 1 ? THEME.colors.iconMuted : THEME.colors.primary} />
              </TouchableOpacity>
            </View>

            {/* Quick Reference */}
            <View style={p.card}>
              <Text accessibilityRole="header" style={p.cardTitle}>Quick Reference</Text>
              {protocol.steps.map((s, i) => (
                <View key={i} style={[p.qrRow, i === currentStep && { backgroundColor: DRILL_BG[s.drill_type] || THEME.colors.background }]}>
                  <View style={[p.qrDot, { backgroundColor: DRILL_COLORS[s.drill_type] || THEME.colors.textMuted }]} />
                  <Text style={[p.qrText, i === currentStep && { fontWeight: '700' }]}>
                    {s.drill_type} {s.diameter} mm → {s.cortical_only ? `cortical ${s.cortical_depth_mm ?? s.depth} mm` : (typeof s.depth === 'number' ? `${s.depth} mm` : s.depth)}
                  </Text>
                  <Text style={p.qrRpm}>{s.rpm}</Text>
                </View>
              ))}
            </View>

            {/* Export / Print consolidated menu */}
            <ExportPrintMenu
              label="Export / Print protocol"
              buttonStyle={[p.exportBtn, { backgroundColor: THEME.colors.primary }]}
              textStyle={p.exportBtnText}
              triggerIcon="share-outline"
              triggerIconSize={18}
              loading={exporting}
              disabled={exporting}
              testID="drilling-export-print-btn"
              printTestID="print-pdf-btn"
              exportTestID="export-pdf-btn"
              popoverTitle="Drilling Protocol"
              printLabel="Print drilling protocol"
              exportLabel="Export drilling protocol PDF"
              onPrint={handlePrintPDF}
              onExport={handleExportPDF}
            />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const p = StyleSheet.create({
  container: { flex: 1, backgroundColor: THEME.colors.primarySubtle },
  scroll: { padding: 16, paddingBottom: 40 },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 },
  headerTitle: { fontSize: 20, fontWeight: '700', color: THEME.colors.text },
  infoCard: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: THEME.colors.primary, borderRadius: 14, padding: 16, marginBottom: 14 },
  infoSystem: { fontSize: 14, fontWeight: '700', color: THEME.colors.textInverse },
  infoSize: { fontSize: 13, color: THEME.colors.primaryBorder, marginTop: 2 },
  infoTooth: { fontSize: 12, color: THEME.colors.primaryMuted, marginTop: 1 },
  card: { backgroundColor: THEME.colors.surface, borderRadius: 14, padding: 16, marginBottom: 14, shadowColor: THEME.colors.black, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.06, shadowRadius: 8, elevation: 3 },
  cardTitle: { fontSize: 15, fontWeight: '700', color: THEME.colors.text, marginBottom: 12 },
  boneRow: { flexDirection: 'row', gap: 8 },
  boneBtn: { flex: 1, paddingVertical: 12, borderRadius: 10, borderWidth: 1.5, borderColor: THEME.colors.borderStrong, alignItems: 'center', backgroundColor: THEME.colors.surfaceSubtle },
  boneBtnActive: { borderColor: THEME.colors.primary, backgroundColor: THEME.colors.primary },
  boneBtnText: { fontSize: 16, fontWeight: '700', color: THEME.colors.textMuted },
  boneBtnTextActive: { color: THEME.colors.textInverse },
  boneBtnSub: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 2 },
  noteBox: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10, backgroundColor: THEME.colors.warningLight, borderRadius: 8, padding: 8 },
  noteText: { fontSize: 12, color: THEME.colors.warning, flex: 1 },
  genBtn: { flexDirection: 'row', backgroundColor: THEME.colors.primary, borderRadius: 12, padding: 14, alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 14 },
  btnOff: { opacity: 0.4 },
  genBtnText: { color: THEME.colors.textInverse, fontSize: 15, fontWeight: '700' },
  typeBadge: { backgroundColor: THEME.colors.primaryLight, borderRadius: 8, padding: 10, alignItems: 'center', marginBottom: 14 },
  typeText: { fontSize: 13, fontWeight: '600', color: THEME.colors.primary },
  // Timeline
  timeline: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, paddingHorizontal: 4 },
  tlLine: { width: 20, height: 2, backgroundColor: THEME.colors.borderStrong },
  tlNode: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: THEME.colors.border, alignItems: 'center', justifyContent: 'center', backgroundColor: THEME.colors.surface },
  tlNum: { fontSize: 12, fontWeight: '700', color: THEME.colors.textMuted },
  tlLabels: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 },
  tlLabelDone: { fontSize: 12, color: THEME.colors.success },
  tlLabelCur: { fontSize: 12, color: THEME.colors.primary, fontWeight: '600' },
  tlLabelNext: { fontSize: 12, color: THEME.colors.textMuted },
  // Drill card
  drillCard: { backgroundColor: THEME.colors.surface, borderRadius: 14, padding: 16, marginBottom: 14, borderLeftWidth: 4, shadowColor: THEME.colors.black, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.08, shadowRadius: 10, elevation: 4 },
  drillHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  drillStep: { fontSize: 13, fontWeight: '600', color: THEME.colors.textMuted },
  drillTypeBadge: { borderRadius: 8, paddingHorizontal: 10, paddingVertical: 4 },
  drillTypeText: { fontSize: 12, fontWeight: '700' },
  drillBody: { gap: 8 },
  drillRow: { flexDirection: 'row', justifyContent: 'space-between' },
  drillLabel: { fontSize: 14, color: THEME.colors.textSecondary },
  drillVal: { fontSize: 14, fontWeight: '700', color: THEME.colors.text },
  cortBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    backgroundColor: THEME.colors.warningLight,
    borderWidth: 1, borderColor: THEME.colors.warningBorder,
    paddingHorizontal: 7, paddingVertical: 3, borderRadius: 8,
  },
  cortBadgeTxt: { fontSize: 11, fontWeight: '700', color: THEME.colors.warning, letterSpacing: 0.2 },
  // Next
  nextCard: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: THEME.colors.surfaceMuted, borderRadius: 10, padding: 12, marginBottom: 14 },
  nextLabel: { fontSize: 12, color: THEME.colors.textMuted, fontWeight: '600' },
  nextVal: { fontSize: 13, fontWeight: '600', color: THEME.colors.textBody },
  // Nav
  navRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  navBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 10, paddingHorizontal: 16, borderRadius: 10, borderWidth: 1, borderColor: THEME.colors.primary },
  navBtnOff: { borderColor: THEME.colors.border },
  navBtnText: { fontSize: 14, fontWeight: '600', color: THEME.colors.primary },
  navCount: { fontSize: 14, fontWeight: '700', color: THEME.colors.text },
  // Quick ref
  qrRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, paddingHorizontal: 8, borderRadius: 6, marginBottom: 2 },
  qrDot: { width: 8, height: 8, borderRadius: 4 },
  qrText: { flex: 1, fontSize: 13, color: THEME.colors.textBody },
  qrRpm: { fontSize: 12, color: THEME.colors.textMuted, fontWeight: '500' },
  // Export
  exportBtn: { flexDirection: 'row', backgroundColor: THEME.colors.success, borderRadius: 12, padding: 14, alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 4 },
  exportBtnText: { color: THEME.colors.textInverse, fontSize: 15, fontWeight: '700' },
});
