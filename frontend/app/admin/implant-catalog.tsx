import { THEME } from '@/constants/theme';
import React, { useEffect, useMemo, useState, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ActivityIndicator,
  RefreshControl,
  TextInput,
  Alert,
  Modal,
  FlatList,
  Pressable,
  KeyboardAvoidingView,
  Platform,
  useWindowDimensions,
} from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import ScrollView from '@/components/KeyboardAwareScrollView';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import api from '../../utils/api';
import { useAuth } from '../../contexts/AuthContext';
import BackButton from '../../components/BackButton';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { notify } from '../../utils/toast';
import ToastHost from '../../components/ToastHost';

/**
 * iter-146: Implant Catalog browser — stacked vertical layout with cascading
 * dropdowns. Designed for narrow / mobile / tablet widths where the previous
 * two-pane split squeezed the detail card.
 *
 * Flow:
 *   [Brand dropdown] → [Family dropdown — only if family > 1 variant]
 *                    → [Variant dropdown — only if multi-variant family]
 *   ── Full-width detail card below ──
 *   ── Ask Implanr AI panel (scoped to selection) ──
 *   ── Collapsible system grid (visual browse fallback for non-technical staff) ──
 *
 * Stub (Pending) systems are excluded from the dropdowns + grid per user choice;
 * editable via API for now.
 */

type Component = {
  type: string; subtype?: string;
  gingival_heights_mm?: number[]; angulations_deg?: number[];
  retention?: string[]; material?: string[];
  indication?: string; notes?: string; cad_cam?: boolean; driver?: string;
};

type CatalogRecord = {
  key: string; brand: string; name: string; is_stub?: boolean;
  connection?: { type?: string; subtype?: string; indexing?: string[] };
  platform_switching?: boolean;
  features?: string[];
  implant?: { diameters_mm?: number[]; lengths_mm?: number[]; bone_types?: string[]; healing_modes?: string[]; surface_options?: string[] };
  components?: Component[];
  compatibility_notes?: string;
};

// Family-root regex (same as iter-145).
const familyRoot = (name: string): string => {
  let n = name.trim();
  n = n.replace(/\s+(NP|RP|WP)$/i, '');
  n = n.replace(/\s+(Acqua|NeoPoros|Neoporous|Hydrophilic)$/i, '');
  n = n.replace(/\s*\((Acqua|NeoPoros|Neoporous)\)$/i, '');
  n = n.replace(/\s+Long$/i, '');
  n = n.replace(/\s+Line$/i, '');
  return n.trim() || name;
};

// Compact variant label after stripping the family prefix.
const variantLabel = (familyName: string, fullName: string): string => {
  let v = fullName.replace(familyName, '').trim();
  if (!v) v = fullName;
  v = v.replace(/^[\s\-—]*\(?|\)?$/g, '').trim();
  return v;
};

// iter-302: Straumann BLT family-name → per-platform prosthetic catalog.
// All three BLT systems (Roxolid SLActive / Roxolid SLA / Ti SLA) share the
// same 4-platform split. Order matters — picker renders in this order.
const BLT_SYSTEMS_WITH_PLATFORM_SPLIT = new Set<string>([
  'BLT Roxolid SLActive',
  'BLT Roxolid SLA',
  'BLT Ti SLA',
]);
const BLT_PLATFORM_OPTIONS: { label: string; platform: string; diameter_mm: number }[] = [
  { label: 'SC 2.9 mm', platform: 'SC', diameter_mm: 2.9 },
  { label: 'NC 3.3 mm', platform: 'NC', diameter_mm: 3.3 },
  { label: 'RC 4.1 mm', platform: 'RC', diameter_mm: 4.1 },
  { label: 'RC 4.8 mm', platform: 'RC', diameter_mm: 4.8 },
];

export default function ImplantCatalogAdmin() {
  const { user } = useAuth();
  // iPad / tablet: two-pane layout (selectors + browse on the left, detail on
  // the right). Phones keep the original stacked layout untouched.
  const { width } = useWindowDimensions();
  const isTablet = width >= 768;
  const _canEdit = user?.role === 'administrator' || user?.role === 'implant_incharge' || user?.role === 'super_admin';
  const canEdit = _canEdit;

  // iter-162: editor passes `refresh` (timestamp) and `focusKey` after a save
  // so this screen always re-fetches and re-selects the just-edited record.
  const { refresh: refreshParam, focusKey: focusKeyParam } =
    useLocalSearchParams<{ refresh?: string; focusKey?: string }>();

  const [systems, setSystems] = useState<CatalogRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [selectedBrand, setSelectedBrand] = useState<string>('');
  const [selectedFamily, setSelectedFamily] = useState<string>('');
  const [selectedKey, setSelectedKey] = useState<string>('');
  // iter-302: Straumann BLT systems carry per-platform prosthetic catalogs
  // (SC 2.9 / NC 3.3 / RC 4.1 / RC 4.8). The user must pick a platform
  // before the relevant components show. Stored as the 4-tuple option label
  // (e.g. "SC 2.9 mm") because RC 4.1 and RC 4.8 share the same platform
  // code ("RC") and so we can't disambiguate by code alone.
  const [selectedBltPlatformOpt, setSelectedBltPlatformOpt] = useState<string>('');

  const [pickerKind, setPickerKind] = useState<null | 'brand' | 'family' | 'variant' | 'blt_platform'>(null);

  // iPad: the visual browse grid lives in the left sidebar, so open it by
  // default there; phones keep it collapsed as before.
  const [gridOpen, setGridOpen] = useState(isTablet);

  const [question, setQuestion] = useState('');
  const [aiAnswer, setAiAnswer] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api.get('/implant-catalog');
      const all: CatalogRecord[] = res.data?.systems || [];
      // iter-208: also exclude shared instruments docs (e.g. Alpha Bio's
      // "Surgical & Prosthetic Instrumentation") from the system list — they
      // are reference kits shared by every system in a brand, not implant
      // systems themselves, and showing them as a 9th tile / chip confused users.
      setSystems(all.filter(s => !s.is_stub && !s.is_shared_instruments_doc));
    } catch (e: any) {
      notify('Failed to load catalog', e?.response?.data?.detail || String(e?.message || e));
    } finally {
      setLoading(false); setRefreshing(false);
    }
  }, []);

  // iter-160: Guard against firing the fetch before AuthContext has restored
  // the session — otherwise the request goes out without a Bearer token and
  // hits /api/implant-catalog with a 403 (FastAPI's HTTPBearer default), which
  // pollutes the server logs and briefly flashes an error Alert on cold start.
  useEffect(() => {
    if (!user) return;
    load();
  }, [user, load]);

  // iter-160: Refetch when this screen regains focus (e.g. after the editor
  // saves and navigates back) so the user immediately sees their changes.
  useFocusEffect(useCallback(() => {
    if (!user) return;
    load();
  }, [user, load]));

  // iter-162: After a save the editor uses `router.replace` with a fresh
  // `refresh` timestamp. That deterministically re-runs `load()` even when
  // `useFocusEffect` is unreliable (iOS Expo Go after Alert dismissal).
  useEffect(() => {
    if (!user || !refreshParam) return;
    load();
  }, [refreshParam, user, load]);

  // iter-162: After a save we also receive `focusKey` so we can restore the
  // brand/family/variant selection on the just-edited record. We wait for
  // the systems list to repopulate after `load()` before applying it.
  // We use a ref counter to skip the next two auto-select effects (one for
  // brand → family, one for family → variant) so they don't clobber the
  // restored selection.
  // iter-170: track which `focusKey` we have already applied so subsequent
  // `systems` re-renders (e.g. user pulls to refresh, or another network
  // refetch) don't snap the selection back to the previously-edited record
  // — that was making the brand/family/variant dropdowns feel "unstable".
  const skipAutoSelect = useRef(0);
  const appliedFocusKey = useRef<string | null>(null);
  useEffect(() => {
    if (!focusKeyParam) return;
    if (appliedFocusKey.current === focusKeyParam) return;
    const sys = systems.find(s => s.key === focusKeyParam);
    if (!sys) return;
    appliedFocusKey.current = focusKeyParam;
    skipAutoSelect.current = 2;
    setSelectedBrand(sys.brand);
    setSelectedFamily(familyRoot(sys.name));
    setSelectedKey(sys.key);
    setAiAnswer(null);
  }, [focusKeyParam, systems]);

  // Derived: brand list, family list (per brand), variants (per brand+family).
  const brands = useMemo(() => {
    const set = new Set(systems.map(s => s.brand));
    return Array.from(set).sort();
  }, [systems]);

  const familiesForBrand = useMemo(() => {
    if (!selectedBrand) return [];
    const fams = new Map<string, CatalogRecord[]>();
    for (const s of systems) {
      if (s.brand !== selectedBrand) continue;
      const fkey = familyRoot(s.name);
      if (!fams.has(fkey)) fams.set(fkey, []);
      fams.get(fkey)!.push(s);
    }
    return Array.from(fams.entries()).map(([family, variants]) => ({ family, variants }))
      .sort((a, b) => a.family.localeCompare(b.family));
  }, [systems, selectedBrand]);

  const variantsForFamily = useMemo(() => {
    const f = familiesForBrand.find(f => f.family === selectedFamily);
    return f?.variants || [];
  }, [familiesForBrand, selectedFamily]);

  // When brand changes: clear family/variant. Auto-pick ONLY if the brand has
  // exactly one system — otherwise let the user pick from the visible system
  // chips (iter-206) so multi-system brands like Alpha Bio (8 systems), MIS,
  // Nobel etc. don't silently default to the first alphabetical entry and
  // make the rest invisible.
  useEffect(() => {
    if (skipAutoSelect.current > 0) { skipAutoSelect.current -= 1; return; }
    if (!selectedBrand) {
      setSelectedFamily(''); setSelectedKey(''); return;
    }
    if (familiesForBrand.length === 1) {
      const only = familiesForBrand[0];
      setSelectedFamily(only.family);
      if (only.variants.length === 1) {
        setSelectedKey(only.variants[0].key);
      } else {
        setSelectedKey('');
      }
    } else {
      setSelectedFamily('');
      setSelectedKey('');
    }
    setAiAnswer(null);
  }, [selectedBrand, familiesForBrand]);

  // When family changes (within same brand), auto-pick if single variant.
  useEffect(() => {
    if (skipAutoSelect.current > 0) { skipAutoSelect.current -= 1; return; }
    if (!selectedFamily) { setSelectedKey(''); return; }
    if (variantsForFamily.length === 1) {
      setSelectedKey(variantsForFamily[0].key);
    } else if (variantsForFamily.length > 1) {
      // Don't auto-pick; let the user choose so they see all variants.
      setSelectedKey('');
    }
    setAiAnswer(null);
  }, [selectedFamily, variantsForFamily]);

  const selected = useMemo(
    () => systems.find(s => s.key === selectedKey) || null,
    [systems, selectedKey]
  );

  // iter-302: only Straumann BLT (Roxolid SLActive / Roxolid SLA / Ti SLA)
  // requires a platform pick. For every other system the components panel
  // renders unfiltered as before.
  const requiresBltPlatformPick = !!(
    selected &&
    selected.brand === 'Straumann' &&
    BLT_SYSTEMS_WITH_PLATFORM_SPLIT.has(selected.name)
  );

  // Reset platform whenever the user moves to a different variant.
  useEffect(() => {
    setSelectedBltPlatformOpt('');
  }, [selectedKey]);

  // Look up the active platform code (e.g. "SC", "NC", "RC") from the
  // label we stored in state. Returns null when not in BLT mode or before
  // the user has picked a platform.
  const activeBltPlatformCode: string | null = useMemo(() => {
    if (!requiresBltPlatformPick || !selectedBltPlatformOpt) return null;
    const opt = BLT_PLATFORM_OPTIONS.find(o => o.label === selectedBltPlatformOpt);
    return opt?.platform ?? null;
  }, [requiresBltPlatformPick, selectedBltPlatformOpt]);

  // Filtered component list shown in the detail card. For non-BLT systems
  // this is a no-op; for BLT systems we hide everything until the user
  // picks a platform, then narrow to that platform.
  const visibleComponents: Component[] = useMemo(() => {
    const all = selected?.components || [];
    if (!requiresBltPlatformPick) return all;
    if (!activeBltPlatformCode) return [];
    return all.filter(c => (c as any).platform === activeBltPlatformCode);
  }, [selected, requiresBltPlatformPick, activeBltPlatformCode]);

  const ask = useCallback(async () => {
    if (!question.trim()) return;
    setAiLoading(true); setAiAnswer(null);
    try {
      const res = await api.post('/ai/ask-implanr', {
        question: question.trim(),
        system_key: selected?.key || undefined,
      });
      setAiAnswer(res.data?.answer || 'No answer.');
    } catch (e: any) {
      setAiAnswer(`Error: ${e?.response?.data?.detail || e?.message || 'request failed'}`);
    } finally { setAiLoading(false); }
  }, [question, selected]);

  // iter-165: Delete the currently-selected system (variant). Permanent.
  // iter-167: Embed the key in the URL directly so any RN/axios DELETE-with-params
  // edge case is sidestepped (some RN versions drop `params` on DELETE).
  const deleteSelectedSystem = useCallback(() => {
    if (!selected) return;
    Alert.alert(
      `Delete '${selected.name}'?`,
      `This permanently removes the entire system from ${selected.brand}. Components, features, attachments and compatibility notes will be lost. This is logged in the audit trail.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete', style: 'destructive', onPress: async () => {
            try {
              await api.delete(`/implant-catalog/by-key?key=${encodeURIComponent(selected.key)}`);
              setSelectedKey('');
              await load();
            } catch (e: any) {
              const status = e?.response?.status;
              const detail = e?.response?.data?.detail || e?.message || String(e);
              notify('Delete failed', `${detail}${status ? ` (HTTP ${status})` : ''}`);
            }
          },
        },
      ],
    );
  }, [selected, load]);

  // iter-165: Delete the entire brand (company) and all its systems. Permanent.
  const deleteBrand = useCallback((brand: string) => {
    const sysCount = systems.filter(x => x.brand === brand).length;
    Alert.alert(
      `Delete '${brand}'?`,
      `This permanently removes the entire company and all ${sysCount} system${sysCount === 1 ? '' : 's'} (with their attachments). This cannot be undone and is logged in the audit trail.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete', style: 'destructive', onPress: async () => {
            try {
              await api.delete(`/implant-catalog/by-brand?brand=${encodeURIComponent(brand)}`);
              if (selectedBrand === brand) {
                setSelectedBrand(''); setSelectedFamily(''); setSelectedKey('');
              }
              setPickerKind(null);
              await load();
            } catch (e: any) {
              const status = e?.response?.status;
              const detail = e?.response?.data?.detail || e?.message || String(e);
              notify('Delete failed', `${detail}${status ? ` (HTTP ${status})` : ''}`);
            }
          },
        },
      ],
    );
  }, [systems, selectedBrand, load]);

  if (loading) {
    return (
      <SafeAreaView style={s.container}>
        <View style={s.center}><ActivityIndicator size="large" color={THEME.colors.primary} /></View>
      </SafeAreaView>
    );
  }

  // Picker option list (brand / family / variant).
  let pickerItems: { value: string; label: string; sub?: string }[] = [];
  let pickerTitle = '';
  if (pickerKind === 'brand') {
    pickerTitle = 'Implant Company';
    pickerItems = brands.map(b => {
      const count = systems.filter(s => s.brand === b).length;
      return { value: b, label: b, sub: `${count} system${count === 1 ? '' : 's'}` };
    });
  } else if (pickerKind === 'family') {
    pickerTitle = `Implant System — ${selectedBrand}`;
    pickerItems = familiesForBrand.map(f => ({
      value: f.family, label: f.family,
      sub: f.variants.length > 1 ? `${f.variants.length} variants` : undefined,
    }));
  } else if (pickerKind === 'variant') {
    pickerTitle = `Select Variant — ${selectedBrand} ${selectedFamily}`;
    pickerItems = variantsForFamily.map(v => ({
      value: v.key, label: variantLabel(selectedFamily, v.name) || v.name,
      sub: `${v.components?.length || 0} components`,
    }));
  } else if (pickerKind === 'blt_platform') {
    pickerTitle = `Platform — ${selected?.name || ''}`;
    pickerItems = BLT_PLATFORM_OPTIONS.map(o => {
      const matchCount = (selected?.components || []).filter(
        c => (c as any).platform === o.platform,
      ).length;
      return {
        value: o.label,
        label: o.label,
        sub: matchCount > 0
          ? `${matchCount} component${matchCount === 1 ? '' : 's'}`
          : 'no components yet',
      };
    });
  }

  const showFamilyDropdown = !!selectedBrand && familiesForBrand.length > 0;
  const showVariantDropdown = !!selectedFamily && variantsForFamily.length > 1;

  // ── Reusable JSX blocks — composed differently for phone (stacked) vs.
  //    iPad (two-pane: selectors + browse left, detail right). ──
  const selectorsJsx = (
    <>
        {/* ── Cascading dropdowns ── */}
        <View style={s.dropdownGroup}>
          <Text style={s.dropdownLabel}>Implant Company</Text>
          <TouchableOpacity accessibilityRole="button"
            style={s.dropdown}
            onPress={() => setPickerKind('brand')}
            data-testid="catalog-brand-dropdown"
          >
            <Text style={[s.dropdownValue, !selectedBrand && s.dropdownPlaceholder]}>
              {selectedBrand || 'Select a brand'}
            </Text>
            {selectedBrand && familiesForBrand.length > 0 && (
              <View
                style={s.brandCountChip}
                testID="catalog-brand-count-chip"
                data-testid="catalog-brand-count-chip"
              >
                <Text style={s.brandCountChipText}>
                  {familiesForBrand.length} {familiesForBrand.length === 1 ? 'system' : 'systems'}
                </Text>
              </View>
            )}
            <Ionicons name="chevron-down" size={18} color={THEME.colors.primary} />
          </TouchableOpacity>
        </View>

        {showFamilyDropdown && (
          <View style={s.dropdownGroup}>
            <Text style={s.dropdownLabel}>Implant System</Text>
            <TouchableOpacity accessibilityRole="button"
              style={s.dropdown}
              onPress={() => setPickerKind('family')}
              data-testid="catalog-family-dropdown"
            >
              <Text style={[s.dropdownValue, !selectedFamily && s.dropdownPlaceholder]}>
                {selectedFamily || `Select an implant system (${familiesForBrand.length} available)`}
              </Text>
              <Ionicons name="chevron-down" size={18} color={THEME.colors.primary} />
            </TouchableOpacity>

            {/* iter-206: inline system chips so a multi-system brand (Alpha Bio
                = 8 systems, Nobel = 6, MIS = 4 …) surfaces every option without
                requiring the user to discover the dropdown. Tapping a chip
                selects that system and loads its detail card immediately. */}
            {familiesForBrand.length > 1 && (
              <View
                style={s.systemChipsRow}
                testID="catalog-system-chips"
                data-testid="catalog-system-chips"
              >
                {familiesForBrand.map(f => {
                  const variant = f.variants[0];
                  const active = selectedFamily === f.family;
                  return (
                    <TouchableOpacity accessibilityRole="button"
                      key={f.family}
                      style={[s.systemChip, active && s.systemChipActive]}
                      onPress={() => {
                        setSelectedFamily(f.family);
                        if (f.variants.length === 1 && variant) {
                          setSelectedKey(variant.key);
                        } else {
                          setSelectedKey('');
                        }
                        setAiAnswer(null);
                      }}
                      testID={`catalog-system-chip-${f.family}`}
                      data-testid={`catalog-system-chip-${f.family}`}
                    >
                      <Text style={[s.systemChipText, active && s.systemChipTextActive]} numberOfLines={1}>
                        {f.family}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}
          </View>
        )}

        {showVariantDropdown && (
          <View style={s.dropdownGroup}>
            <Text style={s.dropdownLabel}>Variant</Text>
            <TouchableOpacity accessibilityRole="button"
              style={s.dropdown}
              onPress={() => setPickerKind('variant')}
              data-testid="catalog-variant-dropdown"
            >
              <Text style={[s.dropdownValue, !selectedKey && s.dropdownPlaceholder]}>
                {selectedKey
                  ? (variantLabel(selectedFamily, selected?.name || '') || selected?.name)
                  : 'Select a variant'}
              </Text>
              <Ionicons name="chevron-down" size={18} color={THEME.colors.primary} />
            </TouchableOpacity>
          </View>
        )}

        {/* iter-302: Platform dropdown — only for Straumann BLT systems
            (Roxolid SLActive / Roxolid SLA / Ti SLA). Splits the prosthetic
            catalog by implant Ø → connection family (SC / NC / RC). */}
        {requiresBltPlatformPick && (
          <View style={s.dropdownGroup} testID="catalog-blt-platform-group">
            <Text style={s.dropdownLabel}>Platform</Text>
            <TouchableOpacity accessibilityRole="button"
              style={s.dropdown}
              onPress={() => setPickerKind('blt_platform')}
              testID="catalog-blt-platform-dropdown"
              data-testid="catalog-blt-platform-dropdown"
            >
              <Text style={[s.dropdownValue, !selectedBltPlatformOpt && s.dropdownPlaceholder]}>
                {selectedBltPlatformOpt || 'Select a platform (SC / NC / RC)'}
              </Text>
              <Ionicons name="chevron-down" size={18} color={THEME.colors.primary} />
            </TouchableOpacity>
          </View>
        )}

    </>
  );

  // ── Detail card (full width on phone; right pane on iPad) ──
  const detailJsx = selected ? (
          <View style={s.detailCard} data-testid="catalog-detail-card">
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' }}>
              <View style={{ flex: 1 }}>
                <Text style={s.detailBrand}>{selected.brand}</Text>
                <Text style={s.detailName}>{selected.name}</Text>
              </View>
              {canEdit && (
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <TouchableOpacity accessibilityRole="button"
                    style={s.editBtn}
                    onPress={() => router.push({ pathname: '/admin/implant-catalog-edit', params: { key: selected.key } })}
                    data-testid="catalog-edit-btn"
                  >
                    <Ionicons name="create-outline" size={16} color={THEME.colors.primary} />
                    <Text style={s.editBtnText}>Edit</Text>
                  </TouchableOpacity>
                  <TouchableOpacity accessibilityRole="button"
                    style={s.deleteSysBtn}
                    onPress={() => deleteSelectedSystem()}
                    data-testid="catalog-delete-system-btn"
                  >
                    <Ionicons name="trash-outline" size={16} color={THEME.colors.danger} />
                    <Text style={s.deleteSysBtnText}>Delete</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>

            {/* iPad: Connection + Implant sit side-by-side; phone stacks them. */}
            <View style={isTablet ? s.sectionPairRow : undefined}>
              {!!selected.connection && (
                <SectionBlock title="Connection" style={isTablet ? s.sectionPairItem : undefined}>
                  <DetailRow label="Type" value={selected.connection.type || '—'} />
                  {!!selected.connection.subtype && <DetailRow label="Subtype" value={selected.connection.subtype} />}
                  {!!selected.connection.indexing?.length && <DetailRow label="Indexing" value={selected.connection.indexing.join(', ')} />}
                  {selected.platform_switching != null && <DetailRow label="Platform Switching" value={selected.platform_switching ? 'Yes' : 'No'} />}
                </SectionBlock>
              )}

              {!!selected.implant && (selected.implant.diameters_mm?.length || selected.implant.lengths_mm?.length || selected.implant.bone_types?.length) && (
                <SectionBlock title="Implant" style={isTablet ? s.sectionPairItem : undefined}>
                  {!!selected.implant.diameters_mm?.length && <DetailRow label="Diameters (mm)" value={selected.implant.diameters_mm.join(', ')} />}
                  {!!selected.implant.lengths_mm?.length && <DetailRow label="Lengths (mm)" value={selected.implant.lengths_mm.join(', ')} />}
                  {!!selected.implant.bone_types?.length && <DetailRow label="Bone Types" value={selected.implant.bone_types.join(', ')} />}
                  {!!selected.implant.healing_modes?.length && <DetailRow label="Healing Modes" value={selected.implant.healing_modes.join(', ')} />}
                  {!!selected.implant.surface_options?.length && <DetailRow label="Surface Options" value={selected.implant.surface_options.join(', ')} />}
                </SectionBlock>
              )}
            </View>

            {!!selected.features?.length && (
              <SectionBlock title="Features">
                {selected.features.map((f, i) => (
                  <View key={i} style={s.bullet}>
                    <Text style={s.bulletDot}>•</Text>
                    <Text style={s.bulletText}>{f}</Text>
                  </View>
                ))}
              </SectionBlock>
            )}

            {!!selected.components?.length && (
              requiresBltPlatformPick && !activeBltPlatformCode ? (
                <SectionBlock title="Components">
                  <View style={s.platformHintBox} testID="catalog-blt-platform-hint">
                    <Ionicons name="information-circle-outline" size={18} color={THEME.colors.primary} />
                    <Text style={s.platformHintText}>
                      Select a platform {isTablet ? 'on the left' : 'above'} (SC 2.9 / NC 3.3 / RC 4.1 / RC 4.8) to view the matching prosthetic components.
                    </Text>
                  </View>
                </SectionBlock>
              ) : visibleComponents.length > 0 ? (
                <SectionBlock
                  title={
                    requiresBltPlatformPick
                      ? `Components — ${selectedBltPlatformOpt} (${visibleComponents.length})`
                      : `Components (${visibleComponents.length})`
                  }
                >
                  {/* iPad: components flow in a 2-column grid; phone stacks them. */}
                  <View style={isTablet ? s.compGridTablet : undefined}>
                    {visibleComponents.map((c, i) => <ComponentCard key={i} c={c} tablet={isTablet} />)}
                  </View>
                </SectionBlock>
              ) : requiresBltPlatformPick && activeBltPlatformCode ? (
                <SectionBlock title={`Components — ${selectedBltPlatformOpt}`}>
                  <View style={s.platformHintBox} testID="catalog-blt-platform-empty">
                    <Ionicons name="cube-outline" size={18} color={THEME.colors.iconMuted} />
                    <Text style={s.platformHintText}>
                      Prosthetic components for {selectedBltPlatformOpt} haven't been added yet. They will appear here once the {activeBltPlatformCode} catalog is seeded.
                    </Text>
                  </View>
                </SectionBlock>
              ) : null
            )}

            {!!selected.compatibility_notes && (
              <SectionBlock title="Compatibility Notes">
                <Text style={s.notesText}>{selected.compatibility_notes}</Text>
              </SectionBlock>
            )}

            {/* Ask Implanr AI panel */}
            <View style={s.aiPanel}>
              <View style={s.aiHeader}>
                <Ionicons name="sparkles" size={18} color={THEME.colors.primary} />
                <Text style={s.aiTitle}>Ask Implanr AI · {selected.brand} {selected.name}</Text>
              </View>
              <TextInput
                style={s.aiInput}
                placeholder='e.g. "What angulations are available?" or "Do we have a multi-unit abutment?"'
                value={question}
                onChangeText={setQuestion}
                multiline
                placeholderTextColor={THEME.colors.placeholder}
                data-testid="implanr-ai-question"
              />
              <TouchableOpacity accessibilityRole="button"
                style={[s.aiButton, (!question.trim() || aiLoading) && { opacity: 0.5 }]}
                onPress={ask}
                disabled={!question.trim() || aiLoading}
                data-testid="implanr-ai-ask"
              >
                {aiLoading
                  ? <ActivityIndicator size="small" color={THEME.colors.textInverse} />
                  : <><Ionicons name="send" size={14} color={THEME.colors.textInverse} /><Text style={s.aiButtonText}>Ask</Text></>}
              </TouchableOpacity>
              {aiAnswer && (
                <View style={s.aiAnswerBox} data-testid="implanr-ai-answer">
                  <Text style={s.aiAnswerText}>{aiAnswer}</Text>
                </View>
              )}
            </View>
          </View>
        ) : (
          <View style={s.placeholderCard}>
            <Ionicons name="library-outline" size={36} color={THEME.colors.primaryBorder} />
            <Text style={s.placeholderText}>
              {!selectedBrand
                ? `Select an implant company ${isTablet ? 'on the left' : 'above'} to begin.`
                : showVariantDropdown
                  ? 'Select a variant to load its full data.'
                  : 'Loading…'}
            </Text>
          </View>
        );

  const gridJsx = (
    <>
        {/* ── Collapsible visual grid (browse fallback) ── */}
        <TouchableOpacity accessibilityRole="button"
          style={s.gridToggle}
          onPress={() => setGridOpen(o => !o)}
          data-testid="catalog-grid-toggle"
        >
          <Ionicons name={gridOpen ? 'chevron-down-circle' : 'chevron-forward-circle'} size={18} color={THEME.colors.primary} />
          <Text style={s.gridToggleText}>
            {gridOpen ? 'Hide system grid' : `Browse all ${systems.length} systems visually`}
          </Text>
        </TouchableOpacity>

        {gridOpen && (
          <View style={s.gridWrap}>
            {systems.map(sys => {
              const active = selectedKey === sys.key;
              return (
                <TouchableOpacity accessibilityRole="button"
                  key={sys.key}
                  style={[s.gridCard, active && s.gridCardActive]}
                  onPress={() => {
                    setSelectedBrand(sys.brand);
                    setSelectedFamily(familyRoot(sys.name));
                    setSelectedKey(sys.key);
                    setAiAnswer(null);
                  }}
                  data-testid={`catalog-grid-${sys.key}`}
                >
                  <Text style={[s.gridCardBrand, active ? { color: THEME.colors.textInverse } : null]}>{sys.brand}</Text>
                  <Text style={[s.gridCardName, active ? { color: THEME.colors.textInverse } : null]} numberOfLines={2}>{sys.name}</Text>
                  <Text style={[s.gridCardCount, active ? { color: THEME.colors.primaryLight } : null]}>{sys.components?.length || 0} components</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        )}
    </>
  );

  return (
    <SafeAreaView style={s.container}>
      <View style={s.headerBar}>
        <View style={s.headerTopRow}>
          <BackButton />
          <View style={s.headerTitleBlock}>
            <Text accessibilityRole="header" style={s.headerTitle}>Implant Database</Text>
            <Text style={s.headerSub}>Implanr AI Knowledge Base</Text>
          </View>
          {/* iter-159: Right-slot "+" pill (Implant In-Charge / Administrator only)
              replaces the previous full-width "Add Implant System" button below. */}
          {canEdit ? (
            <TouchableOpacity accessibilityRole="button"
              style={s.addCircleBtn}
              onPress={() => router.push('/admin/implant-catalog-edit')}
              testID="catalog-add-new"
              data-testid="catalog-add-new"
              accessibilityLabel="Add Implant System"
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Ionicons name="add" size={26} color={THEME.colors.textInverse} />
            </TouchableOpacity>
          ) : (
            <View style={{ width: 44, height: 44 }} />
          )}
        </View>

        <View style={s.tabRow}>
          <TouchableOpacity accessibilityRole="button"
            style={s.tabPill}
            onPress={() => router.push('/ask-implanr')}
            testID="catalog-open-ask-ai"
            data-testid="catalog-open-ask-ai"
          >
            <Ionicons name="sparkles" size={16} color={THEME.colors.primary} />
            <Text style={s.tabPillTextAi}>Ask Implanr AI</Text>
          </TouchableOpacity>
          <TouchableOpacity accessibilityRole="button"
            style={s.tabPillCompare}
            onPress={() => router.push('/admin/implant-compare')}
            testID="catalog-open-compare"
            data-testid="catalog-open-compare"
          >
            <Ionicons name="git-compare-outline" size={16} color={THEME.colors.teal} />
            <Text style={s.tabPillTextCompare}>Compare</Text>
          </TouchableOpacity>
          {(user?.role === 'administrator' || user?.role === 'super_admin') && (
            <TouchableOpacity accessibilityRole="button"
              style={s.tabPillLibrary}
              onPress={() => router.push('/admin/implant-library')}
              testID="catalog-open-library"
              data-testid="catalog-open-library"
            >
              <Ionicons name="add-circle-outline" size={16} color={THEME.colors.warning} />
              <Text style={s.tabPillTextLibrary}>Library</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 0}
      >
      <ScrollView
        contentContainerStyle={isTablet ? s.scrollTablet : { padding: 16, paddingBottom: 48 }}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} />}
      >
        {isTablet ? (
          /* iPad: two-pane — selectors + visual browse on the left,
             detail card + Ask AI on the right. */
          <View style={s.tabletBody} data-testid="catalog-tablet-body">
            <View style={s.tabletLeftCol}>
              {selectorsJsx}
              {gridJsx}
            </View>
            <View style={s.tabletRightCol}>
              {detailJsx}
            </View>
          </View>
        ) : (
          /* Phone: original stacked layout, unchanged. */
          <>
            {selectorsJsx}
            {detailJsx}
            {gridJsx}
          </>
        )}
      </ScrollView>
      </KeyboardAvoidingView>

      {/* ── Picker modal ── */}
      <Modal
        visible={pickerKind !== null}
        animationType="slide"
        transparent
        onRequestClose={() => setPickerKind(null)}
      >
<ToastHost />
        {/* iter-170: backdrop is a separate absolute-filled Pressable BEHIND the
            modal card. The card itself is a sibling View — taps on the card or
            its FlatList rows no longer bubble up to dismiss the modal. */}
        <View style={[s.modalBackdrop, isTablet && s.modalBackdropTablet]}>
          <Pressable accessibilityRole="button" accessibilityLabel="Dismiss"
            style={StyleSheet.absoluteFill}
            onPress={() => setPickerKind(null)}
            data-testid="catalog-picker-backdrop"
          />
          {/* iPad: centered dialog instead of the phone bottom-sheet. */}
          <View style={[s.modalCard, isTablet && s.modalCardTablet]} onStartShouldSetResponder={() => true}>
            <View style={s.modalHeader}>
              <Text accessibilityRole="header" style={s.modalTitle}>{pickerTitle}</Text>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close" onPress={() => setPickerKind(null)} data-testid="catalog-picker-close">
                <Ionicons name="close" size={22} color={THEME.colors.textMuted} />
              </TouchableOpacity>
            </View>
            <FlatList
              data={pickerItems}
              keyExtractor={(item) => item.value}
              renderItem={({ item }) => {
                const active =
                  (pickerKind === 'brand' && item.value === selectedBrand) ||
                  (pickerKind === 'family' && item.value === selectedFamily) ||
                  (pickerKind === 'variant' && item.value === selectedKey) ||
                  (pickerKind === 'blt_platform' && item.value === selectedBltPlatformOpt);
                return (
                  <View style={[s.pickerRow, active && s.pickerRowActive]}>
                    <TouchableOpacity accessibilityRole="button"
                      style={{ flex: 1, flexDirection: 'row', alignItems: 'center' }}
                      onPress={() => {
                        if (pickerKind === 'brand') setSelectedBrand(item.value);
                        else if (pickerKind === 'family') setSelectedFamily(item.value);
                        else if (pickerKind === 'variant') setSelectedKey(item.value);
                        else if (pickerKind === 'blt_platform') setSelectedBltPlatformOpt(item.value);
                        setPickerKind(null);
                        setAiAnswer(null);
                      }}
                      data-testid={`catalog-picker-${pickerKind}-${item.value}`}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={[s.pickerLabel, active && s.pickerLabelActive]}>{item.label}</Text>
                        {!!item.sub && <Text style={[s.pickerSub, active && s.pickerSubActive]}>{item.sub}</Text>}
                      </View>
                      {active && <Ionicons name="checkmark-circle" size={20} color={THEME.colors.primary} />}
                    </TouchableOpacity>
                    {/* iter-165: brand-level delete (trash icon) — admin / in-charge only.
                        Only shown in the brand picker; family/variant deletes happen
                        from the detail card. */}
                    {pickerKind === 'brand' && canEdit && (
                      <TouchableOpacity accessibilityRole="button" accessibilityLabel="Delete"
                        onPress={() => deleteBrand(item.value)}
                        style={s.pickerTrashBtn}
                        data-testid={`catalog-picker-delete-brand-${item.value}`}
                      >
                        <Ionicons name="trash-outline" size={18} color={THEME.colors.danger} />
                      </TouchableOpacity>
                    )}
                  </View>
                );
              }}
              ItemSeparatorComponent={() => <View style={s.pickerSep} />}
            />
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

// ── Sub-components ────────────────────────────────────────────────────────
const SectionBlock: React.FC<{ title: string; children: React.ReactNode; style?: object }> = ({ title, children, style }) => (
  <View style={[s.section, style]}>
    <Text accessibilityRole="header" style={s.sectionTitle}>{title}</Text>
    {children}
  </View>
);

const DetailRow: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <View style={s.row}>
    <Text style={s.rowLabel}>{label}</Text>
    <Text style={s.rowValue}>{value}</Text>
  </View>
);

const titleCase = (s: string) =>
  String(s || '')
    .replace(/_/g, ' ')
    .split(' ')
    .filter(Boolean)
    .map(w => (w.length <= 3 && w === w.toUpperCase() ? w : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()))
    .join(' ');

const prettyList = (arr?: string[], sep: string = ' / ') =>
  (arr || []).map(titleCase).join(sep);

const ComponentCard: React.FC<{ c: Component; tablet?: boolean }> = ({ c, tablet }) => {
  const type = titleCase(c.type);
  const subtype = c.subtype ? titleCase(c.subtype) : '';
  const title = subtype ? `${type} / ${subtype}` : type;
  return (
    <View style={[s.compCard, tablet && s.compCardTablet]}>
      <Text style={s.compTitle}>{title}</Text>
      {!!c.gingival_heights_mm?.length && <DetailRow label="Cuff height (GH)" value={`${c.gingival_heights_mm.join(', ')} mm`} />}
      {!!c.angulations_deg?.length && <DetailRow label="Angulations" value={`${c.angulations_deg.join(', ')}°`} />}
      {!!c.retention?.length && <DetailRow label="Retention" value={prettyList(c.retention)} />}
      {!!c.material?.length && <DetailRow label="Material" value={prettyList(c.material)} />}
      {!!c.indication && <DetailRow label="Indication" value={c.indication} />}
      {!!c.driver && <DetailRow label="Driver" value={c.driver} />}
      {c.cad_cam && <DetailRow label="CAD/CAM" value="Yes" />}
      {!!c.notes && <Text style={s.compNotes}>{c.notes}</Text>}
    </View>
  );
};

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: THEME.colors.background },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  headerBar: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 14, backgroundColor: THEME.colors.surface, borderBottomWidth: 1, borderBottomColor: THEME.colors.borderLight },
  headerTopRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
  headerTitleBlock: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '800', color: THEME.colors.primaryDark, lineHeight: 24, textAlign: 'center' },
  headerSub: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 1, lineHeight: 14, textAlign: 'center' },
  tabRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 12, justifyContent: 'center', alignItems: 'center' },
  tabPill: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 18, paddingVertical: 10, borderRadius: 999, borderWidth: 1.5, borderColor: THEME.colors.primary, backgroundColor: THEME.colors.primaryLight, flex: 1, maxWidth: 180 },
  tabPillTextAi: { color: THEME.colors.primary, fontSize: 14, fontWeight: '700' },
  tabPillCompare: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 18, paddingVertical: 10, borderRadius: 999, borderWidth: 1.5, borderColor: THEME.colors.teal, backgroundColor: THEME.colors.tealLight, flex: 1, maxWidth: 180 },
  tabPillTextCompare: { color: THEME.colors.teal, fontSize: 14, fontWeight: '700' },
  tabPillLibrary: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 18, paddingVertical: 10, borderRadius: 999, borderWidth: 1.5, borderColor: THEME.colors.warning, backgroundColor: THEME.colors.warningLight, flex: 1, maxWidth: 180 },
  tabPillTextLibrary: { color: THEME.colors.warning, fontSize: 14, fontWeight: '700' },
  addCircleBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: THEME.colors.primary, alignItems: 'center', justifyContent: 'center' },
  editBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: THEME.colors.primary, backgroundColor: THEME.colors.primaryLight },
  editBtnText: { color: THEME.colors.primary, fontSize: 13, fontWeight: '700' },
  // iter-165
  deleteSysBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: THEME.colors.danger, backgroundColor: THEME.colors.dangerLight },
  deleteSysBtnText: { color: THEME.colors.danger, fontSize: 13, fontWeight: '700' },
  pickerTrashBtn: { width: 36, height: 36, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: THEME.colors.dangerLight, marginLeft: 8 },
  askAiBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, borderWidth: 1.5, borderColor: THEME.colors.primary, backgroundColor: THEME.colors.primaryLight },
  askAiBtnText: { color: THEME.colors.primary, fontSize: 12, fontWeight: '700' },
  // Dropdowns
  dropdownGroup: { marginBottom: 12 },
  dropdownLabel: { fontSize: 12, fontWeight: '700', color: THEME.colors.primary, marginBottom: 6, textTransform: 'uppercase', letterSpacing: 0.5 },
  dropdown: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: THEME.colors.surface, borderRadius: 12, borderWidth: 1.5, borderColor: THEME.colors.primaryBorder, paddingHorizontal: 14, paddingVertical: 12 },
  dropdownValue: { fontSize: 15, fontWeight: '600', color: THEME.colors.primaryDark, flex: 1 },
  brandCountChip: {
    backgroundColor: THEME.colors.primaryLight,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 3,
    marginRight: 8,
    borderWidth: 1,
    borderColor: THEME.colors.primaryBorder,
  },
  brandCountChipText: { fontSize: 11, fontWeight: '700', color: THEME.colors.primary, letterSpacing: 0.3 },
  dropdownPlaceholder: { color: THEME.colors.textMuted, fontWeight: '500' },
  // iter-206: inline system chips strip below the family dropdown so every
  // system in a multi-system brand is visible at a glance.
  systemChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 10,
  },
  systemChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: THEME.colors.primaryBorder,
    backgroundColor: THEME.colors.surface,
    maxWidth: 220,
  },
  systemChipActive: {
    backgroundColor: THEME.colors.primary,
    borderColor: THEME.colors.primary,
  },
  systemChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: THEME.colors.primaryDark,
  },
  systemChipTextActive: {
    color: THEME.colors.textInverse,
    fontWeight: '700',
  },
  // Detail card
  detailCard: { backgroundColor: THEME.colors.surface, borderRadius: 14, borderWidth: 1, borderColor: THEME.colors.borderLight, padding: 16, marginTop: 8, marginBottom: 12 },
  detailBrand: { fontSize: 12, fontWeight: '700', color: THEME.colors.textMuted, textTransform: 'uppercase', letterSpacing: 0.5 },
  detailName: { fontSize: 22, fontWeight: '700', color: THEME.colors.primaryDark, marginTop: 4, marginBottom: 12 },
  placeholderCard: { alignItems: 'center', justifyContent: 'center', backgroundColor: THEME.colors.surface, borderRadius: 14, borderWidth: 1, borderColor: THEME.colors.borderLight, padding: 32, marginTop: 8, marginBottom: 12 },
  placeholderText: { fontSize: 14, color: THEME.colors.textMuted, marginTop: 12, textAlign: 'center' },
  // Sections + rows
  section: { marginBottom: 14, backgroundColor: THEME.colors.surfaceSubtle, borderRadius: 10, borderWidth: 1, borderColor: THEME.colors.borderLight, padding: 12 },
  sectionTitle: { fontSize: 13, fontWeight: '700', color: THEME.colors.primaryDark, marginBottom: 8, letterSpacing: 0.3 },
  row: { flexDirection: 'row', paddingVertical: 4, flexWrap: 'wrap' },
  rowLabel: { width: 140, fontSize: 13, color: THEME.colors.textMuted, fontWeight: '600' },
  rowValue: { flex: 1, minWidth: 180, fontSize: 13, color: THEME.colors.text },
  bullet: { flexDirection: 'row', gap: 8, paddingVertical: 3 },
  bulletDot: { color: THEME.colors.primary, fontWeight: '700' },
  bulletText: { flex: 1, fontSize: 13, color: THEME.colors.text, lineHeight: 19 },
  compCard: { backgroundColor: THEME.colors.surfaceSubtle, borderColor: THEME.colors.primaryBorder, borderWidth: 1, borderRadius: 10, padding: 12, marginBottom: 10 },
  compTitle: { fontSize: 13, fontWeight: '700', color: THEME.colors.primaryDark, marginBottom: 6, textTransform: 'capitalize' },
  compNotes: { fontSize: 12, color: THEME.colors.textSecondary, fontStyle: 'italic', marginTop: 6 },
  notesText: { fontSize: 13, color: THEME.colors.text, lineHeight: 19 },
  // iter-302 — BLT platform hint / empty-state
  platformHintBox: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, backgroundColor: THEME.colors.primaryLight, borderRadius: 10, borderWidth: 1, borderColor: THEME.colors.primaryBorder, padding: 12 },
  platformHintText: { flex: 1, fontSize: 13, color: THEME.colors.primaryDark, lineHeight: 19 },
  // Ask Implanr AI panel
  aiPanel: { backgroundColor: THEME.colors.primaryLight, borderColor: THEME.colors.primary, borderWidth: 1.5, borderRadius: 14, padding: 14, marginTop: 8 },
  aiHeader: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 10 },
  aiTitle: { flex: 1, fontSize: 13, fontWeight: '700', color: THEME.colors.primary },
  aiInput: { backgroundColor: THEME.colors.surface, borderColor: THEME.colors.primaryBorder, borderWidth: 1, borderRadius: 10, padding: 10, fontSize: 13, minHeight: 70, color: THEME.colors.primaryDark },
  aiButton: { marginTop: 8, alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: THEME.colors.primary, paddingHorizontal: 16, paddingVertical: 8, borderRadius: 999 },
  aiButtonText: { color: THEME.colors.textInverse, fontSize: 13, fontWeight: '700' },
  aiAnswerBox: { marginTop: 12, backgroundColor: THEME.colors.surface, borderColor: THEME.colors.primaryBorder, borderWidth: 1, borderRadius: 10, padding: 12 },
  aiAnswerText: { fontSize: 13, color: THEME.colors.text, lineHeight: 20 },
  // Grid
  gridToggle: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 12 },
  gridToggleText: { fontSize: 13, fontWeight: '700', color: THEME.colors.primary },
  gridWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  gridCard: { width: '48%', backgroundColor: THEME.colors.surface, borderColor: THEME.colors.primaryBorder, borderWidth: 1, borderRadius: 10, padding: 12, minHeight: 90, justifyContent: 'space-between' },
  gridCardActive: { backgroundColor: THEME.colors.primary, borderColor: THEME.colors.primary },
  gridCardBrand: { fontSize: 12, fontWeight: '700', color: THEME.colors.textMuted, textTransform: 'uppercase', letterSpacing: 0.4 },
  gridCardName: { fontSize: 13, fontWeight: '700', color: THEME.colors.primaryDark, marginTop: 2 },
  gridCardCount: { fontSize: 11, color: THEME.colors.primary, fontWeight: '600', marginTop: 6 },
  // Picker modal
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  modalCard: { backgroundColor: THEME.colors.surface, borderTopLeftRadius: 20, borderTopRightRadius: 20, maxHeight: '75%', paddingBottom: 12 },
  modalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 14, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: THEME.colors.borderLight },
  modalTitle: { fontSize: 16, fontWeight: '700', color: THEME.colors.primaryDark },
  pickerRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 14 },
  pickerRowActive: { backgroundColor: THEME.colors.primaryLight },
  pickerLabel: { fontSize: 15, fontWeight: '600', color: THEME.colors.text },
  pickerLabelActive: { color: THEME.colors.primary, fontWeight: '700' },
  pickerSub: { fontSize: 12, color: THEME.colors.textMuted, marginTop: 2 },
  pickerSubActive: { color: THEME.colors.primary },
  pickerSep: { height: 1, backgroundColor: THEME.colors.background },
  // iPad two-pane layout (width >= 768). Phone styles above are untouched.
  scrollTablet: { padding: 20, paddingBottom: 64 },
  tabletBody: { flexDirection: 'row', gap: 20, alignItems: 'flex-start' },
  tabletLeftCol: { width: 360, flexShrink: 0 },
  tabletRightCol: { flex: 1, minWidth: 0 },
  sectionPairRow: { flexDirection: 'row', gap: 12 },
  sectionPairItem: { flex: 1 },
  compGridTablet: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  compCardTablet: { width: '48.5%', marginBottom: 0 },
  modalBackdropTablet: { justifyContent: 'center', alignItems: 'center', padding: 32 },
  modalCardTablet: { width: 520, maxWidth: '92%', borderRadius: 20, maxHeight: '70%' },
});
