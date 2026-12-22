import { THEME } from '@/constants/theme';
import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ActivityIndicator,
  SafeAreaView,
} from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import ScrollView from '@/components/KeyboardAwareScrollView';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import api from '../../utils/api';
import CenteredHeader from '../../components/CenteredHeader';

const TYPE_LABELS: Record<string, string> = {
  cover_screw: 'Cover Screw',
  healing_abutment: 'Healing Abutment',
  gingiva_former: 'Gingiva Former',
  temporary_cylinder: 'Temporary Cylinder',
  final_abutment: 'Final Abutment',
  multi_unit_abutment: 'Multi-Unit Abutment',
  ti_base: 'Ti-Base',
  scanbody: 'Scanbody',
  impression_coping: 'Impression Coping',
  analog: 'Lab Analog',
  overdenture_attachment: 'Overdenture Attachment',
  overdenture: 'Overdenture',
  locator: 'Locator',
  bar_attachment: 'Bar Attachment',
  prosthetic_screw: 'Prosthetic Screw',
  esthetic_abutment: 'Esthetic Abutment',
  castable_abutment: 'Castable Abutment',
  coping: 'Coping',
};

type CompType = { type: string; count: number };
type Component = {
  type: string; subtype?: string; platforms?: string[];
  // iter-298: real data shape uses SINGULAR keys for diameter/angulation/
  // platform (and array for gingival heights). The earlier plural-only
  // fields are kept for backward compatibility with the rare older row.
  platform?: string;
  diameter_mm?: number;
  diameters_mm?: number[];
  gingival_heights_mm?: number[];
  gingival_height_mm?: number;
  heights_mm?: number[];
  abutment_height_mm?: number;
  angulation_deg?: number;
  angulations_deg?: number[];
  material?: string[]; retention?: string[]; torque_ncm?: number | string;
  indication?: string; catalog_code?: string;
};
type SystemRow = {
  key: string; brand: string; name: string;
  connection?: string; components: Component[];
};

const fmt = (arr?: (number | string)[]) =>
  arr && arr.length ? arr.join(', ') : '—';

// iter-442: catalog values arrive as numbers OR numeric strings ("3.5") and
// sometimes with float noise (4.1000001). Normalise before bucketing/matching.
const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/[^0-9.\-]/g, ''));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
};
// Accepts any mix of single values and arrays — some catalog rows store a
// LIST in the singular field (angulation_deg: [15, 25]); stringifying that
// gave "15,25" → 1525°, so those components never matched any pill.
const numList = (...sources: unknown[]): number[] => {
  const out: number[] = [];
  const add = (v: unknown) => {
    if (Array.isArray(v)) { v.forEach(add); return; }
    const n = num(v);
    if (n !== null && !out.includes(n)) out.push(n);
  };
  sources.forEach(add);
  return out;
};
const isNumeric = (p: string) => /^[0-9]+(\.[0-9]+)?$/.test(p.trim());
const rawPlatforms = (c: Component): string[] => {
  const out: string[] = [];
  const add = (v: unknown) => {
    if (Array.isArray(v)) { v.forEach(add); return; }
    if (typeof v === 'string' && v.trim()) out.push(v.trim());
  };
  add(c.platform); add(c.platforms);
  return out;
};
// Diameters — the catalog also records them as platforms_mm /
// platforms_diam_mm, or as numeric entries in `platforms` (["3.8","4.3"]).
const diamList = (c: Component): number[] =>
  numList(c.diameter_mm, c.diameters_mm, (c as any).platforms_mm, (c as any).platforms_diam_mm,
    rawPlatforms(c).filter(isNumeric));
const ghList = (c: Component): number[] => numList(c.gingival_height_mm, c.gingival_heights_mm);
// No angulation recorded = straight (0°) — clinically what an unangled part
// is, and without this almost no component could match all four filters.
const angList = (c: Component): number[] => {
  const a = numList(c.angulation_deg, c.angulations_deg);
  return a.length ? a : [0];
};
// Platform labels — real platform codes (RP, NP, Regular…), case-normalised
// so "regular" and "Regular" are one pill. Numeric ones are diameters.
const platLabel = (p: string) =>
  p.length <= 3 ? p.toUpperCase() : p.charAt(0).toUpperCase() + p.slice(1).toLowerCase();
const platList = (c: Component): string[] => {
  const out: string[] = [];
  for (const p of rawPlatforms(c)) {
    if (isNumeric(p)) continue;
    const l = platLabel(p);
    if (!out.includes(l)) out.push(l);
  }
  return out;
};

const titleCase = (s: string) =>
  String(s || '')
    .replace(/_/g, ' ')
    .split(' ')
    .filter(Boolean)
    .map(w => (w.length <= 3 && w === w.toUpperCase() ? w : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()))
    .join(' ');

const prettyArr = (arr?: string[]) =>
  arr && arr.length ? arr.map(titleCase).join(', ') : '—';

// iter-298: At-a-glance bucket summariser. For the currently-selected
// component type, walk every brand/system and count which diameters, GH
// heights, and angulations appear — counting each brand only ONCE per
// value (so "8 brands offer Ø3.5") regardless of how many SKUs each brand
// has at that size. Returns the top values sorted by brand-coverage, then
// alphabetically. Pure client-side: no backend round-trip.
// iter-299: SummaryEntry now also carries the raw `value` (number | string)
// so the pill can pass it back to the filter without re-parsing "Ø 3.5 mm".
type SummaryEntry = { key: string; count: number; value: number | string };
type AtAGlanceBuckets = {
  diameters: SummaryEntry[];
  ghHeights: SummaryEntry[];
  angulations: SummaryEntry[];
  platforms: SummaryEntry[];
};

const computeAtAGlance = (rows: SystemRow[]): AtAGlanceBuckets => {
  // brand-level uniqueness — Set of brands per value
  const diam = new Map<number, Set<string>>();
  const gh = new Map<number, Set<string>>();
  const ang = new Map<number, Set<string>>();
  const plat = new Map<string, Set<string>>();
  for (const sys of rows) {
    const b = sys.brand;
    for (const c of sys.components) {
      // Diameters — accept SINGULAR (diameter_mm) and plural (diameters_mm[])
      for (const d of diamList(c)) {
        if (!diam.has(d)) diam.set(d, new Set());
        diam.get(d)!.add(b);
      }
      // GH heights
      for (const h of ghList(c)) {
        if (!gh.has(h)) gh.set(h, new Set());
        gh.get(h)!.add(b);
      }
      // Angulations
      for (const a of angList(c)) {
        if (!ang.has(a)) ang.set(a, new Set());
        ang.get(a)!.add(b);
      }
      // Platforms
      for (const p of platList(c)) {
        if (!plat.has(p)) plat.set(p, new Set());
        plat.get(p)!.add(b);
      }
    }
  }
  const toEntries = <K extends number | string>(m: Map<K, Set<string>>, fmtKey: (k: K) => string): SummaryEntry[] =>
    Array.from(m.entries())
      .map(([k, set]) => ({ key: fmtKey(k), count: set.size, sortKey: k, value: k as number | string }))
      .sort((a, b) => b.count - a.count || (a.sortKey > b.sortKey ? 1 : -1))
      .slice(0, 12)
      .map(({ key, count, value }) => ({ key, count, value }));
  return {
    diameters:   toEntries(diam, (k) => `Ø ${k} mm`),
    ghHeights:   toEntries(gh,   (k) => `GH ${k} mm`),
    angulations: toEntries(ang,  (k) => `${k}°`),
    platforms:   toEntries(plat, (k) => String(k)),
  };
};

type FilterMap = Partial<Record<'diameter' | 'gh' | 'angulation' | 'platform', number | string>>;

const componentMatches = (c: Component, filter: FilterMap): boolean => {
  if (filter.diameter !== undefined && !diamList(c).includes(num(filter.diameter) as number)) return false;
  if (filter.gh !== undefined && !ghList(c).includes(num(filter.gh) as number)) return false;
  if (filter.angulation !== undefined && !angList(c).includes(num(filter.angulation) as number)) return false;
  if (filter.platform !== undefined && !platList(c).includes(String(filter.platform))) return false;
  return true;
};

// SYSTEM-level matching: a system qualifies when its components of this type
// TOGETHER offer every selected value. The catalog often splits one product
// line across records (one lists gingival heights, another platform
// diameters), so requiring a single record to carry all four values left
// almost nothing once Diameter + GH + Angulation + Platform were all picked.
const one = (kind: keyof FilterMap, value: number | string): FilterMap => ({ [kind]: value });
const systemMatches = (sys: SystemRow, filter: FilterMap): boolean =>
  (Object.keys(filter) as (keyof FilterMap)[]).every(
    (k) => sys.components.some((c) => componentMatches(c, one(k, filter[k] as number | string))),
  );
// Full systems (all their components) that match — used for the facets.
const matchingSystems = (rows: SystemRow[], filter: FilterMap): SystemRow[] =>
  Object.keys(filter).length === 0 ? rows : rows.filter((sys) => systemMatches(sys, filter));
// For the result cards: matching systems, showing the components relevant to
// the selection — exact matches first, else any part matching ≥1 filter.
const applyFilter = (rows: SystemRow[], filter: FilterMap): SystemRow[] => {
  if (Object.keys(filter).length === 0) return rows;
  return matchingSystems(rows, filter).map((sys) => {
    const exact = sys.components.filter((c) => componentMatches(c, filter));
    const partial = sys.components.filter((c) =>
      (Object.keys(filter) as (keyof FilterMap)[]).some((k) => componentMatches(c, one(k, filter[k] as number | string))),
    );
    return { ...sys, components: exact.length ? exact : partial };
  });
};

// iter-442: FACETED summary — each dimension's pills/counts are computed from
// the rows that already satisfy the OTHER active dimensions, so every pill
// shown is guaranteed to return ≥1 system when tapped (no dead-end "No
// systems match" after stacking two specs).
const computeFaceted = (rows: SystemRow[], filter: FilterMap): AtAGlanceBuckets => {
  const without = (kind: keyof FilterMap) => { const f = { ...filter }; delete f[kind]; return f; };
  return {
    diameters:   computeAtAGlance(matchingSystems(rows, without('diameter'))).diameters,
    ghHeights:   computeAtAGlance(matchingSystems(rows, without('gh'))).ghHeights,
    angulations: computeAtAGlance(matchingSystems(rows, without('angulation'))).angulations,
    platforms:   computeAtAGlance(matchingSystems(rows, without('platform'))).platforms,
  };
};

export default function ImplantCompare() {
  const [types, setTypes] = useState<CompType[]>([]);
  const [picked, setPicked] = useState<string>('healing_abutment');
  const [rows, setRows] = useState<SystemRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const r = await api.get('/implant-catalog/component-types');
        setTypes(r.data?.types || []);
      } catch (e) { /* noop */ }
    })();
  }, []);

  const load = useCallback(async (t: string) => {
    setLoading(true);
    try {
      const r = await api.get(`/implant-catalog/compare?component_type=${encodeURIComponent(t)}`);
      setRows(r.data?.systems || []);
    } catch (e) { setRows([]); }
    setLoading(false);
  }, []);

  useEffect(() => { load(picked); }, [picked, load]);

  // iter-299/300: pill-filter state — tap an at-a-glance pill to narrow
  // the comparison table to only systems whose components match the
  // selected value. iter-300 extends this to a *per-kind* map so multiple
  // pills (e.g. Ø 4.5 mm + GH 3 mm + RP) compose with AND logic across
  // dimensions. Within a single dimension a second tap REPLACES the value
  // (one component can have only one diameter, etc.), and tapping the
  // active pill again clears that one dimension. Switching component-
  // type chip resets everything.
  const [filter, setFilter] = useState<FilterMap>({});
  useEffect(() => { setFilter({}); }, [picked]);
  const togglePillFilter = useCallback((kind: 'diameter' | 'gh' | 'angulation' | 'platform', value: number | string) => {
    setFilter(prev => {
      const next: FilterMap = { ...prev };
      if (next[kind] === value) {
        delete next[kind];
      } else {
        next[kind] = value;
      }
      return next;
    });
  }, []);
  const activeFilterCount = Object.keys(filter).length;
  const filteredRows: SystemRow[] = React.useMemo(() => applyFilter(rows, filter), [rows, filter]);
  // iter-298/442: faceted at-a-glance summary derived from loaded rows + active filters.
  const summary = React.useMemo(() => computeFaceted(rows, filter), [rows, filter]);
  const hasSummary = summary.diameters.length + summary.ghHeights.length +
                     summary.angulations.length + summary.platforms.length > 0;
  // Which dimensions this component type has at all (unfiltered) — those rows
  // stay visible with a note instead of silently disappearing.
  const baseSummary = React.useMemo(() => computeAtAGlance(rows), [rows]);

  return (
    <SafeAreaView style={s.safe}>
      <CenteredHeader
        title="Implant Systems Comparison"
        subtitle="Compare components across different Implant Systems"
        fallback="/admin/implant-catalog"
      />

      {/* Component-type chips */}
      <ScrollView
        horizontal showsHorizontalScrollIndicator={false}
        style={s.chipBar} contentContainerStyle={{ paddingHorizontal: 12, gap: 8, paddingVertical: 8 }}
      >
        {types.map(t => (
          <TouchableOpacity accessibilityRole="button"
            key={t.type}
            onPress={() => setPicked(t.type)}
            testID={`compare-chip-${t.type}`}
            data-testid={`compare-chip-${t.type}`}
            style={[s.chip, picked === t.type && s.chipActive]}
          >
            <Text style={[s.chipText, picked === t.type && s.chipTextActive]}>
              {TYPE_LABELS[t.type] || t.type}
            </Text>
            <Text style={[s.chipCount, picked === t.type && s.chipCountActive]}> {t.count}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {/* iter-298: At-a-glance summary — pure client-side aggregation of the
          most common diameters / GH heights / angulations / platforms across
          all brands offering this component type. Brand-count uniqueness
          (one brand counted once per value) so the chip "Ø3.5 (8 brands)"
          means 8 different brands offer Ø3.5, regardless of SKU count. */}
      {!loading && hasSummary ? (
        <View style={s.summaryCard} testID="compare-at-a-glance">
          <View style={s.summaryHeader}>
            <Ionicons name="stats-chart-outline" size={16} color={THEME.colors.primary} />
            <Text style={s.summaryTitle} testID="compare-summary-title">
              {activeFilterCount > 0
                ? `Showing ${filteredRows.length} of ${rows.length} systems`
                : `At-a-glance — most common across ${rows.length} system${rows.length > 1 ? 's' : ''}`}
            </Text>
            {activeFilterCount > 0 ? (
              <TouchableOpacity accessibilityRole="button"
                onPress={() => setFilter({})}
                style={s.clearFilterBtn}
                testID="compare-clear-filter"
              >
                <Ionicons name="close-circle" size={14} color={THEME.colors.danger} />
                <Text style={s.clearFilterText}>
                  Clear {activeFilterCount > 1 ? `(${activeFilterCount})` : 'filter'}
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
          {baseSummary.diameters.length > 0 ? (
            <SummaryRow label="Diameters" entries={summary.diameters} kind="diameter" filter={filter} onPick={togglePillFilter} />
          ) : null}
          {baseSummary.ghHeights.length > 0 ? (
            <SummaryRow label="Gingival heights" entries={summary.ghHeights} kind="gh" filter={filter} onPick={togglePillFilter} />
          ) : null}
          {baseSummary.angulations.length > 0 ? (
            <SummaryRow label="Angulations" entries={summary.angulations} kind="angulation" filter={filter} onPick={togglePillFilter} />
          ) : null}
          {baseSummary.platforms.length > 0 ? (
            <SummaryRow label="Platforms" entries={summary.platforms} kind="platform" filter={filter} onPick={togglePillFilter} />
          ) : null}
        </View>
      ) : null}

      {loading ? (
        <View style={s.center}><ActivityIndicator color={THEME.colors.primary} /></View>
      ) : filteredRows.length === 0 ? (
        <View style={s.center}>
          <Ionicons name="information-circle-outline" size={36} color={THEME.colors.iconMuted} />
          <Text style={s.emptyText}>
            {activeFilterCount > 0 ? 'No systems match the selected filters.' : 'No systems with this component on file.'}
          </Text>
        </View>
      ) : (
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 12, paddingBottom: 32 }}>
          {filteredRows.map(r => (
            <View key={r.key} style={s.card} testID={`compare-card-${r.key}`}>
              <View style={s.cardHeader}>
                <Text style={s.brand}>{r.brand}</Text>
                <Text style={s.name}> · {r.name}</Text>
                {r.connection ? (
                  <Text style={s.conn}>  {r.connection}</Text>
                ) : null}
              </View>

              {r.components.map((c, i) => (
                <View key={i} style={s.compRow}>
                  <Text style={s.compTitle}>
                    {c.subtype ? titleCase(c.subtype) : (TYPE_LABELS[c.type] || titleCase(c.type))}
                  </Text>
                  <View style={s.specGrid}>
                    {platList(c).length ? (
                      <Spec label="Platform" value={platList(c).join(', ')} />
                    ) : null}
                    {diamList(c).length ? (
                      <Spec label="Diameter (mm)" value={fmt(diamList(c))} />
                    ) : null}
                    {ghList(c).length ? (
                      <Spec label="GH (mm)" value={fmt(ghList(c))} />
                    ) : null}
                    {typeof c.abutment_height_mm === 'number' ? (
                      <Spec label="Height (mm)" value={String(c.abutment_height_mm)} />
                    ) : c.heights_mm?.length ? (
                      <Spec label="Height (mm)" value={fmt(c.heights_mm)} />
                    ) : null}
                    {(c.angulation_deg != null || (c.angulations_deg?.length || 0) > 0) ? (
                      <Spec label="Angulation (°)" value={fmt(angList(c))} />
                    ) : filter.angulation !== undefined ? (
                      <Spec label="Angulation (°)" value="0 (straight)" />
                    ) : null}
                    {c.material?.length ? (
                      <Spec label="Material" value={prettyArr(c.material)} />
                    ) : null}
                    {c.retention?.length ? (
                      <Spec label="Retention" value={prettyArr(c.retention)} />
                    ) : null}
                    {c.torque_ncm ? (
                      <Spec label="Torque (Ncm)" value={String(c.torque_ncm)} />
                    ) : null}
                    {c.catalog_code ? (
                      <Spec label="Ref #" value={String(c.catalog_code)} />
                    ) : null}
                  </View>
                  {c.indication ? (
                    <Text style={s.ind}>{c.indication}</Text>
                  ) : null}
                </View>
              ))}
            </View>
          ))}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const Spec = ({ label, value }: { label: string; value: string }) => (
  <View style={s.specCell}>
    <Text style={s.specLabel}>{label}</Text>
    <Text style={s.specValue}>{value}</Text>
  </View>
);

// iter-298: At-a-glance row — label + horizontally-scrollable pills,
// each pill showing the value (e.g. "Ø 3.5 mm") and a brand-coverage badge.
// iter-299/300: pills are now TouchableOpacity that toggle a filter for
// the table below. The active pill is highlighted in solid blue. Filter
// is a per-kind map so multiple dimensions can stack (AND-logic).
type PillKind = 'diameter' | 'gh' | 'angulation' | 'platform';
type SummaryFilter = Partial<Record<PillKind, number | string>>;
const SummaryRow = ({
  label, entries, kind, filter, onPick,
}: {
  label: string;
  entries: SummaryEntry[];
  kind: PillKind;
  filter: SummaryFilter;
  onPick: (kind: PillKind, value: number | string) => void;
}) => (
  <View style={s.summaryRow}>
    <Text style={s.summaryRowLabel}>{label}</Text>
    {entries.length === 0 ? (
      <Text style={s.summaryNone} testID={`compare-none-${kind}`}>None recorded for this selection</Text>
    ) : (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingRight: 8 }}>
      {entries.map((e) => {
        const active = filter[kind] === e.value;
        return (
          <TouchableOpacity accessibilityRole="button"
            key={e.key}
            onPress={() => onPick(kind, e.value)}
            activeOpacity={0.7}
            style={[s.summaryPill, active && s.summaryPillActive]}
            testID={`compare-pill-${kind}-${e.value}`}
          >
            <Text style={[s.summaryPillText, active && s.summaryPillTextActive]}>{e.key}</Text>
            <View style={[s.summaryPillBadge, active && s.summaryPillBadgeActive]}>
              <Text style={[s.summaryPillBadgeText, active && s.summaryPillBadgeTextActive]}>{e.count}</Text>
            </View>
          </TouchableOpacity>
        );
      })}
    </ScrollView>
    )}
  </View>
);

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: THEME.colors.background },
  headerBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 12, backgroundColor: THEME.colors.surface, borderBottomWidth: 1, borderBottomColor: THEME.colors.borderLight },
  headerTitle: { fontSize: 18, fontWeight: '700', color: THEME.colors.text },
  headerSub: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 2 },
  chipBar: { backgroundColor: THEME.colors.surface, borderBottomWidth: 1, borderBottomColor: THEME.colors.borderLight, maxHeight: 52 },
  chip: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: THEME.colors.surfaceMuted, borderWidth: 1, borderColor: THEME.colors.borderStrong },
  chipActive: { backgroundColor: THEME.colors.primary, borderColor: THEME.colors.primary },
  chipText: { fontSize: 13, fontWeight: '600', color: THEME.colors.textBody },
  chipTextActive: { color: THEME.colors.textInverse },
  chipCount: { fontSize: 11, color: THEME.colors.textMuted, marginLeft: 4 },
  chipCountActive: { color: THEME.colors.primaryLight },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  emptyText: { marginTop: 8, color: THEME.colors.textMuted, fontSize: 14 },
  card: { backgroundColor: THEME.colors.surface, borderRadius: 12, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: THEME.colors.borderLight },
  cardHeader: { flexDirection: 'row', alignItems: 'baseline', marginBottom: 10, flexWrap: 'wrap' },
  brand: { fontSize: 15, fontWeight: '800', color: THEME.colors.text },
  name: { fontSize: 14, fontWeight: '600', color: THEME.colors.textBody },
  conn: { fontSize: 12, color: THEME.colors.textMuted },
  compRow: { paddingVertical: 8, borderTopWidth: 1, borderTopColor: THEME.colors.borderLight },
  compTitle: { fontSize: 13, fontWeight: '700', color: THEME.colors.primary, marginBottom: 6 },
  specGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  specCell: { minWidth: 140, backgroundColor: THEME.colors.background, paddingVertical: 5, paddingHorizontal: 8, borderRadius: 6 },
  specLabel: { fontSize: 12, color: THEME.colors.textMuted, textTransform: 'uppercase', letterSpacing: 0.4 },
  specValue: { fontSize: 13, color: THEME.colors.text, fontWeight: '600', marginTop: 2 },
  ind: { fontSize: 12, color: THEME.colors.textSecondary, marginTop: 6, fontStyle: 'italic' },
  // iter-298 — At-a-glance summary
  summaryCard: { backgroundColor: THEME.colors.surface, marginHorizontal: 12, marginTop: 8, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12, borderWidth: 1, borderColor: THEME.colors.primaryBorder },
  summaryHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
  summaryTitle: { fontSize: 12, fontWeight: '700', color: THEME.colors.primary, marginLeft: 6, textTransform: 'uppercase', letterSpacing: 0.5 },
  summaryRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 4 },
  summaryNone: { fontSize: 12, color: THEME.colors.textMuted, fontStyle: 'italic' },
  summaryRowLabel: { minWidth: 110, fontSize: 12, fontWeight: '600', color: THEME.colors.textSecondary, textTransform: 'uppercase', letterSpacing: 0.4 },
  summaryPill: { flexDirection: 'row', alignItems: 'center', backgroundColor: THEME.colors.primaryLight, paddingVertical: 4, paddingHorizontal: 8, borderRadius: 999, borderWidth: 1, borderColor: THEME.colors.primaryBorder },
  summaryPillActive: { backgroundColor: THEME.colors.primary, borderColor: THEME.colors.primaryDark },
  summaryPillText: { fontSize: 12, fontWeight: '600', color: THEME.colors.primaryDark },
  summaryPillTextActive: { color: THEME.colors.textInverse },
  summaryPillBadge: { backgroundColor: THEME.colors.primary, marginLeft: 6, paddingHorizontal: 6, paddingVertical: 1, borderRadius: 999, minWidth: 18, alignItems: 'center' },
  summaryPillBadgeActive: { backgroundColor: THEME.colors.surface },
  summaryPillBadgeText: { fontSize: 11, fontWeight: '700', color: THEME.colors.textInverse },
  summaryPillBadgeTextActive: { color: THEME.colors.primaryDark },
  // iter-299 — clear-filter affordance
  clearFilterBtn: { flexDirection: 'row', alignItems: 'center', marginLeft: 'auto', backgroundColor: THEME.colors.dangerLight, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, borderWidth: 1, borderColor: THEME.colors.dangerBorder },
  clearFilterText: { fontSize: 12, fontWeight: '700', color: THEME.colors.danger, marginLeft: 3 },
});
