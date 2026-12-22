import { THEME } from '@/constants/theme';
import React, { useEffect, useRef, useState } from 'react';
import { View, Text, ActivityIndicator } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { Ionicons } from '@expo/vector-icons';
import api from '../utils/api';

type Props = {
  arch: 'maxilla' | 'mandible';
  anterior_height: string;
  posterior_height: string;
  anterior_width: string;
  posterior_width: string;
  // Patient context — when provided, the backend highlights the best-fit
  // option for THIS patient and bolds the matching decision-aid bullet.
  opposing_arch?: string;
  smoking?: string;
  hba1c?: string;
};

type Option = {
  headline: string;
  implant_count: number;
  kind: string;
  description: string;
  description_short?: string;
};
type ClassResult = {
  ok: boolean;
  class?: string;
  anterior_definition?: string;
  posterior_definition?: string;
  anterior_severity?: string;
  posterior_severity?: string;
  treatment_options?: Option[];
  decision_aid?: string[];
  recommended_option_index?: number | null;
  recommendation_reason?: string | null;
  loading_recommendation?: string;
  augmentation_note?: string;
  source_reference?: string;
  error?: string;
};

// Internal palette key only — the `class` value (CCI…CCV) is never shown to users.
const COLORS: Record<string, { bg: string; fg: string; border: string }> = {
  CCI:   { bg: '#E8F5E9', fg: '#1B5E20', border: '#43A047' },
  CCII:  { bg: '#E3F2FD', fg: '#0D47A1', border: '#1E88E5' },
  CCIII: { bg: '#FFF8E1', fg: '#E65100', border: '#FB8C00' },
  CCIV:  { bg: '#FFEBEE', fg: '#B71C1C', border: '#E53935' },
  CCV:   { bg: '#FCE4EC', fg: '#880E4F', border: '#C2185B' },
};

// ── Carames Figure-4 severity strip ─────────────────────────────────
// Re-creates the colour-coded vertical bone-atrophy scale from the
// Carames PDF (anterior thresholds 16/12/8 mm; posterior 12/8/4 mm).
// The user's measured value is pinned on the matching band so students
// can see exactly where their case falls relative to clinical thresholds.
const SEVERITY_BANDS_COLORS = [
  { key: 'simple',   label: 'AVAILABLE', bg: '#43A047', anteriorTop: '>16', posteriorTop: '>12' },
  { key: 'moderate', label: 'MODERATE',  bg: '#FBC02D', anteriorTop: '12–16', posteriorTop: '8–12' },
  { key: 'advanced', label: 'ADVANCED',  bg: '#F57C00', anteriorTop: '8–12',  posteriorTop: '4–8' },
  { key: 'severe',   label: 'SEVERE',    bg: '#E53935', anteriorTop: '<8 or width <6', posteriorTop: '<4 or width <6' },
];

export const CaramesSeverityStrip: React.FC<{
  region: 'anterior' | 'posterior';
  severity: string;
  measuredHeight: string;
  measuredWidth: string;
  testIdSuffix: string;
}> = ({ region, severity, measuredHeight, measuredWidth, testIdSuffix }) => (
  <View style={{ marginTop: 6, marginBottom: 8 }} data-testid={`severity-strip-${testIdSuffix}`}>
    {SEVERITY_BANDS_COLORS.map(b => {
      const active = b.key === severity;
      const thresholdLabel = region === 'anterior' ? b.anteriorTop : b.posteriorTop;
      return (
        <View
          key={b.key}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            backgroundColor: b.bg,
            paddingVertical: active ? 7 : 4,
            paddingHorizontal: 8,
            borderWidth: active ? 2 : 0,
            borderColor: THEME.colors.text,
            opacity: active ? 1 : 0.55,
          }}
          data-testid={`severity-band-${testIdSuffix}-${b.key}${active ? '-active' : ''}`}
        >
          <Text style={{ fontSize: 12, fontWeight: '800', color: THEME.colors.textInverse, letterSpacing: 0.5, flex: 1 }}>
            {b.label}
          </Text>
          <Text style={{ fontSize: 12, color: THEME.colors.textInverse, fontWeight: '700' }}>
            {thresholdLabel} mm
          </Text>
          {active ? (
            <View style={{ marginLeft: 8, backgroundColor: THEME.colors.surface, paddingHorizontal: 6, paddingVertical: 1, borderRadius: 4 }}>
              <Text style={{ fontSize: 12, color: THEME.colors.text, fontWeight: '800' }}>
                ← {measuredHeight || '?'} mm{measuredWidth ? ` / w ${measuredWidth}` : ''}
              </Text>
            </View>
          ) : null}
        </View>
      );
    })}
  </View>
);

export const AtrophyClassificationChip: React.FC<Props> = (p) => {
  const [result, setResult] = useState<ClassResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [expanded, setExpanded] = useState<Record<number, boolean>>({});
  const debounceRef = useRef<any>(null);

  const ah = parseFloat(p.anterior_height);
  const ph = parseFloat(p.posterior_height);
  const aw = p.anterior_width ? parseFloat(p.anterior_width) : null;
  const pw = p.posterior_width ? parseFloat(p.posterior_width) : null;
  const ready = Number.isFinite(ah) && Number.isFinite(ph);

  useEffect(() => {
    if (!ready) { setResult(null); return; }
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await api.post('/full-arch-classify', {
          arch: p.arch,
          anterior_height: ah,
          posterior_height: ph,
          anterior_width: aw,
          posterior_width: pw,
          opposing_arch: p.opposing_arch || null,
          smoking: p.smoking || null,
          hba1c: p.hba1c ? parseFloat(p.hba1c) : null,
        });
        setResult(res.data);
      } catch {
        setResult({ ok: false, error: 'classify failed' });
      } finally {
        setLoading(false);
      }
    }, 400);
    return () => { if (debounceRef.current) clearTimeout(debounceRef.current); };
  }, [p.arch, p.anterior_height, p.posterior_height, p.anterior_width, p.posterior_width, p.opposing_arch, p.smoking, p.hba1c]);

  if (!ready) return null;
  if (loading) return (
    <View style={{ marginTop: 10, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <ActivityIndicator size="small" color={THEME.colors.primary} />
      <Text style={{ fontSize: 12, color: THEME.colors.primary }}>Analysing atrophy assessment…</Text>
    </View>
  );
  if (!result?.ok || !result.class) return null;

  const palette = COLORS[result.class] || COLORS.CCI;

  return (
    <View style={{ marginTop: 12 }} testID={`atrophy-result-${p.arch}`} data-testid={`atrophy-result-${p.arch}`}>
      {/* ── Verbatim bone definition (replaces the old severity pill) ── */}
      <View style={{ backgroundColor: palette.bg, borderColor: palette.border, borderLeftWidth: 4, borderRadius: 8, padding: 10, marginBottom: 8 }}>
        {result.anterior_definition ? (
          <>
            <Text style={{ fontSize: 12, color: palette.fg, fontWeight: '600', marginBottom: 4 }}>
              {result.anterior_definition}
            </Text>
            {result.anterior_severity ? (
              <CaramesSeverityStrip
                region="anterior"
                severity={result.anterior_severity}
                measuredHeight={p.anterior_height}
                measuredWidth={p.anterior_width}
                testIdSuffix={`${p.arch}-anterior`}
              />
            ) : null}
          </>
        ) : null}
        {result.posterior_definition ? (
          <>
            <Text style={{ fontSize: 12, color: palette.fg, fontWeight: '600' }}>
              {result.posterior_definition}
            </Text>
            {result.posterior_severity ? (
              <CaramesSeverityStrip
                region="posterior"
                severity={result.posterior_severity}
                measuredHeight={p.posterior_height}
                measuredWidth={p.posterior_width}
                testIdSuffix={`${p.arch}-posterior`}
              />
            ) : null}
          </>
        ) : null}
      </View>

      {/* ── Decision aid (helps the student choose between the 3 options) ── */}
      {result.decision_aid && result.decision_aid.length > 0 ? (
        <View style={{ backgroundColor: THEME.colors.successLight, borderColor: THEME.colors.successBorder, borderLeftWidth: 3, borderRadius: 8, padding: 10, marginBottom: 8 }} data-testid={`atrophy-decision-aid-${p.arch}`}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6 }}>
            <Ionicons name="bulb-outline" size={14} color={THEME.colors.success} />
            <Text style={{ fontSize: 12, fontWeight: '700', color: THEME.colors.success }}>How to choose between these options</Text>
          </View>
          {result.decision_aid.map((line, i) => {
            const isRec = result.recommended_option_index === i;
            return (
              <Text
                key={i}
                style={{
                  fontSize: 12,
                  color: THEME.colors.success,
                  lineHeight: 17,
                  marginBottom: i === result.decision_aid!.length - 1 ? 0 : 4,
                  fontWeight: isRec ? '800' : '400',
                }}
                data-testid={`atrophy-decision-bullet-${p.arch}-${i}${isRec ? '-recommended' : ''}`}
              >
                {isRec ? <Ionicons name="checkmark" size={13} color={THEME.colors.success} accessibilityLabel="Recommended" /> : '•'}{' '}{line}
              </Text>
            );
          })}
        </View>
      ) : null}

      {result.treatment_options && result.treatment_options.length > 0 && (
        <View style={{ backgroundColor: THEME.colors.surface, borderRadius: 8, padding: 10, borderLeftWidth: 3, borderLeftColor: palette.border }}>
          {result.treatment_options.map((opt, i) => {
            const isOpen = !!expanded[i];
            const shortTxt = opt.description_short || opt.description;
            const hasMore = !!opt.description_short && opt.description_short !== opt.description;
            const isRec = result.recommended_option_index === i;
            return (
              <View
                key={i}
                style={{
                  marginBottom: i === result.treatment_options!.length - 1 ? 0 : 10,
                  paddingTop: i === 0 ? 0 : 10,
                  borderTopWidth: i === 0 ? 0 : 1,
                  borderTopColor: THEME.colors.border,
                  // Subtle highlight ring for the recommended card.
                  ...(isRec ? {
                    backgroundColor: THEME.colors.successLight,
                    borderLeftWidth: 3,
                    borderLeftColor: THEME.colors.success,
                    borderRadius: 6,
                    paddingLeft: 8,
                    paddingRight: 8,
                    paddingTop: 8,
                    paddingBottom: 8,
                    marginLeft: -8,
                  } : {}),
                }}
                testID={`atrophy-option-${p.arch}-${i}${isRec ? '-recommended' : ''}`}
                data-testid={`atrophy-option-${p.arch}-${i}${isRec ? '-recommended' : ''}`}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                  <Text style={{ fontSize: 13, fontWeight: '700', color: palette.fg }}>
                    {opt.headline}
                  </Text>
                  {isRec ? (
                    <View style={{ backgroundColor: THEME.colors.success, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 }}>
                      <Text style={{ fontSize: 12, color: THEME.colors.textInverse, fontWeight: '800' }}>RECOMMENDED FOR THIS PATIENT</Text>
                    </View>
                  ) : null}
                </View>
                {isRec && result.recommendation_reason ? (
                  <Text style={{ fontSize: 12, color: THEME.colors.success, marginTop: 4, fontStyle: 'italic' }} data-testid={`atrophy-recommendation-reason-${p.arch}`}>
                    Why: {result.recommendation_reason}
                  </Text>
                ) : null}
                <Text style={{ fontSize: 12, color: THEME.colors.textBody, marginTop: 4, lineHeight: 17 }}>
                  {isOpen ? opt.description : shortTxt}
                </Text>
                {hasMore ? (
                  <TouchableOpacity accessibilityRole="button"
                    onPress={() => setExpanded(prev => ({ ...prev, [i]: !prev[i] }))}
                    style={{ marginTop: 4, flexDirection: 'row', alignItems: 'center', gap: 4 }}
                    testID={`atrophy-option-toggle-${p.arch}-${i}`}
                    data-testid={`atrophy-option-toggle-${p.arch}-${i}`}
                    hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                  >
                    <Text style={{ fontSize: 12, color: palette.fg, fontWeight: '600' }}>
                      {isOpen ? 'Show less' : 'Read full description'}
                    </Text>
                    <Ionicons name={isOpen ? 'chevron-up' : 'chevron-down'} size={12} color={palette.fg} />
                  </TouchableOpacity>
                ) : null}
              </View>
            );
          })}
          {result.loading_recommendation ? (
            <Text style={{ fontSize: 12, color: THEME.colors.textBody, marginTop: 10, fontStyle: 'italic' }}>
              Loading: {result.loading_recommendation}
            </Text>
          ) : null}
          {result.augmentation_note ? (
            <Text style={{ fontSize: 12, color: THEME.colors.textBody, marginTop: 4, fontStyle: 'italic' }}>
              Augmentation guidance: {result.augmentation_note}
            </Text>
          ) : null}
        </View>
      )}

      {/* iter-323: source-reference row removed per request — keep `source_reference`
          in the API response for downstream use (PDFs, AI context) but
          don't surface it under the Atrophy panel anymore. */}
    </View>
  );
};

export default AtrophyClassificationChip;
