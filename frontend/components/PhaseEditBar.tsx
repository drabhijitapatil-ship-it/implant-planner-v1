// Edit actions for a phase that is submitted but not yet approved by both
// reviewers: the case owner reopens the phase form; the Supervisor / Implant
// In-Charge edits the remark they left. See utils/phaseEdit.ts.
import React, { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { REVISION_PHASES, RevisionPhase } from "../utils/phaseRevision";
import {
  isAwaitingApproval,
  myReviewerSeats,
  ownerCanEdit,
  phaseLabel,
  remarkField,
  reviewerHasRemarkOrApproval,
  saveRemark,
} from "../utils/phaseEdit";

type Props = {
  procedure: any;
  user: any;
  phases: RevisionPhase[];
  onChanged?: () => void;
};

const notify = (title: string, msg: string) => {
  if (Platform.OS === "web") {
    // RN-web Alert.alert is a no-op.
    if (typeof window !== "undefined") window.alert(`${title}\n\n${msg}`);
  } else {
    Alert.alert(title, msg);
  }
};

export default function PhaseEditBar({ procedure, user, phases, onChanged }: Props) {
  const router = useRouter();
  const [editing, setEditing] = useState<RevisionPhase | null>(null);
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);

  const id = String(procedure?.id || procedure?._id || "");
  const open = phases.filter((p) => isAwaitingApproval(procedure, p));
  if (!id || open.length === 0) return null;

  const seats = myReviewerSeats(procedure, user);
  const isReviewer = user?.role === "supervisor" || user?.role === "implant_incharge";
  const items = open
    .map((phase) => {
      const owner = !isReviewer && ownerCanEdit(procedure, user, phase);
      const remarkSeat = isReviewer
        ? seats.find((s) => reviewerHasRemarkOrApproval(procedure, phase, s))
        : undefined;
      return { phase, owner, remarkSeat };
    })
    .filter((i) => i.owner || i.remarkSeat);
  if (items.length === 0) return null;

  const startRemarkEdit = (phase: RevisionPhase, seat: "supervisor" | "incharge") => {
    setText(procedure?.[remarkField(phase, seat)] || "");
    setEditing(phase);
  };

  const submitRemark = async () => {
    if (!editing) return;
    setSaving(true);
    try {
      await saveRemark(id, editing, text.trim());
      setEditing(null);
      onChanged?.();
    } catch (e: any) {
      notify("Could not save remark", e?.response?.data?.detail || "Please try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={{ marginHorizontal: 12, marginBottom: 8, gap: 6 }}>
      {items.map(({ phase, owner, remarkSeat }) => (
        <View
          key={phase}
          style={{
            flexDirection: "row",
            alignItems: "center",
            padding: 10,
            backgroundColor: "#E3F2FD",
            borderRadius: 10,
            borderLeftWidth: 4,
            borderLeftColor: "#1565C0",
          }}
        >
          <Text style={{ flex: 1, fontSize: 12.5, color: "#0D47A1" }}>
            {owner
              ? `${phaseLabel(phase)} is awaiting approval — you can still edit it. Saving changes sends it back to both reviewers.`
              : `${phaseLabel(phase)} is awaiting approval — you can edit your remark until both reviewers approve.`}
          </Text>
          <TouchableOpacity
            testID={`phase-edit-${phase}`}
            onPress={() =>
              owner
                ? router.push(REVISION_PHASES[phase].route(id) as any)
                : startRemarkEdit(phase, remarkSeat!)
            }
            style={{
              flexDirection: "row",
              alignItems: "center",
              marginLeft: 8,
              paddingHorizontal: 12,
              paddingVertical: 7,
              backgroundColor: "#1565C0",
              borderRadius: 8,
            }}
          >
            <Ionicons name="create-outline" size={15} color="#FFF" />
            <Text style={{ color: "#FFF", fontWeight: "700", fontSize: 13, marginLeft: 4 }}>
              {owner ? `Edit ${phaseLabel(phase)}` : "Edit Remark"}
            </Text>
          </TouchableOpacity>
        </View>
      ))}

      <Modal visible={!!editing} transparent animationType="fade" onRequestClose={() => setEditing(null)}>
        <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "center", padding: 20 }}>
          <View style={{ backgroundColor: "#FFF", borderRadius: 14, padding: 16 }}>
            <Text style={{ fontSize: 16, fontWeight: "800", color: "#1A237E", marginBottom: 4 }}>
              Edit your remark — {editing ? phaseLabel(editing) : ""}
            </Text>
            <Text style={{ fontSize: 12, color: "#555", marginBottom: 10 }}>
              The student is notified when you update your remark.
            </Text>
            <TextInput
              testID="phase-remark-input"
              value={text}
              onChangeText={setText}
              multiline
              maxLength={2000}
              placeholder="Your remark for this phase"
              style={{
                minHeight: 110,
                borderWidth: 1,
                borderColor: "#CFD8DC",
                borderRadius: 10,
                padding: 10,
                fontSize: 14,
                textAlignVertical: "top",
              }}
            />
            <View style={{ flexDirection: "row", justifyContent: "flex-end", marginTop: 12, gap: 10 }}>
              <TouchableOpacity onPress={() => setEditing(null)} style={{ paddingHorizontal: 14, paddingVertical: 9 }}>
                <Text style={{ color: "#555", fontWeight: "700" }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                testID="phase-remark-save"
                onPress={submitRemark}
                disabled={saving}
                style={{ backgroundColor: "#1565C0", borderRadius: 8, paddingHorizontal: 16, paddingVertical: 9 }}
              >
                {saving ? (
                  <ActivityIndicator color="#FFF" />
                ) : (
                  <Text style={{ color: "#FFF", fontWeight: "700" }}>Save Remark</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}
