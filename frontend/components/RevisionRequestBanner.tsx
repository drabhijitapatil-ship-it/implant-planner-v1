// Reject with Consideration — the reviewer's comment for a re-opened phase,
// optionally followed by the student's "corrective action taken" box (shown
// on the phase form, required to resubmit).
import React from "react";
import { View, Text, TextInput, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { activeRevision } from "../utils/phaseRevision";

export type RevisionInfo = { reason: string; by: string; at?: string | null; label?: string };

/** Phase 1 round only (kept for the Phase 1 form / dashboard callers). */
export function revisionInfoOf(proc: any): RevisionInfo | null {
  const r = activeRevision(proc, "phase1");
  return r ? { reason: r.reason, by: r.by, at: r.at, label: r.label } : null;
}

type Props = {
  info: RevisionInfo;
  /** When given, renders the corrective-action box. */
  response?: string;
  onResponseChange?: (v: string) => void;
};

export default function RevisionRequestBanner({ info, response, onResponseChange }: Props) {
  const withResponse = typeof onResponseChange === "function";
  const label = info.label || "This phase";
  return (
    <View style={s.card} testID="revision-request-banner">
      <View style={s.head}>
        <Ionicons name="refresh-circle" size={22} color="#E65100" />
        <Text style={s.title}>Rejected with Consideration</Text>
      </View>
      <Text style={s.sub}>
        {label} was sent back{info.by ? ` by ${info.by}` : ""}
        {info.at ? ` on ${new Date(info.at).toLocaleDateString()}` : ""}. Edit any field of this
        phase, describe the corrective action below and resubmit.
      </Text>
      <View style={s.box}>
        <Text style={s.boxLabel}>Reviewer's comment</Text>
        <Text style={s.boxText}>{info.reason || "No reason provided"}</Text>
      </View>
      {withResponse && (
        <View style={{ marginTop: 10 }}>
          <Text style={s.boxLabel}>
            Corrective action taken <Text style={{ color: "#DC3545" }}>*</Text>
          </Text>
          <TextInput
            style={s.input}
            multiline
            maxLength={2000}
            value={response || ""}
            onChangeText={onResponseChange}
            placeholder="Describe what you corrected to address the reviewer's comment"
            placeholderTextColor="#999"
            testID="revision-response-input"
          />
          <Text style={s.count}>{(response || "").length} / 2000</Text>
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  card: { margin: 12, padding: 14, backgroundColor: "#FFF3E0", borderRadius: 12, borderWidth: 2, borderColor: "#F57C00" },
  head: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 6 },
  title: { fontSize: 16, fontWeight: "800", color: "#E65100" },
  sub: { fontSize: 13, color: "#BF360C", marginBottom: 8 },
  box: { backgroundColor: "#FFF", padding: 10, borderRadius: 8 },
  boxLabel: { fontSize: 12, color: "#5D4037", fontWeight: "700", marginBottom: 4 },
  boxText: { fontSize: 14, color: "#333" },
  input: {
    backgroundColor: "#FFF", borderWidth: 1.5, borderColor: "#F57C00", borderRadius: 8,
    padding: 10, minHeight: 90, textAlignVertical: "top", fontSize: 14, color: "#222",
  },
  count: { fontSize: 12, color: "#888", textAlign: "right", marginTop: 2 },
});
