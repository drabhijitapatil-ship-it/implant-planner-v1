// Edit actions for a phase that is submitted but not yet approved by both
// reviewers: the case owner reopens the phase form; the Supervisor / Implant
// In-Charge edits the remark they left. See utils/phaseEdit.ts.
import React, { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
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

// Owner-only strip: "Edit Phase N" while the phase awaits both approvals.
export default function PhaseEditBar({ procedure, user, phases }: Props) {
  const router = useRouter();
  const id = String(procedure?.id || procedure?._id || "");
  const isReviewer = user?.role === "supervisor" || user?.role === "implant_incharge";
  if (!id || isReviewer) return null;
  const items = phases.filter((p) => isAwaitingApproval(procedure, p) && ownerCanEdit(procedure, user, p));
  if (items.length === 0) return null;

  return (
    <View style={{ marginHorizontal: 12, marginBottom: 8, gap: 6 }}>
      {items.map((phase) => (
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
            {`${phaseLabel(phase)} is awaiting approval — you can still edit it. Saving changes sends it back to both reviewers.`}
          </Text>
          <TouchableOpacity
            testID={`phase-edit-${phase}`}
            onPress={() => router.push(REVISION_PHASES[phase].route(id) as any)}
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
              {`Edit ${phaseLabel(phase)}`}
            </Text>
          </TouchableOpacity>
        </View>
      ))}
    </View>
  );
}

// Small "Edit" link shown inside a reviewer's own remark box while the phase
// still awaits approval from both reviewers.
export function RemarkEditIcon({
  procedure,
  user,
  phase,
  seat,
  onChanged,
}: {
  procedure: any;
  user: any;
  phase: RevisionPhase;
  seat: "supervisor" | "incharge";
  onChanged?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const id = String(procedure?.id || procedure?._id || "");
  const isReviewer = user?.role === "supervisor" || user?.role === "implant_incharge";
  if (!id || !isReviewer || !isAwaitingApproval(procedure, phase)) return null;
  if (!myReviewerSeats(procedure, user).includes(seat)) return null;

  const submit = async () => {
    setSaving(true);
    try {
      await saveRemark(id, phase, text.trim());
      setOpen(false);
      onChanged?.();
    } catch (e: any) {
      notify("Could not save remark", e?.response?.data?.detail || "Please try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <TouchableOpacity
        testID={`remark-edit-${phase}-${seat}`}
        hitSlop={10}
        onPress={() => {
          setText(procedure?.[remarkField(phase, seat)] || "");
          setOpen(true);
        }}
        style={{ flexDirection: "row", alignItems: "center", marginLeft: 8 }}
      >
        <Ionicons name="create-outline" size={16} color="#1565C0" />
        <Text style={{ color: "#1565C0", fontWeight: "700", fontSize: 13, marginLeft: 3 }}>Edit</Text>
      </TouchableOpacity>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
          <Pressable
            onPress={Keyboard.dismiss}
            style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "center", padding: 20 }}
          >
            <Pressable onPress={Keyboard.dismiss} style={{ backgroundColor: "#FFF", borderRadius: 14, padding: 16 }}>
              <Text style={{ fontSize: 16, fontWeight: "800", color: "#1A237E", marginBottom: 4 }}>
                Edit your remark — {phaseLabel(phase)}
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
                  maxHeight: 220,
                  borderWidth: 1,
                  borderColor: "#CFD8DC",
                  borderRadius: 10,
                  padding: 10,
                  fontSize: 14,
                  textAlignVertical: "top",
                }}
              />
              <View style={{ flexDirection: "row", justifyContent: "flex-end", marginTop: 12, gap: 10 }}>
                <TouchableOpacity
                  onPress={() => {
                    Keyboard.dismiss();
                    setOpen(false);
                  }}
                  style={{ paddingHorizontal: 14, paddingVertical: 9 }}
                >
                  <Text style={{ color: "#555", fontWeight: "700" }}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  testID="phase-remark-save"
                  onPress={submit}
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
            </Pressable>
          </Pressable>
        </KeyboardAvoidingView>
      </Modal>
    </>
  );
}
