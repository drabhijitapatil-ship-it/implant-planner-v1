import React, { useEffect, useMemo, useState } from "react";
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  TextInput,
  ScrollView,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";

interface SystemOption {
  brand: string;
  system: string;
  diameters: number[];
  lengths: number[];
}

export interface QuickEditItem {
  position: string;
  brand: string;
  system: string;
  diameter: number | string;
  length: number | string;
  [k: string]: any;
}

interface Props {
  visible: boolean;
  item?: QuickEditItem;
  systems: SystemOption[];
  saving?: boolean;
  onClose: () => void;
  onSave: (item: QuickEditItem) => void;
}

const num = (v: any) => {
  const n = parseFloat(String(v ?? "").replace(",", "."));
  return Number.isFinite(n) ? n : NaN;
};
const same = (a: any, b: any) => num(a) === num(b);

/**
 * Short editor for the implant actually placed at surgery (Phase 2,
 * "Implant Placed as Planned" = No): company, system, diameter and length
 * only. The full planning wizard (bone measurements, risk scoring) is not
 * needed to record what was placed.
 */
export default function QuickImplantEditSheet({
  visible,
  item,
  systems,
  saving,
  onClose,
  onSave,
}: Props) {
  const [brand, setBrand] = useState("");
  const [system, setSystem] = useState("");
  const [diameter, setDiameter] = useState("");
  const [length, setLength] = useState("");

  useEffect(() => {
    if (!visible || !item) return;
    setBrand(item.brand || "");
    setSystem(item.system || "");
    setDiameter(item.diameter != null ? String(item.diameter) : "");
    setLength(item.length != null ? String(item.length) : "");
  }, [visible, item]);

  const brands = useMemo(() => {
    const set = new Set(systems.map((s) => s.brand).filter(Boolean));
    if (brand) set.add(brand);
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [systems, brand]);

  const brandSystems = useMemo(() => {
    const list = systems.filter((s) => s.brand === brand);
    if (system && !list.some((s) => s.system === system)) {
      list.push({ brand, system, diameters: [], lengths: [] });
    }
    return list.sort((a, b) => a.system.localeCompare(b.system));
  }, [systems, brand, system]);

  const selected = brandSystems.find((s) => s.system === system);
  const diameters = selected?.diameters?.length ? selected.diameters : [];
  const lengths = selected?.lengths?.length ? selected.lengths : [];

  const changed =
    !!item &&
    (brand !== item.brand ||
      system !== item.system ||
      !same(diameter, item.diameter) ||
      !same(length, item.length));
  const valid =
    !!brand && !!system && num(diameter) > 0 && num(length) > 0;

  const pickBrand = (b: string) => {
    if (b === brand) return;
    setBrand(b);
    setSystem("");
  };

  const renderChips = (
    values: number[],
    current: string,
    set: (v: string) => void,
    testPrefix: string,
  ) => (
    <View style={st.chipRow}>
      {values.map((v) => {
        const on = same(v, current);
        return (
          <TouchableOpacity
            key={`${testPrefix}-${v}`}
            testID={`${testPrefix}-${v}`}
            style={[st.chip, on && st.chipOn]}
            onPress={() => set(String(v))}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
          >
            <Text style={[st.chipText, on && st.chipTextOn]}>{v} mm</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={st.backdrop}
      >
        <View style={st.sheet} testID="quick-implant-edit-sheet">
          <View style={st.header}>
            <Text style={st.title}>
              Implant placed at {item?.position || "—"}
            </Text>
            <TouchableOpacity
              onPress={onClose}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Close"
            >
              <Ionicons name="close" size={24} color="#333" />
            </TouchableOpacity>
          </View>
          {item && (
            <Text style={st.planned}>
              Planned: {item.brand} {item.system} · Ø {item.diameter} mm × L{" "}
              {item.length} mm
            </Text>
          )}

          <ScrollView
            style={{ flexGrow: 0 }}
            contentContainerStyle={{ paddingBottom: 12 }}
            keyboardShouldPersistTaps="handled"
          >
            <Text style={st.label}>Company</Text>
            <View style={st.chipRow}>
              {brands.map((b) => {
                const on = b === brand;
                return (
                  <TouchableOpacity
                    key={b}
                    testID={`quick-brand-${b}`}
                    style={[st.chip, on && st.chipOn]}
                    onPress={() => pickBrand(b)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                  >
                    <Text style={[st.chipText, on && st.chipTextOn]}>{b}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {!!brand && (
              <>
                <Text style={st.label}>System</Text>
                <View style={st.chipRow}>
                  {brandSystems.map((s) => {
                    const on = s.system === system;
                    return (
                      <TouchableOpacity
                        key={s.system}
                        testID={`quick-system-${s.system}`}
                        style={[st.chip, on && st.chipOn]}
                        onPress={() => setSystem(s.system)}
                        accessibilityRole="button"
                        accessibilityState={{ selected: on }}
                      >
                        <Text style={[st.chipText, on && st.chipTextOn]}>
                          {s.system}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </>
            )}

            {!!system && (
              <>
                <Text style={st.label}>Diameter</Text>
                {diameters.length > 0 &&
                  renderChips(diameters, diameter, setDiameter, "quick-dia")}
                <TextInput
                  style={st.input}
                  value={diameter}
                  onChangeText={setDiameter}
                  keyboardType="decimal-pad"
                  placeholder="Diameter (mm)"
                  testID="quick-dia-input"
                />
                <Text style={st.label}>Length</Text>
                {lengths.length > 0 &&
                  renderChips(lengths, length, setLength, "quick-len")}
                <TextInput
                  style={st.input}
                  value={length}
                  onChangeText={setLength}
                  keyboardType="decimal-pad"
                  placeholder="Length (mm)"
                  testID="quick-len-input"
                />
              </>
            )}
          </ScrollView>

          <TouchableOpacity
            style={[st.save, (!valid || !changed || saving) && st.saveOff]}
            disabled={!valid || !changed || !!saving}
            onPress={() =>
              item &&
              onSave({
                ...item,
                brand,
                system,
                diameter: num(diameter),
                length: num(length),
              })
            }
            testID="quick-implant-save"
            accessibilityRole="button"
          >
            {saving ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={st.saveText}>
                {changed ? "Save implant placed" : "No changes yet"}
              </Text>
            )}
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const st = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(0,0,0,0.4)",
  },
  sheet: {
    backgroundColor: "#fff",
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    padding: 16,
    paddingBottom: 28,
    maxHeight: "85%",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  title: { fontSize: 17, fontWeight: "700", color: "#1A1A2E", flex: 1 },
  planned: { fontSize: 12.5, color: "#666", marginTop: 4, marginBottom: 6 },
  label: {
    fontSize: 13,
    fontWeight: "700",
    color: "#333",
    marginTop: 12,
    marginBottom: 6,
  },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "#CFD8DC",
    backgroundColor: "#F7F9FA",
  },
  chipOn: { borderColor: "#1E88E5", backgroundColor: "#E3F2FD" },
  chipText: { fontSize: 13, color: "#333" },
  chipTextOn: { color: "#1565C0", fontWeight: "700" },
  input: {
    borderWidth: 1,
    borderColor: "#CFD8DC",
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 14,
    marginTop: 8,
  },
  save: {
    backgroundColor: "#1E88E5",
    borderRadius: 10,
    paddingVertical: 13,
    alignItems: "center",
    marginTop: 8,
  },
  saveOff: { backgroundColor: "#90CAF9" },
  saveText: { color: "#fff", fontWeight: "700", fontSize: 15 },
});
